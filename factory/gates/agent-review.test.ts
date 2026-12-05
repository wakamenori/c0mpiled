import { describe, expect, it } from "vitest";
import { WARNING_ESCALATION_THRESHOLD, aggregateSeatResults } from "./agent-review.js";
import type { AgentReviewFinding, AgentReviewSeatResult } from "./types.js";

function finding(severity: AgentReviewFinding["severity"]): AgentReviewFinding {
  return {
    severity,
    file: "apps/web/src/ui/resale/PriceChart.tsx",
    principle: "minimize-reader-load",
    evidence: "duplicated fetch of /api/index",
    recommendation: "read from the shared hook",
  };
}

function seat(...severities: AgentReviewFinding["severity"][]): AgentReviewSeatResult {
  return {
    seat: "simplicity-unslop",
    provider: "claude-code",
    verdict: severities.includes("critical") ? "request_changes" : "approve",
    summary: "review",
    findings: severities.map(finding),
  };
}

describe("aggregateSeatResults", () => {
  it("passes when seats raise only info findings and fewer warnings than the threshold", () => {
    const { check, report } = aggregateSeatResults([seat("info"), seat("warning"), seat()]);
    expect(report.passed).toBe(true);
    expect(check.passed).toBe(true);
    expect(report.warningCount).toBe(1);
  });

  it("escalates when warnings across seats reach the threshold", () => {
    const warnings = Array.from({ length: WARNING_ESCALATION_THRESHOLD }, () => seat("warning"));
    const { check, report } = aggregateSeatResults(warnings);
    expect(report.passed).toBe(false);
    expect(report.criticalCount).toBe(0);
    expect(check.details).toHaveLength(WARNING_ESCALATION_THRESHOLD);
  });

  it("escalates on a single critical finding", () => {
    const { report } = aggregateSeatResults([seat("critical"), seat(), seat()]);
    expect(report.passed).toBe(false);
    expect(report.criticalCount).toBe(1);
  });
});
