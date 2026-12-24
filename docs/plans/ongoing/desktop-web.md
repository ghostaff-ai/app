# One ghostaff.ai: the website for visitors, the app on a desktop layout once you sign in

**Priority:** high — Jaime (2026-11-21): the web is a way in and where the product is sold, and today the app on a computer is the phone app stretched
**Gate:** none — live at `ghostaff.ai` (site) and `ghostaff.ai/app` (the app, against beta) since 2026-12-11
**Next:** `www.ghostaff.ai` (still Porkbun's parking, no certificate) and Google sign-in's origin (Handoff 2 and 5)

Jaime's request (2026-11-21), after seeing the app on `localhost:8083`: on a computer it is the phone app in a browser window, one 400-px column on a wide screen. He wants one web at `ghostaff.ai` that sells the product to a visitor and, once they sign in, gives them everything the app does, laid out for a computer. Sketches of the desktop screens (2026-11-21, before the three tabs): [Ghostaff en escritorio](https://claude.ai/artifact/AwAH4NaD8rFB8weuW6TUZA) (Hoy, Equipo, Conexiones).

It builds on [web.md](../ideas/web.md) (the marketing site, Álvaro 2026-11-21: Astro in `ghostaff-ai/web`, Firebase Hosting), [entry-flows.md](../ideas/entry-flows.md) (the way in), the calm-desk decisions in [app-design.md](app-design.md) and the three tabs of [three-tabs.md](../../decisions/three-tabs.md), and reopens none of them.

**Órdago's panel converges here** (Jaime, 2026-11-24). As Órdago's agents move onto Ghostaff, the panel (`ordago-apps/apps/ordago-panel`) stops launching them, and a web page where a customer follows what their agents are doing is part of the product, not a page each customer builds. Jaime also floated pages per subscription plan, one or several, as some builders offer; not designed yet.

## The idea

**For the person it is one web.**

| Who | What `ghostaff.ai` shows |
|---|---|
| A visitor without an account | The website: the film, the ghosts, the founders, «Entrar» / «Pedir acceso» |
| A signed-in person on a computer | Straight into the app, on a desktop layout, with everything the app does |
| On a phone | The native app; the same web also works in the phone's browser |

Linear and Notion work this way: the same domain sells the product to a visitor and is the tool once you are in.

**Under the hood it stays two pieces, served as one.**

1. **The website stays in Astro** (`ghostaff-ai/web`). It must load fast, be readable by Google and carry the scroll-driven film; Astro sends plain HTML and only loads JavaScript where a ghost or the film needs it. Built inside Expo, the visitor would download the whole app bundle (several MB) before seeing the first line.
2. **The app on the web comes from this repo's Expo code**, as today, so data, services, sign-in and tests stay shared with the phone. What changes is its layout on a wide screen (below).
3. **Firebase Hosting serves both at `ghostaff.ai`**: the app under `/app` (decision 6), everything else the Astro build. A signed-in visitor opening `/` is sent into the app.

Considered and set aside: **everything inside Expo** (the website as a public route of the app). One project, but a heavy first load, weaker search results and a harder film, and it undoes web.md's decision 1.

## Same brand, a different layout

On a computer the purpose shifts: on the phone you come in for two minutes, decide what is yours and leave; at a desk you also set things up (Conexiones, who can talk to which agent), read the Registro, review what an agent made. So the desktop layout is not a different style, it is a different structure.

Since this was written, the phone's navigation changed ([three-tabs.md](../../decisions/three-tabs.md), Álvaro 2026-11-23): no Hoy and no mic; three tabs, Equipo · Decisiones · Empresa, with Conexiones and Registro inside Empresa. The desktop follows (decisions 4 and 5):

| | Phone (unchanged) | Desktop (≥ 1024 px, on the web) |
|---|---|---|
| Navigation | Three tabs (Equipo · Decisiones · Empresa), the space's name on top of each | A fixed sidebar: the space, Equipo, Decisiones and Empresa, each with its tree open only while you are in it |
| Equipo | The agents, then a chat, one screen each | The agents on the left, the open chat beside them |
| Decisiones | The deck, one card at a time | The same deck, centred |
| Conexiones | One column, then a connection's page | The list on the left, the open connection beside it |
| Input | Tap and swipe | Mouse, hover and keyboard |

Shared on both: the ghosts, the palette (`lib/palette.ts`), Rubik for headings, the copy and its tone, every rule of app-design.md.

**How it is built:** one breakpoint read with `useWindowDimensions` (`lib/layout.ts`, web only: a tablet keeps the phone's tabs); above it, the `(app)` layout swaps the tab bar for the sidebar, and on Equipo's and Conexiones' routes a list column stands between the sidebar and the screen, so the list stays put while its detail changes. `.web.tsx` only where a screen differs on the web for another reason than width. No second app, no fork of the services.

## The first load

What every visit to `/app` downloads before it shows anything: `index.html`'s scripts, one of which (`__common`) holds whatever two screens share. Measured on 2026-12-23 on the hosted build, brotli: 943 KB → 704 KB (4.44 → 3.25 MB raw) once these two left it.

- **three.js comes apart**, when a ghost is about to be seen live (`components/ghost/GhostStage.tsx`): beside an agent's chat on a desktop, on the way in, and in «Su aspecto». Its picture stands there meanwhile and stays if it can't come. Phones have it in the app as before.
- **The URL polyfill is the phones' only** (`lib/urlPolyfill.native.ts`).
- **The next screens' files come 1.5 s after the app opens** (`components/screensAhead.ts`): Empresa, a chat, Plan and Decisiones, not for someone saving data. On the first visit instead, React held each back about 0.3 s: Empresa from 344 to 74 ms and a chat from 375 to 105 (medians of 3, 2026-12-24).
- **Held by** `__tests__/webFirstLoad.test.ts` (the imports, on each pull request) and `scripts/check-first-load.mjs` (the build itself).

**After a deploy**, which is most visits (`develop` is published many times a day), the browser keeps the packages and downloads only our code (2026-12-24). Two pieces, both only in the hosted build:

- **Each module's number comes from its path** (`scripts/web-module-ids.js`, used by `metro.config.js` when `WEB_BASE_URL` is set), with the packages in a range of their own. Metro counts modules in order, so one new file used to change every package's code. These numbers are longer: 19 KB more on a visit with nothing kept. Two files with one number stop the build.
- **`scripts/finish-web-build.mjs <folder>`, after the export**, moves the packages out of `__common` and `entry` into `__vendor-<hash>.js`, and has `index.html` ask at once for Equipo's files and the headings' font, which were found one after another. `expo-constants` stays with our code: it carries the app's config. A build it doesn't recognise makes it fail and is left untouched (`__tests__/finishWebBuild.test.ts`). An export without this step works as before.

Measured between two builds of commits 13 hours apart, whose `__vendor` file had the same name: the first visit after the deploy downloads 243 KB of JavaScript instead of 726, and the team shows in 0.57 s instead of 1.32 on an emulated 4G, 0.34 instead of 0.84 on wifi (medians of 5). With nothing kept it is 1.43 s instead of 1.81 on 4G.

`scripts/smoke-web-build.mjs <folder>` then opens the build in a headless browser, cut off from the network, and fails unless the sign-in screen shows without errors. It needs Chrome or Chromium, which GitHub's ubuntu runners have. ghostaff-ai/web's `scripts/build-with-app.sh` has to call both scripts for ghostaff.ai to have this.

Expo's granular splitting (`experiments.chunking`, SDK 58, experimental) was measured and left off: signed out it saves 211 KB more (770 → 559 KB of code), but the signed-in team takes 66 files instead of 7 for 95 KB less, and an agent's chat downloads 35 KB more in 93 files. What is left in the first load, raw: Expo Router 459 KB, react-native-web 308, the icons 283 (every weight of each), react-dom 209, react-resizable-panels 177 (used on a desktop only), the services 172, the chat's list 170, Supabase's sign-in 129, the brands' logos 36.

## Order

1. **The website** (web.md), already under way: the platforms' reviews need its home page and legal pages first.
2. **The desktop shell**: the sidebar, and Equipo and Conexiones in two columns, behind the breakpoint. The phone does not change.
3. **One domain**: the Expo web build deployed to Firebase Hosting beside the Astro site, the routes split as above, the redirect for a signed-in visitor. A pull request of its own after step 2's, touching `ghostaff-ai/web` too; it starts only once Jaime says so.

## Decisions

1. **Before launch, «Entrar» is for people who already have an account or an invitation** (Jaime, 2026-11-26). A visitor without one goes to the waiting list, «Pedir acceso», as web.md has it; there is no open sign-up from the website yet.
2. **One domain, `ghostaff.ai/…`, not `app.ghostaff.ai`** (Jaime, 2026-11-26). Firebase Hosting splits the routes between the Astro site (`ghostaff-ai/web`) and this repo's Expo web build, as in «The idea».
3. **The same screens on the phone and the desktop; only the layout changes** (Jaime, 2026-11-26). No screen exists only on the desktop: managing who reads or talks to each agent, or the record's files, are screens of the app on both, when they come.
4. **The sidebar is the space, Equipo, Decisiones and Empresa, each with its tree under it, open only under the tab you are in** (Álvaro, 2026-12-17; it replaces Conexiones and Registro as direct entries under Empresa, Jaime 2026-11-26). Moving to another tab closes the last tree and opens its own: Equipo's agents, Decisiones' trays with something waiting, and Empresa's sections exactly as its page has them (Herramientas, IA, Claves, Personas, Datos; `EMPRESA_SECTIONS` in `lib/layout.ts`, one list for both, the page's `?seccion=`). Every page under Empresa marks the section it opens from (a connection Herramientas, Memoria and Registro Datos). The folded rail holds the three tabs only. No «Hablar con Secretaría»: she is pinned first in Equipo.
5. **Decisiones stays the deck on the desktop, centred; two columns only in Equipo (the agents and the chat) and Conexiones (the list and the connection)** (Jaime, 2026-11-26). It keeps three-tabs.md decision 7 (Álvaro) as it is. *Equipo's half superseded 2026-12-09 by sede-and-trays.md, decisions 1 and 2: Equipo is a grid of cards, and an agent's chat has its desk beside it instead of the list.*

6. **The app lives under `/app`** (Jaime, 2026-11-26): `ghostaff.ai/app`, `/app/decisiones`, `/app/chat/…`. Expo builds it with that base URL, so nothing collides with the website's `/`, `/en/` or legal pages, and the phone's routes don't change. Set aside: the app at the root, which meant moving Equipo off `/` on the phone too and listing every route of the app in Hosting.
7. **The web app runs on beta until production is up** (Jaime, 2026-11-26): production has no engine yet ([environments.md](environments.md)).
8. **Jaime publishes** (2026-11-26): this side leaves both repos ready and checked locally; going live needs his Firebase sign-in and the domain's DNS (Handoff).

## File Structure

Step 2, against `develop` at `1cc4d4f` (2026-11-26). Already there from 2026-11-21 and the three tabs: the breakpoint (`lib/layout.ts`), the sidebar with the space, Equipo, Decisiones and Empresa (`components/Sidebar.tsx`), no tab bar on a desktop (`(tabs)/_layout.tsx`), `SpaceSwitcher` hidden there, and a phone's measure for a connection's page (`DESKTOP_PAGE`). All paths under `apps/mobile/`.

- Modify `lib/layout.ts`: which sidebar entry and which list column a path belongs to (`desktopSection`), the list column's width, and opening a detail beside its list (`useReplacesBeside`: push from the list's own screen, replace when a detail is already open, so the stack doesn't grow).
- Modify `components/Sidebar.tsx`: Conexiones and Registro under Empresa; the active entry from `desktopSection`. An agent's «Herramientas» belongs to Equipo, not Empresa.
- Create `components/DesktopListColumn.tsx`: the column between the sidebar and the screen, Equipo's or Conexiones' list by the path.
- Modify `app/(app)/_layout.tsx`: the list column on a desktop; no back arrow on the chat and a conversation there (the list is the way back).
- Create `components/team/TeamList.tsx`: Equipo's list (the no-AI notice, one row per agent and conversation, «Añadir agente»), out of `(tabs)/index.tsx`, with the open one marked.
- Modify `app/(app)/(tabs)/index.tsx`: the phone renders `TeamList`; the desktop shows what to do in the empty detail («Elige con quién hablar»).
- Create `components/connections/ConnectionsList.tsx`: Conexiones' list (IA with its order, Cuentas, «Accesos de tus agentes», «Pendientes de aprobar», «Añadir conexión»), out of `(tabs)/empresa/conexiones/index.tsx`, with the open one marked.
- Modify `app/(app)/(tabs)/empresa/conexiones/index.tsx`: the phone renders `ConnectionsList`; the desktop, the empty detail.
- Modify `app/(app)/(tabs)/empresa/_layout.tsx`: on a desktop no header on Conexiones and a connection's page (the list column carries the title).
- Modify `components/ui.tsx`: `ListRow` gets `selected` (the open row in a list column) and `href`/`replace` (a link on the web).
- Modify `components/connections/PendingGuides.tsx`: always the grouped list (the grid of three was for the old one-column desktop page).
- Modify `__tests__/layout.test.ts`: `desktopSection` for every route family.
- The chat (`chat/[agent].tsx`, `conversacion/[id].tsx`) is not touched: group-chat-per-agent.md is changing it; only its header options change, from the layout.
- `.maestro/flows/ci/` runs on Android, whose screens don't change: no flow changes.

## Tasks

### Stage 1: the desktop shell (step 2, PR `feat/desktop-shell`)

- [x] `desktopSection` and `useReplacesBeside` in `lib/layout.ts`, with tests
- [x] Sidebar: Conexiones and Registro under Empresa
- [x] `ListRow` `selected`, and `href` so a row that opens something is a link on the web (Cmd-click opens a new tab)
- [x] Equipo: `TeamList` out of the tab screen; the list column and the chat beside it; the empty detail
- [x] Conexiones: `ConnectionsList` out of the screen; the list column and the connection beside it; the empty detail
- [x] No back arrow on a detail opened beside its list
- [x] Review against Vercel's Web Interface Guidelines
- [x] Check with `pnpm app:web` below and above 1024 px (900, 1024, 1280) and on a phone width; `pnpm check`
- [ ] Land with `pnpm pr:land`

Found on the way, not in this PR: an AI account's row in Conexiones is a `<button>` holding its up and down `<button>`s, which React warns about on the web (it was so before); the list column doesn't follow new messages live, it reads them again when another chat opens.

### Stage 2: one domain (step 3: app PR `feat/one-domain`, ghostaff-ai/web PR `feat/app-at-app`)

- [x] Jaime's go (2026-11-26) and decisions 6–8
- [x] The app: `experiments.baseUrl` from `WEB_BASE_URL`, and `pnpm export:web:hosted` (beta, `/app`, Metro's cache cleared so no other environment's values leak in); the tab reads «Ghostaff», the page `lang="es"`
- [x] The way back from a provider's sign-in keeps `/app` (`lib/url.ts`, `appLink`), and the beta engine accepts `https://ghostaff.ai` as a return origin (`APP_RETURN_ORIGINS` in `scripts/env.sh`, set by `deploy-engine.sh`)
- [x] The web: `pnpm build:all` builds the site and, into `dist/app`, the app from the checkout beside it; refuses a build that talks to a local Supabase
- [x] `firebase.json`: `/app/**` to the app's `index.html`; its Permissions-Policy allows the mic and camera (voice notes, guide photos); hashed files cached for a year, `index.html` revalidated; a predeploy check refuses a deploy without `/app`; `robots.txt` keeps `/app/` out
- [x] «Entrar» in the website's header to `/app/entrar`; «Pedir acceso» stays the mail to hola@ghostaff.ai (decision 1); on a phone the language link shortens to its code so both fit
- [x] Someone signed in who opens `/` or `/en/` goes to `/app` (the home pages read the app's Supabase session in this origin's storage; an expired one the app clears, so no loop)
- [x] Checked in the Hosting emulator: the site, `/app` signed in against local Supabase (desktop shell, a deep link reloaded, the sidebar's links under `/app`), the redirect, the headers, the 404, a phone width
- [x] Jaime goes live (Handoff), 2026-12-11: everything as it was, the unfinished site included («ya lo iremos modificando»); app at develop `e48d4ffe`, deployed with `firebase deploy --only hosting --account ghostaff.ai@gmail.com` from `ghostaff-ai/web` `9bd4d2c`
- [x] Deploy on every green `develop` (Jaime, 2026-12-11): ghostaff-ai/web's `deploy.yml` (web #7) runs when CI passes on either repo's `develop` (this repo's `.github/workflows/web.yml` calls it), builds each at its newest green `develop` and deploys, as `web-deployer@ghostaff-prod` (Hosting only) through a Workload Identity pool of its own, `github-web` (its `scripts/setup-deploy.sh`). First run green on 2026-12-11. The beta key is the repository variable `SUPABASE_ANON_KEY_BETA` in both repos

## Handoff

Going live needs Jaime, in this order (the website's README, «Deploy», has the commands):

1. **Firebase CLI as ghostaff.ai@gmail.com**: `firebase login:add`, then `firebase login:use ghostaff.ai@gmail.com`. This Mac's CLI and gcloud are signed in as ordagoapp@gmail.com, with no access to `ghostaff-prod`.
2. **Google sign-in on the web**: in `ghostaff-prod`, APIs & Services, Clients, the web client: add `https://ghostaff.ai` to Authorized JavaScript origins. Without it «Continuar con Google» fails there; the code by email works.
3. **The engine**: nothing to do. This PR's merge redeploys beta's engine with `APP_RETURN_ORIGINS=https://ghostaff.ai`, so connecting an account from the web comes back to the app.
4. **A preview**: in `ghostaff-ai/web`, with `../app` on `develop` and pulled: `pnpm build:all && firebase hosting:channel:deploy preview --expires 30d`. The preview's address is not ghostaff.ai, so there only the code by email works.
5. **The domain**: Firebase console, Hosting, «Add custom domain»: `ghostaff.ai` (and `www.ghostaff.ai` redirecting to it). At Porkbun, replace the parking records with the A and TXT records Firebase shows; the certificate follows once they resolve. Today ghostaff.ai points to Porkbun's parking (207.207.210.229 / .107).
6. **Live**, with the founders' OK as the website's README asks: `pnpm build:all && firebase deploy --only hosting`.
7. ~~Clean-up~~ **done 2026-11-27**: the user had no organisation and was deleted from beta's Auth. On 2026-11-26 a test of this work sent a sign-in code to beta for `desktop-shell@ghostaff.test` (an old build in the browser's cache). If beta's Auth now has that user, delete it.
