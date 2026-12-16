# Órdago's record into our record store (the flip)

**Priority:** medium — there is one master, so nothing is at risk, and Órdago's memory works on GitHub (decision 6); but no server hook guards what Órdago's agents push, its data is not on our storage, and the migration of its agents does not end until it moves
**Gate:** blocked:ghostaff-ai/app:record-on-your-computer — Órdago stays on GitHub (Álvaro, 2026-12-10); the door this flip needs is now that plan's, since Jaime asked to clone space «Ghostaff»'s record on 2026-12-16 (the pause's trigger)
**Next:** nothing here until record-on-your-computer.md's door, hook and mirror exist (its decision 1 holds this plan's old decision 7); then A, F and P. `record_installation` is already dropped (`20261208300000_drop_record_installation.sql`, 063dd03, 2026-12-08)

**Goal:** When Órdago is made again in production, its record is born in production's record store (Forgejo on the VM `record-store`) with the whole history of `ordago-app/business`; people push to it through an authenticated door, GitHub becomes a read-only copy, and nothing that reads or writes the record today breaks. On the beta nothing changes: Órdago keeps its GitHub record there.


## Paused (Álvaro, 2026-12-10)

The model stays: a record is files with history, the database is the app's projection, and Forgejo is the internal store for organisations that never touch git (about 17 $ a month per environment: the VM, its disk and snapshots; Forgejo and git are free). What is paused is Órdago's move off GitHub and the public door. The move costs a public entry point, a mirror and a change in how both founders work, for a small visible gain; Claude Code on the web works only with GitHub; and the only people who push by hand are the founders. It comes back when a customer asks to clone their record, or when an agent writes on Órdago's GitHub record where the server hook would have refused it.

**The trigger fired on 2026-12-16:** Jaime asked to clone space «Ghostaff»'s record from his own Claude Code. The door, the hook's `person` case and the push mirror are designed for every organisation in [record-on-your-computer.md](../ideas/record-on-your-computer.md); Órdago's move still waits on production.

## Context

As of `ecb3c88` (2026-11-30). Decision 2 of [ordago-agents-in-ghostaff.md](../ongoing/ordago-agents-in-ghostaff.md) says the record ends up in Ghostaff and GitHub stays Órdago's master only during the migration. Decision 6 of [record-store.md](../ongoing/record-store.md) makes GitHub the master for Órdago alone until this flip, then a push mirror. Both put the flip last, and neither says how. This plan does.

**Where things stand (checked 2026-11-30):**

- `organizations` on the beta: Órdago has `record_host = 'github'`, `record_repo = 'ordago-app/business'`, `record_installation` set. The other organisations are `record_host = 'ghostaff'`, `record_repo = 'records/<org id>'`. Órdago has no repo in Forgejo: the tick only provisions organisations without `record_repo`. Since 2026-12-01 Jaime's space «Jaime» is on GitHub too (`jaimerd43/jaime`, [decision](../../decisions/jaime-record-on-github.md)); the flip has to carry it, or leave it on GitHub knowingly.
- **There is one master.** The database holds projections (`decisions` from `por-decidir/`, `agents.task` from `agentes/<slug>/AGENTS.md`, `externos/`), refreshed by the tick every five minutes; the app's edits are written back as commits on GitHub, and the record wins a conflict.
- **Memory works on Órdago's GitHub record** since decision 6 (2026-11-30): the chat reaches the record through `recordRepoOf` and `syncOrg` projects `memoria/` on either host. Before, both were limited to `host === 'ghostaff'`.
- **Every agent of Órdago runs on our runner since 2026-11-28.** `ordago-agentes[bot]` (the old jobs in `ordago-agents`) last wrote on 2026-11-27. Telegram is still on, and a message to the old bot would still start an old job (ordago-agents-in-ghostaff.md, «Telegram off»).
- **Who writes the record**, since 2026-11-14: Álvaro 114, Jaime 100, `ordago-agentes[bot]` 83, our agents 32 (signed «<Agent> (Ghostaff)»), `ghostaff-registro[bot]` 9. Since 2026-11-28: our agents 21, `ghostaff-registro[bot]` 4, Álvaro 1. People wrote more than half of the history, from their own Claude Code, locally and in cloud sessions (four `claude/*` branches are on GitHub today).
- **The panel writes the record through GitHub's contents API**: answers to decisions (`ordago-apps/apps/ordago-panel/app/decisiones/acciones.ts`) and comments (`app/comentarios/acciones.ts`), both through `escribirConReintentos` in `lib/almacen.ts` with `PANEL_GITHUB_TOKEN`. Ghostaff already answers decisions in its app.
- The repo is about 33 MB, no LFS, `main` unprotected, no GitHub Actions, with a client-side perimeter check in `.githooks/pre-commit`.
- **Record stores:** the VM `record-store` on the beta (`ghostaff-beta`, `europe-west1-b`, `e2-small`, `10.132.0.2:3000`, no public address). Production has none: the Compute Engine API is not even enabled in `ghostaff-prod`, and production itself comes up with the first release (environments.md), which has no date.

