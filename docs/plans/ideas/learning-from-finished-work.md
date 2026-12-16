# Learning from finished work: a person's correction becomes a lesson the agent keeps

**Priority:** medium — a correction the agent fails to note is made again by the same person; agents already note many on their own, so this is the net under that
**Gate:** decision:the four questions in «For a founder»
**Next:** answer those four, then build slice 1 (answers that carry a person's words)

**Goal:** when a person corrects an agent, the agent does it right next time without being told again, on any AI maker, and nobody outside the organisation can teach it anything. It is step 5 of [own-harness.md](../ongoing/own-harness.md).

## What exists (read at `eb66a165`)

- **Agents already write their own memory, in their own turn.** Chat agents are told to before answering (`OWN_MEMORY_LINES`, `chat.ts`), runs before finishing (`memoryGuide`, `runner.ts`). It lands in `memoria/agentes/<slug>/`, which both read at the next start. No approval; git keeps each version.
- **People see and fix it**: Equipo → agent → «Memoria». Owners correct, forget and restore («Historial»).
- **The pattern for a small turn** is `writeOnce` (`context.ts`): no tools, the organisation's AI accounts in order, spend recorded. The conversation summary and General's daily summary use it.
- **Nothing checks whether a correction was kept**, and nothing separates a lesson from a person from a note the agent took out of a mail.

**Other plans that touch this, and how it fits**

- [agent-context.md](../ongoing/agent-context.md) decision 6 (Jaime) rejected a second call after every reply. This keeps to it: a review happens only after a correction the agent did not note.
- [agent-builder.md](../ongoing/agent-builder.md) decision 5 says day-to-day memory needs no approval. [app-design.md](../ongoing/app-design.md) decision 9 says a correction becomes a rule a person signs. Both stand: **how to do the work** is memory; **what the agent may do** is a rule (`tipo: regla`) or an autonomy level, and a review never writes one.
- Facts about the organisation stay with Dirección ([direccion-files-everything.md](../ongoing/direccion-files-everything.md)); what is private to one person is [sobre-ti.md](sobre-ti.md). A review writes neither.

## The design in one paragraph

The engine spots a correction without a model. Half an hour later, if the agent has written nothing in its memory since, one small turn reads **only that person's own words** and the lessons the agent already has, and answers with one lesson or none. The engine checks it, adds it as one line to `memoria/agentes/<slug>/lecciones.md` in a commit of its own, and the agent says so in its chat.

## Decisions

**1. What triggers a review.** Signals the database already holds, never a model's opinion:

| Signal | Slice |
|---|---|
| An answer to a decision or a tray item that carries the person's words (`answers.note`), yes or no. The app already counts that as a correction | 1 |
| In the agent's own chat: a person stops a reply and writes again, or their message right after a reply matches a short list of correcting phrases («así no», «te dije», «la próxima vez», «siempre», «nunca») | 2 |
| A long job with no correction | 3, only if the numbers ask for it |

**What does not:** a plain OK or no; an answer to an open question (`to_do`) or to a rule (`regla`); an answer taken back; General, a draft's conversation, an agent brought into another's chat; imported messages; what an agent, a routine or an outside event says; `ordago_job` agents, which don't read this memory.

**2. Cap and stop.** Signals wait 30 minutes, until no reply or run of that agent is going; one person's are reviewed together. If any file of the agent's own memory changed after the correction, no review: it noted it itself. At most **3 reviews per agent and 20 per organisation a Madrid day**, held in the database function that claims them, so two ticks cannot pass the cap. After 5 reviews in a row with nothing to keep, that agent rests 7 days. None starts while every AI account is at its limit; a signal older than 3 days is dropped. A turn reads about 5,000 tokens at most and writes a few hundred.

**3. What the turn is given, and how outside text stays out.** The wall is what it never sees, not an instruction to ignore it:

- **Given:** the person's own words (the answer's note; in slice 2 their message and up to five of their own before it that day, 4,000 characters in all), who and when, the decision's `tipo` or the tray's name, yes or no, and the current `lecciones.md`.
- **Never given:** the agent's reply, the decision's question and context, a run's transcript, tool results, files, quotes, forwarded messages, links, or the rest of its memory. Any of them can carry a mail or a web page.
- **Things people pass on look like their own words today**: a share from the phone and a WhatsApp or Instagram message are stored as plain text or a voice note from that person. Slice 2 first adds `messages.passed_on`, set in `deliverToAgent` (`shares.ts`) and by the channels' voice notes (`channels/inbox.ts`); those are never evidence. Slice 1 does not need it: a note is written in the answer box.
- **What is left:** a person pasting an outsider's text as their own. Words over 1,500 characters, or with a link or an address, are not evidence. A short paste can still get through; it stays in one agent's memory, signed and visible.

The cost: a correction that makes no sense without the agent's reply («no, la otra») teaches nothing. The agent itself, which saw both, is still told to note it.

**4. What it may write.** The turn has no tools. It answers JSON: no lesson, or a lesson, the literal words it rests on, and the line it replaces, if any. The engine writes only if every check holds, and otherwise writes nothing:

- the quoted words are in that person's evidence, and the replaced line exists;
- one line, 200 characters at most, with no link, address, long number, password or markup.

The prompt asks for a lesson only when the person said how the work should be done from now on, and never about permissions, money limits, secrets, or a person's health or private life. If one about permissions slipped in, autonomy levels still win: the agent is told they rule over its notes and instructions.

**5. One file, `lecciones.md`.** A line reads `- Los informes de ventas, en tres líneas y sin tablas. (Ana, 3 dic 2026)`. One place to look, and a duplicate or a contradiction is found against one short list. `ownMemoryLines` and `runMemoryLines` always put it first and whole; today the oldest files drop to an index once memory passes 24,000 characters. The agent is told a lesson wins over another note of its own, and to fix that note.

