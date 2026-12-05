import { execFileSync, spawn } from "node:child_process";
import { repoRoot } from "./policy-engine.js";
import type {
  AgentReviewFinding,
  AgentReviewReport,
  AgentReviewSeatResult,
  GateCheckResult,
} from "./types.js";

interface SeatSpec {
  readonly id: "simplicity-unslop" | "adversarial-spec" | "blast-radius-boundary";
  readonly title: string;
  readonly principles: readonly string[];
  readonly rubric: string;
}

const REVIEW_SEATS: readonly SeatSpec[] = [
  {
    id: "simplicity-unslop",
    title: "Simplicity & Unslop",
    principles: ["laziness-protocol", "minimize-reader-load", "no-redundant-comments", "unslop"],
    rubric:
      "Audit the diff under Laziness Protocol, Minimize Reader Load, Subtract Before You Add, and no redundant comments. Flag unnecessary abstractions, one-caller wrappers, redundant comments, dead code, logic that duplicates code already in the repository, and superseded code the diff leaves in place.",
  },
  {
    id: "adversarial-spec",
    title: "Adversarial & Spec",
    principles: [
      "test-behavior-not-implementation",
      "fix-root-causes",
      "typescript-best-practices",
    ],
    rubric:
      "Audit the diff adversarially for edge-case bugs, band-aid guards hiding root causes, tautology tests, placeholder or fallback data that hides a missing implementation, and acceptance criteria from the issue or product spec that the diff does not meet.",
  },
  {
    id: "blast-radius-boundary",
    title: "Blast Radius & Boundary",
    principles: ["blast-radius", "boundary-discipline", "idempotency"],
    rubric:
      "Audit the diff for hidden coupling, contract drift, non-idempotent side effects on retries, or unintended blast radius across modules.",
  },
];

function buildPrompt(seat: SeatSpec, diff: string, contextText: string): string {
  return [
    `You are Seat "${seat.id}" (${seat.title}) on an independent Software Factory Review Panel.`,
    "",
    "--- REVIEW RUBRIC ---",
    seat.rubric,
    "",
    "--- OUTPUT RULES ---",
    "- Judge strictly on concrete evidence from the diff. Never invent files or lines.",
    "- You may read files in the working directory (start with AGENTS.md) to check the diff against existing code and conventions.",
    "- Respond ONLY with valid JSON matching this exact schema (no markdown fences):",
    `{"verdict":"approve"|"request_changes","summary":"1-2 concise sentences","findings":[{"severity":"critical"|"warning"|"info","file":"path/to/file.ts","principle":"principle name","evidence":"exact code/scenario evidence","recommendation":"concrete fix"}]}`,
    "- Set verdict to 'request_changes' ONLY if there is at least one 'critical' finding with concrete file & evidence.",
    "",
    "--- CONTEXT (ISSUE + PRODUCT SPEC) ---",
    contextText || "(No issue body supplied)",
    "",
    "--- GIT DIFF ---",
    diff.slice(0, 24000),
  ].join("\n");
}

interface RawLlmSeatResponse {
  verdict?: string;
  summary?: string;
  findings?: Array<{
    severity?: string;
    file?: string;
    principle?: string;
    evidence?: string;
    recommendation?: string;
  }>;
}

