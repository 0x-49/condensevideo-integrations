#!/usr/bin/env python3
"""CondenseVideo tools for CrewAI.

    pip install crewai
    export CONDENSEVIDEO_API_KEY=cv_live_...
    python3 example.py           # health + estimate demo (no key/spend)
    python3 example.py clip.mp4  # free preview via the tool

Scopes: preview needs jobs:create + jobs:read; compress also needs
jobs:spend + jobs:download. WARNING: default keys lack spend/download.
Previews are free; a full render costs ~1 credit/minute of 1080p
(25 free credits on new accounts) and the tool refuses to spend unless
confirm_spend=True — have the crew ask the user first.
"""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "sdks" / "python"))
from condensevideo import CondenseVideo  # noqa: E402

try:
    from crewai.tools import tool
except ImportError:  # lets the demo below run without CrewAI installed
    def tool(_name=None):
        def wrap(fn):
            return fn
        return wrap

cv = CondenseVideo()  # reads CONDENSEVIDEO_API_KEY


@tool("CondenseVideo Estimate")
def condensevideo_estimate(duration_seconds: float, height: int = 1080,
                           target_size_mb: float = 0) -> str:
    """Estimate credits for compressing a video. Free, local, no upload.
    Always call this before compressing and show the user."""
    return json.dumps(cv.estimate_credits(
        duration_seconds, height=height,
        target_size_mb=target_size_mb or None))


@tool("CondenseVideo Preview")
def condensevideo_preview(file_path: str) -> str:
    """Upload a local video and get a FREE compressed preview URL.
    Costs 0 credits. Use this before any paid compression."""
    result = cv.preview(file_path)
    return json.dumps({"job_id": result["job_id"], "status": result["status"],
                       "preview_url": result["preview_url"]})


@tool("CondenseVideo Compress")
def condensevideo_compress(file_path: str, output_path: str = "compressed.mp4",
                           target_size_mb: float = 0,
                           confirm_spend: bool = False) -> str:
    """Compress a local video in full and download the result.
    SPENDS CREDITS (~1/min of 1080p). Only call with confirm_spend=True
    after the user has seen the estimate and explicitly approved."""
    if not confirm_spend:
        return ("Refused: this spends credits. Call the estimate tool, "
                "show the user, and retry with confirm_spend=True only "
                "after they approve.")
    options = {"target_size_mb": target_size_mb} if target_size_mb else None
    result = cv.compress_file(file_path, output_path, options=options,
                              confirm_spend=True)
    return json.dumps({"job_id": result["job_id"], "status": result["status"],
                       "output_path": result.get("output_path")})


TOOLS = [condensevideo_estimate, condensevideo_preview, condensevideo_compress]


def build_crew(file_path):
    """A one-agent crew that previews a video (needs an LLM configured)."""
    from crewai import Agent, Crew, Task
    agent = Agent(role="Video compressor",
                  goal="Shrink videos with a free preview first; never "
                       "spend credits without explicit user approval",
                  backstory="Uses CondenseVideo tools.", tools=TOOLS)
    task = Task(description=f"Preview {file_path} and report the preview URL "
                            "and the credit estimate for a full render.",
                expected_output="Preview URL + credit estimate", agent=agent)
    return Crew(agents=[agent], tasks=[task])


if __name__ == "__main__":
    run = lambda t, **kw: t.run(**kw) if hasattr(t, "run") else t(**kw)
    print("health:", json.dumps(cv.health()))
    print("estimate:", run(condensevideo_estimate,
                           duration_seconds=120, height=1080))
    if len(sys.argv) > 1:
        print("preview:", run(condensevideo_preview, file_path=sys.argv[1]))
