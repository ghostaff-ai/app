#!/usr/bin/env python3
"""Turn a part's picture into a 3D model with Tripo's API, and download it beside Tripo's other originals.

    python3 design/parts/tripo_api.py <part id> [picture.png]

The picture defaults to the one picked on the review page (ideas.json's `picture`, under
~/.cache/ghostaff-parts/pictures/). Writes ~/.cache/ghostaff-tripo/<part id>.glb (TRIPO_OUT to change),
the folder creator.sh reads, and ~/.cache/ghostaff-parts/tripo/<part id>.json (the task: its id, cost,
preview). Refuses to overwrite a model already there; delete it to make it again.

The key is Tripo's API key (platform.tripo3d.ai → API Keys; API credits are paid apart from the Studio
plan), read from Google Secret Manager in ghostaff-prod, secret `tripo-api-key`, through gcloud's
`ghostaff` configuration; or from TRIPO_API_KEY. It is never printed. One model costs about $0.20-0.30
(docs, 2026-12-20); the task's own `cost_amount` is printed when it ends.

API (developers.tripo3d.ai, v3): POST /v3/files (multipart `file`) → file_token; POST
/v3/generation/image-to-model {input, model, texture, pbr, texture_quality} → task_id; GET /v3/tasks/<id>
until status is success (output.model_url) or failed/cancelled. Outputs are deleted after 7 days.
"""
from __future__ import annotations

import json
import mimetypes
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

API = "https://openapi.tripo3d.ai/v3"
SECRET = os.environ.get("TRIPO_SECRET", "tripo-api-key")
PROJECT = os.environ.get("PARTS_GCP_PROJECT", "ghostaff-prod")
CONFIG = os.environ.get("PARTS_GCLOUD_CONFIG", "ghostaff")
# H series' recommended geometry model (docs, 2026-12-20); detailed texture, as the Studio models were.
MODEL = os.environ.get("TRIPO_MODEL", "v3.1-20260211")
CACHE = Path(os.environ.get("PARTS_CACHE", Path.home() / ".cache/ghostaff-parts"))
OUT = Path(os.environ.get("TRIPO_OUT", Path.home() / ".cache/ghostaff-tripo"))
HERE = Path(__file__).parent
WAIT = 15 * 60


def api_key() -> str:
    key = os.environ.get("TRIPO_API_KEY", "").strip()
    if key:
        return key
    env = {**os.environ, "CLOUDSDK_ACTIVE_CONFIG_NAME": CONFIG}
    done = subprocess.run(
        ["gcloud", "secrets", "versions", "access", "latest", f"--secret={SECRET}", f"--project={PROJECT}"],
        env=env, capture_output=True, text=True,
    )
    if done.returncode != 0 or not done.stdout.strip():
        raise SystemExit(
            f"No Tripo API key: secret `{SECRET}` in {PROJECT} is missing or unreadable "
            f"({done.stderr.strip().splitlines()[-1] if done.stderr.strip() else 'empty'}).\n"
            "Make a key at https://platform.tripo3d.ai (API Keys), then store it (paste the key, Enter, Ctrl-D):\n"
            f"  CLOUDSDK_ACTIVE_CONFIG_NAME={CONFIG} gcloud secrets create {SECRET} "
            f"--project={PROJECT} --replication-policy=user-managed --locations=europe-west1 --data-file=-"
        )
    return done.stdout.strip()


def call(method: str, path: str, key: str, body: bytes | None = None, ctype: str = "application/json") -> dict:
    req = urllib.request.Request(API + path, data=body, method=method,
                                 headers={"Authorization": f"Bearer {key}", "Content-Type": ctype})
    try:
        with urllib.request.urlopen(req, timeout=120) as res:
            data = json.load(res)
    except urllib.error.HTTPError as error:
        raise SystemExit(f"Tripo {method} {path}: HTTP {error.code}: {error.read().decode()[:500]}")
    if data.get("code") != 0:
        raise SystemExit(f"Tripo {method} {path}: {json.dumps(data)[:500]}")
    return data["data"]


def upload(picture: Path, key: str) -> str:
    boundary = uuid.uuid4().hex
    ctype = mimetypes.guess_type(picture.name)[0] or "image/png"
    body = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{picture.name}\"\r\n"
            f"Content-Type: {ctype}\r\n\r\n").encode() + picture.read_bytes() + f"\r\n--{boundary}--\r\n".encode()
    return call("POST", "/files", key, body, f"multipart/form-data; boundary={boundary}")["file_token"]


def picked_picture(part: str) -> Path:
    ideas = {i["id"]: i for i in json.loads((HERE / "ideas.json").read_text())["ideas"]}
    if part not in ideas:
        raise SystemExit(f"{part} is not in ideas.json; add it there first, or pass a picture")
    n = ideas[part].get("picture")
    if not n:
        raise SystemExit(f"{part} has no picked picture in ideas.json (`picture`); pass one")
    return Path(os.environ.get("PARTS_PICTURES", CACHE / "pictures")) / f"{part}-{n}.png"


def main() -> None:
    if len(sys.argv) not in (2, 3):
        raise SystemExit(__doc__)
    part = sys.argv[1]
    picture = Path(sys.argv[2]) if len(sys.argv) == 3 else picked_picture(part)
    target = OUT / f"{part}.glb"
    if target.exists():
        raise SystemExit(f"{target} is already there; delete it to make it again")
    if not picture.exists():
        raise SystemExit(f"no picture at {picture}")
    key = api_key()
    token = upload(picture, key)
    task = call("POST", "/generation/image-to-model", key, json.dumps(
        {"input": token, "model": MODEL, "texture": True, "pbr": True, "texture_quality": "detailed"}).encode())["task_id"]
    print(f"{part}: Tripo task {task}", flush=True)
    started = time.time()
    while True:
        data = call("GET", f"/tasks/{task}", key)
        status = data.get("status")
        if status == "success":
            break
        if status in ("failed", "cancelled", "banned", "expired"):
            raise SystemExit(f"{part}: Tripo task {status}: {data.get('error_code')} {data.get('error_message', '')}")
        if time.time() - started > WAIT:
            raise SystemExit(f"{part}: Tripo task still {status} after {WAIT // 60} min; ask again with GET /v3/tasks/{task}")
        print(f"  {status} {data.get('progress', 0)}%", flush=True)
        time.sleep(8)
    OUT.mkdir(parents=True, exist_ok=True)
    with urllib.request.urlopen(data["output"]["model_url"], timeout=600) as res:
        target.write_bytes(res.read())
    log = CACHE / "tripo" / f"{part}.json"
    log.parent.mkdir(parents=True, exist_ok=True)
    log.write_text(json.dumps({"picture": str(picture), **data}, indent=2))
    print(f"{part}: {target} ({target.stat().st_size / 1e6:.1f} MB), cost ${data.get('cost_amount', '?')}; "
          f"next: copy it to Drive ghosts/2-tripo/ and follow design/README.md «Adding a new object»")


if __name__ == "__main__":
    main()
