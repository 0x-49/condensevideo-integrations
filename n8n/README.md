# CondenseVideo in n8n

`condensevideo-workflow.json` is an importable n8n workflow with three HTTP
Request nodes against `https://condensevideo.com`:

| Node | Request | Auth |
| --- | --- | --- |
| GET Health (public) | `GET /api/api-health` | none |
| GET Capabilities (public) | `GET /api/tools/capabilities?slug=compress-mp4` | none |
| POST Create Upload | `POST /api/uploads/create` | `Authorization: Bearer <key>`, scope `jobs:create` |

## Import

1. In n8n: **Workflows → Import from File** (or paste the JSON via
   **⋯ → Import from clipboard** on newer versions) and pick
   `condensevideo-workflow.json`.
2. Give n8n your API key. Either:
   - set the environment variable `CONDENSEVIDEO_API_KEY` on the n8n process
     (the Create Upload node reads `$env.CONDENSEVIDEO_API_KEY`), or
   - edit the Create Upload node, delete the `Authorization` header parameter
     and attach an **HTTP Header Auth** credential named e.g.
     `CondenseVideo` with header name `Authorization` and value
     `Bearer cv_live_...`. This is the better option on n8n Cloud, where
     `$env` access is restricted.
3. Edit the **Config (edit me)** node so `filename`, `content_type` and
   `size_bytes` describe the real file. `content_type` must match the
   filename extension (`.mp4` → `video/mp4`, `.mov` → `video/quicktime`,
   `.webm` → `video/webm`) or the API returns `400`. Max upload is 5 GiB.
4. Execute the workflow. Create Upload returns `201` with
   `{ job: { id, status: "awaiting_upload" }, upload: { url, method, headers, expires_seconds } }`.

## API key and scopes

Create a key in your CondenseVideo account (login is only needed for advanced
features such as API keys and downloads; free use needs no login). Keys look
like `cv_live_...`. Mint the key with **all four** scopes for the full flow:

- `jobs:create` — create/complete upload, start-preview, preview-url
- `jobs:read` — `GET /api/jobs/{id}` polling, list jobs
- `jobs:spend` — start-full (**spends credits**)
- `jobs:download` — download-url

A default key (create + read only) cannot start a full render or download;
those calls return `403`. Never paste a real key into a workflow you export
or share — the shipped JSON only contains the `cv_live_REPLACE_ME`
placeholder.

## Completing the flow in n8n

The shipped workflow stops after create-upload because the binary source
(file on disk, Google Drive, S3, a webhook upload…) is different for every
user. Add these nodes after Create Upload:

1. **PUT the bytes** — HTTP Request node, method `PUT`,
   URL `={{ $json.upload.url }}`, body = your binary file. Copy **every**
   entry of `upload.headers` into the node's headers (the signed
   `Content-Length` must match exactly). Do **not** send your API key to the
   signed URL. Upload before `expires_seconds` runs out (default 900s).
2. **Complete** — `POST /api/uploads/complete`, Bearer auth, JSON body
   `{ "job_id": "{{ job id from step 1's create response }}" }`.
   Returns `{ job, estimate }` with `job.status: "uploaded"`.
3. **Free preview** — `POST /api/jobs/{id}/start-preview` with
   `{ "options": { "profile": "balanced", "output_format": "mp4", "quality_mode": "quality" } }`.
   Previews cost 0 credits; do not send `target_size_mb` here.
4. **Poll** — loop `GET /api/jobs/{id}` (Wait node + IF node) until
   `job.status` is `preview_complete` (or `failed`).
5. **Full render — spends credits** — `POST /api/jobs/{id}/start-full` with
   `options` including `target_size_mb` (e.g. `20` for Discord, `25` for
   email). `402` means insufficient credits; do not retry until topped up.
   Note any `target_size_mb` charges the 1.45× target-size operation
   multiplier.
6. **Poll** until `job.status` is `complete`, then
   `POST /api/jobs/{id}/download-url` with `{}` and fetch the returned
   `download_url` for the file bytes (the endpoint returns JSON, not the
   file).

Options reference: `profile` is `balanced`/`small` (HEVC), `compatible`
(H.264) or `av1`; `output_format` is `mp4`, `webm`, `gif` or `mp3`;
`quality_mode` is `fast` or `quality`. There is no separate codec field.

## Errors worth handling

- `401` — missing/invalid key. `403` — key lacks the scope for that call.
- `409` — wrong job status for the call (e.g. re-previewing a
  `preview_complete` job, or download before `complete`).
- `413` — file over the 5 GiB cap (500 MiB anonymous).
- `429` — rate limit/cooldown; honour the `Retry-After` header instead of
  retrying in a tight loop.
- `502` on start-full — worker submission failed; reserved credits are
  refunded.

For a complete scripted version of the same flow, see
[`../examples/curl.sh`](../examples/curl.sh).
