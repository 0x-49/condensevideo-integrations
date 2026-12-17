# CondenseVideo

- `custom.condensevideo` connects Muse to CondenseVideo through its REST API
  at `https://condensevideo.com` and the `condensevideo-mcp` MCP server in
  this repo (`../../mcp/index.js`). It authenticates with the registered
  `api_key` credential as a bearer header and calls only
  `condensevideo.com` (plus the signed upload/download URLs the API returns).

- Preview-first: previews are free, credits are spent only on the full
  render. Never start a full render without estimating the credit cost and
  getting the user's confirmation.

## Connect

- Register the connection with `credentials.request_api_access` and these
  details. Reuse them to reconnect:

```json
{
  "provider": "condensevideo",
  "auth_scheme": "api_key",
  "placement": "bearer_header",
  "api_hosts": ["condensevideo.com"]
}
```

- The user creates the key at condensevideo.com (log in, API keys in the
  account) and enters it on the secure capture page. Never ask the user to
  paste a `cv_live_...` key in chat, and never write one to a file, command
  argument or log.

> **API key scopes — read this first.** Create a key at
> [condensevideo.com](https://condensevideo.com) (log in, then API keys in your
> account) with **all four** scopes: `jobs:create`, `jobs:read`, `jobs:spend`,
> `jobs:download`. A default key only has `jobs:create` + `jobs:read` and will
> fail with 403 on the full render (`jobs:spend`) and on download
> (`jobs:download`). Estimate, plans and capabilities tools work with no key;
> everything that touches a job needs one. Never commit the key to git.

## MCP server

- Guaranteed path (npm publish may be pending): clone this repo,
  `cd mcp && npm install`, then run `node index.js` (stdio) with
  `CONDENSEVIDEO_API_KEY` set in the environment by the credential flow.
- Once published: `npx -y condensevideo-mcp`.
- HTTP mode (`node index.js --http 8787`) has no per-request auth; keep it
  on localhost or behind an authenticated proxy.

## Job flow

1. `condense_estimate_credits` / `condense_get_plans` /
   `condense_capabilities` — no key needed.
2. `condense_create_upload` (`jobs:create`) → PUT file bytes to the signed
   `upload.url` with **all** returned `upload.headers` before expiry →
   `condense_complete_upload`.
3. `condense_start_preview` — free. Poll `condense_get_job` until
   `preview_complete`, then `condense_get_preview_url`.
4. Quote the credit cost, get confirmation, then `condense_start_full`
   with `confirm=true` (`jobs:spend`).
5. Poll until `complete`, then `condense_get_download_url`
   (`jobs:download`) and `condense_get_report`.

There is no `POST /api/jobs` and no `/api/estimate-cost`; do not invent
endpoints. Billing, API-key and account endpoints reject API keys (403,
session only).

## Recover from errors

- 403 with a scope message: the key lacks a scope (default keys only have
  `jobs:create` + `jobs:read`; full render needs `jobs:spend`, download
  needs `jobs:download`). Ask the user to mint a key with all four scopes;
  do not reconnect blindly.
- 402: insufficient credits — do not retry `start-full` until credits are
  added.
- 429: honour `Retry-After`; do not loop.
- After a failed or timed-out change, read the job state before retrying —
  the first request may have completed.

## Limits

- Max upload 5 GiB (500 MiB anonymous); free preview is 10 seconds.
- Uploads/outputs deleted after 24 hours by default (Pro and above up to
  7 days) — deliver the download URL promptly.
- Credits: `ceil(duration_min × resolution-by-height × operation) +
  round(source_GiB × 4)`, 1 minimum; any `target_size_mb` = 1.45x
  operation; profile/format/quality do not change the quote. The server
  quote from probed metadata governs over any estimate.

## Related skills

- The `condensevideo` skill (`SKILL.md` beside this file) carries the
  workflow. Use `muse.skill_search` / `muse.connector_search` for others.
