# MandiPulse Google Cloud Storage Architecture & External Analytics Guide

## 1. Storage Abstraction (`MANDIPULSE_DATA_ROOT`)

MandiPulse decouples application code and container builds (`dist/` is **~1.6 MB**) from large agricultural datasets using a single environment variable:

| Environment | `MANDIPULSE_DATA_ROOT` | Storage Backend | Mode |
| --- | --- | --- | --- |
| Local Development | `./data` (default) | Local filesystem | Read-only runtime queries |
| Cloud Run Production | `/mnt/mandipulse-data` | Cloud Storage FUSE (volume mount, `--read-only`) | Read-only runtime queries |

All backend data access routes through `server/config/storage.ts`:
- `resolveDuckDBPath()` -> checks `processed/mandipulse.duckdb`, falls back to `agmarknet/cleaned/mandipulse.duckdb`
- `resolveReadableDuckDBPath()` -> in `gcs_fuse` mode, stages the small read-only `mandipulse.duckdb` once into local container storage (`/tmp/mandipulse-cache/mandipulse.duckdb`) so DuckDB never maintains concurrent file handles over FUSE
- `resolveParquetDir()` -> checks `raw/parquet`, falls back to `agmarknet/raw/parquet`
- `resolveParquetFilesForRange(startDate, endDate)` -> returns only existing yearly Parquet files intersecting `[startDate, endDate]`
- `resolveRecentParquetFiles()` -> returns recent partitions (2024–2026) or falls back to the latest available year
- `resolveGeoJsonPath()` -> checks `raw/geo/india_states.geojson`, falls back to `metadata/geo/india_states.geojson`
- `resolveDatasetFile(key)` -> resolves MSP, arrivals, crop calendar, market directory, and crosswalk files across both layouts

---

## 2. Proposed GCS Bucket Layout (`gs://mandipulse-data`)

```text
gs://mandipulse-data/
├── agmarknet/
│   ├── raw/
│   │   ├── parquet/
│   │   │   └── mandi_daily_YYYY.parquet     # 2001–2026 yearly Parquet partitions
│   │   └── reference/                       # commodities.csv.gz, market_directory.csv.gz, crosswalks
│   ├── cleaned/
│   │   └── mandipulse.duckdb                # Pre-aggregated analytical DuckDB warehouse
│   └── manifests/
│       └── dataset-manifest.json            # Full SHA-256 + schema + integrity manifest
├── msp/
│   ├── msp.csv.gz                           # UPAG / CACP MSP schedules (2013-14 to 2026-27)
│   └── supporting/                          # apy_state.csv.gz, fci_procurement.csv.gz
├── arrivals/
│   └── state_monthly.csv.gz                 # AGMARKNET state-monthly arrivals & weighted prices
├── crop-calendars/
│   └── crop_calendar.csv.gz                 # UPAG state-wise crop sowing & harvest cycles
├── metadata/
│   ├── geo/                                 # india_states.geojson, bolbhav_mandis.csv
│   └── attribution/                         # GODL-India licenses, README, data source docs
└── backups/
    └── snapshots/                           # Point-in-time warehouse snapshots prior to ETL rebuilds
```

---

## 3. DuckDB & Parquet Performance Optimization

### A. Partition Pruning (`resolveParquetFilesForRange`)
- Backend endpoints (`api.ts`) never scan `*.parquet` blindly for date-bounded queries. `resolveParquetFilesForRange(startDate, endDate)` selects only the exact `mandi_daily_YYYY.parquet` files inside the requested year span before DuckDB opens any file handle—avoiding unnecessary GCS FUSE metadata/object reads on untouched years.

### B. Predicate Pushdown & Column Pruning
- DuckDB pushes `WHERE Arrival_Date BETWEEN ... AND Modal_Price BETWEEN 5 AND 150000` filters down into Parquet row-group min/max statistics (`Arrival_Date`, `Modal_Price`, `State`, `Commodity`).
- Analytical endpoints project only the columns required by each chart/metric instead of `SELECT *`, allowing DuckDB to skip reading unused Parquet column chunks over GCS FUSE.

