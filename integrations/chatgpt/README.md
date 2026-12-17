# CondenseVideo in ChatGPT

Two routes, depending on what you are building:

1. **Custom GPT with Actions** (works today, no hosting): import the
   CondenseVideo OpenAPI schema as an Action. See
   [actions-openapi.md](actions-openapi.md) and paste
   [gpt-instructions.md](gpt-instructions.md) as the GPT's instructions.
2. **MCP connector** (developer mode / remote MCP): ChatGPT connects to
   *remote* MCP servers over HTTP — it cannot launch a local `node`
   command. See [mcp.md](mcp.md).

> **API key scopes — read this first.** Create a key at
> [condensevideo.com](https://condensevideo.com) (log in, then API keys in your
> account) with **all four** scopes: `jobs:create`, `jobs:read`, `jobs:spend`,
> `jobs:download`. A default key only has `jobs:create` + `jobs:read` and will
> fail with 403 on the full render (`jobs:spend`) and on download
> (`jobs:download`). Estimate, plans and capabilities tools work with no key;
> everything that touches a job needs one. Never commit the key to git.

## 2-minute quickstart (Actions route)

1. Create an API key with `jobs:create`, `jobs:read`, `jobs:spend` and
   `jobs:download` (see the warning above — default keys cannot finish a job).
2. In ChatGPT: **Explore GPTs → Create → Configure → Actions → Create new
   action**, import `../../openapi/openapi.yaml` from this repo, set
   authentication to **API Key / Bearer** and paste the key. Details and
   caveats: [actions-openapi.md](actions-openapi.md).
3. Paste [gpt-instructions.md](gpt-instructions.md) into **Instructions**.
4. Test: ask the GPT for capabilities/plans first (no spend), then a free
   preview, and only confirm a full render when it quotes the credit cost.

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

## MCP server (for the connector route)

npm publishing may still be pending, so clone is the guaranteed path:

```bash
git clone <this-repo-url> condensevideo-integrations
cd condensevideo-integrations/mcp
npm install
CONDENSEVIDEO_API_KEY=cv_live_... node index.js --http 8787
# once published to npm: npx -y condensevideo-mcp --http 8787
```

ChatGPT needs that HTTP endpoint exposed through an authenticated
tunnel/proxy — see [mcp.md](mcp.md) for the security warning (HTTP mode has
no per-request auth).
