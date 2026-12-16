# An agent wakes when what it waits for happens, not only on the clock

**Priority:** high — every step of Órdago's 0.50.0 ended in a wait the Releaser slept through for up to an hour (2026-12-12); any agent that waits on the outside world pays the same
**Gate:** none
**Next:** step 4, the Releaser on our runner (`agents-run-ci.md`, gated on Órdago's 0.50.0 in beta); steps 1–3 are built (see Order), step 3 by polling, the App's webhook still open

Decided by Álvaro, 2026-12-12: «I like it. Just make sure that we don't forget the long-term vision and we implement it as soon as we think it's convenient», after asking which way of waking agents suits every use case, not only the Releaser's.

## Why

Today an agent starts in four ways (`AgentRun.origin`): a person writes to it, its timetable (`agents.schedule`), one of its scheduled tasks (`routine`), or spare subscription use (`fill`). All are a clock or a person. None is «what I was waiting for has happened».

So an agent that waits on something outside polls on a clock, and loses up to one period per wait. Órdago's Releaser, on 2026-12-12, hourly:

- Its question waited unseen (a file name the sync skips) and then, once answered at 12:30, would have waited until 13:15. A session started it by hand.
- The phone tests it launched at 12:37 finished at 14:27; its next turn was 15:15.
- A release has about five such waits (a fix's tests, its PR's CI and review, the release's full run of up to 4 hours, beta's builds), so about three idle hours, often pushing the next step into the night.

Waiting inside a turn is not the answer: a turn that sleeps for hours costs a runner and a session for nothing, and Órdago's 0.49.0 ran four days in one session and lost track of its own state. Short turns are right; what wakes them is what is missing.

The clock is right for periodic work (mail every morning, SEO twice a week), and stays.

## The design

Three ways in, per agent, on top of what exists:

1. **Its timetable**, as today and as `agent-sheet.md` slice 2 makes editable. For an agent that also waits on events it becomes the safety net, slower (every few hours), in case an event is missed.
2. **A person's answer to one of its decisions** wakes it at once. Every agent that asks gains from this, which is why it is first.
3. **«Wake me when…», which the agent sets at the end of its turn.** A new engine tool, `esperar` (name to settle), with one of:
   - a time: «in 30 minutes», «tomorrow at 9»;
   - an event of a connection the organisation already has: «GitHub run 48969629934 of ordago-app/ordago-apps finishes», «a mail from X arrives», «Apple answers on build N».

   The engine keeps the wait (agent, what, until when, the note the agent left itself), watches it (the connection's webhook where there is one, a cheap poll by the engine where not, never a model turn), and when it fires queues a run with origin `wake` and the note in its prompt. A wait expires after a limit the agent sets, and then the agent wakes anyway to see why.

The agent only says what it waits for; it never learns how GitHub or Apple deliver it. The same tool serves a bakery's agent waiting on a supplier's mail and a releaser waiting on CI. Cost follows the work: an agent with nothing pending is not woken.

## Order

1. Decision answers wake the agent (small: the answer is already written by the engine). **Built** (agente desarrollo, 2026-12-13): once an answer given in the app is in the record, the tick (`startAnswered` in `apps/engine/src/runner.ts`) starts one run of the agent on our runner with every answer it had (`agent_runs.origin = 'answer'`, the answers in its `brief` and its prompt), claimed once with the chat wake's `decisions.agent_woken_at`. While another of its runs is going, or its CI holds it, the answers wait for a later tick; an agent not on our runner, or an organisation without a subscription or record, has them passed over (its next run reads them in the record). A `respuesta` already in a file wakes nobody (only the app's answer sets `answered_by`), so a record's first sync starts no runs; answers from before it woke nobody.
2. `esperar` with a time. **Built** (agente desarrollo, 2026-12-13): a run on our runner has the tool `esperar` (`apps/engine/src/waits.ts`) beside its accounts', with `minutos` (5 to 10080) or `hora` (a date and time with its zone) and a `nota`; its prompt says to use it instead of waiting inside the turn. One wait per agent, in its row (`agents.wake_at`, `wake_note`): a new one replaces the last, which settles «several waits at once» for times (step 3 may need a table if events and times are to wait side by side). The tick (`startWaited` in `apps/engine/src/runner.ts`) claims a due wait and starts a run (`agent_runs.origin = 'wake'`) with the note in its prompt; while another of its runs is going (often the one that asked) or its CI holds it, the wait stays; an agent no longer on our runner, an organisation that cannot run now, or one with 24 wake runs that day (Madrid, the stop for an agent that keeps asking; the tool refuses past it too) has it dropped, and its timetable is the net. Wake runs, like answer runs, don't count against `max_runs_per_day` and are not in «Hecho sin ti».
3. `esperar` on GitHub runs; the first event, because the Releaser needs it. **Built by polling** (agente desarrollo, 2026-12-13): `esperar` also takes `repo` (one of the agent's own, `agents.repos`) and `ejecucion` (the Actions run's id), kept beside the time in `agents.wake_repo`, `wake_run`; the time becomes the latest it waits. Each tick, `startWaited` asks GitHub how each watched run ended (`runConclusion` in `githubApp.ts`, a token that may only read that repo's Actions, through the organisation's App installation, as the CI hold does) once the agent has no run going, and starts it as soon as the run completed, with the conclusion before its note; at the time it starts anyway, saying it did not see the run end. A run that cannot be read is tried again next tick. The webhook (`workflow_run` completed) is not used: it needs the App «Ghostaff Registro» to subscribe to that event and an engine route for App events, both a founder's to set up; a minute's poll per watched wait is the cost meanwhile.
4. The Releaser moves to our runner (`agents-run-ci.md`) using 1–3, with its timetable every few hours as the net. Until then it runs on `ghostaff-ai/agents` every 15 minutes (ghostaff-ai/agents, `releaser.yaml`, 2026-12-12).
5. A system of the company's own sends an event. **Built** (2026-12-15, for Órdago's player reports, [ordago-notices-off-telegram.md](ordago-notices-off-telegram.md)): `POST /events` with an owner's key scoped `wake:<agent>`, kept in `outside_events`; the tick starts a run with what waits (`agent_runs.origin = 'event'`), and people get what no run looked at.
6. Other events as agents need them: mail, Apple, a tray item answered.

