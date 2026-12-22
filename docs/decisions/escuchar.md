# Escuchar: programmes agents publish, and one player on top

**Summary:** Agents publish episodes into programmes (outbox `.episodio.json` or `publicar_episodio`); people hear them from Decisiones, under Bandejas, through one player on top of every screen.
**Binds:** supabase/migrations/20261218400000_escuchar.sql, supabase/migrations/20261219100000_episode_length.sql, supabase/migrations/20261222800000_episode_numbers_sections.sql, apps/engine/src/episodes.ts, apps/engine/src/runOutbox.ts, apps/engine/src/audioLength.ts, apps/mobile/lib/player.tsx, apps/mobile/components/player/NowPlaying.tsx, apps/mobile/app/(app)/programa/[id].tsx
**Recheck:** 2027-06-18

**Context.** On 2026-12-18 La Mesa's weekly episodes were loose audios in Productor's chat. Álvaro wanted «a dedicated space more like a spotify player, where you can see the episodes of a podcast», playing on with the app in the background, «on top not on the bottom», inside Decisiones, and published by the agents themselves. Drawn and picked in [Escuchar: los programas de tus agentes](https://claude.ai/artifact/TEvCF4DLu63Hg5k9eQYQVv); built in PRs 340 (data and publishing), 341 (the player) and 342 (the section and the programme's page). La Mesa's three weeks (ES and EN) were moved into the programme on the beta the same day, and Productor's `podcast-semanal` skill publishes through `.episodio.json` since.

**Decision (Álvaro, 2026-12-18).**

1. **Escuchar is a section of Decisiones, below Bandejas, drawn as Bandejas are**: one row per programme with an episode, with how many you haven't heard. Decisiones stays about deciding: no tab, no header button, nothing above the trays; with no trays, «Nada que decidir» still shows above it. On the computer the programmes sit under Decisiones in the sidebar.
2. **A programme's page** (`/programa/<id>`): cover with its name and agent beside it, the language switch, the episodes newest first. Each one (Álvaro, 2026-12-22, drawn as B1 in [La lista de episodios](https://claude.ai/artifact/2DzGabqCojna7Hh8AEAsoW)): «Episodio 7 · 21 dic», its title, its summary, and at the foot a dot and its minutes while new, a line and what is left while halfway, or «Escuchado», with a small play at the right. The whole row plays it. The summary is short, as over three lines are cut; it replaces «no summaries» of 2026-12-18. The length is read from the audio's own file when the agent posts it (`audioLength.ts`, kept as `durationMs` in the episode's audios), and an episode without it takes the one the player found (`episode_progress.duration_ms`). A cover never writes the name (2026-12-18).
3. **One player for the whole app, on top.** A bar at the top of every phone screen while something plays or is paused halfway, a band across the computer's window; tapped, the full player rises from the bottom as a sheet only as tall as it needs, dragged down to close (scrubbing, −15 / +30, speed, language, «Guion», «Ver la decisión», «Todos los episodios»; Álvaro, 2026-12-18, closer to Spotify, play first in the bar). The chat's audios play through it too, so one thing plays at a time. On Android the bar is drawn over the native headers and the screens are offset under it, because Android's header always adds the status bar's inset itself.
4. **Agents publish.** One set of fields checked once in the engine (`episodes.ts`) for both doors: a runner agent leaves `<nombre>.episodio.json` beside its audios in `~/outbox/`, a chat agent calls `publicar_episodio` on audios already in its chat. A programme is keyed by the name the agent publishes under, lower-cased, so a person's rename keeps the next episode in it. The same date and title published again replaces the episode.
5. **Rules.** A programme is seen by whoever sees its agent; `talk` on the agent renames it and deletes episodes; an agent never deletes one. Progress and «heard» are kept per person in the database. Nothing leaves Ghostaff.
6. **Episodes are numbered** (Álvaro, 2026-12-22): 1 is the first released, shown over the title in the list («Episodio 7 · 21 dic») and before it everywhere else («7. La semana de la ley»). `episodes.number` is given once by `publish_episode` from `programs.last_number`, so a deleted episode's number is never given again and the others don't move. The one exception is older episodes brought in from elsewhere: publish them, then number the programme once by date, in one statement (the constraint is checked at its end); `last_number` is already right.

   ```sql
   update public.episodes e set number = n.number
   from (select id, row_number() over (order by published_on, created_at) as number
         from public.episodes where program_id = '<programme>') n
   where n.id = e.id;
   ```

7. **An episode comes in sections, as Spotify's chapters** (Álvaro, 2026-12-22): a list under the full player's controls, the one playing marked, a tap jumps there, and gaps on the line where each starts. Each has its fixed name, the same every episode, which gives the show its structure, and a topic of a few words saying what it is about this time. They belong to each audio, as each language has its own times, and are optional. The agent sends them as `secciones`, `inicio` in seconds, measured when the audio is made and never guessed.

**Known limits.**

- **An episode's audio is heard through its chat message.** The `voice-notes` bucket's read rule (`can_hear_voice_note`) goes by the message a file is named after, so deleting that message leaves the episode silent, and a run launched from someone's own conversation stores its audios there, heard only by who reads it. If it bites, episodes get their own read rule.
- **A deleted episode's audios stay in storage**, as a chat's audios do.
- **The cover**: the data is there ([agent-images](../plans/ongoing/agent-images.md), slice 3: `programs.cover`, `set_program_cover`, the agent's `poner_portada`); the app still draws the programme's name on its agent's colour until its rows and page show the cover.
- **No «Fuentes» on the player**: an episode carries no sources of its own; its script has them.
