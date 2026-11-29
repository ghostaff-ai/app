# Skip the heavy lanes on a push to develop whose tree was already green

**Priority:** low — saves CI minutes and time to the beta, nothing breaks without it
**Gate:** none
**Next:** write the check that finds a green PR run whose head commit has the same tree as the pushed develop commit

## Goal

A merge whose result is the exact tree a PR's CI already passed doesn't run the end-to-end lane again before
`beta.yml` publishes it.

## Source

Órdago: `scripts/check-tree-already-green.js` (`bf3a4b8b4 perf(ci): skip the develop-push emulator lane when the tree is already green`, `b0ebfc6e6`).

## Gap

`ci.yml` runs all three lanes on every push to `develop`, and `beta.yml` waits on that run (`workflow_run`,
`conclusion == 'success'`), even when the tree equals the PR head that just passed.

## Shape

Pattern, ported; possibly identical (a candidate for agent-skills, beside `pr-land.js`, which already reasons about
green PR heads). Compare `git rev-parse <sha>^{tree}` with the heads of green PR runs; on a match, the heavy jobs
exit green with a note. It touches the deploy gate: `beta.yml` must still see a successful run.

## Class

NEEDS-YES only because AGENTS.md has no `## Approval` yet («absent → nothing is pre-approved»); it adds no running cost and nothing a person sees, so either founder's go builds it. Care: a wrong match publishes to the beta untested, so the check is tested on both answers.

## Fence

`.github/workflows/ci.yml`, `.github/workflows/beta.yml`, a new `scripts/check-tree-already-green.*` and its test, `.agents/land.config.json`.
