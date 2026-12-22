# An organisation's agents on its own server

**Priority:** low — nobody outside has asked for it, and most of the companies Ghostaff is for have no server
**Gate:** a customer who asks for it, or a real need on the list Álvaro keeps while he uses Desarrollo from his phone (below)
**Next:** on 2027-01-05, read that list; if it shows nothing only an own server would solve, leave this here

**Goal:** an owner can choose that their organisation's long jobs run on a machine of theirs, while the app, the engine and the record stay as they are.

## Why

Álvaro, 2026-12-22: today we can only host these agents in Google Cloud; maybe at some point we could give the option of hosting them on a server of the user's, like his own `powerserver`.

It came from a service he had there: Claude Code signed in as him, driven from the Claude app, so Órdago work went on with the desktop off. It was last used on 2026-10-20 and he is turning it off. Desarrollo covers much of that: it lands changes in Órdago's code from our runner, with its own access and not his logins.

**Who it would be for:**

- a company whose files or programs are only reachable inside its office;
- heavy jobs on hardware it already owns;
- a company that will not have its agents' working copy on our cloud.

**What it would not give:** «everything stays at home». What an agent reads still goes to its AI maker, and the app's data stays in our database. The screen would have to say so.

## What is tied to Google today

Read in the code on 2026-12-22; nothing was tried.

The runner is already a container that calls the engine, not the other way round: it fetches its spec once and reports at the end (`apps/runner/src/main.ts`). What ties it to Google:

1. **Starting it.** `cloudRunLauncher` (`apps/engine/src/jobsStore.ts`) calls Cloud Run.
2. **Proving who it is.** A Google ID token from the metadata server, checked against one identity for every run (`RUNNER_IDENTITY`), plus the run's one-time nonce.
3. **Extras on Google:** the Android emulator VMs, and the network path to the record store, which has only an internal address.

## A possible shape

- **The server asks for work.** A small program there, installed once with a code from the app, calls the engine over HTTPS, takes a run and starts the runner's image. Nothing listens on the customer's network.
- **An identity per server**, bound to one organisation, which an owner can revoke from the app. The engine hands it only that organisation's runs. `RUNNER_IDENTITY`, shared by all, cannot be reused.
- **Same rules:** the permissions, approvals and one-hour tokens a run has today.

The hard part is around it: updating the image, a server that is off when a job is due, how much may run at once, support, and that whoever administers the server can read what its runs hold.

## Open questions

- Does Anthropic's rule on subscriptions (an unmodified Claude Code hosted by us, [llm-connectors.md](../ongoing/llm-connectors.md)) allow it on a customer's machine? `[unknown]`
- When the server is off: does the job wait, or run on our cloud? Someone who chose their own server for privacy may not want the second.
- How does it reach the record store? The door in [record-on-your-computer.md](record-on-your-computer.md) (decision 1) may serve both.

## If the gate opens

One agent, organisation Ghostaff, on `powerserver`, isolated from the rest of its network: agents read text written by others, and that machine holds other keys. Its memory is already tight with CI, so a small agent first.

## Before that: what Desarrollo cannot do from the phone

From 2026-12-22 to 2027-01-05 Álvaro asks Desarrollo for Órdago work from his phone, and what it could not do goes here. Most of it will be a gap to close in the platform, not a reason for an own server.

- _(empty)_
