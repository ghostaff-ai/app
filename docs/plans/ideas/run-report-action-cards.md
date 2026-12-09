# A write in a scheduled run becomes a card on the run's report

**Priority:** low — today a scheduled run's writes outside Ghostaff are refused (wearables.md decision 7); this is what would let an owner approve one instead
**Gate:** none; picked up when an agent's scheduled work needs to write outside Ghostaff (send a draft, book a calendar slot) and proposing it in the report is not enough
**Next:** design the run's report message so it can carry cards, then route a refused write to an approval card there

Álvaro, 2026-12-09 (/advance decision 31): scheduled runs get read-only tools now (wearables.md, decision 7); a write outside Ghostaff is refused with a note telling the agent to propose it in its run report. Option (b), an action card on the run report for an owner to approve, is filed here as its own idea.

## The idea

When an agent in a scheduled run calls a tool that writes outside Ghostaff (mail, a calendar, a connected account), the write becomes an approval card on the run's report message, the same card a chat reply's write gets. An owner approves it from the report, and the engine performs it as it does for a chat turn.

## What it needs

- A run report message that carries cards (today it is text only).
- The write held by the engine until an owner answers, after the run has ended, with the run's organisation and agent fixed.
- What happens to a card nobody answers (expiry, or «Más tarde» as in Hoy).
