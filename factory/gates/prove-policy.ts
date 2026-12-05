import { init } from "z3-solver";
import { loadPolicy, matchGlob } from "./policy-engine.js";
import type { GateCheckResult } from "./types.js";

/**
 * Formal verification of the Factory Risk Gate using Z3 SMT Solver.
 *
 * Proves 6 safety theorems under the verdict specification (1:1 mirror of `decideVerdict`):
 *   T1: Touching any IMMUTABLE path ALWAYS results in BLOCKED.
 *   T2: Failing any blocker gate (boundary, static QA, oracles, Z3, empirical) ALWAYS results in BLOCKED.
 *   T3: Touching any PROTECTED (Layer B) path can NEVER result in AUTO_MERGE.
 *   T4: Exceeding Shadow diff threshold can NEVER result in AUTO_MERGE.
 *   T5: Critical findings from the Agent Review Panel can NEVER result in AUTO_MERGE.
 *   T6: AUTO_MERGE holds IFF every deterministic, empirical, shadow, and review condition is satisfied and only Layer C paths changed.
 */
export async function runZ3PolicyProof(): Promise<GateCheckResult> {
  const policy = loadPolicy();
  const details: string[] = [];

  if (policy.shadowThresholds.maxDeltaRatio <= 0 || policy.shadowThresholds.maxDeltaRatio > 1) {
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
  const empiricalPassed = Bool.const("empiricalPassed");
  const shadowWithinThreshold = Bool.const("shadowWithinThreshold");
  const agentReviewPassed = Bool.const("agentReviewPassed");

  const isBlocked = Or(
    touchedImmutable,
    Not(boundaryPassed),
    Not(staticQaPassed),
    Not(oraclesPassed),
    Not(z3ProofPassed),
    Not(empiricalPassed),
  );

  const needsHuman = Or(
    touchedProtected,
    touchedUnknown,
    Not(shadowWithinThreshold),
    Not(agentReviewPassed),
    Not(hasChangedFiles),
  );

  const verdict = If(isBlocked, V_BLOCKED, If(needsHuman, V_HUMAN, V_AUTO));

  const theorems = [
    {
      name: "T1_immutable_always_blocked",
      negatedProperty: And(touchedImmutable, verdict.neq(V_BLOCKED)),
    },
    {
      name: "T2_gate_failure_always_blocked",
      negatedProperty: And(
        Or(
          Not(boundaryPassed),
          Not(staticQaPassed),
          Not(oraclesPassed),
          Not(z3ProofPassed),
          Not(empiricalPassed),
        ),
        verdict.neq(V_BLOCKED),
      ),
    },
    {
      name: "T3_protected_layer_b_never_auto_merge",
      negatedProperty: And(touchedProtected, verdict.eq(V_AUTO)),
    },
    {
      name: "T4_shadow_violation_never_auto_merge",
      negatedProperty: And(Not(shadowWithinThreshold), verdict.eq(V_AUTO)),
    },
    {
      name: "T5_agent_review_critical_never_auto_merge",
      negatedProperty: And(Not(agentReviewPassed), verdict.eq(V_AUTO)),
    },
    {
      name: "T6_auto_merge_strict_soundness",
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
            empiricalPassed,
            shadowWithinThreshold,
            agentReviewPassed,
          ),
        ),
      ),
    },
  ];

  const theoremResults = await Promise.all(
    theorems.map(async (theorem) => {
      const solver = new Solver();
      solver.add(theorem.negatedProperty);
      const status = await solver.check();
      return { name: theorem.name, status };
    }),
  );

  for (const { name, status } of theoremResults) {
    if (status !== "unsat") {
      return {
        name: "z3-formal-policy-proof",
        passed: false,
        severity: "blocker",
        summary: `Formal proof FAILED for ${name} (solver returned "${status}").`,
        details: [...details, `Counterexample found for ${name}`],
      };
    }

    details.push(`PROVED (UNSAT counterexample): ${name}`);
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
