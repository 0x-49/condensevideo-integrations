#!/usr/bin/env node
// CondenseVideo JavaScript quickstart (Node 18+, no dependencies).
//
// Uses the JavaScript SDK in ../sdks/javascript (CondenseVideo.uploadFile /
// startPreview / wait / startFull / download) when it is importable, and
// falls back to the identical REST flow with global fetch otherwise — so this
// file also works if you copy it out of the repo.
//
// Flow: create upload -> PUT bytes with all upload.headers -> complete ->
// start-preview (free) -> poll -> start-full (spends credits) -> poll ->
// download-url -> save file.
//
// Usage:
//   export CONDENSEVIDEO_API_KEY=cv_live_...   # scopes: jobs:create, jobs:read, jobs:spend, jobs:download
//   node javascript_quickstart.mjs input.mov [output.mp4] [--target-size-mb 20]
//   node javascript_quickstart.mjs input.mov --preview-only   # spends nothing
//
// The full render spends credits, so it requires --confirm-spend (or
// CONFIRM_SPEND=1). Without it the script stops after the free preview.

import { readFile, stat, writeFile } from "node:fs/promises";
import { basename, extname } from "node:path";

const BASE = (process.env.CONDENSEVIDEO_API_BASE || "https://condensevideo.com").replace(/\/$/, "");
const KEY = process.env.CONDENSEVIDEO_API_KEY || "";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function loadSdkClient() {
  try {
    const mod = await import(new URL("../sdks/javascript/index.mjs", import.meta.url));
    const CondenseVideo = mod.CondenseVideo || mod.default;
    return new CondenseVideo({ apiKey: KEY || undefined, baseUrl: BASE });
  } catch {
    return null;
  }
}

const sdk = await loadSdkClient();

async function api(path, method = "GET", body = undefined) {
  if (!KEY) {
    throw new Error("Set CONDENSEVIDEO_API_KEY (cv_live_... with jobs:create, jobs:read, jobs:spend, jobs:download).");
  }
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = { raw: text }; }
  if (!res.ok) {
    const hint = res.status === 402 ? "insufficient credits; top up before retrying start-full"
      : res.status === 403 ? "key lacks a scope (start-full needs jobs:spend, download-url needs jobs:download)"
      : res.status === 429 ? `rate/cooldown limit; honour Retry-After: ${res.headers.get("retry-after")}`
      : "";
    throw new Error(`CondenseVideo ${method} ${path} -> ${res.status}: ${text.slice(0, 500)} ${hint}`.trim());
  }
  return data;
}

async function poll(jobId, done, timeoutSeconds = 1800) {
  const deadline = Date.now() + timeoutSeconds * 1000;
  while (Date.now() < deadline) {
    const status = (await api(`/api/jobs/${jobId}`)).job.status;
    console.log(`job ${jobId}: ${status}`);
    if (done.has(status)) return status;
    if (status === "failed" || status === "upload_failed") {
      throw new Error(`job ${jobId} ended with status ${status}`);
    }
    await sleep(5000);
  }
  throw new Error(`timed out after ${timeoutSeconds}s polling job ${jobId}`);
}

