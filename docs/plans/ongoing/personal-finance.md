# Personal finance: Jaime's four banks behind his Finanzas agent

**Priority:** high — Jaime (2026-12-10): «tenemos que conseguir que los agentes de Ghostaff tengamos uno de finanzas SI O SI»; «NO QUIERO HACER MANUALIDADES»
**Gate:** none
**Next:** Task 12 Steps 3–6 with Jaime on beta (create Finanzas, connect from the chat cards; MyInvestor is connected (2026-12-12) to the space's `correo` mailbox, 118 operation mails; reading Gmail through the Google connector was ruled out: restricted scope with a yearly CASA, and Google connections last seven days while the app is in Testing); then follow-ups: generation-scoped secret names so a reconnect during the orphan sweep can never lose its new secret (today: rare, asks to reconnect, nothing leaks); IMAP folders other than INBOX for non-Gmail mailboxes before this leaves preview
**Landed:** beta 2026-12-11 (PR #245: engine, migrations 20261211000000–300000, app by EAS Update); `engine-app-banco` in beta's vault; preview on for the space «Jaime» only

## Intent

Jaime wants a Finanzas agent in his personal space «Jaime» that knows his money without him doing anything by hand: where it is, where it goes each month, and how his investments are doing. What it should produce is already in his record ([`jaimerd43/jaime` `memoria/empresa/finanzas.md`](https://github.com/jaimerd43/jaime/blob/main/memoria/empresa/finanzas.md)):

- **The monthly review:** income, spending by category, the shared expenses on Revolut, what went into each investment and what it is worth, savings, net worth.
- **Alerts worth reacting to**, never a routine summary: «si no pasa nada nuevo, no digas nada». The portfolio comes from Trade Republic, not from a list kept by hand.
- **Answers in chat** («¿cuánto llevo gastado este mes en comida?»).

It is for **his own space only** («en principio solo para mi agente»), not a connector offered to customers. Built so that it can become one later without rewriting it.

## The four banks

| Bank | What he uses it for | What we need from it |
|---|---|---|
| CaixaBank (he uses it through the **Imagin** app: same bank, same accounts) | Salary, day-to-day spending | Balance and movements |
| Revolut | Shared expenses with his partner | Balance and movements |
| MyInvestor | Monthly transfer; index funds | Cash account, fund positions and their value |
| Trade Republic | Monthly transfer; shares | Cash, positions and their value, transactions |

## Goals, non-goals, anti-goals

- **Goal:** the four banks read without Jaime's hands. The only thing left for him is what the law or the bank forces: confirming in the bank's app when a PSD2 consent expires (every 90–180 days) and approving a Trade Republic login on his phone when its session ends. Each of those reaches him as a card in Ghostaff with one button, never a silent gap in the agent's numbers.
- **Non-goal:** a bank connector in the public catalogue for customers. Commercial PSD2 needs a paid aggregator contract, and the investment sides of MyInvestor and Trade Republic have no official API at all.
- **Non-goal:** acting on money. No transfers, no orders, no subscriptions. Every tool here only reads.
- **Anti-goal:** a credential the model can see or print (the gap mail-from-direccion.md closed for mail). Credentials live in the vault and are added by the engine.
- **Anti-goal:** raw movements (IBANs, merchants, other people's transfers) copied into the record. The tools read the bank live; only aggregates go into `finanzas/AAAA-MM.md`.
- **Anti-goal:** depending on Jaime's Mac being on.

## Approaches considered

1. **Everything from Jaime's Mac:** a scheduled script pulls the four banks (Enable Banking, `pytr`) and drops files the agent reads. Keeps product code untouched, but stops when the Mac is off and is a dead end if this ever becomes a product connector.
2. **Connectors in Ghostaff's engine** — **picked by Jaime, 2026-12-10.** Each bank is a connection of his space, with its secret in the vault and read-only tools for the agent, as Instagram or the mailbox are today. Trade Republic was first placed on the Mac; the research below moves it into the engine too, if the spike confirms it.
3. **Everything in the cloud with `pytr` run inside agent runs:** a library meant for a terminal, credentials in run variables, no health shown. Dropped.

## Design

### Three connectors, one shape

All three follow the connectors plan ([connectors.md](../ongoing/connectors.md)): a `connections` row (provider, account name, `status`, no secret), the secret in Secret Manager under the connection, tools in `apps/engine/src/tools.ts` with the organisation taken from the run, `failing` turning into a card «Vuelve a conectar …».

They are **not in the public catalogue**: offered only to organisations on an allow-list (Jaime's space), so the product does not change until Jaime and Álvaro decide otherwise.

**1. PSD2 via Enable Banking (`banco`): CaixaBank, Revolut, MyInvestor's cash account.**
- Jaime's own Enable Banking application in its free restricted mode (own accounts, personal use: [terms](https://enablebanking.com/terms), [linked accounts](https://enablebanking.com/docs/api/linked-accounts/)). Its private key in the vault.
- «Conectar banco» opens Enable Banking's flow for the bank picked; Jaime consents once in Imagin / Revolut / MyInvestor; the session id and its `valid_until` are stored.
- Tools: `banco_cuentas`, `banco_saldos`, `banco_movimientos(cuenta, desde, hasta)`.
- Before `valid_until`, a card «Tu permiso con CaixaBank caduca el …: renuévalo» with the same flow. Banks allow about four unattended reads a day per account: enough, since the agent reads on demand and the review is monthly.

**2. Trade Republic (`traderepublic`).**
- No official API. The client follows what [`finanze`](https://github.com/finanze/finanze) does (`trade_republic_client.py`, AGPL: we reimplement, we don't copy): `POST /api/v2/auth/web/login` with phone and PIN, approval in the Trade Republic app, an AWS WAF token, then the session cookies are kept and **resumed** on later calls; a new approval is asked only when the session no longer works.
- When it needs approval, the engine starts the login and sends Jaime a card «Aprueba el acceso en la app de Trade Republic»; it polls for up to two minutes, as the web does.
- Tools: `tr_cartera` (positions, value), `tr_movimientos`, `tr_efectivo`.
- Breaks when Trade Republic changes its web app. The connection goes `failing` and says so; it never invents numbers.

**3. MyInvestor investments (`myinvestor`).**
- PSD2 does not cover funds. MyInvestor's own web API does: [`miai-api`](https://github.com/xivira/miai-api) (MIT) logs in with user, password and a `device_id`, and asks an SMS code **only the first time for each device id**; `finanze` reads funds, ETFs and portfolios the same way.
- Tools: `myinvestor_cartera` (funds, units, value), `myinvestor_movimientos`.
- **Fallback if the spike fails:** MyInvestor emails every fund operation to Jaime's personal mailbox (fund, units, price, amount in the subject). The agent already has that mailbox through the Correo connection, so positions can be rebuilt from those mails and valued with each fund's published net asset value. Worse (it drifts if a mail is missing), but needs nothing from Jaime.

### The agent

- A **Finanzas** agent in the space «Jaime», given these connections and his Gmail mailbox through `agents.accounts`. Its `AGENTS.md` carries the review format and the alert rule from `finanzas.md`.
- **Monthly review:** a routine ([agent-routines.md](../ongoing/agent-routines.md)) on the 1st writes `finanzas/AAAA-MM.md` (aggregates only) and posts a short summary in chat.
- **Alerts:** a routine on market days reads `tr_cartera` and news, and writes only when there is something to react to. It **replaces Dirección's «Vigilar Nvidia»** ([agent-routines.md](../ongoing/agent-routines.md)): that routine is deleted the day Finanzas' first alert fires, so there are never two (my call).
- **Only Finanzas reads the banks** (my call). An agent with `agents.accounts = null` gets every connection of its organisation today (`tools.ts`, `restrictTo`), so Dirección would read the banks too. The bank connections are therefore given only by name: `null` does not include them, and Finanzas lists them in `agents.accounts`.
- **The monthly files go to `memoria/empresa/finanzas/AAAA-MM.md`** (my call): aggregates only, in his own personal space, so Dirección reading them is wanted, not a leak.

### The two spikes, first

Throwaway, against Jaime's real accounts, run from a Cloud Run job in beta (where the engine lives), not from the Mac:

1. **Trade Republic:** can the v2 login, including the WAF token, be done from Cloud Run? How long does a resumed session last? If the WAF token cannot be had from Cloud Run, Trade Republic falls back to a small collector on Jaime's Mac that pushes into the same connection, and this plan says so.
2. **MyInvestor:** does a validated `device_id` really log in again without SMS, how long does a token last, and does it return fund positions with units and value?

Each spike's answer is written here before building on it.

## Open questions

1. ~~Where the Trade Republic PIN and the MyInvestor password live.~~ **In the vault** (the recommendation; Jaime, 2026-12-10: «procede»): the engine logs in again by itself and his only act is approving on the phone.
2. **Revolut's shared expenses** (answered when Jaime links Revolut in Enable Banking: which accounts it lists). Jaime's own account that his partner sends money to, a joint account, or a Revolut group or shared space? PSD2 with Jaime's consent sees his own account; a joint account may need checking, and its movements are someone else's too; a group or shared space is probably not in PSD2 at all, and that part of the review would need another way in.
3. **Telling Álvaro.** It is product code in the engine, even if hidden behind the allow-list. Jaime tells him; nothing waits on it.

## Left to the builder

- Whether the three providers share one module or are three files (`enableBanking.ts`, `tradeRepublic.ts`, `myInvestor.ts`, like `instagram.ts`).
- How the allow-list is expressed (a column on `organizations`, a setting, an environment variable in the engine).
- Spending categories: the agent proposes them in the first review and Jaime corrects them; they live in the record.

---

# Implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Jaime's Finanzas agent, in his space «Jaime» on beta, reads CaixaBank, Revolut, MyInvestor and Trade Republic live and answers «¿cuánto gasto al mes?» and «¿cuánto tengo invertido?», with every bank connected from Conexiones or from the agent's chat.

**Architecture:** three read-only connectors in the engine, built the way `correo` is (`mailboxes.ts`: a `connections` row without secrets, the credential in the vault, tools exposing `providerOf`/`accountProviders` so `restrictTo` works). `banco` reuses the sign-in round trip of `accounts.ts` (`connection_attempts`, `returnFromProvider`) with Enable Banking as the provider; `myinvestor` and `traderepublic` are a form plus a second step (SMS code, or approval in the phone app). A per-organisation allow-list keeps them out of every other organisation's catalogue, and a new catalogue flag keeps them out of agents that were given «every account».

**Tech Stack:** TypeScript (engine on Hono, Node `crypto` for RS256, Node's own `WebSocket` for Trade Republic's socket), Supabase migrations + pgTAP, Expo Router app, vitest, jest-expo.

**Spec:** the design above, same file.

## Global Constraints

- Every tool here has `writes: false`. No tool moves money, places an order or changes anything in a bank.
- No credential, token, cookie, IBAN or PIN in the database, the app, a log line or a tool's output. Credentials live in the vault; logs go through `log.ts` with `nameOnly` errors.
- `connections` keeps only `provider`, `hint` (the bank's name, «MyInvestor», «Trade Republic»), `settings` without secrets, `status`.
- New migrations are dated after `20261210400000` (`scripts/check-migration-order.sh`); every table change gets its pgTAP test (AGENTS.md rule 2) and every Supabase store its `*.db.test.ts` (rule 7).
- The app's words are Spanish, in the tone of the rest of Conexiones.
- Fixtures recorded from Jaime's real accounts are anonymised before they are committed: invented names, IBANs, amounts and ISINs of public funds only.
- Work happens in a worktree of `ghostaff-ai/app` on `feat/personal-finance`, never in the main checkout (parallel sessions).

## Review Focus

1. **A PSD2 consent that expired or a bank that limits reads (HTTP 429, about four unattended reads a day):** the tool says so in words and the connection turns `failing` on expiry; the agent never fills the gap with a guess. Tested in Task 6.
2. **Several pages of movements** (`continuation_key`) over a month or more: the tool follows every page up to `TOOL_OUTPUT_LIMIT` and says when it cut. Tested in Task 5.
3. **A MyInvestor mail missing or in a new shape:** an unknown subject is skipped, never guessed; a fund with no current price is valued at its last operation price, said with its date. Tested in Tasks 7–8.
4. **An agent given «every account» (`agents.accounts = null`, Dirección):** gets no bank tool, in chat, in a draft's trial and in a run. Tested in Task 3.
5. **Positions in two currencies** (a fund priced in USD): values are reported per currency with the bank's own EUR value when it gives one, never summed across currencies. Tested in Tasks 8 and 11.

---

### Task 1: Three spikes against Jaime's real accounts (throwaway)

Throwaway scripts in the worktree's `scratch/finance-spikes/` (added to `.git/info/exclude`, never committed). Credentials come from the Keychain (`security find-generic-password -s ghostaff-finanzas -a <account> -w`), never from arguments or the screen. Each spike ends with its answers written into this plan under «Spike results», and with anonymised response shapes saved to `apps/engine/test/fixtures/finance/` (committed in the task that first uses them).

- [ ] **Step 1: Enable Banking.** With the application id Jaime gives and his `.pem` from `~/Downloads`: sign a JWT (RS256, `kid` = application id, `iss` `enablebanking.com`, `aud` `api.enablebanking.com`, `exp` ≤ 1 h), `GET /aspsps?country=ES&psu_type=personal`, and record the exact `name` of CaixaBank, Revolut and MyInvestor and each one's `maximum_consent_validity`. Then `POST /auth` for one bank with `redirect_url` `https://engine-1002624835789.europe-west1.run.app/connections/oauth/banco/callback`, Jaime authorises, the code is read from the redirect, `POST /sessions`, `GET /accounts/{uid}/balances` and one month of `/transactions`. Record: which Revolut accounts appear (open question 2), the balance types each bank returns, whether amounts are signed or carry `credit_debit_indicator`.
- [ ] **Step 2: MyInvestor.** `POST https://app.myinvestor.es/myinvestor-server/rest/public/usuarios/login-psd2` with `tipoLogin: "USUARIO"` and a new `deviceId` (UUID) → SMS → `validar-otp` → token. Then, a second login with the same `deviceId`: does it return `loginFinalizadoDto` without SMS? Read `GET …/protected/cuentas/efectivo?soloActivas=false`, the savings accounts list, and `GET …/protected/inversiones/{id}`. Record the token's lifetime (call again after an hour) and the fields for fund name, ISIN, units, market value, cost, currency.
- [ ] **Step 3: Trade Republic from Cloud Run.** Run the v2 web login (`POST https://api.traderepublic.com/api/v2/auth/web/login` with phone and PIN, then poll the process until Jaime approves in the app) **from a one-off Cloud Run job in `ghostaff-beta`** (image built from the spike folder, credentials passed as job secrets created for the spike and deleted after). Record: whether an `x-aws-waf-token` is required from Cloud Run's addresses and whether it can be obtained without a browser; the cookies returned; then, from the same job a day later, whether the stored cookies still open the socket (`wss://api.traderepublic.com`) and read `compactPortfolio` and `timelineTransactions`.
- [ ] **Step 4: Write «Spike results» in this plan and decide Trade Republic's place.** If Step 3 shows the login works from Cloud Run without a browser, Tasks 10–12 stand as written. If it needs a browser for the WAF token, Tasks 10–12 are replaced, before anyone starts them, by a collector on Jaime's Mac that pushes the same `tr_*` data into the engine (a plan of its own), and the rest of this plan is unaffected. Likewise, if Step 2 shows MyInvestor asks for an SMS on every login, Tasks 7–8 are replaced by the design's fallback (positions rebuilt from MyInvestor's operation mails through the `correo` connection, valued with each fund's published net asset value) before anyone starts them.
- [ ] **Step 5: Commit the plan's update** (docs only, to `develop`).

### Task 2: The catalogue knows bank connectors

**Files:**
- Modify: `packages/shared/src/connectors.ts` (new kinds and flags, three entries in area `'Facturas, cobros y banco'`)
- Modify: `packages/shared/src/models/index.ts:189` (`ConnectionMethod` gains `'psd2' | 'login'`)
- Test: `packages/shared/test/connectors.test.ts`

**Interfaces:**
- Produces: `interface BankConnector extends ConnectorBase { kind: 'bank' }`; `interface LoginConnector extends ConnectorBase { kind: 'login' }`, `interface MailSourceConnector extends ConnectorBase { kind: 'mail'; sender: string }`; on `ConnectorBase`: `preview?: true` (shown only to organisations that list it) and `explicitGrant?: true` (never part of «every account»). Entries `banco` (kind `bank`), `myinvestor` (kind `mail`, `sender: 'notificaciones@myinvestor.es'`), `traderepublic` (kind `login`), all three `preview: true, explicitGrant: true`. Helper `export function grantedByDefault(id: string): boolean` (false for `explicitGrant`).

- [ ] **Step 1: Write the failing tests:** `banco`, `myinvestor`, `traderepublic` exist in area `'Facturas, cobros y banco'`; each has `preview` and `explicitGrant`; `grantedByDefault('banco') === false`, `grantedByDefault('correo') === true`; `accountNeed('banco', states with banco ok, null) === 'grant'`.
- [ ] **Step 2: Run** `pnpm --filter @ghostaff/shared test connectors` — FAIL.
- [ ] **Step 3: Implement.** `accountNeed` treats `agentAccounts == null` as «not given» for `explicitGrant` connectors. Copy: `banco` title «Tus bancos: saldos y movimientos», reach «Tus agentes podrán ver los saldos y movimientos de las cuentas que conectes. Solo leer: nunca mueven dinero.», before «Al conectar, tu banco te pedirá confirmarlo en su app. Cada pocos meses te avisaremos para renovarlo.»; `myinvestor` title «MyInvestor: tus fondos», reach «Tus agentes podrán ver tus fondos y su valor, sacados de los correos de operaciones de MyInvestor. Solo leer.», before «Necesita tu correo conectado: ahí llegan las confirmaciones de MyInvestor.»; `traderepublic` title «Trade Republic: tus acciones», reach «Tus agentes podrán ver tu cartera, su valor y tus movimientos. Solo leer.», before «Cuando haga falta, te pediremos aprobar el acceso en la app de Trade Republic.»
- [ ] **Step 4: Run** `pnpm --filter @ghostaff/shared test` — PASS; `pnpm typecheck` — PASS (fix any exhaustive `switch` on `kind` it finds).
- [ ] **Step 5: Commit** `feat(shared): bank connectors in the catalogue, preview and explicit grant`.

### Task 3: Database, allow-list and explicit grant

**Files:**
- Create: `supabase/migrations/20261211000000_bank_connections.sql`
- Create: `supabase/tests/database/bank_connections.test.sql`
- Modify: `apps/engine/src/tools.ts` (`restrictTo`)
- Modify: `apps/mobile/lib/connections.ts` (`connectorSections` hides previews the organisation lacks), `apps/mobile/app/(app)/herramientas/[id].tsx` (an explicit connector shows off for an agent with `accounts = null`)
- Test: `apps/engine/test/tools.test.ts`, `apps/mobile/__tests__/herramientas.test.tsx`

**Interfaces:**
- Produces (SQL): `organizations.preview_connectors text[] not null default '{}'`, writable only by the service role; `connections.method` allows `'psd2'` and `'login'`; `connections_psd2_check ((method = 'psd2') = (kind = 'account' and provider = 'banco'))`; `connections_login_check ((method = 'login') = (kind = 'account' and provider = 'traderepublic'))`, `connections_mail_check ((method = 'mail') = (kind = 'account' and provider = 'myinvestor'))` (method list gains `'mail'` too); `account_key` becomes `'banco:' || lower(hint)` for `banco` (one row per bank), unchanged otherwise.
- Produces (engine): `restrictTo(tools, allowed)` drops tools whose provider is `explicitGrant` when `allowed == null`; `export async function previewAllowed(client, orgId, provider): Promise<boolean>` in `apps/engine/src/connections.ts`.

- [ ] **Step 1: Write the failing pgTAP test:** a member cannot update `preview_connectors`; a `banco` row with `method 'psd2'` inserts; `method 'psd2'` with provider `correo` fails the check; two `banco` rows with hints `CaixaBank` and `Revolut` coexist; two `myinvestor` rows conflict.
- [ ] **Step 2: Run** `pnpm db:test` — FAIL.
- [ ] **Step 3: Write the migration** (replace the generated `account_key` expression and the method check by dropping and re-adding them, as `20261201950000_mailboxes.sql` did).
- [ ] **Step 4: Run** `pnpm db:test` — PASS.
- [ ] **Step 5: Write the failing vitest:** `restrictTo(tools with a banco tool and a google tool, null)` keeps only the google tool; with `['banco']` keeps only banco; `runAgentTools` for an agent with `accounts = null` lists no `banco_*` tool.
- [ ] **Step 6: Implement** in `tools.ts` (look up the provider's connector with `connectorFor`; providers outside the catalogue keep today's behaviour) and the two app changes; the app reads `preview_connectors` with the organisation it already loads.
- [ ] **Step 7: Run** `pnpm check` — PASS. **Commit** `feat: bank connections in the database, preview allow-list, explicit grant`.

### Task 4: Enable Banking client

**Files:**
- Create: `apps/engine/src/enableBanking.ts`
- Test: `apps/engine/test/enableBanking.test.ts`, fixtures `apps/engine/test/fixtures/finance/eb-*.json`

**Interfaces:**
- Produces:
  - `interface EbApp { appId: string; privateKey: string }` (read with `appClient(vault, 'banco')`: `client_id` = application id, `client_secret` = the PEM, stored by `scripts/connector-app.sh beta banco <app-id>`)
  - `function ebJwt(app: EbApp, now: Date): string` (RS256, 1 h)
  - `class EnableBanking { constructor(app: EbApp, f: typeof fetch, now?: () => Date); banks(country: 'ES'): Promise<EbBank[]>; startAuth(p: { bank: string; state: string; redirectUrl: string; validUntil: Date }): Promise<{ url: string }>; createSession(code: string): Promise<EbSession>; session(id: string): Promise<{ status: EbSessionStatus; validUntil: string }>; balances(accountUid: string): Promise<EbBalance[]>; transactions(accountUid: string, from: string, to: string, maxPages: number): Promise<{ items: EbTransaction[]; cut: boolean }>; endSession(id: string): Promise<void> }`
  - `interface EbBank { name: string; country: string; maxConsentSeconds: number }`, `interface EbSession { sessionId: string; validUntil: string; accounts: { uid: string; name: string | null; currency: string; ibanLast4: string | null }[] }`
  - `class EbConsentGone extends Error` (401, or session not `AUTHORIZED`), `class EbRateLimited extends Error` (429)

- [ ] **Step 1: Write the failing tests:** the JWT's header and claims (decode, verify with the public half of a test key generated in the test); `startAuth` posts `access.valid_until`, `aspsp {name, country:'ES'}`, `state`, `redirect_url`, `psu_type: 'personal'`; `transactions` follows `continuation_key` across two fixture pages and stops at `maxPages` with `cut: true`; 429 → `EbRateLimited`; 401 → `EbConsentGone`; `createSession` keeps only the last four digits of an IBAN.
- [ ] **Step 2: Run** `pnpm --filter @ghostaff/engine test enableBanking` — FAIL.
- [ ] **Step 3: Implement** with `node:crypto` `createSign('RSA-SHA256')`; no new dependency.
- [ ] **Step 4: Run** — PASS. **Commit** `feat(engine): Enable Banking client`.

### Task 5: `banco` connections and tools

**Files:**
- Create: `apps/engine/src/banks.ts`
- Modify: `apps/engine/src/app.ts` (routes), `apps/engine/src/server.ts` (wiring next to `mailboxes`, `chatDeps.bankToolsFor`, `actions`, run tools), `apps/engine/src/chat.ts:1153,1672`, `apps/engine/src/runTools.ts:37-40`, `apps/engine/src/vault.ts` (`bankSecretName(orgId, bank)`)
- Modify: `packages/shared/src/services/index.ts` (`listBanks`, `startBankConnect`, `finishBankConnect`, `disconnectBank`)
- Test: `apps/engine/test/banks.test.ts`, `apps/engine/test/banks.db.test.ts`

**Interfaces:**
- Consumes: `EnableBanking` (Task 4); `connection_attempts` through `AccountDeps.accounts.createAttempt/takeAttempt`; `returnFromProvider` unchanged (the callback is `/connections/oauth/banco/callback`, `callbackKey('banco') === 'banco'`).
- Produces:
  - Routes: `GET /connections/banks/list?org=` → `{ banks: string[] }` (the ES names); `POST /connections/banks/start {orgId, bank, returnTo}` → `{ url }`; `POST /connections/banks/finish {state, code}` → `{ result: AccountConnectResult }`; `DELETE /connections/banks/:id?org=`. All refuse with 403 `not_in_preview` unless `previewAllowed(orgId, 'banco')`, and require an owner.
  - Vault per bank: `{ sessionId, accounts: [{uid, name, currency, ibanLast4}], validUntil }`. Row: `provider 'banco'`, `method 'psd2'`, `hint` the bank's name, `settings { validUntil, accounts: [{ name, currency, ibanLast4 }] }`.
  - `export async function bankTools(deps: BankDeps, orgId: string): Promise<AgentTools>` with `banco_cuentas()` (bank, account, currency, balance with its type and date) and `banco_movimientos({ banco?, cuenta?, desde, hasta })` (date, amount signed, currency, counterparty, concept; ordered by date; `cut` said at the end). `providerOf` → `'banco'`.
  - In-memory cache per account in the engine process: balances 1 h, a closed month's movements 24 h, the current month 1 h.
- [ ] **Step 1: Write the failing tests** (`banks.test.ts`, through `createApp` with fakes as `mailboxes.test.ts` does): an organisation not on the allow-list gets 403; start stores an attempt with provider `banco` and returns Enable Banking's URL; finish by another user → 403 `not_yours`; finish stores the vault JSON and a row whose `settings` has no `uid` or IBAN; `banco_movimientos` over two pages returns both; `EbConsentGone` turns the row `failing` and the tool answers «El permiso con CaixaBank ha caducado: hay que renovarlo en Conexiones.»; `EbRateLimited` answers «CaixaBank no deja más consultas automáticas hoy.» without changing the status; a second read within the hour makes no request.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** `banks.ts`, its Supabase store (rows `kind 'account'`, `provider 'banco'`), routes and wiring. `validUntil` asked for is the bank's `maxConsentSeconds`.
- [ ] **Step 4: Write** `banks.db.test.ts` (save two banks, set one failing by version, remove) and **run** `pnpm test:db` — PASS.
- [ ] **Step 5: Consent expiry warning.** In `banks.ts`, `export async function warnExpiringBanks({ store, notices }, now)` (consents ending in seven days or less), ticked from the engine's existing tick (`tick.ts`), which queues one push notice (outbox kind `notice`, `queue_notice()`, 09:00–21:00 Madrid) per bank per expiry to whoever connected it (every owner if they no longer are one): «Tu permiso con CaixaBank caduca el 12 de marzo. Renuévalo para que tus agentes sigan viendo tus movimientos.», opening `/empresa/conexiones/banco`; a consent already over turns the bank `failing`. Test: one notice, not two, for the same expiry. (A decision card was the first idea: see «Spike results».)
- [ ] **Step 6: Run** `pnpm check` — PASS. **Commit** `feat(engine): bank connections over PSD2 and their tools`.

### Task 6: `banco` in the app

**Files:**
- Create: `apps/mobile/app/(app)/(tabs)/empresa/conexiones/banco.tsx`, `apps/mobile/components/connections/BanksPage.tsx`, `apps/mobile/lib/hooks/useBankConnect.ts`
- Modify: `apps/mobile/components/chat/AccountAskCard.tsx` and `apps/mobile/lib/hooks/useAccountAsks.ts` (an ask for `banco` opens the bank picker inline, as `correo` shows `MailboxForm`), `apps/mobile/components/connections/ConnectorLogo.tsx` (a bank glyph)
- Test: `apps/mobile/__tests__/banks.test.tsx`, `apps/mobile/__tests__/AccountAskCard.test.tsx`

**Interfaces:**
- Consumes: the services of Task 5.
- Produces: `useBankConnect().connect(bank: string, returnPath: string): Promise<AccountConnectResult>`, built like `useAccountConnect` (auth session, parse `state`/`code`, `finishBankConnect`).

- [ ] **Step 1: Write the failing tests:** the page lists connected banks with «Caduca el …» and «Revisar» for failing ones; «Conectar otro banco» shows the names from `listBanks` with a search field; picking CaixaBank calls `startBankConnect` with `bank: 'CaixaBank'`; the chat card for `banco` shows the same picker and resumes the agent after `ok`.
- [ ] **Step 2: Run** `pnpm app:test banks` — FAIL.
- [ ] **Step 3: Implement.** The page's top line: «Conecta tus bancos. Solo leer: nunca mueven dinero.»
- [ ] **Step 4: Run** `pnpm app:test` — PASS. **Commit** `feat(app): connect your banks`.

### Task 7: MyInvestor from its mails

MyInvestor's web API is closed (Spike results), so its connector reads the operation mails in one of the organisation's `correo` mailboxes. Its card exists so the person sees MyInvestor connected like any bank.

**Files:**
- Create: `apps/engine/src/myInvestorMail.ts` (parsing and positions), `apps/engine/src/fundPrices.ts` (today's net asset value)
- Modify: `packages/shared/src/connectors.ts` (`myinvestor` becomes `kind: 'mail'` with `sender: 'notificaciones@myinvestor.es'`; Task 2's `second` stays only on `traderepublic`)
- Test: `apps/engine/test/myInvestorMail.test.ts`, `apps/engine/test/fundPrices.test.ts`, fixtures `apps/engine/test/fixtures/finance/mi-subjects.txt` (invented subjects in the real format)

**Interfaces:**
- Produces: `type MiOperation = { date: string; kind: 'suscripcion' | 'reembolso'; fund: string; units: number; price: number; amount: number; currency: 'EUR' | 'USD' } | { date: string; kind: 'transferencia_entrada' | 'transferencia_salida' | 'intereses'; amount: number; currency: 'EUR' }`; `function parseMiSubject(subject: string): MiOperation | null`; `function positionsFrom(ops: MiOperation[]): MiPosition[]` with `interface MiPosition { fund: string; units: number; invested: number; currency: 'EUR' | 'USD'; lastPrice: number; lastPriceDate: string }` (invested: subscriptions minus the cost basis of redemptions, average-cost method; a fund whose units reach zero is dropped); `interface FundPrices { price(fund: string, currency: string): Promise<{ price: number; date: string } | null> }`.
- `fundPrices.ts`: a table `FUND_ISINS` from the mail's fund name to its ISIN (seeded with the five names in Jaime's mails; an unknown name gets no price) and one public source of a fund's last net asset value by ISIN, chosen by the implementer and recorded in this plan. Unreachable source or unknown fund: `null`, and the tool values that fund at its last operation price, saying so with its date.

- [ ] **Step 1: Write the failing tests:** every subject shape in Spike results parses (numbers with `,` and `.` thousands, `TIT: 3.70522`, `1,500.00`, `100,00`, `0,36`); a newsletter subject returns `null`; two subscriptions and a partial redemption give the right units and invested amount; a fully redeemed fund disappears; USD funds stay in USD.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS. **Commit** `feat(engine): MyInvestor positions from its operation mails`.

### Task 8: `myinvestor` connection and tools

**Files:**
- Create: `apps/engine/src/myInvestorTools.ts`
- Modify: `apps/engine/src/app.ts`, `server.ts`, `chat.ts`, `runTools.ts` (as in Task 5), the migration of Task 3 (`method 'mail'` with `connections_mail_check ((method = 'mail') = (kind = 'account' and provider = 'myinvestor'))`), `packages/shared/src/services/index.ts` (`connectMailSource`, `disconnectMailSource`)
- Test: `apps/engine/test/myInvestorTools.test.ts`

**Interfaces:**
- Consumes: `mailboxTools`' plumbing in `mailboxes.ts`/`mail.ts` (`searchMail` with `from`, `since`), Task 7.
- Produces: `POST /connections/mail-sources/myinvestor {orgId}`: owner, allow-list; looks through the organisation's `ok` mailboxes for mail from the sender and stores the one with the most as `settings { mailboxId }`, `hint 'MyInvestor'`; `409 no_mail` with «No encontramos correos de MyInvestor en tus buzones conectados.» when none. `DELETE` the same path. No secret of its own.
- Tools: `myinvestor_cartera()` (per fund: units, invested, today's value and its date or the last operation price and its date, gain; totals per currency) and `myinvestor_movimientos({ desde })` (operations, transfers and interest from the mails). The mailbox's parsed operations are cached per organisation for an hour. The mailbox turning `failing` makes the tool say «No puedo leer tu correo: reconéctalo en Conexiones.»

- [ ] **Step 1: Write the failing tests:** allow-list 403; connect picks the mailbox with mail from the sender and refuses with `no_mail`; `myinvestor_cartera` over the fixture subjects with a fake price source gives values, and with the source failing says «precio de la última compra, del 8 de diciembre»; an agent with `accounts = null` gets no `myinvestor_*` tool.
- [ ] **Step 2–4:** run FAIL, implement, `pnpm check` PASS. **Commit** `feat(engine): MyInvestor connection and tools`.

### Task 9: Trade Republic and MyInvestor in the app

**Files:**
- Create: `apps/mobile/app/(app)/(tabs)/empresa/conexiones/myinvestor.tsx`, `.../traderepublic.tsx`, `apps/mobile/components/connections/TradeRepublicForm.tsx`, `apps/mobile/components/connections/MailSourcePage.tsx`
- Modify: `AccountAskCard.tsx`, `useAccountAsks.ts`, `ConnectorLogo.tsx`
- Test: `apps/mobile/__tests__/tradeRepublicForm.test.tsx`, `apps/mobile/__tests__/mailSource.test.tsx`

**Interfaces:**
- Produces: `TradeRepublicForm({ orgId, onConnected })`: «Teléfono» (with `+34` prefilled) and «PIN» (four digits, secure), then «Abre la app de Trade Republic y aprueba el acceso» while it calls `confirmLogin` every 3 s for up to 2 min, then «Volver a intentarlo». `MailSourcePage`: «MyInvestor se lee de sus correos de operaciones» with the mailbox it uses, «Conectar» (calls `connectMailSource`), and when there is no mailbox, a button to the Correo card first.

- [ ] **Step 1: Write the failing tests:** the form's two states and its timeout; the MyInvestor page without a mailbox sends to Correo, with one connects; the chat card renders the right one for `traderepublic` and `myinvestor` and resumes the agent.
- [ ] **Step 2–4:** run FAIL, implement, `pnpm app:test` PASS. **Commit** `feat(app): connect Trade Republic and MyInvestor`.

### Task 10: Trade Republic client

**Files:**
- Create: `apps/engine/src/tradeRepublic.ts`
- Test: `apps/engine/test/tradeRepublic.test.ts`, fixtures `tr-*.json` (anonymised from the spike)

**Interfaces:**
- Produces: `class TradeRepublic { constructor(f: typeof fetch, socket: (url: string, headers: Record<string, string>) => WebSocketLike); startLogin(p: { phone: string; pin: string; deviceId: string }): Promise<{ processId: string; cookies: TrCookies }>; pollLogin(processId: string, cookies: TrCookies): Promise<'waiting' | 'expired' | { cookies: TrCookies }>; refresh(cookies: TrCookies): Promise<TrCookies>; portfolio(cookies: TrCookies): Promise<TrPosition[]>; cash(cookies: TrCookies): Promise<{ amount: number; currency: string }[]>; transactions(cookies: TrCookies, since: string): Promise<TrTransaction[]> }`; `type TrCookies = Record<string, string>`; `interface TrPosition { isin: string; name: string; kind: 'stock' | 'crypto'; shares: number; averagePrice: number; price: number | null; value: number | null; currency: 'EUR' }`; `class TrSessionGone extends Error`.
- Exactly as Spike results describe: the three `x-tr-*` headers (app version fetched once a day), `deviceId` kept with the cookies, `refresh` before any read when `tr_session` is older than four minutes, `secAccNo` from `tr_claims`, prices from `ticker` `<isin>.LSX` (`.BHS` for `cryptos`), `name` falling back to the ISIN. Node's own `WebSocket` with `{ headers }`; no new dependency.

- [ ] **Step 1: Write the failing tests** with a fake fetch and socket replaying the fixtures: login headers present; `pollLogin` `waiting` then cookies; `410` → `expired`; `refresh` keeps `tr_refresh` and replaces `tr_session`; `portfolio` sends `secAccNo` and maps both categories with prices; refresh answering 401 → `TrSessionGone`.
- [ ] **Step 2–4:** run FAIL, implement, run PASS. **Commit** `feat(engine): Trade Republic client`.

### Task 11: `traderepublic` connection and tools

**Files:**
- Create: `apps/engine/src/brokers.ts`, `apps/engine/src/tradeRepublicTools.ts`
- Modify: `apps/engine/src/app.ts`, `server.ts`, `chat.ts`, `runTools.ts`, `vault.ts` (`loginSecretName(orgId, provider)`), `packages/shared/src/services/index.ts` (`connectLogin`, `confirmLogin`, `reloginLogin`, `disconnectLogin`)
- Test: `apps/engine/test/brokers.test.ts`, `apps/engine/test/brokers.db.test.ts`

**Interfaces:**
- Produces: `POST /connections/logins/traderepublic {orgId, phone, pin}` → `{ pendingId }`; `POST /connections/logins/traderepublic/confirm {orgId, pendingId}` → `{ result: 'ok' | 'waiting' | 'expired' }`; `POST /connections/logins/traderepublic/relogin {orgId}` → `{ pendingId }` with the stored phone and PIN; `DELETE /connections/logins/traderepublic?org=`. A pending login waits ten minutes at most, bound to the user and organisation that started it, as a row of `connection_attempts` (migration `20261211200000_login_attempts.sql`: `state` is the pending id, `checking_until` holds it while one confirm checks Trade Republic) and its secret half `{ phone, pin, deviceId, processId, cookies }` in the vault (`pendingLoginSecretName`), so whichever engine instance the next confirm reaches can finish it; one per organisation (a new start replaces the one before), swept by the tick when nobody confirms it, and its secret half removed through the `connection_secret_orphans` queue when the row goes any other way. Vault `{ phone, pin, deviceId, cookies }`, written again whenever a refresh changes the cookies. Row `method 'login'`, `hint 'Trade Republic'`.
- Tools: `tr_cartera()` (per position: name, shares, average price, price, value, gain; totals), `tr_efectivo()`, `tr_movimientos({ desde })`. On `TrSessionGone` the row turns `failing` and the tool answers «Trade Republic pide aprobar el acceso otra vez: en Conexiones, «Volver a conectar» y apruébalo en su app.»; the card's button calls `relogin`, so Jaime only approves.
- [ ] **Step 1: Write the failing tests:** allow-list 403; connect + confirm stores vault and row; confirm by another user 403; relogin needs no form; refreshed cookies are written back; `TrSessionGone` → `failing`; Dirección (`accounts = null`) gets no `tr_*` tool.
- [ ] **Step 2–4:** run FAIL, implement, `brokers.db.test.ts` and `pnpm check` PASS. **Commit** `feat(engine): Trade Republic connection and tools`.

### Task 12: Live on beta, and Finanzas made in the app

Person steps are Jaime's; the rest is the implementer's.

- [ ] **Step 1:** `/code-review` of the branch, then `pnpm pr:land` (CI deploys engine and app to beta on merge to `develop`).
- [ ] **Step 2:** `bash scripts/connector-app.sh beta banco <app-id>` with the PEM (the script reads the secret from a file, never the command line), and add `banco`, `myinvestor`, `traderepublic` to `preview_connectors` of the space «Jaime» on beta with the service role.
- [ ] **Step 3 (Jaime, on his phone):** in Equipo › nuevo agente, make **Finanzas** with the builder: its task is the review and the alert rule of `memoria/empresa/finanzas.md`, its accounts `banco`, `myinvestor`, `traderepublic`, `correo`, its routines «Revisión del mes» (day 1, 09:00) and «Avisos de mi cartera» (weekdays, 08:40). In its chat, Finanzas asks for each bank and he connects them from the cards.
- [ ] **Step 4: Verify** with Jaime in Finanzas' chat: «¿Cuánto he gastado este mes y en qué?», «¿Cuánto tengo invertido y cuánto gano?», «¿Cuánto entró este mes en Revolut para los gastos comunes?» Each answer matches what his bank apps show today; Dirección, asked the same, says it cannot see his banks.
- [ ] **Step 5:** after Finanzas' first alert, delete Dirección's «Vigilar Nvidia» routine; update `Landed: beta` and the record's `finanzas.md` (connected, how it is reviewed). The plan retires to `docs/decisions/` when the first monthly review has been written on 1 January.

## Spike results

(Written by Task 1.)

- **Enable Banking linking (Jaime, 2026-12-10):** CaixaBank and Revolut linked in the Control Panel. MyInvestor refused («imposible de autenticar»), so its cash account does not come through PSD2: MyInvestor is read only through Task 1 Step 2's private API, or, failing that, its operation mails (Jaime agrees to the mails).
- **Enable Banking, read (2026-12-11, from the Mac):** the JWT, `GET /application` (active, `PRODUCTION`, AIS restricted) and `GET /aspsps?country=ES` work. Names: `CaixaBank`, `imagin`, `Revolut`, `MyInvestor Banco`; every one offers `maximum_consent_validity` 15552000 s (180 days). CaixaBank: one account, balances `CLBD` and `FWAV`, about 90 movements a month in pages of about 20 (`continuation_key`). Revolut: 15 accounts in one session: the main one per currency (EUR, GBP, USD) and 12 `SVGS` savings spaces, most of them empty for years; the USD account and one savings space answer `400 ASPSP_ERROR` every time, so **one account failing must not fail the tool** (it says which one it could not read). No joint account appears. In both banks amounts are always positive and `credit_debit_indicator` (`CRDT`/`DBIT`) gives the direction; movements carry `merchant_category_code`, `creditor`/`debtor`, `remittance_information`, `balance_after_transaction`: categories come from the MCC first. The auth URL's host can be `auth.enablebanking.com` or `tilisy.enablebanking.com`; an abandoned authorisation comes back with `error=access_denied` and `error_description=Cancelled by user`.
- **MyInvestor's web API: closed.** `app.myinvestor.es` sits behind Imperva (Incapsula): a script gets its 403 challenge page, before any login. Not pursued (fragile, and it could flag the account). **Tasks 7–8 are replaced by the mail fallback:** `notificaciones@myinvestor.es` sends one mail per fund operation since 2024-08 (`CONFIRMACIÓN DE OPERACIÓN DE VALORES : <account> # <date> # SUSCRIPCION|REEMBOLSO # <fund> # TIT: <units> # PRE: <price> # <amount> <EUR|USD>`), per transfer in and out, and per monthly interest payment, all in the subject. Positions are rebuilt from them; today's value needs each fund's current net asset value.
- **Trade Republic, from the Mac (2026-12-11): works, no WAF token needed.** `POST /api/v2/auth/web/login` with `phoneNumber`, `pin` and the headers `x-tr-platform: web`, `x-tr-app-version` (from `https://app.traderepublic.com/app-version.txt`, today `2.2650.29`) and `x-tr-device-info` (base64 JSON with a `stableDeviceId`); without them it answers `400 MISSING_REQUIRED_HEADER`. Then `GET /api/v2/auth/web/login/processes/{id}` every 3 s: `PENDING` until Jaime approves in the app (about two minutes, then `410`), then `CONFIRMED` with the cookies `tr_session` (5 minutes), `tr_refresh`, `tr_claims`, `tr_device`. `GET /api/v1/auth/web/session` with them returns a fresh `tr_session` without any approval. Socket `wss://api.traderepublic.com` with the cookies as a header (Node 22's own `WebSocket` takes `{ headers }`: **no `ws` dependency**): `connect 31 {locale, platformId: 'webtrading', platformVersion, clientId: 'app.traderepublic.com', clientVersion}` → `connected`; `sub <id> {"type":"compactPortfolioByType","secAccNo":<from tr_claims>}` (without `secAccNo` the categories come back empty) gives `stocksAndETFs` and `cryptos` with `isin, name, netSize, averageBuyIn`; `{"type":"ticker","id":"<isin>.LSX"}` (`.BHS` for crypto) gives `last.price`; `{"type":"cash"}` and `{"type":"timelineTransactions"}` (pages with `cursors.after`) work. A position's `name` can be missing.
- **Trade Republic from Cloud Run (2026-12-11):** a one-off job in `ghostaff-beta` (node:22-alpine, an invalid phone) got the same answers as the Mac (`400 NUMBER_INVALID`, `401`): no WAF block from Cloud Run's addresses. Tasks 10–11 stand.
- **Trade Republic session length (2026-12-11):** `tr_refresh` is a JWT that expires 24 h after the login, and neither `GET /api/v1/auth/web/session` nor `POST /api/v2/auth/web/session` extends it (they only renew the 5-minute `tr_session`). So **Trade Republic asks for one approval a day**: when a tool finds the session gone, the row turns `failing`, the owner gets one push a day («Trade Republic pide aprobar el acceso otra vez.») and «Volver a conectar» reuses the stored phone and PIN, so the person only approves in TR's app. The engine never starts a login on its own.
- **Fund prices (Task 7):** Yahoo Finance's public endpoints, no key: `v1/finance/search?q=<ISIN>` → the `MUTUALFUND` symbol, then `v8/finance/chart/<symbol>?range=5d&interval=1d` → `meta.regularMarketPrice` and its time. Unofficial: on any failure the tool values the fund at its last operation price and says so with the date. ISINs checked on FT Markets.
- **Consent expiry warning (Task 5):** a push of a new outbox kind `notice` with a route (`queue_notice()`, one per bank per expiry and day, 09:00–21:00 Madrid) instead of the decision card Step 5 first described: a decision needs an agent and its OK cannot open a route. The bank page shows «Caduca el …» for owners without push.
