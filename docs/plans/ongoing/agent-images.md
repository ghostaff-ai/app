# Agents make images: collages from the organisation's pictures, and generated ones

**Priority:** high — Álvaro (2026-12-18): «we should wire the agents to an image generation service, and to images so he is able to do a cover for the podcast for example, doesnt need to be always generating it could be doing a collage over the pictures»
**Gate:** none
**Next:** slice 1 (the tools and the daily cap)

Álvaro, 2026-12-18, after the Escuchar design ([escuchar.md](escuchar.md)): a programme needs a cover, and agents can't make images. He asked whether a designer agent is needed. What exists: runner agents have chromium and ffmpeg (`apps/runner/Dockerfile`), so a run can already lay out a page and save it as a PNG through the outbox. There is no way to find the organisation's pictures as such, no guidance for a good cover, and no image generation at all.

## Decisions (Álvaro, 2026-12-18: «go with ur picks»)

1. **No designer agent for now.** By the rule in [agent-sheet.md](../ongoing/agent-sheet.md), a cover is part of the result of the agent whose programme it is (Productor), and a piece is part of Orgánico's. Every agent gets the image tools, plus a shared skill, `diseño`: the organisation's colours, fonts and logo, and how to make a cover or a collage. Dirección's monthly look (`team_shape`) proposes a design helper if visuals start to clash between agents or need one owner.
2. **Generated images come from Google's image model, through the organisation's own Google Cloud in an EU region**, with OpenAI's model as a second maker behind the same tool. Nothing works only with one maker ([own-harness](../../decisions/own-harness.md)). Check that the model is served in an EU region before building. If it isn't, say so in this plan and use the nearest EU option.
3. **A collage comes before generating.** The tool first looks for real pictures (the organisation's Drive, the record) and composes from them. It generates only when none fits, or when asked to.
4. **A daily cap of generated images per organisation**, a setting the main agent can change too (rule 6). Each image is stored as a file with how it was made: the maker and model, the prompt, and the pictures it used.
5. **Covers.** When a programme gets its first episode, its agent makes the cover and asks for it as one decision, the cover on the card. After that, a person changes it on the programme's page (`set_program_cover`).

## Slices

1. **Tools and the cap** (PR):
   - `buscar_imagenes`: the organisation's pictures in its connected Drive and in the record, by words and folder.
   - `componer_imagen`: an HTML layout to a PNG with the organisation's fonts. Runner agents already have chromium; chat agents get it through a run.
   - `generar_imagen`: Vertex AI, with an optional OpenAI key from the vault.
   - The cap and the provenance file, the settings classification, and tests against the real store.
2. **The `diseño` skill and each organisation's brand** (PR, plus the business repo for Órdago's brand): where the brand lives in the record, and the guide every agent reads before making an image.
3. **Covers for programmes** (PR): the first-episode decision with the cover on its card, and La Mesa's cover made by Productor and asked of Álvaro.

## Progress

- [ ] Slice 1
- [ ] Slice 2
- [ ] Slice 3
