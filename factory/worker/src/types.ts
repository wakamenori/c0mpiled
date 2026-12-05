import type { SandboxContainer } from "./sandbox-container.js";

export type RunState =
  | "QUEUED"
  | "IMPLEMENTING"
  | "VERIFYING"
  | "ATTACK_PREMISE"
  | "WAITING_HUMAN"
  | "SHIPPED"
  | "BLOCKED";

export interface TimelineEvent {
  readonly at: string;
  readonly state: RunState;
  readonly note: string;
}

export interface FactoryRunRecord {
  readonly issueNumber: number;
  readonly issueTitle: string;
  readonly issueBody: string;
  readonly branch: string;
  readonly prNumber: number | null;
  readonly attempt: number;
  readonly state: RunState;
  readonly lastVerdict: "BLOCKED" | "HUMAN_APPROVAL" | "AUTO_MERGE" | null;
  readonly lastSummary: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly timeline: readonly TimelineEvent[];
}

export interface CiEvidenceSummary {
  readonly verdict: "BLOCKED" | "HUMAN_APPROVAL" | "AUTO_MERGE";
  readonly reasons: readonly string[];
  readonly touchedLayers: readonly string[];
  readonly checks: readonly {
    readonly name: string;
    readonly passed: boolean;
    readonly summary: string;
    readonly details?: readonly string[];
  }[];
  readonly agentReview?: {
    readonly passed: boolean;
    readonly criticalCount: number;
  } | null;
}

export interface CiCompletePayload {
  readonly prNumber: number;
  readonly headRef: string;
  readonly evidence: CiEvidenceSummary;
}

export interface KpiSnapshot {
  readonly totalRuns: number;
  readonly shippedCount: number;
  readonly firstPassShippedCount: number;
  readonly humanApprovalCount: number;
  readonly blockedCount: number;
  readonly touchlessShipRate: number;
  readonly firstPassYield: number;
  readonly avgAttempts: number;
}

export interface Env {
  readonly SANDBOX: DurableObjectNamespace<SandboxContainer>;
  readonly ORCHESTRATOR: DurableObjectNamespace;
  readonly GITHUB_REPO: string;
  readonly MAX_RETRIES: string;
  readonly GITHUB_TOKEN: string;
  readonly ANTHROPIC_API_KEY: string;
  readonly GITHUB_WEBHOOK_SECRET?: string;
  readonly FACTORY_WEBHOOK_SECRET?: string;
}
