# A tray can ask each person for their own answer

**Summary:** A tray with `cada_uno: true` keeps an item for whoever has not answered it; the agent, not Ghostaff, decides when an item leaves the tray.
**Binds:** packages/shared/src/record/trays.ts, apps/engine/src/trays.ts

**Context.** Órdago's founders each want to see every new screen and mark it seen on their own phone (Jaime, 2026-12-18). A tray's first answer hid the item for everyone.

## Decision

- **Taking an answer back is each person's own**, while the agent doesn't have it. Whoever joins later sees every item still in the tray.
- **The tray's file says it**: `cada_uno: true`. An item's answers are then `respuestas:`, a list signed by each person, instead of one `respuesta`. Without the flag nothing changes.
- **Everyone who sees the tray sees the item until they answer it**, and each person's count is their own.
- **The agent removes the item from the file** when it is done with it; Ghostaff never does.

**Rejected:** two copies of the tray, one per person: each would see the other's queue, and every card twice. Addressing an item to a chosen person.

**Seen on the beta (2026-12-22):** Jaime has answered 23 cards of «novedades», each written back signed; its 29 items still have no answer of their own, so they go on waiting for Álvaro. The pgTAP tests prove that each person sees only what waits for them.
