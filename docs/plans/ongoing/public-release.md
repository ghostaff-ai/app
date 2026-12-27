# Opening Ghostaff to the public: what the stores ask that the app doesn't have

**Priority:** high — a store can refuse the app without these
**Gate:** decision:the next change that needs a new native build, which item 4 goes with
**Next:** land item 4 ([#478](https://github.com/ghostaff-ai/app/pull/478), a draft) with that change; 5 to 7 once production is up ([environments.md](environments.md))

Production coming up empty needs none of this. Checked in the code on 2026-12-24. Álvaro approved 1 to 4 that day, «as long as the product keeps working as it is», and items 1 to 3 as built after seeing their pictures.

**He expects to restyle these screens.** Each one's words and layout are in one place: `app/(app)/datos-ia.tsx` with `components/AiDataRows.tsx` (the permission), `app/(app)/(tabs)/empresa/permiso-ia.tsx` (taking it back), `components/chat/ReportMessage.tsx` (reporting) and `components/LegalLinks.tsx` (the links). Changing how they look or read asks nobody for permission again; only `AI_CONSENT_VERSION` does.

## In the app, and people see it

1. **Permission before the AI gets personal data.** Apple's [guideline 5.1.2(i)](https://developer.apple.com/app-store/review/guidelines/) (read 2026-12-24): «clearly disclose where personal data will be shared with third parties, including with third-party AI, and obtain explicit permission before doing so». Built: below.
2. **Reporting an answer.** Google Play's [AI-generated content policy](https://support.google.com/googleplay/android-developer/answer/13985936) (read 2026-12-24) asks that people can report offensive AI content to the developer without leaving the app. It names no fields and no deadline. Built: below.
3. **Privacy policy and terms**, linked under the sign-in buttons, in «Tu cuenta» and on the permission screen. Built, and hidden: an environment shows them once `LEGAL_SITE` in `app.config.ts` names the site that serves `/privacidad` and `/terminos`. None does yet, as the pages wait for a company name and a lawyer.
4. **The camera's and the photos' permission texts** named only the guides (`app.config.ts`); the chat and the profile photo use them too. It changes the native side: a new build, so it lands on its own.

## Behind it

5. **A way in for the reviewers.** Both stores ask for an account with something in it, and sign-in is a code sent by mail. They also need an organisation with an AI connected, or every agent is mute.
6. **The store builds.** `eas.json` has the `production` profile but no `submit` for it, and no workflow builds or updates the app from `main` (`beta.yml` is beta's). It needs the App Store Connect and Play records first.
7. **ghostaff.ai/app moves to production.** The web build uses beta's key and engine (`web`'s `deploy.yml`; `APP_RETURN_ORIGINS`, `LEADS_ORG` and `REPORTS_ORG` in `scripts/env.sh`). Reports made in production are kept from the first one, but reach the founders only once `REPORTS_ORG` names their space there; until then the tick logs an error while one waits, which emails them. Make that space before anyone can sign up: a customer called «Ghostaff» would take its slug, and hear of the reports.

Later, before each is offered to anyone: a consent screen for health data, which is a special category.

## How the permission works (item 1)

- **One screen, once per person**, after their space and its AI are known (so it can name the AI) and before the tabs: `datos-ia.tsx`, a step of the way in like the others. Someone who joins by invitation meets it too. It names the AI their space uses now, the others it could use, and Google for voice notes.
- **Kept as the person's**, not the space's: `ai_consents`, with the version of the words agreed to. `AI_CONSENT_VERSION` goes up only when who gets the data, or what, changes; then everyone is asked again.
- **Only the app asks.** Somebody never asked is stopped by nothing: scheduled work, long jobs, WhatsApp and app versions from before go on as they were. Only taking it back stops anything (below). On a database from before the table, the app asks nobody.
- What another app shares into Ghostaff on an iPhone goes without opening the app, so the spaces to share to are handed over only once the person has agreed, and taken back when we know they haven't.
- **When their yes can't be read** (no network the first time after the update), the app waits five seconds, then lets them in to what the phone kept. What they write, say or attach in a chat waits on the phone, and the app goes on asking by itself (after 3 s, then twice as long each time, up to a minute, and on coming back to it) until it is known; then the screen asks. Only the chats' queue waits: for that while a few other things still go, as they did before this step existed (a new agent's first message, forwarding to an agent, an answer to a card, dictation, retrying a voice note's text, tagging an agent in a comment, Dirección's hello).

### Taking it back

Apple's 5.1.1(ii) asks for an easy way to withdraw consent. «Tu cuenta» → «Tus datos y la IA» says what was agreed to and what stops, with one red button. It deletes nothing, and agreeing again undoes it, but for WhatsApp and Instagram, which are linked again by hand.

- **The app closes** on the step that asks for the permission, on this device at once and on the others when they come back to the app or their connection does. The iPhone's share sheet loses its spaces.
- **The database takes no message of theirs** from then on (`withdraw_ai_consent`, a trigger on `messages`): another device still open, an older app, a file or a voice note through the engine. Their WhatsApp and Instagram are unlinked. An answer already being written in a shared space is finished.
- **A space where everybody took it back stops** (a founder's choice, 2026-12-27): what was running ends, and the tick takes nothing more of it (`organizations.ai_off_since`, `AGENTS_MAY_WORK` in `apps/engine/src/openOrgs.ts`). It works again when one of them agrees or somebody joins. What sends nothing to an AI goes on: the record's sync, the code's plans, a bank's expiry notice.
- **A space with anyone else in it goes on**, the routines they made and the accounts they connected included: its agents work for the rest. The page says so.
- Kept: version 0, with the day they agreed and the day they took it back. An installed app from before reads version 0 as «not agreed» and asks.

## How a report works (item 2)

- **«Denunciar» on an agent's finished message**, for whoever can read it. Before anything is sent the menu says what goes: that message's words, the reason picked, and which account and space it comes from. Nothing else of the chat; of its photos, files or cards, only what kind they are (`carried`). For an offensive picture we would have to ask the person.
- **The database takes the words itself** (`report_message`): the caller gives a message and a reason, never text. It checks that they can read the message, leaves out what the message quotes, keeps one report per person and message, and at most 20 a day each.
- **Nobody in the app reads reports**, owners included, and the space's export leaves them out: an owner would learn who complained.
- **The founders hear of it from their own Dirección** (`REPORTS_ORG`, the engine's tick, `tell_message_reports`), which says how many and why, at most once in three hours, and never what was said. That chat is read by an AI and by whoever is in the space, and a reported text could carry instructions. The words are read with `bash scripts/db-admin.sh beta GET '/rest/v1/message_reports?select=id,org_id,message_id,created_at,reason,said,carried&order=created_at.desc'`.
- **Gone after 180 days**, or with the space or the account.
