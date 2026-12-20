"""Calls to Gemini on Vertex AI in Ghostaff's own Google Cloud project, for the part scripts.

Authenticates as whoever is signed in to gcloud's `ghostaff` configuration (never the active one,
AGENTS.md of the workspace), so no key is stored anywhere. Billed to ghostaff-prod.
"""
from __future__ import annotations

import json
import os
import subprocess
import time
import urllib.error
import urllib.request
from functools import lru_cache

PROJECT = os.environ.get("PARTS_GCP_PROJECT", "ghostaff-prod")
CONFIG = os.environ.get("PARTS_GCLOUD_CONFIG", "ghostaff")
URL = "https://aiplatform.googleapis.com/v1/projects/{project}/locations/global/publishers/google/models/{model}:generateContent"


@lru_cache(maxsize=1)
def token() -> str:
    env = {**os.environ, "CLOUDSDK_ACTIVE_CONFIG_NAME": CONFIG}
    done = subprocess.run(["gcloud", "auth", "print-access-token"], env=env, capture_output=True, text=True)
    if done.returncode != 0:
        raise SystemExit(f"gcloud ({CONFIG}) gave no access token: {done.stderr.strip()[:300]}")
    return done.stdout.strip()


def generate(model: str, parts: list[dict], config: dict, timeout: int = 300) -> dict:
    """One generateContent call; the answer as JSON. An HTTP error stops the run with its message."""
    body = {"contents": [{"role": "user", "parts": parts}], "generationConfig": config}
    req = urllib.request.Request(
        URL.format(project=PROJECT, model=model),
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {token()}"},
    )
    # The shared quota answers 429 after a few pictures in a row: wait and ask again, a bounded number of times.
    for attempt in range(1, 7):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as res:
                return json.load(res)
        except urllib.error.HTTPError as error:
            if error.code != 429 or attempt == 6:
                raise SystemExit(f"{model}: HTTP {error.code}: {error.read().decode()[:800]}")
            print(f"  {model} busy (429), waiting {20 * attempt} s", flush=True)
            time.sleep(20 * attempt)
    raise AssertionError("unreachable")


def answer_parts(data: dict) -> list[dict]:
    return [p for c in data.get("candidates", []) for p in c.get("content", {}).get("parts", [])]
