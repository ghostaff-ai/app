# Connecting a mailbox by talking to Dirección

**Priority:** high — Jaime (2026-12-01): «conectar el correo lo veo como algo súper básico… esto tiene que poderse hacer desde dirección»; on 2026-12-01 his own Gmail needed Claude Code, the beta database and the vault
**Gate:** blocked:Jaime on beta from his phone — slice 2's check («conecta mi correo» to Dirección, connect a second Gmail in the card, the first answer arrives without leaving the chat); slice 1's move of his own mailbox is done (2026-12-12)
**Next:** slice 3: read `prueba-buzones.yaml` in `ordago-app/business` after Correo's 09:00 run of 2026-12-16; with both ways equal, drop Correo's script and variables (c). Finanzas (e) after its run of 2026-12-21. Slices 1–2 are on beta and wait only for Jaime's checks

## Goal

A person tells Dirección «conecta mi correo» (or Dirección offers it in the interview of [direccion-knows-you.md](../ideas/direccion-knows-you.md)). Dirección asks for the address, recognises the provider, and walks them through it in the chat: the steps for that provider with their links, a secure field for the password inside the card, Ghostaff checking that it gets in, and Dirección answering at once with what is in the inbox. Nobody opens Conexiones, a terminal or Claude Code. A second and a third mailbox are the same conversation again.

## What it took on 2026-12-01 (the path to replace)

Jaime, on his phone, wanted his space «Jaime»'s Dirección to read jaimerubio3000@gmail.com. Ghostaff has no Gmail reading connector (restricted scope, CASA every year: [connectors.md](../ongoing/connectors.md)), so it went the way Órdago's Correo and Finanzas go:

1. Claude Code wrote `agents.secrets = {"CORREO_JAIMERUBIO3000_PASSWORD": "correo-jaimerubio3000"}` on the Dirección row **through the beta's REST API with the service-role key**: the app cannot give a key to an agent yet (slice 2 of [secrets-from-the-app.md](../ongoing/secrets-from-the-app.md)).
2. Jaime made a Gmail app password and pasted it in Conexiones › Claves, on the row the app shows as «Falta» for a key an agent names. He first pasted it **into Claude Code's chat**, where it stayed in the transcript: the obvious place to paste is the chat, and nothing there takes it out.
3. He asked Dirección. It had no tool to read mail, so it used `trabajar_a_fondo`: a run on our runner (chat agents' runs get their row's `secrets`, `runner.ts` `secretsAccess`), wrote IMAP code on the fly, and answered 84 seconds later (run `d1d9e689`). It worked: it read the inbox without marking anything read and kept how to do it in its memory.
4. On the way it **also checked that Gmail's SMTP accepts the password** and offered to send a reply. An app password reads and sends; the agent has it as a variable it can print (the known gap in [architecture.md](../../architecture.md#known-gaps)).

