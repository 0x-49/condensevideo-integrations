# CondenseVideo Integrations

Preview-first video compression for agents and apps. **Free preview, see the exact size, pay credits only on the full render.**
25 free credits on signup · ~1 credit per minute of 1080p · files deleted after 24h by default · max 5 GB.

Site: https://condensevideo.com · Pricing: https://condensevideo.com/pricing/

## 2-minute quickstart (any platform)

1. Sign up at https://condensevideo.com (magic link / Google / email), create an API key with scopes
   **`jobs:create`, `jobs:read`, `jobs:spend`, `jobs:download`** (default keys lack spend/download and cannot finish the flow).
2. `export CONDENSEVIDEO_API_KEY=cv_live_...`
3. Pick your platform below, paste the config, ask your agent: *"Compress demo.mp4 to under 20 MB for Discord. Preview first, show me the size, then confirm before spending credits."*

## Platforms

| Platform | Folder | How |
|---|---|---|
| Muse (connector + skill) | [integrations/muse](integrations/muse) | custom connector + skill |
| Instinct | [integrations/instinct](integrations/instinct) | MCP / OpenAPI import |
| ChatGPT (Actions + MCP) | [integrations/chatgpt](integrations/chatgpt) | OpenAPI Actions / MCP |
| Grok | [integrations/grok](integrations/grok) | MCP / OpenAPI |
| Claude Code / Claude Desktop | [integrations/claude-code](integrations/claude-code) | MCP |
| OpenCode | [integrations/opencode](integrations/opencode) | MCP |
| Hermes Agent | [integrations/hermes](integrations/hermes) | MCP / tool |
| Cursor | [integrations/cursor](integrations/cursor) | MCP |
| Windsurf | [integrations/windsurf](integrations/windsurf) | MCP |
| VS Code | [integrations/vscode](integrations/vscode) | MCP |
| Cline | [integrations/cline](integrations/cline) | MCP |
| Continue | [integrations/continue](integrations/continue) | MCP |
| Zed | [integrations/zed](integrations/zed) | MCP context server |
| LangChain | [integrations/langchain](integrations/langchain) | Python tool |
| CrewAI | [integrations/crewai](integrations/crewai) | Python tool |
| AutoGen | [integrations/autogen](integrations/autogen) | Python tool |
| LlamaIndex | [integrations/llamaindex](integrations/llamaindex) | Python tool |
| Vercel AI SDK | [integrations/vercel-ai-sdk](integrations/vercel-ai-sdk) | JS tool |
| OpenAI Agents SDK | [integrations/openai-agents](integrations/openai-agents) | Python tool |
| Anthropic tool use | [integrations/anthropic-tool](integrations/anthropic-tool) | tool schema |
| n8n | [n8n](n8n) | importable workflow |
| Python SDK | [sdks/python](sdks/python) | stdlib only |
| JavaScript SDK | [sdks/javascript](sdks/javascript) | fetch, no deps |
| CLI | [cli](cli) | python3, no deps |
| GitHub Action | [github-action](github-action) | compress in CI |
| Postman | [postman](postman) | collection + env |
| MCP server | [mcp](mcp) | stdio + HTTP |
| OpenAPI 3.1 | [openapi/openapi.yaml](openapi/openapi.yaml) | verified vs production |

## The flow (every integration)

```
POST /api/uploads/create   {filename, content_type, size_bytes, tool_slug:"compress-mp4", options}
  -> {job:{id}, upload:{url, headers}}        PUT file bytes to upload.url with ALL headers
POST /api/uploads/complete {job_id, metadata:{}}
POST /api/jobs/{id}/start-preview   free, 10s preview, exact size
POST /api/jobs/{id}/start-full      spends credits (confirm first!)
GET  /api/jobs/{id}                 poll until complete / preview_complete
POST /api/jobs/{id}/download-url {} -> {download_url}
```

Options: `profile` balanced/small=HEVC, compatible=H.264, av1 · `output_format` mp4/webm/gif/mp3 ·
`quality_mode` fast/quality · `target_size_mb` full-render only (e.g. 20 Discord, 25 email).
Public, no key: `GET /api/api-health`, `GET /api/tools/capabilities`.

## Safety rules for agents

- Always preview (free) and show exact size + credit estimate before `start-full`.
- Never spend credits without explicit user confirmation.
- On 402 stop (add credits), on 429 wait Retry-After, on 403 check key scopes.

MIT. Built by Software Automated Ltd.
