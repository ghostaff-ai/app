# Ghostaff in WhatsApp and Instagram: forward anything to Dirección

**Priority:** high — Jaime (2026-11-30): «esto lo vamos a acabar metiendo sí o sí… hacerlo cuanto antes»; step 6 of [direccion-knows-you.md](../ideas/direccion-knows-you.md)
**Gate:** Jaime's part (below) for anything real: the Meta app, the business verification, the number, the Instagram account. PR 1 can be built and tested against Meta's test number as soon as the Meta app and its test number exist.
**Next:** PR 1 and PR 2 are merged (#183, 2026-12-02). Generating the tokens waits for Álvaro (Jaime, 2026-12-02): the five secrets in beta (below, «Pending with Álvaro») and his phone's code for WhatsApp's test recipient; then a deploy, both webhooks, publishing the app and the testers. Meanwhile Jaime starts the business verification and gets the production number.

## Where it stands in Meta (2026-12-02)

- **Portfolio:** Órdago (`898396019570481`), unverified, no legal data yet. Jaime picked Órdago as the entity for now (decision 11).
- **App «Ghostaff»:** `2220798145138492`, owned by Órdago, use cases WhatsApp and «Administrar mensajes y contenido en Instagram». Not published. Órdago's older app «Automatization» is left alone.
- **WhatsApp test number:** +1 555 643 2680, phone number id `1538276889366674`, WhatsApp Business account `2855519744864340` («Test WhatsApp Account»). In `scripts/env.sh` beta. No test recipient yet; none of the three secrets in beta yet.
- **System user:** `ghostaff-whatsapp` (Employee) in Órdago, with «Desarrollar» on the app and «Mensajes» on the test account. Its permanent token is not generated yet.
- **Instagram account:** @ghostaff.ai (IG id `17841457569222513`), in the Órdago portfolio since 2026-12-02 (added through Business settings, which makes it professional).
- **Instagram setup in the app (unified login):** configuration «API de Instagram (inicio de sesión unificado)» `1148270571663607`: a system-user token that never expires, assets Instagram accounts (and ad accounts, from Meta's template), permissions `instagram_basic`, `instagram_manage_messages`, `instagram_manage_comments`, `instagram_content_publish`, `ads_management`, `ads_read`. Step 2 («Genera identificadores de acceso» → «Añadir cuenta») not done: its token goes in a secret PR 2 adds (`instagram-channel-token`), so it waits for PR 2.
- **Business settings won't give a system user the «Mensajes» task on an Instagram account** («no se puede asignar — solo disponible en Instagram»). The token from the configuration above is the way in; `[unknown: whether @ghostaff.ai also needs «Permitir acceso a los mensajes» (Connected tools) switched on in the Instagram app]`.
- **What Meta's webhook page confirms** (developers.facebook.com/documentation/business-messaging/instagram-messaging/webhooks): object `instagram`, field `messages`; `sender.id` is the IGSID, `recipient.id`/`entry.id` the account's IG id; messages the account sends come back with `is_echo: true` and must be skipped; **the app must be published to receive webhooks**, and messages from people without a role in the app need `instagram_manage_messages` with advanced access (App Review, business verification). Until then, Jaime's and Álvaro's personal Instagram accounts go in as Instagram testers. A third-party write-up subscribes the account with `POST /<IG id>/subscribed_apps?subscribed_fields=messages` on `graph.facebook.com` `[unknown: to confirm against Meta with the real account]`.
- **Meta change found:** the app's Instagram setup says «La configuración de la API con el inicio de sesión con Instagram no está disponible para aplicaciones más recientes»: a new app gets only the **unified login** (Facebook Login for Business with Instagram assets, a system-user token that never expires, permissions `instagram_basic`, `instagram_manage_messages`…). For Ghostaff's own account that is simpler: the account goes into the portfolio and the system user's token reads its DMs. `[unknown: whether the messaging webhook under the unified login still identifies senders by IGSID, to read with the test account]`. It also touches the Instagram connector in [connectors.md](connectors.md), built on Instagram Login: to check before that connector is tried on this app.

Jaime, 2026-11-30: a chat with Ghostaff inside WhatsApp and inside Instagram, «para que dentro de estas plataformas pueda reenviar cosas y esto acabe en Ghostaff, en Dirección». It is how a person's WhatsApp and their Instagram saves reach Ghostaff: neither has an API for that, and forwarding is the only official way.

## Decisions (Jaime, 2026-11-30)

1. **One Ghostaff number and one Ghostaff Instagram account for everyone.** Ghostaff knows who you are by who sends, not by where it is sent. A number per customer is a different feature (a company connecting its own WhatsApp so agents answer its clients: kind A in [connectors.md](connectors.md)) and stays out.
2. **What arrives goes to Dirección**, in its chat, as a message from you, exactly as a share from the iPhone does ([share-sheet.md](share-sheet.md)), and Dirección files it ([direccion-knows-you.md](../ideas/direccion-knows-you.md) step 2).
3. **Linking is once and asks almost nothing** (Claude's design, below): a code the app hands you, sent from your WhatsApp or Instagram.

## Decisions for PR 1 (Jaime, 2026-12-01: «go» on Claude's picks)

4. **The newest code wins a number.** A live code sent from a number already linked to someone else moves it to the code's owner: they hold both the account and the phone (`link_channel`).
5. **A stranger gets the answer at most once an hour** per number; nothing they sent is kept.
6. **What the person sees in WhatsApp in PR 1:** «Listo…» when linked, the blue ticks on each message stored, and «Esto no lo he podido guardar: …» with the reason for what can't be. Dirección's answer is in the app (and its push); in WhatsApp it is PR 3.
7. **What isn't a file:** a place becomes a line with a map link; a contact, its name, phones and emails; any audio, recorded or forwarded, a voice note.
8. **One answer per batch:** forwarding five photos is five webhooks. Each message's request waits 5 seconds from when it started; then the newest one answers, and a voice note still being transcribed holds the answer until it is (its own request answers then).
9. **The row is «WhatsApp» in Perfil/Empresa of every space**, under «Tu foto»: the link is the person's, not the space's. It shows only when the engine has the number on.
10. **The keys go in with `scripts/engine-secret.sh`**, not `connector-app.sh`, which takes only connectors of `connectors.ts`.

## Decisions (Jaime, 2026-12-02)

11. **Meta verifies Órdago for now**, in its existing portfolio; moved to the SL when it exists.
12. **Instagram before WhatsApp's test**: Jaime's WhatsApp test recipient waits.
13. **Tokens wait for Álvaro**: no secret is generated until he is connected; his phone gets WhatsApp's test code.
14. **A second Meta app «Ghostaff Beta» for beta**, with an Instagram test account of its own: Meta gives an app one Instagram webhook, so @ghostaff.ai (production) can't also feed beta. Not created yet: until production exists, the app «Ghostaff» serves beta. WhatsApp needs no second app (each WhatsApp Business account can have its own callback).
15. **The production number is a Movistar prepaid eSIM** (Prepago Plus, no monthly fee) as a second line on Jaime's iPhone: ordinary calls reach him there; it is never registered in a WhatsApp app, only in the Cloud API with its two-step PIN. A small top-up every ~5 months keeps the line (Movistar drops it 6 months + 40 days after the last one).

## Design

### Linking a person to their WhatsApp or Instagram

- In the app, Perfil → «Conectar WhatsApp». The app asks the database for a one-time code (`start_channel_link('whatsapp')`, `security definer`, the caller's, 15 minutes, 6 characters) and opens `https://wa.me/<number>?text=Hola%20Ghostaff%2C%20vincular%20<code>`. WhatsApp opens with the message written; the person presses send. The engine gets it from their number, finds the code, and links that number to that person.
- «Conectar Instagram»: Instagram's DM links take no text, so the app shows the code with «Copiar» and opens `https://ig.me/m/<cuenta>`; the person pastes and sends it. The engine gets it with the sender's Instagram-scoped id (IGSID) and links it.
- One person, at most one WhatsApp and one Instagram; a number or IGSID belongs to one person. «Desconectar» in Perfil deletes the link.
- Tables (each with row-level security and pgTAP, AGENTS.md rule 2; they belong to a person, like `profiles`, not to an organisation):
  - `channel_links`: `user_id`, `channel` (`whatsapp` | `instagram`), `external_id` (the phone in E.164, or the IGSID), `space_id` (where things go, nullable = the personal space, else the first of `listShareTargets`), `linked_at`; unique `(channel, external_id)` and `(user_id, channel)`. The person reads and deletes their own; only the engine writes.
  - `channel_link_codes`: `code`, `user_id`, `channel`, `expires_at`. Written by `start_channel_link`, read and deleted by the engine.
  - `channel_messages`: the platform's message id, unique, so a webhook Meta sends twice is stored once.

### What comes in

- **Webhooks:** `GET /webhooks/whatsapp` and `GET /webhooks/instagram` answer Meta's verification challenge with a verify token; `POST` checks `X-Hub-Signature-256` with the Meta app's secret, outside the person-token middleware, and is refused without a valid signature.
- **An unknown sender** gets one answer: «Hola, soy Ghostaff. Para que lo que me mandes llegue a tu espacio, abre la app y ve a Perfil → Conectar WhatsApp.» Nothing they sent is kept.
- **A linked sender:** each item becomes a message in Dirección's chat of their space, as that person, reusing what `apps/engine/src/shares.ts` does (one message per file, text as its own message):
  - text and links: a text message;
  - photos, videos, documents: downloaded from Meta with our token (WhatsApp: `GET /<media-id>` then its URL; Instagram: the attachment's URL), checked against the chat's list (`ACCEPTED` in `files.ts`), photos made JPEG as the share sheet does, stored in `documents`;
  - **voice notes** (WhatsApp audio is OGG/Opus): a voice note in the chat, transcribed as the app's are (`voiceNotes.ts`);
  - an Instagram post or reel sent by DM (an attachment of type share or reel, `[unknown: the exact payload shape, to read in the webhook reference with the test account]`): its link as text, and its media when Meta hands a URL for it.
- **Which space:** the link's `space_id` (Personal by default). A message starting with a space's name and a colon («órdago: …») goes to that space if the person may talk to its Dirección. Changing the default is a row in Perfil.
- **Then Dirección answers once** for the batch, as after a share. Meta wants the webhook answered fast and retries otherwise, and Cloud Run keeps the CPU only while a request is open: the webhook stores the messages, starts the reply with a request from the engine to itself (`POST /internal/channel-reply`, its own ID token, checked against `ENGINE_SERVICE_ACCOUNT`), and answers Meta 200 once that request has answered its headers; the internal request stays open, streaming, until the reply is written and its pushes are out (decision 8 for which request answers). Locally, without the engine's identity, the reply runs in the same process. `[to check on beta: that this keeps the CPU as expected]`
- **When something fails:** Meta's download or the database failing answers Meta 503, forgetting that message so Meta's retry handles it; what was stored before it is answered then. If the self-call fails, nothing answers until the person writes again (the tick doesn't answer waiting chats); a note it should have transcribed stays «pending», and holds later batches only for 5 minutes (`answerBatch`). A queue (Cloud Tasks) would retry it, if beta shows it is needed. The internal request writes a line every 30 s, as Node's fetch drops a body silent for 5 minutes.
- **Known gap:** a webhook is answered after the file is downloaded and stored (up to 25 MB). If Meta retries while the first try is still running, the retry is seen as a repeat and answered 200; should the first then fail, that message is lost without a word. Moving the download behind the self-call closes it, if beta shows slow webhooks.

### What goes out

- Dirección's reply also goes back to the person in WhatsApp or Instagram, shortened to its first lines with a link to the chat in the app. Answering inside the 24 hours after the person's last message needs no template.
- **Ghostaff never writes first in these channels in this plan.** A check-in by WhatsApp ([direccion-knows-you.md](../ideas/direccion-knows-you.md) step 4) would need approved templates and is paid per message: decided later.

### Where the keys live

In Secret Manager per environment, put in by hand by a founder with `bash scripts/engine-secret.sh beta|prod <name>` (a hidden prompt, never pasted in a conversation): `meta-app-secret`, `whatsapp-token` (a system user's permanent token), `whatsapp-verify-token` (any long random text, typed in Meta's webhook too), later `instagram-channel-token` (Ghostaff's own Instagram account, long-lived, renewed as `instagram.ts` renews the connector's). The number's id and the number itself are plain configuration in `scripts/env.sh` (`WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_NUMBER`); `scripts/deploy-engine.sh` turns WhatsApp on when those two and the three secrets are there.

### Environments

- **Beta: Meta's test number**, which only exchanges messages with up to five phone numbers listed in the app (Jaime's and Álvaro's); Instagram in development mode, which only hears accounts with a role in the app.
- **Production: the real number and account**, once the business is verified, the app is Live and Instagram's messaging permission has passed App Review.

## Costs and limits

- **WhatsApp price:** Meta's page says conversations the person starts are free to answer since 1 November 2024. Some providers report that from 1 October 2026 those messages are billed per message with 1,000 free a month per account. `[unknown: confirm on Meta's pricing page before launch]`. Either way, at this stage the cost is small; what costs is Ghostaff writing first (templates).
- **An unverified business** sends to very few people a day, and the display name «Ghostaff» is reviewed by Meta when the limit rises.
- **Instagram** gives no API for saves or for reading the person's own DMs; only what they send to Ghostaff's account.
- **Privacy:** what the person forwards passes through Meta like any WhatsApp message. Ghostaff only ever sees what is sent to it. The engine never logs message bodies or media.

## Pending with Álvaro (beta)

From `~/Desktop/ghostaff/app`, each value pasted at the script's hidden prompt, never in a chat:
1. `bash scripts/engine-secret.sh beta meta-app-secret`: the app's secret (App settings → Basic), both channels'.
2. `… beta whatsapp-token`: Business settings → System users → ghostaff-whatsapp → «Generar identificador», app Ghostaff, never expires, `whatsapp_business_messaging` and `whatsapp_business_management`.
3. `… beta whatsapp-verify-token` and `… beta instagram-verify-token`: `openssl rand -hex 24` each, kept to type in the webhooks.
4. `… beta instagram-channel-token`: the app's Instagram setup (unified login), step 2, ghostaff.ai's «Generar identificador». @ghostaff.ai is already an accepted Instagram tester of the app.
5. WhatsApp → «Paso 1. Probar» → recipients: Álvaro's phone, with the code WhatsApp sends it.
Then Claude deploys beta and sets both webhooks (WhatsApp's callback `/webhooks/whatsapp`, Instagram's step 3 `/webhooks/instagram`, field `messages`).

## Production, in order

1. **Business verification** of the Órdago portfolio (decision 11): CIF, registered name and address, a website on its domain and an email there. Takes days; the rest waits on it.
2. **The number** (decision 15): register it in a production WhatsApp Business account of the app, display name «Ghostaff», two-step PIN; a payment method on the account if Meta asks `[unknown: whether user-initiated messages need one]`.
3. **Instagram:** publish the app (privacy policy URL, data deletion URL, icon, category) and App Review for `instagram_manage_messages` with advanced access (Claude writes the screencast's script). Create «Ghostaff Beta» then (decision 14).
4. **Ours:** the five secrets in `ghostaff-prod`; the ids in `scripts/env.sh` prod; deploy through `main`. Before opening it to everyone: task 5 of PR 1 (purge message ids older than eight days) and PR 3 (Dirección answering in the channel). The privacy policy covers what passes through WhatsApp and Instagram.

## Lo que te toca (Jaime), en orden

Everything here needs a person signed in to Meta as the business owner, or a legal decision. Each step says what to hand back.

1. **Decide the legal entity Meta verifies.** Business verification needs a company with its papers (CIF, registered name and address, a website on its domain and an email there). Is it Ghostaff's company, or, until it exists, Órdago's? `[open: connectors.md says LinkedIn «needs the SL»; the same may hold here]`
2. **Create (or pick) the business portfolio in Meta Business Suite** (business.facebook.com) for that entity, and **start Business Verification** (Configuración del negocio → Centro de seguridad → Verificación). It can take days: start it first.
3. **Create the Meta app «Ghostaff»** in developers.facebook.com, type Business, owned by that portfolio. Add **WhatsApp** and the use case **«Gestionar mensajes y contenido en Instagram»** (Instagram API with Instagram Login). This is the same app connectors.md needs for the Instagram connector (its setup step 4): one app for both. Hand back: the app id (not secret), and put the app secret (App settings → Basic) in beta: `bash scripts/engine-secret.sh beta meta-app-secret`.
4. **WhatsApp test number:** in the app, WhatsApp → Configuración de la API: Meta gives a test number. Add your phone and Álvaro's as test recipients. In Business settings create a **system user** with the WhatsApp permissions, generate its permanent token (permissions `whatsapp_business_messaging` and `whatsapp_business_management`) and put it in beta: `bash scripts/engine-secret.sh beta whatsapp-token`. Hand back: the test number's **phone number id** and the **number** (they go in `scripts/env.sh`). **With this, PR 1 can be tried for real.**
5. **A dedicated phone number** for production: one that is not on WhatsApp or WhatsApp Business and can receive an SMS or a call for the code (a new SIM or a virtual number). Register it in the app's WhatsApp account with the display name **Ghostaff**.
6. **Ghostaff's Instagram account:** create it (for example @ghostaff.ai), make it **professional**, and add it to the Meta app. Give your personal Instagram and Álvaro's a role in the app (Instagram testers) so they can try it before review. Hand back: the account's username.
7. **Webhooks:** first `bash scripts/engine-secret.sh beta whatsapp-verify-token` with any long random text. Then in the app, WhatsApp → Configuración: callback URL `https://engine-1002624835789.europe-west1.run.app/webhooks/whatsapp`, the same verify token, and subscribe to the field `messages`. (Instagram's comes with PR 2.)
8. **Go live:** switch the app to Live, and send **App Review** for `instagram_business_manage_messages` with a screencast of the flow (Claude prepares the script and the screencast's steps). WhatsApp needs no review beyond the verification.

## Tasks

### PR 1: linking and WhatsApp in (buildable now; tried with the test number after step 4)
1. [x] Migration: `channel_links`, `channel_link_codes`, `channel_messages`, `start_channel_link`, `remove_channel_link`, `link_channel`; pgTAP.
2. [x] Engine: `channels/whatsapp.ts` (signature, verification, parsing, media download), `channels/inbox.ts` (linking by code, storing as `shares.ts` does, voice notes, the batch's answer, the self-call), `channels/store.ts`; tests with Meta's payloads (`apps/engine/test/fixtures/whatsapp/`).
3. [x] App: Perfil → «Conectar WhatsApp» / «Desconectar WhatsApp»; the shared service (`services/channels.ts`).
4. [ ] Beta: the test number, a forwarded photo, audio and text in Dirección's chat.
5. [ ] `channel_messages` keeps every message id: purge those older than eight days on the tick (Meta retries a failed webhook for up to seven).

### PR 2: Instagram in
The same for Instagram DMs, a post and a reel sent by DM; Perfil → «Conectar Instagram».
1. [x] Engine: `channels/instagram.ts` (the `instagram` webhook's DMs, our echoes, reactions and deletions left out, one inbound per attachment; the calls back on `graph.facebook.com/<IG id>/messages`, «visto» with `mark_seen`; attachments from Meta's CDN only, without the token); `channels/meta.ts` (handshake and signature, now both channels'); one webhook route per channel in `app.ts`; `/channels` offers `instagram: { username }`. Tests with payloads in the shape of Meta's webhook reference (`apps/engine/test/fixtures/instagram/`).
2. [x] App: Perfil/Empresa → «Conectar Instagram»: a fresh code, the linking message copied («Hola Ghostaff, vincular K7M2QX») and a DM to @ghostaff.ai opened (`ig.me/m/…`, whose links take no text); the hook is both channels' (`useChannel`).
3. [x] Scripts: `instagram-channel-token` and `instagram-verify-token` in `engine-secret.sh`; `INSTAGRAM_ACCOUNT_ID`/`INSTAGRAM_USERNAME` in `env.sh` (beta: @ghostaff.ai); `deploy-engine.sh` turns each channel on by itself.
4. [ ] Jaime: in the app's Instagram setup, step 2 «Añadir cuenta» for @ghostaff.ai, its token into `bash scripts/engine-secret.sh beta instagram-channel-token`; any long random text into `… instagram-verify-token`. Then a deploy.
5. [ ] Step 3 «Configura los webhooks»: callback `https://engine-1002624835789.europe-west1.run.app/webhooks/instagram`, the same verify token, field `messages`; check whether the account also needs `POST /<IG id>/subscribed_apps?subscribed_fields=messages` and whether @ghostaff.ai needs «Permitir acceso a los mensajes» in Instagram.
6. [ ] Publish the app (Meta sends webhooks only to a published app: a privacy policy URL first) and add Jaime's and Álvaro's Instagram as Instagram testers; then a DM from each, linked, a photo and a reel. Unknowns to settle then: whether a shared post or reel's attachment type is `share`, `ig_post` or `ig_reel`, and the media type Meta's CDN gives a file.

### PR 3: answering back in the channel
Dirección's reply, short, in WhatsApp and Instagram within the 24 hours.

### PR 4: choosing the space
«nombre: …» and the default space in Perfil.
