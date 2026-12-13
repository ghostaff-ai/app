# A memory note over the size limit: read from the copy, and the record asks for short notes

**Summary:** Notes over MAX_MEMORY_CHARS are still read from the record copy; the limit binds only chat writes, and the record seed asks for short notes.
**Binds:** packages/shared/src/memory.ts, apps/engine/src/recordProvision.ts

**Context.** On 2026-12-01 the first tick of Jaime's space (record `jaimerd43/jaime`) projected 43 of 47 notes. `perfil.md` (15 000 characters), `wearable.md`, `trabajo/candidaturas.md` and `trabajo/radar.md` were longer than `MAX_MEMORY_CHARS` (10 240), so `projectPlace` left them out of `memories`. Nobody heard about it: the app didn't list them, Dirección's turn didn't name them, the tick fetched each blob again every five minutes, and a note that grew past the limit was forgotten. That limit is decision 6 of [agent-memory.md](../plans/ongoing/agent-memory.md) (Jaime, 2026-11-24): 10 kB per note, «because these are read and corrected on a phone and a chat turn pays for what it reads».

The fix Jaime approved that day («OK a la recomendación») was [ghostaff-ai/app#178](https://github.com/ghostaff-ai/app/pull/178). It added a `too_long` column to `memories`, kept a marked row (the last version that fitted), listed those rows in the turn and in the app with «Demasiado larga para leerla: pártela», and put a limit line in the record's seed `AGENTS.md`.

**What changed it.** [ghostaff-ai/app#175](https://github.com/ghostaff-ai/app/pull/175) landed first (2026-12-01, «one copy of the record»). Memory moved into `record_files`, a copy of every file at the record's head, and `memories` became a view for old app builds. Every text file of up to 1 MB is kept. So a note that git brings in over 10 kB is no longer dropped: the app lists it, the turn reads it (whole within the prompt budget, otherwise in the index), and `memory_view` clips it at `TOOL_OUTPUT_LIMIT` (12 000). That removes all four problems above. #178 no longer applied, and rebasing it would have brought back the 10 kB cliff that #175 removed on purpose.

**Decision (Jaime, 2026-12-02).**
- #178 is closed unmerged. Its branch `feat/memory-too-long` remains for reference.
- Of #178, only the seed line lands: the `AGENTS.md` that `recordSeed` writes (`apps/engine/src/recordProvision.ts`) asks for notes of at most `MAX_MEMORY_CHARS`. It explains that a longer one can't be edited from the chat and may be read clipped, and how to split it (`perfil.md` and `perfil/`).
- `MAX_MEMORY_CHARS` stays the limit for writes from the chat (`memory_create`, `memory_str_replace`). Reading is bounded by the copy (1 MB), the prompt budgets (`COMPANY_MEMORY_BUDGET`, `OWN_MEMORY_BUDGET`) and the tool's clip.

**Rejected.**
- Porting #178 onto `record_files` with a `too_long` mark. It would hide notes that are read today, and it would add a second notion of «too long» next to the copy's 1 MB.
- Raising `MAX_MEMORY_CHARS`. Writes from the chat keep decision 6.

**Known gaps (no card until someone hits one).**
- A `.md` in `memoria/` over 1 MB, or one that isn't valid UTF-8, has `content` null in `record_files`. It leaves the memory's lists silently.
- A note longer than 12 000 characters is read clipped by `memory_view`, with no paging.
- The seed line only reaches new records. Of the records that existed on beta: Órdago's `business` got it by hand (`ordago-app/business@c604a78`, 2026-12-02), and Jaime's `jaimerd43/jaime` already caps a note at 9 000. The three on our record store (Cultuvilla, panaderia ana, pepe) are left without it (Jaime, 2026-12-02): they are only reached through the VPC, and production's records are born with the line.

**Revisit when.** Someone hits one of the gaps, or Dirección needs to split a long note itself on our record store.
