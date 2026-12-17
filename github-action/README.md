# CondenseVideo GitHub Action

Compress a video in CI with the [CondenseVideo](https://condensevideo.com)
API. The action is a composite action with an embedded, standard-library-only
Python script — no SDK install, no Docker image, works on any runner with
`python3` (all GitHub-hosted runners).

It runs the full preview-first flow:

1. `POST /api/uploads/create` → job + signed upload slot
2. `PUT` the file bytes to the signed URL with **all** `upload.headers`
3. `POST /api/uploads/complete`
4. `POST /api/jobs/{id}/start-preview` — **free**, 0 credits
5. Poll `GET /api/jobs/{id}` until `preview_complete`
6. `POST /api/jobs/{id}/start-full` — **spends credits**
7. Poll until `complete`, then `POST /api/jobs/{id}/download-url` and
   download the result to `output-file`

Set `preview-only: "true"` to stop after step 5 and spend nothing — use it
to smoke-test the wiring.

## Usage

Add your key as a repository secret named `CONDENSEVIDEO_API_KEY`
(**Settings → Secrets and variables → Actions**), then:

```yaml
name: Compress demo video
on:
  workflow_dispatch:

jobs:
  compress:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - name: Compress to under 20 MB (Discord)
        id: condense
        uses: ./github-action   # or owner/repo/github-action@ref once published
        with:
          api-key: ${{ secrets.CONDENSEVIDEO_API_KEY }}
          input-file: assets/demo.mov
          output-file: dist/demo.mp4
          target-size-mb: "20"

      - uses: actions/upload-artifact@v4
        with:
          name: compressed-video
          path: ${{ steps.condense.outputs.output-file }}
```

A runnable version of this lives in
[`../.github/workflows/example-compress.yml`](../.github/workflows/example-compress.yml).

## Inputs

| Input | Required | Default | Notes |
| --- | --- | --- | --- |
| `api-key` | yes | — | `cv_live_...` key, from a secret. Scopes below. |
| `input-file` | yes | — | Video to compress, max 5 GiB. |
| `output-file` | no | `compressed.mp4` | Destination path (parent dirs are created). |
| `target-size-mb` | no | *(empty)* | e.g. `20` Discord, `25` email. Any target charges the 1.45× target-size credit multiplier. Empty = compress by profile/quality. |
| `profile` | no | `balanced` | `balanced`/`small` (HEVC), `compatible` (H.264), `av1`. |
| `output-format` | no | `mp4` | `mp4`, `webm`, `gif`, `mp3`. |
| `quality-mode` | no | `quality` | `fast` or `quality`. |
| `tool-slug` | no | `compress-mp4` | CondenseVideo tool slug. |
| `preview-only` | no | `"false"` | `"true"` = free preview only, no credits, no output file. |
| `api-base` | no | `https://condensevideo.com` | API base URL. |
| `poll-timeout-seconds` | no | `1800` | Polling deadline per phase. |

## Outputs

| Output | Notes |
| --- | --- |
| `job-id` | CondenseVideo job id. |
| `status` | `preview_complete` (preview-only) or `complete`. |
| `output-file` | Path of the downloaded file; empty in preview-only mode. |

## API key and scopes

Create a key in your CondenseVideo account (login is only needed for advanced
features such as API keys; free use needs no login). Mint it with **all four**
scopes:

- `jobs:create` — create/complete upload, start-preview
- `jobs:read` — polling
- `jobs:spend` — start-full
- `jobs:download` — download-url

A default key (create + read only) fails at start-full/download with `403`.
The key is passed via environment, registered for log masking, and never
printed; signed upload/download URLs are never printed either. Never commit
a real key to a workflow file — always use a secret.

## Credits and failure modes

Previews are free. The full render spends credits
(≈1 credit per minute of 1080p before multipliers; any `target-size-mb`
applies the 1.45× target-size multiplier). The upload-complete step logs the
server estimate before anything is spent, so check the log on the first run —
or run `preview-only: "true"` first.

- `402` — insufficient credits; the step fails and does not retry.
- `403` — missing scope (see above).
- `409` — job in the wrong status for the call.
- `413` — input over 5 GiB.
- `429` — rate limit/cooldown; the error names the `Retry-After` value.
- Upload `PUT` failure — the signed URL expired (default 900s) or a header
  mismatched; re-run the job.

## Using the SDK/CLI instead

This action intentionally embeds the REST flow so it works before any package
is published. Once the Python SDK in [`../sdks/python`](../sdks/python) or the
CLI in [`../cli`](../cli) is installed in your workflow, the equivalent is a
few lines — see [`../examples/python_quickstart.py`](../examples/python_quickstart.py),
which uses the SDK when importable and falls back to the same REST flow.
