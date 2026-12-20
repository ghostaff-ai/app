# Several AI accounts per organisation, in an order the owner picks, each with its usage in view

**Priority:** high — Álvaro (2026-11-22): an owner adds as many AI accounts as they like and decides which goes first
**Gate:** none
**Next:** verify from the beta's data, read-only: Órdago's several Claude sign-ins each with usage rows in `ai_usage`, and a run at a limit that carried on in a second execution (`runResume.ts`); then retire this plan

Follows [llm-connectors.md](llm-connectors.md), which built one AI account per provider.

## The ask (Álvaro, 2026-11-22)

An owner can add a second AI account after the first, even another sign-in to the same Claude subscription. In Conexiones they pick which goes first, which second, and so on. And each account's usage is easy to see.

## Today

- `public.connections` has `unique (org_id, provider)`: one Claude subscription, one Anthropic key, one Google Cloud project.
- The vault secret is `org-<uuid>-ai-<provider>` (`apps/engine/src/vault.ts`), so a second account would overwrite the first.
- The order is fixed in `chatStore.ts` `aiAccount()`: Google Cloud, then the subscription, then the Anthropic key (only behind the subscription).

## Decisions (Álvaro, 2026-11-22, taking every proposed pick)

1. **The owner sets the order by hand.** A new account goes to the bottom. Google Cloud cards carry a «datos en la UE» tag instead of being forced first.
2. **Failover, not load spreading.** The engine uses #1; it moves to #2 only when #1 fails before writing (limit reached, token revoked, key refused), and so on. A failing account shows «falla» with the reason and is tried again later. Spreading work across accounts may come later. **Amended 2026-11-30 (Álvaro): an owner may choose instead to use first the subscription with the most use left.** Conexiones → «Qué cuenta usan primero», shown to owners with two Claude subscriptions or more: «En el orden de la lista» (the default, as above) or «La que tenga más uso libre». The second ranks the Claude subscriptions by Álvaro's score, the share of the weekly limit left over the hours until it resets (`weeklyUseScore` in `packages/shared/src/aiUsage.ts`), highest first: it spends first what would otherwise be lost at the reset. We learn an account's usage when it is used, and when Empresa › IA or its page shows a subscription whose week nobody knows: the engine then makes one tiny call on it (Haiku, no tools, not counted as a use; at most every 15 minutes per account, `apps/engine/src/claudeLimits.ts`, Álvaro 2026-12-19). A stored week whose reset has passed counts as a fresh one (nothing used, the next reset whole weeks after the stored one); no reading counts as a whole week left with a week to go. Ties keep the owner's order. A subscription at a limit that has not reset still goes after the others, and API keys and Google Cloud, which cost money per use, after every subscription. **Amended 2026-12-16 (Álvaro: the Claude Team plan's monthly API credit, which expires unused, is for Ghostaff and Órdago): a key or Google Cloud the owner lists above every subscription goes before them**, in this mode too. When its credit is spent Anthropic refuses it, so it goes last and is tried again an hour later, which also picks it up when the credit renews. **Amended 2026-12-20 (Álvaro: the credit is spent by itself, not by hand): an owner may say a key carries a monthly credit** (how many dollars and when it renews, `set_ai_credit`, `settings_ai_credit`). With «La que tenga más uso libre», such a key goes before every subscription while it is behind its month's pace (less spent than the share of the month gone by, `creditPace`), the furthest behind first, and after them once on pace or spent; what it spent is our own count since it last renewed (`ai_credit_spent`). A key listed above every subscription still goes first regardless. It applies to chat replies and runner runs alike (`orderAccounts`). Stored per organisation in `organizations.ai_pick`, set only by an owner through `set_ai_pick`, which the main agent may propose too (`settings_ai_pick`, rule 6); pgTAP `ai_pick.test.sql`. An owner activates and deactivates each one («Activa», Álvaro 2026-12-16): a deactivated one stays connected and is never tried, and a new one starts deactivated when another is active, because adding an account is not using it.
3. **The same Claude subscription twice is allowed.** Its card says both share one usage limit: a second sign-in is a spare token, not more capacity. The subscription warning also says that pooling several people's subscriptions for one team is further from what Anthropic calls «individual usage».
4. **Reordering with up and down arrows** on each card: easy to tap, the same on the web, simple for Maestro.
5. **Built at once** (Álvaro, 2026-11-22: «go ahead»), alongside PR #38; whichever lands second rebases.
6. **A new account stays last, and its page says so** (Jaime, 2026-11-23). **Amended 2026-11-27 (Jaime, [model-routing](model-routing.md) P5): a new subscription goes first instead; every other new account still goes last.** Jaime added his Claude sign-in and the agents kept answering with the account that was there before. Nothing was cached per conversation or agent: every reply reads the order and the token afresh. His account was simply second, and the first never failed (no failover at all in beta's engine logs over three days). The order keeps decision 1. While an account is not first, its page says «Tus agentes usan antes X» and offers an owner «Usar esta primero» (`set_ai_order`, the function the main agent's setting already uses). Two options were turned down. A new account going first would undo decision 1 and push a spare ahead. An account per person, where each person's chats use their own subscription, is closer to Anthropic's «individual usage» but is a product change that needs its own plan.

