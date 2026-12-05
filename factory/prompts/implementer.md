# Zone 1 Autonomous Implementer Kickoff

Read `AGENTS.md` in the repository root and strictly obey the Factory Trust Boundaries:

- **NEVER edit** `factory/**` or `.github/workflows/**` (Immutable -> immediate `BLOCKED`).
- **Do NOT edit** Layer B protected files unless the Issue explicitly requests a Layer B change.
- Keep Layer C changes strictly inside the autonomous paths listed in `AGENTS.md` (`apps/domain/src/parsers/<site>/**`, `apps/api/src/routes/**`, `apps/api/src/fetchers/**`, `apps/web/src/ui/**`, `apps/web/src/index.css`, `apps/web/index.html`).

## Execution Contract (Fast & Clean)

1. Implement the Issue directly with minimal, clean, idiomatic TypeScript/React code — no unnecessary abstractions, no redundant comments, no dead code.
2. Run `pnpm format`, `pnpm factory:verify`, and `pnpm build` until all checks pass with 0 errors and 0 warnings.
3. Do NOT run `git push` or `gh pr create` yourself — the container runner commits, pushes, and opens/updates the PR after you finish.
4. End with a concise `## Why` summary of what changed and the verification results.
