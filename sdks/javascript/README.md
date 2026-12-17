# CondenseVideo JavaScript SDK

Single file (`index.mjs`), **no dependencies** — global `fetch`, Node 18+.
Preview-first video compression: free previews, credits only on the full
render. (File upload/download read/write disk, so those are Node-only;
`health`/`capabilities`/`estimateCredits` work anywhere.)

## 2-minute quickstart

```bash
node example.mjs   # health + credit estimate, no key needed
export CONDENSEVIDEO_API_KEY=cv_live_...
node example.mjs clip.mp4              # free preview
node example.mjs clip.mp4 --compress   # full render (spends, asks first)
```

```js
import { CondenseVideo } from "./index.mjs";

const cv = new CondenseVideo();           // reads CONDENSEVIDEO_API_KEY
console.log(await cv.health());           // public
console.log(cv.estimateCredits({ durationSeconds: 120, height: 1080 }));
const result = await cv.preview("clip.mp4");   // free
console.log(result.preview_url);
const done = await cv.compressFile("clip.mp4", "clip-small.mp4", {
  confirmSpend: true, options: { target_size_mb: 20 },
});                                       // spends credits
console.log(done.output_path);
```

Methods: `health`, `capabilities`, `estimateCredits` (local),
`uploadFile`, `startPreview`, `startFull`, `getJob`, `wait`, `previewUrl`,
`downloadUrl`, `download`, plus one-call `preview` and `compressFile`.
Errors throw `CondenseVideoError` with `.status` and `.body`
(`{error, details?}`); 429s carry `.retryAfter`.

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
