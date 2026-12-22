# Every agent answers in chat, and reads the record without cloning it

**Priority:** high — Jaime (2026-12-01): «por mucho que tengan rutinas, los agentes por defecto tendrían que tener un modo chat». A question to any of Órdago's agents takes more than a minute today.
**Gate:** blocked:the move of Órdago's «Indicaciones» and «Aprendizajes» to memoria/agentes/<slug>/ (Álvaro approved it, 2026-12-10) cannot be one commit in ordago-app/business: agentes/<slug>/README.md is still read by the panel (ordago-apps `apps/ordago-panel/lib/sede.ts:214` via `leerFicha`, asserted in `lib/sede.contrato.test.ts`), named in the legacy yamls of ghostaff-ai/agents, guarded by business `scripts/memoria-agentes.py` (pre-commit), and defined as README sections in business AGENTS.md, which also allows no pull requests
**Next:** a small cross-repo plan for the move, in order: the panel reads the ficha and Indicaciones from memoria/agentes/<slug>/ (ordago-apps); the yamls drop the README paths (ghostaff-ai/agents, legacy); memoria-agentes.py guards memoria/agentes/*/indicaciones.md; business AGENTS.md is rewritten with the move, straight to main as that repo requires; then a founder runs the four beta checks and this plan retires. PR 3 landed in #217 and PR 4 in #226 (8a61d4b, 2026-12-09, on beta)

**Goal:** Every agent answers a message in seconds, from a chat turn that reads the organisation's record (its files, its memory and its own instructions) out of a copy in Postgres. Only work the chat cannot do (bash, BigQuery, a secret, a push, a repo's code) starts its container, and that run answers in the same chat. This is [direccion-main-agent.md](../../decisions/direccion-main-agent.md) decision 3, «one head, two hands», extended from Dirección to every agent, with the record readable from chat.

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

Jaime, on the same day: «hay que ir de todas formas siempre a la solución final a largo plazo». Every decision below is the end state, not a step towards it; decisions 4 and 6 were first taken as «for now» and are rewritten that way.


1. **Every agent has a chat hand by default**, whatever its `runner`. A message is answered by a chat turn. The agent's routines still run on the runner. Today only the main agent does this (direccion-main-agent.md decision 3). Every other `runner = 'ghostaff'` agent goes straight to `askRunner` (`chat.ts`, the `who.runner === 'ghostaff'` branch).
2. **The chat turn reads the record from a copy in Postgres, not from a clone (option b).** The record stays the master. The engine keeps a copy of its text files, as it already does for `memoria/` (the `memories` projection) and `AGENTS.md` (`agents.task`). The chat turn gets tools to list, read and search it.
   - *Rejected, (a) a warm machine per organisation with the record cloned:* answers in about 10 s, but it is a machine always on per organisation, plus isolation and lifecycle to keep. Each customer would cost money while idle.
   - *Rejected, clone in every chat turn:* «clone always» means «container always». The clone is ~5 s, but the container it needs is the 15–30 s.
3. **The chat hand answers with the agent's own model** (its `model`, the one its runs use), not the engine's chat model (`CHAT_MODEL`, Opus 5.5 at effort `low`). One head in chat and on the runner, so it judges when to go deep as its runs would. Finanzas and Correo answer on Sonnet, the rest on Opus. An agent with no `model` (every chat agent) keeps `CHAT_MODEL`. [model-routing.md](../ongoing/model-routing.md) may later pick per task; this sets only the starting point.
4. **One memory per agent, the same for both hands.** The agent's memory is `memoria/agentes/<slug>/`, as [agent-memory.md](agent-memory.md) decided. Órdago's agents never moved there: their «Indicaciones» and «Aprendizajes» are still in `agentes/<a>/README.md` (11 of them), and `business` has no `memoria/`. This plan does that move, as agent-memory.md says. «Indicaciones» and «Aprendizajes» become notes in `memoria/agentes/<slug>/`. What the README says about how the agent works goes into its `AGENTS.md`, and the README goes. Its `bitacora.yaml` and scripts stay in `agentes/<slug>/` as its work, read with the tools. From then on:
   - **Both hands read it in the prompt.** The chat hand already does (`ownMemoryLines`). The runner's spec gets the same lines, with the company memory, from the copy. Today a run gets neither, so a run does not see what Dirección filed.
   - **Both hands write it.** The chat hand writes with `memory_create` / `memory_str_replace`. A run writes files under `memoria/agentes/<slug>/` in its clone and pushes; its `AGENTS.md` says so. On Forgejo the record's pre-receive hook lets an agent write only its own folder (record-store.md); on GitHub nothing checks paths, as today, until Órdago's record moves ([ordago-record-flip.md](ordago-record-flip.md)).
5. **Up to 1 MB of text per file is copied.** That covers every text file Órdago has today (the largest, `marketing/datos/organico.yaml`, is 263 KB). A bigger one is listed with its size and no content; reading it means going deep.
6. **Every push is seen at once.** The record's host calls the engine on each push (a GitHub webhook for a record on GitHub, Forgejo's push webhook for ours), and the engine syncs that organisation. An agent's push is also covered by its report. The 5-minute tick stays only to catch up after a missed call.
7. **One copy of the record.** `record_files` is the engine's only copy of the record. `memories` folds into it: memory is the rows under `memoria/`, and the memory's rules (1,000 files and 10 kB per file in each store, who may write where) stay rules on writing, not a second table.

## Design

### The record's copy (`record_files`)

- A new table, beside `memories`: `(org_id, path, content, sha, size, updated_at)`. It holds **text files only**: no NUL byte in the first 8 KB, and valid UTF-8. A binary is listed with its path and size but has no content.
- **Up to 1 MB of content per file** (decision 5). Órdago's largest text files are `marketing/datos/organico.yaml` (263 KB), `organizadores.yaml` (161 KB) and `historia.md` (109 KB). 373 of its 489 text files are ≤ 10 KB.
- **Who fills it:** `syncOrg` (`recordSync.ts`), **incrementally by blob sha**. It reads the tree, fetches only blobs whose sha changed, deletes paths that are gone and keeps the head it synced. A sync with nothing changed is one tree call.
- **When:** on every push, through the host's webhook (decision 6); after every run's report (now after the answer, #172); after a memory write, which upserts its own file; and on the 5-minute tick as a backstop. A person's push by git is seen within 5 minutes (decision 6).
- **It replaces `memories`** (decision 7). The prompt's memory lines, `search_memories`, the memory tools and the app's memory screens read the rows under `memoria/`. `updated_by` (who changed a file last, from the commit) moves with them. A migration copies today's rows and drops the table. App builds from before read `memories` straight, so a view of that name over `record_files` keeps their memory screens working until no supported build reads it (AGENTS.md, «Breaking changes»).

### The chat hand's tools (every agent)

Read only, over `record_files` for the agent's organisation:

- `listar_registro(carpeta?)`: paths, sizes and dates under a folder, one level deep, binaries marked.
- `leer_registro(ruta, desde?, hasta?)`: a file's text, cut by lines past a budget, saying where it stopped so the agent can read on.
- `buscar_en_registro(texto, carpeta?)`: lines that match (`ILIKE`, or `pg_trgm` if it needs it), with path and line number, capped.

They read what a run on the runner can read: the whole record. That is no more than an agent sees today, since every run clones it whole. What a person must not see does not go in the record; «Sobre ti» stays in Postgres (agent-memory.md).

### The deep hand (every runner agent)

- `trabajar_a_fondo(encargo)` (`delegation.ts`, `DEEP_TOOL`) is offered to **every agent that can run on our runner** (`runner = 'ghostaff'` or `is_main`), not only the main agent. It launches the agent itself with the brief. The run answers in the same chat as a new message, and the chat stays free meanwhile, as Dirección's does.
- **How it knows which hand to use:** by the tools it has, as direccion-main-agent.md decision 4 says. Reading the record, its memory and the recent runs is chat. Anything else (bash, a script, BigQuery, a secret, a repo other than the record, writing the record) is `trabajar_a_fondo`. «Míralo a fondo» always goes deep.
- **Its model and memory in chat:** its own `model` (decision 3) and its memory in `memoria/agentes/<slug>/` (decision 4), like any agent.
- **Its instructions in chat.** A runner agent's `AGENTS.md` is written for Claude Code in a container («ejecuta `python3 agentes/correo/scripts/…`»). In chat the system prompt says so: these are your instructions for your deep work; here you read and answer, and to do what they say, use `trabajar_a_fondo`.

### Routing (`chat.ts`)

- The `who.runner === 'ghostaff'` branch stops calling `askRunner` and goes to the chat turn (`writeReply`) like any agent, with the deep hand among its tools.
- `ordago_job` is unchanged: no agent is on it any more, and it goes when the legacy road does.
- The deep run's prompt (`composePrompt`) already carries the conversation and the brief, so the run picks up where the chat left off.

### What does not change

- Routines and timetables: on the runner, as now.
- Writing the record from chat: still only memory (`memory_create` / `memory_str_replace`, and only Dirección for `memoria/empresa/`). Anything else goes deep.
- The container's cold start (15–30 s) stays for deep runs. It is out of this plan's scope: once chat answers what it can, measure how often a person waits on a deep run, and plan the cold start from that.

## PRs

- [x] **PR 1, one copy of the record.** Done 2026-12-01, [ghostaff-ai/app#175](https://github.com/ghostaff-ai/app/pull/175). Migration: `record_files` (RLS as `memories`: members read their organisation's rows, only the engine writes), today's `memories` rows copied in, `memories` and `search_memories` replaced. `syncOrg` projects it incrementally on either host (`memoria/` was already projected on GitHub too, since [ghostaff-ai/app#166](https://github.com/ghostaff-ai/app/pull/166)). The memory code (`memory.ts`, the tools, the app's screens) reads and writes through the new table. Tests: a sync with a changed blob, a removed path, a binary, a file over 1 MB; memory reads and writes unchanged from the outside; another organisation's files never read.
- [x] **PR 2, push webhooks.** Done 2026-12-02, [ghostaff-ai/app#174](https://github.com/ghostaff-ai/app/pull/174), with its wiring restored in [ghostaff-ai/app#179](https://github.com/ghostaff-ai/app/pull/179) after a rebase dropped it. `POST /records/push/github` and `/records/push/forgejo` check the host's HMAC against `RECORD_WEBHOOK_SECRET` (one per environment), map the repo to its organisations, ignore non-default branches and deletions, and queue the sync on the Cloud Tasks queue `record-sync`. The task calls `POST /records/sync` as the engine's service account, so the sync runs in its own request on Cloud Run. The tick sets the push hook on every record, on GitHub through the app «Ghostaff Registro» (new permission: Webhooks, read and write) and on Forgejo as admin. The hook URL carries a fingerprint of the secret, so a rotated secret rewrites the hooks, and a hook pointing at another environment is left alone. The 5-minute tick stays as the backstop. Checked on beta: an empty commit to `ordago-app/business` (`31a3bd5`, 01:48:45 UTC) was queued in 3 s and synced in 15 s. Not yet seen: a delivery from Forgejo, whose hooks are set on every record but no push has reached them yet. Also pending: Jaime's personal installation (`jaimerd43/jaime`) has to accept the new permission, and production needs `setup-env.sh prod` before its deploy.
- **PR 3, the chat hand's tools.** `listar_registro`, `leer_registro` and `buscar_en_registro` for every chat agent (Dirección included). The chat writer takes the agent's `model` when it has one. Tests: reading, cutting and searching; nothing outside the organisation.
- **PR 4, every agent answers in chat.** Routing in `chat.ts`. `trabajar_a_fondo` for every runner agent. The system prompt lines for a runner agent in chat. The runner's spec carries the company memory and the agent's own. Tests: a message to a `ghostaff` agent starts a chat turn, not a run; `trabajar_a_fondo` starts its run with the brief; the run's answer lands in the same chat; a run's prompt has both memories.
- **Órdago's record (a commit in `ordago-app/business`, with PR 4).** Each agent's «Indicaciones» and «Aprendizajes» move to `memoria/agentes/<slug>/`, one note each. What its README says about how it works moves into its `AGENTS.md`, and the README goes. Each `AGENTS.md` says to keep what it learns in `memoria/agentes/<slug>/`.
- **Check on the beta:**
  - Ask Finanzas the 1 December question (November's GCP). It answers from `contabilidad/2026.beancount` in seconds, with no execution in `gcloud run jobs executions list`.
  - Ask it something that needs a script (Correo's `leer_correo.py nuevos`). It goes deep and answers in the same chat.
  - Push a change to `business` by hand. The chat sees it within seconds.
  - Tell Dirección something to file, then ask Finanzas about it, in chat and in a run. Both see it.

## Related

- [direccion-main-agent.md](../../decisions/direccion-main-agent.md): «one head, two hands», which this extends.
- [agent-memory.md](agent-memory.md), [agent-context.md](../../decisions/agent-context.md): the memory stores and the projection this copy sits beside.
- [record-store.md](../ongoing/record-store.md): Forgejo per environment, the other host `syncOrg` reads.
- [ordago-agents-in-ghostaff.md](../ongoing/ordago-agents-in-ghostaff.md): how the runner works and why every run clones the record.