## Usage (Álvaro, 2026-11-22: «see the usage of each account easily»)

Each card in Conexiones → IA shows its usage on its face, no extra tap:

- **Claude subscription:** the two limits Claude Code itself shows, the 5-hour window and the week, as bars with when each renews («Semana 62 % · se renueva el jueves»). Read passively from the `rate_limit_event` lines Claude Code already writes in the `stream-json` we run: `rate_limit_info.unifiedWindows.{five_hour,seven_day}.{utilization,resetsAt,status}` (seen in a real run of Claude Code 2.1.330 on 2026-11-22; parser and fixture in `packages/shared/src/aiUsage.ts`). We do not call Anthropic's private usage endpoint with the token: that would be us using the token outside Claude Code.
- **Anthropic key and Google Cloud:** tokens and an estimated cost this month («Este mes · 1,2 M tokens · ~18 €»), counted by the engine from each reply's `usage` at list price. Marked as an estimate; the real bill is the provider's.
- **All:** replies this month and the last time it answered, so an account that never gets used (because #1 never fails) is visible as such.

Tapping a card opens its detail: usage per day for the last 30 days and per agent.

How it is stored:

- `public.ai_usage`: one row per reply or run, `org_id`, `connection_id`, `agent_id`, time, input and output tokens, estimated cost, outcome (`ok`, `limited`, `failed`). Members read their organisation's rows, only the engine writes (row-level security and a pgTAP test, rule 2).
- `connections.limits` (jsonb): the latest 5-hour and weekly state of a subscription, with when it was read.

## How it works (built 2026-11-22)

- **Database** (`20261122200000_multiple_ai_accounts.sql`): `connections` loses `unique (org_id, provider)`; outside accounts keep one per provider through a generated `account_key` (the engine's upsert targets `org_id,account_key`). New columns `position` (a trigger puts a new AI account last), `label`, `limits`, `status_reason`, `last_used_at`. Owners reorder and rename through `set_ai_order` and `rename_ai_connection` (security definer). `ai_usage`, one row per reply or run, and `ai_usage_daily()` for the app. `agent_runs.connection_id`: which subscription a run worked on. pgTAP: `ai_accounts.test.sql`.
- **Vault**: one secret per connection, `org-<uuid>-ai-<connection id>`. Connections from before keep their `org-<uuid>-ai-<provider>` secret, read as a fallback (`readAiSecret`) and removed with the last account of that provider. No one-off move.
- **Engine**: adding a key, a Google Cloud project or a Claude sign-in always inserts a new connection. `DELETE /connections/ai/:id` (a provider name still works while there is only one of it, for apps from before). The chat tries the accounts in order (`chatStore.ts` `orderAccounts`: the owner's, a subscription at a limit that has not reset moved last; `chat.ts` `writeReply`): the next answers only when one fails before writing a word or running a tool. A failure marks the account `failing` with `limited`, `refused` or `failed`; a busy Claude Code (all slots taken) is not the account's fault and moves on without marking. An agent with tools tries the accounts that have them first (subscriptions have no tools yet). Our runner works on the first subscription in order and reports Claude Code's usage and limits with its run.
- **App**: Conexiones lists the AI accounts numbered, with their usage under the name and up/down arrows for an owner, then «Añadir otra cuenta de IA» with a row per kind. An account's page (`/conexiones/ia/<kind>?id=<id>`) has its name, its limit bars (subscriptions), its last 30 days (uses, tokens, estimated cost, per day and per agent) and «Quitar esta cuenta». «Cambiar la clave» is gone: add the new one and remove the old. While the account is not first, its page names the one used before it and has «Usar esta primero» (decision 6).

## A limit never stops a run (Álvaro, 2026-11-28)

The ask: La Mesa, in Órdago, stopped at «You've hit your 5-hour limit» on its first turn, while Órdago had two other Claude sign-ins with use left. An agent should never be stopped by a limit: it moves to an account with use left, or waits and carries on by itself, without anyone asking again. Decisions, taking every pick but 3, where Álvaro chose b:

1. **The account a run works on reaches its limit: it starts again at once on the next subscription with use left** (not wait for the same one).
2. **Every subscription at its limit: the run pauses and says so** where people wait for it («En pausa: la cuenta de Claude ha llegado a su límite de uso. Sigo a las 15:41, sin que tengas que hacer nada.»), and the tick starts it again once one is free. Nothing shows as failed.
3. **Halfway through a task: it carries on the same Claude Code conversation** (b), with the repos as it left them, not a restart with a note. A restart with a note is only the fallback when nothing could be saved.
4. **At the weekly limit, the owner is told once** that adding another Claude account in Conexiones frees it; a scheduled run at the 5-hour limit waits in silence.

Built in `apps/engine/src/runResume.ts` and `apps/runner/src/resume.ts`, migration `20261129200000_run_resume.sql`; how it works is in [architecture.md](../../architecture.md), «Our runner», step 7. What is still open:

- [x] The chat's own replies when every account is at its limit, before a word: the reply stays «working» saying «Las cuentas de IA de la organización han llegado a su límite de uso. Te contesto a las 15:41, sin que tengas que escribir nada», and the tick answers then (`chat.ts` `retryPausedReplies`, `messages.retry_at`, migration `20261129300000_paused_replies.sql`). An API key's 429, which says no reset time, waits five minutes. Only a person's message waiting in the chat pauses; an introduction, a routine's answer or «Retomando» still fail as before, and so does a mix of a limit and another failure.
- [ ] Seen on the beta: a real run at a limit that carries on its conversation in a second execution (`claude -p --resume` on a session copied into a new container was only tried in tests with git, not with Claude Code itself).
- A decision a run opened and pushed before a pause is not listed in its final message (it still reaches Hoy through the sync).
- [x] **A refused subscription moves the run too** (beta, 2026-11-30: Órdago's first subscription got `oauth_not_allowed_for_organization`, 11 scheduled runs failed in a row on it while the second was free, and the account still showed as working). The runner reports `refused` when Claude Code's result is a 401 or 403 (`accountRefused`); the engine marks that subscription `failing` / `refused` and, when the run used nothing, starts it again at once on the next one, as at a limit. A run skips a subscription refused in the last hour and tries it again after (`REFUSED_RETRY_MS`); the chat puts it last. With none left, the run says so (`ACCOUNTS_REFUSED`).

## Steps

- [x] Migration, `ai_usage`, `set_ai_order`, `rename_ai_connection`, pgTAP.
- [x] Vault: one secret per connection, old secrets read as a fallback (no one-off move needed).
- [x] Engine: every connect adds an account; delete by id; failover in order; usage and limits recorded on every reply and runner run. Naming and ordering are database functions the app calls, not engine routes.
- [x] App: the list in order with arrows, «Añadir otra cuenta de IA», name, usage on each row, the account's page.
- [x] Maestro: `create-company.yaml` gets a key and a subscription and moves the key down.
- [x] On beta (2026-11-22): the app over the air on merge; the migration, runner and engine by hand by Álvaro (deploys are not in CI yet, environments.md task 7). Lesson: a PR with a migration breaks the beta app until those three run, so run them right after its merge.
- [x] «Usar esta primero» on an account's page (decision 6): PR #55, 2026-11-23.
- [ ] Tried with a real second Claude sign-in on the beta, and the limit bars filled by a real reply.
