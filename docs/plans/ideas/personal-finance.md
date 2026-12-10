# Personal finance: Jaime's four banks behind his Finanzas agent

**Priority:** high — Jaime (2026-12-10): «tenemos que conseguir que los agentes de Ghostaff tengamos uno de finanzas SI O SI»; «NO QUIERO HACER MANUALIDADES»
**Gate:** decision:Jaime approves this design and question 1 (where the Trade Republic PIN and the MyInvestor password live)
**Next:** once approved, move to `ready/` and write the implementation plan; its first task is the two spikes (Trade Republic login from Cloud Run, MyInvestor's private API)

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

**1. PSD2 via Enable Banking (`enable_banking`): CaixaBank, Revolut, MyInvestor's cash account.**
- Jaime's own Enable Banking application in its free restricted mode (own accounts, personal use: [terms](https://enablebanking.com/terms), [linked accounts](https://enablebanking.com/docs/api/linked-accounts/)). Its private key in the vault.
- «Conectar banco» opens Enable Banking's flow for the bank picked; Jaime consents once in Imagin / Revolut / MyInvestor; the session id and its `valid_until` are stored.
- Tools: `banco_cuentas`, `banco_saldos`, `banco_movimientos(cuenta, desde, hasta)`.
- Before `valid_until`, a card «Tu permiso con CaixaBank caduca el …: renuévalo» with the same flow. Banks allow about four unattended reads a day per account: enough, since the agent reads on demand and the review is monthly.

**2. Trade Republic (`trade_republic`).**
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

1. **Where the Trade Republic PIN and the MyInvestor password live.** In the vault, so the engine logs in again without him and his only act is approving on the phone (recommended), or typed into the card each time a session ends (nothing stored, but he types a PIN every time).
2. **Revolut's shared expenses.** Jaime's own account that his partner sends money to, a joint account, or a Revolut group or shared space? PSD2 with Jaime's consent sees his own account; a joint account may need checking, and its movements are someone else's too; a group or shared space is probably not in PSD2 at all, and that part of the review would need another way in.
3. **Telling Álvaro.** It is product code in the engine, even if hidden behind the allow-list. Jaime tells him; nothing waits on it.

## Left to the builder

- Whether the three providers share one module or are three files (`enableBanking.ts`, `tradeRepublic.ts`, `myInvestor.ts`, like `instagram.ts`).
- How the allow-list is expressed (a column on `organizations`, a setting, an environment variable in the engine).
- Spending categories: the agent proposes them in the first review and Jaime corrects them; they live in the record.
