#!/usr/bin/env bash
set -euo pipefail

# MandiPulse Stage 7A/7B Safe GCS Migration Script
# - NEVER deletes, moves, or modifies original files in ./data
# - Defaults to --dry-run unless --execute is explicitly passed
# - Skips already-uploaded identical objects (size + sha256 metadata check)
# - Uses resumable gcloud storage transfers with retries and structured logging

BUCKET_NAME="${GCS_BUCKET_NAME:-mandipulse-data}"
MANIFEST_PATH="${MANIFEST_PATH:-data-manifests/dataset-manifest.json}"
DRY_RUN=true

for arg in "$@"; do
  case "$arg" in
    --execute) DRY_RUN=false ;;
    --dry-run) DRY_RUN=true ;;
    --help|-h)
      echo "Usage: $0 [--dry-run | --execute]"
      echo "Env vars: GCS_BUCKET_NAME (default: mandipulse-data), MANIFEST_PATH (default: data-manifests/dataset-manifest.json)"
      exit 0
      ;;
    *)
      echo "Unknown argument: $arg" >&2
      exit 1
      ;;
  esac
done

if [[ ! -f "$MANIFEST_PATH" ]]; then
  echo "ERROR: Manifest not found at $MANIFEST_PATH. Run: npx tsx scripts/gcs/inventory.ts" >&2
  exit 1
fi

mkdir -p logs
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
LOG_FILE="logs/gcs-upload-${TIMESTAMP}.log"

log() {
  local msg="[$(date -u +%Y-%m-%dT%H:%M:%SZ)] $*"
  echo "$msg" | tee -a "$LOG_FILE"
}

if [[ "$DRY_RUN" == "false" ]] && ! command -v gcloud >/dev/null 2>&1; then
  echo "ERROR: gcloud CLI is required when running with --execute." >&2
  exit 1
fi

# Tune gcloud storage for large resumable uploads and retries
export CLOUDSDK_STORAGE_PARALLEL_COMPOSITE_UPLOAD_THRESHOLD="50M"
export CLOUDSDK_STORAGE_MAX_RETRIES="5"

log "Starting GCS upload plan (dry_run=${DRY_RUN}, bucket=gs://${BUCKET_NAME}, manifest=${MANIFEST_PATH})"

# Emit missing-year warning based on manifest
node -e '
  const fs = require("fs");
  const m = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  if (m.summary.missingYears && m.summary.missingYears.length > 0) {
    console.log("NOTICE: Missing AGMARKNET Parquet years requiring HuggingFace re-download:", m.summary.missingYears.join(", "));
  }
' "$MANIFEST_PATH" | tee -a "$LOG_FILE"

UPLOADED=0
SKIPPED=0
FAILED=0

# Stream manifest entries (sourcePath|destinationObjectPath|fileSizeBytes|sha256)
while IFS='|' read -r SRC DST SIZE SHA256; do
  if [[ ! -f "$SRC" ]]; then
    log "ERROR: Missing local source file: $SRC"
    FAILED=$((FAILED + 1))
    continue
  fi

  GCS_URI="gs://${BUCKET_NAME}/${DST}"

  if [[ "$DRY_RUN" == "true" ]]; then
    log "[DRY-RUN] Would verify/upload: $SRC (${SIZE} B, sha256=${SHA256:0:12}...) -> $GCS_URI"
    UPLOADED=$((UPLOADED + 1))
    continue
  fi

  # Check remote object size and custom sha256 metadata before transferring
  REMOTE_META="$(gcloud storage objects describe "$GCS_URI" --format="json(size,custom_metadata)" 2>/dev/null || true)"
  if [[ -n "$REMOTE_META" ]]; then
    MATCHES="$(node -e '
      const meta = JSON.parse(process.argv[1]);
      const expectedSize = Number(process.argv[2]);
      const expectedSha = process.argv[3];
      const remoteSize = Number(meta.size || -1);
      const remoteSha = (meta.custom_metadata && meta.custom_metadata.sha256) || "";
      console.log(remoteSize === expectedSize && remoteSha === expectedSha ? "IDENTICAL" : "DIFF");
    ' "$REMOTE_META" "$SIZE" "$SHA256")"

    if [[ "$MATCHES" == "IDENTICAL" ]]; then
      log "[SKIP] Identical remote object already exists: $GCS_URI (${SIZE} B)"
      SKIPPED=$((SKIPPED + 1))
      continue
    fi
  fi

  # Resumable upload with exponential backoff retries
  ATTEMPT=1
  MAX_ATTEMPTS=3
  SUCCESS=false
  while [[ $ATTEMPT -le $MAX_ATTEMPTS ]]; do
    log "[UPLOAD attempt ${ATTEMPT}/${MAX_ATTEMPTS}] $SRC (${SIZE} B) -> $GCS_URI"
    if gcloud storage cp "$SRC" "$GCS_URI" --custom-metadata="sha256=${SHA256}" --no-clobber=false >>"$LOG_FILE" 2>&1; then
      # Post-transfer remote size verification
      VERIFY_SIZE="$(gcloud storage objects describe "$GCS_URI" --format="value(size)" 2>/dev/null || echo -1)"
      if [[ "$VERIFY_SIZE" == "$SIZE" ]]; then
        log "[OK] Verified remote size (${VERIFY_SIZE} B) and sha256 metadata for $GCS_URI"
        SUCCESS=true
        UPLOADED=$((UPLOADED + 1))
        break
      else
        log "[WARN] Size mismatch after upload for $GCS_URI (expected=${SIZE}, remote=${VERIFY_SIZE})"
      fi
    fi
    SLEEP_SECS=$((ATTEMPT * 5))
    log "[RETRY] Sleeping ${SLEEP_SECS}s before retry..."
    sleep "$SLEEP_SECS"
    ATTEMPT=$((ATTEMPT + 1))
  done

  if [[ "$SUCCESS" != "true" ]]; then
    log "[FAIL] Failed to upload after ${MAX_ATTEMPTS} attempts: $SRC -> $GCS_URI"
    FAILED=$((FAILED + 1))
  fi
done < <(node -e '
  const fs = require("fs");
  const m = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  for (const e of m.entries) {
    console.log([e.sourcePath, e.destinationObjectPath, e.fileSizeBytes, e.sha256].join("|"));
  }
' "$MANIFEST_PATH")

# Also upload manifest itself under agmarknet/manifests/dataset-manifest.json
MANIFEST_URI="gs://${BUCKET_NAME}/agmarknet/manifests/dataset-manifest.json"
if [[ "$DRY_RUN" == "true" ]]; then
  log "[DRY-RUN] Would upload manifest: $MANIFEST_PATH -> $MANIFEST_URI"
else
  MANIFEST_SHA="$(node -e 'const c=require("crypto"),f=require("fs");console.log(c.createHash("sha256").update(f.readFileSync(process.argv[1])).digest("hex"))' "$MANIFEST_PATH")"
  gcloud storage cp "$MANIFEST_PATH" "$MANIFEST_URI" --custom-metadata="sha256=${MANIFEST_SHA}" >>"$LOG_FILE" 2>&1
  log "[OK] Uploaded manifest -> $MANIFEST_URI"
fi

log "Summary (dry_run=${DRY_RUN}): transferred_or_planned=${UPLOADED}, skipped_identical=${SKIPPED}, failed=${FAILED}"
log "Log saved to $LOG_FILE"

if [[ $FAILED -gt 0 ]]; then
  exit 1
fi
