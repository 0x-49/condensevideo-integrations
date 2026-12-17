"""CondenseVideo API client — single file, Python standard library only.

Preview-first video compression: previews are free (0 credits); a full
render spends credits (~1 credit per minute of 1080p, before multipliers;
new accounts get 25 free credits).

Auth: set CONDENSEVIDEO_API_KEY to a ``cv_live_...`` key. It is sent as
``Authorization: Bearer <key>``. Scopes: ``jobs:create`` (upload, preview,
preview-url), ``jobs:read`` (poll status), ``jobs:spend`` (start-full),
``jobs:download`` (download-url). WARNING: default keys only have
create+read, so they cannot start a full render or download — create a key
with all four scopes for the full flow.

Quickstart:
    from condensevideo import CondenseVideo
    cv = CondenseVideo()                      # reads CONDENSEVIDEO_API_KEY
    print(cv.health())                        # public, no key needed
    result = cv.preview("clip.mp4")           # free
    print(result["preview_url"])
    # Spends credits — explicit confirmation required:
    done = cv.compress_file("clip.mp4", "clip-small.mp4", confirm_spend=True)
"""

from __future__ import annotations

import json
import math
import mimetypes
import os
import shutil
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

DEFAULT_BASE_URL = "https://condensevideo.com"
FREE_CREDITS = 25

_CONTENT_TYPES = {
    ".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm",
    ".mkv": "video/x-matroska", ".avi": "video/x-msvideo", ".gif": "image/gif",
    ".mp3": "audio/mpeg", ".m4v": "video/x-m4v",
}

DEFAULT_OPTIONS = {"profile": "balanced", "output_format": "mp4",
                   "quality_mode": "quality"}


class CondenseVideoError(RuntimeError):
    """API error. ``status`` is the HTTP status; body is {error, details?}."""

    def __init__(self, status, body, retry_after=None):
        self.status = status
        self.body = body
        self.retry_after = retry_after
        message = body.get("error") if isinstance(body, dict) else str(body)
        hint = ""
        if status == 403:
            hint = (" (check key scopes: start-full needs jobs:spend and "
                    "download-url needs jobs:download; default keys lack both)")
        elif status == 402:
            hint = " (insufficient credits — do not retry until credits are added)"
        elif status == 429 and retry_after:
            hint = f" (rate limited; retry after {retry_after}s)"
        super().__init__(f"CondenseVideo API {status}: {message}{hint}")


def _options(options=None, *, allow_target=True):
    merged = dict(DEFAULT_OPTIONS)
    if options:
        merged.update({k: v for k, v in options.items() if v is not None})
    if not allow_target:
        merged.pop("target_size_mb", None)  # previews exclude target size
    return merged


