# Compress a video to under 25 MB for email

Most mail providers cap attachments around 25 MB (Gmail's limit, and the size
many corporate gateways enforce). Target 25 MB — or 24 MB for headroom — with
`target_size_mb` on the full render. The preview is free, so you can check
quality before spending credits.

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
PREVIEW_ONLY=1 ./curl.sh walkthrough.mov walkthrough-email.mp4 24

# Full render (spends credits). 24 MB leaves headroom under a 25 MB cap:
CONFIRM_SPEND=1 ./curl.sh walkthrough.mov walkthrough-email.mp4 24

# Or Python / JavaScript:
python3 python_quickstart.py walkthrough.mov walkthrough-email.mp4 --target-size-mb 24 --confirm-spend
node javascript_quickstart.mjs walkthrough.mov walkthrough-email.mp4 --target-size-mb 24 --confirm-spend
```

## What happens under the hood

1. `POST https://condensevideo.com/api/uploads/create` with
   `{"filename": "walkthrough.mov", "content_type": "video/quicktime", "size_bytes": …, "tool_slug": "compress-mp4", "options": {"profile": "balanced", "output_format": "mp4", "quality_mode": "quality", "target_size_mb": 24}}`
   and header `Authorization: Bearer $CONDENSEVIDEO_API_KEY`.
2. `PUT` the file bytes to the returned `upload.url` with **all**
   `upload.headers` (no API key on the signed URL).
3. `POST /api/uploads/complete` with `{"job_id": "…"}` — returns the credit
   estimate. Any `target_size_mb` charges the 1.45× target-size operation
   multiplier, on top of roughly 1 credit per minute of 1080p.
4. `POST /api/jobs/{id}/start-preview` — **free**. Never send
   `target_size_mb` in a preview. Poll `GET /api/jobs/{id}` until
   `job.status` is `preview_complete`.
5. `POST /api/jobs/{id}/start-full` with `target_size_mb: 24` — **spends
   credits** (needs `jobs:spend`; `402` = insufficient credits).
6. Poll until `complete`, then `POST /api/jobs/{id}/download-url` (needs
   `jobs:download`) and fetch `download_url`.

## Tips

- **Target below the cap.** MIME/base64 encoding inflates an attachment by
  roughly a third on the wire, and some gateways count the encoded size.
  If recipients are on strict corporate mail, `--target-size-mb 18` is the
  safer attachment; 24 MB suits Gmail-to-Gmail.
- **Compatibility beats efficiency for email.** Recipients open attachments on
  whatever device is in front of them. `profile: "compatible"` (H.264 MP4)
  plays essentially everywhere; `balanced`/`small` (HEVC) are smaller for the
  same quality but can fail on older Windows machines without the HEVC codec.
  For a known-modern audience, HEVC is fine.
- **Screen recordings:** text legibility dies first when bitrate is squeezed.
  Check the free preview at 100% zoom before the full render, and consider
  trimming dead air instead of shrinking further.
- Max upload is 5 GiB. `429` responses carry `Retry-After` — wait instead of
  retrying in a loop.
