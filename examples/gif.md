# Convert a video clip to a GIF

Set `output_format: "gif"` and (optionally) a `target_size_mb` to keep the
GIF postable. GIFs grow fast — a few seconds at full resolution can be tens
of megabytes — so a target size is usually the point. The preview is free;
check it before spending credits on the full render.

> Verify the downloaded file really is a GIF (check the extension/magic bytes,
> e.g. `file output.gif`) before wiring this into anything automated. If you
> get an MP4 back, do not ship it as a GIF — report it and use
> `output_format: "mp4"` or `"webm"` meanwhile, which every chat/social
> platform plays inline anyway.

## Setup

Create an API key in your CondenseVideo account with scopes `jobs:create`,
`jobs:read`, `jobs:spend` and `jobs:download` (a default create+read key
cannot start the full render or download). Then:

```bash
export CONDENSEVIDEO_API_KEY=cv_live_...
```

## Run it

With the scripts in this folder:

```bash
# Free preview first — spends nothing:
python3 python_quickstart.py clip.mp4 clip.gif --output-format gif --target-size-mb 8 --preview-only

# Full render (spends credits):
python3 python_quickstart.py clip.mp4 clip.gif --output-format gif --target-size-mb 8 --confirm-spend
node javascript_quickstart.mjs clip.mp4 clip.gif --output-format gif --target-size-mb 8 --confirm-spend
file clip.gif   # expect: GIF image data
```

(`curl.sh` always produces MP4; use the Python/JavaScript quickstarts, or
change `output_format` in its options JSON to `"gif"`.)

## What happens under the hood

1. `POST https://condensevideo.com/api/uploads/create` with
   `{"filename": "clip.mp4", "content_type": "video/mp4", "size_bytes": …, "tool_slug": "compress-mp4", "options": {"profile": "balanced", "output_format": "gif", "quality_mode": "quality", "target_size_mb": 8}}`
   and header `Authorization: Bearer $CONDENSEVIDEO_API_KEY`.
   Supported outputs are `mp4`, `webm`, `gif` and `mp3` — confirm current
   runtime status any time via the public
   `GET https://condensevideo.com/api/tools/capabilities?slug=compress-mp4`.
2. `PUT` the file bytes to the returned `upload.url` with **all**
   `upload.headers` (no API key on the signed URL).
3. `POST /api/uploads/complete` with `{"job_id": "…"}` — returns the credit
   estimate. Any `target_size_mb` charges the 1.45× target-size operation
   multiplier.
4. `POST /api/jobs/{id}/start-preview` — **free**. Never send
   `target_size_mb` in a preview. Poll `GET /api/jobs/{id}` until
   `job.status` is `preview_complete`; `POST /api/jobs/{id}/preview-url`
   returns `preview_url` and `preview_format` if you want to eyeball it.
5. `POST /api/jobs/{id}/start-full` — **spends credits** (needs `jobs:spend`;
   `402` = insufficient credits).
6. Poll until `complete`, then `POST /api/jobs/{id}/download-url` (needs
   `jobs:download`) and fetch `download_url`.

## Tips

- **Short and small wins.** GIF has no inter-frame compression worth the name
  and a 256-colour palette. Keep clips to a few seconds, and use
  `target_size_mb` (5–10 MB posts well in most places) rather than hoping.
- **MP4/WebM usually beats GIF.** For Discord, Slack, GitHub READMEs and most
  social platforms, a muted looping MP4/WebM is a fraction of the size at
  better quality. Reach for GIF only where video genuinely is not accepted
  (some email clients, older forums/wikis).
- **Quality mode:** `quality_mode: "quality"` for the final, `"fast"` while
  iterating on size.
- Max upload is 5 GiB. `429` responses carry `Retry-After` — wait instead of
  retrying in a loop.
