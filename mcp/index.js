#!/usr/bin/env node
// CondenseVideo MCP server.
// Transports: stdio (default, for Claude Desktop / Cursor / VS Code / Windsurf etc.)
//             Streamable HTTP with --http [port] (for remote agent connectors).
// Auth: CONDENSEVIDEO_API_KEY env (cv_live_... key from your CondenseVideo account).
//       Sent as Authorization: Bearer <key>. Estimate, plans and capabilities
//       tools work without a key (capabilities is a public endpoint).
//       Key scopes (api/_lib/security.js requiredApiKeyScope): GET jobs =
//       jobs:read; POST uploads + start-preview/preview-url/report =
//       jobs:create; start-full = jobs:spend; download-url = jobs:download.
//       A default key (jobs:create + jobs:read only) CANNOT start-full or
//       download: mint it with jobs:spend + jobs:download for the full flow.
//       Billing/api-keys/account/me reject API keys (403, session only).
//
// Payload shapes verified against production 2026-12-13 (see
// proof/VERIFICATION-2026-12-13.md). The job flow is:
//   POST /api/uploads/create {filename, content_type, size_bytes, tool_slug, options}
//     -> {job:{id}, upload:{url, method, headers}}
//   PUT file bytes to upload.url with upload.headers
//   POST /api/uploads/complete {job_id, metadata}
//   POST /api/jobs/{id}/start-preview {options}   (free; no target_size_mb)
//   POST /api/jobs/{id}/start-full {options}      (spends credits)
//   GET  /api/jobs/{id} / GET /api/jobs?limit=N
//   POST /api/jobs/{id}/preview-url | download-url | report  {}
// There is NO POST /api/jobs (405) and no /api/estimate-cost (404).
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import http from "node:http";

const BASE = (process.env.CONDENSEVIDEO_API_BASE || "https://condensevideo.com").replace(/\/$/, "");
const KEY = process.env.CONDENSEVIDEO_API_KEY || "";

// Published plans, verified against https://condensevideo.com/llms.txt and the
// live bundle 2026-12-13. Plan ids are the production ids (Creator = "starter",
// Scale/API = "scale"). GET /api/billing/plans exists but requires auth and
// billing routes reject API keys, so plans are served from this table.
const PLANS = [
  { id: "starter", name: "Creator", price_usd_month: 8, credits: 1000, retention: "24 hours", note: "~16.7 hours of 1080p" },
  { id: "pro", name: "Pro", price_usd_month: 26, credits: 5000, retention: "up to 7 days", note: "~83.3 hours of 1080p" },
  { id: "scale", name: "Scale/API", price_usd_month: 89, credits: 17000, retention: "up to 7 days", note: "~283.3 hours of 1080p, API access" },
  { id: "ultimate", name: "Ultimate", price_usd_month: 450, credits: 100000, retention: "up to 7 days", note: "~1,666.7 hours of 1080p" },
  { id: "god_tier", name: "God Tier", price_usd_month: 2250, credits: 500000, retention: "up to 7 days", note: "~8,333.3 hours of 1080p" },
  { id: "movie_production", name: "Movie Production", price_usd_month: 9000, credits: 3000000, retention: "up to 7 days", note: "~50,000 hours of 1080p" },
];
const TOPUPS = [
  { credits: 1000, price_usd: 9.6 },
  { credits: 5000, price_usd: 31.2 },
  { credits: 17000, price_usd: 106.8 },
  { credits: 100000, price_usd: 540 },
  { credits: 500000, price_usd: 2700 },
  { credits: 3000000, price_usd: 10800 },
];

