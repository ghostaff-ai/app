# Agents make images: collages from the organisation's pictures, and generated ones

**Priority:** high — Álvaro (2026-12-18): «we should wire the agents to an image generation service, and to images so he is able to do a cover for the podcast for example, doesnt need to be always generating it could be doing a collage over the pictures»
**Gate:** none
**Next:** slice 3's app part (the cover on Escuchar's rows and page)

Álvaro, 2026-12-18, after the Escuchar design ([the Escuchar decision](../../decisions/escuchar.md)): a programme needs a cover, and agents can't make images. He asked whether a designer agent is needed. What exists: runner agents have chromium and ffmpeg (`apps/runner/Dockerfile`), so a run can already lay out a page and save it as a PNG through the outbox. There is no way to find the organisation's pictures as such, no guidance for a good cover, and no image generation at all.

## Decisions (Álvaro, 2026-12-18: «go with ur picks»)

1. **No designer agent for now.** By the rule in [agent-sheet.md](../ongoing/agent-sheet.md), a cover is part of the result of the agent whose programme it is (Productor), and a piece is part of Orgánico's. Every agent gets the image tools, plus a shared skill, `diseño`: the organisation's colours, fonts and logo, and how to make a cover or a collage. Dirección's monthly look (`team_shape`) proposes a design helper if visuals start to clash between agents or need one owner.
2. **Generated images come from Google's image model, through the organisation's own Google Cloud in an EU region**, with OpenAI's model as a second maker behind the same tool. Nothing works only with one maker ([own-harness](../../decisions/own-harness.md)). Check that the model is served in an EU region before building. If it isn't, say so in this plan and use the nearest EU option.
3. **A collage comes before generating.** The tool first looks for real pictures (the organisation's Drive, the record) and composes from them. It generates only when none fits, or when asked to.
4. **A daily cap of generated images per organisation**, a setting the main agent can change too (rule 6). Each image is stored as a file with how it was made: the maker and model, the prompt, and the pictures it used.
5. **Covers.** When a programme gets its first episode, its agent makes the cover and asks for it as one decision, the cover on the card. After that, a person changes it on the programme's page (`set_program_cover`).
6. **JPEG for covers and photo-like pieces** (Álvaro, 2026-12-24); PNG for text, logos and anything transparent. A 1400×1400 cover with a photo goes from about 2.9 MB to 0.3 MB; flat text saves nothing. `generar_imagen` takes `formato`, and the `diseno` skill says which extension to save. Nothing already stored is converted.

## What was checked (2026-12-18)

- **The EU model.** Real calls on ghostaff-beta: `gemini-2.5-flash-image` answers with an image in `europe-west1` and `europe-west4`, and not on the `eu` multi-region endpoint. The newer Gemini image models (`gemini-3-pro-image`, `gemini-3.1-flash-image`, `gemini-3.1-flash-lite-image`) answer only on `global`, which may process outside the EU. Imagen 4 is being discontinued. So the engine uses `gemini-2.5-flash-image` in `europe-west4`. Google lists its retirement for 2027-03-15: before then, move to the first newer model served in an EU region (`ENGINE_IMAGE_MODEL` changes it without a deploy of code).
- **How agents reach Google.** An organisation has one Google Cloud account of its own (`cloud_accounts`, `cloudAccounts.ts`); the engine mints its tokens. Images are made as that account, in the project an owner names (`image_settings.project`), which must give it `roles/aiplatform.user`. No Ghostaff project pays for an organisation's images.
- **OpenAI** (`gpt-image-2.6-flare`) is used only when no project is named and the organisation connected an OpenAI key. OpenAI keeps no EU region for images by default: it is the second maker, not the default.
- **JPEG from each maker** (2026-12-24, from their documentation, no paid call made). OpenAI takes `output_format` and `output_compression`. Google documents `imageOutputOptions` for its Gemini image models but does not name `gemini-2.5-flash-image`, so a 400 is asked once more without it and logged as `engine.images.jpeg.refused`: look for that line after the first `jpg` on beta.
- **OpenAI's model since 2026-12-25: `gpt-image-2.6-flare`.** `gpt-image-1` was shut down on 2026-10-23. OpenAI's pages give the same three sizes and `medium` quality at 0.034–0.043 $ an image (0.042–0.063 $ before). No paid call has been made: check the first image an organisation with only an OpenAI key asks for. OpenAI may ask that organisation to verify itself before its image models answer.

## Scope changes in slice 1

- **No `buscar_imagenes` yet.** The engine has no Drive connector to search (an agent's Google tools are Calendar and Cloud), and the record's pictures are already files a run reads. It comes with a Drive connector; until then the `diseño` skill says where to look in the record.
- **No `componer_imagen` in the engine.** A run already lays out HTML and saves it with chromium; the `diseño` skill (slice 2) is the guide. A chat agent that needs a collage starts a run.
- **The cap's setting is `settings_images`**, which Dirección proposes and an owner approves (rule 6). A screen for it can come later.

## Slices

1. **Tools and the cap** (PR):
   - `buscar_imagenes`: the organisation's pictures in its connected Drive and in the record, by words and folder.
   - `componer_imagen`: an HTML layout to a picture with the organisation's fonts. Runner agents already have chromium; chat agents get it through a run.
   - `generar_imagen`: Vertex AI, with an optional OpenAI key from the vault.
   - The cap and the provenance file, the settings classification, and tests against the real store.
2. **The `diseño` skill and each organisation's brand** (PR, plus the business repo for Órdago's brand): where the brand lives in the record, and the guide every agent reads before making an image.
3. **Covers for programmes** (PR): the first-episode decision with the cover on its card, and La Mesa's cover made by Productor and asked of Álvaro.

## Progress

- [x] Slice 1: `generar_imagen` in chats and runs, `image_settings` / `image_generations`, `settings_images` (`apps/engine/src/images.ts`)
- [x] Slice 2: the platform's `diseno` skill in every runner (`apps/runner/skills/`), read by Claude Code and our harness; each organisation's brand in its record's `identidad.md` (Órdago's from its app's colours and fonts)
- [x] Slice 3 (engine and data): `programs.cover`, `set_program_cover`, the agent's `poner_portada` (`apps/engine/src/covers.ts`), and a card's `medios: imagen:<name>` (an image the card's agent posted, signed from Ghostaff's bucket). Left: the app draws the cover on Escuchar's rows and the programme's page, and lets a person pick another (`setProgramCover`), once Escuchar's slice 3 has landed
