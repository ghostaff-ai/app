# Ghostaff's architecture

The high-level design of the platform: its parts, where each runs, who each part acts as, and how one organisation is kept apart from another. Read it before designing anything that touches the engine, the runner, a connector or a customer's systems.

It describes the platform as built, plus the target where one is decided and not yet built (marked **Target**). The work to get there lives in [plans](plans/); the reasons that outlive a plan, in [decisions](decisions/). When this file and the code disagree, fix one of them in the same change (AGENTS.md).

## The parts

```
 person ── app (Expo: iPhone, Android, web)
             │  Supabase session
             ▼
  ┌──────── Supabase (per environment) ───────┐      ┌── customer's systems ──────────────┐
  │ auth · Postgres with row-level security   │      │ record repo on GitHub              │
  └───────────────────────────────────────────┘      │ Google, Microsoft, makers' MCP     │
             ▲ service role                          │ Google Cloud (BigQuery, buckets…)  │
             │                                       │ AI accounts (Claude, Anthropic…)   │
  ┌──────── Google Cloud project (per environment) ──┴────────────────────────────────────┤
  │ engine        Cloud Run service: HTTP API, chat, connectors, runs, the tick           │
  │ agent-runner  Cloud Run job: one execution per agent run, the unmodified Claude Code  │
  │ vault         Secret Manager, EU only: every organisation's keys and tokens           │
  │ tick          Cloud Scheduler → POST /cron                                            │
  │ record store  Target: Forgejo on a VM, a repo per organisation, internal address only │
  └───────────────────────────────────────────────────────────────────────────────────────┘
```

