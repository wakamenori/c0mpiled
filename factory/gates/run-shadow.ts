import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { FactoryModule } from "../../apps/web/src/contracts/index.js";
import { evaluateModules } from "../../apps/web/src/core/index.js";
import { loadPolicy, repoRoot } from "./policy-engine.js";
import type { GateCheckResult, ShadowDiffReport, ShadowSampleResult } from "./types.js";

interface BaselineFile {
  readonly version: string;
  readonly samples: readonly {
    readonly requestId: string;
    readonly payload: Readonly<Record<string, unknown>>;
    readonly expectedStatus: string;
    readonly expectedValue: number | null;
  }[];
}

async function discoverLayerCModules(): Promise<FactoryModule[]> {
  const modulesDir = resolve(repoRoot(), "apps/web/src/modules");
  const entryFiles = readdirSync(modulesDir)
    .toSorted((a, b) => a.localeCompare(b))
    .map((entry) => resolve(modulesDir, entry))
    .filter((dirPath) => statSync(dirPath).isDirectory())
    .map((dirPath) => resolve(dirPath, "index.ts"))
    .filter((entryFile) => existsSync(entryFile));

  const loadedModules = await Promise.all(
    entryFiles.map(
      (entryFile) =>
        import(pathToFileURL(entryFile).href) as Promise<{
          default?: FactoryModule;
        }>,
    ),
  );

  return loadedModules
    .map((loaded) => loaded.default)
    .filter((mod): mod is FactoryModule => Boolean(mod));
}

export async function runShadowComparison(): Promise<{
  check: GateCheckResult;
  report: ShadowDiffReport;
}> {
  const policy = loadPolicy();
  const baselinePath = resolve(repoRoot(), "factory/baselines/shadow-baseline.json");
  const baseline = JSON.parse(readFileSync(baselinePath, "utf8")) as BaselineFile;
  const registeredModules = await discoverLayerCModules();

  const samples: ShadowSampleResult[] = [];
  let maxDeltaRatio = 0;
  let errorCount = 0;

  for (const sample of baseline.samples) {
    const summary = evaluateModules(registeredModules, {
      requestId: sample.requestId,
      payload: sample.payload,
    });

    const actualValue = summary.aggregatedValue;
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
      ? `Shadow diff within threshold across ${registeredModules.length} auto-discovered modules (maxDelta=${(maxDeltaRatio * 100).toFixed(2)}% <= ${(policy.shadowThresholds.maxDeltaRatio * 100).toFixed(2)}%, errors=${errorCount}).`
      : `Shadow diff EXCEEDED threshold (maxDelta=${(maxDeltaRatio * 100).toFixed(2)}% > ${(policy.shadowThresholds.maxDeltaRatio * 100).toFixed(2)}%, errors=${errorCount}). Escalating to HUMAN_APPROVAL.`,
    details: samples.map(
      (s) =>
        `${s.requestId}: status ${s.expectedStatus} -> ${s.actualStatus}, value ${String(s.expectedValue)} -> ${String(s.actualValue)} (delta ${(s.deltaRatio * 100).toFixed(2)}%)`,
    ),
  };

  return { check, report };
}

// CLI entry point
if (import.meta.url === `file://${process.argv[1]}`) {
  const { check, report } = await runShadowComparison();
  console.log(JSON.stringify({ check, report }, null, 2));
  if (!check.passed) {
    process.exitCode = 1;
  }
}
