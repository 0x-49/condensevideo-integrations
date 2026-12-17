#!/usr/bin/env python3
"""CondenseVideo Python SDK example.

No key needed for health/estimate:
    python3 example.py
Free preview (needs CONDENSEVIDEO_API_KEY with jobs:create + jobs:read):
    CONDENSEVIDEO_API_KEY=cv_live_... python3 example.py clip.mp4
Full render — SPENDS credits (key also needs jobs:spend + jobs:download;
default keys lack both):
    CONDENSEVIDEO_API_KEY=cv_live_... python3 example.py clip.mp4 --compress
"""

import json
import os
import sys

from condensevideo import CondenseVideo


def main():
    cv = CondenseVideo()  # reads CONDENSEVIDEO_API_KEY
    print("health:", json.dumps(cv.health()))
    print("estimate (2 min, 1080p):",
          json.dumps(cv.estimate_credits(120, height=1080)))

    if len(sys.argv) < 2:
        print("\nPass a video file to run a free preview: "
              "python3 example.py clip.mp4")
        return
    if not os.environ.get("CONDENSEVIDEO_API_KEY"):
        sys.exit("Set CONDENSEVIDEO_API_KEY=cv_live_... first.")

    path = sys.argv[1]
    if "--compress" in sys.argv:
        answer = input("This spends credits (~1/min of 1080p). "
                       "Type 'yes' to continue: ")
        if answer.strip().lower() != "yes":
            sys.exit("Aborted — nothing spent.")
        result = cv.compress_file(path, "compressed.mp4", confirm_spend=True,
                                  options={"target_size_mb": 20})
        print("done:", result["status"], "->", result.get("output_path"))
    else:
        result = cv.preview(path)  # free, 0 credits
        print("preview:", result["status"], result["preview_url"])


if __name__ == "__main__":
    main()