**6. Only reviews and people add lines**, so a lesson always has a person behind it. The chat's memory tools may only remove lines there, for «olvídalo». The record's hook refuses a run's push that touches the file, and `memoryGuide` says so. On a record kept on GitHub (Órdago) no hook exists: there it is only an instruction.

**7. Approval, seeing it, undoing it.** No approval card. The agent posts in its own chat: «Me lo apunto para la próxima: informes de ventas en tres líneas y sin tablas. [Ver](…)», at level `informa`, so no phone rings. To undo: an owner opens the note (correct it, or go back a version), or anyone who talks to the agent tells it to forget it. Each lesson is one commit, so going back removes exactly that one. The same correction is never reviewed twice, so a forgotten lesson does not return by itself.

**8. Duplicates and contradictions.** Already there in other words: nothing. It contradicts a line: the new one replaces it and the chat says what it replaced and whose it was.

**9. Size.** 30 lessons at most. When full, a new one must replace or merge a line; otherwise it is not saved, and the chat says once that the list is full.

**10. Private things.** Slice 1 covers only agents every member sees (`agents_every_member_sees`), because other agents can read any agent's memory through the record: a lesson from a restricted agent could surface elsewhere. Restricted agents join once the record respects who may see what (near [least-access-per-agent-run.md](least-access-per-agent-run.md), which does not cover it yet). Logs carry ids, never the lesson or the words.

**11. Failure.** A review never delays or changes a reply. No account could write it, or the answer is not valid JSON: again on the next tick, three tries, then `failed` and logged. The record moved meanwhile: read again and retried once, as any memory write. The commit worked but the chat line did not: the lesson stays and the failure is logged. Memory unreadable: no review, never «empty, go ahead».

**12. Any AI maker.** All of it is in the engine over `writeOnce`, asking for JSON as plain text, with no maker's own feature. `writeOnce` gains the agent's `model`, so an agent given an OpenAI model is reviewed on OpenAI; today it ignores it, which the conversation summary also suffers.

**13. Spend and settings.** Each try is a row in `ai_usage` with a new source, `review`, so its cost can be told apart. No setting at first (rule 6 then asks nothing): one engine variable, `LESSON_REVIEWS`, lists the organisations that have it or says `all`, and turns it off for everyone.

## Long jobs (slice 3): why not yet

A job already ends by writing down what it learnt. Its transcript mixes our work with mails and web pages, and nobody can separate them reliably afterwards. So a job teaches through what a person says about it, which slices 1 and 2 cover. First count, from the record's commits, how many jobs of 40 turns or more leave nothing in memory. If many do, the turn gets only what the engine measured (which tools, how many failed, how it ended) and the request if a person wrote it, and the agent **asks** in its chat with one-tap answers, because no person's words stand behind that lesson.

## Slices

1. **Answers with words**, for Ghostaff and Órdago: decisions 2 to 13 over `answers`. No app change. The smallest: the words are surely a person's, and it needs no phrase list.
2. **Corrections in the chat**: `messages.passed_on`, the phrase list, the stopped reply. Start it if, after two weeks, at least half of slice 1's lessons are still there uncorrected.
3. **Long jobs**, only if the count above says so.

## Files (slice 1)

- `supabase/migrations/<ts>_lesson_reviews.sql`: table `lesson_reviews` (organisation, agent, person, source answer, unique; state; tries; commit; times; ids, never text), row-level security on and no access for members; `queue_lesson_reviews` and `claim_lesson_reviews` (caps, rest, a lease that expires), service role only; `ai_usage.source` also takes `review`.
- `apps/engine/src/lessons.ts` (new): the evidence, the prompt, the checks, the line, `reviewDue` for the tick.
- `apps/engine/src/memory.ts`: its commit-and-copy step shared; `lecciones.md` first and whole; add-line refused in the tools.
- `apps/engine/src/context.ts` and `chat.ts`: `writeOnce` and `recordUse` take the model and the source. `server.ts`: the tick's step, before the pushes. `recordHook.ts` and `runner.ts`: decision 6.
- `packages/shared/src/memory.ts`: the file's name and limits. `services/settings.ts`: both functions `never` (the engine's own queue).
- `docs/architecture.md`, and step 5 of own-harness.md.

## Tests

- **pgTAP**: a member, and another organisation's, can neither read the table nor call the functions.
- **`lessons.db.test.ts`**, real Postgres: each signal queued once; everything under «what does not» not queued; the caps with two claims at once; the rest after five; a dead claim taken again.
- **`lessons.test.ts`**: a decision whose question and context hold a planted instruction never reaches the prompt; an invented quote, a link, two lines or a long text writes nothing; a duplicate, a replacement and a full list; memory changed since means no turn; unreadable memory means no turn; the same result through the Anthropic, OpenAI and Claude Code writers.
- **`memory.test.ts`, `recordHook.test.ts`**: the file comes first and whole past the budget; an agent cannot add to it, by tool or by push.
- **By hand on the beta**: 20 real past answers with notes, reviewed with nothing written; a founder reads the lessons before it is switched on.

## For a founder (how people will feel about it)

1. **Save and tell, or ask first?** Pick: save and tell. Asking turns every correction into one more thing to answer, right after the person already said it.
2. **Say it in the chat, or only in «Memoria»?** Pick: in the chat, one quiet line. People trust what they see, and a wrong lesson is caught at once. The cost is up to three more lines a day.
3. **Put the person's name on the lesson?** Pick: yes. The team knows whom to ask, and the chat already shows who said it. Some may feel singled out; the alternative is the date alone.
4. **Two people contradict each other: the latest wins?** Pick: yes, naming what it replaced. The alternative is that the agent asks the team and changes nothing meanwhile.
