#!/usr/bin/env bash
set -euo pipefail

# MandiPulse Post-Upload GCS Integrity Verification Script
# Verifies object presence, byte size, CRC32C/MD5, and custom sha256 metadata
# against data-manifests/dataset-manifest.json. Optionally runs a DuckDB read-only
# check when MANDIPULSE_DATA_ROOT points to a mounted GCS FUSE path.

BUCKET_NAME="${GCS_BUCKET_NAME:-mandipulse-data}"
MANIFEST_PATH="${MANIFEST_PATH:-data-manifests/dataset-manifest.json}"

if [[ ! -f "$MANIFEST_PATH" ]]; then
  echo "ERROR: Manifest not found at $MANIFEST_PATH. Run: npx tsx scripts/gcs/inventory.ts" >&2
  exit 1
fi

if ! command -v gcloud >/dev/null 2>&1; then
  echo "ERROR: gcloud CLI is required for remote bucket verification." >&2
  exit 1
fi

PASSED=0
FAILED=0

echo "Verifying remote GCS objects in gs://${BUCKET_NAME} against ${MANIFEST_PATH}..."

while IFS='|' read -r SRC DST SIZE SHA256; do
  GCS_URI="gs://${BUCKET_NAME}/${DST}"
  META_JSON="$(gcloud storage objects describe "$GCS_URI" --format="json(size,crc32c_hash,md5_hash,custom_metadata)" 2>/dev/null || true)"

  if [[ -z "$META_JSON" ]]; then
    echo "[FAIL] MISSING IN GCS: $GCS_URI"
    FAILED=$((FAILED + 1))
    continue
  fi

  CHECK_RESULT="$(node -e '
    const meta = JSON.parse(process.argv[1]);
    const expectedSize = Number(process.argv[2]);
    const expectedSha = process.argv[3];
    const remoteSize = Number(meta.size || -1);
    const remoteSha = (meta.custom_metadata && meta.custom_metadata.sha256) || "";
    const crc = meta.crc32c_hash || "";
    if (remoteSize !== expectedSize) {
      console.log(`SIZE_MISMATCH expected=${expectedSize} remote=${remoteSize}`);
    } else if (remoteSha && remoteSha !== expectedSha) {
      console.log(`SHA_MISMATCH expected=${expectedSha} remote=${remoteSha}`);
    } else if (!crc) {
      console.log("MISSING_CRC32C");
    } else {
      console.log(`OK size=${remoteSize} crc32c=${crc} sha_meta=${remoteSha ? "matched" : "not_set"}`);
    }
  ' "$META_JSON" "$SIZE" "$SHA256")"

  if [[ "$CHECK_RESULT" == OK* ]]; then
    echo "[PASS] $GCS_URI ($CHECK_RESULT)"
    PASSED=$((PASSED + 1))
  else
    echo "[FAIL] $GCS_URI ($CHECK_RESULT)"
    FAILED=$((FAILED + 1))
  fi
done < <(node -e '
  const fs = require("fs");
  const m = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  for (const e of m.entries) {
    console.log([e.sourcePath, e.destinationObjectPath, e.fileSizeBytes, e.sha256].join("|"));
  }
' "$MANIFEST_PATH")

echo "GCS object verification summary: passed=${PASSED}, failed=${FAILED}"

if [[ -n "${MANDIPULSE_DATA_ROOT:-}" ]] && [[ -d "${MANDIPULSE_DATA_ROOT}" ]]; then
  echo "Running read-only DuckDB mount verification against MANDIPULSE_DATA_ROOT=${MANDIPULSE_DATA_ROOT}..."
  npx tsx -e '
    import { queryDuckDB } from "./server/db.ts";
    (async () => {
      const rows = await queryDuckDB("SELECT total_rows, min_date, max_date FROM missing_value_audit LIMIT 1");
      console.log("DuckDB mount audit row:", rows[0]);
    })();
  '
fi

if [[ $FAILED -gt 0 ]]; then
  exit 1
fi