### C. Pre-Aggregated Warehouse Tables (`mandipulse.duckdb`)
- Common national/state/commodity views read directly from pre-aggregated DuckDB summary tables (`state_yearly_summary`, `commodity_monthly_summary`, `market_summary`, `price_distribution_bins`, `yearly_coverage`, `arrivals_monthly`, `msp_schedules`) totaling ~340.7k summary rows (`9.26 MB` currently; projected `~25–45 MB` at full 26-year scale) instead of scanning tens of millions of daily rows per page load.
- Raw Parquet scans are reserved for fine-grained drill-downs (`district`, `market`, `variety`, `grade`, anomaly detection, K-Means market features, and raw observation pagination).

### D. DuckDB Runtime Configuration & Caching
- `applyDuckDBRuntimePragmas()` sets:
  - `SET threads TO 4` (configurable via `MANDIPULSE_DUCKDB_THREADS`)
  - `SET preserve_insertion_order TO false` (reduces memory overhead on large aggregations)
  - `SET enable_object_cache TO true` (caches Parquet footers & metadata blocks across queries)
  - `SET memory_limit = '1536MB'` (configurable for Cloud Run container RAM sizing, e.g. `2GiB`/`4GiB`)
- `cachedQuery()` in `server/db.ts` provides bounded TTL in-memory caching (`MAX_CACHE_ENTRIES = 120`, 2–10 minute TTL) for expensive queries.
- `geoService.ts` simplifies `india_states.geojson` (`21.95 MB` -> `~120 KB`) once at startup/first request and caches it in memory.

### E. Partitioning Evaluation: Existing Yearly Files vs Hive/Sub-Partitioning
- **Current format (`mandi_daily_YYYY.parquet`)**:
  - **Strengths**: Clean year-level pruning via `resolveParquetFilesForRange()`, manageable file sizes (`125 KB`–`31 MB` early years; estimated `~40–70 MB` peak years), low Cloud Storage FUSE `readdir`/`stat` overhead (`26` objects total vs thousands of small files).
  - **Limitations**: Inside a peak year (`~4–5M` rows), filtering by a single `State` or `Commodity` still reads row groups for other states unless sorted/clustered.
  - **Recommendation**: Retain the 26 yearly `mandi_daily_YYYY.parquet` partitions for raw preservation (`agmarknet/raw/parquet/`), and optionally generate ZSTD-compressed, `(State, Commodity, Arrival_Date)`-sorted cleaned Parquet files (or Hive `year=YYYY/` partitions) under `agmarknet/cleaned/` when rebuilding the 75.96M warehouse—maximizing Parquet row-group min/max pruning per state/commodity without creating tiny-file FUSE latency.

---

## 4. IAM & Manual Google Cloud Configuration (Stage 7B Prerequisites)

1. **Create Bucket (Uniform Bucket-Level Access, Same Region as Cloud Run e.g. `asia-south1`)**:
   - Enables low-latency FUSE reads inside India/Asia and prevents public access (`--public-access-prevention`).
2. **Least-Privilege Service Accounts**:
   - **Migration/ETL Principal** (human operator or Cloud Build job): `roles/storage.objectAdmin` scoped strictly to `gs://mandipulse-data`.
   - **Cloud Run Runtime Service Account**: `roles/storage.objectViewer` scoped strictly to `gs://mandipulse-data` (read-only mount!).
3. **Cloud Storage FUSE Mount in Cloud Run**:
   - Mount `mandipulse-data` read-only at `/mnt/mandipulse-data`.
   - Set environment variables: `MANDIPULSE_DATA_ROOT=/mnt/mandipulse-data`, `GCS_BUCKET_NAME=mandipulse-data`.
   - Size Cloud Run instance memory (`>= 2 GiB`–`4 GiB`) so DuckDB (`1536MB` default limit), simplified GeoJSON cache, and Node heap fit comfortably alongside FUSE page cache.
