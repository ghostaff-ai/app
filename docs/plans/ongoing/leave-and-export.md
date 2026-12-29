# Leaving Ghostaff: remove a member, export everything, close an organisation, delete an account

**Priority:** high — blocks the first production release (Álvaro, 2026-12-23): the privacy draft promises it, Apple and Google Play require account deletion
**Gate:** blocked:production's own steps, a founder's (below); everything is built and on beta, the deletion for good too
**Next:** the founder's steps for production, and the screens tried on an iPhone and an Android phone. The deletion for good is on, on beta, since 2026-12-24 (#464). The backend (#427, #429, #434) and the screens (#435, #436, #439, #443) are in; «Descargar todo» shows on beta only (`EXPORTS_READY`, `apps/mobile/lib/env.ts`)

## Goal

1. An owner removes a member, and a person leaves an organisation by themselves.
2. An owner exports everything the organisation has, in files that open without Ghostaff.
3. An owner closes an organisation; after a grace period nothing of it is left on our side.
4. A person deletes their account from the app, and from a web page without the app.

Not here: signing in with two addresses that make two people ([one-person-two-accounts.md](../ideas/one-person-two-accounts.md)), and a live copy of the record on the customer's GitHub ([record-on-your-computer.md](../ideas/record-on-your-computer.md)).

## Decisions (Álvaro, 2026-12-23: «go», all five picks)

1. **How long can it be undone?** **Chosen:** 30 days, for an organisation and for an account. Agents stop and nobody gets in from the first minute; during those days it can be brought back or exported; then it is deleted and cannot be recovered. Other: delete at once, with no way back.
2. **Who can close an organisation, and what happens when its only owner goes?** **Chosen:** any owner closes it, the other owners are told and any of them can bring it back. An only owner cannot leave or delete their account while others are in it: they first make someone else an owner, or close it. One they are alone in, the personal space included, closes with their account.
3. **What is left of what a person wrote?** **Chosen:** removed or gone by themselves, everything stays with their name, as it is the organisation's. Account deleted, everything stays but their name goes from the chats («Antiguo miembro»); it stays on what they decided or approved, and in the history of the organisation's files, since that is who answered for it. Other: the name stays everywhere. Whether a name may stay on decisions after its account is deleted is for the legal review, so which columns are blanked is one list in one place, and moving the decisions into it is a one-line change.
4. **The accounts a person connected (their Google, their bank, their Claude) when they go.** **Chosen:** disconnected at that moment, as the permission was that person's; before confirming, the owner sees which ones and which agents lose them, and connects their own. Other: they keep working until an owner takes them out.
5. **Who exports, and what.** **Chosen:** owners only, everything at once in one ZIP (chats, files, memory with its history, decisions, tables), without passwords or keys; the download lasts 7 days. Closing offers it first and does not require it.

Decided by what already stands, not asked:

- **Never through an agent.** Removing people and deleting an organisation or its data are hard limits of the main agent even with an OK ([agent-settings.md](../../decisions/agent-settings.md), decision 5), so the new functions are classified `never`. (The old remove-member.md said the main agent could propose it; that contradicted the decision.)
- **A member's agents, chats, tasks and routines are the organisation's**: an agent has one chat, shared ([group-chat-per-agent.md](../../decisions/group-chat-per-agent.md)). There are no private chats to hand over.

## Where the data lives

Read from the code, the migrations' catalog (local database at `20261223200000`) and, where it says so, from beta on 2026-12-23. `supabase/tests/database/leaving_inventory.test.sql` and `apps/engine/test/vaultNames.test.ts` fail when a table, a bucket, a column that keeps a name or a kind of secret appears that this table doesn't cover. They can't see a name inside a json column, nor a secret written by hand with `org set-secret`.

