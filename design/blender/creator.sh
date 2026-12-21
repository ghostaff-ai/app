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
#   logs/zones.log     how much of each part is outside its slot's space (zones.py); the run fails above its tolerance
# About 26 minutes with BAKE_CPU=1 and 27 parts (2026-12-21). BAKE_CPU=1 bakes on the processor (when another program
# holds the graphics card's memory, the bake stops with that hint).
# FROM=bake starts again at step 3, keeping the two assemblies already in <out dir>.
#
# One part again, in 2-3 minutes: ONLY=<part> PREV=<a previous out dir> fits, cuts,
# bakes and splits only that part, takes every other file from PREV (the body and
# arms are not baked again), and draws only that part's views and pairs; the zone
# check still covers every part.
set -euo pipefail
out=$(realpath -m "$1")
src=$(realpath "${2:-$HOME/.cache/ghostaff-tripo}")
here=$(cd "$(dirname "$0")" && pwd)
only=${ONLY:-}
if [ -n "$only" ]; then
  [ -f "${PREV:-}/parts/base.glb" ] || { echo "ONLY=$only needs PREV=<an earlier creator.sh out dir with parts/base.glb>"; exit 1; }
  prev=$(realpath "$PREV")
  [ "$prev" != "$out" ] || { echo "PREV must be another out dir"; exit 1; }
fi
mkdir -p "$out/fine" "$out/light" "$out/logs"
cd "$here"
export ASSEMBLE_ONLY=$only
step() { echo "== $1"; shift; "$@" > "$out/logs/$LOG.log" 2>&1 || { tail -30 "$out/logs/$LOG.log"; exit 1; }; }
SECONDS=0
if [ "${FROM:-}" != bake ]; then
# 0. the badge's pictures, from Tripo's badge, for the badge assemble.py makes anew
[ -f "$src/badge-look/strap.png" ] || LOG=badge-look step "taking the badge's look from Tripo's" \
  blender -b -P badge_look.py -- "$src/badge.glb" "$src/badge-look"
# 1. the fine assembly: every part fitted on the detailed ghost, to bake from. The
# ghost keeps all of Tripo's detail; each part at most 400,000 triangles, ten times what
# any light part keeps: with 27 parts uncut, the file was 1.3 GB and the bake was
# killed for memory (2026-12-21). The parts already in the app were fitted from uncut
# originals: rebuilt from here they come out a little different, so look at their views
LOG=fine step "fitting the parts on the detailed ghost" env ASSEMBLE_DRACO=0 ASSEMBLE_OUT="$out/fine" \
  ASSEMBLE_BODY_TRIS=99000000 ASSEMBLE_ARM_TRIS=99000000 ASSEMBLE_PROP_TRIS=400000 \
  blender -b -P assemble.py -- "$src" creator
# 2. the light assembly: the same, on cut copies, for the light pieces' shape
LOG=light step "fitting the parts on a light ghost" env ASSEMBLE_DRACO=0 ASSEMBLE_OUT="$out/light" \
  ASSEMBLE_BODY_TRIS=8000 ASSEMBLE_ARM_TRIS=1200 ASSEMBLE_PROP_TRIS=3000 \
  ASSEMBLE_PROP_TRIS_EACH=jacket:12000,scarf:8000,collar-tie:8000,headphones:5000,beret:6000,camera:5000 \
  blender -b -P assemble.py -- "$src" creator
fi
# 3. light pieces: cut, unwrapped, the detail baked from the fine assembly
LOG=bake step "cutting and baking the light pieces" env ${only:+LIGHT_BASE="$prev/parts/base.glb"} \
  blender -b -P light_agent.py -- "$out/fine/creator.glb" "$out/creator.glb" "$out/light/creator.glb"
grep RESULT "$out/logs/bake.log"
# 4. each part alone, and its picture
if [ -n "$only" ]; then
  # every other part, its pictures and the letters as PREV has them; then this part's own
  mkdir -p "$out/parts" "$out/views" "$out/pairs"
  cp "$prev"/parts/* "$out/parts/"
  cp "$prev"/views/*.png "$out/views/" 2>/dev/null || true
  cp "$prev"/pairs/*.png "$out/pairs/" 2>/dev/null || true
  rm -rf "$out/split" && LOG=split step "one file for $only" blender -b -P split_parts.py -- "$out/creator.glb" "$out/split"
  cp "$out/split/$only.glb" "$out/parts/"
  grep "^PART $only " "$out/logs/split.log"
else
  LOG=split step "one file per part" blender -b -P split_parts.py -- "$out/creator.glb" "$out/parts"
  grep '^PART' "$out/logs/split.log"
fi
if [ -z "$only" ] || [ "$only" = badge ] || [ "$only" = pocket ]; then
  LOG=letters step "the name's letters, and where they go on the badge and pocket" \
    blender -b -P letters.py -- "$out/parts"
  grep '^NAMETAGS' "$out/logs/letters.log"
fi
echo "== each part inside its slot's space"
blender -b --python-exit-code 1 -P zones.py -- "$out/parts" > "$out/logs/zones.log" 2>&1 || zones_failed=1
grep -E '^(ZONE|no slot|no \[)|Error' "$out/logs/zones.log"
[ -z "${zones_failed:-}" ] || exit 1
LOG=views step "pictures of ${only:-each part}" blender -b -P part_views.py -- "$out/parts" "$out/views" $only
LOG=pairs step "pictures of every two parts worn together${only:+ with $only}" blender -b -P combos.py -- "$out/parts" "$out/pairs" $only
echo "done in $((SECONDS / 60)) min: $out"
