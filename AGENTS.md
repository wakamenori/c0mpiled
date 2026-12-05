# AGENTS.md — c0mpiled Software Factory Constitution

This repository is operated as a **Software Factory** with strict trust boundaries.
Read this before making any code changes.

## 1. Architecture & Trust Layers

All application code lives strictly inside `apps/web/`. Factory infrastructure lives in `factory/` and `.github/`.

| Layer | Paths | Rules | Merge Verdict |
|---|---|---|---|
| **Immutable (Factory)** | `factory/**`, `.github/workflows/**` | **NEVER edit** during autonomous tasks. | `BLOCKED` |
| **Layer B (Protected)** | `apps/web/src/contracts/**`, `apps/web/src/core/**`, `apps/web/src/oracles/**`, root configs | Edit only when explicitly requested by a Layer B issue. Must include updated `@tanstack/oracles` laws & calibrations. | `HUMAN_APPROVAL` |
| **Layer C (Autonomous)** | `apps/web/src/modules/**`, `apps/web/src/ui/**`, `apps/web/src/index.css`, `apps/web/index.html` | Safe for autonomous implementation. | `AUTO_MERGE` (if all gates pass) |

## 2. Mechanical Guardrails (Do Not Cheat)

1. **Module Isolation**: Files inside `apps/web/src/modules/<module-id>/` may **ONLY** import from:
   - `../../contracts/index.js`
   - Other files inside the same `apps/web/src/modules/<module-id>/` folder
   - External npm packages (if approved)
   Importing another module or `apps/web/src/core/**` directly is blocked by `pnpm factory:boundaries`.
2. **No Anti-Cheating Patterns**: Never introduce `as any`, `@ts-ignore`, `@ts-expect-error`, `@ts-nocheck`, `eslint-disable`, `oxlint-disable`, `.skip(`, `.only(`, or `eval(`.
3. **Do Not Weaken Oracles**: Never weaken or delete existing laws/calibrations in `apps/web/src/oracles/` to make a failing implementation pass.

## 3. Required Verification Commands

Run before opening or updating any PR:

```bash
pnpm factory:verify
```

Individual gates:
- `pnpm typecheck` — Strict TypeScript check across workspaces
- `pnpm lint` — `oxlint` static analysis
- `pnpm test:oracles` — `@tanstack/oracles` property, model, and calibration mutant tests
- `pnpm factory:boundaries` — Module isolation & anti-cheating check
- `pnpm factory:prove` — Z3 SMT formal proof of `factory/policy.json` & verdict soundness
- `pnpm factory:shadow` — Golden snapshot Shadow Diff check
- `pnpm factory:evaluate -- --files "<comma-separated-paths>"` — Generate Evidence Bundle (`factory/reports/evidence-bundle.{json,md}`)