// Credit estimate mirrors production api/_lib/billing.js estimateCredits()
// (verified in repo main 372086ec, 2026-12-16): duration x resolution-by-
// height-threshold x operation-by-tool-slug/target, ceil, 1 minimum, PLUS
// size credits round(source_GiB * 4). Profile/output_format/quality_mode do
// NOT change the server quote (the pre-2026-12-16 MCP multipliers for them
// over-quoted, e.g. 10 min 1080p quality: 14 vs server 10). Estimate only:
// the server quote from probed duration/height/source bytes governs.
const RESOLUTION_THRESHOLDS = [[360,0.45],[480,0.6],[720,0.8],[1080,1],[1440,2],[2160,4],[4320,12],[8640,32]];
function resolutionMultiplier(height) {
  const h = Number(height || 1080);
  for (const [threshold, mult] of RESOLUTION_THRESHOLDS) if (h <= threshold) return mult;
  return 32; // server caps above 8640p at 32x (docs' 45x row does not exist in code)
}
function operationMultiplier(toolSlug = "", { targetSizeMb } = {}) {
  const slug = String(toolSlug).toLowerCase();
  if (slug.includes("estimate")) return 0;
  if (Number(targetSizeMb) > 0) return 1.45;
  if (slug.includes("target") || slug.includes("under-") || (slug.includes("to-") && slug.includes("mb"))) return 1.45;
  if (slug.includes("convert") && slug.includes("compress")) return 1.35;
  if (slug.includes("crop") || slug.includes("resize") || slug.includes("square") || slug.includes("vertical")) return 1.15;
  if (slug.includes("downscale") || slug.includes("preset") || slug.includes("platform")) return 1.1;
  if (slug.includes("convert") || slug.includes("to-webm") || slug.includes("to-gif")) return 0.8;
  if (slug.includes("trim") || slug.includes("mute") || slug.includes("extract-audio") || slug.includes("to-mp3")) return 0.25;
  return 1;
}
function creditsFor({ durationSeconds, height = 1080, toolSlug = "compress-mp4", targetSizeMb, sourceBytes }) {
  const op = operationMultiplier(toolSlug, { targetSizeMb });
  const sizeCredits = Math.max(0, Math.round(((Number(sourceBytes) || 0) / (1024 ** 3)) * 4));
  if (op === 0) return { credits: 0, raw_credits: 0, resolution_multiplier: 1, operation_multiplier: 0, size_credits: 0 };
  const duration = Number(durationSeconds || 0);
  if (!duration && Number(sourceBytes) > 0) {
    const rawImage = Math.max(1, Math.ceil((Number(sourceBytes) / 1024 / 1024) / 25) * op);
    return { credits: Math.ceil(rawImage) + sizeCredits, raw_credits: rawImage, resolution_multiplier: 1, operation_multiplier: op, size_credits: sizeCredits };
  }
  const res = resolutionMultiplier(height);
  const raw = Math.max(duration / 60, 1 / 60) * res * op;
  return { credits: Math.max(1, Math.ceil(raw)) + sizeCredits, raw_credits: raw, resolution_multiplier: res, operation_multiplier: op, size_credits: sizeCredits };
}

async function api(path, { method = "GET", body, auth = true } = {}) {
  if (auth && !KEY) throw new Error("CONDENSEVIDEO_API_KEY is not set. Create an API key in your CondenseVideo account (login at download/advanced features), then set the env var. Estimate, plans and capabilities tools work without a key.");
  const headers = { "Content-Type": "application/json" };
  if (auth) headers.Authorization = `Bearer ${KEY}`;
  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30000),
    });
  } catch (e) {
    throw new Error(`CondenseVideo API ${method} ${path} network error: ${e?.name === "TimeoutError" ? "timed out after 30s" : (e?.message || e)}`);
  }
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = { raw: text }; }
  if (!res.ok) {
    const retryAfter = res.headers.get("retry-after");
    const hint = res.status === 403 && /scope/i.test(JSON.stringify(data))
      ? " Hint: mint the API key with the missing scope (start-full needs jobs:spend, download-url needs jobs:download; default keys only have jobs:create+jobs:read)."
      : res.status === 402 ? " Hint: insufficient credits; do not retry start-full until credits are added."
      : res.status === 429 ? ` Hint: rate/cooldown limit; wait${retryAfter ? ` ${retryAfter}s (Retry-After)` : ""} before retrying, do not loop.`
      : "";
    throw new Error(`CondenseVideo API ${method} ${path} -> ${res.status}${retryAfter ? ` (Retry-After: ${retryAfter}s)` : ""}: ${JSON.stringify(data).slice(0, 500)}${hint}`);
  }
  return data;
}
const out = (data) => ({ content: [{ type: "text", text: JSON.stringify(data, null, 2) }] });

