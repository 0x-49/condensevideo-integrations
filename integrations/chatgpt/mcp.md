# ChatGPT + MCP

> **API key scopes — read this first.** Create a key at
> [condensevideo.com](https://condensevideo.com) (log in, then API keys in your
> account) with **all four** scopes: `jobs:create`, `jobs:read`, `jobs:spend`,
> `jobs:download`. A default key only has `jobs:create` + `jobs:read` and will
> fail with 403 on the full render (`jobs:spend`) and on download
> (`jobs:download`). Estimate, plans and capabilities tools work with no key;
> everything that touches a job needs one. Never commit the key to git.

ChatGPT's MCP support (connectors / developer mode, where available on your
plan) connects to **remote** MCP servers over HTTP. It cannot run a local
stdio command like `node mcp/index.js` or `npx -y condensevideo-mcp` — those
are for desktop/IDE clients (Claude Desktop, Cursor, VS Code, …).

## Run the server over HTTP

npm publishing may still be pending, so clone first (the guaranteed path):

```bash
git clone <this-repo-url> condensevideo-integrations
cd condensevideo-integrations/mcp
npm install
CONDENSEVIDEO_API_KEY=cv_live_... node index.js --http 8787
# MCP endpoint: http://127.0.0.1:8787/   health: GET /health
```

Once published, `npx -y condensevideo-mcp --http 8787` is the equivalent.

## Connect it

Expose that endpoint to ChatGPT through an **authenticated** tunnel/proxy
you control, then add it as a custom MCP connector in ChatGPT's
connector/developer settings using the public HTTPS URL of the tunnel.

> **Security warning:** HTTP mode has no per-request auth — anyone who can
> reach the port can spend the env key's credits (`confirm=true` on
> `condense_start_full` is a client-side guard only). Never expose the raw
> port to the internet; put authentication in front of it and use a key
> scoped to exactly `jobs:create`, `jobs:read`, `jobs:spend`,
> `jobs:download`.

If you cannot host/tunnel it, use the Actions route instead
([actions-openapi.md](actions-openapi.md)) — with its upload caveat — or an
MCP desktop client for the full flow.
