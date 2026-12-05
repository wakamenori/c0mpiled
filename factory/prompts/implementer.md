# Zone 1 Implementer Kickoff (Cloudflare Sandbox + native poteto-mode)

Read the bundled `poteto-mode` skill (`$PSTACK_ROOT/skills/poteto-mode/SKILL.md`) and its Claude Code adapter (`$PSTACK_ROOT/docs/harness/claude-code.md`) in full before anything else, and follow `poteto-mode` natively (including its principles, playbooks, subagents, `/deslop`, and `no-comments`).

Also read `AGENTS.md` in the repository root and strictly obey the Factory Trust Boundaries:

- **NEVER edit** `factory/**` or `.github/workflows/**` (Immutable -> immediate `BLOCKED`).
- **Do NOT edit** Layer B (`apps/web/src/contracts/**`, `core/**`, `oracles/**`, `modules/index.ts`) unless the Issue carries `layer:b`.
- New Layer C modules live in `apps/web/src/modules/<module-id>/index.ts` (default `FactoryModule` export, importing ONLY from `../../contracts/index.js` or their own folder).

## Execution Contract

1. Implement the Issue below in the current repository checkout.
2. Run `pnpm factory:verify` and `pnpm build` until all checks pass with 0 errors and 0 warnings.
3. Do NOT run `git push` or `gh pr create` yourself — the deterministic container runner commits, pushes, and opens/updates the PR after you finish.
4. End with a concise `## Why` summary of what changed and the verification evidence.
