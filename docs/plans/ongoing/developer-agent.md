# A developer agent: Desarrollo

**Priority:** high — Ghostaff's own agents build Ghostaff, and today they run outside the platform
**Gate:** blocked:Álvaro connects organisation Ghostaff's Claude subscription in the app (Ghostaff → Conexiones → «Claude con tu suscripción») (recheck 2026-12-16)
**Next:** then the first night (02:00 Madrid) or a spare-credit run, and read its line in the record. Its own ghost (Álvaro's picture → Tripo) does not hold this up

Álvaro's idea (2026-11-20): add a developer agent to the team.

**Decided — Álvaro, 2026-11-21: the four proposals below, as written.** A fourth department,
«Tecnología»; organisation Ghostaff first, on this repo; it opens pull requests alone and merges
only on a «sí» in Hoy; it grows from `ghostaff-ai/agents`. It is also how Álvaro's Ghostaff
Premium seat gets used while he is away (workspace plan `spend-claude-credits`, decision 4), so it
runs on that seat's subscription.

## Why

**Ghostaff uses Ghostaff** (AGENTS.md, decision 14): the agents that build this repo should run through the platform as organisation Ghostaff. Today they are Claude Code sessions on Álvaro's machine. A developer agent is that work, done the way a customer would see it: tasks come from a thread, and what needs a person (merging, spending, anything outside) comes back as a decision.

For customers, the same agent looks after what a small organisation has in code: its website, a form, a small automation.

## What it would be

- **A new job and ghost:** `desarrollo`, «Desarrollo», one line such as «Arregla y mejora vuestra web y vuestras herramientas, y te pide permiso antes de publicar». A ghost with its own silhouette (a laptop, headphones) in the shared glow.
- **Runs on Claude Code**, as `ghostaff-ai/agents` already does on Cloud Run Jobs, with the organisation's own AI account where it has one (llm-connectors.md).
- **Works through GitHub:** a connector to the organisation's repos; it opens pull requests, and merging or publishing is a decision in Hoy unless the owner lets it merge on green checks.

## The questions, and the answers taken

1. **Its department.** Today there are three (Dirección, Finanzas, Marketing; a check in `supabase/migrations/20261117000000_agents.sql`). Proposed: a fourth, «Tecnología», rather than putting it under Dirección.
2. **Who gets it first.** Proposed: only organisation Ghostaff, on this repo, until it works for us; then the website job for customers.
3. **How much it does alone.** Proposed: opens pull requests on its own, merges only with a «sí» in Hoy; the owner can raise that per repo.
4. **Engine.** Grows from `ghostaff-ai/agents` (Claude Code on Cloud Run Jobs), not a new runner; that repo's future is still Álvaro's call (AGENTS.md, Sibling repos).

## Decisions (Álvaro, 2026-12-08), which replace 1, 3 and 4 above

- **Department:** Producto, as Órdago's Desarrollo; no «Tecnología» yet.
- **How much it does alone:** it lands its own pull requests with `pnpm pr:land` on green CI, the rule this repo has for every agent since 2026-11-22, not a «sí» in Hoy. Never UI, deploy or environment scripts, `.github/workflows/`, `.agents/`, `main`, secrets or `Breaking-Client:`; approved non-UI plans in `ready/`, bugs reproduced with a test, decided refactors.
- **Engine:** our runner (`apps/runner`), as Órdago's agents, not `ghostaff-ai/agents`.
- **Credit:** organisation Ghostaff's own Claude connection (Álvaro's subscription, the same weekly limit Órdago's agents use), with the spare-credit switch on.
- Ghostaff's own Producto waits: its access to the platform's data is designed first (Álvaro, 2026-12-08).

## Progress

- [x] An organisation's GitHub installation apart from its record (`organizations.github_installation`, `org set-github`; ordago-record-flip.md, A), so an organisation whose record is in our record store reaches its repos.
- [x] Its definition and instructions: `apps/sync/projects/ghostaff/agentes/desarrollo.yaml` (Spanish, adapted from Órdago's Desarrollo). They move into the record's `agentes/desarrollo/AGENTS.md` once a founder can push to our record store (the door, ordago-record-flip.md C); until then the yaml's prompt is its task.
- [x] Organisation Ghostaff on the beta (2026-12-08): id `f570bbd4-326a-40a4-8b50-ae79f080e6a5`, both founders owners (their accounts in Órdago), its record `records/f570bbd4…` made by the tick, GitHub installation 184403897 («Ghostaff Registro» on ghostaff-ai, all repos) with `org set-github`, Desarrollo imported with `--writes ghostaff-ai/app --prs ghostaff-ai/app` (large, 3 h, 02:00–05:00 Madrid, 3 a day, held past 4 queued runs of ghostaff-ai/app's CI) and `fills-spare` on.
- [x] Its Claude subscriptions (2026-12-09, Álvaro: «copy all claude subs that we have for ordago to ghostaff»): Órdago's three sign-ins on the beta (Álvaro - Gmail, Jaime - Ghostaff, Álvaro - Ghostaff, same order) copied into Ghostaff's vault as new connections, the token piped vault to vault and checked by hash, never printed. A `setup-token` is a one-year token that never refreshes, so two organisations holding it don't invalidate each other; they do share each subscription's limits, which the spare-credit pacing reads per connection. No product path copies a sign-in between organisations: a customer signs in again in each.
- [ ] Its first nights, read from its line in the record.
