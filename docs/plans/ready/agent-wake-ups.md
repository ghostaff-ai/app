# An agent wakes when what it waits for happens, not only on the clock

**Priority:** high — every step of Órdago's 0.50.0 ended in a wait the Releaser slept through for up to an hour (2026-12-12); any agent that waits on the outside world pays the same
**Gate:** none
**Next:** wake an agent when a person answers one of its decisions: on the answer's write, queue a run with origin `answer` for the agent that asked, with the decision in its prompt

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

1. Decision answers wake the agent (small: the answer is already written by the engine).
2. `esperar` with a time.
3. `esperar` on GitHub runs, through the App's webhook (`workflow_run` completed); the first event, because the Releaser needs it.
4. The Releaser moves to our runner (`agents-run-ci.md`) using 1–3, with its timetable every few hours as the net. Until then it runs on `ghostaff-ai/agents` every 15 minutes (ghostaff-ai/agents, `releaser.yaml`, 2026-12-12).
5. Other events as agents need them: mail, Apple, a tray item answered.

## Open

- Whether `esperar` is a tool of every agent or granted like the others.
- Whether several waits at once are allowed (first that fires wakes it, the rest stay).
- How a wait shows in the app: probably in the agent's tag in Equipo («esperando: la CI»), which `team-board.md` already has a place for.
