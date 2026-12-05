# AGENTS.md — c0mpiled Software Factory Constitution

This repository is operated as a **Software Factory** with strict trust boundaries.
Read this before making any code changes.

## 1. Architecture & Trust Layers

All application code lives strictly inside `apps/` (`apps/domain`, `apps/api`, `apps/web`). Factory infrastructure lives in `factory/` and `.github/`.

| Layer | Paths | Rules | Merge Verdict |
|---|---|---|---|
| **Immutable (Factory)** | `factory/**`, `.github/workflows/**` | **NEVER edit** during autonomous tasks. | `BLOCKED` |
| **Layer B (Protected)** | `apps/domain/src/{contracts,core,oracles}/**`, `apps/domain/src/parsers/index.ts`, `apps/api/src/db/**`, `apps/api/drizzle/**`, `apps/api/src/index.ts`, `apps/web/src/lib/**`, root configs | Edit only when explicitly requested by a Layer B issue. Must include updated `@tanstack/oracles` laws & calibrations or Drizzle migration SQL. | `HUMAN_APPROVAL` |
| **Layer C (Autonomous)** | `apps/domain/src/parsers/<site>/**`, `apps/api/src/routes/**`, `apps/api/src/fetchers/**`, `apps/web/src/ui/**`, `apps/web/src/index.css`, `apps/web/index.html` | Safe for autonomous implementation. | `AUTO_MERGE` (if all gates pass) |

## 2. Mechanical Guardrails (Do Not Cheat)

1. **Parser Isolation**: Files inside `apps/domain/src/parsers/<site>/` may **ONLY** import from `../../contracts/index.js` or files inside the same `<site>/` folder.
2. **Database & Migrations**: Always define tables in `apps/api/src/db/schema.ts` and generate SQL migrations via `pnpm db:generate`. Never edit existing applied migration SQL files.
3. **Frontend ↔ API Boundary**: UI components in `apps/web/src/ui/` must talk to the backend via `apps/web/src/lib/api.ts` (Hono RPC).
4. **No Anti-Cheating Patterns**: Never introduce `as any`, `@ts-ignore`, `@ts-expect-error`, `@ts-nocheck`, `eslint-disable`, `oxlint-disable`, `.skip(`, `.only(`, or `eval(`.
5. **Do Not Weaken Oracles**: Never weaken or delete existing laws/calibrations in `apps/domain/src/oracles/`.

## 3. Required Verification Commands

Run before opening or updating any PR:

```bash
pnpm factory:verify
```

Individual gates:
- `pnpm format:check` — `oxfmt` formatting check (`pnpm format` to auto-fix)
- `pnpm typecheck` — Strict TypeScript check across all workspaces
- `pnpm lint` — `oxlint --deny-warnings` (195+ rules, 0 warnings allowed)
- `pnpm deadcode` — `knip` unused files/exports/dependencies check
- `pnpm test` — Unit, real-SQLite API integration, and `@tanstack/oracles` tests
- `pnpm factory:boundaries` — Parser isolation & anti-cheating check
- `pnpm factory:prove` — Z3 SMT formal proof of `factory/policy.json` (6 safety theorems)
- `pnpm factory:shadow` — Golden GPU snapshot Shadow Diff check
