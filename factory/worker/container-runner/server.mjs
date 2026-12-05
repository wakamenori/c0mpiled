import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PORT = Number(process.env.PORT ?? "8080");

function runCmd(cmd, args, cwd, env, streamLogs = false) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd,
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const stdoutChunks = [];
    const stderrChunks = [];
    child.stdout.on("data", (chunk) => {
      stdoutChunks.push(chunk);
      if (streamLogs) process.stdout.write(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderrChunks.push(chunk);
      if (streamLogs) process.stderr.write(chunk);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      const stdout = Buffer.concat(stdoutChunks).toString("utf8").trim();
      const stderr = Buffer.concat(stderrChunks).toString("utf8").trim();
      if (code === 0) {
        resolve({ stdout, stderr });
      } else {
        reject(new Error(`Command failed (${code}): ${cmd} ${args[0] ?? ""}\n${stderr || stdout}`));
      }
    });
  });
}

function buildClaudePrompt(req, workdir) {
  const kickoffFile =
    req.mode === "attack_premise"
      ? "factory/prompts/premise-auditor.md"
      : "factory/prompts/implementer.md";

  let kickoff = "";
  try {
    kickoff = readFileSync(join(workdir, kickoffFile), "utf8");
  } catch {
    kickoff = "Read AGENTS.md before anything else and obey all Factory Trust Boundaries.";
  }

  const sections = [
    kickoff,
    "",
    `## Target Issue #${req.issueNumber}: ${req.issueTitle}`,
    req.issueBody || "(empty body)",
    "",
    "## Execution Metadata",
    `- Branch: ${req.branch}`,
    `- Attempt: ${req.attempt}`,
    `- Mode: ${req.mode}`,
  ];

  if (req.priorFailureSummary) {
    sections.push(
      "",
      "## Prior Attempt Failure / Independent Review Feedback",
      req.priorFailureSummary,
    );
  }

  return sections.join("\n");
}

async function ensureCommitPushAndPr(req, workdir, gitEnv, summary) {
  const status = await runCmd("git", ["status", "--porcelain"], workdir, gitEnv);
  if (status.stdout.length > 0) {
    await runCmd("git", ["add", "-A"], workdir, gitEnv);
    const msg = `feat(factory): resolve #${req.issueNumber} (attempt ${req.attempt})`;
    await runCmd("git", ["commit", "-m", msg], workdir, gitEnv);
  }

  await runCmd("git", ["push", "--force-with-lease", "-u", "origin", req.branch], workdir, gitEnv);

  // Check if a PR already exists for this branch
  const existing = await runCmd(
    "gh",
    ["pr", "list", "--head", req.branch, "--json", "number,url", "--limit", "1"],
    workdir,
    gitEnv,
  );
  const prs = JSON.parse(existing.stdout || "[]");
  if (prs.length > 0) {
    return { prNumber: prs[0].number, prUrl: prs[0].url };
  }

  const prBody = [
    `Closes #${req.issueNumber}`,
    "",
    "## Factory Autonomous Implementation Summary",
    summary.slice(-3000) || "(see commit diff)",
  ].join("\n");

  const created = await runCmd(
    "gh",
    [
      "pr",
      "create",
      "--head",
      req.branch,
      "--title",
      `[Factory] #${req.issueNumber}: ${req.issueTitle}`,
      "--body",
      prBody,
    ],
    workdir,
    gitEnv,
  );

  const listed = await runCmd(
    "gh",
    ["pr", "list", "--head", req.branch, "--json", "number,url", "--limit", "1"],
    workdir,
    gitEnv,
  );
  const createdPrs = JSON.parse(listed.stdout || "[]");
  return {
    prNumber: createdPrs[0]?.number ?? null,
    prUrl: createdPrs[0]?.url ?? created.stdout,
  };
}

async function postCallback(callbackUrl, callbackSecret, payload) {
  if (!callbackUrl) return;
  const raw = JSON.stringify(payload);
  const headers = { "content-type": "application/json" };
  if (callbackSecret) {
    const sig = createHmac("sha256", callbackSecret).update(raw).digest("hex");
    headers["x-factory-signature"] = `sha256=${sig}`;
  }
  await fetch(callbackUrl, { method: "POST", headers, body: raw });
}

function logStep(step, req, extra = {}) {
  console.log(
    JSON.stringify({
      ts: new Date().toISOString(),
      component: "sandbox-runner",
      step,
      issueNumber: req.issueNumber,
      attempt: req.attempt,
      mode: req.mode,
      branch: req.branch,
      ...extra,
    }),
  );
}

