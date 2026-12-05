import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { runAgentReviewPanel } from "./agent-review.js";
import { runBoundaryCheck } from "./check-boundaries.js";
import { classifyFileLayer, decideVerdict, loadPolicy, repoRoot } from "./policy-engine.js";
import { runZ3PolicyProof } from "./prove-policy.js";
import { runShadowComparison } from "./run-shadow.js";
import type { EvidenceBundle, GateCheckResult, RiskLayer } from "./types.js";

function getArgValue(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 ? process.argv[idx + 1] : undefined;
}

function getCommitSha(): string {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      cwd: repoRoot(),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "uncommitted";
  }
}

function getChangedFilesFromGit(baseRef: string): string[] {
  try {
    const out = execFileSync("git", ["diff", "--name-only", `${baseRef}...HEAD`], {
      cwd: repoRoot(),
      encoding: "utf8",
    });
    return out
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

function readIfPresent(path: string): string {
  return existsSync(path) ? readFileSync(path, "utf8").trim() : "";
}

function buildReviewContext(issueFile: string | undefined): string {
  const issue = issueFile ? readIfPresent(resolve(issueFile)) : "";
  const spec = readIfPresent(resolve(repoRoot(), "docs/product-spec.md"));
  return [
    "## Issue",
    issue || "(No issue linked to this PR)",
    "",
    "## Product spec (docs/product-spec.md)",
    spec || "(Product spec not found)",
  ].join("\n");
}

function renderEvidenceMarkdown(bundle: EvidenceBundle): string {
  const badge =
    bundle.verdict === "AUTO_MERGE"
      ? "🟢 **AUTO_MERGE** (Layer C autonomous ship)"
      : bundle.verdict === "HUMAN_APPROVAL"
        ? "🟡 **HUMAN_APPROVAL** (Review Evidence Bundle before merge)"
        : "🔴 **BLOCKED** (Independent gate failure or tampering)";

  const lines: string[] = [
    "## Factory Evidence Bundle",
    "",
    `- **Verdict**: ${badge}`,
    `- **Commit**: \`${bundle.commitSha}\``,
    `- **Touched Layers**: ${bundle.touchedLayers.length > 0 ? bundle.touchedLayers.map((l) => `\`${l}\``).join(", ") : "_none_"}`,
    `- **Changed Files**: ${bundle.changedFiles.length}`,
    "",
    "### Decision Reasons",
    ...bundle.reasons.map((r) => `- ${r}`),
    "",
    "### Independent Gate Results",
    "| Gate | Status | Summary |",
    "|---|---|---|",
    ...bundle.checks.map(
      (c) => `| \`${c.name}\` | ${c.passed ? "✅ PASS" : "❌ FAIL"} | ${c.summary} |`,
    ),
  ];

  const failedDetails = bundle.checks.flatMap((c) => (!c.passed && c.details ? c.details : []));
  if (failedDetails.length > 0) {
    lines.push("", "### Failure & Guidance Details", ...failedDetails.map((d) => `- ${d}`));
  }

  if (bundle.shadow) {
    lines.push(
      "",
      "### Shadow Comparison Report",
      "| Sample | Baseline | Candidate | Status | Delta |",
      "|---|---|---|---|---|",
      ...bundle.shadow.samples.map(
        (s) =>
          `| \`${s.requestId}\` | ${String(s.expectedValue)} | ${String(s.actualValue)} | ${s.expectedStatus} → ${s.actualStatus} | ${(s.deltaRatio * 100).toFixed(2)}% |`,
      ),
    );
  }

  if (bundle.agentReview && bundle.agentReview.seats.length > 0) {
    lines.push(
      "",
      "### Agent Review Panel (poteto-mode 3-Seat)",
      "| Seat | Provider | Verdict | Summary |",
      "|---|---|---|---|",
      ...bundle.agentReview.seats.map(
        (s) =>
          `| \`${s.seat}\` | \`${s.provider}\` | ${s.verdict === "approve" ? "✅ Approve" : "⚠️ Request Changes"} | ${s.summary} |`,
      ),
    );
    const findings = bundle.agentReview.seats.flatMap((s) =>
      s.findings
        .filter((f) => f.severity !== "info")
        .map(
          (f) =>
            `- **${f.severity}** [${s.seat}] \`${f.file}\`: ${f.evidence} → ${f.recommendation}`,
        ),
    );
    if (findings.length > 0) {
      lines.push("", "#### Review Findings", ...findings);
    }
  }

  lines.push(
    "",
    `<sub>Generated at ${bundle.generatedAt} by c0mpiled Software Factory (schema v${bundle.schemaVersion})</sub>`,
  );

  return lines.join("\n");
}

