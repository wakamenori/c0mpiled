# c0mpiled — Software Factory Architecture

This document is the canonical architecture specification for the **c0mpiled Software Factory**.

---

## 1. Core Thesis & Trust Layers

All product/application code is strictly contained inside `apps/web/`. Factory governance, verification gates, prompts, and CI live independently in `factory/` and `.github/`.

| Trust Layer | Paths | Mutability | Merge Verdict |
|---|---|---|---|
| **Immutable (Factory)** | `factory/**`, `.github/workflows/**` | Never modified by autonomous agents | `BLOCKED` (immediate, no retry) |
| **Layer B (Protected)** | `apps/web/src/contracts/**`, `apps/web/src/core/**`, `apps/web/src/oracles/**`, root configs | Modified only on Layer B issues with updated `@tanstack/oracles` laws & calibrations | `HUMAN_APPROVAL` |
| **Layer C (Autonomous)** | `apps/web/src/modules/**`, `apps/web/src/ui/**`, `apps/web/src/index.css`, `apps/web/index.html` | Autonomous implementation & parallel shipping | `AUTO_MERGE` (when all gates pass) |

### Conflict-Free Parallelism (`Separate Before Serializing Shared State`)
Layer C modules live at `apps/web/src/modules/<module-id>/index.ts` and are discovered automatically without editing a shared manual registry file. Parallel PRs adding or fixing different modules never conflict with each other.

---

## 2. Execution Topology (Two-Zone Isolation)

```text
[GitHub Issue + factory:ready]
         │ (GitHub Webhook)
         ▼
┌────────────────────────────────────────────────────────────────┐
│ Zone 1: Untrusted Implementation (Cloudflare Workers + Sandbox)│
│  - Container bakes in full `pstack` / `poteto-mode` skills     │
│  - Fresh LLM session per attempt (Claude Code CLI)             │
│  - Parent agent runs native `poteto-mode` (playbooks,          │
│    subagents, local pnpm factory:verify, /deslop)              │
│  - Permissions: feature branch push & PR creation ONLY         │
│  - No merge rights; no factory/** or .github/** write rights   │
└───────────────────────────────┬────────────────────────────────┘
                                │ Push & Open/Update PR
                                ▼
┌────────────────────────────────────────────────────────────────┐
│ Zone 2: Trusted Independent Verification (GitHub Actions)      │
│  Layer 1 — Deterministic Gates (0 AI cost, fast fail)          │
│    • Boundary & Anti-Cheating Guardrail                        │
│    • Strict TypeScript + oxlint                                │
│    • @tanstack/oracles (Laws, Models, Calibrations)            │
│    • Z3 SMT Formal Policy Proof (6 safety theorems)            │
│    • Golden Snapshot Shadow Diff                               │
│  Layer 2 — Agent-Driven Empirical Verification (Prove It Works)│
│    • Real browser / UI smoke check & adversarial test probes   │
│  Layer 3 — Multi-Perspective Agent Review Panel (poteto-mode)  │
│    • 3-seat parallel LLM API review (Simplicity / Adversarial  │
│      & Spec / Blast Radius & Idempotency) -> structured JSON   │
│  Output: Evidence Bundle (JSON + MD) -> PR Comment & Verdict   │
└───────────────────────────────┬────────────────────────────────┘
                                │ Signed POST /events/ci-complete
                                ▼
┌────────────────────────────────────────────────────────────────┐
│ Orchestrator & State Store (Cloudflare Worker + Durable Object)│
│  - AUTO_MERGE      -> Merge & deploy to Cloudflare Pages       │
│  - HUMAN_APPROVAL  -> Hold with Evidence Bundle                │
│  - IMMUTABLE_TAMPER-> BLOCKED (stop immediately, no retry)     │
│  - Fixable Failure / Critical Review Finding:                  │
│      attempt < 2  -> Spawn Fresh Sandbox session on same branch│
│      attempt >= 2 -> Attack the Premise audit -> HUMAN_APPROVAL│
└────────────────────────────────────────────────────────────────┘
```

---

## 3. Session Lifecycle & Retry Policy (`poteto-mode`)

- **Persisted across retries**: Git branch (`factory/issue-<N>`), Durable Object run state (`attempt`, prior summaries, gate failures).
- **Reset every attempt**: LLM conversation context and Sandbox container (**Fresh subagents by default**).
- **Attack the Premise**: If two consecutive attempts fail the same gate or critical finding, the factory refuses a 3rd blind patch. Instead it runs a fresh Premise Auditor session to inspect whether the Issue spec or underlying assumption is broken, posts the diagnosis, and escalates to `HUMAN_APPROVAL`.
- **Encode Lessons in Structure**: Recurring findings from the probabilistic Agent Review Panel are promoted into deterministic rules (`forbiddenPatterns`, boundary checks, or `@tanstack/oracles` laws) via Layer B improvement issues.

---

## 4. Deployment & Observability

- **Web App Hosting**: Cloudflare Pages (auto-deployed from `main`).
- **Factory Run History & KPI Store**: Cloudflare Worker Durable Object (SQLite), exposed via JSON API to the Factory Control Plane view in `apps/web`.
- **Authentication Isolation**:
  - Sandbox (Zone 1): Fine-grained PAT / GitHub App scoped to feature-branch push & PR creation (triggers Actions without holding merge permission).
  - CI (Zone 2): `GITHUB_TOKEN` for PR comments, labels, and auto-merge.

