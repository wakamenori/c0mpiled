export type Verdict = "BLOCKED" | "HUMAN_APPROVAL" | "AUTO_MERGE";

export type RiskLayer = "IMMUTABLE" | "PROTECTED" | "AUTONOMOUS" | "UNKNOWN";

export interface ForbiddenPatternRule {
  readonly id: string;
  readonly pattern: string;
  readonly reason: string;
  readonly guidance: string;
}

export interface FactoryPolicy {
  readonly version: string;
  readonly immutablePaths: readonly string[];
  readonly protectedPaths: readonly string[];
  readonly autonomousPaths: readonly string[];
  readonly forbiddenPatterns: readonly ForbiddenPatternRule[];
  readonly shadowThresholds: {
    readonly maxDeltaRatio: number;
    readonly maxErrorCount: number;
  };
  readonly retryPolicy: {
    readonly maxRetries: number;
  };
}

export interface GateCheckResult {
  readonly name: string;
  readonly passed: boolean;
  readonly severity: "blocker" | "warning" | "info";
  readonly summary: string;
  readonly details?: readonly string[];
}

export interface ShadowSampleResult {
  readonly requestId: string;
  readonly expectedValue: number | null;
  readonly actualValue: number | null;
  readonly expectedStatus: string;
  readonly actualStatus: string;
  readonly deltaRatio: number;
  readonly withinThreshold: boolean;
}

export interface ShadowDiffReport {
  readonly maxDeltaRatio: number;
  readonly maxAllowedDeltaRatio: number;
  readonly errorCount: number;
  readonly maxAllowedErrors: number;
  readonly withinThreshold: boolean;
  readonly samples: readonly ShadowSampleResult[];
}

export interface AgentReviewFinding {
  readonly severity: "critical" | "warning" | "info";
  readonly file: string;
  readonly principle: string;
  readonly evidence: string;
  readonly recommendation: string;
}

export interface AgentReviewSeatResult {
  readonly seat: string;
  readonly provider: string;
  readonly loadedPstackSkills?: readonly string[];
  readonly verdict: "approve" | "request_changes";
  readonly summary: string;
  readonly findings: readonly AgentReviewFinding[];
}

export interface AgentReviewReport {
  readonly mode: "live" | "mock" | "skipped_no_api_key" | "skipped_empty_diff";
  readonly passed: boolean;
  readonly criticalCount: number;
  readonly warningCount: number;
  readonly seats: readonly AgentReviewSeatResult[];
}

export interface VerdictInput {
  readonly touchedImmutable: boolean;
  readonly touchedProtected: boolean;
  readonly touchedUnknown: boolean;
  readonly hasChangedFiles: boolean;
  readonly boundaryPassed: boolean;
  readonly staticQaPassed: boolean;
  readonly oraclesPassed: boolean;
  readonly z3ProofPassed: boolean;
  readonly empiricalPassed: boolean;
  readonly shadowWithinThreshold: boolean;
  readonly agentReviewPassed: boolean;
}

export interface EvidenceBundle {
  readonly schemaVersion: "1.1.0";
  readonly generatedAt: string;
  readonly commitSha: string;
  readonly verdict: Verdict;
  readonly reasons: readonly string[];
  readonly changedFiles: readonly string[];
  readonly touchedLayers: readonly RiskLayer[];
  readonly checks: readonly GateCheckResult[];
  readonly shadow: ShadowDiffReport | null;
  readonly agentReview: AgentReviewReport | null;
}