## What the flip buys, and what it doesn't

The flip is infrastructure-heavy (a public door, a mirror, people's workflow) and its user-visible gain is small. Separating the two keeps us from doing the hard part for the wrong reason.

| Gain | Needs the flip? |
|---|---|
| Memory tools for Órdago's chat agents (Empresa and each agent's own store) | **No**, and done without it (decision 6) |
| Server-side guard over what agents push (`recordHook.ts`: `AGENTS.md`, `memoria/empresa/`, `externos/`) | Yes. GitHub has no pre-receive hook on our plan; today Órdago's agents are held only by its `AGENTS.md` and the client-side `.githooks/pre-commit`, which no check of `memoria/` reaches |
| Data in the EU on storage we own (invariant 2) | Yes |
| One way of writing a record instead of two (`githubRepo` and `forgejoRepo`) | Yes, but only after the last GitHub-mastered organisation goes; until then both stay |
| Órdago is a customer like any other (no special case in the engine) | Yes |

What it costs: a public surface on the VM that holds every organisation's record; a mirror to keep alive; Álvaro and Jaime re-pointing their clones; the panel's writes; cloud sessions (below); and, once people push to Forgejo, no cheap way back.

## What blocks the flip today

| # | Piece | State |
|---|---|---|
| B | Every agent of Órdago on our runner | ✅ Done 2026-11-28. Left: Telegram off, so nothing can start an old job that pushes to GitHub |
| A | The organisation's GitHub installation apart from its record | ⬜ Not started (no `github_installation` anywhere) |
| F | The panel stops writing the record | ⬜ New (found 2026-11-30) |
| P | Production's record store | ⬜ Waits on the first release |
| C | A door for people | ⬜ Moved to [record-on-your-computer.md](../ideas/record-on-your-computer.md) (2026-12-16), for every organisation |
| G | Cloud sessions with a Forgejo master | ⬜ New, unproven (found 2026-11-30) |
| E | The hook for people and for Órdago's perimeter | ⬜ The `person` case moved to [record-on-your-computer.md](../ideas/record-on-your-computer.md); Órdago's perimeter rules stay here |
| D | The push mirror to GitHub | ⬜ Moved to [record-on-your-computer.md](../ideas/record-on-your-computer.md); here only its target, `ordago-app/business` (`forgejo.ts` has none) |

