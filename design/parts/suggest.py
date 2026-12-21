#!/usr/bin/env python3
"""Suggest new worn parts for the character creator, with Gemini on Vertex AI, into ideas.json.

    python3 design/parts/suggest.py                  # 4 more ideas for each slot
    python3 design/parts/suggest.py 6 christmas      # 6 a slot, on a theme

Gemini sees the parts the app already has (public.ghost_parts, as its migrations leave it) and every idea already in
ideas.json, whatever its status (a dropped one stays there so it is not suggested again), and adds new
ones with status `suggested`. Next: picture.py draws them, review_page.py shows them to Álvaro.
A fraction of a cent a run.
"""
from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path

from vertex import answer_parts, generate

HERE = Path(__file__).parent
ROOT = HERE.parent.parent
MODEL = os.environ.get("PARTS_TEXT_MODEL", "gemini-3.5-flash")
SLOTS = {"head": "on the head", "body": "on the body: round the neck, hanging from it onto the chest, or worn on the torso, back or waist"}

BRIEF = """Ghostaff gives a small company a team of AI agents, each drawn as a cute, rounded, glossy ghost: a \
dome-shaped head and body in one piece, two black oval eyes, two stubby arms, a wavy hem, no legs, no mouth, no \
nose, no ears. Agents work in departments (Dirección, Finanzas, Marketing, Ventas, Atención al cliente, Recursos \
Humanos, Legal, Operaciones, I+D, Incorporación…). A character creator lets the company dress each agent's ghost \
with one worn part in each of two slots: head and body (the neck is the body's). Nothing is held in the hands.

Parts the app already has: {have}.
Ideas already made or rejected (do not repeat them or near copies): {ideas}.

Suggest {count} NEW fun parts for the {slot} slot ({where}){theme}. Each must be a single rigid-looking object that \
a 3D generator can make from one picture: chunky, simple, readable as a small silhouette on a phone, no text or \
logos, nothing transparent, nothing that covers the eyes, no hair. Name no colours: every part takes the ghosts' \
shared glossy iridescent look. Mix office and department jokes with playful \
ones. For each give: id (lowercase-hyphen English slug), name (short Spanish name as the app would show it), \
object (one English sentence describing the object alone, for an image model), why (who it suits, short English), \
how (one of: cap = sits on the crown like a hat, perch = rests on the head, ears = goes over the sides of the head, \
wear = wraps round the body or neck, put = sits at one point on the front, such as a medal or a camera on the chest)."""

SCHEMA = {"type": "ARRAY", "items": {"type": "OBJECT", "required": ["id", "name", "object", "why", "how"], "properties": {
    "id": {"type": "STRING"}, "name": {"type": "STRING"}, "object": {"type": "STRING"}, "why": {"type": "STRING"},
    "how": {"type": "STRING", "enum": ["cap", "perch", "ears", "wear", "put"]}}}}


def app_parts() -> dict[str, str]:
    """{part id: slot} of public.ghost_parts, the one list of parts, as its migrations leave it (read as combos.py does)."""
    slot = r"'(head|neck|body|chest)'"
    parts: dict[str, str] = {}
    for path in sorted((ROOT / "supabase/migrations").glob("*.sql")):
        sql = path.read_text()
        if "public.ghost_parts" not in sql:
            continue
        for part, s in re.findall(r"\(\s*'([a-z0-9-]+)',\s*" + slot, sql):
            if part not in ("head", "neck", "body", "chest"):  # a slot list, ('head', 'neck', …), is no part
                parts[part] = s
        for s, part in re.findall(r"set slot = " + slot + r" where part = '([a-z0-9-]+)'", sql):
            parts[part] = s
    return parts


def main() -> None:
    count = int(sys.argv[1]) if len(sys.argv) > 1 else 4
    theme = f", on the theme «{' '.join(sys.argv[2:])}»" if len(sys.argv) > 2 else ""
    path = Path(os.environ.get("PARTS_IDEAS", HERE / "ideas.json"))
    book = json.loads(path.read_text())
    have = app_parts()
    if not have:
        raise SystemExit("found no parts in the ghost_parts migrations: has their shape changed? (see combos.py)")
    taken = set(have) | {i["id"] for i in book["ideas"]}
    added = []
    for slot, where in SLOTS.items():
        prompt = BRIEF.format(have=", ".join(f"{p} ({s})" for p, s in have.items()),
                              ideas=", ".join(f"{i['id']} ({i['slot']}, {i['status']})" for i in book["ideas"]) or "none",
                              count=count, slot=slot, where=where, theme=theme)
        data = generate(MODEL, [{"text": prompt}], {"responseMimeType": "application/json", "responseSchema": SCHEMA, "temperature": 1.0})
        text = "".join(p.get("text", "") for p in answer_parts(data))
        for idea in json.loads(text):
            slug = re.sub(r"[^a-z0-9-]+", "-", idea["id"].lower()).strip("-")
            if not slug or slug in taken:
                continue
            taken.add(slug)
            entry = {"id": slug, "slot": slot, "name": idea["name"], "object": idea["object"], "why": idea["why"],
                     "how": idea["how"], "status": "suggested", "from": "gemini"}
            book["ideas"].append(entry)
            added.append(entry)
    path.write_text(json.dumps(book, indent=2, ensure_ascii=False) + "\n")
    for e in added:
        print(f"{e['slot']:5} {e['id']:20} {e['name']} — {e['why']}")
    print(f"{len(added)} new ideas in {path}")


if __name__ == "__main__":
    main()
