# A browser on the runner, and Jaime's «Empleo» agent as its first user

**Priority:** high — Jaime (2026-12-13) wants an agent that finds jobs for him every day and applies to the ones he accepts; applying is the one step no agent on the runner can do today
**Gate:** none
**Next:** slice 2: Empleo searches (its definition in Jaime's space with `navegador`, `rutas_registro` and `escribe_empresa`, `agentes/empleo/AGENTS.md`, `perfil-busqueda.md` and the `buscar-ofertas` skill), after slice 1's first real run on beta. Slice 1 (browser, partial clone, `company_paths`) is built on `feat/browser-on-runner`; Álvaro to see it before it lands (product decided by both since 2026-11-21)

## Why (Jaime, 2026-12-13)

- He wants a **serious, generous** job search: an agent that crawls the web and offers him *more* jobs than strictly fit rather than fewer, so he accepts or rejects each one. Leaning to product companies and tech startups; consultancies less, but not ruled out; permanent or freelance (autónomo); remote preferred, location doesn't matter (he would relocate, e.g. London or Málaga).
- For the ones he accepts, the agent **applies for him**, with a browser on the server.
- He wants to **see every filled form before it is sent** (his rule since 2026-10-29). LinkedIn «Easy Apply» jobs: the agent sends him the link and he applies himself. A portal that needs a login: the agent asks him, and he logs in.
- He chose an agent of its own, «Empleo», in his space (not a scheduled task of Dirección), and an agent that drives the browser itself (approach B below).

His criteria are not copied here: they live in his record, `memoria/empresa/trabajo/estrategia.md`, and in the search profile this plan adds (`memoria/empresa/trabajo/perfil-busqueda.md`).

## Goals

1. Any agent on our runner may be given a **browser**: a headless Chromium it drives with tools (navigate, read the page, click, type, upload a file, screenshot), like Claude in Chrome on a person's machine. A platform capability, not something for Jaime alone («Ghostaff uses Ghostaff»).
2. Jaime's space gets **«Empleo»**, on our runner, with a daily timetable: it searches, scores against his profile, and offers him jobs in its chat.
3. Jaime answers in the chat (yes / no per job, in one message). For each yes, Empleo prepares the application (fiche, CV, answers), fills the form in the browser and shows him a summary and a screenshot. Only after his explicit OK for that application does it submit, and it records the outcome.

## Non-goals

- Solving CAPTCHAs, or anything that gets around bot detection. A CAPTCHA a person must solve stops the application; it goes to Jaime as a link.
- LinkedIn Easy Apply, or any automation inside LinkedIn (its terms forbid automated applications; his account is at stake). LinkedIn is read only, as public job pages. This holds on his Mac too (Jaime, 2026-12-13): the `aplicar-oferta` skill loses its Easy Apply automation; Easy Apply is always him, from a link.
- Storing Jaime's passwords or session cookies on the server.
- A live view of the server's browser so he can log in there. Until it exists, a portal with a login is handled like Easy Apply (below). Written down as a later idea, not built now.
- Sending anything without his OK for that application.

## Anti-goals (a failure even if it works)

- An application that goes out with an invented figure, level or date, or with confidential CaixaBank names (the record's rules: AGENTS.md «Nunca inventes», the `aplicar-oferta` skill step 5).
- A search that offers him only what the agent is sure about. He asked for generous.
- His LinkedIn account flagged or closed because of the agent.

## Approaches (chosen: B)

- **A. A script per application portal.** Playwright scripts for Ashby, Greenhouse, Lever…, fed the answers by the agent. Predictable, but every new portal (Workday, Workable, Teamtailor, SmartRecruiters) is another script, and each breaks when the portal changes its form. *Rejected by Jaime.*
- **B. The agent drives the browser itself** through an MCP server (Playwright MCP over a headless Chromium in the runner). Works on any portal with no per-portal code, and the agent follows the same `aplicar-oferta` skill that is used today with Claude in Chrome. Costs a runner change and more tokens per application than a script. *Chosen by Jaime, 2026-12-13.*
- *Dropped before offering:* applying through the portals' APIs (Ashby's and Greenhouse's need the employer's key); a scheduled task of Dirección (Jaime chose an agent of its own); running in a Claude Code cloud task (no browser, outside the platform).

## Design

### 1. The browser, a capability of the runner

- **Who gets it:** a new flag on the agent, `browser` (default off), set by the founders' CLI today and an owner's setting later. A run whose agent has it gets the browser's tools; any other run never sees them.
- **What it is:** the Playwright MCP server (`@playwright/mcp`, pinned) in the runner's image, started by the runner for that run over the image's existing Chromium (headless, `--no-sandbox` as `/etc/chromium.d/ghostaff-no-sandbox` already sets; the container stays the boundary, as the Dockerfile explains). Served to Claude Code next to the accounts' tools, through the same MCP configuration the runner writes today.
- **Isolation:** a fresh browser profile per run, deleted at its end; nothing persists between runs. Files it may upload: only from the run's clones (the record's `cv/subir/…`). The MCP server runs as `agente`, never root.
- **The record, only in part** (Jaime, 2026-12-13; redesigned after the branch's review, Jaime 2026-12-14, option A): an agent that reads anyone's pages and types into anyone's forms must not hold what a hidden instruction on a page could make it type out (health, finances, other people's CVs). A per-agent field, `record_paths`, gives its runs a **view** of the record: root clones the whole record into a folder of its own (0700) and hands the agent one commit, with no history, holding only the plain files in its paths, plus its own memory, `agentes/<slug>/`, `por-decidir/` and the record's `AGENTS.md` (`apps/runner/src/sparse.ts`). Nothing else is on disk for the agent, neither other files' names nor commit messages, and `agente` holds **no credential for the record**. Its prompt carries only the company memory in its paths. When Claude Code ends (or pauses at its limit), root stops every process of `agente` and never runs git in the agent's clone, whose config, hooks and remote are the agent's to change. It copies only the clone's object files, without following a symlink, into a quarantine repo of its own, where every object the agent's commits name must be present (a tree naming a blob it never had would copy a withheld file into its paths). Every change must be a plain file in what it may write (`writes`: its paths outside `memoria/` and `agentes/`, its `company_paths`, its own three; never an `AGENTS.md`, `CLAUDE.md` or `.git*`). Root then replays the commits onto the record in its own clone, a file changed meanwhile by someone else being a conflict, and pushes without force. The record store's hook still checks every push. Rejected: a blob-less sparse clone of the real record (the first build): with root pushing from the agent's clone it gave root's token and root's shell to the agent, and left every file name and commit message on disk. For Empleo: `memoria/empresa/jaime.md`, `memoria/empresa/perfil.md`, `memoria/empresa/perfil/`, `memoria/empresa/respuestas.md`, `memoria/empresa/trabajo/`, `cv/` without `cv/recibidos/`, `scripts/`, `.claude/skills/`.
- **Screenshots** the agent wants to show a person go to `~/outbox/` and are posted in its chat like the outbox's audio is today (check that images are handled; if not, that is part of slice 1).
- **Turns and time:** filling a form takes many tool calls; Empleo's application runs may need the `large` size or more turns. The builder sets the defaults from a first real run.

