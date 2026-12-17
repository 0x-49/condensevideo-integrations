#!/usr/bin/env python3
"""CondenseVideo Python quickstart.

Uses the Python SDK in ../sdks/python (CondenseVideo.upload_file /
start_preview / wait / start_full / download) when it is importable, and
falls back to the identical REST flow with the standard library otherwise —
so this file also works if you copy it out of the repo.

Flow: create upload -> PUT bytes with all upload.headers -> complete ->
start-preview (free) -> poll -> start-full (spends credits) -> poll ->
download-url -> save file.

Usage:
    export CONDENSEVIDEO_API_KEY=cv_live_...   # scopes: jobs:create, jobs:read, jobs:spend, jobs:download
    python3 python_quickstart.py input.mov [output.mp4] [--target-size-mb 20]
    python3 python_quickstart.py input.mov --preview-only   # spends nothing

The full render spends credits, so it requires --confirm-spend (or
CONFIRM_SPEND=1). Without it the script stops after the free preview and
prints the job id.
"""

from __future__ import annotations

import argparse
import json
import mimetypes
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

BASE = os.environ.get("CONDENSEVIDEO_API_BASE", "https://condensevideo.com").rstrip("/")
KEY = os.environ.get("CONDENSEVIDEO_API_KEY", "")

# Make ../sdks/python importable when running from this repo checkout.
_SDK_DIR = Path(__file__).resolve().parent.parent / "sdks" / "python"
if _SDK_DIR.is_dir():
    sys.path.insert(0, str(_SDK_DIR))


def sdk_client():
    """CondenseVideo client from ../sdks/python, or None if not importable."""
    try:
        from condensevideo import CondenseVideo  # type: ignore
    except Exception:
        return None
    return CondenseVideo(api_key=KEY or None, base_url=BASE)


