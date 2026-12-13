# Jaime's space keeps its record on GitHub (`jaimerd43/jaime`)

**Summary:** Jaime's space keeps its record on GitHub (jaimerd43/jaime) through the Ghostaff Registro app; GitHub is the only master.

**Context.** Jaime's personal repo `jaimerd43/jaime` is where his Claude Code sessions, from any repo, write what lasts about him. On 2026-12-01 he wanted his beta space «Jaime» (`ed129990-ddaa-4c8b-8a76-6201df551b2c`) to know all of it, and «actualizable desde Ghostaff y desde Claude Code, esto es clave». Our Forgejo record store has no door for people yet, so Claude Code cannot write there.

**Decision.** The space's record is that repo, the same way as Órdago's: `record_host = 'github'`, `record_repo = 'jaimerd43/jaime'`, through the GitHub App «Ghostaff Registro» installed on that repo only (installation `188017847`). GitHub is the only master. The repo took the record's layout: what Jaime knows is in `memoria/empresa/`, Dirección's own notes are in `memoria/agentes/secretaria/`, and his CVs and scripts stay at the root (a run sees them; the chat doesn't). Its `AGENTS.md` caps a note at 9 000 characters. Back then the projection skipped anything over `MAX_MEMORY_CHARS`. Since #175 a longer note is read, but it can't be edited from the chat ([memory-note-over-limit.md](memory-note-over-limit.md)). Checked on beta on 2026-12-01: Dirección answered from `perfil/caixabank.md`, and a note it filed came back as commit `7ae7196`.

**Rejected alternatives.**
- A one-off import into the space's Forgejo record: two copies that drift, because Claude Code can't write there.
- A one-way sync from GitHub into Forgejo: Dirección couldn't change what it reads.
- Adding the repo to Dirección's `repos`: only the runner would see it, not the chat.

**What this binds.**
- Órdago is not the only organisation with a GitHub master on beta. The record flip ([ordago-record-flip.md](../plans/ongoing/ordago-record-flip.md)) has to carry this space too, or leave it on GitHub knowingly.
- Until then, the space shares Órdago's known gap: no server-side hook on what agents push.
- The old Forgejo repo `records/ed129990…` is left as it was on 2026-12-01, as a backup.

**Revisit when.** The door for people to Forgejo exists, or this space is remade as a personal space in production.
