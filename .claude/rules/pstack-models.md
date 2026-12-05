# Project override: in this repo, these role lines replace every line in ~/.claude/rules/pstack-models.md, including its codex roles. A role missing here falls back to the skill default, not the global file.
# pstack model configuration. One line per role. Delete a line to fall back to the skill default.
# `<model> <effort>` such as `opus low`: spawn with Agent `model` and `effort`. `opus` is Opus 5.5.
# Panel lists run one subagent per entry.
# budget: small (low)
feature, refactoring: opus low
bug-fix: opus low
perf-issue: opus low
hillclimb: opus low
judgment and prose: opus low
hardest tasks: opus low
how explorer: opus low
how explainer: opus low
why investigators: opus low
why synthesizer: opus low
reflect tooling: opus low
reflect judgment, divergent, synthesizer: opus low
arena runners: opus low
arena cross-judge pool: opus low
swarm workers: opus low
architect runners: opus low
interrogate reviewers: opus low