// Options the production client sends. Codec is chosen via profile
// (balanced/small = HEVC, compatible = H.264, av1 = AV1); there is no
// separate codec field. target_size_mb is a full-render option: the web
// client deliberately excludes it from previews.
const profileSchema = z.enum(["balanced", "small", "compatible", "av1"]).default("balanced");
const outputFormatSchema = z.enum(["mp4", "webm", "gif", "mp3"]).default("mp4");
const qualityModeSchema = z.enum(["fast", "quality"]).default("quality");
const targetSizeSchema = z.number().positive().max(5000)
  .describe("Full render only, e.g. 20 for Discord free, 25 for email. Excluded from previews. Note: any target_size_mb makes the server charge the 1.45x target-size operation multiplier.");
const optionsSchema = z.object({
  profile: z.enum(["balanced", "small", "compatible", "av1"]).optional(),
  output_format: z.enum(["mp4", "webm", "gif", "mp3"]).optional(),
  quality_mode: z.enum(["fast", "quality"]).optional(),
  target_size_mb: targetSizeSchema.optional(),
}).optional();
const jobIdSchema = z.string().trim().min(1).describe("Job id (UUID) returned by condense_create_upload");

function buildOptions({ profile, output_format, quality_mode, target_size_mb, options } = {}, { allowTarget = true } = {}) {
  const merged = {
    profile: profile ?? options?.profile ?? "balanced",
    output_format: output_format ?? options?.output_format ?? "mp4",
    quality_mode: quality_mode ?? options?.quality_mode ?? "quality",
  };
  const target = target_size_mb ?? options?.target_size_mb;
  if (allowTarget && target !== undefined) merged.target_size_mb = target;
  return merged;
}