async function main() {
  const policy = loadPolicy();
  const filesArg = getArgValue("--files");
  const baseRef = getArgValue("--base");

  const changedFiles = filesArg
    ? filesArg
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : baseRef
      ? getChangedFilesFromGit(baseRef)
      : [];

  const staticQaPassed = getArgValue("--static-qa") !== "fail";
  const oraclesPassed = getArgValue("--oracles") !== "fail";
  const empiricalPassed = getArgValue("--empirical") !== "fail";
  const mockReviewCritical = process.argv.includes("--mock-review-critical");

  const layerSet = new Set<RiskLayer>(changedFiles.map((f) => classifyFileLayer(f, policy)));
  const touchedLayers = [...layerSet];

  const boundaryCheck = runBoundaryCheck(changedFiles);
  const z3Check = await runZ3PolicyProof();
  const shadow = await runShadowComparison();
  const agentReview = await runAgentReviewPanel({
    baseRef,
    contextText: buildReviewContext(getArgValue("--issue-file")),
    mockCritical: mockReviewCritical,
  });

  const checks: GateCheckResult[] = [
    boundaryCheck,
    {
      name: "static-qa-typecheck-lint",
      passed: staticQaPassed,
      severity: staticQaPassed ? "info" : "blocker",
      summary: staticQaPassed
        ? "TypeScript strict check and oxlint passed."
        : "Static QA failed in upstream CI step.",
    },
    {
      name: "tanstack-oracles",
      passed: oraclesPassed,
      severity: oraclesPassed ? "info" : "blocker",
      summary: oraclesPassed
        ? "@tanstack/oracles laws and calibration mutants passed."
        : "@tanstack/oracles verification failed in upstream CI step.",
    },
    {
      name: "empirical-verification",
      passed: empiricalPassed,
      severity: empiricalPassed ? "info" : "blocker",
      summary: empiricalPassed
        ? "Production build & empirical smoke verification passed."
        : "Empirical verification failed in upstream CI step.",
    },
    z3Check,
    shadow.check,
    agentReview.check,
  ];

  const decision = decideVerdict({
    touchedImmutable: layerSet.has("IMMUTABLE"),
    touchedProtected: layerSet.has("PROTECTED"),
    touchedUnknown: layerSet.has("UNKNOWN"),
    hasChangedFiles: changedFiles.length > 0,
    boundaryPassed: boundaryCheck.passed,
    staticQaPassed,
    oraclesPassed,
    z3ProofPassed: z3Check.passed,
    empiricalPassed,
    shadowWithinThreshold: shadow.report.withinThreshold,
    agentReviewPassed: agentReview.report.passed,
  });

  const bundle: EvidenceBundle = {
    schemaVersion: "1.1.0",
    generatedAt: new Date().toISOString(),
    commitSha: getCommitSha(),
    verdict: decision.verdict,
    reasons: decision.reasons,
    changedFiles,
    touchedLayers,
    checks,
    shadow: shadow.report,
    agentReview: agentReview.report,
  };

  const reportsDir = resolve(repoRoot(), "factory/reports");
  mkdirSync(reportsDir, { recursive: true });
  writeFileSync(
    resolve(reportsDir, "evidence-bundle.json"),
    `${JSON.stringify(bundle, null, 2)}\n`,
    "utf8",
  );
  writeFileSync(
    resolve(reportsDir, "evidence-bundle.md"),
    `${renderEvidenceMarkdown(bundle)}\n`,
    "utf8",
  );

  console.log(JSON.stringify(bundle, null, 2));

  if (bundle.verdict === "BLOCKED") {
    process.exitCode = 1;
  }
}

await main();
