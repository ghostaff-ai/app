# Escuchar: programmes agents publish, and one player on top

**Summary:** Agents publish episodes into programmes (outbox `.episodio.json` or `publicar_episodio`); people hear them from Decisiones, under Bandejas, through one player on top of every screen.
**Binds:** supabase/migrations/20261218400000_escuchar.sql, apps/engine/src/episodes.ts, apps/engine/src/runOutbox.ts, apps/mobile/lib/player.tsx, apps/mobile/components/player/NowPlaying.tsx, apps/mobile/app/(app)/programa/[id].tsx
**Recheck:** 2027-06-18

**Context.** On 2026-12-18 La Mesa's weekly episodes were loose audios in Productor's chat. Álvaro wanted «a dedicated space more like a spotify player, where you can see the episodes of a podcast», playing on with the app in the background, «on top not on the bottom», inside Decisiones, and published by the agents themselves. Drawn and picked in [Escuchar: los programas de tus agentes](https://claude.ai/artifact/TEvCF4DLu63Hg5k9eQYQVv); built in PRs 340 (data and publishing), 341 (the player) and 342 (the section and the programme's page). La Mesa's three weeks (ES and EN) were moved into the programme on the beta the same day, and Productor's `podcast-semanal` skill publishes through `.episodio.json` since.

**Decision (Álvaro, 2026-12-18).**

1. **Escuchar is a section of Decisiones, below Bandejas, drawn as Bandejas are**: one row per programme with an episode, with how many you haven't heard. Decisiones stays about deciding: no tab, no header button, nothing above the trays; with no trays, «Nada que decidir» still shows above it. On the computer the programmes sit under Decisiones in the sidebar.
2. **A programme's page** (`/programa/<id>`): cover, name, agent, «Seguir» to resume the one left halfway, the language switch, the episodes newest first with new, halfway or heard.
3. **One player for the whole app, on top.** A bar at the top of every phone screen while something plays or is paused halfway, a band across the computer's window; it opens downward into the full player (scrubbing, −15 / +30, speed, language, «Guion», «Ver la decisión», «Todos los episodios»). The chat's audios play through it too, so one thing plays at a time. On Android the bar is drawn over the native headers and the screens are offset under it, because Android's header always adds the status bar's inset itself.
4. **Agents publish.** One set of fields checked once in the engine (`episodes.ts`) for both doors: a runner agent leaves `<nombre>.episodio.json` beside its audios in `~/outbox/`, a chat agent calls `publicar_episodio` on audios already in its chat. A programme is keyed by the name the agent publishes under, lower-cased, so a person's rename keeps the next episode in it. The same date and title published again replaces the episode.
5. **Rules.** A programme is seen by whoever sees its agent; `talk` on the agent renames it and deletes episodes; an agent never deletes one. Progress and «heard» are kept per person in the database. Nothing leaves Ghostaff.

**Known limits.**

- **An episode's audio is heard through its chat message.** The `voice-notes` bucket's read rule (`can_hear_voice_note`) goes by the message a file is named after, so deleting that message leaves the episode silent, and a run launched from someone's own conversation stores its audios there, heard only by who reads it. If it bites, episodes get their own read rule.
- **A deleted episode's audios stay in storage**, as a chat's audios do.
- **The cover**: the data is there ([agent-images](../plans/ongoing/agent-images.md), slice 3: `programs.cover`, `set_program_cover`, the agent's `poner_portada`); the app still draws the programme's name on its agent's colour until its rows and page show the cover.
- **No «Fuentes» on the player**: an episode carries no sources of its own; its script has them.
