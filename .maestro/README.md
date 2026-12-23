# End-to-end tests

Maestro drives the real app on an Android emulator, as in Órdago (`ordago-apps/.maestro/`).
The app is a release APK of the **dev** env with the JS inside, talking to the **local**
Supabase, so a run touches no hosted project and leaves nothing behind but test users.

```bash
pnpm db:start      # the local Supabase (and Mailpit, where the sign-in codes land)
pnpm e2e:avd       # create (once) and boot the ghostaff-e2e emulator, serial emulator-5560
pnpm e2e:build     # the APK (prebuild + Gradle, a few minutes; again after native or config changes)
pnpm e2e           # install it and run flows/ci/
```

Tools: Android SDK with the `android-36 google_apis x86_64` image, Java 21, Maestro
(`curl -fsSL https://get.maestro.mobile.dev | bash`). Every run is pinned to `emulator-5560`, so it
never touches another app's emulator or your phone.

## The flows

- `flows/ci/` runs anywhere, offline from real Google: the sign-in screen; a link opened signed out,
  which opens its screen after signing in (`link-signed-out.yaml`); a new person
  signing up with the emailed code (read from Mailpit) and getting through the welcome; and
  a new person creating a company, being asked to connect its AI (a stand-in key and a
  stand-in subscription are then written straight into the local database by
  `scripts/connect-ai.js`, with the local service-role key), landing on Hoy, filling a
  vacancy in Equipo, opening Registro and Conexiones, moving the key below the
  subscription there, opening «Añadir conexión», and coming back to the company after a cold relaunch;
  an owner giving Dirección a routine from the clock on her chat; an owner adding someone
  the company works with outside in Empresa («Con quién trabajáis») and adding a department to them;
  an owner answering the decisions her agent left in the record and changing one
  (`answer-decision.yaml`); an owner answering a work run's decision from its card in Dirección's chat, with a
  button, undone, then in her own words from the box, which become its answer and no message
  (`decision-in-chat.yaml`; the decision and its message are written by `scripts/run-decision.js`); and an owner writing to Dirección, seeing her answer arrive live and
  opening the chat's info from its name (`team-chat.yaml`), both in the seeded company (below); an owner and a teammate writing in
  Dirección's one chat (`group-chat.yaml`; the teammate's message is written straight into the
  local database by `scripts/teammate-writes.js`); and General, the people's chat, appearing first
  in Equipo once a teammate joins and writes there, and the owner answering (`general-chat.yaml`); and an owner
  playing an episode her main agent published, the bar staying on top as she goes back to Equipo, and closing it
  (`escuchar.yaml`; the audio and the episode are written by `scripts/publish-episode.js` as the engine leaves them); and an owner
  opening Plan, picking a milestone on the strip and opening one of its tasks, read from rows
  `scripts/plan-seed.js` writes, since every change to the plan goes through the engine (`plan.yaml`).

  CI runs them on every pull request and push (`.github/workflows/ci.yml`, job
  `End-to-end (Android)`), and the beta app only gets a push once they pass
  (`beta.yml`). A new main flow goes here, in the same commit as the screen it covers.
  Release builds only: R8 (code shrinking) can break what Metro never shows; the first
  catch was the 3D ghost on Hoy crashing every launch (2026-11-17).
- **The seeded company.** Before Maestro, `android.sh test` runs `scripts/e2e/seed.sh seed`:
  a company of the run's own («Gestoría E2E …», with Dirección and two owners, one per flow,
  since `mailpit-code.js` reads the last code mailed to an address), made by the real sync
  (`apps/sync`) from the record in `fixtures/record/`, so the decisions travel record →
  database → app as in production. Its name and the owners' emails reach the flows as
  `SEED_COMPANY`, `DECIDER_EMAIL` and `CHAT_EMAIL`. After the whole `flows/ci/` suite,
  `seed.sh verify` writes the app's answers back into a copy of that record and checks they
  are there; a flow run alone skips it. No engine runs in e2e, so the agent's answer in
  `team-chat.yaml` is written by `scripts/agent-reply.js` the way the engine leaves a finished
  one; the real engine with a stand-in model is the step after
  ([why](../docs/decisions/e2e-seeded-record-and-scripted-reply.md)).
- **The keyboard.** `hideKeyboard` on Android is a bare Back press, sent whether or not the
  keyboard is up; with the keyboard down, Back leaves the screen. And `inputText` with a character
  outside ASCII («qué», «López») switches the emulator to Maestro's own keyboard to type it and
  back to Gboard, which can come back hidden while the field keeps its focus. So after such text,
  never `hideKeyboard`: tap a plain text on the screen (a field's hint), which closes the keyboard
  if it is up and does nothing if it isn't (`routines.yaml`; it left the routine form on CI
  several times, 2026-12-01/02).
- `flows/google/` signs in with Google for real. It needs, once:
  1. a Google account on the emulator: boot it with a window (`pnpm e2e:avd`), Settings,
     Passwords & accounts, Add account, Google, and sign in by hand;
  2. that account among the Google app's test users while it is in Testing
     (Google Cloud `ghostaff-prod`, Google Auth Platform, Audience);
  3. `GOOGLE_ACCOUNT=<that email> pnpm e2e:google`.

  The APK is signed with the prebuild's debug keystore, whose SHA-1 is registered as the
  Android OAuth client "Ghostaff Android dev (e2e debug keystore)" for `ai.ghostaff.app.dev`.

Apple sign-in has no emulator: it is checked by hand on an iPhone (TestFlight).
