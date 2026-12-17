#!/usr/bin/env python3
"""CondenseVideo as an Anthropic (Claude) tool-use tool.

    pip install anthropic        # only needed for the live Claude loop
    export CONDENSEVIDEO_API_KEY=cv_live_...
    python3 example.py           # health + estimate + tool dispatch demo
    python3 example.py clip.mp4  # free preview via the tool handler

Scopes: preview needs jobs:create + jobs:read; compress also needs
jobs:spend + jobs:download. WARNING: default keys lack spend/download.
Previews are free; a full render costs ~1 credit/minute of 1080p
(25 free credits on new accounts) and the handler refuses to spend
unless confirm_spend=true — Claude must ask the user first.
"""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "sdks" / "python"))
from condensevideo import CondenseVideo  # noqa: E402

cv = CondenseVideo()  # reads CONDENSEVIDEO_API_KEY

TOOLS = [
    {
        "name": "condensevideo_estimate",
        "description": "Estimate credits for compressing a video. Free, "
                       "local, no upload. Always call before compressing "
                       "and show the user.",
        "input_schema": {
            "type": "object",
            "properties": {
                "duration_seconds": {"type": "number"},
                "height": {"type": "integer", "default": 1080},
                "target_size_mb": {"type": "number"},
            },
            "required": ["duration_seconds"],
        },
    },
    {
        "name": "condensevideo_preview",
        "description": "Upload a local video and get a FREE compressed "
                       "preview URL. Costs 0 credits. Use before any "
                       "paid compression.",
        "input_schema": {
            "type": "object",
            "properties": {"file_path": {"type": "string"}},
            "required": ["file_path"],
        },
    },
    {
        "name": "condensevideo_compress",
        "description": "Compress a local video in full and download the "
                       "result. SPENDS CREDITS (~1/min of 1080p). Only "
                       "set confirm_spend=true after the user has seen "
                       "the estimate and explicitly approved.",
        "input_schema": {
            "type": "object",
            "properties": {
                "file_path": {"type": "string"},
                "output_path": {"type": "string", "default": "compressed.mp4"},
                "target_size_mb": {"type": "number"},
                "confirm_spend": {"type": "boolean", "default": False},
            },
            "required": ["file_path"],
        },
    },
]


def handle_tool_call(name, tool_input):
    """Dispatch a Claude tool_use block; returns a JSON string result."""
    if name == "condensevideo_estimate":
        return json.dumps(cv.estimate_credits(
            tool_input["duration_seconds"],
            height=tool_input.get("height", 1080),
            target_size_mb=tool_input.get("target_size_mb")))
    if name == "condensevideo_preview":
        result = cv.preview(tool_input["file_path"])
        return json.dumps({"job_id": result["job_id"],
                           "status": result["status"],
                           "preview_url": result["preview_url"]})
    if name == "condensevideo_compress":
        if not tool_input.get("confirm_spend"):
            return ("Refused: this spends credits. Call "
                    "condensevideo_estimate, show the user, and retry "
                    "with confirm_spend=true only after they approve.")
        options = ({"target_size_mb": tool_input["target_size_mb"]}
                   if tool_input.get("target_size_mb") else None)
        result = cv.compress_file(
            tool_input["file_path"],
            tool_input.get("output_path", "compressed.mp4"),
            options=options, confirm_spend=True)
        return json.dumps({"job_id": result["job_id"],
                           "status": result["status"],
                           "output_path": result.get("output_path")})
    return json.dumps({"error": f"unknown tool {name}"})


def run_claude(prompt):
    """Minimal tool-use loop (needs ANTHROPIC_API_KEY + pip install anthropic)."""
    import anthropic
    client = anthropic.Anthropic()
    messages = [{"role": "user", "content": prompt}]
    while True:
        response = client.messages.create(
            model="claude-sonnet-4-5", max_tokens=1024, tools=TOOLS,
            system="Preview free first; never spend credits without "
                   "explicit user approval after showing an estimate.",
            messages=messages)
        if response.stop_reason != "tool_use":
            return "".join(b.text for b in response.content if b.type == "text")
        messages.append({"role": "assistant", "content": response.content})
        messages.append({"role": "user", "content": [
            {"type": "tool_result", "tool_use_id": b.id,
             "content": handle_tool_call(b.name, b.input)}
            for b in response.content if b.type == "tool_use"]})


if __name__ == "__main__":
    print("health:", json.dumps(cv.health()))
    print("estimate via handler:", handle_tool_call(
        "condensevideo_estimate", {"duration_seconds": 120, "height": 1080}))
    print("spend guard:", handle_tool_call(
        "condensevideo_compress", {"file_path": "clip.mp4"}))
    if len(sys.argv) > 1:
        print("preview:", handle_tool_call(
            "condensevideo_preview", {"file_path": sys.argv[1]}))
