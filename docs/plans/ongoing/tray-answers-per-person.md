# Trays where each person answers for themselves

**Priority:** high — blocks Órdago's «Novedades» tray (`ordago-app/ordago-apps` `docs/plans/ready/novedades-visuales.md`)

**Next:** once on beta, confirm the migration read-only (`scripts/db-admin.sh beta GET`), then Jaime and Álvaro each answer one Novedades card on a phone with this build — each sees only what waits for them.

## Why

Today a tray item has one answer (`tray_items.answer`, `answered_by`, …): the first person who answers hides it
for the whole organisation. That fits a queue of work («Al embudo» / «Descartar»): it needs doing once. It does
not fit things **every** person should see — Órdago's founders each want to see every new screen the other (and
they themselves) shipped, and mark it seen on their own phone (Jaime, 2026-12-18). Two copies of the tray, one
per person, were rejected: each person would see the other's queue and every card twice.

Any Ghostaff team has the same need: a notice everyone must read, something two people each review.

## Goal

A tray can declare that **each person answers for themselves**. Then:

- an item disappears only for the person who answered it, and keeps showing to everyone else who hasn't;
- every person's answer reaches the agent's file, signed, so the agent knows who has seen what;
- the agent, not Ghostaff, decides when an item leaves the tray (it removes it from the file).

## Non-goals

- Addressing an item to a chosen person. Everyone who sees the tray sees the item until they answer.
- Changing how ordinary trays behave. Without the flag, nothing changes.

## Shape (to be settled by the builder against `sede-and-trays`)

- **The file**: a tray-level `cada_uno: true` (`packages/shared/src/record/trays.ts`). With it, an item's answers
  are `respuestas:` — a list of `{accion, nota?, por, fecha}`, one per person — instead of a single `respuesta`.
  An item with `respuestas` is still shown to whoever isn't in that list.
- **The database**: per-person answers can't live in `tray_items`' single answer columns. A table of answers per
  `(tray_item, user)` is the likely shape; `tray_items_waiting` and the Decisiones count must become per person.
- **Write-back**: each person's answer is written into `respuestas` in a commit of its own, as today; the agent's
  script carries it to its source and rewrites the file keeping the item (`business` AGENTS.md § Trays).
- **The app**: no visible change beyond the item staying for others; a person's count of waiting items counts
  only what they haven't answered.

## Open for the builder

- Who «everyone» is when deciding nothing (a person who joins later sees old items: fine?).
- Whether taking back an answer works as today, per person.
