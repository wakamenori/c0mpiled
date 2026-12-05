import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const PORT = Number(process.env.PORT ?? "8080");
const PSTACK_ROOT = process.env.PSTACK_ROOT ?? "/opt/pstack";

async function runCmd(cmd, args, cwd, env) {
  const { stdout, stderr } = await execFileAsync(cmd, args, {
    cwd,
    env: { ...process.env, ...env },
    maxBuffer: 16 * 1024 * 1024,
  });
  return { stdout: stdout.trim(), stderr: stderr.trim() };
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
    kickoff = `Read ${PSTACK_ROOT}/skills/poteto-mode/SKILL.md and AGENTS.md before anything else.`;
  }

  const sections = [
    kickoff.replaceAll("$PSTACK_ROOT", PSTACK_ROOT),
    "",
    `## Target Issue #${req.issueNumber}: ${req.issueTitle}`,
    req.issueBody || "(empty body)",
    "",
    `## Execution Metadata`,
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

async function handleRun(req) {
  const workdir = mkdtempSync(join(tmpdir(), `factory-issue-${req.issueNumber}-`));
  const gitEnv = {
    GH_TOKEN: req.githubToken,
    GITHUB_TOKEN: req.githubToken,
    ANTHROPIC_API_KEY: req.anthropicApiKey,
    PSTACK_ROOT,
  };

  try {
    const repoUrl = `https://x-access-token:${req.githubToken}@github.com/${req.repo}.git`;
    await runCmd("git", ["clone", "--depth", "20", repoUrl, workdir], tmpdir(), gitEnv);
    await runCmd("git", ["config", "user.name", "c0mpiled-factory[bot]"], workdir, gitEnv);
    await runCmd("git", ["config", "user.email", "factory-bot@c0mpiled.local"], workdir, gitEnv);

    // Fetch existing feature branch on retry, or create a new branch on attempt 1
    try {
      await runCmd("git", ["fetch", "origin", req.branch], workdir, gitEnv);
      await runCmd("git", ["checkout", "-B", req.branch, `origin/${req.branch}`], workdir, gitEnv);
    } catch {
      await runCmd("git", ["checkout", "-b", req.branch], workdir, gitEnv);
    }

    await runCmd("pnpm", ["install", "--frozen-lockfile"], workdir, gitEnv);

    const prompt = buildClaudePrompt(req, workdir);
    const claudeResult = await runCmd(
      "claude",
      ["-p", prompt, "--dangerously-skip-permissions", "--output-format", "text"],
      workdir,
      gitEnv,
    );

    return {
      ok: true,
      mode: req.mode,
      branch: req.branch,
      attempt: req.attempt,
      output: claudeResult.stdout.slice(-8000),
    };
  } finally {
    rmSync(workdir, { recursive: true, force: true });
  }
}

const server = createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, pstackRoot: PSTACK_ROOT }));
    return;
  }

  if (req.method === "POST" && req.url === "/run") {
    const chunks = [];
    for await (const chunk of req) {
      chunks.push(chunk);
    }

    try {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const result = await handleRun(body);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(result));
    } catch (err) {
      res.writeHead(500, { "content-type": "application/json" });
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
  console.log(`c0mpiled sandbox runner listening on :${PORT} (PSTACK_ROOT=${PSTACK_ROOT})`);
});
