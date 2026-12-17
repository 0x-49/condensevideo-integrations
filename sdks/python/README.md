# CondenseVideo Python SDK

Single file (`condensevideo.py`), **standard library only** — copy it into
your project or add this folder to `sys.path`. Preview-first video
compression: free previews, credits only on the full render.

## 2-minute quickstart

```bash
python3 example.py   # health + credit estimate, no key needed
export CONDENSEVIDEO_API_KEY=cv_live_...
python3 example.py clip.mp4              # free preview
python3 example.py clip.mp4 --compress   # full render (spends, asks first)
```

```python
from condensevideo import CondenseVideo

cv = CondenseVideo()                      # reads CONDENSEVIDEO_API_KEY
print(cv.health())                        # public
print(cv.estimate_credits(120, height=1080))   # local, ~2 credits
result = cv.preview("clip.mp4")           # free
print(result["preview_url"])
done = cv.compress_file("clip.mp4", "clip-small.mp4",
                        options={"target_size_mb": 20},
                        confirm_spend=True)   # spends credits
print(done["output_path"])
```

Methods: `health`, `capabilities`, `estimate_credits` (local),
`upload_file`, `start_preview`, `start_full`, `get_job`, `wait`,
`preview_url`, `download_url`, `download`, plus one-call `preview` and
`compress_file`. Errors raise `CondenseVideoError` with `.status` and
`.body` (`{error, details?}`); 429s carry `.retry_after`.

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
