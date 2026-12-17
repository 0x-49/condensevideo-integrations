#!/usr/bin/env python3
"""CondenseVideo tools for LangChain.

    pip install langchain-core   # plus your model provider, e.g. langchain-openai
    export CONDENSEVIDEO_API_KEY=cv_live_...
    python3 example.py           # health + estimate demo (no key/spend)
    python3 example.py clip.mp4  # free preview via the tool

Scopes: preview needs jobs:create + jobs:read; compress also needs
jobs:spend + jobs:download. WARNING: default keys lack spend/download.
Previews are free; a full render costs ~1 credit/minute of 1080p
(25 free credits on new accounts) and the tool refuses to spend unless
confirm_spend=True — have the agent ask the user first.
"""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "sdks" / "python"))
from condensevideo import CondenseVideo  # noqa: E402

try:
    from langchain_core.tools import tool
except ImportError:  # lets the demo below run without LangChain installed
    def tool(fn):
        return fn

cv = CondenseVideo()  # reads CONDENSEVIDEO_API_KEY


@tool
def condensevideo_estimate(duration_seconds: float, height: int = 1080,
                           target_size_mb: float = 0) -> str:
    """Estimate credits for compressing a video. Free, local, no upload.
    Always call this before condensevideo_compress and show the user."""
    return json.dumps(cv.estimate_credits(
        duration_seconds, height=height,
        target_size_mb=target_size_mb or None))


@tool
def condensevideo_preview(file_path: str) -> str:
    """Upload a local video and get a FREE compressed preview URL.
    Costs 0 credits. Use this before any paid compression."""
    result = cv.preview(file_path)
    return json.dumps({"job_id": result["job_id"], "status": result["status"],
                       "preview_url": result["preview_url"]})


@tool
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


TOOLS = [condensevideo_estimate, condensevideo_preview, condensevideo_compress]


def build_agent():
    """Wire the tools into an agent (needs a model provider installed)."""
    from langchain_openai import ChatOpenAI
    from langgraph.prebuilt import create_react_agent
    return create_react_agent(ChatOpenAI(model="gpt-4o-mini"), TOOLS)


if __name__ == "__main__":
    invoke = lambda t, args: t.invoke(args) if hasattr(t, "invoke") else t(**args)
    print("health:", json.dumps(cv.health()))
    print("estimate:", invoke(condensevideo_estimate,
                              {"duration_seconds": 120, "height": 1080}))
    if len(sys.argv) > 1:
        print("preview:", invoke(condensevideo_preview,
                                 {"file_path": sys.argv[1]}))
