import { execFileSync } from "node:child_process";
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
      "Audit the diff under Laziness Protocol, Minimize Reader Load, Subtract Before You Add, and no redundant comments. Flag unnecessary abstractions, one-caller wrappers, redundant comments, or dead code.",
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
      "Audit the diff adversarially for edge-case bugs, band-aid guards hiding root causes, tautology tests, or unmet acceptance criteria.",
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
    "- Respond ONLY with valid JSON matching this exact schema (no markdown fences):",
    `{"verdict":"approve"|"request_changes","summary":"1-2 concise sentences","findings":[{"severity":"critical"|"warning"|"info","file":"path/to/file.ts","principle":"principle name","evidence":"exact code/scenario evidence","recommendation":"concrete fix"}]}`,
    "- Set verdict to 'request_changes' ONLY if there is at least one 'critical' finding with concrete file & evidence.",
    "",
    "--- CONTEXT / ISSUE ---",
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

async function callAnthropic(apiKey: string, prompt: string): Promise<string> {
  const model = process.env["FACTORY_REVIEW_ANTHROPIC_MODEL"] ?? "claude-opus-5-5";
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: 8192,
      messages: [{ role: "user", content: prompt }],
    }),
  });

  if (!res.ok) {
    const errText = (await res.text()).slice(0, 300);
    throw new Error(`Anthropic API HTTP ${res.status}: ${errText}`);
  }

  const data = (await res.json()) as {
    content?: Array<{ type: string; text?: string }>;
  };
  return data.content?.find((c) => c.type === "text")?.text ?? "{}";
}

async function callGemini(apiKey: string, prompt: string): Promise<string> {
  const model = process.env["FACTORY_REVIEW_GEMINI_MODEL"] ?? "gemini-2.5-flash";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0,
        responseMimeType: "application/json",
      },
    }),
  });

  if (!res.ok) {
    throw new Error(`Gemini API HTTP ${res.status}`);
  }

  const data = (await res.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };
  return data.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}";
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
  const geminiKey = process.env["GEMINI_API_KEY"];
  const diff = getDiffText(options?.baseRef);

  if (!anthropicKey && !geminiKey) {
    const report: AgentReviewReport = {
      mode: "skipped_no_api_key",
      passed: true,
      criticalCount: 0,
      seats: [],
    };
    return {
      check: {
        name: "agent-review-panel",
        passed: true,
        severity: "info",
        summary: "Agent Review Panel skipped (no API key).",
      },
      report,
    };
  }

  if (!diff.trim()) {
    const report: AgentReviewReport = {
      mode: "skipped_empty_diff",
      passed: true,
      criticalCount: 0,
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
    REVIEW_SEATS.map(async (seat, idx): Promise<AgentReviewSeatResult> => {
      const prompt = buildPrompt(seat, diff, options?.contextText ?? "");
      const useGemini = Boolean(geminiKey) && (!anthropicKey || idx % 2 === 1);

      try {
        if (useGemini && geminiKey) {
          const raw = await callGemini(geminiKey, prompt);
          return normalizeSeatResult(seat, "gemini", seat.principles, raw);
        }
        if (anthropicKey) {
          const raw = await callAnthropic(anthropicKey, prompt);
          return normalizeSeatResult(seat, "anthropic", seat.principles, raw);
        }
        throw new Error("No LLM provider key available");
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          seat: seat.id,
          provider: useGemini ? "gemini" : "anthropic",
          loadedPstackSkills: seat.principles,
          verdict: "request_changes",
          summary: `Provider call failed (${message}); fail-closed.`,
          findings: [
            {
              severity: "critical",
              file: "(review-panel)",
              principle: "fail-closed-review",
              evidence: message,
              recommendation: "Fix review provider error and re-run CI.",
            },
          ],
        };
      }
    }),
  );

  const criticalFindings = seats.flatMap((s) =>
    s.findings
      .filter((f) => f.severity === "critical")
      .map((f) => `[${s.seat}/${s.provider}] ${f.file} (${f.principle}): ${f.evidence}`),
  );

  const passed = criticalFindings.length === 0;
  const report: AgentReviewReport = {
    mode: "live",
    passed,
    criticalCount: criticalFindings.length,
    seats,
  };

  return {
    check: {
      name: "agent-review-panel",
      passed,
      severity: passed ? "info" : "warning",
      summary: passed
        ? `All ${seats.length} review panel seats approved (0 critical findings).`
        : `Agent Review Panel raised ${criticalFindings.length} critical finding(s).`,
      details: criticalFindings.length > 0 ? criticalFindings : undefined,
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