function normalizeSeatResult(
  seat: SeatSpec,
  provider: string,
  loadedPstackSkills: readonly string[],
  rawText: string,
): AgentReviewSeatResult {
  const stripped = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  const firstBrace = stripped.indexOf("{");
  const lastBrace = stripped.lastIndexOf("}");
  const cleaned =
    firstBrace !== -1 && lastBrace > firstBrace
      ? stripped.slice(firstBrace, lastBrace + 1)
      : stripped;

  let parsed: RawLlmSeatResponse;
  try {
    parsed = JSON.parse(cleaned) as RawLlmSeatResponse;
  } catch {
    return {
      seat: seat.id,
      provider,
      loadedPstackSkills,
      verdict: "request_changes",
      summary: "Reviewer returned non-JSON output (fail-closed).",
      findings: [
        {
          severity: "critical",
          file: "(review-panel)",
          principle: "fail-closed-review",
          evidence: `Non-JSON reviewer output: ${rawText.slice(0, 200)}`,
          recommendation: "Fix review prompt/parser or re-run CI.",
        },
      ],
    };
  }

  // Judge each comment on its merits: findings without concrete file & evidence cannot be critical.
  const findings: AgentReviewFinding[] = (parsed.findings ?? []).map((f) => {
    const file = (f.file ?? "").trim();
    const evidence = (f.evidence ?? "").trim();
    const rawSeverity =
      f.severity === "critical" || f.severity === "warning" || f.severity === "info"
        ? f.severity
        : "info";

    const severity = rawSeverity === "critical" && (!file || !evidence) ? "info" : rawSeverity;

    return {
      severity,
      file: file || "(unspecified)",
      principle: (f.principle ?? seat.id).trim(),
      evidence: evidence || "(no concrete evidence provided)",
      recommendation: (f.recommendation ?? "").trim(),
    };
  });

  const hasCritical = findings.some((f) => f.severity === "critical");
  return {
    seat: seat.id,
    provider,
    loadedPstackSkills,
    verdict: hasCritical ? "request_changes" : "approve",
    summary: (parsed.summary ?? "Review completed.").trim(),
    findings,
  };
}

function callClaudeCode(apiKey: string, prompt: string): Promise<string> {
  const model = process.env["FACTORY_REVIEW_CLAUDE_MODEL"] ?? "claude-opus-5-5";
  return new Promise((resolve, reject) => {
    const child = spawn("claude", ["-p", prompt, "--model", model, "--output-format", "text"], {
      cwd: repoRoot(),
      env: { ...process.env, ANTHROPIC_API_KEY: apiKey },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error("Claude Code review timed out after 300s"));
    }, 300_000);

    child.stdout.on("data", (chunk: Buffer) => stdoutChunks.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderrChunks.push(chunk));
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      const stdout = Buffer.concat(stdoutChunks).toString("utf8").trim();
      const stderr = Buffer.concat(stderrChunks).toString("utf8").trim();
      if (code === 0) {
        resolve(stdout || "{}");
      } else {
        reject(new Error(`claude exited (${code}): ${(stderr || stdout).slice(0, 300)}`));
      }
    });
  });
}

