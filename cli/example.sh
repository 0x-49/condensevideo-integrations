#!/usr/bin/env bash
# CondenseVideo CLI example. Usage: bash example.sh [clip.mp4]
set -euo pipefail
cd "$(dirname "$0")"

# Public, no key needed:
python3 condensevideo_cli.py health
python3 condensevideo_cli.py estimate --duration-seconds 120 --height 1080

if [ $# -ge 1 ]; then
  # Needs CONDENSEVIDEO_API_KEY=cv_live_... (jobs:create + jobs:read).
  # Preview is free:
  python3 condensevideo_cli.py preview "$1"

  # Full render SPENDS credits and needs jobs:spend + jobs:download
  # (default keys lack both). Uncomment only when you mean it:
  # python3 condensevideo_cli.py compress "$1" --output compressed.mp4 \
  #   --target-size-mb 20 --yes-spend-credits
fi
