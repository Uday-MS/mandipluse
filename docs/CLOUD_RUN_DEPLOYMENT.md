# MandiPulse Cloud Run & GCS Production Deployment Guide

> Use these exact commands when deploying from an authenticated Google Cloud CLI (`gcloud`) + billing-enabled GCP project. Zero cloud resources or billing actions are triggered automatically by the repository.

---

## 1. Prerequisites

- Authenticated `gcloud` CLI (`gcloud auth login`)
- Target GCP project with billing enabled (`export PROJECT_ID="your-gcp-project-id"`, `gcloud config set project "$PROJECT_ID"`)
- Target region (example: `asia-south1` for Mumbai, keeping GCS and Cloud Run in the same region)
- Required APIs enabled:
  ```bash
  gcloud services enable storage.googleapis.com run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com
  ```

---

## 2. Create Private GCS Bucket (`gs://mandipulse-data`)

```bash
export REGION="asia-south1"
export BUCKET_NAME="mandipulse-data"

gcloud storage buckets create "gs://${BUCKET_NAME}" \
  --location="${REGION}" \
  --uniform-bucket-level-access \
  --public-access-prevention
```

---

## 3. Create Dedicated Least-Privilege Cloud Run Service Account

```bash
export RUNTIME_SA_NAME="mandipulse-runtime"
export RUNTIME_SA="${RUNTIME_SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"

gcloud iam service-accounts create "${RUNTIME_SA_NAME}" \
  --display-name="MandiPulse Cloud Run Read-Only Runtime"

# Grant strictly READ-ONLY object access to gs://mandipulse-data
gcloud storage buckets add-iam-policy-binding "gs://${BUCKET_NAME}" \
  --member="serviceAccount:${RUNTIME_SA}" \
  --role="roles/storage.objectViewer"
```

---

## 4. Upload Verified Datasets & Check Integrity

Using an operator/migration identity with `roles/storage.objectAdmin`:

```bash
# 1. Verify local SHA-256 digests match manifest (26 Parquet files + warehouse + metadata)
npx tsx scripts/gcs/verify-sha256.ts

# 2. Preview upload plan (safe default)
bash scripts/gcs/upload-to-gcs.sh --dry-run

# 3. Execute resumable upload (preserves local data/ files, skips identical objects)
bash scripts/gcs/upload-to-gcs.sh --execute

# 4. Verify remote object sizes, CRC32C hashes, and SHA-256 metadata
bash scripts/gcs/verify-gcs-integrity.sh
```

---

## 5. Build & Deploy Container Image to Google Cloud Run

The multi-stage `Dockerfile` excludes `data/`, raw Parquet/CSV/GeoJSON archives, and devDependencies so the container stays lightweight while mounting `gs://mandipulse-data` read-only at `/mnt/mandipulse-data`.

```bash
export SERVICE_NAME="mandipulse"
export IMAGE_URI="${REGION}-docker.pkg.dev/${PROJECT_ID}/cloud-run-source-deploy/${SERVICE_NAME}:latest"

# Build container image remotely via Cloud Build (or local docker build/push)
gcloud builds submit --tag "${IMAGE_URI}" .

# Deploy to Cloud Run with read-only Cloud Storage FUSE volume mount
gcloud run deploy "${SERVICE_NAME}" \
  --image "${IMAGE_URI}" \
  --region "${REGION}" \
  --service-account "${RUNTIME_SA}" \
  --allow-unauthenticated \
  --cpu 2 \
  --memory 2Gi \
  --timeout 120 \
  --concurrency 40 \
  --execution-environment gen2 \
  --add-volume name=mandipulse-data-vol,type=cloud-storage,bucket="${BUCKET_NAME}",readonly=true \
  --add-volume-mount volume=mandipulse-data-vol,mount-path=/mnt/mandipulse-data \
  --set-env-vars "NODE_ENV=production,MANDIPULSE_DATA_ROOT=/mnt/mandipulse-data,GCS_BUCKET_NAME=${BUCKET_NAME},MANDIPULSE_DUCKDB_THREADS=2,MANDIPULSE_DUCKDB_MEMORY_LIMIT=1280MB,SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co,SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY"
```

> **Note:** Set `GEMINI_API_KEY` via Cloud Run Secret Manager (`--set-secrets GEMINI_API_KEY=gemini-api-key:latest`) if enabling the optional Ask AI Insight Drawer in production. Never put `service_role` keys in runtime env vars exposed to clients.
