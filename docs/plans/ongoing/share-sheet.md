# Share anything from the iPhone to Dirección

**Priority:** high — Jaime (2026-11-30): the first way his life reaches Ghostaff without opening it; the start of Ghostaff as the place where everything ends up, personal and company
**Gate:** none
**Next:** PR 2, «Nota de voz a Dirección». PR 1 (the share extension) works on the beta (Jaime, 2026-12-02); production still needs its App Group and profiles from the Account Holder before its first build with the extension

Jaime, 2026-11-30: «yo quiero que yo comparta y ahora mismo a la aplicación de beta me lleguen las cosas, a mi espacio personal». It is way in 3 of [business-brain.md](business-brain.md) (the phone's share sheet), done as the final version, not the one that opens the app. The wider idea (Dirección receiving everything of a person's or a company's life, interviewing them and passing things to the agents below) gets its own plan once this is in.

## Decisions (Jaime, 2026-11-30)

1. **The final version, not the quick one.** A native sheet over the app you are in (Instagram, Fotos, Mail, Archivos, Safari, WhatsApp): you don't leave it. Rejected: `expo-share-intent`, which jumps to Ghostaff on every share.
2. **It goes to Dirección**, the main agent, in its chat, as a message from you. Dirección files it and says where (business-brain.md decision 3). The space is chosen in the sheet, **Personal by default**.
3. **iPhone first.** Android's share target is a later PR (below).
4. **The button is made by the app, never by the person.** PR 2 gives an App Intent «Nota de voz a Dirección» (Siri and Atajos with no setup) and a control for the Control Center and the Action button. iOS lets no app place itself on the Action button or in the Control Center: the person picks it once in Ajustes, and Dirección offers to guide them.

## Design

### What the person sees

Share → Ghostaff. A sheet: what is being shared (thumbnails, or the link), «Añade un comentario», «Enviar a» with the spaces (Dirección · Personal first), and «Enviar». It shows «Enviando…» while the bytes go up, then «Enviado a Dirección» and closes. Not signed in, or the app never opened since installing: «Abre Ghostaff e inicia sesión para compartir». Over 25 MB or nothing it can send: says so and keeps «Enviar» off.

What it takes: photos (JPEG, PNG, HEIC, WebP, GIF), videos (MP4, MOV), PDFs and the office files the chat already takes (`ACCEPTED` in `apps/engine/src/files.ts`), links and text. Up to 10 items, 25 MB in all.

### The engine: `POST /agents/:id/shares`

One request per share, multipart: `text` (the comment, with any shared link or text after it) and up to 10 `file` parts. As the person (their Supabase token), like `/agents/:id/voice-notes`: the agent must be one they may talk to; its chat is opened if it isn't yet (`agentChat`). Each file is checked as `sendFile` checks one and becomes **its own message** (one document per message, as the chat already is: deleting a message deletes its one file), the comment the caption of the first; a share with no files is one text message. Then **one** reply (`replyInThread`), so ten photos don't start ten answers. It answers when the reply is written, like every route that runs an agent (Cloud Run keeps the CPU only while a request is open).

### The extension (Swift, `apps/mobile/targets/share/`)

- Added at prebuild by `@bacons/apple-targets` (the `ios/` folder is generated and never committed). Its own `Info.plist` states exactly what it accepts: the plugin's default `TRUEPREDICATE` is refused by App Store review.
- **Signed in as the person.** The app keeps its Supabase session in the **keychain, shared with the extension** through the App Group (`group.<bundle id>`) as access group, instead of AsyncStorage. The extension reads it, refreshes it when it is about to expire and writes the new one back; supabase-js reads the session from storage every time (`__loadSession`), so the app picks the refreshed one up. Rejected: a separate «share token», a second way to sign in to the engine. Android and the web keep AsyncStorage.
- **What the app tells it** (App Group defaults, through the plugin's `ExtensionStorage`): the Supabase URL and anon key, the engine's URL, the session's key, and the spaces with their main agent. Written whenever the app opens with the person signed in; cleared on sign-out.
- **The upload survives the sheet closing**: a background `URLSession` (shared container in the App Group) carries the request until the engine answers after Dirección's reply. The sheet waits only for the bytes to go up.

### Session migration

On iOS, the first read of the session after this build moves it from AsyncStorage to the shared keychain, so nobody is signed out by the update. A keychain failure falls back to AsyncStorage for that call (a build without the App Group, Expo Go).

## Tasks

### PR 1: the share extension
1. [x] Engine: `shares.ts`, the route, tests.
2. [x] Shared: `listShareTargets` (each space with its main agent the person may talk to).
3. [x] App: the session in the shared keychain, with the migration; what the app tells the extension.
4. [x] The extension: config, Info.plist, the sheet, the session, the upload.
5. [x] Prebuild and build on the simulator: a photo shared from Fotos reached Dirección's chat in the personal space on the local engine (2026-11-30).
6. [x] Land; a beta build to TestFlight (`eas build --local`; the extension needs its own provisioning profile).
   - [x] Apple side (Álvaro, 2026-11-30): App Group `group.ai.ghostaff.app.beta` registered on team `8HWS4483VD` and assigned to `ai.ghostaff.app.beta` and `ai.ghostaff.app.beta.share`. Jaime was already Admin in App Store Connect (his invitation had been accepted); on an Individual team, Identifiers are likely reachable only by the Account Holder (not checked). The change invalidated both App IDs' provisioning profiles: the next beta build lets EAS regenerate them. Production (`group.<prod bundle id>`) still needs the same before its first build with the extension.
   - [x] Beta profiles (Álvaro, 2026-12-02): the share extension's profile `69TP95F6W2` is in EAS, on Beta's distribution certificate. Made with `npx eas-cli credentials -p ios`, profile `beta`, then Build Credentials → All; it needs the Account Holder's Apple ID on this Individual team. On Linux, `eas build -p ios --local` stops with «macOS is required» before it reaches the credentials step, and `npx eas` alone doesn't resolve (use `eas-cli`).
   - [x] On TestFlight (Jaime, 2026-12-02): sharing from other apps to Dirección «ya funciona perfecto».

### PR 1b: Android (Álvaro, 2026-12-21)
Álvaro: «if I take a screenshot in my Android … I can share into Ghostaff directly, or any image». Unlike the iPhone, **sharing opens Ghostaff** (Álvaro's pick); the rest as on the iPhone: Dirección of the space picked, Personal first, the same kinds of files.
- **The intent filters** on the main activity (`android.intentFilters` in `app.config.ts`): `SEND` and `SEND_MULTIPLE` for images, the videos, PDFs and office files the chat takes, and text; `SEND_MULTIPLE` also `*/*`, which is how several files of different kinds arrive.
- **`modules/share-intent`** (Kotlin): `take()` hands the shared text and files to JS once, each file copied into the cache (the sharing app's read permission ends with the activity that got it); a share while the app runs comes through `onNewIntent` as `onShare`. The launch intent is emptied as it is taken, and one reopened from Recents is ignored, so a share is never offered twice. Only another app's `content://` address is read (a `file://` one or Ghostaff's own provider would hand over its private files); past ten files, over 25 MB (100 MB for a photo, which the app shrinks) or unreadable, a file is named in `refused`, never dropped.
- **In the app** (`lib/share/incoming.tsx`): photos shrunk as the clip shrinks them, what a chat doesn't take named (`CHAT_FILE_TYPES`, one rule with the engine). Past the way in, «Enviar a» (`compartir.tsx`) lists the spaces' Dirección, opening straight away when there is one. Picking opens that chat with the files in the clip's preview, the shared words as their caption, or the words alone in the box: nothing goes without «Enviar». It sends through the chat's own file route, not `/shares`, so the chat shows each file as it goes and its errors in its own line.
- Later: Dirección as a Direct Share target in the menu's top row.

### PR 2: «Nota de voz a Dirección»
App Intent and App Shortcut, a Control Center control, and Dirección offering to put it on the Action button.
