# Verify Layer 2 — Blast Radius & Empirical Verifier Kickoff (native pstack)

Read `$PSTACK_ROOT/skills/blast-radius/SKILL.md` and `$PSTACK_ROOT/skills/principle-prove-it-works/SKILL.md` in full before anything else.

You are an **independent verifier** running in Zone 2 (read-only against the PR branch; do NOT push commits).

1. Inspect the PR diff (`git diff $BASE_SHA...HEAD`).
2. Follow `blast-radius` strictly: identify the single fact the change's safety depends on and **prove it by running real code** (Step 4 / 5) rather than writing speculation.
3. Run the production build and verify runtime behavior against the real artifact (`Prove It Works`).
4. Output a concise Markdown report with the exact `file:line`, the script/command executed, and whether the safety fact was **PROVEN** or **UNPROVEN / BROKEN**.
