# An Android emulator for an agent, and Órdago's Releaser as its first user

**Priority:** high — Órdago's Releaser does a whole release alone except the device QA, so every release still waits for a person's computer (Álvaro, 2026-12-16)
**Gate:** none
**Next:** slice 5, 0.52.0 alone; before it, keep an agent's screenshots out of its transcript (slice 4)

Decided by Álvaro, 2026-12-16: «it's not okay that the releaser agent cannot run emulator tests […] I wanted to be fully autonomous», then «ok, lets go to google cloud», with the temporary machine of «Approaches» C. It replaces, for device QA, the 2026-12-12 choice of a dispatched desktop session (`ordago-app/ordago-apps`, `docs/plans/ongoing/release-runner.md` § 5.3), which needs his PC on.

## Goals

1. **Any agent may be given an Android emulator**, as it may be given a browser (`agents.browser`, [browser-on-the-runner.md](../ready/browser-on-the-runner.md)): install an app, read the screen, tap, type, swipe, take a screenshot, read the log. Off by default, per agent.
2. **The machine is temporary.** It is created for a run from a saved image and deleted with its disk at the end. Nothing is billed between runs but the image.
3. **Órdago's Releaser does `release-qa` Part B alone**: installs the release, checks each entry of `docs/qa/pending/`, posts the report on the release pull request. 0.52.0 is the first release it tests without a person.

## Non-goals

- **iPhone.** It needs a Mac: iOS checks stay with Jaime.
- **Production.** It keeps a person's go, per release.
- **Other companies.** Running strangers' apps needs stronger separation, billing, limits and support. Look at it again after the Releaser has tested two or three releases and someone outside asks.
- Moving Órdago's full Maestro suite off `powerserver`. Likely the next use of this (see Later), not part of it.

## Approaches (chosen: C)

- **A. `powerserver`.** Through GitHub Actions nothing new opens, but the agent writes each test blind and queues for it, on the host that is already the release's bottleneck (11,000 MB for every lane; on 2026-12-16 it lost two jobs of 0.51.0 and left the phone suite queued). Driven live, a cloud agent that reads text written by others would hold a key into the tailnet where Álvaro's assistant runs, and adb has almost no protection of its own. *Rejected.*
- **B. A dispatched session on Álvaro's PC.** No cost, but the PC must be on, and he wants to turn it off. *Rejected.*
- **C. A temporary Google Cloud VM with nested virtualisation.** New cost, isolated, and gone when the run ends. *Chosen.* A VM kept stopped was rejected: its disk is billed while off.
- *Dropped before offering:* Cloud Run (no KVM); Firebase Test Lab (runs a script, cannot be driven screen by screen, though its Robo crawler may be worth a nightly run later).

## Design

### 1. The machine

- A series with nested virtualisation: Google excludes E2, Arm and AMD (except N4D) (its docs, read 2026-12-16). Use `n2-standard-8` in `europe-west1`: 4 vCPUs are too few (slice 0).
- The image holds the emulator, one AVD with a booted snapshot, `adb`, Maestro and the small server of § 2. Built by a script in this repo, never by hand, so it can be rebuilt.
- **No public address, no service account, no secret on it.** It holds an app and its test accounts, nothing else.
- **It dies by itself**, three ways, because a forgotten VM bills for ever: the run's end deletes it; Compute Engine's own maximum run duration deletes it (3 hours, the longest run); and the engine's tick deletes any VM whose run is over. A daily cap on hours per agent, and a budget alert on the project.

### 2. Who holds the power

