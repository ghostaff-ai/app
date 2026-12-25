#!/usr/bin/env bash
# The character creator's worn parts, which the app downloads instead of bundling (ghost-creator.md,
# design/README.md). Three steps:
#
#   bash scripts/ghost-parts.sh squeeze <part.glb>...   # into supabase/storage/ghost-parts/, with its picture; prints each row
#   bash scripts/ghost-parts.sh upload beta|prod        # that folder into the environment's public bucket
#   bash scripts/ghost-parts.sh check beta|prod         # every file of the folder is served there, or exit 1
#
# squeeze: each part (creator.sh's <out>/parts/<part>.glb) is made small without anything the phone must decode:
# its geometry quantized (KHR_mesh_quantization, which three.js reads as it is) and reordered, its pictures at most
# 512 pixels and JPEG. Draco, meshopt and KTX2 all need WebAssembly, which the phone's JavaScript doesn't have. The
# file is named after its content, <part>-<sha256's first 12>.glb: a name never serves two contents, so no cache
# ever holds a stale part. Then each squeezed part's picture, the layer the app stacks on the base's where a ghost is
# small (scripts/ghost-stills.mjs, which needs Chromium), goes beside it. It prints the part's row for
# public.ghost_parts and its picture's, to put in a migration of its own.
#
# upload: with the environment's service-role key from its Secret Manager (as db-admin.sh), never printed; makes
# the bucket `ghost-parts` if it isn't there yet. Files already there are left alone. Run it before merging the
# migration whose rows name the files; for production, before the release. Uploading changes what that environment
# serves: on a founder's word for production.
#
# check: no credentials, the public URLs only. The deploy runs it before the migrations, so a row never names a file
# (a model or a picture) that isn't served: a missing one stops the deploy.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
folder="$here/../supabase/storage/ghost-parts"
bucket=ghost-parts
usage() { echo "usage: bash scripts/ghost-parts.sh squeeze <part.glb>... | upload beta|prod | check beta|prod" >&2; exit 2; }
[ $# -ge 2 ] || usage
size() { wc -c < "$1" | tr -d ' '; }

case "$1" in
  squeeze)
    shift
    mkdir -p "$folder"
    gt() { npx -y @gltf-transform/cli@4.5.1 "$@" >/dev/null; }
    work=$(mktemp -d)
    trap 'rm -rf "$work"' EXIT
    squeezed=()
    for src in "$@"; do
      part=$(basename "$src" .glb)
      [[ $part =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]] || { echo "$part: a part's name is lowercase words joined by -" >&2; exit 1; }
      gt dedup "$src" "$work/1.glb"
      gt prune "$work/1.glb" "$work/2.glb"
      gt reorder "$work/2.glb" "$work/3.glb"
      gt quantize "$work/3.glb" "$work/4.glb" --quantize-position 14 --quantize-normal 8 --quantize-texcoord 12
      gt resize "$work/4.glb" "$work/5.glb" --width 512 --height 512
      gt jpeg "$work/5.glb" "$work/6.glb" --quality 80
      hash=$( (sha256sum 2>/dev/null || shasum -a 256) < "$work/6.glb" | cut -c1-12)
      name="$part-$hash.glb"
      cp "$work/6.glb" "$folder/$name"
      bytes=$(size "$folder/$name")
      echo "$part: $(size "$src") -> $bytes bytes, $name" >&2
      echo "  ('$part', '<slot>', '<name in Spanish>', <position>, '$name', $bytes),"
      squeezed+=("$folder/$name")
    done
    echo "  -- and each part's picture and picture_box:"
    node "$here/ghost-stills.mjs" "${squeezed[@]}"
    ;;
  upload | check)
    mode=$1
    # shellcheck source=env.sh
    source "$here/env.sh" "$2"
    public="$SUPABASE_URL/storage/v1/object/public/$bucket"
    if [ "$mode" = upload ]; then
      key=$(gcloud secrets versions access latest --secret SUPABASE_SERVICE_ROLE_KEY --project "$P")
      auth=(-H "apikey: $key" -H "Authorization: Bearer $key")
      code=$(curl -sS -o /dev/null -w '%{http_code}' "${auth[@]}" "$SUPABASE_URL/storage/v1/bucket/$bucket")
      if [ "$code" != 200 ]; then
        curl -fsS -o /dev/null "${auth[@]}" -H 'Content-Type: application/json' \
          --data "{\"id\":\"$bucket\",\"name\":\"$bucket\",\"public\":true,\"file_size_limit\":5242880}" "$SUPABASE_URL/storage/v1/bucket"
        echo "made the bucket $bucket"
      fi
    fi
    missing=0
    for f in "$folder"/*.glb "$folder"/*.png; do
      name=$(basename "$f")
      served=$(curl -sS -o /dev/null -I -w '%{http_code} %header{content-length}' "$public/$name" || true)
      [ "$served" = "200 $(size "$f")" ] && continue
      if [ "$mode" = upload ]; then
        type=model/gltf-binary
        [[ $name == *.png ]] && type=image/png
        curl -fsS -o /dev/null "${auth[@]}" -H "Content-Type: $type" -H 'Cache-Control: max-age=31536000' \
          --data-binary "@$f" "$SUPABASE_URL/storage/v1/object/$bucket/$name"
        echo "uploaded $name"
      else
        echo "::error::$name is not served by $2's bucket $bucket ($served): bash scripts/ghost-parts.sh upload $2" >&2
        missing=1
      fi
    done
    exit $missing
    ;;
  *) usage ;;
esac
