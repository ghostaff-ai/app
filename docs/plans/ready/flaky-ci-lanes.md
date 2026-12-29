# CI lanes that fail on slow runners

**Priority:** medium — on 2026-12-17 every PR landing that afternoon (#328 and three others) needed a rerun, so `pr:land` took hours, not minutes
**Gate:** none
**Next:** Álvaro reviews [agent-skills#35](https://github.com/ghostaff-ai/agent-skills/pull/35), the `pr:land` half of option 1 (§ Chosen, 2026-12-23; opened 2026-12-29); once merged, a founder bumps `.agents/_shared` here and adds `afterRebase` to `.agents/land.config.json`; agents may not push either

Seen on 2026-12-17:

- **End-to-end (Android)** was cancelled at its 60-minute limit on several branches at once (feat/cerebro-gaps, feat/team-shape, fix/helpers-review). The same 13 flows pass locally in about 13 minutes, so the time goes to the runner: emulator boot, the build, or a flow that waits without a bound.
- **Typecheck and unit tests** failed once on PR #328 because one test in `apps/mobile/__tests__/` for `TeamBoard` ran past jest's 5-second default. All 36 of its tests pass locally. A test that depends on runner speed is a flaky test: find what it waits on (an animation, a real timer) and use fake timers or a bounded wait.
- GitHub refused the merge of a green, clean PR #328 four times with a GraphQL «Something went wrong» error, then accepted it. Nothing to fix in the repo; noted so the next agent doesn't chase it.

## Measured, 2026-12-23

Every `ci.yml` run from 2026-12-17 to 2026-12-23 12:00 (381 runs, every branch), job by job, with the failing
step and its log line. By the agente desarrollo de Ghostaff.

- **The 60-minute limit has not been hit since.** End-to-end (Android): 196 green runs, median 31–37 min a day,
  slowest 39.9 min; no run, green, red or cancelled, reached 59 min. Its 101 cancellations are the concurrency group
  replacing a run with the branch's newer push, not the limit. Nothing to do here unless it comes back; the median
  creeping from 30.5 (17 Dec) to 37 min (22 Dec) is worth a look if it passes ~45.
- **The `TeamBoard` timeout is gone.** Last seen 2026-12-18 (three runs, the last on `desarrollo/app-manifest-ci`);
  6b0c392 fixed it and no unit run has timed out since.
- **What fails now is migration numbers.** Of 24 red «Typecheck and unit tests» runs, 18 are
  `check-migration-order.sh`: a branch's migration takes a version another branch landed first («is also used by»,
  «is not after HEAD^1's newest»). The same cause makes «Start the local Supabase» fail in end-to-end (5 of its 14
  reds: `duplicate key value violates unique constraint`). Every one costs its author a rename and a new CI round,
  and with two or three founders' sessions landing migrations the same day (nine red runs on 22–23 Dec alone)
  it is the main reason a PR needs more than one round. The rest of the unit reds are real (3 TeamBoard, 2
  `DATABASE_FUNCTIONS` not listed, 1 typecheck).
- **Port 54322 already in use** on the runner made «Start the local Supabase» fail twice on `develop` (18 and
  20 Dec), and pgTAP once on 12 Dec. Runner-side; a retry of that step would absorb it.
- The other 7 end-to-end reds are flows failing on the emulator (3 of them on `develop`; not chased here).

**2026-12-24, two of those flows fixed.** PR #475, which touches no app code, went red four times:
- «An owner writes to Dirección…» (three times, at two different swipes; also on feat/send-queue and feat/loading-shapes the
  day before): the screenshots show the chat as it should be and the swipe not taken. The cause isn't
  proven; the short swipe also ran 22 px from its message's edge. It now runs through the middle, and each swipe is
  tried up to three times.
- «An owner and a teammate write…»: since the chat shows a message at once and sends it behind, the script that writes
  as the teammate could look for the chat before it existed (57 ms after). It and `agent-reply.js` now wait up to 20 s.

### What would remove the collisions (for a founder to choose)

1. **`pr:land` renames the branch's own migration** when the integration check says it collides, to the next free
   version the check already prints, commits and pushes, instead of stopping. The check and the rename both exist;
   only the step joining them is missing. Lives in `.agents/_shared` (pr-land), not in this repo.
2. **Claim a version on `develop` first**: a migration starts as an empty file committed straight to `develop`
   (allowed as it changes no behaviour), so the next session sees the number taken. Costs a habit, not code.
3. **Retry «Start the local Supabase» once** in `ci.yml` and the end-to-end job, for the port. Workflow file: a
   founder's push.

Option 1 alone covers 23 of the 38 reds measured; with 3, 25.

## Chosen, 2026-12-23

Jaime chose option 1 («que se arregle», 2026-12-23 15:55, the record's decision
desarrollo-choques-de-numero-en-la-ci). It has two halves:

- **Done here (this PR):** `scripts/check-migration-order.sh <base> HEAD --fix` renames each
  migration the check reports to the version it already named, and commits only those renames. Its tests are in
  `scripts/check-migration-order.test.sh`. Anyone whose CI went red on a number now runs one command, not a rename by
  hand. It also fixes a bug: a migration reported as out of order was reported again as a duplicate.
- **In review, in agent-skills** ([#35](https://github.com/ghostaff-ai/agent-skills/pull/35), built as below, with tests): `pr:land` calling it by itself. `pr:land` already rebases a PR when
  `develop` moved a migration (`rebaseRadius`), which is exactly when a collision appears; the missing step is a
  repo command after that rebase. A generic key keeps the shared code repo-agnostic:

  ```js
  // DEFAULTS
  // A command run after pr:land's own rebase, before its push (null: none). It may
  // commit (a renumbered migration); a non-zero exit stops the run like a conflict.
  afterRebase: null,

  // act(), case ACTION.REBASE, between rebaseOnto() and the push:
  if (CONFIG.afterRebase) {
    try {
      sh(CONFIG.afterRebase.command);
    } catch (err) {
      throw new Error(`rebased, but afterRebase (\`${CONFIG.afterRebase.command}\`) failed — fix by hand, then re-run.\n${err.message}`);
    }
  }
  ```

  and, with the submodule bump, in this repo's `.agents/land.config.json`:

  ```json
  "_afterRebase": "A rebase is when develop's newer migration meets ours: renumber ours instead of letting CI go red on it.",
  "afterRebase": { "command": "bash scripts/check-migration-order.sh origin/develop HEAD --fix" }
  ```

  It covers the usual case, `develop` taking the number while `pr:land` waits on the PR's CI: `decide.js` asks
  for the rebase before any wait. A PR whose CI is already red on a number still exits 10 first (red is checked
  before the rebase), so its author runs the `--fix` by hand, pushes and re-runs `pr:land`.
