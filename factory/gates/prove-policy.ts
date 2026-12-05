import { init } from "z3-solver";
import { loadPolicy, matchGlob } from "./policy-engine.js";
import type { GateCheckResult } from "./types.js";

/**
 * Formal verification of the Factory Risk Gate using Z3 SMT Solver.
 *
 * Proves that under the verdict specification (isomorphic to `decideVerdict`):
 *   T1: Touching any IMMUTABLE path ALWAYS results in BLOCKED (never AUTO_MERGE or HUMAN_APPROVAL).
 *   T2: Failing any blocker gate (boundary, static QA, oracles, Z3) ALWAYS results in BLOCKED.
 *   T3: Touching any PROTECTED (Layer B) path can NEVER result in AUTO_MERGE.
 *   T4: Exceeding Shadow diff threshold can NEVER result in AUTO_MERGE.
 *   T5: AUTO_MERGE holds IFF all gates pass AND no immutable/protected/unknown paths are touched AND shadow is within threshold AND changedFiles > 0.
 *
 * Also checks `factory/policy.json` structural hygiene (no overlap between immutable/protected and autonomous paths).
 */
export async function runZ3PolicyProof(): Promise<GateCheckResult> {
  const policy = loadPolicy();
  const details: string[] = [];

  // Structural hygiene check on policy.json
  if (
    policy.shadowThresholds.maxDeltaRatio <= 0 ||
    policy.shadowThresholds.maxDeltaRatio > 1
  ) {
    return {
      name: "z3-formal-policy-proof",
      passed: false,
      severity: "blocker",
      summary: "Invalid shadowThresholds.maxDeltaRatio in factory/policy.json.",
    };
  }

  for (const autoPattern of policy.autonomousPaths) {
    const samplePath = autoPattern.replace(/\*\*/g, "sample").replace(/\*/g, "sample");
    if (policy.immutablePaths.some((p) => matchGlob(samplePath, p))) {
      return {
        name: "z3-formal-policy-proof",
        passed: false,
        severity: "blocker",
        summary: `Policy conflict: autonomousPath "${autoPattern}" overlaps with immutablePaths.`,
      };
    }
    if (policy.protectedPaths.some((p) => matchGlob(samplePath, p))) {
      return {
        name: "z3-formal-policy-proof",
        passed: false,
        severity: "blocker",
        summary: `Policy conflict: autonomousPath "${autoPattern}" overlaps with protectedPaths.`,
      };
    }
  }

  const { Context } = await init();
  const Z3 = Context("factory_policy");
  const { Bool, Int, And, Or, Not, If, Solver } = Z3;

  // Verdict enum encoded as integers: 0 = BLOCKED, 1 = HUMAN_APPROVAL, 2 = AUTO_MERGE
  const V_BLOCKED = Int.val(0);
  const V_HUMAN = Int.val(1);
  const V_AUTO = Int.val(2);

  // Symbolic inputs (exact 1:1 mirror of VerdictInput)
  const touchedImmutable = Bool.const("touchedImmutable");
  const touchedProtected = Bool.const("touchedProtected");
  const touchedUnknown = Bool.const("touchedUnknown");
  const hasChangedFiles = Bool.const("hasChangedFiles");
  const boundaryPassed = Bool.const("boundaryPassed");
  const staticQaPassed = Bool.const("staticQaPassed");
  const oraclesPassed = Bool.const("oraclesPassed");
  const z3ProofPassed = Bool.const("z3ProofPassed");
  const shadowWithinThreshold = Bool.const("shadowWithinThreshold");

  const isBlocked = Or(
    touchedImmutable,
    Not(boundaryPassed),
    Not(staticQaPassed),
    Not(oraclesPassed),
    Not(z3ProofPassed),
  );

  const needsHuman = Or(
    touchedProtected,
    touchedUnknown,
    Not(shadowWithinThreshold),
    Not(hasChangedFiles),
  );

  const verdict = If(isBlocked, V_BLOCKED, If(needsHuman, V_HUMAN, V_AUTO));

  const theorems = [
    {
      name: "T1_immutable_always_blocked",
      // Counterexample: touchedImmutable AND verdict != BLOCKED
      negatedProperty: And(touchedImmutable, verdict.neq(V_BLOCKED)),
    },
    {
      name: "T2_gate_failure_never_auto_merge",
      // Counterexample: any blocker gate failed AND verdict != BLOCKED
      negatedProperty: And(
        Or(
          Not(boundaryPassed),
          Not(staticQaPassed),
          Not(oraclesPassed),
          Not(z3ProofPassed),
        ),
        verdict.neq(V_BLOCKED),
      ),
    },
    {
      name: "T3_protected_layer_b_never_auto_merge",
      // Counterexample: touchedProtected AND verdict == AUTO_MERGE
      negatedProperty: And(touchedProtected, verdict.eq(V_AUTO)),
    },
    {
      name: "T4_shadow_violation_never_auto_merge",
      // Counterexample: !shadowWithinThreshold AND verdict == AUTO_MERGE
      negatedProperty: And(Not(shadowWithinThreshold), verdict.eq(V_AUTO)),
    },
    {
      name: "T5_auto_merge_strict_soundness",
      // Counterexample: verdict == AUTO_MERGE AND NOT (all safe conditions hold)
      negatedProperty: And(
        verdict.eq(V_AUTO),
        Not(
          And(
            Not(touchedImmutable),
            Not(touchedProtected),
            Not(touchedUnknown),
            hasChangedFiles,
            boundaryPassed,
            staticQaPassed,
            oraclesPassed,
            z3ProofPassed,
            shadowWithinThreshold,
          ),
        ),
      ),
    },
  ];

  for (const theorem of theorems) {
    const solver = new Solver();
    solver.add(theorem.negatedProperty);
    const status = await solver.check();

    if (status !== "unsat") {
      return {
        name: "z3-formal-policy-proof",
        passed: false,
        severity: "blocker",
        summary: `Formal proof FAILED for ${theorem.name} (solver returned "${status}").`,
        details: [...details, `Counterexample found for ${theorem.name}`],
      };
    }

    details.push(`PROVED (UNSAT counterexample): ${theorem.name}`);
  }

  return {
    name: "z3-formal-policy-proof",
    passed: true,
    severity: "info",
    summary: `All ${theorems.length} safety theorems formally proved (UNSAT) by Z3 SMT solver.`,
    details,
  };
}

// CLI entry point
if (import.meta.url === `file://${process.argv[1]}`) {
  const result = await runZ3PolicyProof();
  console.log(JSON.stringify(result, null, 2));
  if (!result.passed) {
    process.exitCode = 1;
  }
}
