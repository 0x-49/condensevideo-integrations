# CondenseVideo in VS Code

Add CondenseVideo as an MCP server for VS Code's agent mode (Copilot Chat) so it can compress videos from the editor.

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

### 2. Add it to VS Code

Create `.vscode/mcp.json` in your workspace (or run **MCP: Open User Configuration** from the Command Palette for a user-level file). Note VS Code uses `"servers"`, not `"mcpServers"`:

```json
{
  "servers": {
    "condensevideo": {
      "type": "stdio",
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

Once `condensevideo-mcp` is published to npm, replace `"command": "node", "args": ["/absolute/path/to/condensevideo-integrations/mcp/index.js"]` with `"command": "npx", "args": ["-y", "condensevideo-mcp"]`.

### 3. Start it

Open `.vscode/mcp.json` and click **Start** above the `condensevideo` entry (or **MCP: List Servers**), then use the tools from Copilot Chat in Agent mode. Do not auto-approve `condense_start_full` — it spends credits.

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