| Where | What | Goes today when the organisation's row is deleted? | Kept by itself |
|---|---|---|---|
| Postgres, `public` and `health` | Everything the app shows: chats, decisions, agents, runs, memory's copy, connections, contacts, leads, health data; and the authors' names of a code repo's commits, tied to no account | Yes, every table, by cascade (tested, a boss and its helper included) | Leads 180 days; product events 90 days; outside events 30 days; the chats and runs' texts of the agents in `WORDS_EXPIRE_AGENTS` 90 days |
| Postgres, a person's | `auth.users` (mail, sign-in methods, sessions, tools they authorised), `profiles`, `device_tokens`, `push_preferences`, `channel_links` | No: with the account | — |
| Supabase Auth's own | `auth.audit_log_entries` (the address of who signed in) and `auth.flow_state`, with no foreign key to the person | No, **nor with the account** (seen locally; whether the hosted ones are written: not checked) | For ever |
| Bucket `documents` | `<org>/<thread>/…`: files of the chats, agents' images, covers | **No** | For ever |
| Bucket `voice-notes` | `<org>/<thread>/…`: voice notes, episodes | **No** | For ever |
| Bucket `avatars` | `orgs/<org>/…` (logo), `<person>/…` (photo) | **No** (nor the photo with the person) | For ever |
| Bucket `run-transcripts` | `<org>/<agent>/…`: what each run did, its pause files | **No** | 90 days |
| Vault (Secret Manager) | `org-<org>-…`: AI keys, account tokens, mailbox passwords, bank sessions, agents' secrets | Only banks, brokers and guided accesses (orphan queues). **AI, Google and other accounts, mailboxes and agents' secrets stay** | For ever |
| Record store (Forgejo) | `records/<org>`: memory, instructions, decisions, with history, and authors' names in its commits; a user `agent-<id>` per agent | **No, nor the user when its agent is removed** | For ever; daily disk snapshot, 30 days (beta, read) |
| Tenants project (Google Cloud) | A service account per organisation and per agent, that a customer gave roles to | **No, nor when its agent is removed** | For ever |
| BigQuery `usage` | Visits and daily counts, with the organisation's name and a code per person | **No** | 24 months per day (beta, read: EU, 730 days); 7 more days recoverable |
| Google Cloud logs | Ids, event names, errors redacted; `engine.ownTools.call.started` carries a person's id | **No** | 30 days (beta, read). **They sit in `global`, not in the EU** |
| Database backups | A copy of all Postgres | — | Production is on the free plan, which has none; on Pro, 7 days ([Supabase](https://supabase.com/docs/guides/platform/backups)). Files are never in them |
| The phone | The app's cache (wiped on signing out); unsent drafts and voice notes (**not** wiped) | No | Until uninstalled |

**Outside services**

| Service | What it holds | What leaving does |
|---|---|---|
| The customer's Google, Microsoft and makers' accounts | Our grant | Revoked at the provider, then the token deleted. Today `disconnectAccount` ignores a failed revoke; closing must record it |
| The customer's bank (Enable Banking) and brokers | A session | Closed there where the provider allows; the secret deleted |
| The customer's GitHub (a record or repos of their own) | Their own files | Untouched: they are theirs. Our app is uninstalled by them; we say so |
| AI makers | What was sent to answer | On the customer's own account: between them and the maker. On ours: not verified |
| Resend | The sign-in codes sent, with the address | 30 days, stored in the United States, no way to delete one by hand ([Resend](https://resend.com/security/gdpr)). **The privacy draft doesn't name Resend** |
| WhatsApp and Instagram (Meta) | The messages a person sent our number | Theirs and Meta's; we delete the link. Meta's retention not verified |
| Apple and Google push, Expo | Device tokens, updates downloaded | We stop sending and delete the token |

## What the law and the stores ask

Neither founder nor agent here is a lawyer. The points marked ⚖ go to whoever reviews the privacy policy.

- **Apple** ([5.1.1(v)](https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion/)): an app that creates accounts deletes them inside the app, the whole account and its data, easy to find; switching it off is not enough. With Sign in with Apple, its token is revoked. **We keep no Apple token** (only the identity token reaches Supabase), so deleting asks Apple's sheet again and revokes with the code it returns, which needs a Sign in with Apple key (a founder's step).
- **Google Play** ([account deletion](https://support.google.com/googleplay/android-developer/answer/13327111?hl=en)): the same in the app, and a web page that starts it without the app, declared in Play Console.
- ⚖ **Our role.** For what is in an organisation we are its processor: at the end the customer chooses deletion or return (GDPR art. 28.3.g; LOPDGDD art. 33). If a law obliges the customer to keep something, we may not destroy it without giving it back: hence the export is offered before closing. Its invoices and accounts are its own duty to keep, not ours.
- ⚖ **Blocking** (LOPDGDD art. 32): a controller blocks data instead of erasing it at once, kept only for judges and authorities while a claim is possible. We are the controller of the account itself (name, mail). Until reviewed: keep only a closing slip with no names or content (which id, when, how many things of each kind) and delete the rest. Whether that is enough, and for how long the slip is kept, is the lawyer's to say.
- ⚖ **Our own invoices**: none yet, there is no billing. When there is, they are kept apart from the organisation, for the years the law sets (six under the Código de Comercio, to confirm), so closing never touches them.
- ⚖ **Health data** (`health.*`, a band's readings) is a special category. It goes with the space like the rest, and is included in the export.
- **Privacy draft** (`ghostaff-ai/web`, `src/legal/es/privacidad.md`): says «[30] días», «[90]» days of technical logs and everything in the EU. This plan fits the 30 days except copies: the record's snapshots last up to 30 days more. The draft must say so, name Resend and give the logs' 30 days.

## Slices, in order

Each lands on its own; none has a screen until Álvaro has seen it. Every one is proven first on the local stack, then on beta with an organisation made for the test, never one that exists.

### 0. The inventory (building now, no decision changes it)

The two tests above, checked by a second agent on 2026-12-23. Red when a table, bucket, name column or secret has no way out.

### 1. Remove a member, and leave

- **`remove_member(target_org, target_user)`** (owners only) and **`leave_organization(target_org)`**, `security definer`. Both lock the organisation's row first, so two owners who remove each other at once cannot leave it with none, and refuse the last owner.
- **`set_member_role(target_org, target_user, role)`**, owners only, with the same guard. Nothing changes a role today, so without it an only owner has nobody to hand over to.
- **Deleted:** their membership, and every row of theirs **in that organisation** in a table that hangs from the person: levels per agent, mutes, follows, chat marks, reads, snoozes, queued notices, episode progress, connection attempts, browser hand-offs. A test takes the list from the catalog. Those hang from the person, not from the membership, so today they would stay: an old level would override the one a new invitation gives (`accept_invitation` keeps an existing one), and a notice already queued would still reach their phone.
- **Handed over:** agents that answered to them go to the owner who removed them, or to the longest-standing owner when they left by themselves (today they would answer to nobody). Their pending cards go to the owners. Read keys they made keep working, listed for the owner on the confirmation: they serve another system, not the person.
- **Routines** they created: `routines.ts` pauses them on their next turn (`creator_gone`). Handed to the same owner instead, so the team's Friday summary doesn't stop.
- **Their access to the record from their computer** ends too, once [record-on-your-computer.md](../ideas/record-on-your-computer.md) exists.
- **Stopped:** the accounts they connected (decision 4), through the engine's own disconnect, one by one. Three steps, each repeatable: the function first checks they may go (not the last owner) and marks the membership as leaving; the engine disconnects, with a path of its own, since today's disconnects ask for an owner and a person who leaves may no longer be one; then the membership goes, the last-owner check made again.
- **Kept:** what they wrote, with their name.
- **To fix on the way:** a browser hand-off is readable by its person alone (`person_id = auth.uid()`), member or not: the policy asks for membership too.
- **Proof:** pgTAP: a member, another organisation's owner and a stranger are refused; the last owner is refused, also with two at once; the removed person reads nothing (every table with an `org_id`, walked from the catalog); invited again, they get the new levels. Beta: a second account is removed while signed in; its next tap finds no organisation and no notice arrives.

### 2. Export

- **Written as it is downloaded** (`GET /exports/:token`, `apps/engine/src/export.ts`), not made beforehand and stored, as this plan first said: there is no second copy of everything to look after or to delete, no new bucket or job, and each download is of that moment. It holds a few pieces in memory at a time, whatever the size. `create_export_link` gives an owner a link that lasts 7 days, works only while they are an owner, and opens once at a time; asking again replaces it. A download has 15 minutes, the engine's own limit: enough for several gigabytes on a normal line, to raise when an organisation needs more.
- **Inside:** `LEEME.md` saying what each folder is; `registro/` (the files as they are) and `registro.bundle` (with its history, for git); `chats/<agente>.md` to read; `archivos/` with documents, images and voice notes under readable names; `decisiones.csv`, `tareas.csv`, `contactos.csv`, `personas.csv`; `datos/<table>.json` with every other table of the organisation.
- **Never inside:** passwords, tokens, keys' hashes, device tokens, runs' transcripts (internal, 90 days).
- **From the inventory:** the job walks the catalog's tables; one neither exported nor listed as left out, with its reason, fails a test. So the export doesn't fall behind.
- **What can't be read is named** in `FALTA.txt`; the database failing breaks the download, so a cut ZIP never looks whole.
- **The link is the key**, for 7 days: `setup-env.sh` keeps `/exports/` out of Cloud Run's request log, and must have run on an environment before its app offers the export.
- **Proof:** an organisation with one of everything is exported, and the ZIP is opened and compared with the database: the same count of messages, files and commits. Another organisation's ids appear nowhere in it. Beta: Álvaro opens one of organisation Ghostaff.

### 3. Close an organisation, and delete it after the grace period

- **`close_organization(target_org, typed_name)`**: an owner; the name typed must match. Writes `organizations.closes_on` and tells the other owners. **`reopen_organization`**: any of its owners, until its deletion begins.
- **While it closes nothing runs and nobody gets in.** Closing moves the members to `closing_members`, instead of the check in every function this plan first proposed: whatever asks who belongs to it says no by itself, and so will what is written later. Reopening puts them back with their agents and tasks. The tick's queries leave closing organisations out (`openOrgs.ts`), and no message, run or membership can be added to one. Tests sign in as an owner and walk every table, and walk every step of the tick. Runs under way are ended in the database, so the engine refuses whatever they ask from then on; the machine itself stops at its own time limit. Owners keep three things: see the date, export, reopen.
- **Accounts stay connected but unused** in those days, so that reopening gives everything back; an owner who wants them out now disconnects first.
- **On the day, `closedPurged`** (`apps/engine/src/purge.ts`), a step of the tick, on where `CLOSINGS_BUCKET` is set (beta since 2026-12-24; not production). It can be repeated at any point: each part checks what is left and deletes it, and the database row goes last, so a failure half way never leaves something nobody can find. It starts by writing its slip.
  1. Outside grants revoked where the provider lets us (Google, Microsoft and Instagram don't: there the token is deleted and the person removes the access in their account). A failure is logged and doesn't block: the token is deleted next.
  2. Vault: every secret labelled `org_id=<org>` or named `org-<org>-`.
  3. Its folders in every bucket (`organisation_objects`), through the Storage API.
  4. Its agents' users in Forgejo, found as the repo's collaborators, so those of agents removed long ago go too; then the repo. A record on the customer's GitHub is left alone.
  5. Its service accounts in the tenants project, found by the organisation's id in their description, for the same reason.
  6. Its rows in BigQuery `usage`.
  7. The database row and everything with it, and the slip marked done, in one transaction.

  The slip has the organisation's id, the dates and how many of each were deleted: no name, no content. A copy is kept outside the database, in a private bucket of the environment's project, because a restored database would have lost the newest ones.
- **Left after that:** disk snapshots up to 30 days, database backups up to 7, logs up to 30, BigQuery's recovery 7. Nobody reads them; they expire. **After restoring a backup**, with the engine's tick stopped before: `scripts/close-again-after-restore.sh` closes again whatever the slips outside the database say had begun to be deleted, and gives everything else that was closing its 30 days again, as its owner may have brought it back since.
- **Closing Ghostaff's or Órdago's own organisation** is possible like any other, and is what the 30 days are for.
- **Proof:** local: an organisation with one of everything is purged with a real Postgres, storage and Forgejo; the walk finds nothing left and another organisation is untouched; the purge is cut after each step and finishes when repeated. Beta: a test organisation with a Google account, a file and a run is closed, reopened, closed again and purged with its date brought forward; then the vault, buckets, Forgejo, tenants and BigQuery are listed for its id, and give nothing.

### 4. Delete an account

- **`delete_my_account()`**, within 10 minutes of signing in with a code, Google or Apple (the session itself says when and how; refreshing it doesn't count, nor does a tool of theirs). Refused while the person is the only owner of an organisation with others in it, naming which. Leaves every other organisation as in slice 1; closes those they are alone in as in slice 3. The app signs out every device (its screen's part). **`keep_my_account()`** brings it back.
- **While it waits, the database refuses it everything**, not only the screen: `create_organization`, `create_personal_space`, `accept_invitation` and the rest say no to an account being deleted. Otherwise it could own something new that loses its only owner on the day.
- **30 days:** signing in again shows only «your account is deleted on the …», with one button to bring it back. It brings back the account and the spaces they were alone in, not the memberships: an owner invites them again. Their own personal space, where it has another owner, is theirs again too, or theirs to bring back if that owner has it closing. A space whose deletion had begun doesn't come back, and `keep_my_account` returns its name for the screen to say so (null for one already gone).
- **On the day:** their photo, their linked WhatsApp and Instagram, devices, settings and profile, then the `auth.users` row; their name in chats becomes «Antiguo miembro» (decision 3). `names_kept()` lists every column that signs with a name and whether it stays: a line there is the whole change if the lawyer says otherwise. What is written from the record (who proposed a task, whose it is) stays as the record says, and the record's history keeps the names of who wrote in it. Three places need care: every invitation to their address, accepted ones too (they keep it for ever today), found before the account's row goes; names inside `messages.parts`, where a quote (`authorName`), a browser hand-off (`personName`) and who finished a guide or gave an account (`doneBy`) lose it, and who decided on a card (`decidedBy`) keeps it; and Supabase Auth's own log.
- **To fix on the way:** `tray_item_answers` deletes a person's answers with them, while every other answer stays: made to let go of the person instead.
- **On the phone:** cache, drafts and unsent voice notes wiped.
- **Sign in with Apple** revoked, as above. **Not built:** it needs a founder's key.
- **Proof:** pgTAP for the refusals and for what is blanked and kept; an end-to-end flow that makes an account, deletes it, signs in and brings it back. Beta: a test account from an iPhone with Apple, and one with Google.

### 5. The web page and the legal text

- **`ghostaff.ai/borrar-cuenta`**: what is deleted, what is kept and for how long, and a button to the web app's own screen. In `ghostaff-ai/web`; publishing it is a founder's step.
- The privacy draft corrected (above) and its `[30]` and `[90]` filled in.

### The screens (Álvaro's go, 2026-12-23)

Only existing pieces: `ListSection`, `ListRow` with the red tone, `Field`, `Button`.

- **Tu cuenta**, last, under «Cerrar sesión»: «Borrar mi cuenta», in red. Opens one screen: what goes, what stays, the date; if they are an only owner, the list of those organisations, each opening its Personas. A code by mail and one red button.
- **Empresa › Personas**: tapping a person opens their name, their role (an owner can change it) and, last, «Quitar de {empresa}», in red. It confirms in place, as deleting an episode does, and names the accounts that stop.
- On your own row: «Salir de {empresa}».
- **Empresa › Nombre y logo** (owners), at the end: «Descargar todo» and «Cerrar {empresa}», in red. Closing asks to type the name and offers the download above it.
- **A closing organisation** shows, instead of its tabs, one screen with the date and two buttons: «Recuperar» and «Descargar todo». Only to its owners; someone who has closed several finds the others there, under «También has cerrado».
- **Before the tabs** (their name, creating or joining a company, connecting an AI, their only company closed): the same quiet «Borrar mi cuenta», and the people of a company they must leave with another owner.
- **Asked again after an answer that never arrived**, each of these reads what is so now, and what is already done counts as done.

## Not verified

- **The deletion of what the test organisation didn't have:** a connected account revoked at its provider, an agent's Google Cloud account and its user in the record store. Those have only been tried with stand-ins (the record store's users, for real on a local copy). Listing the Google Cloud accounts works on beta; deleting one was not tried there.
- **The record's repo gone from beta's store**, seen from outside: the store is only reachable by the engine, which goes on to the next step only when the store has confirmed it.
- **The screens on an iPhone or an Android phone:** walked in the web app on beta, at a phone's width, and on 2026-12-29 in the iPhone simulator (iOS 26.2, a development build, the local Supabase): an owner alone in a company deleted the account with the mailed code, got the recovery screen, recovered it and the company's chat was back; closing a company was only looked at, not done. Not in the installed beta app, nor on Android. Signing in again with Google or Apple before deleting an account was read in code only.
- Whether hosted Supabase writes `auth.audit_log_entries`, and whether we may delete from it.
- **What a real session says after Google or Apple:** `delete_my_account` takes `otp` and `oauth`. The mailed code was tried against a real Auth; `oauth` was read in its source.
- An error line of a download that breaks half way with a real link: none came out while trying.
- `scripts/close-again-after-restore.sh` with a real backup and bucket: tried with stand-ins.
- Whether production's Google Cloud project keeps logs and snapshots as beta does: it runs nothing yet.
- What the AI makers keep of what we send on Ghostaff's own account, and what Meta and Expo keep.
- What Apple answers to a 30-day wait. Its text asks for the period to be told; accounts of it being accepted are from its forums.

Known and left: invitations to an address the person changed before deleting their account keep it.

**Proven on beta (2026-12-23)**, in the web app with a test organisation and two test accounts: change a role, take someone out, leave, close, recover, delete an account and bring it back, each with its answer cut on the way back and asked again; the only owner refused until there is another; the last person's organisation closing and coming back with their account. The ZIP opens, a photo and a PDF come out of it byte for byte, and the links of the real downloads are in none of the project's logs.

**The deletion for good, proven on beta (2026-12-24)**, on that organisation and those two accounts, their dates brought forward one at a time. Two ticks with the three closing and none due deleted nothing. Then the organisation went in one tick: its row and all that hung from it, two files, a secret added for this, its record and its usage rows. Each account went in one tick. No table and no usage row names any of the three any more, except the organisation's slip; the bucket has a slip for each. Of the other seven organisations and nine accounts nothing was missing: files, secrets, Google Cloud accounts, and rows in each table, counted before and after.

## Only a founder can do

- **Before the app offers the export** in production: `bash scripts/setup-env.sh prod`, which keeps the export's links out of the request log, then `prod: true` in `EXPORTS_READY`. Done on beta.
- **Turning on the deletion for good in production** (beta's is on): the same script (it makes the private bucket `<project>-closings` and lets the engine write in it), then `CLOSINGS_BUCKET=$P-closings` in `scripts/env.sh`. Until then what is closed stays closed and nothing is deleted.
- **A Sign in with Apple key**, into the vault: without it, deleting an account doesn't cancel that sign-in (slice 4), and it is not built.
- **The privacy text and the terms** reviewed by someone who knows the law, then published. The review also answers: may a name stay on what a person decided once their account is deleted, or does it become «Antiguo miembro» there too? That is `names_kept()`, and `decidedBy` on the cards in the chat.
- **`ghostaff.ai/borrar-cuenta`** published.
- **Play Console:** the deletion link and the data safety form.
- **Production's database on the Pro plan** (backups), already on the release list.