- **The engine creates and deletes the machine; the agent never gets a Compute Engine permission.** The run asks the engine (as `POST /runs/:id/google-token` does), the engine checks the agent's `emulator` flag, creates the VM (named for its row in `emulator_machines`), and returns an address and a secret good for that VM only. So a hidden instruction in something the agent reads can at worst break its own emulator.
- **The agent drives it through an MCP server**, `emulador`: `instalar`, `ver_pantalla`, `captura`, `hacer` (Maestro's orders, inline: tap, type, swipe, back, check), `flujos` (flow files), `registro`, `reiniciar`, `ayuda`. Underneath is Maestro's own MCP server, already in the image and pinned; ours adds what it lacks (install, log, reset, sending a folder of flows) and leaves out its cloud. adb never leaves the VM.
- The runner reaches the VM inside the network (Direct VPC egress), as it reaches the record store.
- Screenshots go to `~/outbox/` when the agent wants a person to see them, and otherwise stay in the run.

### 3. Which project

A project of its own per environment, with only Compute Engine in use, so the engine's right to create machines reaches nothing else (the same reason as `ghostaff-tenants-<env>`): `ghostaff-emulators-beta`, approved by Álvaro and created 2026-12-16 (`scripts/setup-emulators.sh`). Production gets its own once this works on beta.

### 4. What each app brings

How to get the build to install, its test accounts, and what to check. All of it in the app's own repo. For Órdago:

- **Build:** a release-variant APK of the release head against DEV. `mobile-e2e.yml` already builds one on `powerserver`; have it published where the run can fetch it, or build it on the VM if that turns out quicker than the queue. A release APK, not a dev client: no Metro, and it is what testers get.
- **Accounts of its own.** On 2026-12-16 the QA and CI's Maestro both signed in as `organizer-1` and deleted each other's practice tournaments, which looked like app bugs for an hour. The Releaser gets its own organizer and players, seeded by `scripts/admin-e2e-reset.js`.
- **Method:** `.agents/skills/release-qa` Part B and `.agents/skills/ios-sim-qa` § 3b, with `scripts/flow.sh` (one flow on a clean app, with a contact sheet of frames) and `scripts/walk.py` (a seeded random walk that avoids anything that deletes, sends or publishes). Both are written for a dev client on Metro: adapt them.

### 5. The Releaser

It runs today on the legacy runner (`ghostaff-ai/agents`, `proyectos/ordago/agentes/releaser.yaml`), and moves here with [agents-run-ci.md](../ready/agents-run-ci.md), whose gate is now 0.51.0 reaching beta (the Releaser is driving it). **Do that move before slice 3 and give it the emulator here**, rather than building the wiring twice. If the move is not done when 0.52.0 is cut, the legacy job may ask the engine for a machine with the identity it already uses for `/runs/may-start`. Never grant its service account Compute Engine.

Then, in its instructions: `beta-qa` becomes its own step («El QA en dispositivo no es tuyo» goes), a run that finds a ❌ fixes it as it fixes red CI, and it never reports an entry it did not see on the screen.

## Slice 0: the numbers (2026-12-16)

One VM in `ordago-agents`, resized between rounds, then deleted with its network. Emulator 37.1.11, API 33, Órdago's release APK of 0.50.0 (built 12 December), eight Maestro flows that save nothing to the shared accounts, two of them guided tutorials. One round per size.

| | `n2-standard-4` | `c3-standard-4` | `n2-standard-8` | `powerserver` (one CI run, 2026-12-12) |
|---|---|---|---|---|
| Eight flows | 724 s | 624 s | 548 s | 474 s (sum of the flows) |
| Passed | 6 of 8 | 6 of 8 | 8 of 8 | 8 of 8 |
| List price per hour, VM only | 0.195 € | 0.202 € | 0.389 € | |

- The same two flows failed on both 4-vCPU sizes and passed on 8. They look like timeouts (about 20% of CPU samples over 90% busy, none on 8 vCPUs), not proven to be.
- Create: 9 s. Install everything from nothing: under 3 min. First cold boot and snapshot: 95 s. Boot from the snapshot: 8 s, or about 33 s on a machine just started. Ready with the app installed: 67 s on 8 vCPUs, 45 s of it fixed waits and installing.
- **A release: about 1.20 €** for 3 h of `n2-standard-8` with its disk and address (0.40 €/h), before VAT. The 0.51.0 QA on Álvaro's PC took about 2 h by its screenshots' times; 3 h leaves room for a slower machine, and two passes are about 2.40 €. The image, estimated at 18 GB, is about 0.80 € a month per project.
- Slice 0 itself: about 0.45 €, an hour of it idle by a mistake in the script. All prices are Google's list prices in euros, not yet read from the bill.
- Not measured: a boot from a saved image, Spot (0.083 €/h for the same size), a tutorial that creates a tournament (it would have collided with the 0.51.0 QA), the same flows on Álvaro's PC (busy with that QA), and an agent driving live.
- Left behind: the Compute Engine API is on in `ordago-agents`, with the `default` network Google creates with it. Its rules open SSH and RDP to the internet, so never put a machine on it.

## Slices

0. **The numbers (done 2026-12-16, above).** One VM by hand, the emulator, an Órdago APK, one tutorial flow. Measure: create to booted, the flow's time against the desktop's (about 4 minutes), hours a whole QA pass takes, and the price from Google's calculator. Delete it. **Stop and tell Álvaro if a release would cost over 10 €, or if it is too slow to be useful.**
1. **The machine as a service (done 2026-12-16):** the image script, create and delete in the engine, the three ways it dies, each with a test that fails without it ([architecture.md](../../architecture.md#an-android-emulator-for-a-run)). Each was also seen on a real machine, with a temporary account holding the engine's role: deleted by the run's end, by the sweep, and by Google at its limit. From the saved image: 7 to 34 s to create, and the phone ready about 41 s after the machine starts, 27 s of it reading the saved boot from a new disk. The image is 6.8 GB stored. The tick runs every 5 minutes and a silent run loses its machine at 15, so a killed run leaves none past about 20.
2. **The tools (done 2026-12-16):** the door in the image, the MCP server in the runner, which renews the machine every 4 minutes, the networks peered with one port open, and `emulador: true` in an agent's yaml. Proven on beta by a throwaway agent on Sonnet 5.5, since deleted: in 10 minutes and 10 turns it downloaded F-Droid, installed and opened it, posted a screenshot in its chat, and made one call silent for 400 s without it being cut; the run's end deleted its machine in 2 s. Its first order failed for lacking the `appId:` line, so `hacer` now shows a whole flow as its example. Not yet seen: the deployed tick deleting the machine of a run killed half-way.
3. **Órdago (done 2026-12-19):** the APK, the accounts, the Releaser's instructions, its daily cap.
   - **APK:** `mobile-e2e.yml` keeps the release APK it tests as the artifact `release-apk` for 7 days, before its suite starts, on pull requests and manual runs (ordago-apps#2228). The run downloads it with `gh` (its token has Actions: read).
   - **Accounts:** an organizer with its club and two players on DEV, its own (`scripts/lib/release-qa-logins.js`): the Auth seed creates them, the e2e reset creates their documents only when missing and sweeps what a pass left after 48 hours. Created on DEV the same day.
   - **Instructions:** `release-qa` Part B § «On an agent's emulator» and the `beta-qa` row of `release/unattended.md` in ordago-apps; the record's `agentes/releaser/` says the phone is its. `emulator` is on in its row on beta.
   - **Daily cap:** the platform's 6 hours a day per agent (`take_emulator`), nothing of its own.
   - `hacer` now shows a whole flow, `appId:` first (#358).
4. **Proof against a known answer:** it repeats the QA of 0.51.0, and its report is compared with the one on `ordago-app/ordago-apps#2176`. It must also catch the bug that QA found: on `f68238287`, after «Iniciar Torneo» the view jumps back from «Partidas» to «Parejas» (fixed by #2192; intermittent, so start several tournaments).
   **Done 2026-12-19:** a copy of the Releaser on beta (`releaser-qa-prueba`, Opus 5.5, no schedule, nothing to write), on an APK built at `f68238287` by a manual `mobile-e2e.yml` run. Run `d3b494ab`: 54 minutes, its machine deleted by the run's end (about 0.40 € of machine). **It caught the bug:** in 1 of 4 starts the tournament stayed on «Parejas». Of 12 entries, 9 ✅ (several partial, saying what was not seen), 2 ❌, 1 ⏭ (private history: its accounts have no casual matches or posts to show). The person's pass on the next head had 12 ✅. The agent's other ❌, the incidents tutorial's guide card covering the row it names, is something the person checked through a Maestro flow, which cannot see it; and outside the entries it found the create form left between steps 1 and 2 after picking a poster (2 of 2). Both are for 0.52.0's pass to confirm on today's code. What the run lacked:
   - **Its screenshots fill its transcript.** Each `captura` goes into it whole; at 51 the transcript reached its 20 MB cap and lost its end, the written report with it. Keep them as files beside the transcript.
   - `~/outbox/` takes no Markdown, so the report could not reach a person (the real Releaser posts it on the release PR, so only a copy needs it).

5. **0.52.0 alone.** What it missed or wrongly blocked goes in a decision here, and this plan is retired.

## Done when

- A release reaches beta with every QA entry witnessed on Android and no person's computer on.
- A run killed half-way leaves no VM within the hour (tested by killing one).
- The month's cost is read from billing and written here.

## Left to the builder

- Whether Spot is stable enough for a 3-hour run, the Android version of the AVD (start with the one Órdago's CI pins).
- Whether one run needs two emulators for the two-account entries, or signs in and out.

## Later (ideas, not now)

- Órdago's Maestro suite on these machines, split in parallel, so a release stops queueing for `powerserver`.
- Cultuvilla's app.
