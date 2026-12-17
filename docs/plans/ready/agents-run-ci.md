# An agent may start CI, and the Releaser moves onto our runner

**Priority:** high — Órdago's Releaser needs it to own a release, and it is the last agent kept on the legacy runner by a permission we lack
**Gate:** none
**Next:** watch its first turns on our runner (moved 2026-12-17), then close the legacy gap and retire the legacy runner (steps 4–5 of «Moving the Releaser»)

Decided by Álvaro, 2026-12-12 («ok, go ahead with all of ur recommendations»), after asking how the Releaser's new permissions would scale to other developer agents and other customers' apps.

## Why here

Órdago's Releaser (2026-12-11) re-runs failed jobs, starts the phone tests on a fix, and lands fixes that touch `.github/workflows/`. It runs in `ghostaff-ai/agents`, whose GitHub App «ordago-agentes» got «Actions» and «Workflows» write on 2026-12-12. There each agent's service account can read the App's key, so the per-agent limits (`github_escribe`, `workflows`; ghostaff-ai/agents#39) hold in normal use but are not a wall.

Ours has no such gap: the engine alone holds the key, and a run gets a one-hour token for one repo with what its row says. One App per agent was rejected: it means a key and an installation per agent and per customer, for what a token already narrows.

## What to build

**Built 2026-12-16** (how it works: [architecture.md](../../architecture.md#starting-ci-for-a-run)): items 1, 2 and 4, the engine starting the workflows, not the guard. What changed from the plan: `ci` is `{start, rerun, rerun_prs}`: the Releaser also starts again `develop`'s tests, and the pull request workflows it may start again are named, since one may deploy on merge and its run looks the same (the legacy guard misses that); an agent with `workflows`, even without `ci`, may have neither the web tools nor a browser, and reads only connected accounts named for it (`add-agents` names none), since pushing a changed workflow is enough to run it; the same run is started again at most 3 times. `org add-agents` takes all of it from the yaml (`github_escribe`, `workflows`, `relanza_en_push`, `relanza_en_pr`). Item 4: no one can set it in the app, like the rest of `agents.repos`; a founder does, with `add-agents`.

Item 3, also 2026-12-16: «Ghostaff Registro» asks for both permissions and Órdago accepted them. Organisation Ghostaff has not: no agent of its needs them yet. `scripts/github-app-registro.mjs`, which only creates the App, still lists the old ones: fix it with the next code change.

1. **Two more fields per repo in `agents.repos`**, both off by default and both needing `prs`:
   - `ci`: the list of workflows it may start, each with the inputs that are fixed, e.g. `{"run-backfill.yml": {"env": "beta"}}`. Adds «Actions: write» to the token.
   - `workflows`: may change files under `.github/workflows/`. Adds «Workflows: write».
   Today: `agent_repos_valid` (`supabase/migrations/20261128970000_agent_repos_prs.sql`) and `repoPermissions` (`apps/engine/src/githubApp.ts`).
2. **What it may start is enforced, not only prompted.** GitHub cannot limit «Actions: write» to some workflows, and some reach production or the stores with no one else approving. Prefer the engine starting them for the run (a `ghostaff` command checked against the row, so the run's token keeps «Actions: read»). The alternative is the guard (`apps/runner/src/guard.ts`), porting `_motivo_actions` and its tests from `ghostaff-ai/agents` `arranque/guardia.py`: only the listed workflows with their fixed inputs; a re-run only of a pull request's run whose head is not `main` or `beta`; no `gh api` around it.
   With `workflows` on, an agent can edit a listed workflow on its own branch and start that version: never give both to an agent that reads the web.
3. **The App's permissions.** «Ghostaff Registro» asks for «Actions: write» and «Workflows: write», and each organisation must accept them. Until it does, a token that asks for them is refused, so only agents with the new fields may ask: check that every other token still works on an installation that has not accepted.
4. **Who may turn it on.** An owner, through the same path as the other repo access; classify it in `settings.ts` (AGENTS.md rule 6).

## Moving the Releaser

**Moved 2026-12-17, 18:03 CET**, once 0.51.0 was announced in production: the legacy Cloud Scheduler job `ordago-releaser` paused, its row on our runner (hourly at :15 plus wake-ups, `large`, 7200 s, 400 turns, ≤ 48 a day, no web, `accounts: []`, Google shared), `ordago-apps` with `write`, `prs`, `workflows` and the `ci` of step 0 (the poller also fixes `force` and `release` to `false`), and its short instructions in the record (`agentes/releaser/AGENTS.md`). Found on the way: `release:merge` refused `main` only when `AGENTE` was set, which the legacy runner set and ours did not, and GitHub protects nothing on `ordago-apps`' `main` (free plan): our runner now names the agent as `GHOSTAFF_AGENT` and `release:merge` reads either.

It moves with the wake-ups of [agent-wake-ups.md](../ongoing/agent-wake-ups.md) (a decision answered, the end of a CI run), so it no longer polls on a clock.

0. Before importing it: its yaml's `ritmo.max_ejecuciones_por_dia` is 96 and Ghostaff takes at most 48; its instructions start CI with `gh workflow run` and `gh run rerun`, which here are the two tools; its `ci` list also takes `announce-version-poll.yml` with `env: beta`; and it needs a `relanza_en_pr` list of the pull request workflows it may start again (tests, and `beta-build-and-submit.yml` if it keeps starting that one again; never `production-build-and-submit.yml`).
1. Its row from `proyectos/ordago/agentes/releaser.yaml`: hourly, 2-hour timeout, large size, `ordago-apps` with `write`, `prs`, `ci` and `workflows`; its Firestore read in `ordago-prod` and `ordago-beta` through Órdago's Google Cloud account (the legacy yaml's `gcp`; Firestore was not reachable for Orgánico, see [ordago-agents-in-ghostaff.md](../ongoing/ordago-agents-in-ghostaff.md)).
2. The reviewer of `ordago-apps` already accepts `ghostaff-registro[bot]`'s PRs (`ordago-app/ops`).
   **Checked 2026-12-16 with a read-only copy** (`releaser-prueba` in Órdago on beta, no schedule, `write: false`; run `85fa6ca5`, 3 minutes): `release:status` read Firestore in both projects and `gh` the pull requests; same version, phase, exit code and turn as the command run on a laptop, and it wrote nothing. Órdago's account has `datastore.viewer` on `ordago-beta` too (Álvaro, 2026-12-16). Two things to fix before the switch:
   - **`pnpm -C <apps>` runs the wrong pnpm.** Corepack picks the version from the folder the command starts in, the record, which names none, so it ran 12.29.0 and the install refused (`ordago-apps` pins 10.24.0). The copy got round it with `corepack pnpm@10.24.0 -C …`. Fixed in the runner's image (`apps/runner/src/pnpm.mjs`), for every agent told to use `pnpm -C`.
   - **It said the beta backfills were not applied**, going by the runs in GitHub; a session had applied them from a laptop. Its instructions say that only `release:status` tells what is pending.
   - **Run again 2026-12-17 with the thin instructions** (run `04d7e5f7`, 3 minutes, image with the pnpm fix): same answer as the command (0.51.0, production stores, exit 20, iOS in Apple's review), wrote nothing. It still typed `corepack pnpm@10.24.0` without trying `pnpm`, because its record's old lines (2026-12-11 and 12-12) say the image runs pnpm 12: at the switch, its record gets a line that `pnpm -C <apps>` works now. It also found the `release` skill telling it to wait in a background loop and re-run with `gh`, which `unattended.md` overrides for an agent: one rule in two forms, to merge in Órdago's skill once 0.51.0 is out.
3. One turn checked with no release open and one step of a real release, then its legacy timetable goes off.
4. **Close the legacy gap:** set «ordago-agentes» back to «Actions: read» and no «Workflows».
5. **Then the legacy runner goes**, approved by Álvaro on 2026-12-12 («when possible go»): the cleanup in [ordago-agents-in-ghostaff.md](../ongoing/ordago-agents-in-ghostaff.md)'s Next (the `ordago-releaser` job and schedule, `ordago-claude-token`, archiving `ghostaff-ai/agents`, the `ordago_job` runner here).

### Its instructions come out thin

Approved by Álvaro, 2026-12-16 («yes pls»), with the move, since its instructions are rewritten then anyway. The app's repo holds all the release knowledge and the agent follows it, so a fix there reaches the agent and every session at once, and another customer's app brings its own command.

- **The command decides.** `pnpm release:status` in `ordago-apps` says the step, whose turn it is and when a person is told; the method is that repo's `release` skill. Why: on 2026-12-16 the command said «wait» while four data updates blocked 0.51.0's beta, so the Releaser, allowed to run them, did nothing for an hour; fixing the command was enough.
- **Its instructions here shrink to:** run the command; if the step is its own, do it and run it again; if a person's, ask once; if a wait, stop. Every rule of the legacy `prompt:` about a phase (`beta-merge`, `beta-ci-red`, `beta-build-red`, cutting, fixing) is compared with the skill first: what the skill lacks moves there, and only then goes from here.
- **Its README in `ordago-app/business` keeps** what people decided (Indicaciones, which are append-only) and its log, not procedure.
- **Permissions stay here,** in `agents.repos` and its tools, as the limit no instruction lifts.
- **Order:** Órdago's half first (`ordago-apps`, `docs/plans/ongoing/release-runner.md` item 14), or the thin instructions would lose rules.

## Done when

The Releaser takes an Órdago release to beta from our runner, an agent without `ci` is refused when it tries to start a workflow, the legacy App is read-only on Actions, and the Releaser's instructions here name no release phase.
