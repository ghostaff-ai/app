# Every agent answers in chat, and reads the record without cloning it

**Priority:** high. Jaime (2026-12-01): «por mucho que tengan rutinas, los agentes por defecto tendrían que tener un modo chat». A question to any of Órdago's agents takes more than a minute today.
**Gate:** none
**Next:** Jaime answers the open questions below; then PR 1 (the record's copy and the read tools)

**Goal:** Every agent answers a message in seconds, from a chat turn that reads the organisation's record (its files, its memory and its own instructions) out of a copy in Postgres. Only work the chat cannot do (bash, BigQuery, a secret, a push, a repo's code) starts its container, and that run answers in the same chat. This is [direccion-main-agent.md](../ongoing/direccion-main-agent.md) decision 3, «one head, two hands», extended from Dirección to every agent, with the record readable from chat.

## Why: where a minute goes today

Measured on the beta, 2026-12-01 16:35. Jaime asked Finanzas (runner `ghostaff`) about November's GCP spend.

| Step | Time |
|---|---|
| Message → Cloud Run job execution starts and asks for its spec | ~30 s (15–30 s across the runs of 30/11–1/12) |
| Clone of `business` (full; ~16 MB of git, 489 text files, 5.4 MB of text) + git config + Claude Code start | ~6 s |
| Claude reads `agentes/finanzas/AGENTS.md`, greps `contabilidad/`, reads `2026.beancount`, answers | **6 s** |
| `/runs/report` synced the record before posting the answer | 24 s (11–24 s in every report). Fixed by [ghostaff-ai/app#172](https://github.com/ghostaff-ai/app/pull/172) |
| **Total** | **~70 s** |

The 6 s of Claude are fast because the files are already on disk. Everything else is the cost of a fresh container with the record in it. A chat turn with the same files at hand would take about those 6 s.

## Decisions (Jaime, 2026-12-01)

1. **Every agent has a chat hand by default**, whatever its `runner`. A message is answered by a chat turn. The agent's routines still run on the runner. Today only the main agent does this (direccion-main-agent.md decision 3). Every other `runner = 'ghostaff'` agent goes straight to `askRunner` (`chat.ts`, the `who.runner === 'ghostaff'` branch).
2. **The chat turn reads the record from a copy in Postgres, not from a clone (option b).** The record stays the master. The engine keeps a copy of its text files, as it already does for `memoria/` (the `memories` projection) and `AGENTS.md` (`agents.task`). The chat turn gets tools to list, read and search it.
   - *Rejected, (a) a warm machine per organisation with the record cloned:* answers in about 10 s, but it is a machine always on per organisation, plus isolation and lifecycle to keep. Each customer would cost money while idle.
   - *Rejected, clone in every chat turn:* «clone always» means «container always». The clone is ~5 s, but the container it needs is the 15–30 s.

## Design

### The record's copy (`record_files`)

- A new table, beside `memories`: `(org_id, path, content, sha, size, updated_at)`. It holds **text files only**: no NUL byte in the first 8 KB, and valid UTF-8. A binary is listed with its path and size but has no content.
- **Size limit per file** (open question 3): Órdago's largest text files are `marketing/datos/organico.yaml` (263 KB), `organizadores.yaml` (161 KB) and `historia.md` (109 KB). 373 of its 489 text files are ≤ 10 KB.
- **Who fills it:** `syncOrg` (`recordSync.ts`), **incrementally by blob sha**. It reads the tree, fetches only blobs whose sha changed, deletes paths that are gone and keeps the head it synced. A sync with nothing changed is one tree call.
- **When:** as today's sync. After every run's report (now after the answer, #172) and on the 5-minute tick. A memory write already upserts its own file in `memories`, and would upsert it in `record_files` too. A person's push by git is seen within 5 minutes (open question 4).
- `memories` stays as it is. It feeds the prompt; `record_files` feeds the tools. Folding one into the other is for later, once both exist.

### The chat hand's tools (every agent)

Read only, over `record_files` for the agent's organisation:

- `listar_registro(carpeta?)`: paths, sizes and dates under a folder, one level deep, binaries marked.
- `leer_registro(ruta, desde?, hasta?)`: a file's text, cut by lines past a budget, saying where it stopped so the agent can read on.
- `buscar_en_registro(texto, carpeta?)`: lines that match (`ILIKE`, or `pg_trgm` if it needs it), with path and line number, capped.

They read what a run on the runner can read: the whole record. That is no more than an agent sees today, since every run clones it whole. What a person must not see does not go in the record; «Sobre ti» stays in Postgres (agent-memory.md).

### The deep hand (every runner agent)

- `trabajar_a_fondo(encargo)` (`delegation.ts`, `DEEP_TOOL`) is offered to **every agent that can run on our runner** (`runner = 'ghostaff'` or `is_main`), not only the main agent. It launches the agent itself with the brief. The run answers in the same chat as a new message, and the chat stays free meanwhile, as Dirección's does.
- **How it knows which hand to use:** by the tools it has, as direccion-main-agent.md decision 4 says. Reading the record, its memory and the recent runs is chat. Anything else (bash, a script, BigQuery, a secret, a repo other than the record, writing the record) is `trabajar_a_fondo`. «Míralo a fondo» always goes deep.
- **Its instructions in chat.** A runner agent's `AGENTS.md` is written for Claude Code in a container («ejecuta `python3 agentes/correo/scripts/…`»). In chat the system prompt says so: these are your instructions for your deep work; here you read and answer, and to do what they say, use `trabajar_a_fondo`.

### Routing (`chat.ts`)

- The `who.runner === 'ghostaff'` branch stops calling `askRunner` and goes to the chat turn (`writeReply`) like any agent, with the deep hand among its tools.
- `ordago_job` is unchanged: no agent is on it any more, and it goes when the legacy road does.
- The deep run's prompt (`composePrompt`) already carries the conversation and the brief, so the run picks up where the chat left off.

### What does not change

- Routines and timetables: on the runner, as now.
- Writing the record from chat: still only memory (`memory_create` / `memory_str_replace`, and only Dirección for `memoria/empresa/`). Anything else goes deep.
- The container's cold start (15–30 s) stays for deep runs. Cutting it (a smaller image, or a warm pool) is a separate plan if deep runs feel slow once chat answers the rest.

## Open questions (for Jaime)

1. **The model of the chat hand.** It is the organisation's chat model through `writerFor`, as for any chat agent. Is that right for agents whose runner model is Opus (Dirección, Desarrollo)? Or should the chat hand use the agent's own `model`?
2. **Its own memory.** A runner agent keeps notes in its folder (`agentes/<slug>/README.md`, `bitacora.yaml`…), not in `memoria/agentes/<slug>/`. In chat it reads them with the tools, but they do not go in its prompt. Should the chat hand also get its folder's `README.md` in the prompt, or wait for memory to be unified (the «consolidar al compactar» proposal)?
3. **Limit per file in the copy:** 1 MB covers every text file Órdago has today. Is a lower limit, with bigger files listed but not copied, preferred?
4. **Freshness after a person's push:** is up to 5 minutes acceptable? Otherwise a webhook from GitHub and Forgejo triggers the sync on push.

## PRs

- **PR 1, the copy and the tools.** Migration `record_files` (RLS as `memories`: members read their organisation's rows, only the engine writes). `syncOrg` projects it incrementally on either host. The three tools go to every chat agent (Dirección included). Tests: sync with a changed blob, a removed path, a binary, a file over the limit; tools reading, cutting and searching; another organisation's files never read.
- **PR 2, every agent answers in chat.** Routing in `chat.ts`. `trabajar_a_fondo` for every runner agent. The system prompt lines for a runner agent in chat. Tests: a message to a `ghostaff` agent starts a chat turn, not a run; `trabajar_a_fondo` starts its run with the brief; the run's answer lands in the same chat.
- **Check on the beta:** ask Finanzas the 1 December question (November's GCP) and see it answer from `contabilidad/2026.beancount` in seconds, with no execution in `gcloud run jobs executions list`. Then ask it something that needs a script (Correo's `leer_correo.py nuevos`) and see it go deep and answer in the same chat.

## Related

- [direccion-main-agent.md](../ongoing/direccion-main-agent.md): «one head, two hands», which this extends.
- [agent-memory.md](../ready/agent-memory.md), [agent-context.md](../ongoing/agent-context.md): the memory stores and the projection this copy sits beside.
- [record-store.md](../ongoing/record-store.md): Forgejo per environment, the other host `syncOrg` reads.
- [ordago-agents-in-ghostaff.md](../ongoing/ordago-agents-in-ghostaff.md): how the runner works and why every run clones the record.
