#!/usr/bin/env python3
"""The review page where Álvaro picks which ideas go to 3D, and reading his picks back.

    python3 design/parts/review_page.py build <out dir>     # page + small pictures, to publish
    python3 design/parts/review_page.py apply <picks.json>  # his picks into ideas.json

build: every idea with status suggested or picked that has a picture, grouped by slot, each picture
shrunk to 512 px JPEG (ImageMagick), plus index.html (review_page.html beside this script). Publish
<out dir> as a Claude artifact with publish_files and declare `db` on it; republishing the same
artifact keeps the picks already saved.

apply: the page saves one document per idea in its `picks` collection: {"picture": 1|2|0, "note": "…"}.
Read them with the artifact tools' db_list (slug, collection "picks", as_file) and pass that file, or a
plain {"<id>": {"picture": n, "note": "…"}} object. A picked idea gets status `picked` and `picture`;
an idea he looked at and left (picture 0) gets `dropped`, so suggest.py won't offer it again.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).parent
CACHE = Path(os.environ.get("PARTS_CACHE", Path.home() / ".cache/ghostaff-parts"))
PICTURES = Path(os.environ.get("PARTS_PICTURES", CACHE / "pictures"))
IDEAS = Path(os.environ.get("PARTS_IDEAS", HERE / "ideas.json"))


def build(out: Path) -> None:
    ideas = json.loads(IDEAS.read_text())["ideas"]
    (out / "pic").mkdir(parents=True, exist_ok=True)
    drawn_by = {}  # picture.py's log of which model drew which picture
    if (PICTURES / "models.tsv").exists():
        for line in (PICTURES / "models.tsv").read_text().splitlines():
            name, model = line.split("\t")
            drawn_by[name] = model
    shown = []
    for idea in ideas:
        if idea["status"] not in ("suggested", "picked"):
            continue
        pics = sorted(PICTURES.glob(f"{idea['id']}-[0-9].png"))
        if not pics:
            continue
        for pic in pics:
            jpg = out / "pic" / (pic.stem + ".jpg")
            if not jpg.exists():
                subprocess.run(["magick", str(pic), "-resize", "512x512", "-quality", "84", str(jpg)], check=True)
        shown.append({**idea, "pictures": [int(p.stem.rsplit("-", 1)[1]) for p in pics],
                      "models": [drawn_by.get(p.name, "") for p in pics]})
    (out / "ideas.json").write_text(json.dumps(shown, ensure_ascii=False, indent=1))
    (out / "index.html").write_text((HERE / "review_page.html").read_text())
    print(f"{len(shown)} ideas, {sum(len(i['pictures']) for i in shown)} pictures in {out}")


def apply(picks_file: Path) -> None:
    raw = picks_file.read_text()
    picks = {}
    for line in raw.splitlines():  # db_list's file: one {"id", "data", …} per line
        try:
            doc = json.loads(line)
        except json.JSONDecodeError:
            break
        if not (isinstance(doc, dict) and "id" in doc and "data" in doc):
            break
        picks[str(doc["id"]).split("/")[-1]] = doc["data"]
    else:
        raw = ""
    if raw:  # or a plain {"<id>": {"picture": n, "note": "…"}}
        picks = json.loads(raw)
    book = json.loads(IDEAS.read_text())
    known = {i["id"]: i for i in book["ideas"]}
    for pid, pick in picks.items():
        idea = known.get(pid)
        if idea is None:
            print(f"skip {pid}: not in ideas.json")
            continue
        if pick.get("picture"):
            idea.update(status="picked", picture=int(pick["picture"]))
        elif idea["status"] == "suggested":
            idea["status"] = "dropped"
        if pick.get("note"):
            idea["note"] = pick["note"]
        print(f"{pid}: {idea['status']} {idea.get('picture', '')} {pick.get('note', '')}")
    IDEAS.write_text(json.dumps(book, indent=2, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    if len(sys.argv) != 3 or sys.argv[1] not in ("build", "apply"):
        raise SystemExit(__doc__)
    (build if sys.argv[1] == "build" else apply)(Path(sys.argv[2]))
