#!/usr/bin/env python3
"""CondenseVideo CLI — stdlib only, uses ../sdks/python/condensevideo.py.

    python3 condensevideo_cli.py health                 # public, no key
    python3 condensevideo_cli.py capabilities           # public, no key
    python3 condensevideo_cli.py estimate --duration-seconds 120 --height 1080
    export CONDENSEVIDEO_API_KEY=cv_live_...
    python3 condensevideo_cli.py preview clip.mp4       # free
    python3 condensevideo_cli.py compress clip.mp4 --output clip-small.mp4 \
        --target-size-mb 20 --yes-spend-credits         # spends credits

Scopes: jobs:create/read for preview; compress also needs jobs:spend and
jobs:download. WARNING: default keys lack spend/download. Credits are
~1/minute of 1080p; new accounts get 25 free. Output is JSON.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "sdks" / "python"))
from condensevideo import CondenseVideo, CondenseVideoError  # noqa: E402


def _add_options(p):
    p.add_argument("--profile", default="balanced",
                   choices=["balanced", "small", "compatible", "av1"])
    p.add_argument("--output-format", default="mp4",
                   choices=["mp4", "webm", "gif", "mp3"])
    p.add_argument("--quality-mode", default="quality",
                   choices=["fast", "quality"])


def _options(args, target=False):
    opts = {"profile": args.profile, "output_format": args.output_format,
            "quality_mode": args.quality_mode}
    if target and getattr(args, "target_size_mb", None):
        opts["target_size_mb"] = args.target_size_mb
    return opts


def main(argv=None):
    parser = argparse.ArgumentParser(prog="condensevideo",
                                     description=__doc__.splitlines()[0])
    parser.add_argument("--base-url", default=None,
                        help="default https://condensevideo.com")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("health", help="GET /api/api-health (public, no key)")
    cap = sub.add_parser("capabilities",
                         help="GET /api/tools/capabilities (public, no key)")
    cap.add_argument("--slug", default=None, help="e.g. compress-mp4")

    est = sub.add_parser("estimate", help="local credit estimate (no key)")
    est.add_argument("--duration-seconds", type=float, required=True)
    est.add_argument("--height", type=int, default=1080)
    est.add_argument("--size-mb", type=float, default=0)
    est.add_argument("--target-size-mb", type=float, default=None)

    prev = sub.add_parser("preview", help="upload + FREE preview (jobs:create/read)")
    prev.add_argument("file")
    _add_options(prev)

    comp = sub.add_parser("compress",
                          help="upload + full render — SPENDS credits "
                               "(needs jobs:spend + jobs:download)")
    comp.add_argument("file")
    comp.add_argument("--output", default=None, help="download result here")
    comp.add_argument("--target-size-mb", type=float, default=None)
    comp.add_argument("--yes-spend-credits", action="store_true",
                      help="required: confirm you approve spending credits")
    _add_options(comp)

    args = parser.parse_args(argv)
    cv = CondenseVideo(base_url=args.base_url)
    try:
        if args.command == "health":
            result = cv.health()
        elif args.command == "capabilities":
            result = cv.capabilities(args.slug)
        elif args.command == "estimate":
            result = cv.estimate_credits(
                args.duration_seconds, height=args.height,
                size_bytes=int(args.size_mb * 1024 * 1024),
                target_size_mb=args.target_size_mb)
        elif args.command == "preview":
            result = cv.preview(args.file, options=_options(args))
        elif args.command == "compress":
            if not args.yes_spend_credits:
                print("Refusing: compress spends credits (~1/min of 1080p). "
                      "Run `estimate` first, then re-run with "
                      "--yes-spend-credits. Your key also needs jobs:spend "
                      "and jobs:download scopes (default keys lack both).",
                      file=sys.stderr)
                return 2
            result = cv.compress_file(args.file, args.output,
                                      options=_options(args, target=True),
                                      confirm_spend=True)
    except (CondenseVideoError, ValueError, TimeoutError, OSError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1
    print(json.dumps(result, indent=2, default=str))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
