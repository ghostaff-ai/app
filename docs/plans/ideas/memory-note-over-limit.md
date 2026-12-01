# A memory note over the size limit is shown, not dropped

**Priority:** medium — any customer's long document, and Órdago's `business` repo, can vanish from what the agents read without anyone learning it; Jaime's space lost four notes this way on its first tick (2026-12-01)
**Gate:** decision:which option, (a)+(b) from one row as recommended or another (Jaime)
**Next:** Jaime approves the recommendation or picks another option; then resolve the open questions and move this to `ready/`

## Goal

A note in `memoria/empresa/` or `memoria/agentes/<slug>/` that is longer than `MAX_MEMORY_CHARS` is visible to the person (in the app's memory screen, with how to fix it) and to the agents (in their turn), instead of being left out with only a log line.

## Context

On 2026-12-01 Jaime's personal repo became his space's record ([jaime-record-on-github.md](../ongoing/jaime-record-on-github.md)). The first tick projected 43 of 47 notes: `perfil.md` (15 000 characters), `wearable.md`, `trabajo/candidaturas.md` and `trabajo/radar.md` were over 10 240 and were left out. Jaime split them in his repo, but the product gap stays.

What the code does today (`projectPlace`, `apps/engine/src/memory.ts`):

1. **Silent to everyone who matters.** A file over `MAX_MEMORY_CHARS` (`packages/shared/src/memory.ts`, 10 240; also the check on `memories.content` in `20261127900000_memories.sql`) is skipped with one line in the tick's summary: `memory: perfil.md over 10240 characters, not read`. The summary only reaches the engine's logs. The app's list doesn't show the note, Dirección's prompt doesn't name it, `memory_view` and `memory_search` don't find it, and nobody tells the person how to fix it.
2. **Read again every tick.** No row keeps the skipped file's blob, so `known.get(path) === sha` never holds: every five minutes the tick downloads the blob from GitHub or Forgejo again and logs the same line again.
3. **A note that grows past the limit is forgotten.** If it was in the projection before, it is in `known` but not in `keep`, so it goes to `gone` and `forgetMemory` deletes its row. Dirección loses a note it read yesterday, and the app's list loses it, with no word to anyone. The record still has it.
4. **Same for each agent's own store**: `projectMemory` runs `projectPlace` over `memoria/agentes/<slug>/` too.

Who can write such a file: not Dirección in the chat (`memory_create` and `memory_str_replace` refuse past the limit, «resúmelo o pártelo en varios ficheros»). Only what writes the record outside the chat's tools: a person on a GitHub-hosted record (Jaime from Claude Code, Órdago's team in `business`), a runner agent (Claude Code in a run), an import.

Why the limit exists: [agent-memory.md](../ready/agent-memory.md) decision 6 (Jaime, 2026-11-24): 10 kB per note, smaller than Managed Agents' 100 kB, «because these are read and corrected on a phone and a chat turn pays for what it reads». The prompt budget is a separate mechanism already: `companyMemoryLines` and `ownMemoryLines` inline files whole while they fit `COMPANY_MEMORY_BUDGET` / `OWN_MEMORY_BUDGET` (24 000 characters each) and list the rest by path and first line; `memory_view` clips its output at `TOOL_OUTPUT_LIMIT` (12 000).

## Options

### (a) Record over-limit notes in the projection and show them in the app

The projection keeps a row for the over-limit file, marked as too long, and the app's memory list shows it with «Demasiado larga para leerla: pártela». Opening it says how to fix it.