## Open

- The tick looks at the 50 oldest answers waiting: an agent held for long (its CI) with more than that waiting would hold back every other agent's. Page past held agents if it ever happens.
- Whether an answer run shows in «Hecho sin ti» (`listDoneWithoutYou`): today it does not, as a person's own runs do not; its last message reaches the chats as a timetable run's does.

- Whether `esperar` is a tool of every agent or granted like the others. Today every agent on our runner has it (step 2): it changes nothing outside Ghostaff and has its own day's cap.
- A run in a person's thread (theirs, a routine's, a delegated one) has no `esperar` today: a wake run reports to every chat with the agent, and the thread may be private. To give it one, the wait would keep its thread and the wake would answer there.
- The tick looks at the 50 soonest waits due, as with answers: more than that held by running agents or their CI would hold back the rest. Likewise at the 50 watched runs whose waits end soonest: past that, a later one's run is seen only once it moves up, or at its time.
- A watched run that can never be read (the repo left the installation) is asked for and logged every minute until its time, two GitHub calls each (a token, the run). Drop the run from the wait on a lasting 404 if that ever shows in the logs.
- Whether several waits at once are allowed (first that fires wakes it, the rest stay). Today a run and a time share one wait: the run, with the time as its latest.
- The App's `workflow_run` webhook instead of the poll (step 3): fewer calls to GitHub and no minute's delay. Needs the App to subscribe to the event (a founder, in GitHub's App settings) and an engine route verifying its signature; worth it when watched waits are many.
- How a wait shows in the app: probably in the agent's tag in Equipo («esperando: la CI»), which `team-board.md` already has a place for.
