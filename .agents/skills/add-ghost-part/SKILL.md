---
name: add-ghost-part
description: Use when Álvaro wants a new thing for the ghosts to wear in the character creator ("add a straw hat", "a medal for the neck"), asks for more ideas or suggestions of parts ("suggest more hats", "what else could they wear", "christmas parts"), or picks ideas on the parts review page. Covers idea → Gemini picture → his pick → Tripo 3D → fit, light copy and combination checks in Blender → the app, with design/parts/ and design/blender/.
---

# Add a part to the ghost creator

The steps, commands and costs are in `design/README.md`, «Adding a new object»; read it first, then
the `creator` entry of `design/blender/assemble.py`. This skill is the order and the judgement calls.

## 1. Ideas

- **He named one** ("a straw hat"): add it to `design/parts/ideas.json` by hand: a short English id
  (`straw-hat`), the slot (head or body: the neck is the body's; ask nothing, pick the one where it is worn), its Spanish
  name, one English sentence describing the object alone, who it suits, `how` (README «Adding a new object», step 6),
  `"status": "suggested"`, `"from": "alvaro"`.
- **He asked for ideas**: `python3 design/parts/suggest.py [per slot] [theme]`. Read what it added and
  delete the weak ones (copies of a part, anything held in the hands, anything over the eyes) before
  spending on pictures. Suggestions are his to judge, so show them all with pictures, not as a list.

## 2. Pictures, then his pick

`python3 design/parts/picture.py <ids…>` (two each, about $0.07 a picture on the default Flash model; keep a batch under 60), then
`review_page.py build`, publish with `publish_files` and declare `{"db": {}}` (a new round may republish
the same artifact: the picks already saved stay). Give him the link; don't open it. Look at the
pictures yourself first: one with text, a character or a cut-off object is drawn again (delete it, re-run).

When he says he's picked: `db_list` the `picks` collection with `as_file`, `review_page.py apply <file>`,
commit `ideas.json`.

## 3. 3D

`python3 design/parts/tripo_api.py <id>` for each picked idea. It needs the secret `tripo-api-key`;
if it is missing, stop and tell him the exact step the script prints (he makes the key, you never see
it). Copy each model to Drive `ghosts/2-tripo/` and mark the idea `3d`.

## 4. Fit, check, ship

README steps 5-10. Start each new line in `AGENTS['creator']` from the most similar existing part's
numbers. Try numbers with `preview.sh <id> <out> [spec.py]` (under a minute), then
`ONLY=<id> PREV=<last out> creator.sh` (2-3 minutes); `page_part.py` puts a try on the review page.
A part that leaves its slot's space (`zones.py`: a head part above the neck's top, a body part below it) fails the run: change the part, not the zones. Run `creator.sh`, look at its `views/` and every pair with the new part yourself, fix what
passes through anything, and put every try in front of him, the worse ones too, with your pick. A
part he likes goes into the app as the README's last step says.

## Landing

`ideas.json` and the scripts are not Markdown or UI, so they go through `pnpm pr:land`, as does a
new part's migration (with its model and picture in `supabase/storage/ghost-parts/`, uploaded to beta first: README
step 10). A Markdown-only change goes straight to `develop`.
