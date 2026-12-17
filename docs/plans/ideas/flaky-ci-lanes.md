# CI lanes that fail on slow runners

**Priority:** medium — on 2026-12-17 every PR landing that afternoon (#328 and three others) needed a rerun, so `pr:land` took hours, not minutes
**Gate:** none
**Next:** find why the end-to-end lane hits its 60-minute limit (13 flows take about 13 minutes on a laptop) and make the `TeamBoard` jest test independent of runner speed

Seen on 2026-12-17:

- **End-to-end (Android)** was cancelled at its 60-minute limit on several branches at once (feat/cerebro-gaps, feat/team-shape, fix/helpers-review). The same 13 flows pass locally in about 13 minutes, so the time goes to the runner: emulator boot, the build, or a flow that waits without a bound.
- **Typecheck and unit tests** failed once on PR #328 because one test in `apps/mobile/__tests__/` for `TeamBoard` ran past jest's 5-second default. All 36 of its tests pass locally. A test that depends on runner speed is a flaky test: find what it waits on (an animation, a real timer) and use fake timers or a bounded wait.
- GitHub refused the merge of a green, clean PR #328 four times with a GraphQL «Something went wrong» error, then accepted it. Nothing to fix in the repo; noted so the next agent doesn't chase it.

Measure first: `gh run list --workflow ci.yml` durations per job over the last week, and where in the end-to-end job the minutes go.
