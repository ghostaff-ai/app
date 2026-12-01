# Jaime's personal repo becomes his space's record

**Priority:** high — Jaime (2026-12-01): his space «Jaime»'s Dirección, and every future agent there, should know what his personal repo knows, and «necesito que eso sea actualizable desde Ghostaff y desde Claude Code, esto es clave»
**Gate:** none
**Next:** Jaime says whether the two test notes go (Open); then retire this plan

## Context

- `jaimerd43/jaime` (private, GitHub) is Jaime's personal record, kept by his Claude Code sessions from any repo since 2026-10-28: his situation, profile, job search, finances, health, projects. Pushed straight to `main`.
- The space «Jaime» on beta (`ed129990-ddaa-4c8b-8a76-6201df551b2c`, slug `jaime`, kind `company`, one member: Jaime, owner) has its record in our Forgejo (`records/ed129990…`). Its main agent Dirección (slug `secretaria`, `runner = 'chat'`) had filed five notes by 2026-12-01: three in `memoria/empresa/` (`vida/fotos-recibidas.md`, `cv/formacion-pendiente.md`, `salud/citas-medicas.md`) and two in its own `memoria/agentes/secretaria/como-trabajo/` (the space's goal, and how it reads `jaimerubio3000@gmail.com` over IMAP). No decisions, no `externos/`, no instructions of its own (`agents.task` null).
- Forgejo has no door for people yet ([record-store.md](record-store.md), [ordago-record-flip.md](../ready/ordago-record-flip.md) piece C), so Claude Code cannot write there.

## Decision (Jaime, 2026-12-01)

**The same way as Órdago: the GitHub repo is the space's record, and its only master.** `record_host = 'github'`, `record_repo = 'jaimerd43/jaime'`, through the public GitHub App «Ghostaff Registro» installed on that one repo. Ghostaff reads and writes it through the App (the tick projects `memoria/` every five minutes, Dirección's notes go back as commits, a run clones it); Claude Code keeps pushing to `main` as today.

Rejected: a one-off import into the Forgejo record (two copies that drift: Claude Code can't write there); a sync from GitHub into a folder of the Forgejo record (one-way, Dirección couldn't change what it reads); adding the repo to Dirección's `repos` (only the runner would see it, not the chat).

When Órdago flips to Forgejo with GitHub as a mirror (ordago-record-flip.md), this record follows the same path; until then it shares Órdago's known gaps: no server-side hook on what agents push (architecture.md, Known gaps).

## The repo's new layout

The engine projects only `memoria/empresa/` and `memoria/agentes/<slug>/` (`apps/engine/src/memory.ts`), `.md` files only. So:

| Today | After |
|---|---|
| `jaime.md`, `perfil.md`, `proyectos.md`, `respuestas.md`, `salud.md`, `finanzas.md`, `lili.md`, `archivo.md`, `wearable.md`, `trabajo/`, `decisions/` | `memoria/empresa/…`, same names (relative links between them keep working) |
| Dirección's notes in the Forgejo record | `memoria/empresa/{vida,cv,salud}/…` and `memoria/agentes/secretaria/como-trabajo/…`, copied from beta's `memories` projection |
| `cv/`, `scripts/`, `.claude/`, `CLAUDE.md` | unchanged, at the root (a run sees them; the chat doesn't) |
| `AGENTS.md` | Jaime's rules for any agent, plus the record's folders (`recordSeed`'s lines) |
| — | `por-decidir/.gitkeep`, `externos/.gitkeep` |

Moved with `git mv`, so history follows. Paths that point into the repo change with it: the `aplicar-oferta` skill's links and Jaime's global `~/.claude/CLAUDE.md` (`~/Desktop/jaime/memoria/empresa/jaime.md`).

Memory goes in whole while it fits `COMPANY_MEMORY_BUDGET` (24 000 characters); the rest is listed by path and first line, and Dirección searches it. `perfil.md` alone is 15 000.

## Tasks

1. [x] Read the space's row, members, agents and memory on beta (read-only, `scripts/db-admin.sh`).
2. [x] Restructure `jaimerd43/jaime` as above; push to `main`.
3. [x] Update the paths in the global `CLAUDE.md` and the repo's skill.
4. [x] Jaime installs «Ghostaff Registro» on `jaimerd43/jaime` only, and passes the installation id.
5. [x] `pnpm --filter @ghostaff/sync org set-record --org jaime --repo jaimerd43/jaime --installation <id>` against beta. The Forgejo repo `records/ed129990…` stays as it is, as a backup.
5b. [x] **Notes over the size limit, split.** The first tick (2026-12-01 21:21 UTC, no sync error) projected 43 of 47 notes: `perfil.md`, `wearable.md`, `trabajo/candidaturas.md` and `trabajo/radar.md` were over `MAX_MEMORY_CHARS` (10 240, also a check on `memories.content`) and were left out with only a line in the tick's summary. Jaime chose to split them in the repo rather than raise the limit: each stays as an index with its headings and the long sections go to a folder of its name (`perfil/caixabank.md`, `trabajo/candidaturas/2026-11.md`, `trabajo/radar/<fecha>-<búsqueda>.md`…), so links to the old files keep working; `trabajo/estrategia.md` too. The repo's `AGENTS.md` now says no file in `memoria/` goes over 9 000 characters, and how to split one (`jaimerd43/jaime` `f55274b`).
6. [ ] Checked on beta, both ways:
   - [x] after a tick, `memories` for the space holds the repo's notes and `record_sync_error` is null;
   - [x] Dirección answers something only `perfil.md` says: «Que hago en CaixaBank?» from the phone (2026-12-01 21:37 UTC), answered from `perfil/caixabank.md` and linking it;
   - [x] a note edited and pushed from Claude Code reaches Ghostaff within a tick: the split (`f55274b`) was in `memories` at 21:30 UTC, the 66 paths equal to the repo's;
   - [x] a note Dirección files reaches GitHub as a commit: «Apunta que trabajo de 8 a 5:30» → `7ae7196` by `ghostaff-registro[bot]` at 21:40:20 UTC, one line changed in `memoria/empresa/jaime.md`, nothing else touched.

## Open

- **A note over the limit disappears silently** (a product gap, not this space's): its own plan, [memory-note-over-limit.md](../ideas/memory-note-over-limit.md).

- Two of Dirección's notes came from the beta check of [direccion-files-everything.md](direccion-files-everything.md) (a printer's quote photo, a dentist's appointment pasted as a test): carried over as they are; Jaime says whether they go.
- The space is a `company` because beta has no personal space: anyone invited would see the whole record (finances, health, Lili). Fine while Jaime is its only member.
