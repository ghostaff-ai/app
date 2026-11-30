# Ghostaff in WhatsApp and Instagram: forward anything to Dirección

**Priority:** high — Jaime (2026-11-30): «esto lo vamos a acabar metiendo sí o sí… hacerlo cuanto antes»; step 6 of [direccion-knows-you.md](../ideas/direccion-knows-you.md)
**Gate:** Jaime's part (below) for anything real: the Meta app, the business verification, the number, the Instagram account. PR 1 can be built and tested against Meta's test number as soon as the Meta app and its test number exist.
**Next:** Jaime does «Lo que te toca», steps 1 to 4; meanwhile PR 1 (linking and WhatsApp in) is built against the test number

Jaime, 2026-11-30: a chat with Ghostaff inside WhatsApp and inside Instagram, «para que dentro de estas plataformas pueda reenviar cosas y esto acabe en Ghostaff, en Dirección». It is how a person's WhatsApp and their Instagram saves reach Ghostaff: neither has an API for that, and forwarding is the only official way.

## Decisions (Jaime, 2026-11-30)

1. **One Ghostaff number and one Ghostaff Instagram account for everyone.** Ghostaff knows who you are by who sends, not by where it is sent. A number per customer is a different feature (a company connecting its own WhatsApp so agents answer its clients: kind A in [connectors.md](connectors.md)) and stays out.
2. **What arrives goes to Dirección**, in its chat, as a message from you, exactly as a share from the iPhone does ([share-sheet.md](share-sheet.md)), and Dirección files it ([direccion-knows-you.md](../ideas/direccion-knows-you.md) step 2).
3. **Linking is once and asks almost nothing** (Claude's design, below): a code the app hands you, sent from your WhatsApp or Instagram.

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
- **Then Dirección answers once** for the batch, as after a share. Meta wants the webhook answered fast and retries otherwise, and Cloud Run keeps the CPU only while a request is open: the webhook stores the messages, answers Meta 200, and starts the reply with a request from the engine to itself (`POST /internal/channel-reply`, its own identity) that stays open until the reply is written. `[to check on beta: that this keeps the CPU as expected]`

### What goes out

- Dirección's reply also goes back to the person in WhatsApp or Instagram, shortened to its first lines with a link to the chat in the app. Answering inside the 24 hours after the person's last message needs no template.
- **Ghostaff never writes first in these channels in this plan.** A check-in by WhatsApp ([direccion-knows-you.md](../ideas/direccion-knows-you.md) step 4) would need approved templates and is paid per message: decided later.

### Where the keys live

In Secret Manager per environment, put in by hand by a founder (`scripts/connector-app.sh`, never pasted in a conversation): `meta-app-secret`, `whatsapp-token` (a system user's permanent token), `whatsapp-verify-token`, `instagram-channel-token` (Ghostaff's own Instagram account, long-lived, renewed as `instagram.ts` renews the connector's). The number's id and the Instagram account's id are plain configuration in `scripts/deploy-engine.sh`.

### Environments

- **Beta: Meta's test number**, which only exchanges messages with up to five phone numbers listed in the app (Jaime's and Álvaro's); Instagram in development mode, which only hears accounts with a role in the app.
- **Production: the real number and account**, once the business is verified, the app is Live and Instagram's messaging permission has passed App Review.

## Costs and limits

- **WhatsApp price:** Meta's page says conversations the person starts are free to answer since 1 November 2024. Some providers report that from 1 October 2026 those messages are billed per message with 1,000 free a month per account. `[unknown: confirm on Meta's pricing page before launch]`. Either way, at this stage the cost is small; what costs is Ghostaff writing first (templates).
- **An unverified business** sends to very few people a day, and the display name «Ghostaff» is reviewed by Meta when the limit rises.
- **Instagram** gives no API for saves or for reading the person's own DMs; only what they send to Ghostaff's account.
- **Privacy:** what the person forwards passes through Meta like any WhatsApp message. Ghostaff only ever sees what is sent to it. The engine never logs message bodies or media.

## Lo que te toca (Jaime), en orden

Everything here needs a person signed in to Meta as the business owner, or a legal decision. Each step says what to hand back.

1. **Decide the legal entity Meta verifies.** Business verification needs a company with its papers (CIF, registered name and address, a website on its domain and an email there). Is it Ghostaff's company, or, until it exists, Órdago's? `[open: connectors.md says LinkedIn «needs the SL»; the same may hold here]`
2. **Create (or pick) the business portfolio in Meta Business Suite** (business.facebook.com) for that entity, and **start Business Verification** (Configuración del negocio → Centro de seguridad → Verificación). It can take days: start it first.
3. **Create the Meta app «Ghostaff»** in developers.facebook.com, type Business, owned by that portfolio. Add **WhatsApp** and the use case **«Gestionar mensajes y contenido en Instagram»** (Instagram API with Instagram Login). This is the same app connectors.md needs for the Instagram connector (its setup step 4): one app for both. Hand back: the app id (not secret) and put the app secret in Secret Manager as `meta-app-secret` in `ghostaff-beta` with `scripts/connector-app.sh`.
4. **WhatsApp test number:** in the app, WhatsApp → Configuración de la API: Meta gives a test number. Add your phone and Álvaro's as test recipients. In Business settings create a **system user** with the WhatsApp permissions, generate its permanent token and put it in Secret Manager as `whatsapp-token`. Hand back: the test number's phone number id. **With this, PR 1 can be tried for real.**
5. **A dedicated phone number** for production: one that is not on WhatsApp or WhatsApp Business and can receive an SMS or a call for the code (a new SIM or a virtual number). Register it in the app's WhatsApp account with the display name **Ghostaff**.
6. **Ghostaff's Instagram account:** create it (for example @ghostaff.ai), make it **professional**, and add it to the Meta app. Give your personal Instagram and Álvaro's a role in the app (Instagram testers) so they can try it before review. Hand back: the account's username.
7. **Webhooks:** in the app, set the callback URLs and verify token Claude gives you once PR 1 is on beta, and subscribe to `messages` for WhatsApp and Instagram.
8. **Go live:** switch the app to Live, and send **App Review** for `instagram_business_manage_messages` with a screencast of the flow (Claude prepares the script and the screencast's steps). WhatsApp needs no review beyond the verification.

## Tasks

### PR 1: linking and WhatsApp in (buildable now; tried with the test number after step 4)
1. [ ] Migration: `channel_links`, `channel_link_codes`, `channel_messages`, `start_channel_link`; pgTAP.
2. [ ] Engine: `channels/whatsapp.ts` (signature, verification, parsing, media download), linking by code, storing as `shares.ts` does, voice notes, the self-call reply; tests with recorded Meta payloads.
3. [ ] App: Perfil → «Conectar WhatsApp» / «Desconectar»; the shared service.
4. [ ] Beta: the test number, a forwarded photo, audio and text in Dirección's chat.

### PR 2: Instagram in
The same for Instagram DMs, a post and a reel sent by DM; Perfil → «Conectar Instagram».

### PR 3: answering back in the channel
Dirección's reply, short, in WhatsApp and Instagram within the 24 hours.

### PR 4: choosing the space
«nombre: …» and the default space in Perfil.
