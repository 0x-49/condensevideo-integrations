# Compress a video to under 20 MB for Discord

Discord's free upload limit is the classic reason to target a size instead of
a quality. CondenseVideo does it with one option: `target_size_mb: 20` on the
full render. The preview is free, so you can check the result looks acceptable
before spending any credits.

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
PREVIEW_ONLY=1 ./curl.sh clip.mov clip-discord.mp4 20

# Full render to <= 20 MB (spends credits):
CONFIRM_SPEND=1 ./curl.sh clip.mov clip-discord.mp4 20

# Or Python / JavaScript:
python3 python_quickstart.py clip.mov clip-discord.mp4 --target-size-mb 20 --confirm-spend
node javascript_quickstart.mjs clip.mov clip-discord.mp4 --target-size-mb 20 --confirm-spend
```

## What happens under the hood

1. `POST https://condensevideo.com/api/uploads/create` with
   `{"filename": "clip.mov", "content_type": "video/quicktime", "size_bytes": …, "tool_slug": "compress-mp4", "options": {"profile": "balanced", "output_format": "mp4", "quality_mode": "quality", "target_size_mb": 20}}`
   and header `Authorization: Bearer $CONDENSEVIDEO_API_KEY`.
2. `PUT` the file bytes to the returned `upload.url` with **all**
   `upload.headers` (no API key on the signed URL).
3. `POST /api/uploads/complete` with `{"job_id": "…"}` — returns the credit
   estimate. Any `target_size_mb` charges the 1.45× target-size operation
   multiplier, on top of roughly 1 credit per minute of 1080p.
4. `POST /api/jobs/{id}/start-preview` — **free**. Never send
   `target_size_mb` in a preview. Poll `GET /api/jobs/{id}` until
   `job.status` is `preview_complete`.
5. `POST /api/jobs/{id}/start-full` with `target_size_mb: 20` — **spends
   credits** (needs `jobs:spend`; `402` = insufficient credits).
6. Poll until `complete`, then `POST /api/jobs/{id}/download-url` (needs
   `jobs:download`) and fetch `download_url`.

## Tips

- **Leave headroom if it matters.** Targeting exactly 20 MB is designed to
  land at or under the limit, but if a community server or client applies a
  slightly lower cap, use `--target-size-mb 19`.
- **Long video, small target = soft picture.** A 10-minute clip squeezed into
  20 MB will look rough no matter the encoder. Trim first, or accept a lower
  resolution: `profile: "small"` (HEVC) squeezes harder than `balanced`;
  `compatible` (H.264) plays everywhere but is less efficient. Discord plays
  HEVC in most modern clients; if your audience is on older devices, prefer
  `compatible`.
- **Check the preview.** That is what it is for: 10 free seconds at the chosen
  profile/format before any credits move.
- Max upload is 5 GiB. `429` responses carry `Retry-After` — wait instead of
  retrying in a loop.
