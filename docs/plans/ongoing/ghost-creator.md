# Dress your ghost: a character creator for each agent

**Priority:** medium — Álvaro (2026-12-13): «that would be amazing … really, really good»; it makes each agent feel like the organisation's own, not a stock figure
**Gate:** soak:Álvaro dresses an agent on the beta app (first slice built 2026-12-20)
**Next:** Álvaro tries «Cambiar su aspecto» on the beta app; then the small pictures (below)

Álvaro, 2026-12-13: like a video game's character creator, you change how an agent's ghost looks and give it a look and style of its own, with many options to pick from.

## Built: the first slice (2026-12-20)

- **One base ghost and its worn parts**, each its own model made on the base (`light_agent.py` on `spike/ghost-retopo`). The base (0.8 MB) is bundled in `apps/mobile/assets/ghosts/parts/`, so a fresh install shows a ghost at once; it is `base.glb`'s ghost with its head made upright (2026-12-22, `STRAIGHTEN` in `assemble.py`), so it blinks with eyes.json's `dressed` entry.
- **The parts are downloaded, not bundled** (2026-12-20), so the app doesn't grow with them (it shed 4.1 MB) and a new part needs no new build. `scripts/ghost-parts.sh` squeezes each for phones (4.1 → 2.3 MB for the eight: quantized geometry three.js reads as it is, pictures at most 512 pixels; Draco, meshopt and KTX2 need WebAssembly, which the phone lacks) into `supabase/storage/ghost-parts/<part>-<sha256's first 12>.glb`; `bash scripts/ghost-parts.sh upload beta|prod` puts that folder into the environment's public bucket `ghost-parts` (service-role key from Secret Manager), and each deploy checks every file is served before its migrations (`deploy.yml`), stopping if one isn't. **Production needs `upload prod` before the release that carries this** (a founder's step). A file's name changes with its content, so no cache serves a stale part. The app keeps each part on the phone once downloaded (`partModel.native.ts`, in the app's cache; the web leaves it to the browser's cache), shows the ghost without a part while it comes, and says under the ghost on «Cambiar su aspecto» one that didn't come.
- **Slots and parts, as data in one place**: `public.ghost_parts` (each part's slot, its name in Spanish, its `position` in its row, its `model` file and `model_bytes`), read by anyone signed in (`listGhostParts`) and written only by migrations: the screen, the renderer, the main agent's tool and `set_agent_appearance` all read it. Today head (Moño, Boina, Cascos, Gorro de fiesta) and body (Cuello y corbata, Bufanda, Acreditación, Chaqueta, Bolsillo, Pajarita, Cámara, Chaleco, Capa), at most one part a slot. The slots stay in code (`APPEARANCE_SLOTS`): two, head and body (Álvaro, 2026-12-21: «the neck is also the body»; migration `20261221100000_ghost_parts_two_slots.sql`). A neck slot lived two days and a «chest» slot one: the migration moved every saved look into two slots, keeping the body's part when a look had one on the neck and one on the body (`appearance_in_two_slots`), and `set_agent_appearance` refuses a neck or chest part with words that say why, so a build with three slots draws every look but can't save a neck part (accepted: only the team uses the app). A proposal or «Deshacer» saved before that names the neck is taken as the body's by `settings_agent_appearance`. The design side checks each part stays in its slot's space, head above the neck's top and body below it (`design/blender/zones.py`). Every two parts that can be worn together are drawn by `design/blender/combos.py` (part of `creator.sh`) to check by eye. **A new part** is its file (`scripts/ghost-parts.sh squeeze`, then `upload`) and its row in `ghost_parts`, in a migration of its own; `apps/engine/test/ghostParts.db.test.ts` fails when the rows and the folder differ. Nothing else changes: not the app, the screen, the tool or the renderer. A build from before the download (2026-12-20) keeps its eight bundled parts and its own list, and never sees a newer part.
- **Stored beside `ghost`**: `agents.appearance jsonb`, `{"parts": {"head": "beret", "body": "scarf"}}` (migration `20261220100000_agent_appearance.sql`). Null is today's behaviour, the agent drawn as its `ghost`; `{"parts": {}}` is the bare base ghost. Readers are tolerant: `appearanceFrom` leaves off an unknown slot, and `wornOf` a part the list doesn't have or one in the wrong slot. Written only by `set_agent_appearance`, owners only, which refuses (22023) an unknown part, a part in another slot, a neck or chest part (20261221100000) or anything but `parts` (pgTAP `agent_appearance.test.sql`).
- **The main agent can propose it** (rule 6): `settings_agent_appearance` («ponle la boina a Finanzas»), only the slots it names, `none` to take one off, `own_ghost` to go back; an owner approves it and it runs as that owner, with «Deshacer». `settings_read` gives each agent's appearance and the parts there are.
- **The screen**: on the agent's sheet, under its job, «Cambiar su aspecto» (owners only) opens `agente/[id]/aspecto`, a game-style character creator (Álvaro, 2026-12-25: «arrows on the head and bottom to move, and a random button to change the aspect fully»): the live ghost, bigger than elsewhere (zoom 1.25), dressed as chosen so far, with a pair of arrows just beside its head and another beside its body that step that slot through «Nada» and its parts in the list's order, wrapping round (no words for what it wears: the ghost shows it, and the arrows say it to a screen reader); «Al azar» just above «Guardar», a part in every slot and never the same outfit twice running; «Guardar», after which the ghost spins once before the screen closes (not when the phone asks for less motion); and «Volver a su fantasma de siempre» once it is dressed (Álvaro, 2026-12-25: no line of what it wears, no «Hasta que guardes…», the arrows close to the ghost, «Al azar» right above «Guardar», the ghost bigger, a spin on saving). Counted as `agente_aspecto` in usage data.
- **Where the dressed ghost shows**: the big live ghost of an agent (its page on a desktop). Everything small (cards, chat, the working bubble, Equipo, the sheet's picture) stays its `ghost`'s picture for now.
- **The name on the badge and pocket** (Álvaro, 2026-12-20): a dressed agent wearing the badge or the pocket has its own name on it, in real 3D letters that sway with the part (Rubik Bold in capitals; navy on the card, dark on the pocket's plate). `design/blender/letters.py` (a step of `creator.sh`) writes the letters (`parts/letters.glb`, about 180 KB) and `name-tags.json` (each letter's metrics as Blender lays text out, and the two spots measured from the parts); `apps/mobile/lib/team/nameTag.ts` lays a name out: shrunk to the width, and a long two-word name on two tight lines that keep the spot's top and bottom room. Every character a Spanish name needs is there; an accent the font lacks falls back to its bare letter.

## Next

1. **The small pictures.** A dressed agent still shows its `ghost`'s PNG wherever it is small. Either the app draws a snapshot of the live ghost once and caches it, or the small ghost is layered 2D pieces: to decide in that slice.
2. **Berto's clean base** replaces the base body later (`parts/base.glb`) without changing the screen; the parts are remade on it if it moves.
3. **Small debts of the slice**: every dressed ghost shares one blink (its materials are loaded once), so two dressed ghosts live at once blink on each other's beat; and a look approved from the main agent's card reaches the agent's page only when the team is read again (the screen's «Guardar» reads it at once).
4. **A name on a new part**: the spots the name goes on (`name-tags.json`) and the letters are bundled, so a new part that carries the agent's name still needs a build; any other part needs none.
5. **More parts, many of them** (Álvaro, 2026-12-20): the process is in `design/README.md`, «Adding a new object», and the `add-ghost-part` skill: ideas (his, or Gemini's from `design/parts/suggest.py`) → two pictures each from Gemini → he picks on a review page → Tripo's API → `creator.sh`. First round: 33 ideas, 11 a slot ([review page](https://claude.ai/artifact/S3ZHZYtxFuhGMjsD1wVvqG)). Waits on a Tripo API key (secret `tripo-api-key`). Parts download from the server, so the app's size stays flat as they grow.
6. **Four parts still to rework** (Álvaro, 2026-12-25: «the ones to confirm should be left as a future plan»): the sash's rosette, the jacket, the lab coat and the travel pillow. Each is in the app in its round 22 version (the lab coat in round 21's), and all the other parts are confirmed. Smoothing the whole part trades one spot's noise for another's softness, so the next round starts from what Álvaro picks and marks on the [3D page](https://claude.ai/artifact/CLgHZKKXKHZocavbsj7S68): every past version of the four is under «To confirm», and «Mark noise» saves where the noise is to its `marks` collection (points in the part glb's own frame, y up; Blender's is (x, −z, y)).
   - **Smoothing only where marked**: `polish_marks` in `design/blender/assemble.py` on branch `feat/parts-local-polish` (pushed, not merged). It leaves everything outside the marks untouched, but on deep dents it still leaves a flat patch with a rim; to tune on his real marks and on the full-detail fit.
   - **The pillow is a near-mirror** (roughness 0.07, metallic 0.82), which is why its dents show in the app's room light and not in the grey-lit renders. A matte material, as fabric would be, hides most of it at no size cost (needs his yes); rebuilding it as a clean tube swept along its centre line, as the top hat's crown was, is the other way.
   - **The coats' left sleeve dents** come from fitting the sleeve to the dense arm, not from the coat's surface; more smoothing doesn't remove them, a different sleeve fit or a regenerated sleeve would.
7. Then the rest of the idea below (eyes, glow, signature move, a random button, the six ghosts as presets).

## Before this slice

- An agent is drawn as one of six fixed ghosts (`agents.ghost`, a check on `base`, `secretaria`, `incorporacion`, `finanzas`, `redes`, `productor`; migration `20261117000000_agents.sql`). Each is a whole GLB of 1.8–3.2 MB in `apps/mobile/assets/ghosts/`, plus two pictures (normal and `-happy`) used everywhere a ghost is small: cards, chat, the working bubble, Equipo.
- The ghost is picked once, in «Nuevo agente»; nothing changes it afterwards.
- The look rules so far ([gamification.md](../ideas/gamification.md)): one family, not one body; a glowing iridescent material shared by body, clothes and props; agents told apart by silhouette and props, not colour; expressions from the eyes' shape.

## The idea

A screen on the agent's card, «Cambiar su aspecto», with the live ghost on top and the parts below, each a short row of choices:

1. **Body**: the base shape and its hem.
2. **Eyes**: the shape set (round, sleepy, sharp…), which still carries the expressions.
3. **On the head**: hat, cap, headphones, glasses, nothing.
4. **Clothes**: collar, tie, scarf, jacket, nothing.
5. ~~In the hands~~: dropped (Álvaro, 2026-12-17). Objects held in the hands need hand poses and animation of their own; the creator offers only what is worn.
6. **Glow**: the gradient's hues, if colour is allowed back in (below).
7. **Signature move**: the little animation it does when it finishes.

A random button, and the six ghosts of today as starting presets.

## How it could fit

- **One base, many parts.** Only the modular model makes this possible: today each ghost is one welded mesh. With the base body, the eyes as shape keys and each object apart, an appearance is a list of parts loaded onto one body, and every part works on every agent.
- **Stored beside `ghost`, not instead of it** (add before remove): an `appearance` jsonb on `agents`, readers tolerant (an unknown part is left off, a missing appearance falls back to `ghost`), so installed apps keep working.
- **The main agent can change it too** (code rule 6): «ponle gafas a Finanzas» in the chat, as a proposal an owner approves, through the same service function as the screen.
- **The small pictures**: every combination can't ship as a PNG. Either the app draws a snapshot of the live ghost once and caches it, or the small ghost is layered 2D pieces. To decide in the first technical slice.
- **Size**: parts load on demand, so the app doesn't grow with each new hat (built 2026-12-20, above).

## Who makes the parts (Álvaro, 2026-12-17)

The creator is for the agents' ghosts (Álvaro, 2026-12-17), not human characters.

- **A tool makes the light copies.** Tested on Finanzas and its three objects (`design/blender/retopo.py` and `compare.py` on branch `spike/ghost-retopo`, [results page](https://claude.ai/artifact/NiVzRGYckAQZeDoqmtBYzY)): Tripo's original cut to 8,000 triangles with its detail baked into pictures is 1.1 MB and closer to the original than today's 60,000-triangle, 3.2 MB phone copy. Objects at 1,500 triangles are 250–350 KB. Every rigid part (hats, glasses, hand-held objects) can come from Tripo through this tool.
- **A person does what bends.** Blender's automatic even grid (QuadriFlow) tears the eye rims and collar until about 58,000 triangles, and a skeleton needs that even grid. So the hire is a **retopology and rigging** freelancer (or Berto) for the base ghost's clean grid around the eyes and hem, its skeleton and eye shapes, and clothes that move (hair, dress, tracksuit). Estimate: €500–1,500 for that part, against €5,000–8,000 for a character artist designing everything from zero.
- **Worn parts only, tested (2026-12-17).** The base ghost (0.9 MB with its arms) and six worn parts (bun, beret, headphones, collar and tie, scarf, jacket) at 0.2–0.8 MB each, every part its own node to switch on and off, on the [results page](https://claude.ai/artifact/NiVzRGYckAQZeDoqmtBYzY) (`light_agent.py` on `spike/ghost-retopo`). Parts made alone in Tripo stay crisp, unlike objects painted into a whole ghost. Still to fix: where the headphones and beret sit.
- **Each part is its own Tripo model**, made on the base ghost so it fits; today's whole ghosts are one welded mesh each.

## Decided (Álvaro, 2026-12-20)

- **No colour for now**: parts keep the shared glow; agents still differ by silhouette and props.
- **Owners only** change an agent's look, or the main agent with an owner's approval.
- **Every part free** from day one; nothing unlocked by level or milestones.

## Still open, for Álvaro (how people will feel it)

- **How much a business user wants this**, and whether it stays one tap away so it never gets in the way of the work. The visits to `agente_aspecto` will say part of it.