- For: the person learns it exists and what to do, where they already look. Fixes 2 (the row keeps the blob's sha, so the tick skips it until it changes) and 3 (the row stays instead of being forgotten).
- Against: alone, Dirección still answers as if the note didn't exist; the person only learns when they open the memory screen, which is not every day.
- Cost: a migration (one nullable column), the projection, two service queries, `MemoryList` and the note screen.

### (b) Tell Dirección in its turn which notes exist but were not read

`companyMemoryLines` (and `ownMemoryLines`) add a short block: «Estas notas están en el registro pero son demasiado largas y no las has leído: …», so the agent can say so when a question touches them, and tell the person how to fix it.

- For: the agent that answers stops answering from a silent gap; the person hears it in the conversation, at the moment it matters.
- Against: alone, it needs a source of truth for "which notes were skipped". Without a row (a), the turn would have to list the record's tree on every turn (a host round trip per turn, against the design of reading the projection only). Reading them "with the view tool" doesn't work today: `memory_view` reads the projection, and even reading from the record it would clip a 15 000-character file at 12 000.
- Cost: small once (a) exists: a few lines in `memory.ts` and its test.

### (c) Raise or remove the limit for the projection, keep the prompt budget

Raise `memories.content`'s check (say to Managed Agents' 100 kB) or drop it, keep `MAX_MEMORY_CHARS` for the chat's writes, and let the 24 000 budget decide what is inlined.

- For: Jaime's four notes would have been read as they were; no new UI.
- Against:
  - It moves the cliff, it doesn't remove it: a file past any limit is still dropped silently unless (a) or (b) exists. Removing the limit entirely means a 1 MB file rendered on a phone and copied into every search.
  - Two limits (projection vs. writes) that a reader of the code has to keep apart.
  - A big note is read badly anyway: `memory_view` cuts it at 12 000 («…(recortado)»), so Dirección would need paging in the tool; inlined, one 15 000-character note takes 62 % of the turn's 24 000 budget and pushes the most recent others into the index (inlining goes latest-changed first).
  - It reverses Jaime's decision 6, which needs his OK.

### (d) Prevent it at the source (a complement, not an alternative)

Say the limit where the writers outside the chat read: the record's `AGENTS.md` that `recordSeed` writes (`apps/engine/src/recordProvision.ts`) gets a line «ninguna nota de `memoria/` pasa de 10 000 caracteres; si crece, pártela en una carpeta con su nombre», as Jaime's repo now says. Runner agents read it; people on a GitHub record read it. It only reaches new records; existing ones (Ghostaff's, Órdago's `business`) need the line added by hand once.

## Recommendation: (a) and (b) from one row, plus (d); not (c) now

One fact, "this note is in the record but too long to read", stored once in the projection, read by both the app and the turn. That is the same shape `agent_photos` already has for a file that can't be read (`sha` of the bad blob, `error`, the last good blocks kept).

