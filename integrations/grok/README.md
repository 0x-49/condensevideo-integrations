# CondenseVideo in Grok

Connect CondenseVideo to Grok over standard MCP (or OpenAPI) so it can estimate, preview and compress videos.

> **API key scopes — read this first.** Create a key at
> [condensevideo.com](https://condensevideo.com) (log in, then API keys in your
> account) with **all four** scopes: `jobs:create`, `jobs:read`, `jobs:spend`,
> `jobs:download`. A default key only has `jobs:create` + `jobs:read` and will
> fail with 403 on the full render (`jobs:spend`) and on download
> (`jobs:download`). Estimate, plans and capabilities tools work with no key;
> everything that touches a job needs one. Never commit the key to git.

## 2-minute quickstart

### 1. Get the MCP server (guaranteed path: clone)

npm publishing of `condensevideo-mcp` may still be pending, so the clone is
the path that always works:

```bash
git clone <this-repo-url> condensevideo-integrations
cd condensevideo-integrations/mcp
npm install
node index.js   # starts the stdio MCP server; Ctrl-C to stop — your client launches it for you
```

Note the absolute path to `mcp/index.js` — the config below points at it.
Requires Node.js 18+.

**Once published to npm**, you can skip the clone and use
`npx -y condensevideo-mcp` as the command instead (shown as the alternative
in each snippet). If `npx` 404s, it is not published yet — use the clone.

### 2. Register the MCP server (generic)

> **Honest note:** this guide uses the standard MCP/OpenAPI import shape.
> Grok's own settings UI may label the fields differently — map them as
> below and do not invent extra config keys. If Grok only accepts remote
> (HTTP) MCP servers, see the HTTP note at the end.

Wherever Grok lets you add an MCP server (settings, integrations, or a
config file), supply:

| Field | Value |
|---|---|
| Name | `condensevideo` |
| Transport | stdio (local command) |
| Command | `node` |
| Args | `["/absolute/path/to/condensevideo-integrations/mcp/index.js"]` |
| Env | `CONDENSEVIDEO_API_KEY=cv_live_...` |

The equivalent JSON, for clients that accept an MCP config file:

```json
{
  "mcpServers": {
    "condensevideo": {
      "command": "node",
      "args": [
        "/absolute/path/to/condensevideo-integrations/mcp/index.js"
      ],
      "env": {
        "CONDENSEVIDEO_API_KEY": "cv_live_..."
      }
    }
  }
}
```

Once `condensevideo-mcp` is published to npm, replace
`"command": "node", "args": ["/absolute/path/to/condensevideo-integrations/mcp/index.js"]` with
`"command": "npx", "args": ["-y", "condensevideo-mcp"]`.

Grok surfaces vary (web, app, API): use whichever of MCP or OpenAPI import your surface exposes. A hosted/web surface cannot launch a local `node` command — for those, run the HTTP mode below behind an authenticated tunnel, or use the OpenAPI import.

### 3. Verify

List the available tools in Grok; you should see the `condense_*` tools.
Start with `condense_estimate_credits` or `condense_capabilities` — both
work before you trust the key — then run a free preview.

### If only remote/HTTP MCP is supported

The server also speaks Streamable HTTP:

```bash
cd condensevideo-integrations/mcp
CONDENSEVIDEO_API_KEY=cv_live_... node index.js --http 8787
# MCP endpoint: http://127.0.0.1:8787/   health: GET /health
```

**Warning:** the HTTP mode has no per-request auth — anyone who can reach
the port can spend the env key's credits. Keep it on localhost or behind
your own authenticated proxy/tunnel; never expose it raw to the internet.

### OpenAPI alternative

If Grok imports OpenAPI instead of MCP, point it at
`../../openapi/openapi.yaml` in this repo with bearer auth
(`Authorization: Bearer cv_live_...`). Note the upload step itself is a PUT
of file bytes to a signed URL, which some OpenAPI-only clients cannot do —
MCP is the recommended path.

### Try it

Ask your agent:

> Estimate the credits to compress a 10-minute 1080p video to under 20 MB,
> then compress `demo.mov` to under 20 MB for Discord. Run the free preview
> first and only start the full render after I confirm the credit cost.

Tools exposed: `condense_estimate_credits`, `condense_get_plans`,
`condense_capabilities` (no key needed), `condense_create_upload`,
`condense_complete_upload`, `condense_start_preview` (free),
`condense_start_full` (spends credits — requires `confirm=true`),
`condense_get_job`, `condense_list_jobs`, `condense_get_preview_url`,
`condense_get_download_url`, `condense_get_report`.

Flow: estimate → create upload → PUT file bytes to the signed URL →
complete upload → free preview → confirm cost → full render → poll job →
download URL. Previews are free; credits are only spent on the full render.
