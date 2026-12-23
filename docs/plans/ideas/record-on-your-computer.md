# A space's record on your computer: clone it, talk to it from Claude Code, push

**Priority:** high — the founders cannot reach their own space's context from Claude Code: space «Ghostaff»'s record holds one note, while what they decide lives only in the database (General's voice notes, the Dirección chat); and invariant 5 promises it
**Gate:** decision:Álvaro's go to reopen the door he paused on 2026-12-10, and decisions 1–6 (recheck 2026-12-23)
**Next:** Álvaro answers decisions 1–6; then slice 1 on the beta, tried by Jaime cloning space «Ghostaff»'s record

Jaime (2026-12-16): «me gustaría que el repo ese de Forgejo el usuario pueda usar desde su local […] que este repositorio fuera transportable, igual que ahora mismo lo es el de Jaime de GitHub […] los usuarios más avanzados deberían de poder hablar con Claude Code con este repositorio. Al final es el que tiene la información». And on what it holds: «lo que hay en Ghostaff es una mierda, lo que hemos hablado» — the record of space «Ghostaff» has one note (`memoria/empresa/empresa/ghostaff.md`), while General's voice notes (11–16 Dec) and the Dirección chat, where the consulting direction and the landing were decided, are only in Supabase.

## Goal

1. **A person clones their space's record**, opens Claude Code in it, and talks about anything the space knows: its memory, its decisions, what the team said in General. They push, and Ghostaff sees it within seconds, as it does today for `jaimerd43/jaime`.
2. **The record holds the conversations**, not only the notes, so a clone has the context the agents have.
3. **Optionally, a live copy on the organisation's own GitHub** (invariant 2), which is what Claude Code on the web can clone.

## Why now

- **The pause's trigger has fired.** [ordago-record-flip.md](../ongoing/ordago-record-flip.md) paused the door on 2026-12-10 «until a customer asks to clone their record». Jaime asks it as a founder of organisation Ghostaff, which is a customer like any other (Ghostaff uses Ghostaff, AGENTS.md), and the reason is the one that plan predicted: people work outside the product.
- **Space «Jaime» shows it works.** It is the same feature on GitHub ([jaime-record-on-github.md](../../decisions/jaime-record-on-github.md)): Jaime writes to his space from the app and reads it from any Claude Code session, and the other way round («Me voy a Claude Code y ya puedo hablar sobre lo mismo que le dije», General, 2026-12-15). Every other space is born in our Forgejo, which no person can reach.
- **Invariant 5** (Álvaro, 2026-12-14): what a person can do in the app, they can do from their own tools.

## What exists to build on

- **The record store** ([record-store.md](../ongoing/record-store.md)): Forgejo on the VM `record-store`, one repo per organisation (`records/<org id>`), no public address; each agent is a Forgejo user with write on its organisation's repo only; the engine is admin and writes for people after their OK.
- **The hook** (`apps/engine/src/recordHook.ts`): what each agent may push, by pusher. No case for a person: today only the engine and agents push.
- **Every push is seen at once** (`recordPush.ts`): a push hook queues the organisation's sync, so the app's projections (`decisions`, `memories`, `agents.task`, `externos`) follow within seconds. A person's push needs nothing new there.
- **A sign-in for outside tools** ([use-from-your-own-tools.md](../ongoing/use-from-your-own-tools.md)): Supabase's OAuth 2.1 server, the person approving the client on `/autorizar`, owners only, «no personal key to copy» (its decision 1). That plan serves the accounts' tools over MCP and leaves the record's door to the flip's item C, which this plan now holds.
- **General's daily digest** ([general-chat.md](../ongoing/general-chat.md)): `general_digests`, one summary per organisation and Madrid day, read only by the engine; voice notes carry their transcript as a text part.
- **The record's own instructions**: `recordSeed` writes `AGENTS.md` at the root. Claude Code reads `CLAUDE.md`; `jaimerd43/jaime` bridges it with a `CLAUDE.md` holding `@AGENTS.md`.
- **The flip's design work** ([ordago-record-flip.md](../ongoing/ordago-record-flip.md)): items C (the door), E (the hook for people), D (the push mirror) and G (cloud sessions), and its open decision 7 (the door's shape). This plan takes C, D and E for every organisation; the flip keeps what is Órdago's (A, F, P, the cut) and uses the door built here.

## Design

### The door (was the flip's item C)

