#!/usr/bin/env bash
# CondenseVideo with curl: create upload -> PUT bytes -> complete ->
# start-preview (free) -> start-full (spends credits) -> poll -> download.
#
# Usage:
#   export CONDENSEVIDEO_API_KEY=cv_live_...   # scopes: jobs:create, jobs:read, jobs:spend, jobs:download
#   ./curl.sh input.mov [output.mp4] [target_size_mb]
#
# Preview only (spends nothing):
#   PREVIEW_ONLY=1 ./curl.sh input.mov
#
# The full render spends credits, so it only runs when CONFIRM_SPEND=1.
# Requires: curl, python3 (JSON parsing only). No key is ever printed.
set -euo pipefail

BASE="${CONDENSEVIDEO_API_BASE:-https://condensevideo.com}"
INPUT="${1:?usage: ./curl.sh <input-video> [output.mp4] [target_size_mb]}"
OUTPUT="${2:-compressed.mp4}"
TARGET_SIZE_MB="${3:-}"
PREVIEW_ONLY="${PREVIEW_ONLY:-0}"

: "${CONDENSEVIDEO_API_KEY:?Set CONDENSEVIDEO_API_KEY (cv_live_... with jobs:create, jobs:read, jobs:spend, jobs:download)}"
[ -f "$INPUT" ] || { echo "input file not found: $INPUT" >&2; exit 1; }

FILENAME="$(basename "$INPUT")"
SIZE_BYTES="$(python3 -c 'import os,sys; print(os.path.getsize(sys.argv[1]))' "$INPUT")"
# content_type must match the filename extension or create-upload returns 400.
case "$(printf '%s' "$FILENAME" | tr '[:upper:]' '[:lower:]')" in
  *.mp4|*.m4v) CONTENT_TYPE="video/mp4" ;;
  *.mov)        CONTENT_TYPE="video/quicktime" ;;
  *.webm)       CONTENT_TYPE="video/webm" ;;
  *.mkv)        CONTENT_TYPE="video/x-matroska" ;;
  *.avi)        CONTENT_TYPE="video/x-msvideo" ;;
  *.gif)        CONTENT_TYPE="image/gif" ;;
  *)            CONTENT_TYPE="application/octet-stream" ;;
esac

# json_get <file> <dotted.path> — prints the value (empty string if absent).
json_get() {
  python3 - "$1" "$2" <<'PY'
import json, sys
data = json.load(open(sys.argv[1]))
for part in sys.argv[2].split("."):
    data = data.get(part, {}) if isinstance(data, dict) else {}
print(data if isinstance(data, (str, int, float)) else json.dumps(data))
PY
}

api() { # api <method> <path> <json-body> <outfile>
  curl -sS -X "$1" "$BASE$2" \
    -H "Authorization: Bearer $CONDENSEVIDEO_API_KEY" \
    -H "Content-Type: application/json" \
    --data "$3" -o "$4" -w '%{http_code}'
}

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# --- 0. Optional sanity checks (public, no auth) ---------------------------
curl -sS "$BASE/api/api-health" ; echo
curl -sS "$BASE/api/tools/capabilities?slug=compress-mp4" -o "$TMP/capabilities.json"
echo "capabilities saved (runtime_status: $(json_get "$TMP/capabilities.json" capability.runtime_status))"

# --- 1. Create the upload (job + signed PUT slot) --------------------------
OPTIONS='{"profile":"balanced","output_format":"mp4","quality_mode":"quality"'
[ -n "$TARGET_SIZE_MB" ] && OPTIONS="$OPTIONS,\"target_size_mb\":$TARGET_SIZE_MB"
OPTIONS="$OPTIONS}"
CREATE_BODY="{\"filename\":\"$FILENAME\",\"content_type\":\"$CONTENT_TYPE\",\"size_bytes\":$SIZE_BYTES,\"tool_slug\":\"compress-mp4\",\"options\":$OPTIONS}"

CODE="$(api POST /api/uploads/create "$CREATE_BODY" "$TMP/create.json")"
[ "$CODE" = "201" ] || { echo "create-upload -> $CODE: $(cat "$TMP/create.json")" >&2; exit 1; }
JOB_ID="$(json_get "$TMP/create.json" job.id)"
UPLOAD_URL="$(json_get "$TMP/create.json" upload.url)"
echo "job $JOB_ID created; uploading $SIZE_BYTES bytes"

