import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { asGpuModelId, buildMarketSnapshot, registeredParsers } from "@c0mpiled/domain";
import { loadPolicy, repoRoot } from "./policy-engine.js";
import type { GateCheckResult, ShadowDiffReport, ShadowSampleResult } from "./types.js";

interface BaselineFile {
  readonly version: string;
  readonly samples: readonly {
    readonly requestId: string;
    readonly gpuModelId: string;
    readonly pages: Readonly<Record<string, string>>;
    readonly expectedStatus: string;
    readonly expectedValue: number | null;
  }[];
}

export async function runShadowComparison(): Promise<{
  check: GateCheckResult;
  report: ShadowDiffReport;
}> {
  const policy = loadPolicy();
  const baselinePath = resolve(repoRoot(), "factory/baselines/shadow-baseline.json");
  const baseline = JSON.parse(readFileSync(baselinePath, "utf8")) as BaselineFile;

  const samples: ShadowSampleResult[] = [];
  let maxDeltaRatio = 0;
  let errorCount = 0;

  for (const sample of baseline.samples) {
    const gpuModelId = asGpuModelId(sample.gpuModelId);
    const rawListings = registeredParsers.flatMap((parser) =>
      parser.parse({
        siteId: parser.siteId,
        gpuModelId,
        url: `https://shadow.local/${parser.siteId}`,
        html: sample.pages[parser.siteId] ?? "",
        fetchedAt: 1_700_000_000_000,
      }),
    );

    const summary = buildMarketSnapshot(gpuModelId, rawListings);
    const actualValue = summary.medianPriceJpy;
    const actualStatus = summary.status;

    let deltaRatio = 0;
    let statusMismatch = actualStatus !== sample.expectedStatus;

    if (sample.expectedValue === null && actualValue === null) {
      deltaRatio = 0;
    } else if (sample.expectedValue === null || actualValue === null) {
      deltaRatio = 1;
      statusMismatch = true;
    } else {
      deltaRatio =
        Math.abs(actualValue - sample.expectedValue) /
        Math.max(Math.abs(sample.expectedValue), Number.EPSILON);
    }

    if (statusMismatch) {
      errorCount += 1;
    }

    if (deltaRatio > maxDeltaRatio) {
      maxDeltaRatio = deltaRatio;
    }

    const withinThreshold = !statusMismatch && deltaRatio <= policy.shadowThresholds.maxDeltaRatio;

    samples.push({
      requestId: sample.requestId,
      expectedValue: sample.expectedValue,
      actualValue,
      expectedStatus: sample.expectedStatus,
      actualStatus,
      deltaRatio: Number(deltaRatio.toFixed(6)),
      withinThreshold,
    });
  }

  const withinThreshold =
    errorCount <= policy.shadowThresholds.maxErrorCount &&
    maxDeltaRatio <= policy.shadowThresholds.maxDeltaRatio;

  const report: ShadowDiffReport = {
    maxDeltaRatio: Number(maxDeltaRatio.toFixed(6)),
    maxAllowedDeltaRatio: policy.shadowThresholds.maxDeltaRatio,
    errorCount,
    maxAllowedErrors: policy.shadowThresholds.maxErrorCount,
    withinThreshold,
    samples,
  };

  const check: GateCheckResult = {
    name: "shadow-diff-comparison",
    passed: withinThreshold,
    severity: withinThreshold ? "info" : "warning",
    summary: withinThreshold
      ? `Shadow diff within threshold across ${registeredParsers.length} marketplace parsers (maxDelta=${(maxDeltaRatio * 100).toFixed(2)}% <= ${(policy.shadowThresholds.maxDeltaRatio * 100).toFixed(2)}%, errors=${errorCount}).`
      : `Shadow diff EXCEEDED threshold (maxDelta=${(maxDeltaRatio * 100).toFixed(2)}% > ${(policy.shadowThresholds.maxDeltaRatio * 100).toFixed(2)}%, errors=${errorCount}). Escalating to HUMAN_APPROVAL.`,
    details: samples.map(
      (s) =>
        `${s.requestId}: status ${s.expectedStatus} -> ${s.actualStatus}, value ${String(s.expectedValue)} -> ${String(s.actualValue)} (delta ${(s.deltaRatio * 100).toFixed(2)}%)`,
    ),
  };

  return { check, report };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { check, report } = await runShadowComparison();
  console.log(JSON.stringify({ check, report }, null, 2));
  if (!check.passed) {
    process.exitCode = 1;
  }
}
