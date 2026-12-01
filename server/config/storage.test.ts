import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  getDataRoot,
  getStorageMode,
  resolveDatasetFile,
  resolveDuckDBPath,
  resolveGeoJsonPath,
  resolveParquetDir,
  resolveParquetFilesForRange,
  resolveReadableDuckDBPath,
} from './storage.ts';

test('local data root resolves ./data by default in local mode', () => {
  const prevRoot = process.env.MANDIPULSE_DATA_ROOT;
  delete process.env.MANDIPULSE_DATA_ROOT;
  try {
    assert.equal(getDataRoot(), path.resolve('./data'));
    assert.equal(getStorageMode(), 'local');
    assert.equal(resolveDuckDBPath(), path.resolve('./data/processed/mandipulse.duckdb'));
    assert.equal(resolveParquetDir(), path.resolve('./data/raw/parquet'));
    assert.equal(resolveGeoJsonPath(), path.resolve('./data/raw/geo/india_states.geojson'));
  } finally {
    if (prevRoot !== undefined) process.env.MANDIPULSE_DATA_ROOT = prevRoot;
  }
});

test('GCS FUSE layout resolves bucket directories and stages DuckDB copy to local cache', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-gcs-root-'));
  const tmpCache = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-db-cache-'));
  const prevRoot = process.env.MANDIPULSE_DATA_ROOT;
  const prevCache = process.env.MANDIPULSE_LOCAL_DB_CACHE_DIR;

  try {
    fs.mkdirSync(path.join(tmpRoot, 'agmarknet/cleaned'), { recursive: true });
    fs.mkdirSync(path.join(tmpRoot, 'agmarknet/raw/parquet'), { recursive: true });
    fs.mkdirSync(path.join(tmpRoot, 'msp'), { recursive: true });
    fs.mkdirSync(path.join(tmpRoot, 'arrivals'), { recursive: true });
    fs.mkdirSync(path.join(tmpRoot, 'metadata/geo'), { recursive: true });

    const remoteDb = path.join(tmpRoot, 'agmarknet/cleaned/mandipulse.duckdb');
    fs.writeFileSync(remoteDb, 'mock-duckdb-bytes');
    fs.writeFileSync(path.join(tmpRoot, 'agmarknet/raw/parquet/mandi_daily_2025.parquet'), 'pq25');
    fs.writeFileSync(path.join(tmpRoot, 'agmarknet/raw/parquet/mandi_daily_2026.parquet'), 'pq26');
    fs.writeFileSync(path.join(tmpRoot, 'msp/msp.csv.gz'), 'msp');
    fs.writeFileSync(path.join(tmpRoot, 'arrivals/state_monthly.csv.gz'), 'arr');
    fs.writeFileSync(path.join(tmpRoot, 'metadata/geo/india_states.geojson'), '{}');

    process.env.MANDIPULSE_DATA_ROOT = tmpRoot;
    process.env.MANDIPULSE_LOCAL_DB_CACHE_DIR = tmpCache;

    assert.equal(getStorageMode(), 'gcs_fuse');
    assert.equal(resolveDuckDBPath(), remoteDb);
    assert.equal(resolveDatasetFile('msp'), path.join(tmpRoot, 'msp/msp.csv.gz'));
    assert.equal(resolveDatasetFile('arrivals'), path.join(tmpRoot, 'arrivals/state_monthly.csv.gz'));
    assert.equal(resolveGeoJsonPath(), path.join(tmpRoot, 'metadata/geo/india_states.geojson'));

    const pruned = resolveParquetFilesForRange('2025-01-01', '2025-12-31');
    assert.deepEqual(pruned, [path.join(tmpRoot, 'agmarknet/raw/parquet/mandi_daily_2025.parquet')]);

    const stagedDb = resolveReadableDuckDBPath();
    assert.equal(stagedDb, path.join(tmpCache, 'mandipulse.duckdb'));
    assert.equal(fs.readFileSync(stagedDb, 'utf8'), 'mock-duckdb-bytes');
  } finally {
    if (prevRoot === undefined) delete process.env.MANDIPULSE_DATA_ROOT;
    else process.env.MANDIPULSE_DATA_ROOT = prevRoot;
    if (prevCache === undefined) delete process.env.MANDIPULSE_LOCAL_DB_CACHE_DIR;
    else process.env.MANDIPULSE_LOCAL_DB_CACHE_DIR = prevCache;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    fs.rmSync(tmpCache, { recursive: true, force: true });
  }
});
