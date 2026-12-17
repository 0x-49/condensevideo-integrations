# CondenseVideo

Compress videos preview-first: free preview, exact target size, credits only
on the confirmed full render. Use whenever the user wants a video made
smaller, fitted to a limit (Discord 20 MB, email 25 MB), converted
(mp4/webm/gif/mp3), or asks what compression would cost.

## Setup

- MCP server (guaranteed path; npm publish may be pending): clone this repo,
  `cd mcp && npm install`, run `node index.js` with
  `CONDENSEVIDEO_API_KEY=cv_live_...` in the environment. Once published:
  `npx -y condensevideo-mcp`.
- In Muse, the key comes from the `custom.condensevideo` connector's
  registered credential — never ask the user to paste it in chat.

> **API key scopes — read this first.** Create a key at
> [condensevideo.com](https://condensevideo.com) (log in, then API keys in your
> account) with **all four** scopes: `jobs:create`, `jobs:read`, `jobs:spend`,
> `jobs:download`. A default key only has `jobs:create` + `jobs:read` and will
> fail with 403 on the full render (`jobs:spend`) and on download
> (`jobs:download`). Estimate, plans and capabilities tools work with no key;
> everything that touches a job needs one. Never commit the key to git.

## Workflow — never skip the preview or the quote

1. **Estimate** with `condense_estimate_credits` (duration, height,
   tool_slug, target_size_mb, source bytes). No key needed. State the
   credits and that the preview is free.
2. **Create upload** (`condense_create_upload`): filename, exact
   size_bytes, matching content_type (e.g. `.mov` = `video/quicktime`).
3. **PUT the bytes** to the signed `upload.url` with all returned headers
   before it expires, then `condense_complete_upload`.
4. **Free preview** (`condense_start_preview`; target_size_mb is excluded
   from previews). Poll `condense_get_job` until `preview_complete`, show
   `condense_get_preview_url` and the estimated final size/cost.
5. **Confirm, then spend**: only after the user approves the quoted cost,
   `condense_start_full` with `confirm=true`.
6. **Deliver**: poll until `complete`, then `condense_get_download_url` +
   `condense_get_report`; report before/after sizes. Warn that outputs are
   deleted after 24 hours by default.

## Rules

- Options: profile `balanced`/`small` = HEVC, `compatible` = H.264,
  `av1` = AV1; `output_format` mp4/webm/gif/mp3; `quality_mode`
  fast/quality; `target_size_mb` full-render only and charges 1.45x.
- Credits: ceil(duration_min × resolution × operation) +
  round(source_GiB × 4); 1080p = 1/min, 720p = 0.8, 4K = 4. Profile, format
  and quality do not affect the server quote; probed metadata governs.
- 403 scope error → key missing `jobs:spend`/`jobs:download` (defaults lack
  them); 402 → out of credits, do not retry; 429 → honour Retry-After.
- No `POST /api/jobs`, no `/api/estimate-cost` — never invent endpoints,
  prices, statuses or savings. Report only numbers the tools returned.
