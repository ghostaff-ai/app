# A nightly check on how the agents are doing

**Priority:** medium — while Ghostaff's only users are its founders, what loses value is agents failing or idling, not how people use the app
**Gate:** decision:who does it (Dirección or Desarrollo as a short nightly task, or a plain report the engine writes) and where the result lands (a decision card, the General chat, a file in the record)
**Next:** a founder picks the shape; then write it for organisation Ghostaff first, as any customer would get it

## Why (Álvaro, 2026-12-10)

Ghostaff's own Producto was put off until the first outside customers ([usage-data.md](../ongoing/usage-data.md)):
with two users, usage analysis says little. What does cost us now is unnoticed agent trouble, as the four Desarrollo
runs of 2026-12-08 that failed for lack of a Claude connection, seen only the next day.

## What it would look at, each night, per organisation

- Runs that failed or were cut off, with their reason (`agent_runs`), and agents that ran nothing on their timetable.
- Runs far longer than that agent's usual, and fill runs that found nothing.
- Each Claude subscription's use against its weekly window (`connections.limits`), and when one will run out.
- The engine's errors of the day (`engine.*.error` lines in Cloud Logging).

## Shape

Pattern, not a new agent: «Ghostaff uses Ghostaff», so it is a product feature any organisation can switch on, not a
script for us. Most of it is already in `daily_counts` (runs, run minutes) and `agent_runs`; what is missing is the
failure reasons per day and the alert when something needs a person.
