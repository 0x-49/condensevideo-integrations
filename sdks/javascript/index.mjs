// CondenseVideo API client — single file, no dependencies (global fetch,
// Node 18+ / modern browsers for the non-file methods).
//
// Preview-first video compression: previews are free (0 credits); a full
// render spends credits (~1 credit per minute of 1080p, before multipliers;
// new accounts get 25 free credits).
//
// Auth: set CONDENSEVIDEO_API_KEY to a `cv_live_...` key. It is sent as
// `Authorization: Bearer <key>`. Scopes: jobs:create (upload, preview,
// preview-url), jobs:read (poll status), jobs:spend (start-full),
// jobs:download (download-url). WARNING: default keys only have
// create+read, so they cannot start a full render or download — create a
// key with all four scopes for the full flow.
//
// Quickstart:
//   import { CondenseVideo } from "./index.mjs";
//   const cv = new CondenseVideo();            // reads CONDENSEVIDEO_API_KEY
//   console.log(await cv.health());            // public, no key needed
//   const result = await cv.preview("clip.mp4");   // free
//   console.log(result.preview_url);
//   // Spends credits — explicit confirmation required:
//   const done = await cv.compressFile("clip.mp4", "clip-small.mp4",
//                                      { confirmSpend: true });

export const DEFAULT_BASE_URL = "https://condensevideo.com";
export const FREE_CREDITS = 25;

const CONTENT_TYPES = {
  ".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm",
  ".mkv": "video/x-matroska", ".avi": "video/x-msvideo", ".gif": "image/gif",
  ".mp3": "audio/mpeg", ".m4v": "video/x-m4v",
};
const DEFAULT_OPTIONS = { profile: "balanced", output_format: "mp4",
                          quality_mode: "quality" };

export class CondenseVideoError extends Error {
  constructor(status, body, retryAfter = null) {
    const message = body && typeof body === "object" ? body.error : String(body);
    let hint = "";
    if (status === 403) {
      hint = " (check key scopes: start-full needs jobs:spend and " +
             "download-url needs jobs:download; default keys lack both)";
    } else if (status === 402) {
      hint = " (insufficient credits — do not retry until credits are added)";
    } else if (status === 429 && retryAfter) {
      hint = ` (rate limited; retry after ${retryAfter}s)`;
    }
    super(`CondenseVideo API ${status}: ${message}${hint}`);
    this.name = "CondenseVideoError";
    this.status = status;
    this.body = body;
    this.retryAfter = retryAfter;
  }
}

