#!/usr/bin/env node
// CondenseVideo tools for the Vercel AI SDK.
//
//   npm install ai zod   # plus a provider, e.g. @ai-sdk/openai
//   export CONDENSEVIDEO_API_KEY=cv_live_...
//   node example.mjs           # health + estimate demo (no key/spend)
//   node example.mjs clip.mp4  # free preview via the tool
//
// Scopes: preview needs jobs:create + jobs:read; compress also needs
// jobs:spend + jobs:download. WARNING: default keys lack spend/download.
// Previews are free; a full render costs ~1 credit/minute of 1080p
// (25 free credits on new accounts) and the tool refuses to spend unless
// confirmSpend is true — have the model ask the user first.

import { CondenseVideo } from "../../sdks/javascript/index.mjs";

const cv = new CondenseVideo(); // reads CONDENSEVIDEO_API_KEY

// Plain implementations, so the demo runs even before `npm install`.
export async function condensevideoEstimate({ durationSeconds, height = 1080,
                                              targetSizeMb } = {}) {
  return cv.estimateCredits({ durationSeconds, height, targetSizeMb });
}

export async function condensevideoPreview({ filePath }) {
  const result = await cv.preview(filePath); // free, 0 credits
  return { job_id: result.job_id, status: result.status,
           preview_url: result.preview_url };
}

export async function condensevideoCompress({ filePath,
  outputPath = "compressed.mp4", targetSizeMb, confirmSpend = false }) {
  if (!confirmSpend) {
    return "Refused: this spends credits. Call condensevideoEstimate, " +
      "show the user, and retry with confirmSpend=true only after they approve.";
  }
  const result = await cv.compressFile(filePath, outputPath, {
    confirmSpend: true,
    options: targetSizeMb ? { target_size_mb: targetSizeMb } : undefined,
  });
  return { job_id: result.job_id, status: result.status,
           output_path: result.output_path };
}

/** Build AI SDK tools: const tools = await buildTools();
 *  then generateText({ model, tools, prompt }). */
export async function buildTools() {
  const { tool } = await import("ai");
  const { z } = await import("zod");
  return {
    condensevideoEstimate: tool({
      description: "Estimate credits for compressing a video. Free, local, " +
        "no upload. Always call before compressing and show the user.",
      parameters: z.object({
        durationSeconds: z.number(),
        height: z.number().default(1080),
        targetSizeMb: z.number().optional(),
      }),
      execute: condensevideoEstimate,
    }),
    condensevideoPreview: tool({
      description: "Upload a local video and get a FREE compressed preview " +
        "URL. Costs 0 credits. Use before any paid compression.",
      parameters: z.object({ filePath: z.string() }),
      execute: condensevideoPreview,
    }),
    condensevideoCompress: tool({
      description: "Compress a local video in full and download the result. " +
        "SPENDS CREDITS (~1/min of 1080p). Only set confirmSpend=true after " +
        "the user has seen the estimate and explicitly approved.",
      parameters: z.object({
        filePath: z.string(),
        outputPath: z.string().default("compressed.mp4"),
        targetSizeMb: z.number().optional(),
        confirmSpend: z.boolean().default(false),
      }),
      execute: condensevideoCompress,
    }),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log("health:", JSON.stringify(await cv.health()));
  console.log("estimate:", JSON.stringify(
    await condensevideoEstimate({ durationSeconds: 120, height: 1080 })));
  console.log("spend guard:", await condensevideoCompress({ filePath: "clip.mp4" }));
  const file = process.argv[2];
  if (file) {
    console.log("preview:", JSON.stringify(
      await condensevideoPreview({ filePath: file })));
  }
}