function buildServer() {
  const server = new McpServer({ name: "condensevideo", version: "0.2.1" });

  server.tool("condense_estimate_credits",
    "Estimate the credit cost BEFORE spending anything, using the production formula: ceil(duration_min x resolution-by-height x operation-by-tool/target) + size credits round(source_GiB x 4), 1 minimum. Height thresholds: <=360p 0.45, <=480p 0.6, <=720p 0.8, <=1080p 1, <=1440p 2, <=2160p/4K 4, <=4320p 12, above 32. Any target_size_mb = 1.45x operation. Profile/format/quality do NOT affect the server quote. Previews are free. No API key needed. Estimate only: server quote from probed metadata governs.",
    {
      duration_seconds: z.number().positive().max(86400).describe("Source duration; server clamps probed duration to 86400s (24h)"),
      height: z.number().int().positive().max(16384).optional().describe("Probed source height in px, e.g. 1080 or 2160 for 4K. Defaults to 1080 (or resolution alias)"),
      resolution: z.enum(["360p", "480p", "720p", "1080p", "1440p", "4k", "8k"]).optional().describe("Alias for height when height is unknown"),
      tool_slug: z.string().trim().min(1).default("compress-mp4"),
      target_size_mb: targetSizeSchema.optional(),
      source_size_bytes: z.number().int().nonnegative().max(5368709120).optional().describe("Adds size credits: round(GiB x 4); under ~128 MiB adds 0"),
      profile: profileSchema.optional().describe("Accepted for compatibility; does not affect credits"),
      output_format: outputFormatSchema.optional().describe("Accepted for compatibility; does not affect credits (tool_slug drives operation multiplier)"),
      quality_mode: qualityModeSchema.optional().describe("Accepted for compatibility; does not affect credits"),
    },
    async ({ duration_seconds, height, resolution, tool_slug, target_size_mb, source_size_bytes, profile, output_format, quality_mode }) => {
      const heightFromResolution = { "360p": 360, "480p": 480, "720p": 720, "1080p": 1080, "1440p": 1440, "4k": 2160, "8k": 4320 }[resolution];
      const effectiveHeight = height ?? heightFromResolution ?? 1080;
      const est = creditsFor({ durationSeconds: duration_seconds, height: effectiveHeight, toolSlug: tool_slug, targetSizeMb: target_size_mb, sourceBytes: source_size_bytes });
      return out({
        duration_seconds, height: effectiveHeight, tool_slug,
        ...(target_size_mb !== undefined ? { target_size_mb } : {}),
        ...(source_size_bytes !== undefined ? { source_size_bytes } : {}),
        credits: est.credits, raw_credits: +est.raw_credits.toFixed(4),
        resolution_multiplier: est.resolution_multiplier,
        operation_multiplier: est.operation_multiplier,
        size_credits: est.size_credits,
        approx_cost_usd_on_creator: +(est.credits * 0.008).toFixed(4),
        preview_cost_credits: 0,
        ...(profile || output_format || quality_mode ? { ignored_for_credits: { profile, output_format, quality_mode } } : {}),
        note: "Estimate only; server quote at upload-complete/start-full (probed duration/height/source bytes) governs.",
      });
    });

  server.tool("condense_get_plans",
    "List published CondenseVideo credit plans, top-up packs and credit rules. No API key needed (served from the published pricing table; billing endpoints reject API keys).",
    {},
    async () => out({
      plans: PLANS,
      topups: TOPUPS,
      free_credits_new_account: 25,
      credit_rule: "ceil(duration_min x resolution-by-height x operation-by-tool/target) + round(source_GiB x 4) size credits, 1 minimum; 720p 0.8/min, 1080p 1/min, 4K 4/min; target_size_mb 1.45x; profile/format/quality do not affect credits; previews free",
      max_file_gb: 5,
      anonymous_max_file_mb: 500,
      deletion: "Uploads/outputs deleted after 24h by default (Pro and above up to 7 days)",
      source: "https://condensevideo.com/pricing/ and /llms.txt, verified 2026-12-13",
    }));

  server.tool("condense_capabilities",
    "Get supported formats, codecs, limits and per-tool runtime status from the live public API. No API key needed. Pass tool_slug (e.g. compress-mp4) for that tool's status; unsupported tools report runtime_status unsupported.",
    { tool_slug: z.string().trim().min(1).optional() },
    async ({ tool_slug }) => out(await api(
      `/api/tools/capabilities${tool_slug ? `?slug=${encodeURIComponent(tool_slug)}` : ""}`,
      { auth: false },
    )));

  server.tool("condense_create_upload",
    "Create a compression job and signed upload slot (up to 5 GiB; needs jobs:create scope; 3s cooldown + 60/hour rate limit). Returns 201 {job:{id,status:awaiting_upload}, upload:{url, method, headers, expires_seconds}, secondary_uploads:[...]}. Next: PUT the file bytes to upload.url with ALL upload.headers (Content-Type and signed Content-Length), before expires_seconds (default 900s), then call condense_complete_upload. Options: profile balanced/small (HEVC), compatible (H.264), av1; output_format mp4/webm/gif/mp3; quality_mode fast/quality; target_size_mb for the full render.",
    {
      filename: z.string().trim().min(1).max(255)
        .refine((f) => /\.(mp4|mov|webm|mkv|avi|m4v|wmv|mpeg|mpg|3gp|ts|m2ts|mts|ogv|flv|gif)$/i.test(f), "Unsupported video extension (server allows mp4/mov/webm/mkv/avi/m4v/wmv/mpeg/mpg/3gp/ts/m2ts/mts/ogv/flv/gif)")
        .describe("Original filename, e.g. demo-video.mov"),
      size_bytes: z.number().int().positive().max(5368709120),
      content_type: z.string().trim().min(1).describe("Declared MIME type; must match the filename extension canonical type (or application/octet-stream), else server 400. E.g. .mov = video/quicktime"),
      tool_slug: z.string().trim().regex(/^[a-z0-9][a-z0-9-]*$/, "tool_slug must be lowercase slug").default("compress-mp4"),
      options: optionsSchema,
      secondary_inputs: z.array(z.object({
        role: z.enum(["clip", "audio", "subtitle", "watermark"]),
        filename: z.string().trim().min(1),
        content_type: z.string().trim().min(1),
        size_bytes: z.number().int().positive().max(5368709120),
        index: z.number().int().nonnegative().optional().describe("Ignored by server: indexes are assigned server-side in array order"),
      })).max(10).optional().describe("Required for multi-input tools (merge, add-audio, subtitles, watermark). Max 10; total secondary size max 5 GiB (server 413)"),
    },
    async ({ filename, size_bytes, content_type, tool_slug, options, secondary_inputs }) => {
      const body = { filename, content_type, size_bytes, tool_slug, options: buildOptions({ options }) };
      if (secondary_inputs?.length) body.secondary_inputs = secondary_inputs;
      return out(await api("/api/uploads/create", { method: "POST", body }));
    });

  server.tool("condense_complete_upload",
    "Verify a finished upload (after PUTting bytes to the signed URL; needs jobs:create; 60/hour). Job must be awaiting_upload/upload_failed (else 409); missing/oversize object 409/413. Returns {job, estimate}. Call before start-preview/start-full.",
    {
      job_id: jobIdSchema,
      metadata: z.object({
        duration_seconds: z.number().positive().max(86400).optional(),
        width: z.number().int().positive().max(16384).optional(),
        height: z.number().int().positive().max(16384).optional(),
        fps: z.number().positive().optional(),
        video_codec: z.string().max(64).optional(),
        audio_codec: z.string().max(64).optional(),
        bitrate_bps: z.number().positive().optional(),
      }).optional(),
    },
    async ({ job_id, metadata }) => out(await api("/api/uploads/complete", {
      method: "POST",
      body: { job_id, metadata: metadata ?? {} },
    })));

  server.tool("condense_start_preview",
    "Start the FREE 10-second preview (needs jobs:create; 5s cooldown; returns 202). Job must be uploaded or failed — re-previewing a preview_complete job returns 409. target_size_mb is not sent. Poll condense_get_job (job.status) until preview_complete, then condense_get_preview_url.",
    {
      job_id: jobIdSchema,
      profile: profileSchema.optional(),
      output_format: outputFormatSchema.optional(),
      quality_mode: qualityModeSchema.optional(),
      options: optionsSchema,
    },
    async ({ job_id, ...rest }) => out(await api(`/api/jobs/${encodeURIComponent(job_id)}/start-preview`, {
      method: "POST",
      body: { options: buildOptions(rest, { allowTarget: false }) },
    })));

  server.tool("condense_start_full",
    "Start the full compression. THIS SPENDS CREDITS and needs the jobs:spend scope (default keys lack it -> 403). Returns 202; 402 = insufficient credits, 409 = already starting/wrong status, 422 = estimate too long. Only call after a preview, after estimating credits, and only with confirm=true after the user agrees to the cost. confirm is a client-side guard only; the server has no confirm field.",
    {
      job_id: jobIdSchema,
      confirm: z.boolean().describe("Must be true; set only after the user approved the credit cost"),
      profile: profileSchema.optional(),
      output_format: outputFormatSchema.optional(),
      quality_mode: qualityModeSchema.optional(),
      target_size_mb: targetSizeSchema.optional(),
      options: optionsSchema,
    },
    async ({ job_id, confirm, ...rest }) => {
      if (!confirm) throw new Error("Refusing to spend credits without confirm=true. Estimate first, show the user, then retry.");
      return out(await api(`/api/jobs/${encodeURIComponent(job_id)}/start-full`, {
        method: "POST",
        body: { options: buildOptions(rest) },
      }));
    });

  server.tool("condense_get_job",
    "Poll a job (needs jobs:read). Returns {job:{status,...}} — status is nested under job. Statuses: awaiting_upload, uploaded, upload_failed, preview_queued/preview_processing/preview_complete, full_queued/full_processing, complete, failed.",
    { job_id: jobIdSchema },
    async ({ job_id }) => out(await api(`/api/jobs/${encodeURIComponent(job_id)}`)));

  server.tool("condense_list_jobs",
    "List recent jobs (needs jobs:read; 300/min). Returns {jobs:[...]} newest first; limit is clamped 1-100 server-side.",
    { limit: z.number().int().positive().max(100).default(25) },
    async ({ limit }) => out(await api(`/api/jobs?limit=${limit}`)));

  server.tool("condense_get_preview_url",
    "Get a signed preview URL (needs jobs:create scope; POST). Job must be preview_complete or complete, else 409. Returns {preview_url, preview_format, expires_seconds, delivery}.",
    { job_id: jobIdSchema },
    async ({ job_id }) => out(await api(`/api/jobs/${encodeURIComponent(job_id)}/preview-url`, { method: "POST", body: {} })));

  server.tool("condense_get_download_url",
    "Get a signed download URL (needs jobs:download scope — default keys lack it -> 403; POST, not GET). Job must be complete, else 409. Returns JSON {download_url, expires_seconds, filename, delivery}; fetch download_url for the bytes.",
    { job_id: jobIdSchema },
    async ({ job_id }) => out(await api(`/api/jobs/${encodeURIComponent(job_id)}/download-url`, { method: "POST", body: {} })));

  server.tool("condense_get_report",
    "Get the savings report (needs jobs:create scope; POST). Returns {report_url, expires_seconds, filename, delivery, bitrate:{...}}; 404 if no report object exists yet.",
    { job_id: jobIdSchema },
    async ({ job_id }) => out(await api(`/api/jobs/${encodeURIComponent(job_id)}/report`, { method: "POST", body: {} })));

  server.resource("pricing", "condensevideo://pricing",
    { description: "CondenseVideo plans and credit rules", mimeType: "application/json" },
    async () => ({ contents: [{ uri: "condensevideo://pricing", mimeType: "application/json", text: JSON.stringify({ plans: PLANS, topups: TOPUPS }, null, 2) }] }));

  server.resource("research", "condensevideo://research",
    { description: "Compression benchmark summary (14 clips, 252 VMAF-scored encodes)", mimeType: "text/plain" },
    async () => ({ contents: [{ uri: "condensevideo://research", mimeType: "text/plain",
      text: "CondenseVideo benchmark: 14 openly licensed clips, 252 encodes scored with VMAF, before/after slider and size estimator at https://condensevideo.com/research/ . At the same quality (VMAF 95), HEVC files were 45% smaller and AV1 files 63% smaller than H.264 (llms.txt, verified 2026-12-13)." }] }));

  server.prompt("compress_for_discord", "Compress a video to fit Discord's 20 MB free limit, preview first",
    { filename: z.string().optional() },
    ({ filename }) => ({ messages: [{ role: "user", content: { type: "text",
      text: `Compress ${filename || "my video"} to under 20 MB for Discord. Estimate credits first, create the upload, PUT the file to the signed URL, complete the upload, run the free preview, show me the estimated size and credit cost, and only start the full render (target_size_mb 20) after I confirm.` } }] }));

  return server;
}

if (process.argv.includes("--http")) {
  const port = Number(process.argv[process.argv.indexOf("--http") + 1]) || 8787;
  const server = buildServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  await server.connect(transport);
  http.createServer(async (req, res) => {
    if (req.url === "/health") { res.writeHead(200, { "Content-Type": "application/json" }); return res.end(JSON.stringify({ ok: true, service: "condensevideo-mcp" })); }
    await transport.handleRequest(req, res);
  }).listen(port, process.env.CONDENSEVIDEO_MCP_HTTP_HOST || "127.0.0.1", () => console.error(`condensevideo-mcp HTTP on ${process.env.CONDENSEVIDEO_MCP_HTTP_HOST || "127.0.0.1"}:${port} (POST / for MCP, GET /health). No per-request auth: anyone who can reach this port can spend the env key's credits (confirm=true is client-side only).`));
} else {
  const server = buildServer();
  await server.connect(new StdioServerTransport());
}
