#!/usr/bin/env python3
"""Draw a picture of each idea's object alone, with Gemini on Vertex AI, ready for Tripo's image-to-3D.

    python3 design/parts/picture.py [ids…]          # every idea with status suggested or picked
    PARTS_VARIANTS=2 python3 design/parts/picture.py party-hat crown

Reads design/parts/ideas.json; writes <out>/<id>-<n>.png (out: PARTS_PICTURES, default
~/.cache/ghostaff-parts/pictures). A picture already there is skipped, so a re-run draws only what is
missing; delete one to draw it again. The style comes from the pictures Gemini drew for today's parts
(Drive ghosts/1-referencias/objetos/, fetched once into ~/.cache/ghostaff-parts/ref/), sent first.
Cost at 1K (2026-12-20): about $0.07 a picture on Flash, $0.13 on Pro. Each picture's model goes in
<out>/models.tsv, which the review page shows.
"""
from __future__ import annotations

import base64
import json
import os
import subprocess
import sys
from pathlib import Path

from vertex import answer_parts, generate

HERE = Path(__file__).parent
# Flash by default: in the first round (2026-12-20) it drew as well as Pro, at about half the price, and Pro's
# quota let about one picture a minute through. PARTS_IMAGE_MODEL=gemini-3-pro-image for Pro.
MODEL = os.environ.get("PARTS_IMAGE_MODEL", "gemini-3.1-flash-image")
CACHE = Path(os.environ.get("PARTS_CACHE", Path.home() / ".cache/ghostaff-parts"))
OUT = Path(os.environ.get("PARTS_PICTURES", CACHE / "pictures"))
REF = CACHE / "ref"
# Two of today's parts as Gemini drew them: one plain (the beret), one patterned (the scarf).
REFERENCES = ["beret.png", "scarf.png"]

STYLE = """The attached pictures are a STYLE reference only: copy their soft, glossy, iridescent material \
(blue, violet and pink sheen, like a toy made of smooth candy plastic), their clean studio light and their plain \
pure white background. Do not draw the objects in them.

Draw ONE new object: {object}.

It is a wearable accessory for a small, rounded, cute ghost character, so keep it chunky, rounded and simple, with \
soft bevelled edges and no thin or fiddly parts. Show the object alone, whole and uncropped, centred, in a front \
three-quarter view from slightly above, on a plain pure white background, with no floor shadow, no character, no \
head or body, no hands, and no text, letters, numbers or logos. One clear silhouette with nothing overlapping it: \
the picture will be turned into a 3D model."""


def references() -> list[dict]:
    missing = [n for n in REFERENCES if not (REF / n).exists()]
    if missing:
        REF.mkdir(parents=True, exist_ok=True)
        for name in missing:
            subprocess.run(["rclone", "copy", f"drive-ghostaff:ghosts/1-referencias/objetos/{name}", str(REF)], check=True)
    return [{"inlineData": {"mimeType": "image/png", "data": base64.b64encode((REF / n).read_bytes()).decode()}} for n in REFERENCES]


def draw(idea: dict, seed: int, refs: list[dict]) -> bytes:
    config = {"responseModalities": ["IMAGE"], "imageConfig": {"aspectRatio": "1:1", "imageSize": "1K"}, "seed": seed}
    data = generate(MODEL, refs + [{"text": STYLE.format(object=idea["object"])}], config)
    for part in answer_parts(data):
        inline = part.get("inlineData") or part.get("inline_data")
        if inline:
            return base64.b64decode(inline["data"])
    raise SystemExit(f"{idea['id']}: no picture in the answer: {json.dumps(data)[:600]}")


def main() -> None:
    ideas = json.loads((HERE / "ideas.json").read_text())["ideas"]
    wanted = set(sys.argv[1:])
    unknown = wanted - {i["id"] for i in ideas}
    if unknown:
        raise SystemExit(f"not in ideas.json: {', '.join(sorted(unknown))}")
    todo = [i for i in ideas if i["id"] in wanted] if wanted else [i for i in ideas if i["status"] in ("suggested", "picked")]
    variants = int(os.environ.get("PARTS_VARIANTS", "2"))
    OUT.mkdir(parents=True, exist_ok=True)
    refs = references()
    drawn = 0
    for idea in todo:
        for n in range(1, variants + 1):
            target = OUT / f"{idea['id']}-{n}.png"
            if target.exists():
                continue
            target.write_bytes(draw(idea, seed=n, refs=refs))
            with open(OUT / "models.tsv", "a") as log:  # which model drew which picture
                log.write(f"{target.name}\t{MODEL}\n")
            drawn += 1
            print(f"drew {target}", flush=True)
    print(f"{drawn} new pictures with {MODEL} in {OUT}")


if __name__ == "__main__":
    main()
