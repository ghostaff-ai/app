# Escuchar: the programmes agents publish, and a player that goes with you

**Priority:** high — Álvaro (2026-12-18): «a dedicated space more like a spotify player, where you can see the episodes of a podcast […] something that keeps playing properly if i change focus»
**Gate:** none
**Next:** slice 1 (programmes and episodes in the database, the agent's tool, La Mesa's six episodes moved in)

Álvaro, 2026-12-18, after La Mesa became a skill of Productor and its six episodes were copied into Productor's chat: an audio in a chat is not a programme. He wants each programme with its episodes, a player that keeps playing across the app, «on top not on the bottom», inside Decisiones, and «the agents should be able to publish episodes into the system». Drawn and picked in [Escuchar: los programas de tus agentes](https://claude.ai/artifact/TEvCF4DLu63Hg5k9eQYQVv): «i like everything», and for the way in, «something in the style of d, but […] same way as bandejas same ui, and each element in the section is one podcast program».

## Decisions (Álvaro, 2026-12-18)

1. **Escuchar is a section of Decisiones, below Bandejas, drawn as Bandejas are** (`ListSection`): one row per programme (its cover, its name, its agent, how many episodes you haven't heard), with a one-line footer. Decisiones stays about deciding: no tab, no header button, nothing above the trays. A row opens the programme. A programme with no episode doesn't show; neither does the section with no programme.
2. **A programme's page** (artboard «La página del programa»): its cover, name, agent, one line about it, «Seguir: <date>» to resume the one left halfway, the language switch when its episodes come in more than one, and the episodes newest first, each with its date, its two-line summary and whether you've heard it (new, halfway, heard).
3. **One player for the whole app, on top.** While something plays, or is paused halfway, a dark bar sits at the top of every screen (pause, close, a thin progress line). Tapping it opens the full player downward: cover, scrubbing, −15 / +30 s, speed, language, «Guion», «Fuentes», «Todos los episodios». On the computer it is a band across the top. It keeps playing with the app in the background or the phone locked, as the chat's audios do today. The chat's audios play through it too, so one thing plays at a time.
4. **What the episode asks for is on the player.** An episode can name the decision it ends with; the player shows its question and «Ver la decisión», which opens it in Decisiones.
5. **Agents publish episodes.** A tool, `publicar_episodio`: the programme, the title, the date, one audio per language, a summary of at most two lines, the script's path in the record, and optionally the decision it asks for. Ghostaff creates the programme with its first episode. The agent's chat gets one line linking to the episode, not the loose audio. Runner agents publish through the run outbox with the same fields; chat agents with the tool.
6. **Rules.** A programme is seen by whoever can see its agent. A person (`talk` on the agent) can rename it, change its cover, and delete an episode; an agent never deletes one. Nothing leaves Ghostaff (no public feed, no Spotify). Each person's progress and «heard» are kept per person in the database, so the phone and the computer agree.
7. **La Mesa's six episodes** in Productor's chat (30 Nov, 7 Dec, 14 Dec, ES and EN) become the programme's first three episodes, with their summaries from the scripts (`podcast/episodes/*.md` in Órdago's record); the chat messages stay.

The cover: until the images work lands (a separate plan), a programme's cover is its name on its agent's colour, as drawn.

## Slices

1. **Data and publishing** (PR): tables `programs` and `episodes` (`org_id`, row-level security, read by who sees the agent), `episode_progress` (person, episode, position, heard); `rename_program`, `set_program_cover`, `delete_episode`, `save_episode_progress` as `security definer`, classified in `settings.ts`; pgTAP for another organisation's member. The engine's `publicar_episodio` for chat agents and the outbox's episode fields for runner agents (files in the `voice-notes` bucket under the programme's folder), the chat's link line. Productor's `podcast-semanal` skill publishes through it (business repo). The six episodes moved in by a one-off script run with `db-admin.sh`.
2. **The global player** (PR, native: a new beta build if `expo-audio`'s background session needs it): playback lifted from the chat bubble into one provider at the app's root (`lib/playback.ts` grows into it), the top bar on every screen and the full player, the chat's audios through it, progress saved to `episode_progress` (local `audioPositions` kept for the chat's voice notes).
3. **Escuchar in Decisiones and the programme's page** (Visual): the section under Bandejas, the page, the desktop band and sidebar entry. Maestro: open the programme, play, leave to Equipo, the bar is still there.

## Known gaps

- **The cover.** No `set_program_cover` yet: a programme's cover is its name on a colour until the images work (its own plan) gives agents a way to make one and people a way to pick it.
- **An episode's audios are files of the chat the run answered in.** A run launched from someone's own conversation stores them there, and only who may read that conversation can hear them. Routines (La Mesa's case) answer in the agent's chat, which everyone who sees the agent reads.
- **A deleted episode's audios stay in storage**, as a chat's audios do when a message goes.

## Progress

- [x] Slice 1 — `20261218400000_escuchar.sql`: `programs` (keyed by the name the agent publishes under, lower-cased, so a person's rename keeps the agent's next episode in it), `episodes` (one row per date and title, published again = replaced), `episode_progress` (per person; heard stays heard); `rename_program`, `delete_episode`, `save_episode_progress` for people, `publish_episode` for the engine only; pgTAP `escuchar.test.sql`. The engine's `episodes.ts`: the fields checked once for both doors; a runner agent leaves `<nombre>.episodio.json` in ~/outbox/ (the runner sends it as `application/vnd.ghostaff.episode+json`, the engine checks it on upload and tells the chat what to fix), and at the report the audios it names become the episode, with one line in the chat; a missing audio or a failed publish leaves the audios loose with a line saying why. A chat agent publishes audios already in its chat with `publicar_episodio`, found by their titles. The app's services: `listPrograms`, `saveEpisodeProgress`, `renameProgram`, `deleteEpisode`, `episodeDecisionId` (`packages/shared/src/programs.ts`).
- [ ] Slice 2
- [ ] Slice 3