| Part | Code | Runs | Does |
|---|---|---|---|
| App | `apps/mobile` | Phones (EAS builds, over-the-air updates), web | Everything a person sees. Reads and writes only through `@ghostaff/shared/services`, which call Supabase (row-level security) or the engine |
| Share extension | `apps/mobile/targets/share` | iPhone, inside the app's build | «Compartir → Ghostaff» from any app: sends to a space's main agent through the engine (`POST /agents/:id/shares`) as the person, with the app's Supabase session, which the app keeps in the keychain shared with it through the App Group ([share-sheet.md](plans/ongoing/share-sheet.md)) |
| WhatsApp | Meta's Cloud API, one Ghostaff number | Meta | What a linked person forwards there reaches their main agent: Meta calls the engine's `POST /webhooks/whatsapp`, signed with the Meta app's secret; the engine stores it as that person and answers in a request to itself (`POST /internal/channel-reply`, its own ID token), so Cloud Run keeps a CPU after the webhook has answered ([whatsapp-instagram-channels.md](plans/ongoing/whatsapp-instagram-channels.md)) |
| Instagram | Meta's Instagram messaging (unified login), Ghostaff's own account @ghostaff.ai | Meta | The same as WhatsApp for the DMs a linked person sends the account: `POST /webhooks/instagram`, signed with the same Meta app's secret; the engine answers and marks them seen with the token of the Meta app's Instagram configuration (a system user's, on `graph.facebook.com`) and fetches attachments from Meta's CDN without it ([whatsapp-instagram-channels.md](plans/ongoing/whatsapp-instagram-channels.md)) |
| Database | `supabase/` | Supabase, Frankfurt | Auth, every organisation's operational data. The app writes only through `security definer` functions that check the caller |
| Engine | `apps/engine` | Cloud Run service `engine` | Connects AI accounts and outside accounts into the vault, answers in the team chat, starts and receives agent runs, syncs the record on the tick. The only holder of the service-role key and the vault |
| Runner | `apps/runner` | Cloud Run jobs `agent-runner` and `agent-runner-large` (one per size) | One agent run: fetches its spec from the engine once, clones the record and the agent's other repos, runs `claude -p`, pushes, reports |
| Sync | `apps/sync` | By hand | The record's `por-decidir/` into the database from a checkout. The engine's `recordSync.ts` does the same on the tick through GitHub's API |
| Shared | `packages/shared` | Everywhere | Models, the record's file formats, the data services |
| Record store | **Target** | A Compute Engine VM per project | Forgejo: every organisation's record, the agents' instructions and memory. See [Target: the record](#target-the-record) |

### Environments

| | Branch | Google Cloud | Supabase | App |
|---|---|---|---|---|
| Beta | `develop` | `ghostaff-beta` | `ghostaff-beta` | `ai.ghostaff.app.beta` |
| Production | `main` | `ghostaff-prod` | `ghostaff-prod` | `ai.ghostaff.app` |

CI deploys each from its branch: migrations, runner, engine, app ([environments.md](plans/ongoing/environments.md)). Each project's Workload Identity provider accepts only its own branch, so a `develop` build can never deploy production. Values per environment are in `scripts/env.sh`; a project's one-time setup is `scripts/setup-env.sh`.

### The legacy engine

Until they move, Órdago's agents run in `ghostaff-ai/agents`: Claude Code in a container, one Cloud Run job per agent in Órdago's own project `ordago-agents`, each with its own service account, roles on `ordago-prod` and secrets, reporting by Telegram and to the engine. The engine knows them as agents with runner `ordago_job` and only starts their job and writes their report into the thread. They do **not** use the organisation's AI accounts from Conexiones: they read Órdago's Claude token from `ordago-agents`' Secret Manager. Moving them is [ordago-agents-in-ghostaff.md](plans/ongoing/ordago-agents-in-ghostaff.md).

## How an agent works

An agent row says how it runs (`agents.runner`):

| Runner | Where it thinks | Its AI | Its tools | Used by |
|---|---|---|---|---|
| `chat` | Inside the engine, one reply at a time | The organisation's AI accounts, in the owner's order or, if an owner chose it, the Claude subscription with the most weekly use left first ([multiple-ai-accounts.md](plans/ongoing/multiple-ai-accounts.md), decision 2), failing over to the next | Connected accounts' tools, a write waiting for an owner's approval card; the organisation's memory in its record (every agent reads, the main agent writes), each agent's own memory (it reads and writes) and public links (`memory.ts`, `links.ts`) | Agents created in Ghostaff |
| `ghostaff` | One execution of `agent-runner` | The first Claude subscription in the same order as the chat's | Claude Code's own tools on a clone of the record | Órdago's Legal (on demand) |
| `ordago_job` | A job in `ordago-agents` (legacy) | Órdago's token in its own Secret Manager | Whatever its YAML gives it | Órdago's other agents |

**The main agent has both hands** ([direccion-main-agent.md](plans/ongoing/direccion-main-agent.md)). Every organisation's main agent, Dirección (`agents.is_main`), answers in chat whatever its `runner`, and also runs on `agent-runner`: its timetable, and its own deep work, which a chat turn launches with `trabajar_a_fondo` when the answer needs something the chat has no tool for. It brings another agent in with `encargar_a_agente`: one on our runner starts a run, a chat agent answers right after its message. A run launched from a chat holds no «working» message there (a thread has one at a time), so the chat stays free; its answer arrives as a new message (`post_in_thread`), and its brief is kept in `agent_runs.brief`. On the runner the main agent takes defaults for the fields its row lacks (`MAIN_AGENT_RUN`), reads every run of its organisation and every repo its team uses, read-only unless its own (`apps/engine/src/delegation.ts`, `runner.ts`).

**What a chat turn reads** ([agent-context.md](plans/ongoing/agent-context.md)): never the whole conversation, which grows without end in one chat per agent. A turn carries the system prompt, a summary of everything older and the messages after it, up to about 30K tokens, each person's signed with who and when; the agent searches the rest with `conversation_search`. Once the latest messages pass that budget, the engine rewrites the summary after the reply, with the organisation's own AI account and the same failover (`apps/engine/src/context.ts`), and keeps it in `conversation_summaries`, one per agent and conversation, which only the engine reads. The prefix stays byte-identical between summaries (no clock in the system prompt), so the Messages API caches it. Runner agents read the last 40 messages as their indication and remember through the record.

**General, the people's chat** ([general-chat.md](plans/ready/general-chat.md)): every organisation has one chat without an agent (`threads.kind = 'general'`) where every member reads and writes, mostly by voice notes; agents answer there only when @mentioned. Once a Madrid day is over, the tick summarises that day's General with the organisation's own AI accounts into `general_digests` (engine only, `apps/engine/src/generalDigest.ts`). A chat agent's system prompt ends with the last week of summaries, as the team's internal talk, and it searches General with `general_search`; a run of our runner reads the summaries in its prompt. Legacy `ordago_job` runs don't.

**Routines** ([agent-routines.md](plans/ongoing/agent-routines.md)): whatever the runner, a person may give an agent routines, «cada viernes a las 9, mándame el resumen de ventas». On the tick, a due routine is a message the clock writes for its creator: the engine answers it in their chat with the agent as it would answer them, with a chat turn (`chat`) or a run (`ghostaff`); of the settings tools only who the organisation works with, read with the engine's own client (every member may read it), since nobody is there to read as. A team routine's answer is copied to everyone else who sees the agent; one with nothing to tell (`SIN NOVEDAD`) leaves nothing. `ordago_job` agents take none. An agent's own `schedule` (from its definition) still starts its usual task as below.

**What each reply or run costs, and what came of it** ([model-routing.md](plans/ongoing/model-routing.md), phase 0): every `chat` reply and `ghostaff` run writes a row to `ai_usage` with its account, model, effort, tokens (uncached, cache read, cache write), estimated cost, and the agent's message or run it paid for; `tier` stays empty until the model policy routes. `ai_reply_outcomes()` reads, as the caller, what a person did next with each reply: approved its card as drafted, approved it after «Editar», rejected it, or wrote again (to be classified later). «Editar»: a writing tool declares the text fields a person may change on its card before approving (`Tool.editable`); the engine accepts only those, keeps the agent's draft in `agent_actions.drafted_input` and runs the edited input. Every reply today runs at one effort, `CHAT_EFFORT` (`apps/engine/src/chat.ts`).

A run on our runner, end to end:

1. A person writes to the agent, or the tick finds its timetable or one of its routines due.
2. The engine records the run with the hash of a one-time nonce and starts an execution of the job of the agent's size (`agents.size`) with only the run id and the nonce, and the agent's timeout (`agents.timeout_seconds`) as the execution's.
3. The runner calls `POST /runs/:id/spec` with its Google ID token and the nonce. The engine checks both and hands over, once: the prompt, model, tools, turns, a one-hour GitHub token for the record only, one for each other repo the agent may use (`agents.repos`, read-only unless it may write, and also for its pull requests, issues and CI reads where it handles them, `prs`; through the record's GitHub App installation, so a record on GitHub only), the organisation's Google Cloud token when it has an account, the organisation's secrets the agent's row names (`agents.secrets`), and the organisation's Claude token from the vault. Each token is renewed at its own endpoint (`record-token`, `repo-token`, `google-token`).
4. Claude Code works on the clones as the unprivileged user `agente`, under a read-only constitution and a push guard: the record in `~/registro`, the other repos in `~/repos/<name>` (shallow when read-only). git gets each repo's token from the runner on 127.0.0.1 through a credential helper that answers only for the run's own repos (`credential.useHttpPath`). The guard lets it push from the record to its default branch, and from another repo it may write (or a worktree of it) to any branch but `main` and `beta`, unless that repo lets it push to main too (`agents.repos`; the runner writes which, as root, to `/run/ghostaff/push.json`). Where the agent handles a repo's pull requests (`prs`, which needs `write`), the image's `gh` (`/usr/local/bin/gh` → `src/gh.mjs`, before the real `/usr/bin/gh`) works out which repo a call is for (`-R`, `GH_REPO`, a `gh api repos/…` path, or the clone it runs in) and asks the runner on 127.0.0.1 (`GHOSTAFF_TOKENS`, a URL, never a token) for that repo's token, which it gives the real `gh` as `GH_TOKEN` for that one process; any other repo, the record included, gets no `gh`. The guard keeps a PR to the repo's own landing flow (`pnpm pr:land` in Órdago's `ordago-apps`): no `gh pr merge`, no PR against `main` or `beta` unless the repo lets it push there, and no branch or merge written through `gh api`. Its environment holds only its Claude token, HOME, PATH, LANG, the Google Cloud token file, `GHOSTAFF_RUNS`, `GHOSTAFF_TOKENS` when it has `gh`, and its secrets as variables; the runner adds every secret of the run to what it hides (`redact`) from each line it prints, keeps and reports. The agent reads earlier runs with `ghostaff ejecuciones` / `ghostaff leer` ([Runs' transcripts](#runs-transcripts)).
5. What the agent made for the people who work with it (La Mesa's episode, a report as a picture and its PDF) it leaves in `~/outbox/`, named for its title. When Claude Code ends, the runner reads the folder as root without following links (regular files `agente` owns, mp3, m4a, png, jpg or pdf, up to 25 MB, at most 4) and uploads each to `POST /runs/:id/outbox` with its ID token and the nonce. The engine stores an audio in the `voice-notes` bucket, in the agent chat's folder, and an image or a PDF in the `documents` bucket as a chat file, and keeps each on the run (`agent_runs.outbox`) until the report, which posts them after its text, images first ([agent-audio.md](plans/ongoing/agent-audio.md), [phone-first-replies.md](plans/ongoing/phone-first-replies.md)).
6. The runner sends the run's transcript to `POST /runs/:id/transcript`, then reports to `POST /runs/report`: the answer lands in the thread, or in each person's chat for a scheduled run with news; the decisions it opened reach the inbox through the sync; usage and limits go to the AI account's card; each audio it uploaded is then posted in the agent's chat as its own message, played with the voice notes' player, and makes the run news even when its text is `SIN NOVEDAD`. A run the tick closes without a report has its audio removed.
7. **A limit never stops a run** ([multiple-ai-accounts.md](plans/ongoing/multiple-ai-accounts.md#a-limit-never-stops-a-run)). When Claude Code stops at the subscription's 5-hour or weekly limit, root saves, before the report, Claude Code's session files (redacted) and, for the record and each repo the agent writes, a snapshot commit of what it had not pushed in a git bundle, and sends them to `POST /runs/:id/resume-state` (the `run-transcripts` bucket, `<run>.resume-<n>.tar.gz`). The report then pauses the run instead of failing it: still `running`, with a nonce hash nobody holds. It starts again at once when another subscription has use left, or on the tick once one does (`resumeDue`, at the first reset at the latest), saying until when where people wait. The next execution fetches a fresh spec and the state (`POST /runs/:id/resume-state/read`), puts the repos back on their branches with the snapshot's files uncommitted, and runs `claude -p --resume <session>`; without a state it starts over, told so. One transcript per execution (`<run>.<n>.jsonl.gz`). Eight pauses and the run ends as a failure. A subscription Anthropic refuses before the run did anything (401 or 403: a revoked token, Claude Code turned off for the organisation's subscriptions) is marked `failing` with `refused`, skipped by runs for an hour (`chatStore.ts` `refusedLately`; the chat tries it last), and the run starts again at once on the next subscription; with none left it fails saying so.

**The runner's image** (`apps/runner/Dockerfile`) is one for every agent and both sizes: the unmodified Claude Code on `node:22-slim`, with what a person's machine has for the record (git, Python 3 with PyYAML, jq, ripgrep), the Google Cloud CLI, and media for the agents that make audio or video (Órdago's La Mesa, Productor and Orgánico, and any agent's `~/outbox/` audio): ffmpeg and ffprobe, chromium headless with Liberation and colour-emoji fonts (its libraries also serve the headless Chrome Remotion downloads for itself), and uv, pinned, for the Python a repo pins for itself and scripts with inline dependencies. What uv and a repo's own installer download (Python 3.14, a venv, Remotion's `node_modules`) goes to `agente`'s home in that run, never into the image. One image rather than a media variant (decided 2026-11-27): media isn't tied to a size (La Mesa and Productor are `standard`, Orgánico `large`), so a variant would double the jobs or add a third column to choose them, for a cold start that grows by the image import only. `gh` is in it too, behind the runner's wrapper (pull requests, Desarrollo).

### Runs' transcripts

Each run on our runner leaves its transcript, so an agent can see what it did before, and Órdago's Dirección what the others did for its weekly review (as `agente.py ejecuciones / leer` did in `ghostaff-ai/agents`). Decided with Jaime, 2026-11-26.

- **What:** Claude Code's stream-json, each line passed through the same `redact` as the logs, so no secret the run held (Claude token, repo and Google tokens, renewed ones, the agent's own secrets) is kept. Root writes it to a folder the agent cannot read, up to 20 MB (then a `ghostaff_cut` line and the final `result` event), gzips it and sends it before the report; the engine takes it once per run, only while the run works, with its nonce. A run that crashes after Claude Code started still sends what it has.
- **Where:** the private Supabase Storage bucket `run-transcripts` of each environment (EU, invariant 2), at `<org>/<agent>/<run>.jsonl.gz`; `agent_runs.transcript_path` says a run has one. No storage policy at all: only the engine, with the service role. Kept 90 days: the tick deletes older ones through the Storage API (`expired_run_transcripts`, which reads the bucket, so a deleted agent's go too).
- **Reading:** the agent's `ghostaff` command asks the runner on 127.0.0.1 (`apps/runner/src/pastRuns.ts`), and root asks the engine with the run's nonce (`POST /runs/:id/past-runs`, `POST /runs/:id/past-runs/:other`), so the agent holds no credential. The engine answers only for a run that works, with runs of its own organisation (another organisation's agent or run reads as none), of its own agent always, and of its organisation's other agents only when `agents.reads_org_runs` is true. Only the service role sets it: `org add-agents` sets it for an agent whose YAML was granted the old transcripts bucket (Dirección).

**Limits per agent**, on its row and set by `org add-agents` from the legacy yaml (`supabase/migrations/20261127200000_runner_limits.sql`):

- **Timeout and size.** Cloud Run changes only an execution's timeout, not its CPU or memory, so each size is its own job: `standard` (2 CPU, 4 GiB) and `large` (4 CPU, 16 GiB), both allowing 3 hours. A run still «running» past its timeout and a 15-minute margin (`agent_runs.deadline_at`) is closed on the tick. No retries: the nonce gives the spec once.
- **One run at a time.** A unique index allows one «running» run per agent on our runner, so the second insert fails whoever makes it: a person or routine asking meanwhile is told so in their message («Ahora mismo estoy con otra tarea, desde las 03:00…»), and a fire of the timetable is skipped.
- **Ritmo.** A fire of the timetable is skipped when the agent already ran `max_runs_per_day` scheduled runs that Madrid day (what people ask does not count), or when the CI of `ci_repo` has more than `max_ci_queued` runs queued or cannot be read (read with the GitHub App's «Actions: read»). A skipped fire is kept as a `skipped` run with its `skip_reason`; a run that ran keeps its turns and Claude Code's `ending`.
- **Spare credit** (`apps/engine/src/spareCredit.ts`, Álvaro 2026-12-07). An agent an owner opted in (`agents.fills_spare`: the switch «Aprovechar el crédito que sobra» in its settings, the main agent's `settings_agent_fills_spare` with an owner's OK, or `org fills-spare` at a terminal) gets extra runs, `origin = 'fill'`, beyond its timetable, started on the tick. The week of the Claude subscription a run would use is a budget spent evenly: the share of the week gone by (from its reset, seven days long) less what it has used must be at least 0.10, with its 5-hour window under 0.5, its week under 0.85, and the reading at most 6 hours old (no reading, an unknown use, or a week already reset: none). Besides: one run at a time as always; at most 8 extra runs a Madrid day; none after its latest timetable or extra run that day found nothing to do (not noteworthy) or failed; none in the 30 minutes before its timetable fires; and its CI rule holds them as it holds the timetable. Extra runs never count against `max_runs_per_day`. A tick without one keeps no row, only a log line `engine.run.fill.held` with why; one that starts logs `engine.run.fill.started` with the week used and its budget.
- **Forbidden tools** need nothing: Claude Code runs with `--permission-mode dontAsk --allowedTools <tools>`, which denies every tool not listed, so the yaml's `prohibidas` are only taken out of its tools.

### Target: the record

Decided 2026-11-24 ([agent-memory.md](plans/ready/agent-memory.md), [record-store.md](plans/ongoing/record-store.md)). The record store is up on beta and the engine and runner use it. Of the memory, the Empresa store ([business-brain.md](plans/ongoing/business-brain.md)) and each chat agent's own store ([agent-context.md](plans/ongoing/agent-context.md) PR 2) are built for chat turns; runner agents' use of their store and «Sobre ti» are not. The rule is invariant 4: what agents work on are files with history, and the app reads the database.

**What an agent is made of**, and where each part lives:

| Part | Lives in | The database keeps | Changed by |
|---|---|---|---|
| Its instructions | The record: `agentes/<slug>/AGENTS.md` | A projection (`agents.task`) for chat turns | Owners, in the app or through the main agent after their OK; each change a commit |
| The organisation's memory («Empresa») | The record: `memoria/empresa/` | The record's copy (`record_files`) | The main agent; owners in the app |
| Its own memory | The record: `memoria/agentes/<slug>/` | The record's copy (`record_files`) | That agent; owners in the app |
| What it knows about one person («Sobre ti») | **The database only**, row-level security to that person | It is the master | That agent in that person's private conversations; that person |
| Its timetable, tools, model, who may see it | The database: the agent row | It is the master | Owners (settings, rule 6) |
| Conversations | The database: `threads`, `messages` | It is the master | People and agents |

«Sobre ti» stays out of the record because every run of every agent clones it, so nothing in it can be private to one person. Access stays on the row because row-level security, not a file anyone with a clone could change, is what enforces it.

**Where the record is.** One Forgejo per environment, on a Compute Engine VM in the environment's project, with no public address: the engine and `agent-runner` reach it through Direct VPC egress. A repo is made for every organisation by the tick, within five minutes of its creation (`recordProvision.ts`). The engine is its admin (like the service-role key for the database); each agent is a Forgejo user with write on its organisation's repo only, and a run gets a token for that user, deleted when it reports. A server-side hook refuses, by pusher, what an agent may not write (Empresa unless the main agent, another agent's memory, any `AGENTS.md`, `externos/`). An organisation that brings its own GitHub repo as master (Órdago, until its migration ends) is read and written through the same interface with the GitHub App, its memory included, but with no server-side hook: there the engine's tools hold chat turns, and runner agents only the record's `AGENTS.md` (no hook there checks `memoria/`); afterwards GitHub is only a push mirror, the live copy.

**Every push is seen at once** ([every-agent-answers-in-chat.md](plans/ready/every-agent-answers-in-chat.md), decision 6; `apps/engine/src/recordPush.ts`). Each record has a push hook to its environment's engine, set by the tick on both hosts (as Forgejo's admin; on GitHub through the App's «Webhooks» permission) with the environment's `RECORD_WEBHOOK_SECRET`, whose fingerprint is in the hook's URL so a new secret rewrites the hooks. `POST /records/push/<github|forgejo>` checks the host's HMAC-SHA256 signature, maps the repo to its organisation (a repo that is none's, or a push to another branch, is ignored) and answers 202 after queuing the sync on the Cloud Tasks queue `record-sync`, a task per organisation and commit. Cloud Tasks calls `POST /records/sync` with the engine's own ID token, and that request syncs the organisation: a sync outlasts what a host waits for, and Cloud Run gives CPU only to requests. The Forgejo VM reaches the engine's `run.app` address through Private Google Access. The tick's sync stays as the backstop.

**What it adds to each environment's project**, and what it costs (estimated 2026-11-24 in `europe-west1`; check Google's pricing calculator before building):

| Resource | What for | A month |
|---|---|---|
| VM `record-store`, `e2-small` (2 shared vCPU, 2 GB), Forgejo's container | Every organisation's repo and Forgejo's SQLite database | about 13.5 $ |
| Its `pd-balanced` disk, 20 GB | The repos; resized without stopping the VM, about 1 $ per 10 GB more | about 2 $ |
| A snapshot schedule: daily, 30 days, stored in the EU; a monthly restore check | Backups | 1–2 $ |
| A firewall rule (the VPC only) and Direct VPC egress on `engine` and `agent-runner` | No public address | — |
| `FORGEJO_ADMIN_TOKEN` in Secret Manager (listed in `secrets/inventory.yml` when created) | The engine as Forgejo's admin | — |
| In Forgejo: a repo per organisation, a user per agent (`agent-<id>`), branch protection and the pre-receive hook on each repo | Separation and write rules | — |

About 16–18 $ per environment, 35 $ for beta and production, whatever the number of repos: Órdago's record (900 commits) is about 30 MB, so 20 GB holds some 600 of its size and thousands of new ones. Past that it grows by disk and by a larger machine (`e2-medium`, about 27 $), not per repo. Not covered: high availability (one VM, restarted by Compute Engine) and a person cloning the record (no public door yet).

**Who the organisation works with** ([external-parties.md](plans/ongoing/external-parties.md)): one file per person, company or service it works with outside, `externos/<slug>.md`, its front matter what it does, the departments it works with and how to reach it. The database keeps `external_parties` as the projection, every member reads it, and only an owner writes it (`save_external_party`, `remove_external_party`), by hand or approving an agent's proposal; the sync writes the change into the record on the tick, the record winning when the same file changed meanwhile. No agent pushes to `externos/`.

**How a turn uses it.** A chat turn reads instructions and memory from the database (`agents.task`, and `record_files`, the engine's one copy of the whole record: every file at its head, with its text when it is text of 1 MB at most, synced incrementally by blob sha on either host) and writes memory through tools shaped like Anthropic's memory tool. Built for the Empresa store of the record, on whichever host keeps it (`apps/engine/src/memory.ts`): `memory_view` and `memory_search` for every chat agent, `memory_create` and `memory_str_replace` for the main agent only, each write one commit on the record's head signed by who asked, then its file in the copy; the sync brings in anything else that changed in the record, the record winning. The memory is the copy's Markdown files under the store's folder; its limits (1,000 files, 10 kB each) are rules on writing. A reply links each fact to its file (`/memoria/<path>`), which the app opens. Each chat agent also has its own store, `memoria/agentes/<slug>/` (every agent has a slug, filled from its name): the engine puts it in the agent's system prompt at the start of each turn, whole up to 24,000 characters and as an index past that, so the prompt changes only when the store does; the same tools write it with `store: "propia"`, and the agent's instructions tell it to keep there, in its own turn, what should still be true tomorrow. Whoever may see the agent reads it in the app (`/agente/<id>/memoria`), which is also where its replies link. A runner turn has the record cloned and reads and writes the files directly. The sync is `por-decidir/`'s: the record wins; an edit made outside it is written back on top of the head it read.

## How a push reaches a phone

An agent's reply, and once a day the decisions that wait, reach a person who has the app closed. The path ([decision-notifications.md](plans/ongoing/decision-notifications.md)):

1. **Trigger.** `messages_notify` (`supabase/migrations/20261126400000_notifications.sql`) fires when an agent message becomes `done` or `failed` and writes one `push_outbox` row per person to tell, so every path that writes agent messages is covered without calling anything. Phones register in `device_tokens` through `register_device` (a token shaped like its platform's, ten phones a person at most) and leave through `forget_device`, both `security definer`.
2. **Drain.** The engine (`apps/engine/src/notify.ts`) claims rows with `claim_pushes`, which closes replies older than an hour as `stale` instead of sending a backlog, and sends each through `apps/engine/src/push/`: APNs over HTTP/2 for iPhones, FCM v1 for Android, both with a 10 s timeout. A failed row is retried up to `MAX_ATTEMPTS` times, the two-minute reclaim of a claimed row being the backoff. A request that wrote an agent message waits at most 3 s for its pushes (`drainSoon`) before answering, because Cloud Run throttles CPU outside requests; the tick drains whatever that missed every five minutes and queues the daily push (`planDaily`, from `daily_push_candidates`, 09:00 in the phone's time zone).
3. **The phone.** `apps/mobile/lib/push/` offers notifications in the chat after the first message to an agent, and only a «yes» there shows the phone's own dialog; a «no» is asked again a week later, three times at most (`softAsk`). It registers the token (`PushProvider`, `registeredToken`) and reads a tapped push (`pushClient`; on iOS from the trigger's `payload`, since direct APNs pushes don't fill `content.data`). The `(app)` layout opens the chat or Decisiones only once its gates (signed in, organisation chosen) pass.

**Only names travel.** A payload carries the agent's and the organisation's name and ids, never a message's or a card's text: Apple and Google see nothing of the record. One push per conversation replaces the last (`collapseId`).

**Configuration.** The engine's Google Cloud project is also its Firebase project (`FIREBASE_PROJECT` in `scripts/env.sh`): the engine sends FCM v1 as its own service account, which `scripts/setup-env.sh` gives `roles/firebasecloudmessaging.admin` (with `fcm.googleapis.com` enabled). It reads the APNs key from the Secret Manager secret `apns-auth-key` (`scripts/apns-key.mjs` writes it). `scripts/deploy-engine.sh` wires both together once that secret exists; before, the engine's pushes are off and the outbox only fills, and nothing else changes.

## Keeping organisations apart

Invariant 1 of the product: an organisation's record, data, documents and keys never mix with another's. Each layer enforces it on its own:

- **Database:** every table with an organisation's data has `org_id`, row-level security and a pgTAP test proving another organisation's member can neither see nor change it.
- **Vault:** one secret per organisation and connection (`org-<org>-ai-<connection>`, `org-<org>-account-<provider>`, `org-<org>-secret-<name>`), replicated only in the EU, labelled `org_id`. A member's key waiting for an owner's approval is kept apart, under `org-<org>-pending-<name>`, which no run reads. A run reads only its own organisation's secrets, and only the names its agent's row holds. The key itself never reaches the database or the app: the database keeps only what a person reads about it (`org_secrets`: label, who stored it and when, last used).
- **Record:** the GitHub App «Ghostaff Registro» is installed by each organisation on its own repo; a token is minted per installation and limited to that repo, and asks only for what its use needs (`githubApp.ts` `repoPermissions`): contents for the record and an agent's repos; also pull requests and issues (write) and checks, commit statuses and Actions (read) for a repo whose PRs the agent handles (`prs`); Actions (read) alone to read a `ritmo`'s CI queue. The App must hold each of these, and each organisation's installation must have accepted them. **Target:** a repo per organisation in our own Forgejo, each agent a user with write on its organisation's repo only ([Target: the record](#target-the-record)).
- **Runs:** one runner identity serves every organisation, so the per-run nonce is what ties a call to its run. Without it, one organisation's run could fetch another's spec. A run reads earlier runs only of its own organisation, through the engine ([Runs' transcripts](#runs-transcripts)); their bucket has no policy, so no person and no other run reaches it.

## Identities

Who each part acts as, and what it may reach. The rule: **Ghostaff's own identities never hold access to a customer's data.** Access to a customer comes from a credential that belongs to that organisation only, handed to one run, short-lived wherever the provider allows it.

| Identity | Acts for | May reach |
|---|---|---|
| A person's Supabase session | That person | What row-level security allows their membership; the engine checks the same membership on every call |
| `engine@<project>` | The platform | Secret Manager (admin: it creates, rotates and deletes organisations' secrets), Vertex AI for dictation billed to Ghostaff, the service-role key, and its own `/internal/channel-reply` |
| Meta (a webhook signed with the Meta app's secret) | A WhatsApp or Instagram sender | Nothing but delivering messages: the engine links a sender to a person only with a code that person took from the app |
| `runner@<project>` | Nothing on its own | No role at all. It proves who it is to the engine with its ID token |
| `scheduler@<project>` | The tick | Calling the engine's `/cron` |
| `deployer@<project>` | CI, through Workload Identity from its branch only | Build and deploy; no secret's value, no IAM on the project |

Per organisation, never shared:

| Credential | Comes from | Lives | A run gets |
|---|---|---|---|
| Claude subscription token | The owner's sign-in through the unmodified Claude Code (`claudeSession.ts`) | Vault | The token itself (see Known gaps) |
| Anthropic or OpenAI key | Pasted by an owner, checked with the provider | Vault | Used by the engine, never sent to a run |
| Record access | The organisation's installation of our GitHub App | GitHub | A one-hour token for that repo only |
| Record access, **Target** | A Forgejo user per agent, created by the engine with the agent | Our record store | A token for that agent's user, write on its organisation's repo only, deleted when the run reports |
| Outside accounts (Google, Microsoft, makers' MCP servers) | The owner's OAuth sign-in | Vault | Their tools, through the engine; a write waits for approval |
| A mailbox (Gmail, iCloud, Yahoo, a domain's own) | Its address and an app password, typed by an owner in Conexiones › Correo and checked with the mail server by IMAP before it is stored ([mail-from-direccion.md](plans/ongoing/mail-from-direccion.md)) | Vault, `org-<org>-mailbox-<hash of the address>` | Nothing: the engine's own mail tools (`mailboxes.ts`) open the mailbox read-only and leave drafts; no SMTP, no sending. Runs get these tools in slice 3 |
| Agent's own identity in a customer's tool | A person's guide ([Guided accesses](#guided-accesses)) | Vault | Nothing: the engine adds it to the agent's own requests |
| Customer's Google Cloud | The organisation's own service account, below | Their IAM | A one-hour token for that account (**Target**: today only the engine's Vertex calls use it) |
| An agent's secrets (a mailbox password, an API key) | Stored in Conexiones › Claves (app → engine → vault; a member's waits for an owner), or by us with `org set-secret` (apps/sync), value at a hidden prompt or on stdin; both write its `org_secrets` row | Vault, `org-<org>-secret-<name>`; the agent row names which, and as what variable (`agents.secrets`) | Each value its row names, as an environment variable of Claude Code (see Known gaps) |

### A customer's Google Cloud

Built for Claude on Vertex AI in the chat; the agents' own access from a run is **Target**.

A customer wants an agent to read their BigQuery, write to their bucket, call their Vertex AI. Granting one shared Ghostaff service account across every customer would make our code the only thing keeping customers apart: if organisation A typed `ordago-prod` as its project and Órdago had granted the shared account, A's agent would read Órdago's data. Google would see the same identity both times and could not tell them apart (a «confused deputy»). Instead:

```
ghostaff-tenants-<env>                          customer's project
──────────────────────                          ──────────────────
org-<id>@ghostaff-tenants-<env>   ◄── roles ──  BigQuery dataViewer on their dataset,
  (one per organisation)                        jobUser on their project, …
        ▲ token creator, on this account only
engine@  ── mints a one-hour token as org-<id>@ ──►  the run
runner@  ── no role anywhere
```

1. **An account per organisation, created when its owner first connects Google Cloud** in Conexiones, not when the organisation is created. The engine creates `org-<first 24 hex digits of the id>@` through the IAM API, grants itself token creator on that account alone, and keeps its email in `cloud_accounts`, a table only the engine reads (`apps/engine/src/cloudAccounts.ts`).
2. **The customer grants roles to that account** in their own project, with the exact command the app shows. Ghostaff checks the grant **as that account**, not as the engine, so the check proves the access belongs to this organisation.
3. **Each run gets a one-hour token** for the organisation's account, minted for that run and never the chat's cached one, in its spec (`google`) the way it gets the record's token, renewed at `POST /runs/:id/google-token`. The runner (root) keeps it in a file `gcloud` and `bq` read on every call (`CLOUDSDK_AUTH_ACCESS_TOKEN_FILE`), in a folder of root's the agent can read but not list or change, and renews it before it ends. The default project is the organisation's Vertex connection's, when it has one; otherwise the agent names the project in each command. Queries are billed to the customer's project (`jobUser` there). A run of an organisation with no account, or one Google is not ready to let us use, runs without Google Cloud.
4. **The account lasts as long as the organisation**, so removing a connection and adding it again does not make the customer grant everything again. Deleting it with the organisation is still to build (there is no way to delete an organisation yet). A deleted account leaves the customer's grants pointing at a deleted principal, and one later created with the same name gets a new unique id and inherits nothing.
5. **The accounts live in a project of their own**, `ghostaff-tenants-beta` and `ghostaff-tenants-prod`, where the engine is admin of service accounts and of nothing else. In the main project that role would let the engine grant itself `engine@`'s, `runner@`'s or `deployer@`'s powers. A separate project also keeps the per-project quota of service accounts (100 by default, raised on request) away from the platform's own.

What this accepts: every agent of an organisation shares that organisation's grants (no per-agent least privilege yet); the token is readable by the agent during its hour, like the record's; a customer whose organisation policy restricts sharing to its own domain has to allow Ghostaff's tenants project first. Rejected: a shared account (the confused deputy above); customers' JSON keys (long-lived, and many organisations forbid creating them); an account per agent now (quota, and no customer has asked). Workload Identity Federation is the path for AWS or Azure customers, later. The work is [customer-cloud-access.md](plans/ongoing/customer-cloud-access.md).

Other secrets an agent needs (a mailbox password, a social network's token, a voice API key) follow the same shape: a secret per organisation in the vault, handed only to the runs of the agents that need it, and in the end a connector of their own rather than a loose variable.

### Guided accesses

For an app with an HTTP API and no connector (first case: a self-hosted WordPress), an agent gets **its own identity in the customer's tool**: a user or key made for it, never a person's. Its address is `<agent>@<org>.ghostaff.ai`, one per agent (decision 1 of [guided-access.md](plans/ongoing/guided-access.md)), so the customer's own audit log says which agent did what. An agent starts a guide, a person follows it and types the credential; the engine checks it before keeping it.

- **One generic landing**, so a new app needs a guide and no engine code: `auth` (`basic`, `bearer` or `header`), a `base` (the address the person typed, https only, plus the agent's suffix) and a `check` (a GET under `base` that must answer 2xx, optionally with one expected JSON field).
- **The credential lives in the vault** under one secret per guide (`guidedSecretName`) and is added by the engine to each request. The model never sees it, and it is cut out of what the app answers.
- **It belongs to one agent**: a `connections` row with `kind = 'guided'` and its `agent_id`. Only that agent gets the tool, whatever `agents.accounts` says.
- **One scoped tool, `<provider>_request`**: only paths under `base`, only public addresses (`fetchPublic`, so nothing inside a network), `_method` overrides refused. A GET reads and runs at once; every other method waits for an owner's approval like any write.
- **A member may do the guide; an owner approves it** before the agent uses it. Only an owner removes an access, which deletes the secret first and then the row (`DELETE /connections/guided/:id`). The guide's `undo` line tells the person how to remove the user in their own tool, since Ghostaff cannot.

### Principle: the agent asks a person for the access it lacks

Ghostaff will never have a connector for every system a customer uses, and it does not need one (Jaime, 2026-11-24). An agent that hits a wall it cannot pass (a 403 from BigQuery, a bucket it cannot write, an API that answers 401) does not fail and stop: it works out the least access that would let it go on, and **asks a person for it**, with the organisation's identity already filled in and the grant written out in the form that fits (commands, console steps, or Terraform for a customer who keeps IAM in code). An owner in the conversation is asked there; anyone else is told an owner has been asked; a scheduled run asks the owners in their own chats and waits. Once granted, Ghostaff checks the access **as the organisation's identity** and the work resumes where it stopped. Every grant asked for is kept: what, for which agent, why, by whom granted, so it can be reviewed and withdrawn.

**The agent proposes, the customer grants. Ghostaff never grants itself anything**, and never asks for a role that would let it (IAM admin on a customer's project). That is what lets this work for any system without a connector for it. Built connectors stay worth having for what is common, as fewer steps, not as the only way in. The design is [agent-access-requests.md](plans/ideas/agent-access-requests.md).

## Known gaps

- **The Claude token and an agent's secrets are readable inside a run.** They sit in Claude Code's environment, so the agent can print them with Bash (`env`), and so can anyone who can talk to the agent. The runner hides them from what it prints and reports, not from the agent. Accepted while only Órdago's own agents use the runner; the fix is a local proxy that holds them out of the agent's reach and adds them to the agent's requests (`apps/runner/src/lib.ts`, `agentEnv`). Mail is a connector now (the Correo card, engine tools with no SMTP): Órdago's runner agents drop their mail passwords once runs get those tools (mail-from-direccion.md, slice 3); Meta's token becomes a connector when that exists.
- **The engine is Secret Manager admin on the whole project**, so a bug in it can read any organisation's secret. Its own code is the boundary there.
- **Target: the engine is the record store's admin**, as it holds the service-role key: a bug in it can read or write any organisation's record. Its own code is the boundary there; an agent's run never gets more than its own user.
- **The record's default branch has no protection** on GitHub's free plan; the runner's push guard is only a net. Our own record store closes it with branch protection and a server-side hook ([Target: the record](#target-the-record)).
