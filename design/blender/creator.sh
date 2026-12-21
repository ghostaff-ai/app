#!/usr/bin/env bash
# The character creator's base ghost and worn parts, from Tripo's originals to
# light pieces ready for the app, in one run (Álvaro, 2026-12-20: one process
# for every new object). The parts are AGENTS['creator'] in assemble.py.
#
#   design/blender/creator.sh <out dir> [folder with Tripo's originals]
#
# Originals: rclone copy drive-ghostaff:ghosts/2-tripo ~/.cache/ghostaff-tripo
# Writes into <out dir>:
#   creator.glb        the base ghost wearing every part, each its own node
#   parts/<part>.glb   each part alone (base.glb: body with its arm nodes)
#   views/<part>.png   each part on the ghost from four sides, to check by eye
#   pairs/<a>+<b>.png  every two parts that can be worn together (combos.py)
#   parts/letters.glb, parts/name-tags.json  the agent's name on the badge and pocket (letters.py)
# About 15 minutes. BAKE_CPU=1 bakes on the processor (when another program
# holds the graphics card's memory, the bake stops with that hint).
# FROM=bake starts again at step 3, keeping the two assemblies already in <out dir>.
set -euo pipefail
out=$(realpath -m "$1")
src=$(realpath "${2:-$HOME/.cache/ghostaff-tripo}")
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$out/fine" "$out/light" "$out/logs"
cd "$here"
step() { echo "== $1"; shift; "$@" > "$out/logs/$LOG.log" 2>&1 || { tail -30 "$out/logs/$LOG.log"; exit 1; }; }
if [ "${FROM:-}" != bake ]; then
# 0. the badge's pictures, from Tripo's badge, for the badge assemble.py makes anew
[ -f "$src/badge-look/strap.png" ] || LOG=badge-look step "taking the badge's look from Tripo's" \
  blender -b -P badge_look.py -- "$src/badge.glb" "$src/badge-look"
# 1. the fine assembly: every part fitted on the full-detail ghost, to bake from
LOG=fine step "fitting the parts on the detailed ghost" env ASSEMBLE_DRACO=0 ASSEMBLE_OUT="$out/fine" \
  ASSEMBLE_BODY_TRIS=99000000 ASSEMBLE_ARM_TRIS=99000000 ASSEMBLE_PROP_TRIS=99000000 \
  blender -b -P assemble.py -- "$src" creator
# 2. the light assembly: the same, on cut copies, for the light pieces' shape
LOG=light step "fitting the parts on a light ghost" env ASSEMBLE_DRACO=0 ASSEMBLE_OUT="$out/light" \
  ASSEMBLE_BODY_TRIS=8000 ASSEMBLE_ARM_TRIS=1200 ASSEMBLE_PROP_TRIS=3000 \
  ASSEMBLE_PROP_TRIS_EACH=jacket:12000,scarf:8000,collar-tie:8000,headphones:5000,beret:6000,camera:5000 \
  blender -b -P assemble.py -- "$src" creator
fi
# 3. light pieces: cut, unwrapped, the detail baked from the fine assembly
LOG=bake step "cutting and baking the light pieces" \
  blender -b -P light_agent.py -- "$out/fine/creator.glb" "$out/creator.glb" "$out/light/creator.glb"
grep RESULT "$out/logs/bake.log"
# 4. each part alone, and its picture
LOG=split step "one file per part" blender -b -P split_parts.py -- "$out/creator.glb" "$out/parts"
grep '^PART' "$out/logs/split.log"
LOG=letters step "the name's letters, and where they go on the badge and pocket" \
  blender -b -P letters.py -- "$out/parts"
grep '^NAMETAGS' "$out/logs/letters.log"
LOG=views step "pictures of each part" blender -b -P part_views.py -- "$out/parts" "$out/views"
LOG=pairs step "pictures of every two parts worn together" blender -b -P combos.py -- "$out/parts" "$out/pairs"
echo "done: $out"
