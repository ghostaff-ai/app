#!/usr/bin/env bash
# One part on the ghost in a few minutes, to look at before creator.sh's full run
# (Álvaro, 2026-12-21: «is there a way to iterate faster on seeing the changes»).
#
#   design/blender/preview.sh <part> <out dir> [spec.py] [folder with Tripo's originals]
#
# Under a minute (measured 2026-12-21: 42 s for the camera, 44 s for the cape).
#
# Fits <part> as its line in AGENTS['creator'] says, or as spec.py says (PROPS = [a
# line in the same form], to try numbers without touching assemble.py), on a lighter
# ghost and with no bake: the part keeps Tripo's own picture, so it looks a little
# less finished than creator.sh's. Writes <out>/parts/<part>.glb (the creator page's
# frame and form: `page_part.py` puts it on the review page), <out>/views/<part>.png
# and its zone check (zones.py), which fails the run like creator.sh's does.
set -euo pipefail
part=$1
out=$(realpath -m "$2")
spec=${3:+$(realpath "$3")}
src=$(realpath "${4:-$HOME/.cache/ghostaff-tripo}")
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$out/logs"
cd "$here"
log="$out/logs/preview-$part.log"
SECONDS=0
ASSEMBLE_BODY_TRIS=40000 ASSEMBLE_ARM_TRIS=8000 ASSEMBLE_PROP_TRIS=20000 \
  blender -b -P preview.py -- "$src" "$out" "$part" $spec > "$log" 2>&1 || { tail -30 "$log"; exit 1; }
grep -E '^(PART|VIEW|hang|lifted|armholes|collar)' "$log"
blender -b --python-exit-code 1 -P zones.py -- "$out/parts" "$part" 2>&1 | grep -E '^(ZONE|no slot|no )' || exit 1
echo "preview of $part in ${SECONDS}s: $out/views/$part.png, $out/parts/$part.glb"
