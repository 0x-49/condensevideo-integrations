#!/usr/bin/env node
// CondenseVideo JavaScript SDK example (Node 18+, no dependencies).
//
// No key needed for health/estimate:
//   node example.mjs
// Free preview (needs CONDENSEVIDEO_API_KEY with jobs:create + jobs:read):
//   CONDENSEVIDEO_API_KEY=cv_live_... node example.mjs clip.mp4
// Full render — SPENDS credits (key also needs jobs:spend + jobs:download;
// default keys lack both):
//   CONDENSEVIDEO_API_KEY=cv_live_... node example.mjs clip.mp4 --compress

import { createInterface } from "node:readline/promises";
import { CondenseVideo } from "./index.mjs";

const cv = new CondenseVideo(); // reads CONDENSEVIDEO_API_KEY
console.log("health:", JSON.stringify(await cv.health()));
console.log("estimate (2 min, 1080p):",
            JSON.stringify(cv.estimateCredits({ durationSeconds: 120, height: 1080 })));

const [file, flag] = process.argv.slice(2);
if (!file) {
  console.log("\nPass a video file to run a free preview: node example.mjs clip.mp4");
  process.exit(0);
}
if (!process.env.CONDENSEVIDEO_API_KEY) {
  console.error("Set CONDENSEVIDEO_API_KEY=cv_live_... first.");
  process.exit(1);
}

if (flag === "--compress") {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(
    "This spends credits (~1/min of 1080p). Type 'yes' to continue: ");
  rl.close();
  if (answer.trim().toLowerCase() !== "yes") {
    console.log("Aborted — nothing spent.");
    process.exit(0);
  }
  const result = await cv.compressFile(file, "compressed.mp4", {
    confirmSpend: true, options: { target_size_mb: 20 },
  });
  console.log("done:", result.status, "->", result.output_path);
} else {
  const result = await cv.preview(file); // free, 0 credits
  console.log("preview:", result.status, result.preview_url);
}
