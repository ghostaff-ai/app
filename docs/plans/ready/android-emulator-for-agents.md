# An Android emulator for an agent, and Órdago's Releaser as its first user

**Priority:** high — Órdago's Releaser does a whole release alone except the device QA, so every release still waits for a person's computer (Álvaro, 2026-12-16)
**Gate:** none
**Next:** slice 0: one throwaway VM in `ordago-agents`, the emulator on it, and the numbers (boot time, speed, real price) before anything is built around it

Decided by Álvaro, 2026-12-16: «it's not okay that the releaser agent cannot run emulator tests […] I wanted to be fully autonomous», then «ok, lets go to google cloud», with the temporary machine of «Approaches» C. It replaces, for device QA, the 2026-12-12 choice of a dispatched desktop session (`ordago-app/ordago-apps`, `docs/plans/ongoing/release-runner.md` § 5.3), which needs his PC on.

## Goals

1. **Any agent may be given an Android emulator**, as it may be given a browser (`agents.browser`, [browser-on-the-runner.md](browser-on-the-runner.md)): install an app, read the screen, tap, type, swipe, take a screenshot, read the log. Off by default, per agent.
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

- A series with nested virtualisation: Google excludes E2, Arm and AMD (except N4D) (its docs, read 2026-12-16). Start with `n2-standard-4` in `europe-west1`; slice 0 says whether 4 vCPUs are enough.
- The image holds the emulator, one AVD with a booted snapshot, `adb`, Maestro and the small server of § 2. Built by a script in this repo, never by hand, so it can be rebuilt.
- **No public address, no service account, no secret on it.** It holds an app and its test accounts, nothing else.
- **It dies by itself**, three ways, because a forgotten VM bills for ever: the run's end deletes it; Compute Engine's own maximum run duration deletes it (3 hours, the longest run); and the engine's tick deletes any VM whose run is over. A daily cap on hours per agent, and a budget alert on the project.

### 2. Who holds the power

- **The engine creates and deletes the machine; the agent never gets a Compute Engine permission.** The run asks the engine (as `POST /runs/:id/google-token` does), the engine checks the agent's `emulator` flag, creates the VM with the run's id in a label, and returns an address and a secret good for that VM only. So a hidden instruction in something the agent reads can at worst break its own emulator.
- **The agent drives it through an MCP server**, as with the browser: `install`, `tree` (texts, ids, bounds), `tap`, `type`, `swipe`, `back`, `screenshot`, `log`, `maestro` (a flow file), `reset`. adb never leaves the VM. Try an existing Android MCP server before writing one, pinned.
- The runner reaches the VM inside the network (Direct VPC egress), as it reaches the record store.
- Screenshots go to `~/outbox/` when the agent wants a person to see them, and otherwise stay in the run.

### 3. Which project

Slice 0 runs in `ordago-agents`, as Álvaro approved. The shared service should live in a project of its own per environment, with only Compute Engine on, so the engine's right to create machines reaches nothing else (the same reason as `ghostaff-tenants-<env>`). **A new project is asked to Álvaro once**, with slice 0's numbers.

### 4. What each app brings

How to get the build to install, its test accounts, and what to check. All of it in the app's own repo. For Órdago:

- **Build:** a release-variant APK of the release head against DEV. `mobile-e2e.yml` already builds one on `powerserver`; have it published where the run can fetch it, or build it on the VM if that turns out quicker than the queue. A release APK, not a dev client: no Metro, and it is what testers get.
- **Accounts of its own.** On 2026-12-16 the QA and CI's Maestro both signed in as `organizer-1` and deleted each other's practice tournaments, which looked like app bugs for an hour. The Releaser gets its own organizer and players, seeded by `scripts/admin-e2e-reset.js`.
- **Method:** `.agents/skills/release-qa` Part B and `.agents/skills/ios-sim-qa` § 3b, with `scripts/flow.sh` (one flow on a clean app, with a contact sheet of frames) and `scripts/walk.py` (a seeded random walk that avoids anything that deletes, sends or publishes). Both are written for a dev client on Metro: adapt them.

### 5. The Releaser

It runs today on the legacy runner (`ghostaff-ai/agents`, `proyectos/ordago/agentes/releaser.yaml`), and moves here with [agents-run-ci.md](agents-run-ci.md), whose gate is now 0.51.0 reaching beta (the Releaser is driving it). **Do that move before slice 3 and give it the emulator here**, rather than building the wiring twice. If the move is not done when 0.52.0 is cut, the legacy job may ask the engine for a machine with the identity it already uses for `/runs/may-start`. Never grant its service account Compute Engine.

Then, in its instructions: `beta-qa` becomes its own step («El QA en dispositivo no es tuyo» goes), a run that finds a ❌ fixes it as it fixes red CI, and it never reports an entry it did not see on the screen.

## Slices

0. **The numbers.** One VM by hand, the emulator, an Órdago APK, one tutorial flow. Measure: create to booted, the flow's time against the desktop's (about 4 minutes), hours a whole QA pass takes, and the price from Google's calculator. Delete it. **Stop and tell Álvaro if a release would cost over 10 €, or if it is too slow to be useful.** My estimate, from memory and unchecked: 1–2 € a month for the image and a few euros a release.
1. **The machine as a service:** the image script, create and delete in the engine, the three ways it dies, each with a test that fails without it.
2. **The tools:** the `emulator` flag (migration, `settings.ts` classification), the MCP server wired by the runner. Proven by a run that installs an app and posts a screenshot.
3. **Órdago:** the APK, the accounts, the Releaser's instructions, its daily cap.
4. **Proof against a known answer:** it repeats the QA of 0.51.0, and its report is compared with the one on `ordago-app/ordago-apps#2176`. It must also catch the bug that QA found: on `f68238287`, after «Iniciar Torneo» the view jumps back from «Partidas» to «Parejas» (fixed by #2192; intermittent, so start several tournaments).
5. **0.52.0 alone.** What it missed or wrongly blocked goes in a decision here, and this plan is retired.

## Done when

- A release reaches beta with every QA entry witnessed on Android and no person's computer on.
- A run killed half-way leaves no VM within the hour (tested by killing one).
- The month's cost is read from billing and written here.

## Left to the builder

- Machine size, whether Spot is stable enough for a 3-hour run, the Android version of the AVD (start with the one Órdago's CI pins).
- Which MCP server, and whether the server on the VM is that one or ours.
- Whether one run needs two emulators for the two-account entries, or signs in and out.

## Later (ideas, not now)

- Órdago's Maestro suite on these machines, split in parallel, so a release stops queueing for `powerserver`.
- Cultuvilla's app.
