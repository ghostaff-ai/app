# Quiet hours for notifications

**Priority:** low — the phone's own Do Not Disturb covers it today
**Gate:** none; either founder picks it up when someone asks for it
**Next:** let a person choose their own quiet hours in «Notificaciones»; until then the hold is fixed. *Done (2026-12-13, [agent-pings.md](../ongoing/agent-pings.md)):* a «Te necesita», a decision due within a day and three failures in a row are **held** between 23:00 and the person's summary hour (`push_outbox.send_after`, `push_hold_until`); a reply to what the person asked still goes at once

## Why it waits (Álvaro, 2026-12-10)

When Álvaro asked for notifications he can switch per space and per agent ([decision-notifications.md](../../decisions/decision-notifications.md#settings-álvaro-2026-12-10)), quiet hours were offered and left for later: a reply follows something the person asked, the daily summary already comes at their chosen hour, and every phone has Do Not Disturb.

## What it would take

- `push_preferences.quiet_from` / `quiet_until` (local hours, in the phone's time zone from `device_tokens`).
- The choice that matters: **drop** a push that lands in quiet hours (simple; `wants_push` checks the hour) or **hold** it until they end (`claim_pushes` skips it until then, and the hour-old `stale` rule has to make room for it). Holding is what a person expects of «no me molestes por la noche».
- A row in «Notificaciones» under the summary's hour, and the same field in Secretaría's `settings_notifications` (AGENTS.md rule 6).