function getDiffText(baseRef?: string): string {
  try {
    const args = baseRef ? ["diff", `${baseRef}...HEAD`] : ["diff", "HEAD"];
    return execFileSync("git", args, {
      cwd: repoRoot(),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return "";
  }
}

export async function runAgentReviewPanel(options?: {
  baseRef?: string;
  contextText?: string;
  mockCritical?: boolean;
}): Promise<{ check: GateCheckResult; report: AgentReviewReport }> {
  if (options?.mockCritical) {
    const seat: AgentReviewSeatResult = {
      seat: "adversarial-spec",
      provider: "mock",
      loadedPstackSkills: [...(REVIEW_SEATS[1]?.principles ?? [])],
      verdict: "request_changes",
      summary: "Simulated critical finding for local verification.",
      findings: [
        {
          severity: "critical",
          file: "apps/web/src/modules/sample-alpha/index.ts",
          principle: "Fix Root Causes",
          evidence: "Simulated critical defect detected by adversarial seat.",
          recommendation: "Address root cause and re-run verification.",
        },
      ],
    };
    const report: AgentReviewReport = {
      mode: "mock",
      passed: false,
      criticalCount: 1,
      warningCount: 0,
      seats: [seat],
    };
    return {
      check: {
        name: "agent-review-panel",
        passed: false,
        severity: "warning",
        summary: "Agent Review Panel found 1 critical issue (mock mode).",
        details: [
          `[adversarial-spec] apps/web/src/modules/sample-alpha/index.ts (Fix Root Causes): Simulated critical defect detected by adversarial seat.`,
        ],
      },
      report,
    };
  }

  const anthropicKey = process.env["ANTHROPIC_API_KEY"];
  const diff = getDiffText(options?.baseRef);

  if (!anthropicKey) {
    const report: AgentReviewReport = {
      mode: "skipped_no_api_key",
      passed: true,
      criticalCount: 0,
      warningCount: 0,
      seats: [],
    };
    return {
      check: {
        name: "agent-review-panel",
        passed: true,
        severity: "info",
        summary: "Agent Review Panel skipped (no ANTHROPIC_API_KEY).",
      },
      report,
    };
  }

  if (!diff.trim()) {
    const report: AgentReviewReport = {
      mode: "skipped_empty_diff",
      passed: true,
      criticalCount: 0,
      warningCount: 0,
      seats: [],
    };
    return {
      check: {
        name: "agent-review-panel",
        passed: true,
        severity: "info",
        summary: "Agent Review Panel skipped (empty git diff).",
      },
      report,
    };
  }

  const seats = await Promise.all(
    REVIEW_SEATS.map(async (seat): Promise<AgentReviewSeatResult> => {
      const prompt = buildPrompt(seat, diff, options?.contextText ?? "");

      try {
        const raw = await callClaudeCode(anthropicKey, prompt);
        return normalizeSeatResult(seat, "claude-code", seat.principles, raw);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          seat: seat.id,
          provider: "claude-code",
          loadedPstackSkills: seat.principles,
          verdict: "request_changes",
          summary: `Claude Code review failed (${message}); fail-closed.`,
          findings: [
            {
              severity: "critical",
              file: "(review-panel)",
              principle: "fail-closed-review",
              evidence: message,
              recommendation: "Fix Claude Code review error and re-run CI.",
            },
          ],
        };
      }
    }),
  );

  return aggregateSeatResults(seats);
}

/** Warnings across all seats at or above this count escalate the PR to HUMAN_APPROVAL. */
export const WARNING_ESCALATION_THRESHOLD = 2;

export function aggregateSeatResults(seats: readonly AgentReviewSeatResult[]): {
  check: GateCheckResult;
  report: AgentReviewReport;
} {
  const findingsOf = (severity: AgentReviewFinding["severity"]) =>
    seats.flatMap((s) =>
      s.findings
        .filter((f) => f.severity === severity)
        .map(
          (f) => `[${s.seat}/${s.provider}] ${severity} ${f.file} (${f.principle}): ${f.evidence}`,
        ),
    );
  const criticalFindings = findingsOf("critical");
  const warningFindings = findingsOf("warning");

  const tooManyWarnings = warningFindings.length >= WARNING_ESCALATION_THRESHOLD;
  const passed = criticalFindings.length === 0 && !tooManyWarnings;
  const report: AgentReviewReport = {
    mode: "live",
    passed,
    criticalCount: criticalFindings.length,
    warningCount: warningFindings.length,
    seats,
  };

  const summary = passed
    ? `All ${seats.length} review panel seats approved (0 critical, ${warningFindings.length} warning).`
    : `Agent Review Panel raised ${criticalFindings.length} critical and ${warningFindings.length} warning finding(s) (warning threshold ${WARNING_ESCALATION_THRESHOLD}).`;

  return {
    check: {
      name: "agent-review-panel",
      passed,
      severity: passed ? "info" : "warning",
      summary,
      details: passed ? undefined : [...criticalFindings, ...warningFindings],
    },
    report,
  };
}

// CLI entry point
if (import.meta.url === `file://${process.argv[1]}`) {
  const baseIdx = process.argv.indexOf("--base");
  const baseRef = baseIdx >= 0 ? process.argv[baseIdx + 1] : undefined;
  const mockCritical = process.argv.includes("--mock-critical");
  const result = await runAgentReviewPanel({ baseRef, mockCritical });
  console.log(JSON.stringify(result, null, 2));
  if (!result.check.passed) {
    process.exitCode = 1;
  }
}
