#!/usr/bin/env bash
# The character creator's worn parts, made small for the app to download (ghost-creator.md, design/README.md):
#
#   bash scripts/ghost-parts.sh <part.glb>...
#
# Each part (creator.sh's <out>/parts/<part>.glb) is squeezed without anything the phone must decode: its geometry
# quantized (KHR_mesh_quantization, which three.js reads as it is) and reordered, its pictures at most 512 pixels
# and JPEG. Draco, meshopt and KTX2 all need WebAssembly, which the phone's JavaScript doesn't have.
# The file is named after what is in it, <part>-<first 12 of its sha256>.glb, in supabase/storage/ghost-parts/:
# a name never serves two contents, so no cache ever holds a stale part. Deploys upload that folder to the
# environment's public bucket `ghost-parts` (`supabase seed buckets`), and `supabase start` serves it locally.
# Prints the part's row for public.ghost_parts, to put in a migration of its own.
set -euo pipefail
[ $# -ge 1 ] || { echo "usage: bash scripts/ghost-parts.sh <part.glb>..." >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
dest="$here/../supabase/storage/ghost-parts"
mkdir -p "$dest"
gt() { npx -y @gltf-transform/cli@4.5.1 "$@" >/dev/null; }
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
for src in "$@"; do
  part=$(basename "$src" .glb)
  [[ $part =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]] || { echo "$part: a part's name is lowercase words joined by -" >&2; exit 1; }
  gt dedup "$src" "$work/1.glb"
  gt prune "$work/1.glb" "$work/2.glb"
  gt reorder "$work/2.glb" "$work/3.glb"
  gt quantize "$work/3.glb" "$work/4.glb" --quantize-position 14 --quantize-normal 8 --quantize-texcoord 12
  gt resize "$work/4.glb" "$work/5.glb" --width 512 --height 512
  gt jpeg "$work/5.glb" "$work/6.glb" --quality 80
  hash=$(sha256sum "$work/6.glb" | cut -c1-12)
  name="$part-$hash.glb"
  cp "$work/6.glb" "$dest/$name"
  bytes=$(stat -c %s "$dest/$name")
  echo "$part: $(stat -c %s "$src") -> $bytes bytes, $name" >&2
  echo "  ('$part', '<slot>', '<name in Spanish>', <position>, '$name', $bytes),"
done