1. **An agent's other repos hang off the record's GitHub installation (A).** `apps/engine/src/runner.ts` mints the tokens for `agents.repos` (`ordago-apps`, `ordago-reels`) with `freshToken(org.installation, …)` and reads the CI queue (`ritmo`) with `ciQueued(org.installation, …)`; `installation` exists only when `record_host = 'github'`, and the database requires `record_installation` to be null for `record_host = 'ghostaff'` (`20261125300000_record_store.sql`). Flipping today would leave Desarrollo, SEO and La Mesa without `ordago-apps`, and every `repo_ci` check would fail.
2. **The panel writes on GitHub (F).** With GitHub read-only, an answer or a comment in the panel would fail.
3. **People cannot reach Forgejo (C).** No public address, and the pre-receive hook refuses every pusher but the engine and the organisation's agents, and every branch but `main` (E).
4. **Cloud sessions cannot use a Forgejo master as they use GitHub (G).** Claude Code on the web clones and opens pull requests only on GitHub («repository cloning in Anthropic-hosted environments and pull request creation require GitHub», code.claude.com/docs/en/claude-code-on-the-web, read 2026-11-30). A session would clone the GitHub copy and would have to push its branch to Forgejo: that needs the door's domain on the environment's network allowlist and a Forgejo token in the environment's variables, which everyone using that environment can read. The docs do not say a `git push` to another host works that way; it has to be tried.
5. **Nothing copies Forgejo back to GitHub (D).** Whatever reads GitHub would freeze: `business/scripts/telegram.py`, the GitHub links across both repos (this repo's `AGENTS.md` points at `ghostaff-producto.md` in `business`), and the clone a cloud session starts from.
6. **The hook's rules meet Órdago's layout (E).** Everything outside `AGENTS.md`, `memoria/` and `externos/` is free to any agent, which matches what Órdago's agents write today; what they learnt is still in `agentes/<a>/README.md` and the YAMLs, not in `memoria/agentes/<slug>/`. The perimeter check in `.githooks/pre-commit` runs only where a clone sets `core.hooksPath`.

## Approach

### Now, on the beta, without moving anything

- **A. The organisation's GitHub installation, apart from its record.** Rename `record_installation` to `github_installation`: one column, required when `record_host = 'github'`, optional when `'ghostaff'` (my pick, one fact in one place); the other option is a new column beside it, the same id twice for Órdago until the cut. `agents.repos` tokens, `gh` and `ritmo`'s CI queue use it. Useful beyond Órdago: any organisation whose agents touch its code on GitHub (organisation Ghostaff and `ghostaff-ai`'s repos, for one). What changes: the check `organizations_record_complete` (`20261125300000_record_store.sql`); `toOrg` in `apps/engine/src/recordStore.ts` and `RecordOrg` in `recordSync.ts`; `freshToken` and `ciQueued` in `runner.ts`; in `apps/sync/src/cli.ts`, `org set-record` and `org add-agents`' refusal when the record is not on GitHub, plus a command to set the installation of an organisation whose record is ours; `supabase/tests/database/record_connector.test.sql`. Follows «Breaking changes» in AGENTS.md: add the new column first, drop the old one in a later PR.
  **Built 2026-12-08 (`feat/github-installation`, Álvaro's go for organisation Ghostaff's Desarrollo):** `organizations.github_installation`, backfilled from `record_installation`, required for `record_host = 'github'`, optional for `'ghostaff'`; the engine's repo tokens and CI-queue check use it whatever the host; `org set-github --org <slug> --installation <id>`. `record_installation` stays one deploy unread, then a migration drops it (the next PR). **Dropped** in 063dd03 (`20261208300000_drop_record_installation.sql`).
- **F. The panel stops writing.** Decisions are answered in Ghostaff; the panel's answer and comment actions go, or become read-only links to Ghostaff (ordago-as-customer.md decides which). Before the cut, not at it.
- **G. Prove a cloud session can push to Forgejo**, as soon as the beta has a door (C): a Claude Code on the web environment with the door's domain on its allowlist and a throwaway Forgejo token, a session on `business` that pushes a branch to a scratch repo on the beta's Forgejo. If it cannot, decision 1 is reopened before D is built: either people work locally only, or a cloud session's branch reaches Forgejo some other way (pushed to GitHub and carried over by the engine, which is the second master decision 1 rejected).

### With production's record store (P)

- **C. The door**: designed in [record-on-your-computer.md](../ideas/record-on-your-computer.md) (the door, a Forgejo user per person, how git signs in). What follows is the flip's original note, kept for history: Forgejo's git over HTTPS reachable from outside the VPC, only the smart-HTTP paths (`info/refs`, `git-upload-pack`, `git-receive-pack`), never its web UI or API; registration off; a Forgejo user per member, a collaborator only of their organisations' repos, pushing with a personal token. Built for every organisation, not only Órdago: it is also what a customer needs to clone their record. Build it on the beta first, where G is tried.
- **E. The hook for people and for Órdago's perimeter.** The `person` case is [record-on-your-computer.md](../ideas/record-on-your-computer.md)'s; what stays here is Órdago's perimeter. Original note: a member may push anything (decision 2), on `main` and on their own branches; the perimeter rules of `.githooks/pre-commit` run in the server's hook for this organisation (decision 4).
- **D. The push mirror to GitHub**, built for every organisation in [record-on-your-computer.md](../ideas/record-on-your-computer.md); for Órdago: Forgejo's push mirror of `main` to `ordago-app/business` with a deploy key (decision 3), synced on every push. GitHub's `main` gets a ruleset so only the mirror's key pushes, and a refused push from a forgotten clone says where the record went.
- **A rehearsal**, on production's Forgejo before the cut: `git push --mirror` of a fresh clone into a scratch repo, the hook run over it, the mirror to a scratch GitHub repo, and the time each took. It is not a flip (decision 5): nothing points at it, and it is deleted after.

### The cut, inside «Órdago into production» (item 8 of ordago-agents-in-ghostaff.md)

That item makes the organisation, its people, agents and connections again in production's Supabase. The record joins that same sitting; there is no flip of a row on the beta.

1. **Stop every writer of the old master.** Órdago's agents on the beta stop (their timetables off, new runs refused for the organisation); Telegram is off; Álvaro and Jaime push what they have and stop; GitHub's `main` is protected so nobody pushes, until the mirror does.
2. As production Forgejo's admin: create `records/<org id>` for production's Órdago and `git push --mirror` from a fresh clone of GitHub (`main` with all its history; the `claude/*` branches are left behind, finished or not). The organisation's row is made with `record_host = 'ghostaff'` and that `record_repo`, and its GitHub installation in `github_installation` (A); the tick then makes the agents' users, the hook and the branch protection (`recordProvision.ts`).
3. Run a tick by hand and compare with the beta's Órdago: the same `decisions`, `agents.task` and `externos` rows, nothing written back.
4. Switch the push mirror on and check one commit reaches GitHub.
5. Turn production's timetables on; check one run of a light agent (Legal) clones, pushes and reports, and one run of Desarrollo reaches `ordago-apps` (A).
6. People make their Forgejo users and re-point their clones (`git remote set-url origin https://<door>/records/<org id>.git`); each pushes one commit to check.
7. **The beta's Órdago stays on GitHub but writes nothing**: its agents stay off, and its row loses `record_repo` and `github_installation` so its sync stops writing back to what is now a copy. It is kept to look at, not to work in.

**Going back**, while the mirror runs, is GitHub unprotected and the beta's Órdago turned on again: GitHub holds every commit up to then. Once people have pushed to Forgejo and the mirror has stopped, there is no cheap way back.

## Risks

- **The VM is a single machine.** If it is down, nobody pushes (agents, people, the app's write-backs); chat agents still answer from the projection. Backups are daily (record-store.md decision 5), but every clone, and the GitHub mirror, hold the history up to their last pull, so a lost day is recoverable from them.
- **A public door on the store of every organisation.** The smart-HTTP-only proxy, token-only sign-in and per-repo collaborators are the wall; the hook is the second one. Forgejo needs security updates on a schedule once it is public.
- **A forgotten clone pushes to GitHub.** The ruleset refuses it; the message names the door.
- **The perimeter hook refuses a person by mistake.** The admin can push the fix; the rules are tested in `recordHook.ts`'s tests before the cut.

## Decisions

1. **People write in Forgejo through an authenticated door** (Jaime, 2026-11-27: option a). Rejected: (b) people keep writing on GitHub and a sync carries their commits into Forgejo, two places taking writes, which is the second master the flip exists to remove; (c) people write the record only through Ghostaff, unrealistic while Álvaro and Jaime write most of its commits by hand. **Reopened if G fails.**
2. **A person may push anything** (my pick, Jaime may change it): they own the record, it matches today, and the hook then guards agents only. Rejected: everything but `externos/` and the agents' `AGENTS.md`, which the app already edits with a commit in their name.
3. **The mirror pushes with a deploy key** with write on `ordago-app/business` only (my pick, Jaime may change it): Forgejo's push mirror keeps one fixed credential and the GitHub App's tokens last an hour. Rejected: a fine-grained token renewed by the tick, more moving parts for the same reach.
4. **The perimeter check runs on the server** (my pick, Jaime may change it), in this organisation's pre-receive hook, so it holds for every pusher, agents and cloud sessions included. Rejected: leaving it client-side as today.
5. **Only in production** (Jaime, 2026-11-27): the record moves when Órdago is made again in production with the first release, once. Rejected: flipping on the beta now and again in production, two cuts for the same result.

6. **Memory tools for Órdago on its GitHub record now** (Jaime, 2026-11-30: «sí, actívala»): the one visible gain arrives without the flip; until the flip, the engine's tools hold chat turns, and runner agents only the record's `AGENTS.md` (no hook there checks `memoria/`), as for everything else in its record today. `memoria/empresa/` keeps what people tell its chat agents that has no place in Órdago's own map, and pointers to what does; its runner agents read it and never write it (its `AGENTS.md`). Rejected: Órdago's chat agents remembering nothing outside a conversation until production's first release.

### Open (Jaime, 2026-11-30)

7. **The door's shape.** Moved to [record-on-your-computer.md](../ideas/record-on-your-computer.md), decision 1, with the Cloud Run forwarder added as an option (2026-12-16). As it stood: (a) Google's external HTTPS load balancer with a managed certificate in front of the VM, its URL map routing only the smart-HTTP paths, Cloud Armor limiting the rate (my pick: the VM keeps no public address, and the edge is Google's; about 18 $ a month more per environment, check the calculator). (b) A static address on the VM with Caddy and Let's Encrypt doing the same filtering: cheaper, but the VM itself faces the internet. (c) IAP TCP forwarding (`gcloud start-iap-tunnel`) with IAM per person: nothing public at all, but every git command needs a tunnel and cloud sessions could never reach it.

## Out of scope

- The flip for other organisations: they were born in our record store.
- A live copy to Drive.
- Retiring `ghostaff-ai/agents` and the old Telegram bot: ordago-agents-in-ghostaff.md («Telegram off»).
