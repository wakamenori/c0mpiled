#!/usr/bin/env bash
# Human approval for a HUMAN_APPROVAL factory PR: marks the head commit approved, merges, closes the issue.
# Usage: pnpm factory:approve <pr-number> "<one-line review note>"
set -euo pipefail

PR="${1:?usage: factory:approve <pr-number> \"<review note>\"}"
NOTE="${2:?a one-line review note is required}"

read -r HEAD_SHA HEAD_REF < <(gh pr view "$PR" --json headRefOid,headRefName --jq '"\(.headRefOid) \(.headRefName)"')

gh api "repos/{owner}/{repo}/statuses/$HEAD_SHA" \
  -f state=success -f context=factory/human-approval -f description="Approved: ${NOTE:0:120}" >/dev/null
gh pr comment "$PR" --body "Human approval for \`$HEAD_SHA\`: $NOTE"
gh pr edit "$PR" --remove-label needs-human-approval
gh pr merge "$PR" --squash

ISSUE=$(sed -n 's/^factory\/issue-\([0-9][0-9]*\)$/\1/p' <<<"$HEAD_REF")
if [ -n "$ISSUE" ]; then
  gh issue close "$ISSUE" --comment "Merged via PR #$PR after human approval."
fi