def api(path: str, method: str = "GET", body: dict | None = None) -> dict:
    """One authenticated JSON API call (REST fallback transport)."""
    if not KEY:
        sys.exit("Set CONDENSEVIDEO_API_KEY (cv_live_... with jobs:create, "
                 "jobs:read, jobs:spend, jobs:download).")
    req = urllib.request.Request(
        BASE + path,
        method=method,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Authorization": f"Bearer {KEY}",
                 "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            return json.loads(resp.read().decode() or "{}")
    except urllib.error.HTTPError as e:
        detail = e.read().decode(errors="replace")[:500]
        hint = {
            402: "insufficient credits; top up before retrying start-full",
            403: "key lacks a scope (start-full needs jobs:spend, "
                 "download-url needs jobs:download)",
            429: f"rate/cooldown limit; honour Retry-After: "
                 f"{e.headers.get('Retry-After')}",
        }.get(e.code, "")
        sys.exit(f"CondenseVideo {method} {path} -> {e.code}: {detail} {hint}".strip())


def poll(job_id: str, done: set[str], timeout: int = 1800) -> str:
    deadline = time.time() + timeout
    while time.time() < deadline:
        status = api(f"/api/jobs/{job_id}")["job"]["status"]
        print(f"job {job_id}: {status}")
        if status in done:
            return status
        if status in ("failed", "upload_failed"):
            sys.exit(f"job {job_id} ended with status {status}")
        time.sleep(5)
    sys.exit(f"timed out after {timeout}s polling job {job_id}")


class RestClient:
    """Same stepwise surface as the SDK, over raw REST (fallback only)."""

    def upload_file(self, path, tool_slug="compress-mp4", options=None):
        src = Path(path)
        canonical = {".mp4": "video/mp4", ".mov": "video/quicktime",
                     ".webm": "video/webm", ".mkv": "video/x-matroska",
                     ".avi": "video/x-msvideo", ".gif": "image/gif"}
        content_type = canonical.get(
            src.suffix.lower(),
            mimetypes.guess_type(src.name)[0] or "application/octet-stream")
        created = api("/api/uploads/create", "POST", {
            "filename": src.name, "content_type": content_type,
            "size_bytes": src.stat().st_size, "tool_slug": tool_slug,
            "options": options or {},
        })
        job_id, upload = created["job"]["id"], created["upload"]
        put = urllib.request.Request(
            upload["url"], method="PUT", data=src.read_bytes(),
            headers=dict(upload.get("headers") or {}))
        with urllib.request.urlopen(put, timeout=3600) as resp:
            resp.read()
        completed = api("/api/uploads/complete", "POST", {"job_id": job_id})
        print(f"upload complete; estimate: {json.dumps(completed.get('estimate'))}")
        return job_id

    def start_preview(self, job_id, options=None):
        opts = {k: v for k, v in (options or {}).items()
                if k != "target_size_mb"}
        return api(f"/api/jobs/{job_id}/start-preview", "POST",
                   {"options": opts})

    def wait(self, job_id, until=("preview_complete", "complete"),
             on_poll=None):
        status = poll(job_id, set(until))
        return {"job": {"id": job_id, "status": status}}

    def start_full(self, job_id, options=None, *, confirm_spend=False):
        if not confirm_spend:
            raise ValueError("start_full spends credits: pass confirm_spend=True")
        return api(f"/api/jobs/{job_id}/start-full", "POST",
                   {"options": options or {}})

    def download(self, job_id, output_path):
        url = api(f"/api/jobs/{job_id}/download-url", "POST", {})["download_url"]
        with urllib.request.urlopen(url, timeout=3600) as resp:
            Path(output_path).write_bytes(resp.read())
        return output_path


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("input", help="video file to compress (max 5 GiB)")
    parser.add_argument("output", nargs="?", default="compressed.mp4")
    parser.add_argument("--target-size-mb", type=float, default=None,
                        help="e.g. 20 for Discord, 25 for email "
                             "(1.45x credit multiplier)")
    parser.add_argument("--profile", default="balanced",
                        choices=["balanced", "small", "compatible", "av1"])
    parser.add_argument("--output-format", default="mp4",
                        choices=["mp4", "webm", "gif", "mp3"])
    parser.add_argument("--quality-mode", default="quality",
                        choices=["fast", "quality"])
    parser.add_argument("--tool-slug", default="compress-mp4")
    parser.add_argument("--preview-only", action="store_true",
                        help="free preview only; spend nothing")
    parser.add_argument("--confirm-spend", action="store_true",
                        help="required to start the full render "
                             "(spends credits)")
    args = parser.parse_args()

    src = Path(args.input)
    if not src.is_file():
        sys.exit(f"input file not found: {src}")
    size = src.stat().st_size
    if not 1 <= size <= 5368709120:
        sys.exit(f"input is {size} bytes; API accepts 1..5368709120 (5 GiB).")

    sdk = sdk_client()
    client = sdk if sdk is not None else RestClient()
    print(f"transport: {'SDK (sdks/python)' if sdk is not None else 'REST fallback (stdlib)'}")

    options = {"profile": args.profile, "output_format": args.output_format,
               "quality_mode": args.quality_mode}
    full_options = dict(options)
    if args.target_size_mb:
        full_options["target_size_mb"] = args.target_size_mb

    # create upload -> PUT bytes with all upload.headers -> complete
    job_id = client.upload_file(src, tool_slug=args.tool_slug,
                                options=full_options)
    print(f"uploaded as job {job_id} ({size} bytes)")

    client.start_preview(job_id, options)  # free; target_size_mb excluded
    payload = client.wait(
        job_id, until=("preview_complete", "complete"),
        on_poll=lambda status, _p: print(f"job {job_id}: {status}"))
    print(f"preview status: {(payload.get('job') or payload).get('status')}")
    if args.preview_only:
        print(f"preview-only: stopping. No credits spent. Job: {job_id}")
        return 0
    if not (args.confirm_spend or os.environ.get("CONFIRM_SPEND") == "1"):
        print("Preview done. Full render spends credits — re-run with "
              f"--confirm-spend. Job: {job_id}")
        return 0

    client.start_full(job_id, full_options, confirm_spend=True)  # spends
    client.wait(job_id, until=("complete",),
                on_poll=lambda status, _p: print(f"job {job_id}: {status}"))

    dest = Path(args.output)
    client.download(job_id, dest)  # POST download-url, then fetch signed URL
    print(f"done: {src} ({size} bytes) -> {dest} ({dest.stat().st_size} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
