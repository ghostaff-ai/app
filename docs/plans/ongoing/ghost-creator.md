# Dress your ghost: a character creator for each agent

**Priority:** medium — Álvaro (2026-12-13): «that would be amazing … really, really good»; it makes each agent feel like the organisation's own, not a stock figure
**Gate:** soak:Álvaro dresses an agent on the beta app (first slice built 2026-12-20)
**Next:** Álvaro tries «Cambiar su aspecto» on the beta app; then the small pictures (below)

Álvaro, 2026-12-13: like a video game's character creator, you change how an agent's ghost looks and give it a look and style of its own, with many options to pick from.

## Built: the first slice (2026-12-20)

- **One base ghost and eight worn parts**, each its own model made on the base, in `apps/mobile/assets/ghosts/parts/` (base 0.8 MB; bun, beret, headphones, collar and tie, scarf, badge, pocket, jacket, 0.3–1.2 MB each; `light_agent.py` on `spike/ghost-retopo`). Bundled for now. The base is the same shape and size as `base.glb`, its eyes where base's are, so it blinks with eyes.json's `base` entry (checked on its texture).
- **Slots, as data in one place**: `packages/shared/src/appearance.ts` (`APPEARANCE_PARTS`): head (Moño, Boina, Cascos), neck (Cuello y corbata, Bufanda, Acreditación), body (Chaqueta, Bolsillo), at most one part a slot. Three slots, no more (Álvaro, 2026-12-20; a «chest» slot lived one day: an old build's `chest` is taken as the part's own slot by `set_agent_appearance` and `appearanceFrom`). He is weighing two slots (head and body); that would be data only. Every two parts that can be worn together are drawn by `design/blender/combos.py` (part of `creator.sh`) to check by eye. The database keeps the same list in `public.ghost_parts`; `apps/engine/test/ghostParts.db.test.ts` fails when the two differ. **A new part** is a line in `APPEARANCE_PARTS`, a row in `ghost_parts` (a migration of its own) and its model in `apps/mobile/lib/team/parts.ts`, which doesn't typecheck without it. Nothing else changes: not the screen, the tool or the renderer.
- **Stored beside `ghost`**: `agents.appearance jsonb`, `{"parts": {"head": "beret", "neck": "scarf"}}` (migration `20261220100000_agent_appearance.sql`). Null is today's behaviour, the agent drawn as its `ghost`; `{"parts": {}}` is the bare base ghost. Readers are tolerant (`appearanceFrom`): an unknown slot or part, or a part in the wrong slot, is left off. Written only by `set_agent_appearance`, owners only, which refuses (22023) an unknown part, a part in another slot (but a badge or pocket under the one-day «chest», taken as its own slot, 20261220200001) or anything but `parts` (pgTAP `agent_appearance.test.sql`).
- **The main agent can propose it** (rule 6): `settings_agent_appearance` («ponle la boina a Finanzas»), only the slots it names, `none` to take one off, `own_ghost` to go back; an owner approves it and it runs as that owner, with «Deshacer». `settings_read` gives each agent's appearance and the parts there are.
- **The screen**: on the agent's sheet, under its job, «Cambiar su aspecto» (owners only) opens `agente/[id]/aspecto`: the live ghost on top, dressed as chosen so far, one row of choices per slot with «Nada», «Guardar», and «Volver a su fantasma de siempre» once it is dressed. Counted as `agente_aspecto` in usage data.
- **Where the dressed ghost shows**: the big live ghost of an agent (its page on a desktop). Everything small (cards, chat, the working bubble, Equipo, the sheet's picture) stays its `ghost`'s picture for now.
- **The name on the badge and pocket** (Álvaro, 2026-12-20): a dressed agent wearing the badge or the pocket has its own name on it, in real 3D letters that sway with the part (Rubik Bold in capitals; navy on the card, dark on the pocket's plate). `design/blender/letters.py` (a step of `creator.sh`) writes the letters (`parts/letters.glb`, about 180 KB) and `name-tags.json` (each letter's metrics as Blender lays text out, and the two spots measured from the parts); `apps/mobile/lib/team/nameTag.ts` lays a name out: shrunk to the width, and a long two-word name on two tight lines that keep the spot's top and bottom room. Every character a Spanish name needs is there; an accent the font lacks falls back to its bare letter.

## Next

1. **The small pictures.** A dressed agent still shows its `ghost`'s PNG wherever it is small. Either the app draws a snapshot of the live ghost once and caches it, or the small ghost is layered 2D pieces: to decide in that slice.
2. **Berto's clean base** replaces the base body later (`parts/base.glb`) without changing the screen; the parts are remade on it if it moves.
3. **Load parts on demand** instead of bundling them, once there are enough that the app's size feels it.
4. **Small debts of the slice**: every dressed ghost shares one blink (its materials are loaded once), so two dressed ghosts live at once blink on each other's beat; and a look approved from the main agent's card reaches the agent's page only when the team is read again (the screen's «Guardar» reads it at once).
5. Then the rest of the idea below (eyes, glow, signature move, a random button, the six ghosts as presets).

## Before this slice

- An agent is drawn as one of six fixed ghosts (`agents.ghost`, a check on `base`, `secretaria`, `incorporacion`, `finanzas`, `redes`, `productor`; migration `20261117000000_agents.sql`). Each is a whole GLB of 1.8–3.2 MB in `apps/mobile/assets/ghosts/`, plus two pictures (normal and `-happy`) used everywhere a ghost is small: cards, chat, the working bubble, Equipo.
- The ghost is picked once, in «Nuevo agente»; nothing changes it afterwards.
- The look rules so far ([gamification.md](gamification.md)): one family, not one body; a glowing iridescent material shared by body, clothes and props; agents told apart by silhouette and props, not colour; expressions from the eyes' shape.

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
- **Size**: parts load on demand, so the app doesn't grow with each new hat.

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
