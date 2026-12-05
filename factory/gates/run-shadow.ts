import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  computeResaleIndexValue,
  getResaleParser,
  type IsoDate,
  type ResaleCondition,
  type ResaleSkuId,
  type ResaleTransactionSourceId,
} from "@c0mpiled/domain";
import { loadPolicy, repoRoot } from "./policy-engine.js";
import type { GateCheckResult, ShadowDiffReport, ShadowSampleResult } from "./types.js";

const SHADOW_SOURCES: readonly ResaleTransactionSourceId[] = ["mercari", "yahoo_auctions"];

interface BaselineFile {
  readonly version: string;
  readonly samples: readonly {
    readonly requestId: string;
    readonly skuId: ResaleSkuId;
    readonly condition: ResaleCondition;
    readonly asOf: IsoDate;
    readonly pages: Readonly<Partial<Record<ResaleTransactionSourceId, string>>>;
    readonly expectedStatus: string;
    readonly expectedValue: number | null;
  }[];
}

function indexStatus(value: { valueJpy: number | null; provisional: boolean }): string {
  if (value.valueJpy === null) return "empty";
  return value.provisional ? "provisional" : "live";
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
    const transactions = SHADOW_SOURCES.flatMap(
      (sourceId) =>
        getResaleParser(sourceId)?.parse({
          sourceId,
          skuId: sample.skuId,
          url: `https://shadow.local/${sourceId}`,
          html: sample.pages[sourceId] ?? "",
          fetchedAt: 1_700_000_000_000,
        }).transactions ?? [],
    ).map((t) => ({ ...t, riskScore: 0 }));

    const indexValue = computeResaleIndexValue(
      { skuId: sample.skuId, condition: sample.condition },
      sample.asOf,
      transactions,
      null,
    );
    const actualValue = indexValue.valueJpy;
    const actualStatus = indexStatus(indexValue);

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
      ? `Shadow diff within threshold across ${baseline.samples.length} resale samples (maxDelta=${(maxDeltaRatio * 100).toFixed(2)}% <= ${(policy.shadowThresholds.maxDeltaRatio * 100).toFixed(2)}%, errors=${errorCount}).`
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