# --- 2. PUT the bytes with ALL upload.headers (no API key on signed URL) ---
python3 - "$TMP/create.json" "$TMP/headers.txt" <<'PY'
import json, sys
headers = json.load(open(sys.argv[1]))["upload"].get("headers") or {}
with open(sys.argv[2], "w") as fh:
    for name, value in headers.items():
        fh.write(f"{name}: {value}\n")
PY
CURL_HEADERS=()
while IFS= read -r line; do CURL_HEADERS+=(-H "$line"); done < "$TMP/headers.txt"
curl -sS -X PUT "$UPLOAD_URL" "${CURL_HEADERS[@]}" --data-binary "@$INPUT" -o /dev/null \
  -w 'upload PUT -> %{http_code}\n' --fail-with-body

# --- 3. Complete the upload (probes metadata, returns credit estimate) -----
CODE="$(api POST /api/uploads/complete "{\"job_id\":\"$JOB_ID\"}" "$TMP/complete.json")"
[ "$CODE" = "200" ] || { echo "complete -> $CODE: $(cat "$TMP/complete.json")" >&2; exit 1; }
echo "upload complete; estimate: $(json_get "$TMP/complete.json" estimate)"

poll_until() { # poll_until <status...> — waits for job.status to match one
  local deadline=$(( $(date +%s) + ${POLL_TIMEOUT_SECONDS:-1800} )) status want
  while :; do
    curl -sS "$BASE/api/jobs/$JOB_ID" -H "Authorization: Bearer $CONDENSEVIDEO_API_KEY" -o "$TMP/job.json"
    status="$(json_get "$TMP/job.json" job.status)"
    echo "job $JOB_ID: $status"
    for want in "$@"; do [ "$status" = "$want" ] && return 0; done
    case "$status" in failed|upload_failed) echo "job failed" >&2; return 1 ;; esac
    [ "$(date +%s)" -lt "$deadline" ] || { echo "poll timed out" >&2; return 1; }
    sleep 5
  done
}

# --- 4. Free preview (0 credits; never send target_size_mb here) -----------
CODE="$(api POST "/api/jobs/$JOB_ID/start-preview" \
  '{"options":{"profile":"balanced","output_format":"mp4","quality_mode":"quality"}}' "$TMP/preview.json")"
[ "$CODE" = "202" ] || { echo "start-preview -> $CODE: $(cat "$TMP/preview.json")" >&2; exit 1; }
poll_until preview_complete complete

if [ "$PREVIEW_ONLY" = "1" ]; then
  echo "PREVIEW_ONLY=1: stopping here. No credits spent. Job: $JOB_ID"
  exit 0
fi
if [ "${CONFIRM_SPEND:-0}" != "1" ]; then
  echo "Preview done. The full render spends credits — re-run with CONFIRM_SPEND=1 to continue job $JOB_ID," >&2
  echo "or start it manually: POST $BASE/api/jobs/$JOB_ID/start-full" >&2
  exit 0
fi

# --- 5. Full render (SPENDS CREDITS; needs jobs:spend) ----------------------
CODE="$(api POST "/api/jobs/$JOB_ID/start-full" "{\"options\":$OPTIONS}" "$TMP/full.json")"
case "$CODE" in
  202) ;;
  402) echo "insufficient credits: $(cat "$TMP/full.json")" >&2; exit 1 ;;
  403) echo "key lacks jobs:spend scope: $(cat "$TMP/full.json")" >&2; exit 1 ;;
  *)   echo "start-full -> $CODE: $(cat "$TMP/full.json")" >&2; exit 1 ;;
esac
poll_until complete

# --- 6. Signed download URL (needs jobs:download), then fetch the bytes ----
CODE="$(api POST "/api/jobs/$JOB_ID/download-url" '{}' "$TMP/download.json")"
[ "$CODE" = "200" ] || { echo "download-url -> $CODE: $(cat "$TMP/download.json")" >&2; exit 1; }
DOWNLOAD_URL="$(json_get "$TMP/download.json" download_url)"
curl -sS --fail "$DOWNLOAD_URL" -o "$OUTPUT"
echo "done: $INPUT ($SIZE_BYTES bytes) -> $OUTPUT ($(python3 -c 'import os,sys; print(os.path.getsize(sys.argv[1]))' "$OUTPUT") bytes)"
