# c0mpiled — Software Factory Scaffold

A hackathon-ready **Software Factory** repository designed around strict trust boundaries, independent verification gates, formal policy proofs, and autonomous Layer C shipping.

All application code is contained inside [`apps/web/`](apps/web/), while the factory governance, gates, and CI live independently in [`factory/`](factory/) and [`.github/`](.github/).

## Repository Layout

```text
c0mpiled/
├── AGENTS.md                        # AI agent constitution & verification contract
├── factory/                         # Immutable Factory Infrastructure
│   ├── policy.json                  # SSOT: immutable/protected/autonomous paths, anti-cheat rules, Shadow thresholds
│   ├── baselines/                   # Golden snapshots for Shadow Diff comparison
│   └── gates/
│       ├── policy-engine.ts         # Deterministic 3-way verdict engine
│       ├── check-boundaries.ts      # Module isolation & anti-cheating guardrail
│       ├── prove-policy.ts          # Z3 SMT formal proof of Risk Gate soundness (5 safety theorems)
│       ├── run-shadow.ts            # Shadow Diff runner against golden baseline
│       └── evaluate-pr.ts           # Evidence Bundle (JSON + Markdown) generator
├── .github/
│   ├── ISSUE_TEMPLATE/              # Structured specs for Layer C (Autonomous) & Layer B (Core/Law)
│   └── workflows/factory-ci.yml     # Independent verification CI + PR Evidence Bundle comment + 3-way routing
└── apps/
    └── web/                         # Vite + React + TypeScript application (self-contained)
        └── src/
            ├── contracts/           # Layer B (Protected): SSOT types & branded primitives
            ├── core/                # Layer B (Protected): Deterministic kernel & invariants
            ├── oracles/             # Layer B (Protected): @tanstack/oracles laws, models & calibrations
            ├── modules/             # Layer C (Autonomous): Isolated 1-folder-per-module features
            └── ui/                  # Layer C (Autonomous): React UI
```

## Quick Start

```bash
pnpm install
pnpm factory:verify
pnpm dev
```

## Simulate the 3 Factory Verdicts Locally

```bash
# 1. AUTO_MERGE — Layer C module change, all gates green
pnpm factory:evaluate -- --files "apps/web/src/modules/sample-alpha/index.ts"

# 2. HUMAN_APPROVAL — Layer B core/oracle change
pnpm factory:evaluate -- --files "apps/web/src/core/index.ts"

# 3. BLOCKED — Immutable factory/CI tampering
pnpm factory:evaluate -- --files "factory/policy.json"
```

Generated Evidence Bundles are written to `factory/reports/evidence-bundle.json` and `factory/reports/evidence-bundle.md`.