- **Git's smart-HTTP only**: `info/refs`, `git-upload-pack`, `git-receive-pack` under `/records/<org id>.git`. Never Forgejo's web pages or API, and registration off, as the flip planned.
- **Its shape is decision 1** (the flip's open decision 7, with the free route its `Next` line named). Whatever the shape, the VM keeps no public address unless decision 1 says otherwise.
- **An address of ours**, `registro.ghostaff.ai` in production and `registro.beta.ghostaff.ai` on the beta (decision 1 decides what serves them).

### Who a person is in Forgejo

- **One Forgejo user per person**, `person-<first 24 hex digits of their user id>`, made by the engine the first time the person turns this on, with a random password it never keeps (as it does for agents, `forgejo.ts`). A collaborator with write on the records of the organisations where the person may clone (decision 2), and on no other.
- **Signing in from git is decision 3.** My pick reuses use-from-your-own-tools' sign-in: no personal key to copy, and leaving the organisation ends it at once.
- **Leaving ends it.** When a person leaves an organisation or loses the right to clone (decision 2), the engine removes them as a collaborator of that record and deletes their tokens; a person with no records left loses their Forgejo user. This rides on [leave-and-export.md](../ongoing/leave-and-export.md) slice 1, which has to call it.
- **In the app**, Ajustes → «Usar desde tu ordenador» (owners): one switch per organisation, the commands to copy (`git clone https://registro.ghostaff.ai/records/<org id>.git ghostaff-<slug>`), and where the person is signed in, with «Cerrar» on each.

### What a person may push (was the flip's item E)

- **A person may push anything** on `main` (the flip's decision 2, Jaime, 2026-11-27), except `conversaciones/`, which is the engine's (below). The hook gets a `person` case: the pusher's name starts with `person-`, and the hook is written per organisation with its people, as it is with its agents.
- **The record wins.** A person's push is synced like an agent's: the projections follow it, and a conflict with a write the app was making is retried on the new head, as today.
- **Only `main`, never deleted, never forced**, as for agents. A person's other branches are refused: the record has one line of history, and a branch nobody syncs is a place things get lost.

### The conversations in the record (new)

What makes a clone worth having: the record keeps what was said, not only what an agent chose to note.

- **Where**: `conversaciones/general/2026-12-15.md` for General, and `conversaciones/<agent slug>/2026-12-15.md` for an agent's shared chat (decision 4 decides which chats). One file per chat and Madrid day.
- **What a file holds**: the day's digest on top once it exists (`general_digests` for General), then every message: who, the time, and its text; a voice note as «🎤 4:39» and its transcript. No audio: it stays in the `voice-notes` bucket.
- **Who writes it**: the engine, as the record's admin, with one commit per update («General, 15 dic»). The hook refuses `conversaciones/` to everyone else, people included: it is a copy of the database, and an edit there would be lost on the next rewrite.
- **When**: decision 5.
- **Already-said things**: on its first run for an organisation, the engine writes the days it has, oldest first.
- **The record's `AGENTS.md`** gains a line for `conversaciones/`, and `recordSeed` adds `CLAUDE.md` with `@AGENTS.md`, as in `jaimerd43/jaime`. Existing records get both from the engine, once.
- **Agents read it too**: a run clones the whole record. That already holds for every agent's memory, and the digest already reaches every agent (general-chat.md decision 2); General's privacy rule («never quote it outside the organisation») goes into the `AGENTS.md` line too.
- **Forgetting is not erasing** (agent-memory.md): a message deleted in the app leaves the next version of its file, but stays in the history. Purging it is a history rewrite in the record store, our operation.

### A live copy on the organisation's GitHub (was the flip's item D)

- **Forgejo's push mirror** of `main` to a repo the organisation names, synced on every push, with a deploy key that has write on that repo only (the flip's decision 3). In Conexiones → Registro → «Copia en GitHub».
- **One way**: the GitHub copy is read-only, with a ruleset so only the mirror's key pushes. It is what invariant 2's «live copy» means for GitHub, and the only thing Claude Code on the web can clone (the flip's item G: pushing from a cloud session back to the door is still unproven).

### Space «Jaime», and Órdago

- **Space «Jaime» stays on GitHub as master** (my pick in decision 6): it works today, and «bring your own GitHub as master» is a mode the engine supports. It gets the conversations (`conversaciones/` written through the GitHub App, as the rest of its record is), so Jaime's clone gains them with no move.
- **Órdago** moves to Forgejo in production through the flip, which now uses this door, hook and mirror.

## Slices

Each builds toward the final design; nothing is a stopgap.

1. **The door on the beta, for owners.** Decision 1's shape; the person's Forgejo user and the hook's `person` case; decision 3's sign-in; «Usar desde tu ordenador» in Ajustes. Done when Jaime clones space «Ghostaff»'s record on his Mac, Claude Code answers from it, and a note he pushes shows in the app.
2. **The conversations.** `conversaciones/` written by the engine (decisions 4 and 5), the back-fill, `AGENTS.md` and `CLAUDE.md`. Done when Jaime's clone answers «qué decidimos en General sobre la landing» from the files of 15 Dec.
3. **The copy on GitHub.** The push mirror from Conexiones. Done when a commit pushed from Jaime's clone reaches the organisation's GitHub copy, and Claude Code on the web clones it.
4. **Production**, with the first release (environments.md), and the flip of Órdago, which uses it.

## Decisions (open, for Álvaro)

1. **The door's shape** (the flip's decision 7). (a) **A Cloud Run service in the environment's project forwarding only the smart-HTTP paths to the VM through Direct VPC egress** (my pick: about 0 $, the VM keeps no public address, Google's edge in front; to prove first: large pushes, since Cloud Run caps HTTP/1 request bodies at 32 MiB unless the service is served end-to-end over HTTP/2, and a long clone within the request timeout). (b) Google's external HTTPS load balancer with Cloud Armor, about 18–25 $ a month per environment, if (a) fails a proof. (c) A static address on the VM with Caddy: the VM faces the internet. (d) IAP tunnels: nothing public, but every git command needs a tunnel and cloud sessions could never reach it.
2. **Who may clone.** (a) **Owners only** (my pick): a clone holds every agent's memory and, with this plan, the shared chats, and per-agent access can't be cut out of a git repo (agent-memory.md, Out of scope); matches use-from-your-own-tools' decision 2. (b) Any member with access to every agent. (c) Any member, accepting that a clone shows them agents they can't open in the app.
3. **How git signs in.** (a) **The same OAuth sign-in as `/mcp`** (my pick): a small git credential helper (`npx @ghostaff/git login`, then git asks it) opens `/autorizar`, and the engine trades the person's token for a one-hour Forgejo token of their user; no long-lived secret on a laptop, and leaving the organisation ends it at once. It needs our helper installed. (b) A token made in Ajustes and shown once, kept by git's own credential store: works with any git and in a cloud session's variables, but it is a long-lived secret on disk, revoked by hand.
4. **Which chats go into the record.** (a) **General and every agent's shared chat; never a personal chat** (my pick): General is read by every member, the shared chats by every owner, and the founders' Dirección chat, where the landing was decided, is a shared chat. (b) General only: the safest, but loses the Dirección chat Jaime asked for. (c) Also each person's personal chats, in a folder of theirs: in a one-person space that is what they want, but the history keeps them if a second owner ever joins.
5. **When the files are written.** (a) **When a chat has been quiet for 15 minutes**, on the tick, and the digest added after midnight (my pick: what was said this morning is in the clone this afternoon). (b) Once a day, with the digest: simpler, one commit a day, but today's talk only tomorrow. (c) On every message: a commit per message.
6. **Space «Jaime».** (a) **Stays on GitHub as master** (my pick): it works, and it is the supported «own GitHub» mode. (b) Moves into Forgejo with a mirror back to `jaimerd43/jaime`: one kind of record fewer, but a move that changes how Jaime works for no gain he sees.

## Risks

- **A public door on the store of every organisation.** Smart-HTTP only, sign-in for every request, a collaborator only of one's own records, and the hook as the second wall. Forgejo then needs security updates on a schedule (the flip's Risks).
- **People's pushes break a projection.** A malformed file in `por-decidir/` or `agentes/` from a hand edit: the sync already skips a bad file and says which; the app must show it to an owner, or it is silent.
- **The conversations grow the record.** Text only: the founders' General from 11 to 16 Dec, long voice notes included, is about 60 kB. Years of it stay well under the record store's disk (record-store.md, «Cost and capacity»).
- **A transcript is wrong** («Gustav» for Ghostaff): the file copies what the app shows; fixing transcripts is voice.md's, not this plan's.

## Out of scope

- The accounts' tools from Claude Code (MCP): [use-from-your-own-tools.md](../ongoing/use-from-your-own-tools.md).
- Talking to the agents from Claude Code: the same plan, its step 3.
- A live copy to Drive.
- Órdago's own cut: [ordago-record-flip.md](../ongoing/ordago-record-flip.md).
