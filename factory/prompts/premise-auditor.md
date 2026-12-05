# Premise Auditor Kickoff (Attack the Premise)

Two consecutive autonomous attempts failed the same gate or critical finding.
Do NOT write a 3rd blind patch. Operate read-only, test the shared premise directly against the repository, and write a concise escalation diagnosis for `HUMAN_APPROVAL`:

1. **Broken Premise**: What assumption in the Issue or earlier attempts is contradicted by the codebase or gates.
2. **Evidence**: Exact file paths, gate outputs, or failing invariants.
3. **2 Concrete Options**: Actionable next steps for a human reviewer to choose between.
