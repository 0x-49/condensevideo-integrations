#!/usr/bin/env python3
"""CondenseVideo tools for AutoGen (autogen-core FunctionTool).

    pip install autogen-core autogen-agentchat autogen-ext[openai]
    export CONDENSEVIDEO_API_KEY=cv_live_...
    python3 example.py           # health + estimate demo (no key/spend)
    python3 example.py clip.mp4  # free preview via the tool

Scopes: preview needs jobs:create + jobs:read; compress also needs
jobs:spend + jobs:download. WARNING: default keys lack spend/download.
Previews are free; a full render costs ~1 credit/minute of 1080p
(25 free credits on new accounts) and the tool refuses to spend unless
confirm_spend=True — have the agent ask the user first.
"""

import asyncio
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "sdks" / "python"))
from condensevideo import CondenseVideo  # noqa: E402

cv = CondenseVideo()  # reads CONDENSEVIDEO_API_KEY


def condensevideo_estimate(duration_seconds: float, height: int = 1080,
                           target_size_mb: float = 0) -> str:
    """Estimate credits for compressing a video. Free, local, no upload.
    Always call this before compressing and show the user."""
    return json.dumps(cv.estimate_credits(
        duration_seconds, height=height,
        target_size_mb=target_size_mb or None))


def condensevideo_preview(file_path: str) -> str:
    """Upload a local video and get a FREE compressed preview URL.
    Costs 0 credits. Use this before any paid compression."""
    result = cv.preview(file_path)
    return json.dumps({"job_id": result["job_id"], "status": result["status"],
                       "preview_url": result["preview_url"]})


def condensevideo_compress(file_path: str, output_path: str = "compressed.mp4",
                           target_size_mb: float = 0,
                           confirm_spend: bool = False) -> str:
    """Compress a local video in full and download the result.
    SPENDS CREDITS (~1/min of 1080p). Only call with confirm_spend=True
    after the user has seen the estimate and explicitly approved."""
    if not confirm_spend:
        return ("Refused: this spends credits. Call condensevideo_estimate, "
                "show the user, and retry with confirm_spend=True only "
                "after they approve.")
    options = {"target_size_mb": target_size_mb} if target_size_mb else None
    result = cv.compress_file(file_path, output_path, options=options,
                              confirm_spend=True)
    return json.dumps({"job_id": result["job_id"], "status": result["status"],
                       "output_path": result.get("output_path")})


def build_tools():
    """Wrap the functions as AutoGen FunctionTools for an AssistantAgent."""
    from autogen_core.tools import FunctionTool
    return [
        FunctionTool(condensevideo_estimate,
                     description=condensevideo_estimate.__doc__),
        FunctionTool(condensevideo_preview,
                     description=condensevideo_preview.__doc__),
        FunctionTool(condensevideo_compress,
                     description=condensevideo_compress.__doc__),
    ]


async def build_agent():
    """AssistantAgent with the CondenseVideo tools (needs OPENAI_API_KEY)."""
    from autogen_agentchat.agents import AssistantAgent
    from autogen_ext.models.openai import OpenAIChatCompletionClient
    return AssistantAgent(
        "video_compressor",
        model_client=OpenAIChatCompletionClient(model="gpt-4o-mini"),
        tools=build_tools(),
        system_message="Preview free first; never spend credits without "
                       "explicit user approval after showing an estimate.")


if __name__ == "__main__":
    print("health:", json.dumps(cv.health()))
    print("estimate:", condensevideo_estimate(120, height=1080))
    if len(sys.argv) > 1:
        print("preview:", condensevideo_preview(sys.argv[1]))
    # asyncio.run(...) your agent task here; see build_agent().
    _ = asyncio  # keep import used in the demo path