### 2. «Empleo», Jaime's agent

- **Where it is defined:** on our runner, `browser` on, `record_paths` as above. Not as a yaml in `ghostaff-ai/agents`, which is to be archived once Órdago's Releaser moves (ordago-agents-in-ghostaff.md); where its definition lives instead is the builder's call (builder's call, marked). Its instructions are master in his record, `agentes/empleo/AGENTS.md`.
- **What it may write** (Jaime, 2026-12-13): today only the main agent writes `memoria/empresa/` (the run's `memoryGuide`, and the record store's hook). Empleo gets a per-agent permission to write `memoria/empresa/trabajo/` and `memoria/empresa/respuestas.md`, and nothing else of `memoria/empresa/`: the run's prompt says so, and the record store's hook enforces it once his record moves there. So the radar and the applications are current as soon as a run ends, and Dirección keeps reading them. *Rejected:* Empleo writing to its own memory and Dirección copying it over (late, and Dirección as a go-between).
- **Timetable:** once a day, morning, Madrid time (Jaime can move it). Besides the timetable, anything he writes to it in chat.
- **What it reads:** `memoria/empresa/jaime.md`, `perfil.md`, `respuestas.md`, `trabajo/estrategia.md`, `trabajo/perfil-busqueda.md`, every `trabajo/candidaturas/*.md` (never offer twice, never re-apply), and the skills in the record's `.claude/skills/`.

### 3. The search (skill `buscar-ofertas`, new, in Jaime's record)

- **Sources:** company job boards with public listings (Ashby, Greenhouse, Lever), LinkedIn's public job pages read only, Wellfound, YC Work at a Startup, Welcome to the Jungle, remote job boards, and for freelance Malt and freelancermap. The skill keeps the list and what worked.
- **Generous:** it scores every job against `perfil-busqueda.md` and offers everything above a low bar, ranked, each with one line on why it fits and what doesn't. It never hides a job only because of the city, or because it is a consultancy.
- **Each offer:** written to `memoria/empresa/trabajo/radar/<date>-empleo.md` (one file per day's search, linked from `radar.md`, as today), and sent to the chat as a numbered list: company, role, place / remote, contract, salary if published, link, the reason.
- **Learning:** each yes or no he gives, with his reason when he gives one, goes to `perfil-busqueda.md` as a real example, so the next search is sharper. The profile stays under the record's 9 000-character limit (split as the record's AGENTS.md says when it grows).

### 4. Applying (skill `aplicar-oferta`, extended)

For each yes:

1. **Prepare** as the skill does today: the fiche `trabajo/ofertas/<company>-<role>.md`, base or adapted CV (`scripts/cv-pdf.sh`, upload `cv/subir/<name>/Jaime_Rubio_Diaz_CV.pdf`), answers from `respuestas.md`. Anything not in the record is asked in one message, marked ❓.
2. **Route by how one applies:**
   - **Company portal without login:** fill it in the browser, stop before submitting, screenshot.
   - **LinkedIn Easy Apply only** (no form on the company's site), or **a portal that needs a login:** no browser; he gets the link plus the prepared answers and CV, ready to paste. The row says `preparada`, and he says when it went.
   - **A CAPTCHA appears:** stop, same as above.
3. **Show him:** one chat message per application with the CV used (path and date), every non-trivial answer quoted, the confidentiality check done, and the screenshot.
4. **On his OK** (per application; a yes covers the ones he was shown, not later ones): the run that waited is long gone, so a **new run fills the form again from the answers he approved** (kept in the fiche) and submits. It submits only if what it filled matches what he approved; if the form changed, it shows him again.
5. **Record**, always: the row in `trabajo/candidaturas/AAAA-MM.md` (`enviada` only with the portal's confirmation seen), the fiche, push to `main`.

## Slices

1. **Browser on the runner:** `browser` flag (migration), spec field, MCP server in the image and wired by the runner, profile per run, screenshots to the chat. Tested with a run that opens a page and posts a screenshot.
2. **Empleo searching:** the yaml, `agentes/empleo/AGENTS.md`, `perfil-busqueda.md` seeded from `estrategia.md` and his past yes/no (candidaturas, radar), skill `buscar-ofertas`, daily timetable. No applying yet; he accepts or rejects in chat.
3. **Empleo applying:** `aplicar-oferta` extended for the browser, the routing above, the re-fill on OK.

## Decided by the builder (marked so Jaime can check)

- `browser` as a per-agent flag, off by default.
- Playwright MCP as the MCP server; pinned version.
- Radar format and chat list format above.
- Re-filling on OK instead of keeping a browser open.
- Where Empleo's definition lives, now that `ghostaff-ai/agents` is to be archived.

## Left to the builder

- Turns, size and timeout defaults for application runs.
- `scripts/cv-pdf.sh` uses macOS Chrome: on the runner it uses the image's Chromium. `cv/subir/` is not in git, so the run that submits after his OK renders the PDF again.
- The outbox posts at most 4 files a run: an application run shows at most that many forms, or posts its screenshots across runs.
- The explicit exclusions in his strategy (traditional banks, Celonis) still hold, generous or not.
- How the runner starts and stops the MCP server and where its config lives.
- Whether outbox images need work to show in the chat.
- The exact low bar for «generous» (start low; Jaime will say if it is too much).

## Later (ideas, not now)

- A live view of the server's browser so Jaime can log in to a portal himself: designed in [browser-live-view.md](browser-live-view.md) (2026-12-15).
- The same agent for other people: a «Empleo» example in «Nuevo agente».