async function executeJob(req) {
  const workdir = mkdtempSync(join(tmpdir(), `factory-issue-${req.issueNumber}-`));
  const gitEnv = {
    GH_TOKEN: req.githubToken,
    GITHUB_TOKEN: req.githubToken,
    ANTHROPIC_API_KEY: req.anthropicApiKey,
  };

  try {
    logStep("clone_start", req);
    const repoUrl = `https://x-access-token:${req.githubToken}@github.com/${req.repo}.git`;
    await runCmd("git", ["clone", "--depth", "20", repoUrl, workdir], tmpdir(), gitEnv);
    await runCmd("git", ["config", "user.name", "c0mpiled-factory[bot]"], workdir, gitEnv);
    await runCmd("git", ["config", "user.email", "factory-bot@c0mpiled.local"], workdir, gitEnv);

    try {
      await runCmd("git", ["fetch", "origin", req.branch], workdir, gitEnv);
      await runCmd("git", ["checkout", "-B", req.branch, `origin/${req.branch}`], workdir, gitEnv);
    } catch {
      await runCmd("git", ["checkout", "-b", req.branch], workdir, gitEnv);
    }
    logStep("install_start", req);

    try {
      await runCmd("pnpm", ["install", "--frozen-lockfile"], workdir, gitEnv);
    } catch {
      await runCmd("pnpm", ["install", "--no-frozen-lockfile"], workdir, gitEnv);
    }

    const prompt = buildClaudePrompt(req, workdir);
    logStep("claude_start", req);
    const claudeResult = await runCmd(
      "claude",
      ["-p", prompt, "--dangerously-skip-permissions", "--output-format", "text"],
      workdir,
      gitEnv,
      true,
    );
    logStep("claude_complete", req, { outputChars: claudeResult.stdout.length });

    let prNumber = req.prNumber ?? null;
    let prUrl = null;

    if (req.mode === "implement") {
      logStep("git_push_pr_start", req);
      const prInfo = await ensureCommitPushAndPr(req, workdir, gitEnv, claudeResult.stdout);
      prNumber = prInfo.prNumber;
      prUrl = prInfo.prUrl;
      logStep("git_push_pr_complete", req, { prNumber, prUrl });
    } else if (req.mode === "attack_premise" && prNumber) {
      await runCmd(
        "gh",
        [
          "pr",
          "comment",
          String(prNumber),
          "--body",
          `## Attack the Premise — Autonomous Escalation Diagnosis\n\n${claudeResult.stdout.slice(-6000)}`,
        ],
        workdir,
        gitEnv,
      );
    }

    const result = {
      ok: true,
      issueNumber: req.issueNumber,
      mode: req.mode,
      branch: req.branch,
      attempt: req.attempt,
      prNumber,
      prUrl,
      output: claudeResult.stdout.slice(-4000),
    };
    await postCallback(req.callbackUrl, req.callbackSecret, result);
    return result;
  } catch (err) {
    const failure = {
      ok: false,
      issueNumber: req.issueNumber,
      mode: req.mode,
      branch: req.branch,
      attempt: req.attempt,
      error: err instanceof Error ? err.message : String(err),
    };
    await postCallback(req.callbackUrl, req.callbackSecret, failure);
    return failure;
  } finally {
    rmSync(workdir, { recursive: true, force: true });
  }
}

const server = createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  if (req.method === "POST" && req.url === "/run") {
    const chunks = [];
    for await (const chunk of req) {
      chunks.push(chunk);
    }

    try {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));

      // Async mode: acknowledge immediately with 202 so Worker never times out waiting for Claude Code.
      if (body.callbackUrl) {
        res.writeHead(202, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            accepted: true,
            issueNumber: body.issueNumber,
            attempt: body.attempt,
            mode: body.mode,
          }),
        );
        void executeJob(body);
        return;
      }

      // Sync fallback for local testing without a callback URL
      const result = await executeJob(body);
      res.writeHead(result.ok ? 200 : 500, { "content-type": "application/json" });
      res.end(JSON.stringify(result));
    } catch (err) {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    }
    return;
  }

  res.writeHead(404, { "content-type": "application/json" });
  res.end(JSON.stringify({ error: "Not found" }));
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(
    JSON.stringify({
      ts: new Date().toISOString(),
      component: "sandbox-runner",
      event: "listening",
      port: PORT,
    }),
  );
});
