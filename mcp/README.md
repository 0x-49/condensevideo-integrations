# CondenseVideo MCP server

```bash
git clone https://github.com/0x-49/condensevideo-integrations
cd condensevideo-integrations/mcp && npm install
CONDENSEVIDEO_API_KEY=cv_live_... node index.js          # stdio
CONDENSEVIDEO_API_KEY=cv_live_... node index.js --http   # Streamable HTTP :8787, GET /health
```
Once published to npm: `npx -y condensevideo-mcp`.
Key scopes needed: jobs:create, jobs:read, jobs:spend, jobs:download.
Tools: estimate (no key), plans (no key), capabilities (no key), create/complete upload,
start preview (free), start full (confirm=true required, spends), get/list jobs, preview/download URL, report.
