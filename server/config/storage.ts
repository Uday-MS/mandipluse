import fs from 'fs';
import os from 'os';
import path from 'path';
import type { DuckDBConnection } from '@duckdb/node-api';

export type StorageMode = 'local' | 'gcs_fuse';

export type SupportingDatasetKey =
  | 'msp'
  | 'arrivals'
  | 'crop_calendar'
  | 'market_directory'
  | 'commodities'
  | 'commodity_groups'
  | 'apy_state'
  | 'fci_procurement'
  | 'state_crosswalk'
  | 'commodity_crosswalk'
  | 'bolbhav_mandis';

const SUPPORTING_CANDIDATES: Record<SupportingDatasetKey, string[]> = {
  msp: ['raw/upag/msp.csv.gz', 'msp/msp.csv.gz'],
  arrivals: ['raw/agmarknet/state_monthly.csv.gz', 'arrivals/state_monthly.csv.gz'],
  crop_calendar: ['raw/upag/crop_calendar.csv.gz', 'crop-calendars/crop_calendar.csv.gz'],
  market_directory: ['raw/agmarknet/market_directory.csv.gz', 'agmarknet/raw/reference/market_directory.csv.gz'],
  commodities: ['raw/agmarknet/commodities.csv.gz', 'agmarknet/raw/reference/commodities.csv.gz'],
  commodity_groups: ['raw/agmarknet/commodity_groups.csv.gz', 'agmarknet/raw/reference/commodity_groups.csv.gz'],
  apy_state: ['raw/upag/apy_state.csv.gz', 'msp/supporting/apy_state.csv.gz'],
  fci_procurement: ['raw/upag/fci_procurement.csv.gz', 'msp/supporting/fci_procurement.csv.gz'],
  state_crosswalk: ['raw/agmarknet/state_crosswalk.csv', 'agmarknet/raw/reference/state_crosswalk.csv'],
  commodity_crosswalk: ['raw/agmarknet/commodity_crosswalk.csv', 'agmarknet/raw/reference/commodity_crosswalk.csv'],
  bolbhav_mandis: ['raw/geo/bolbhav_mandis.csv', 'metadata/geo/bolbhav_mandis.csv'],
};

export const DUCKDB_RUNTIME_CONFIG = {
  threads: Number(process.env.MANDIPULSE_DUCKDB_THREADS || 4),
  memoryLimit: process.env.MANDIPULSE_DUCKDB_MEMORY_LIMIT || '1536MB',
  enableObjectCache: process.env.MANDIPULSE_DUCKDB_OBJECT_CACHE !== 'false',
  preserveInsertionOrder: false,
};

export function getDataRoot(): string {
  return path.resolve(process.env.MANDIPULSE_DATA_ROOT || './data');
}

function firstExistingPath(relativeCandidates: string[]): string {
  const root = getDataRoot();
  for (const rel of relativeCandidates) {
    const abs = path.join(root, rel);
    if (fs.existsSync(abs)) {
      return abs;
    }
  }
  return path.join(root, relativeCandidates[0]);
}

export function getStorageMode(): StorageMode {
  const root = getDataRoot();
  if (
    root.startsWith('/mnt/') ||
    fs.existsSync(path.join(root, 'agmarknet/cleaned/mandipulse.duckdb')) ||
    fs.existsSync(path.join(root, 'agmarknet/raw/parquet'))
  ) {
    return 'gcs_fuse';
  }
  return 'local';
}

export function resolveDuckDBPath(): string {
  return firstExistingPath([
    'processed/mandipulse.duckdb',
    'agmarknet/cleaned/mandipulse.duckdb',
  ]);
}

export function resolveParquetDir(): string {
  return firstExistingPath([
    'raw/parquet',
    'agmarknet/raw/parquet',
  ]);
}

export function resolveParquetFilesForRange(startDate?: string, endDate?: string): string[] {
  const parquetDir = resolveParquetDir();
  if (!fs.existsSync(parquetDir)) return [];

  const startYr = startDate ? Math.max(2001, Math.min(2026, Number(startDate.slice(0, 4)) || 2001)) : 2001;
  const endYr = endDate ? Math.max(2001, Math.min(2026, Number(endDate.slice(0, 4)) || 2026)) : 2026;
  const lo = Math.min(startYr, endYr);
  const hi = Math.max(startYr, endYr);

  const files: string[] = [];
  for (let yr = lo; yr <= hi; yr++) {
    const p = path.join(parquetDir, `mandi_daily_${yr}.parquet`);
    if (fs.existsSync(p)) files.push(p);
  }
  return files;
}

export function resolveRecentParquetFiles(): string[] {
  const recent = resolveParquetFilesForRange('2024-01-01', '2026-12-31');
  if (recent.length > 0) return recent;

  const parquetDir = resolveParquetDir();
  if (!fs.existsSync(parquetDir)) return [];
  const available = fs
    .readdirSync(parquetDir)
    .filter((f) => /^mandi_daily_\d{4}\.parquet$/.test(f))
    .sort()
    .map((f) => path.join(parquetDir, f));
  return available.length > 0 ? [available[available.length - 1]] : [];
}

export function resolveGeoJsonPath(): string {
  return firstExistingPath([
    'raw/geo/india_states.geojson',
    'metadata/geo/india_states.geojson',
  ]);
}

export function resolveDatasetFile(key: SupportingDatasetKey): string {
  return firstExistingPath(SUPPORTING_CANDIDATES[key]);
}

export function resolveReadableDuckDBPath(): string {
  const sourceDbPath = resolveDuckDBPath();
  if (getStorageMode() !== 'gcs_fuse' || !fs.existsSync(sourceDbPath)) {
    return sourceDbPath;
  }

  // Stage the small analytical DuckDB file into container-local storage so concurrent
  // read-only connections never open long-lived DuckDB file handles over GCS FUSE.
  const cacheDir = path.resolve(
    process.env.MANDIPULSE_LOCAL_DB_CACHE_DIR || path.join(os.tmpdir(), 'mandipulse-cache')
  );
  fs.mkdirSync(cacheDir, { recursive: true });
  const localDbPath = path.join(cacheDir, 'mandipulse.duckdb');
  const srcStat = fs.statSync(sourceDbPath);

  if (fs.existsSync(localDbPath)) {
    const dstStat = fs.statSync(localDbPath);
    if (dstStat.size === srcStat.size && dstStat.mtimeMs >= srcStat.mtimeMs) {
      return localDbPath;
    }
  }

  const tmpCopy = `${localDbPath}.${process.pid}.tmp`;
  fs.copyFileSync(sourceDbPath, tmpCopy);
  fs.renameSync(tmpCopy, localDbPath);
  return localDbPath;
}

export async function applyDuckDBRuntimePragmas(conn: DuckDBConnection): Promise<void> {
  const safeThreads = Math.max(1, Math.min(16, Math.floor(DUCKDB_RUNTIME_CONFIG.threads)));
  await conn.run(`SET threads TO ${safeThreads};`);
  await conn.run(`SET preserve_insertion_order TO ${DUCKDB_RUNTIME_CONFIG.preserveInsertionOrder};`);
  await conn.run(`SET enable_object_cache TO ${DUCKDB_RUNTIME_CONFIG.enableObjectCache};`);
  if (/^\d+(MB|GB|KB)$/i.test(DUCKDB_RUNTIME_CONFIG.memoryLimit)) {
    await conn.run(`SET memory_limit = '${DUCKDB_RUNTIME_CONFIG.memoryLimit}';`);
  }
}