function mergeOptions(options, { allowTarget = true } = {}) {
  const merged = { ...DEFAULT_OPTIONS };
  for (const [k, v] of Object.entries(options ?? {})) {
    if (v !== undefined && v !== null) merged[k] = v;
  }
  if (!allowTarget) delete merged.target_size_mb; // previews exclude it
  return merged;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class CondenseVideo {
  constructor({ apiKey, baseUrl, timeoutMs = 60000 } = {}) {
    this.apiKey = apiKey ?? globalThis.process?.env?.CONDENSEVIDEO_API_KEY;
    this.baseUrl = (baseUrl ??
      globalThis.process?.env?.CONDENSEVIDEO_BASE_URL ??
      DEFAULT_BASE_URL).replace(/\/$/, "");
    this.timeoutMs = timeoutMs;
  }

  async #request(method, path, body, { auth = true } = {}) {
    const headers = { Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (auth) {
      if (!this.apiKey) {
        throw new CondenseVideoError(401, {
          error: "no API key: set CONDENSEVIDEO_API_KEY (cv_live_...) " +
                 "or pass { apiKey }",
        });
      }
      headers.Authorization = `Bearer ${this.apiKey}`;
    }
    const resp = await fetch(this.baseUrl + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const text = await resp.text();
    let parsed = {};
    if (text) {
      try { parsed = JSON.parse(text); } catch { parsed = { error: text }; }
    }
    if (!resp.ok) {
      throw new CondenseVideoError(resp.status, parsed,
                                   resp.headers.get("retry-after"));
    }
    return parsed;
  }

  // -- public (no key needed) ---------------------------------------------
  /** GET /api/api-health -> {ok, status}. Public. */
  health() { return this.#request("GET", "/api/api-health", undefined, { auth: false }); }

  /** GET /api/tools/capabilities — formats, limits, tool status. Public. */
  capabilities(slug) {
    const path = "/api/tools/capabilities" +
      (slug ? `?slug=${encodeURIComponent(slug)}` : "");
    return this.#request("GET", path, undefined, { auth: false });
  }

  // -- local estimate (no network, no key) ---------------------------------
  /**
   * Approximate local credit estimate for a full render: ~1 credit/minute
   * at 1080p scaled by resolution tier, plus round(source_GiB x 4); a
   * targetSizeMb applies a 1.45x multiplier. The server estimate returned
   * by upload completion is authoritative. Previews always cost 0.
   */
  static estimateCredits({ durationSeconds, height = 1080, sizeBytes = 0,
                           targetSizeMb } = {}) {
    if (!(durationSeconds > 0)) throw new Error("durationSeconds must be > 0");
    const factor = height <= 480 ? 0.25 : height <= 720 ? 0.5
      : height <= 1080 ? 1 : height <= 1440 ? 2 : 4;
    const operation = targetSizeMb ? 1.45 : 1;
    const credits = Math.ceil((durationSeconds / 60) * factor * operation) +
      Math.round((sizeBytes / 1024 ** 3) * 4);
    return {
      credits,
      preview_credits: 0,
      duration_seconds: durationSeconds,
      height,
      resolution_factor: factor,
      target_size_multiplier: operation,
      free_credits_new_accounts: FREE_CREDITS,
      note: "Local approximation; the server estimate after upload " +
            "completion is authoritative.",
    };
  }

  estimateCredits(args) { return CondenseVideo.estimateCredits(args); }

  // -- upload ---------------------------------------------------------------
  /**
   * Create a job, PUT the file bytes, complete the upload. Returns jobId.
   * Node only (reads from disk). `metadata` may carry
   * {duration_seconds, width, height} if you probed the file locally.
   */
  async uploadFile(filePath, { toolSlug = "compress-mp4", options,
                               metadata } = {}) {
    const { readFile, stat } = await import("node:fs/promises");
    const { basename, extname } = await import("node:path");
    const [bytes, info] = await Promise.all([readFile(filePath), stat(filePath)]);
    const filename = basename(filePath);
    const created = await this.#request("POST", "/api/uploads/create", {
      filename,
      content_type: CONTENT_TYPES[extname(filename).toLowerCase()] ??
        "application/octet-stream",
      size_bytes: info.size,
      tool_slug: toolSlug,
      options: mergeOptions(options),
    });
    const jobId = created.job.id;
    const upload = created.upload;
    // PUT the raw bytes with ALL returned headers (they are signed,
    // including Content-Length) before expires_seconds elapses.
    const headers = { ...(upload.headers ?? {}) };
    if (!Object.keys(headers).some((k) => k.toLowerCase() === "content-length")) {
      headers["Content-Length"] = String(info.size);
    }
    const put = await fetch(upload.url, {
      method: upload.method ?? "PUT",
      headers,
      body: bytes,
      signal: AbortSignal.timeout(Math.max(this.timeoutMs, 300000)),
    });
    if (!put.ok) {
      throw new CondenseVideoError(put.status, {
        error: `signed upload PUT failed: ${(await put.text()).slice(0, 300)}`,
      });
    }
    await this.#request("POST", "/api/uploads/complete",
                        { job_id: jobId, metadata: metadata ?? {} });
    return jobId;
  }

  // -- job lifecycle ----------------------------------------------------------
  /** GET /api/jobs/{id} -> {job: {id, status, ...}} (jobs:read). */
  getJob(jobId) { return this.#request("GET", `/api/jobs/${jobId}`); }

  static #status(payload) { return (payload.job ?? payload).status; }

  /** Poll until status is in `until`; throw on failed/timeout. */
  async wait(jobId, { until = ["preview_complete", "complete"],
                      timeoutMs = 1800000, pollMs = 5000, onPoll } = {}) {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const payload = await this.getJob(jobId);
      const status = CondenseVideo.#status(payload);
      onPoll?.(status, payload);
      if (until.includes(status)) return payload;
      if (status === "failed" || status === "upload_failed") {
        throw new CondenseVideoError(0, { error: `job ${jobId} ${status}`,
                                          job: payload.job });
      }
      if (Date.now() >= deadline) {
        throw new Error(`job ${jobId} still '${status}' after ${timeoutMs}ms`);
      }
      await sleep(pollMs);
    }
  }

  /** Start the free preview (0 credits, jobs:create). target_size_mb stripped. */
  startPreview(jobId, options) {
    return this.#request("POST", `/api/jobs/${jobId}/start-preview`,
                         { options: mergeOptions(options, { allowTarget: false }) });
  }

  /**
   * Start the full render. SPENDS CREDITS (needs jobs:spend scope).
   * Refuses unless confirmSpend: true.
   */
  startFull(jobId, options, { confirmSpend = false } = {}) {
    if (!confirmSpend) {
      throw new Error("startFull spends credits: pass { confirmSpend: true } " +
        "only after the user has approved the spend (see estimateCredits).");
    }
    return this.#request("POST", `/api/jobs/${jobId}/start-full`,
                         { options: mergeOptions(options) });
  }

  /** POST preview-url -> {preview_url, ...} (jobs:create). */
  previewUrl(jobId) {
    return this.#request("POST", `/api/jobs/${jobId}/preview-url`, {});
  }

  /** POST download-url -> {download_url, ...} (jobs:download; default keys 403). */
  downloadUrl(jobId) {
    return this.#request("POST", `/api/jobs/${jobId}/download-url`, {});
  }

  /** Fetch the signed download URL and write the file to disk (Node only). */
  async download(jobId, outputPath) {
    const { writeFile } = await import("node:fs/promises");
    const { download_url: url } = await this.downloadUrl(jobId);
    const resp = await fetch(url, {
      signal: AbortSignal.timeout(Math.max(this.timeoutMs, 300000)),
    });
    if (!resp.ok) {
      throw new CondenseVideoError(resp.status,
                                   { error: "download fetch failed" });
    }
    await writeFile(outputPath, Buffer.from(await resp.arrayBuffer()));
    return outputPath;
  }

  // -- one-call flows -----------------------------------------------------------
  /** Upload + free preview + wait. Returns {job_id, status, preview_url, ...}. */
  async preview(filePath, { options, toolSlug, metadata,
                            timeoutMs, pollMs } = {}) {
    const jobId = await this.uploadFile(filePath, { options, toolSlug, metadata });
    await this.startPreview(jobId, options);
    const payload = await this.wait(jobId, {
      until: ["preview_complete", "complete"], timeoutMs, pollMs,
    });
    return { job_id: jobId, status: CondenseVideo.#status(payload),
             job: payload, ...(await this.previewUrl(jobId)) };
  }

  /**
   * Upload + full render + wait (+ download). SPENDS CREDITS.
   * Requires { confirmSpend: true } (checked before uploading) and a key
   * with jobs:spend (plus jobs:download to fetch the result).
   */
  async compressFile(filePath, outputPath, { options, confirmSpend = false,
                     toolSlug, metadata, timeoutMs = 3600000, pollMs } = {}) {
    if (!confirmSpend) {
      throw new Error("compressFile spends credits: pass { confirmSpend: true } " +
        "only after the user has approved the spend (see estimateCredits).");
    }
    const jobId = await this.uploadFile(filePath, { options, toolSlug, metadata });
    await this.startFull(jobId, options, { confirmSpend: true });
    const payload = await this.wait(jobId, { until: ["complete"], timeoutMs, pollMs });
    const result = { job_id: jobId, status: CondenseVideo.#status(payload),
                     job: payload, ...(await this.downloadUrl(jobId)) };
    if (outputPath) result.output_path = await this.download(jobId, outputPath);
    return result;
  }
}

export default CondenseVideo;
