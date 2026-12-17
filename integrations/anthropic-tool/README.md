# CondenseVideo + Anthropic tool use

Give your agent three tools — **estimate** (free, local), **preview**
(free, 0 credits) and **compress** (spends credits, guarded) — backed by
the SDK at `../../sdks/python/condensevideo.py` (imported by relative path, no extra package).

## 2-minute quickstart

```bash
pip install anthropic   # only for the live Claude loop
export CONDENSEVIDEO_API_KEY=cv_live_...
python3 example.py    # health + estimate + spend-guard demo, no spend
python3 example.py clip.mp4   # free preview of your clip
```

`TOOLS` is the Claude tool-definition list, `handle_tool_call(name, input)` dispatches `tool_use` blocks, and `run_claude(prompt)` is a minimal tool-use loop. The demo runs without the Anthropic SDK installed.

Tool contract for the model: call estimate first and show the user; run
the free preview before any paid render; only pass
`confirm_spend=true` / `confirmSpend=true` after the user explicitly
approves the spend — the tool refuses otherwise.

## API key & scopes

Create a key at [condensevideo.com](https://condensevideo.com) after logging
in, then:

```bash
export CONDENSEVIDEO_API_KEY=cv_live_...
```

The key is sent as `Authorization: Bearer <key>` to `https://condensevideo.com`.
Scopes: `jobs:create` (upload, preview, preview-url), `jobs:read` (poll
status), `jobs:spend` (full render), `jobs:download` (download result).

> **Warning:** default keys only have `jobs:create` + `jobs:read`, so they
> **cannot** start a full render or download. Create a key with all four
> scopes for the full flow.

## Credits & the spend guard

Previews are **free** (0 credits). A full render costs **~1 credit per
minute of 1080p** (resolution/target-size multipliers apply; new accounts
get **25 free credits**). Every compress path here refuses to spend unless
you explicitly confirm (`confirm_spend=True` / `confirmSpend: true` /
`--yes-spend-credits`), so an agent or script can't spend by accident.
Estimate first, show the user, then confirm.

## How it works

1. `POST /api/uploads/create` → job + signed upload slot
2. `PUT` the file bytes to the signed URL with **all** returned headers
3. `POST /api/uploads/complete` → server probes the file, returns an estimate
4. `POST /api/jobs/{id}/start-preview` (free) or `.../start-full` (spends)
5. Poll `GET /api/jobs/{id}` until `preview_complete` / `complete` / `failed`
6. `POST /api/jobs/{id}/preview-url` or `.../download-url` for a signed URL

Public, no key needed: `GET /api/api-health`, `GET /api/tools/capabilities`.
Options: `profile` (`balanced`|`small`|`compatible`|`av1`), `output_format`
(`mp4`|`webm`|`gif`|`mp3`), `quality_mode` (`fast`|`quality`),
`target_size_mb` (full render only).
