# CondenseVideo in Claude Code

Add CondenseVideo as an MCP server so Claude Code can compress demo videos, shrink assets and hit Discord/email size limits from the terminal.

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

### 2. Add it to Claude Code

Fastest — one command (user scope, available in every project):

```bash
claude mcp add --scope user condensevideo \
  -e CONDENSEVIDEO_API_KEY=cv_live_... \
  -- node /absolute/path/to/condensevideo-integrations/mcp/index.js
```

Once published to npm, the equivalent is:

```bash
claude mcp add --scope user condensevideo \
  -e CONDENSEVIDEO_API_KEY=cv_live_... \
  -- npx -y condensevideo-mcp
```

Or commit a project-scoped `.mcp.json` at your repo root (use an env-var
reference so the key itself never lands in git — see `mcp.json.example`):

```json
{
  "mcpServers": {
    "condensevideo": {
      "command": "node",
      "args": [
        "/absolute/path/to/condensevideo-integrations/mcp/index.js"
      ],
      "env": {
        "CONDENSEVIDEO_API_KEY": "${CONDENSEVIDEO_API_KEY}"
      }
    }
  }
}
```

### 3. Verify

```bash
claude mcp list        # condensevideo should show as connected
```

Then start `claude` and ask it to estimate or compress a video.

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