So: four hands (Claude Code, the database, the app's Claves, the chat), a password in a chat, a minute and a half to read an inbox, and an agent that can send mail with nothing in between.

## What exists to build on

- **Keys in the vault from the app** (`orgSecrets.ts`, `POST /orgs/:orgId/secrets`, Conexiones › Claves): slice 1 of secrets-from-the-app, on beta. Slices 2 (give a key to an agent) and 3 (an agent asks for a missing key in the chat, checked after storing) are not built.
- **An agent asks for what it lacks, in the chat** ([connector-in-chat.md](../ongoing/connector-in-chat.md)): `ask_for_account`, the `AccountAskPart` card, `account_asks`, `POST /threads/:id/resume` so the agent goes on by itself once the access is there.
- **Guides** ([guided-access.md](../ongoing/guided-access.md)): `start_guide`, a closed catalogue of steps, a `secret` block that never reaches the model, a check before anything is stored, owners approving a member's access. Its landing is HTTP only (`basic`, `bearer`, `header`, a GET check), no links in v1, and a guided access belongs to one agent.
- **Connections** (`public.connections`, `accounts.ts`): a row per connected account with its `hint` (the email), `status` going `failing` when the provider stops honouring it, `agents.accounts` to give it to some agents only.
- **Microsoft 365** ([connectors.md](../ongoing/connectors.md)): Outlook mail and drafts over Graph, built, waiting for our Entra app. Never `Mail.Send`.
- **A precedent for the tools**: the `ordago-mail` MCP server used from Claude Code for info@ordago.club reads, searches, saves attachments and writes drafts into the Drafts folder, and cannot send. The owner reviews and sends from webmail.

## Design

### A mailbox is a connection, not a loose key

A new catalogue entry, **Correo** (`imap`), whose «Conectar» is the guide below instead of a sign-in. Each mailbox is one `connections` row: `hint` the address, `settings` `{ host, port, user, provider }` (nothing secret), the password in the vault under the connection (as a connector's token is), `status` `failing` when the server refuses it. That gives, for free: the card in Conexiones with each address, «Reconectar» when Google revokes the password, `agents.accounts` to choose which agents read it, and `ask_for_account('correo')` from any agent.

### The flow in the chat

1. «Conecta mi correo» → Dirección calls `ask_for_account` for `correo`. The card asks for the address.
2. The engine recognises the provider from the domain and the MX record (Thunderbird's autoconfig database, `autoconfig.<domain>`, then the MX host) and picks the steps from **our catalogue per provider**, with links on an allow-list per provider (the «no links» rule of guides stays for model-written steps):

   | Provider | What the person makes | Server | Note |
   |---|---|---|---|
   | Gmail | App password (`myaccount.google.com/apppasswords`) | `imap.gmail.com:993` | Needs 2-Step Verification; the card says so and links to turn it on |
   | Google Workspace | Same | Same | The domain's admin can turn app passwords off: then the card says so and offers the forwarding address |
   | iCloud | App-specific password (`account.apple.com`) | `imap.mail.me.com:993` | Needs two-factor; the user is the address |
   | Yahoo | App password | `imap.mail.yahoo.com:993` | |
   | Outlook, Hotmail, Microsoft 365 | Nothing: «Conectar con Microsoft» | Graph | Microsoft no longer takes passwords for IMAP on Outlook.com; it hands over to the Microsoft 365 card (waits for our Entra app) |
   | Own domain on a host (privateemail, IONOS, Hostinger…) | The mailbox's own password | From autoconfig or MX | If not found, one more step asks for the server |

3. The person makes the password and pastes it **in the card's secure field**. It goes app → engine, as Claves does today.
4. The engine **logs in by IMAP** (and selects INBOX read-only) before storing anything. A refusal says why in the provider's words («Google no acepta la contraseña: ¿es una contraseña de aplicación, no la tuya?»).
5. It stores the connection, gives it to the agent that asked (an owner's own act; a member's waits for an owner, as with guides), and the chat resumes: Dirección answers with the inbox's latest mail in the same reply flow, not a run.
6. **A password pasted as a normal message** is taken out of it before the model or the database sees it, and offered to the card (the invariant guided-access.md already states, not built). Gmail, iCloud and Yahoo app passwords have a recognisable shape (four groups of four lowercase letters for Google).

### The mail tools

In the engine, with the password added by the engine and never shown to the model, as the Google tools work (`tools.ts`):
- `correo_buscar` (folder, from, subject, since, unread), `correo_leer` (with `BODY.PEEK`, so nothing is marked read), `correo_adjunto` (to the conversation's files), `correo_borrador` (IMAP `APPEND` to the Drafts folder).
- **No SMTP.** Sending is decision 3.
- Each tool names the mailbox by its address, so an agent with three mailboxes says which.

## Decisions (Jaime, 2026-12-01: «sí, las cuatro»)

Each as recommended:


1. **Engine tools or the runner only?** Decided: **engine tools**. A reply in seconds instead of a run of a minute and a half; the password stays in the engine; the agent can't print it or send with it. Cost: IMAP code in the engine (a library, `imapflow`), and an open connection per call.
2. **Whose is a mailbox?** The organisation's, given per agent through `agents.accounts` (Órdago's Gmail is used by Correo and Finanzas), or one agent's, as a guided access is? Decided: **the organisation's**, like every connector.
3. **Sending.** Never (drafts only, the person sends from their mail app, as `ordago-mail` and the Microsoft card do), or sending with an approval card per message? Decided: **drafts only in v1**; sending with approval as its own slice once someone misses it. With drafts the worst a wrong tool call does is a draft nobody sends.
4. **The variable on the runner.** Once the tools exist, take `CORREO_JAIMERUBIO3000_PASSWORD` off Jaime's Dirección row (and later Correo's and Finanzas' in Órdago), so no agent holds a mail password? Decided: **yes for Jaime's at once**; Órdago's when its runner agents get engine tools (slice 3).
5. **Órdago's Correo and Finanzas drop their mail variables** (Álvaro, 2026-12-09, /advance decision 34): yes, read mail through the connected mailboxes, once a beta runner run since the 2026-12-09 deploy has ended success with the mail tools (#200).

## Slices

1. **The mailbox as a connection, and the tools.** Catalogue entry `correo`, the connection row and its vault secret, the IMAP check, the four tools, the card in Conexiones with a form (address, password, server found or asked). Move Jaime's `correo-jaimerubio3000` into a connection and drop its variable. Checked on beta: Jaime asks Dirección for today's mail and it answers in seconds, nothing marked read; a wrong password turns the card «Revisar».
   Slice 1's tasks (2026-12-01, against `develop` at ea82332):
   - [x] **Several mailboxes per organisation.** Migration: `connections.method` takes `imap`; the generated `account_key` becomes `correo:<address>` for a `correo` row (still the provider for every other account), so `(org_id, account_key)` keeps one row per mailbox. `settings` `{ host, port, user, provider }`, `hint` the address in lowercase. A `*.db.test.ts` for the mailbox store against the local Postgres (two mailboxes, the same one twice is one row, status per row).
   - [x] **Catalogue entry** `correo` in `packages/shared/src/connectors.ts`, a fourth kind `imap` (no sign-in: a form). `agents.accounts` `correo` gives an agent every mailbox of the organisation; per-mailbox grants wait until someone needs them.
   - [x] **Vault:** the password under `org-<org>-mailbox-<first 16 hex of sha256(address)>` (JSON `{ password }`), so connecting the same address again replaces it with no read-then-write.
   - [x] **Finding the server** (`mailServers.ts`): our table for Gmail, iCloud, Yahoo and Outlook (which answers «Conectar con Microsoft»), then Thunderbird's ISPDB, `autoconfig.<domain>` (through `fetchPublic`), then the MX (Google's MX is Workspace, Outlook's is Microsoft, any other MX looked up in the ISPDB by its domain). Not found: the form asks for the server.
   - [x] **The IMAP check** (`mail.ts`, `imapflow`): log in and `EXAMINE INBOX` before storing anything; the connection only to public addresses (the host resolved and checked, TLS on 993 with the name as SNI); a refusal worded per provider. `POST /connections/mailboxes` (owner), `GET /connections/mailboxes/server?address=` (the form's lookup), `DELETE /connections/mailboxes/:id`.
   - [x] **The tools**, the password added by the engine: `correo_buscar` (server-side search: `X-GM-RAW` on Gmail, `SEARCH` elsewhere; with no filter, the last 7 days; at most 50, newest first, no bodies), `correo_leer` (the folder opened read-only, the text part only, attachments listed), `correo_adjunto` (only in a reply with a conversation: stored where a chat's files are and posted in the chat as the agent's message; the types the chat takes, up to 25 MB), `correo_borrador` (APPEND to the Drafts folder with `\Draft`; a writing tool with its approval card and «Editar», like `outlook_mail_create_draft`). A refused login turns that mailbox `failing`. Live test against GreenMail in Docker (`mail.live.test.ts`), unit tests for the server lookup, the Gmail query and the wording.
   - [x] **Wiring:** the chat's tools and the actions' tools get the mailboxes (`restrictTo` by `agents.accounts`, as every account).
   - [x] **Conexiones:** the Correo card in «Añadir conexión», its page with each mailbox (status, «Revisar», «Volver a poner la contraseña», «Quitar») and the form: address, password, the server found or asked, and what an app password opens and how to revoke it. An agent's `ask_for_account('correo')` card sends the person to that page until slice 2.
   - [x] **Jaime's mailbox moved** (2026-12-12, beta, on Jaime's word «con la misma contraseña»: he kept the app password rather than make a new one). The `correo-jaimerubio3000` key's value was copied vault-to-vault into the mailbox secret (`mailboxSecretName`, JSON `{ password }`), never printed, after an IMAP login checked it; `connections` row `correo` b4df8045 for `jaimerubio3000@gmail.com`; Dirección's `agents.secrets` emptied, the `org_secrets` row and the old vault secret deleted; the routine «Resumen diario del correo» now uses `correo_buscar`/`correo_leer` instead of `trabajar_a_fondo`.
   - [ ] **Checked on beta:** Jaime asks Dirección for today's mail, it answers in seconds through `correo_buscar`, nothing marked read; a wrong password turns the card «Revisar».

2. **Dirección leads it.** `ask_for_account('correo')` opens the address question and the provider's steps, the secure field in the card, the check, the grant, the resume; a password pasted in the chat taken out of it. Checked on beta from a phone: a second Gmail of Jaime's from «conecta mi correo» to the first answer, without leaving the chat.
3. **Runner agents use the same tools** (the tool server in runs, [subscription-tools.md](../ongoing/subscription-tools.md)), and Órdago's Correo and Finanzas drop their mail variables.

   Where it stands (checked 2026-12-15, beta). The runner condition of decision 5 is met: Correo's runs of 10–14 December and Finanzas' of the 14th ended `success`, though none had a mailbox to call yet. `ordagoapp@gmail.com` is connected in Órdago since 2026-12-14; `info@ordago.club` is not. Never reset `info@ordago.club`'s password to do this: production sends the monthly mails with it. One agent at a time, and no password deleted before its last reader has moved:

   - [x] **a. Who may read the mailbox** (Álvaro, 2026-12-15: «go»; done the same day from each agent's Herramientas in the app). Every agent had `agents.accounts` null, «every connected account», so connecting the mailbox gave it to all of them, six of which also have the web. Correo was kept off the web on purpose: a hidden instruction in a stranger's mail then has nowhere to send anything. Now only Correo, Finanzas and Secretaría have it; the other ten have no account, and get a later one only when an owner turns it on. **Product gap:** connecting a mailbox never says who will read it, and it is set agent by agent; the connecting screen should ask.
   - [x] **b. `info@ordago.club` connected** (Álvaro, 2026-12-15); a search through it answers.
   - [ ] **c. Correo reads through the tools.** In `ordago-app/business`, `agentes/correo/AGENTS.md` steps 2 and 4: `correo_buscar` per mailbox since the last read day, only uids above the one in `estado.json`, `correo_leer` for the ones that may matter. `leer_correo.py` keeps only writing `estado.json`. `correo_buscar` takes `after_uid` and gives the folder's `uidvalidity` (a change means the kept uid is worthless: read the last day instead) and the automatic-mail signs the prompt uses; it stops at 50. From its run of 2026-12-16 it compares both ways every morning in `agentes/correo/prueba-buzones.yaml`; the script still decides. The variables stay while a morning's run is compared with the script's count; then they come off Correo's row.
   - [x] **d. An attachment into a run's files.** Finanzas archives bunq's zip and the invoices' PDFs in `historico/`, which decision 5 did not see. In a run, `correo_adjunto` hands the file to the runner, which writes it in a folder the agent can only read and gives it the path. Any type, up to 20 MB. To prove on beta with a real run.
   - [ ] **e. Finanzas reads through the tools** (`correo_finanzas.py archivar` and `traer` take the downloaded file; on `main` since 2026-12-15). Its password stays as the fallback. Proof: its next run (Monday 2026-12-21, or asked in its chat) downloads November's bunq statement and must find it identical to the one filed; then its variable comes off.
   - [ ] **f. Delete the passwords**: `correo-gmail` and `correo-info` in Órdago's Claves, their copies in `ordago-agents`' Secret Manager (`ordago-correo-gmail`, `ordago-correo-info`), and the agents' Google app password. By its last use (09:01, Correo's hour) that one is the app password Google lists as «ordago-correo-info»; confirm before revoking. «ordago-gmail» is not the agents': leave it.

## Not in this plan

- **Reading Gmail by Google sign-in** (`gmail.readonly`): CASA every year (499–5,400 USD). App passwords cover Gmail until a customer can't use them.
- **The forwarding address per space** (kind C in connectors.md, step 5 of direccion-knows-you.md): the way in for mail without any password, and the fallback when a Workspace admin turned app passwords off. Its own plan.
- **WhatsApp and Instagram**: [whatsapp-instagram-channels.md](../ongoing/whatsapp-instagram-channels.md).

## Risks

- **Google may retire app passwords** (it calls them «not recommended»). Then Gmail falls back to the forwarding address or to paying CASA.
- **An app password reads and sends, and opens the whole mailbox.** Keeping it in the engine (decision 1) and no SMTP (decision 3) is what contains it; the label in Conexiones says what it opens and how to revoke it (`myaccount.google.com/apppasswords`).
- **IMAP on Gmail is slow on big folders** (Jaime's inbox: 6,392 mails). The tools search on the server (`X-GM-RAW` on Gmail, `SEARCH` elsewhere) and never list a whole folder.
