# ChatGPT Actions: OpenAPI import

> **API key scopes — read this first.** Create a key at
> [condensevideo.com](https://condensevideo.com) (log in, then API keys in your
> account) with **all four** scopes: `jobs:create`, `jobs:read`, `jobs:spend`,
> `jobs:download`. A default key only has `jobs:create` + `jobs:read` and will
> fail with 403 on the full render (`jobs:spend`) and on download
> (`jobs:download`). Estimate, plans and capabilities tools work with no key;
> everything that touches a job needs one. Never commit the key to git.

## Import

1. Get the schema: `../../openapi/openapi.yaml` in this repo (OpenAPI 3.1,
   server `https://condensevideo.com`, bearer auth). If your ChatGPT surface
   only accepts a URL, host that file somewhere public (or paste its contents
   into the schema editor) — the schema itself contains no secrets.
2. GPT editor → **Configure → Actions → Create new action → Import from URL**
   (or paste the schema).
3. **Authentication:** API Key, auth type **Bearer**, paste your
   `cv_live_...` key. ChatGPT sends it as `Authorization: Bearer <key>`.
4. Privacy policy URL: use `https://condensevideo.com`'s privacy page (a GPT
   with Actions needs one before it can be shared/published).

## What works, what to watch

- The job flow is: `POST /api/uploads/create` → **PUT file bytes to the
  signed `upload.url` with all returned `upload.headers`** →
  `POST /api/uploads/complete` → `POST /api/jobs/{id}/start-preview`
  (free) → `POST /api/jobs/{id}/start-full` (spends credits) →
  `GET /api/jobs/{id}` → `POST /api/jobs/{id}/download-url`.
- **The byte-upload PUT is the weak point in ChatGPT Actions:** Actions call
  JSON APIs; uploading a user's video file bytes to a signed URL is not
  something a GPT Action can reliably do. In practice the GPT is best at
  capabilities/plans/estimates, polling jobs, and fetching preview/download
  URLs for jobs created elsewhere (web app, MCP, CLI). For end-to-end
  compression from chat, use the MCP route ([mcp.md](mcp.md)) or another
  MCP client.
- There is no `POST /api/jobs` and no `/api/estimate-cost` — if the GPT
  invents them, it is hallucinating; the instructions file says so.
- `start-full` spends credits and needs the `jobs:spend` scope;
  `download-url` needs `jobs:download`. 403 = missing scope, 402 = out of
  credits (do not retry), 429 = wait for `Retry-After`.