**The row.** `memories` gets `too_long integer` (the file's length in the record when it is over the limit; null when the row's content is the file's), with `check (too_long is null or too_long > 10240)`. For such a row:

- `sha` is the record's blob (the too-long one), so the tick reads it again only when it changes;
- `content` is the last version that fitted, when there was one (the note grew past the limit), or `''` when it never fitted; `updated_at` and `updated_by` stay those of that version;
- the `content` check stays at 10 240: the limit itself doesn't change.

**The projection** (`projectPlace`): an over-limit file saves `{ path, sha, too_long }` keeping the old content, instead of `continue`; a file that comes back under the limit clears `too_long` as today's save does. The summary line stays, now only when the blob changes.

**The turn** (`companyMemoryLines`, `ownMemoryLines`): too-long rows are never inlined. They are listed in their own block after the index, always (not cut by `COMPANY_MEMORY_FILES`), with their length and how to fix: «Están en el registro pero pasan de 10 240 caracteres, así que no las has leído (o lees una versión anterior): … Si te preguntan por ellas, dilo y pide que las partan en notas más cortas.» `memory_view` on one returns the last good version with that header, or says it has none.

**The app** (`listMemories`, `readMemory` and their agent twins select `too_long`; `MemoryList`, `MemoryNoteView`):

- the row's subtitle reads «Demasiado larga para leerla: pártela» in the warning tone, instead of the date;
- the note screen shows a `Notice` above the content: what happened (`perfil.md` tiene 15 000 caracteres y el máximo es 10 240, así que los agentes no la leen), and how to fix it, by host: on a GitHub record, «Pártela en notas más cortas en una carpeta con su nombre» with a link to the file on GitHub; on our record store, «Pídele a Dirección que la parta» once she can (open question 2);
- below it, the last good version if any, marked as such.

**Old app builds** keep working: the column is additive and they don't select it; a note that never fitted shows to them as an empty note, which is tolerable. No `Breaking-Client`.

**Not (c) now**: whatever the limit, (a) and (b) are needed for the file past it, and with them the limit stops being silent. Revisit when the `too_long` rows show real customers' notes hitting it often; that is a query, not a guess.

## Tasks

PR 1, engine and database:

1. [ ] Migration (a version after `develop`'s newest): `memories.too_long integer` with its check; pgTAP: a member reads `too_long` of their organisation's row and not another's (the existing policy covers it; the test proves it).
2. [ ] `MemoryStore`: `saveMemory` takes `tooLong` and, when set, keeps the existing `content`, `updated_at` and `updated_by` (one statement, an `on conflict … do update` that touches only `sha` and `too_long`); `latestMemory` excludes too-long rows; a new `tooLongMemory(orgId, place)` lists them. `*.db.test.ts` against the local Postgres.
3. [ ] `projectPlace`: save the row instead of skipping; stop forgetting a note that grew past the limit. Tests in `memory.test.ts`: a new over-limit file gets a row with `content ''`; a note that grows keeps its old content and gets `too_long`; a note that shrinks clears it; the blob is not read again while its sha stays.
4. [ ] `companyMemoryLines` and `ownMemoryLines` take the too-long rows and list them in their own block; `chat.ts` reads them with `tooLongMemory`. `memory_view` on a too-long path says so. Tests on the lines and the tool.

PR 2, app:

5. [ ] `MemoryNote.tooLong` in `@ghostaff/shared/services` (four functions); `MemoryList` subtitle and `MemoryNoteView` notice; the GitHub link if open question 3 allows it. Jest tests for both states.

PR 3, prevention:

6. [ ] `recordSeed`'s `AGENTS.md` gets the limit line (d); add it by hand to Ghostaff's record and propose it to Órdago's `business` `AGENTS.md`.

Check on beta: push a 12 000-character note to `jaimerd43/jaime` `memoria/empresa/`; after a tick the app lists it as too long, Dirección says it can't read it when asked about it, and the engine's logs carry its line once, not every tick.

## Open questions

1. **Last good version or nothing?** My pick is to keep the last version that fitted (as `agent_photos` keeps the last good blocks), clearly marked, so a note that grew doesn't disappear from what Dirección knows. The other way is to empty it: simpler, but Dirección loses what it knew.
2. **Who splits it on our record store?** On a GitHub record the person can. On ours, people have no door ([record-store.md](../ongoing/record-store.md)), and Dirección can't today: `memory_view` reads the projection and clips at 12 000, and there is no tool to rewrite or delete a whole file. A second step could give `memory_view` a range read from the record for too-long notes and add a whole-file rewrite, so Dirección splits it when asked. Worth doing only when a record-store organisation hits it; until then the notice on our store says which agent's folder it is in.
3. **The GitHub link needs `record_host` and `record_repo` in the app.** Check, at `ready/` → `ongoing/`, whether members can read them through `organizations`' policy; if not, show the path without a link rather than widen what members read.
4. **A store past `MAX_MEMORY_FILES` (1 000)** has the same silent drop («only the first 1000 read»). Same treatment, or its own card? My pick: its own card; nobody is near it.

## Out of scope

- Changing `MAX_MEMORY_CHARS` or the `memories.content` check: Jaime's decision 6, not changed without his OK (option (c) above).
- Splitting notes automatically (by headings) in the projection: the record is the master, and the split belongs to whoever owns the note.
