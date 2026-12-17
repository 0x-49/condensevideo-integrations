# CondenseVideo CLI

`condensevideo_cli.py` — stdlib-only Python, uses the SDK in
`../sdks/python/`. All output is JSON.

## 2-minute quickstart

```bash
python3 condensevideo_cli.py health          # public, no key
python3 condensevideo_cli.py capabilities    # public, no key
python3 condensevideo_cli.py estimate --duration-seconds 120 --height 1080

export CONDENSEVIDEO_API_KEY=cv_live_...
python3 condensevideo_cli.py preview clip.mp4            # free
python3 condensevideo_cli.py compress clip.mp4 \
    --output clip-small.mp4 --target-size-mb 20 \
    --yes-spend-credits                                  # spends credits
```

`bash example.sh clip.mp4` runs health + estimate + free preview.
`preview`/`compress` accept `--profile`, `--output-format`,
`--quality-mode`; `compress` also `--target-size-mb` and `--output`.
Without `--yes-spend-credits`, `compress` refuses and exits 2.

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