class CondenseVideo:
    def __init__(self, api_key=None, base_url=None, timeout=60):
        self.api_key = api_key or os.environ.get("CONDENSEVIDEO_API_KEY")
        self.base_url = (base_url or os.environ.get("CONDENSEVIDEO_BASE_URL")
                         or DEFAULT_BASE_URL).rstrip("/")
        self.timeout = timeout

    # -- transport ---------------------------------------------------------
    def _request(self, method, path, body=None, *, auth=True):
        headers = {"Accept": "application/json"}
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            headers["Content-Type"] = "application/json"
        if auth:
            if not self.api_key:
                raise CondenseVideoError(
                    401, {"error": "no API key: set CONDENSEVIDEO_API_KEY "
                                   "(cv_live_...) or pass api_key="})
            headers["Authorization"] = f"Bearer {self.api_key}"
        req = urllib.request.Request(self.base_url + path, data=data,
                                     headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                raw = resp.read()
        except urllib.error.HTTPError as exc:
            raw = exc.read()
            try:
                parsed = json.loads(raw) if raw else {}
            except json.JSONDecodeError:
                parsed = {"error": raw.decode("utf-8", "replace")}
            raise CondenseVideoError(exc.code, parsed,
                                     exc.headers.get("Retry-After")) from None
        return json.loads(raw) if raw else {}

    # -- public (no key needed) --------------------------------------------
    def health(self):
        """GET /api/api-health -> {ok, status}. Public."""
        return self._request("GET", "/api/api-health", auth=False)

    def capabilities(self, slug=None):
        """GET /api/tools/capabilities — formats, limits, tool status. Public."""
        path = "/api/tools/capabilities"
        if slug:
            path += "?slug=" + urllib.parse.quote(slug)
        return self._request("GET", path, auth=False)

    # -- local estimate (no network, no key) --------------------------------
    @staticmethod
    def estimate_credits(duration_seconds, height=1080, size_bytes=0,
                         target_size_mb=None):
        """Approximate local credit estimate for a full render.

        ~1 credit/minute at 1080p, scaled by resolution tier, plus
        round(source_GiB x 4); a target_size_mb applies a 1.45x multiplier.
        The server's estimate (returned by upload completion) is authoritative.
        Previews always cost 0.
        """
        if duration_seconds <= 0:
            raise ValueError("duration_seconds must be > 0")
        if height <= 480:
            factor = 0.25
        elif height <= 720:
            factor = 0.5
        elif height <= 1080:
            factor = 1.0
        elif height <= 1440:
            factor = 2.0
        else:
            factor = 4.0
        operation = 1.45 if target_size_mb else 1.0
        credits = (math.ceil(duration_seconds / 60 * factor * operation)
                   + round(size_bytes / 1024 ** 3 * 4))
        return {
            "credits": credits,
            "preview_credits": 0,
            "duration_seconds": duration_seconds,
            "height": height,
            "resolution_factor": factor,
            "target_size_multiplier": operation,
            "free_credits_new_accounts": FREE_CREDITS,
            "note": "Local approximation; the server estimate after upload "
                    "completion is authoritative.",
        }

    # -- upload --------------------------------------------------------------
    def upload_file(self, path, tool_slug="compress-mp4", options=None,
                    metadata=None):
        """Create a job, PUT the file bytes, complete the upload.

        Returns the job_id. ``metadata`` may carry duration_seconds/width/
        height if you probed the file locally (helps the server estimate).
        """
        path = Path(path)
        size = path.stat().st_size
        content_type = (_CONTENT_TYPES.get(path.suffix.lower())
                        or mimetypes.guess_type(path.name)[0]
                        or "application/octet-stream")
        created = self._request("POST", "/api/uploads/create", {
            "filename": path.name,
            "content_type": content_type,
            "size_bytes": size,
            "tool_slug": tool_slug,
            "options": _options(options),
        })
        job_id = created["job"]["id"]
        upload = created["upload"]
        # PUT the raw bytes with ALL returned headers (they are signed,
        # including Content-Length) before expires_seconds elapses.
        headers = dict(upload.get("headers") or {})
        if not any(k.lower() == "content-length" for k in headers):
            headers["Content-Length"] = str(size)
        with path.open("rb") as fh:
            req = urllib.request.Request(
                upload["url"], data=fh, headers=headers,
                method=upload.get("method") or "PUT")
            try:
                with urllib.request.urlopen(req, timeout=max(self.timeout, 300)):
                    pass
            except urllib.error.HTTPError as exc:
                raise CondenseVideoError(
                    exc.code, {"error": f"signed upload PUT failed: "
                                        f"{exc.read().decode('utf-8', 'replace')[:300]}"}
                ) from None
        self._request("POST", "/api/uploads/complete",
                      {"job_id": job_id, "metadata": metadata or {}})
        return job_id

    # -- job lifecycle --------------------------------------------------------
    def get_job(self, job_id):
        """GET /api/jobs/{id} -> {job: {id, status, ...}} (jobs:read)."""
        return self._request("GET", f"/api/jobs/{job_id}")

    @staticmethod
    def _status(job_payload):
        job = job_payload.get("job") or job_payload
        return job.get("status")

    def wait(self, job_id, until=("preview_complete", "complete"),
             timeout=1800, poll_interval=5, on_poll=None):
        """Poll until status is in ``until``; raise on failed/timeout."""
        deadline = time.monotonic() + timeout
        while True:
            payload = self.get_job(job_id)
            status = self._status(payload)
            if on_poll:
                on_poll(status, payload)
            if status in until:
                return payload
            if status in ("failed", "upload_failed"):
                raise CondenseVideoError(0, {"error": f"job {job_id} {status}",
                                             "job": payload.get("job")})
            if time.monotonic() >= deadline:
                raise TimeoutError(
                    f"job {job_id} still {status!r} after {timeout}s")
            time.sleep(poll_interval)

    def start_preview(self, job_id, options=None):
        """Start the free preview (0 credits, jobs:create).

        target_size_mb is stripped — it only applies to full renders.
        """
        return self._request("POST", f"/api/jobs/{job_id}/start-preview",
                             {"options": _options(options, allow_target=False)})

    def start_full(self, job_id, options=None, *, confirm_spend=False):
        """Start the full render. SPENDS CREDITS (needs jobs:spend scope).

        Refuses unless confirm_spend=True — an agent or script must never
        spend by accident.
        """
        if not confirm_spend:
            raise ValueError(
                "start_full spends credits: pass confirm_spend=True only "
                "after the user has approved the spend (see estimate_credits).")
        return self._request("POST", f"/api/jobs/{job_id}/start-full",
                             {"options": _options(options)})

    def preview_url(self, job_id):
        """POST preview-url -> {preview_url, ...} (jobs:create)."""
        return self._request("POST", f"/api/jobs/{job_id}/preview-url", {})

    def download_url(self, job_id):
        """POST download-url -> {download_url, ...} (jobs:download).

        Default keys lack jobs:download and will get 403 here.
        """
        return self._request("POST", f"/api/jobs/{job_id}/download-url", {})

    def download(self, job_id, output_path):
        """Fetch the signed download URL and stream the file to disk."""
        url = self.download_url(job_id)["download_url"]
        output_path = Path(output_path)
        with urllib.request.urlopen(url, timeout=max(self.timeout, 300)) as resp, \
                output_path.open("wb") as out:
            shutil.copyfileobj(resp, out)
        return output_path

    # -- one-call flows ---------------------------------------------------------
    def preview(self, path, options=None, tool_slug="compress-mp4",
                metadata=None, timeout=1800, poll_interval=5):
        """Upload + free preview + wait. Returns {job_id, status, preview_url}."""
        job_id = self.upload_file(path, tool_slug=tool_slug, options=options,
                                  metadata=metadata)
        self.start_preview(job_id, options)
        payload = self.wait(job_id, until=("preview_complete", "complete"),
                            timeout=timeout, poll_interval=poll_interval)
        result = {"job_id": job_id, "status": self._status(payload), "job": payload}
        result.update(self.preview_url(job_id))
        return result

    def compress_file(self, path, output_path=None, options=None, *,
                      confirm_spend=False, tool_slug="compress-mp4",
                      metadata=None, timeout=3600, poll_interval=5):
        """Upload + full render + wait (+ download). SPENDS CREDITS.

        Requires confirm_spend=True (checked before uploading anything) and
        a key with jobs:spend (plus jobs:download to fetch the result).
        Returns {job_id, status, download_url, output_path?}.
        """
        if not confirm_spend:
            raise ValueError(
                "compress_file spends credits: pass confirm_spend=True only "
                "after the user has approved the spend (see estimate_credits).")
        job_id = self.upload_file(path, tool_slug=tool_slug, options=options,
                                  metadata=metadata)
        self.start_full(job_id, options, confirm_spend=True)
        payload = self.wait(job_id, until=("complete",), timeout=timeout,
                            poll_interval=poll_interval)
        result = {"job_id": job_id, "status": self._status(payload), "job": payload}
        result.update(self.download_url(job_id))
        if output_path:
            result["output_path"] = str(self.download(job_id, output_path))
        return result


__all__ = ["CondenseVideo", "CondenseVideoError", "DEFAULT_BASE_URL",
           "FREE_CREDITS"]