// Same stepwise surface as the SDK, over raw REST (fallback only).
const restClient = {
  async uploadFile(input, { toolSlug = "compress-mp4", options } = {}) {
    const canonical = {
      ".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm",
      ".mkv": "video/x-matroska", ".avi": "video/x-msvideo", ".gif": "image/gif",
    };
    const { size } = await stat(input);
    const created = await api("/api/uploads/create", "POST", {
      filename: basename(input),
      content_type: canonical[extname(input).toLowerCase()] || "application/octet-stream",
      size_bytes: size, tool_slug: toolSlug, options,
    });
    const put = await fetch(created.upload.url, {
      method: "PUT", headers: created.upload.headers || {},
      body: await readFile(input),
    });
    if (!put.ok) throw new Error(`signed upload PUT -> ${put.status} (expired URL or header mismatch; re-run)`);
    const completed = await api("/api/uploads/complete", "POST", { job_id: created.job.id });
    console.log(`upload complete; estimate: ${JSON.stringify(completed.estimate)}`);
    return created.job.id;
  },
  startPreview(jobId, options) {
    const { target_size_mb, ...opts } = options || {};
    return api(`/api/jobs/${jobId}/start-preview`, "POST", { options: opts });
  },
  async wait(jobId, { until = ["preview_complete", "complete"] } = {}) {
    const status = await poll(jobId, new Set(until));
    return { job: { id: jobId, status } };
  },
  startFull(jobId, options, { confirmSpend = false } = {}) {
    if (!confirmSpend) throw new Error("startFull spends credits: pass { confirmSpend: true }");
    return api(`/api/jobs/${jobId}/start-full`, "POST", { options });
  },
  async download(jobId, outputPath) {
    const { download_url } = await api(`/api/jobs/${jobId}/download-url`, "POST", {});
    const res = await fetch(download_url);
    if (!res.ok) throw new Error(`download fetch -> ${res.status}`);
    await writeFile(outputPath, Buffer.from(await res.arrayBuffer()));
    return outputPath;
  },
};

const client = sdk || restClient;

function parseArgs(argv) {
  const args = { positional: [], previewOnly: false, confirmSpend: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--preview-only") args.previewOnly = true;
    else if (a === "--confirm-spend") args.confirmSpend = true;
    else if (a === "--target-size-mb") args.targetSizeMb = Number(argv[++i]);
    else if (a === "--profile") args.profile = argv[++i];
    else if (a === "--output-format") args.outputFormat = argv[++i];
    else if (a === "--quality-mode") args.qualityMode = argv[++i];
    else if (a === "--tool-slug") args.toolSlug = argv[++i];
    else args.positional.push(a);
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const [input, output = "compressed.mp4"] = args.positional;
  if (!input) {
    throw new Error("usage: node javascript_quickstart.mjs <input-video> [output.mp4] [--target-size-mb 20] [--confirm-spend]");
  }
  const { size } = await stat(input);
  if (size < 1 || size > 5368709120) {
    throw new Error(`input is ${size} bytes; API accepts 1..5368709120 (5 GiB).`);
  }
  console.log(`transport: ${sdk ? "SDK (sdks/javascript)" : "REST fallback (fetch)"}`);

  const options = {
    profile: args.profile || "balanced",
    output_format: args.outputFormat || "mp4",
    quality_mode: args.qualityMode || "quality",
  };
  const fullOptions = { ...options };
  if (args.targetSizeMb) fullOptions.target_size_mb = args.targetSizeMb;

  // create upload -> PUT bytes with all upload.headers -> complete
  const jobId = await client.uploadFile(input, {
    toolSlug: args.toolSlug || "compress-mp4", options: fullOptions,
  });
  console.log(`uploaded as job ${jobId} (${size} bytes)`);

  await client.startPreview(jobId, options); // free; target_size_mb excluded
  const previewPayload = await client.wait(jobId, {
    until: ["preview_complete", "complete"],
    onPoll: (status) => console.log(`job ${jobId}: ${status}`),
  });
  console.log(`preview status: ${(previewPayload.job ?? previewPayload).status}`);
  if (args.previewOnly) {
    console.log(`preview-only: stopping. No credits spent. Job: ${jobId}`);
    return;
  }
  if (!args.confirmSpend && process.env.CONFIRM_SPEND !== "1") {
    console.log(`Preview done. Full render spends credits — re-run with --confirm-spend. Job: ${jobId}`);
    return;
  }

  await client.startFull(jobId, fullOptions, { confirmSpend: true }); // spends credits
  await client.wait(jobId, {
    until: ["complete"],
    onPoll: (status) => console.log(`job ${jobId}: ${status}`),
  });

  await client.download(jobId, output); // POST download-url, then fetch signed URL
  const { size: outSize } = await stat(output);
  console.log(`done: ${input} (${size} bytes) -> ${output} (${outSize} bytes)`);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
