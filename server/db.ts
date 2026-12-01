import { DuckDBInstance, DuckDBConnection } from '@duckdb/node-api';
import fs from 'fs';
import {
  applyDuckDBRuntimePragmas,
  resolveParquetFilesForRange,
  resolveReadableDuckDBPath,
} from './config/storage.ts';

let instancePromise: Promise<DuckDBInstance> | null = null;

async function getInstance(): Promise<DuckDBInstance> {
  if (!instancePromise) {
    instancePromise = (async () => {
      const dbPath = resolveReadableDuckDBPath();
      if (!fs.existsSync(dbPath)) {
        throw new Error(
          `Analytical warehouse not found at ${dbPath}. Check MANDIPULSE_DATA_ROOT or run ETL pipeline (npx tsx server/etl/buildWarehouse.ts).`
        );
      }
      const inst = await DuckDBInstance.create(dbPath, { access_mode: 'READ_ONLY' });
      const initConn = await inst.connect();
      try {
        await applyDuckDBRuntimePragmas(initConn);
      } finally {
        initConn.disconnectSync();
      }
      return inst;
    })().catch((err) => {
      instancePromise = null;
      throw err;
    });
  }
  return instancePromise;
}

export async function closeDuckDB(): Promise<void> {
  if (!instancePromise) return;
  try {
    const inst = await instancePromise;
    inst.closeSync();
  } catch {
    // ignore cleanup errors on shutdown
  } finally {
    instancePromise = null;
  }
}

export async function queryDuckDB<T = Record<string, unknown>>(
  sql: string,
  params: Array<string | number | null> = []
): Promise<T[]> {
  const inst = await getInstance();
  const conn: DuckDBConnection = await inst.connect();
  try {
    let reader;
    if (params.length > 0) {
      const stmt = await conn.prepare(sql);
      params.forEach((val, idx) => {
        const pos = idx + 1;
        if (val === null || val === undefined) {
          stmt.bindNull(pos);
        } else if (typeof val === 'number') {
          if (Number.isInteger(val)) stmt.bindInteger(pos, val);
          else stmt.bindDouble(pos, val);
        } else {
          stmt.bindVarchar(pos, String(val));
        }
      });
      reader = await stmt.runAndReadAll();
    } else {
      reader = await conn.runAndReadAll(sql);
    }

    const rows = reader.getRowObjects() as Record<string, unknown>[];
    return rows.map((row) => normalizeDuckDBRow(row)) as T[];
  } finally {
    conn.disconnectSync();
  }
}

function normalizeDuckDBRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (typeof v === 'bigint') {
      out[k] = Number(v);
    } else if (v && typeof v === 'object' && 'days' in v && typeof (v as { days: unknown }).days === 'number') {
      const days = (v as { days: number }).days;
      const dt = new Date(days * 86400000);
      out[k] = dt.toISOString().slice(0, 10);
    } else {
      out[k] = v;
    }
  }
  return out;
}

// Simple TTL cache for expensive analytical aggregations
const queryCache = new Map<string, { expires: number; data: unknown }>();
const MAX_CACHE_ENTRIES = 120;

export async function cachedQuery<T>(
  cacheKey: string,
  ttlMs: number,
  fn: () => Promise<T>
): Promise<T> {
  const now = Date.now();
  const hit = queryCache.get(cacheKey);
  if (hit && hit.expires > now) {
    return hit.data as T;
  }
  const data = await fn();
  if (queryCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = queryCache.keys().next().value;
    if (oldestKey) queryCache.delete(oldestKey);
  }
  queryCache.set(cacheKey, { expires: now + ttlMs, data });
  return data;
}

export function getParquetGlobForRange(startDate?: string, endDate?: string): string[] {
  return resolveParquetFilesForRange(startDate, endDate);
}

export function canonStateSql(col = 'State'): string {
  return `(CASE TRIM(COALESCE(${col}, ''))
    WHEN 'Uttrakhand' THEN 'Uttarakhand'
    WHEN 'Uttaranchal' THEN 'Uttarakhand'
    WHEN 'Chattisgarh' THEN 'Chhattisgarh'
    WHEN 'Orissa' THEN 'Odisha'
    WHEN 'Pondicherry' THEN 'Puducherry'
    WHEN 'NCT of Delhi' THEN 'Delhi'
    WHEN 'Delhi' THEN 'Delhi'
    WHEN 'Andaman & Nicobar' THEN 'Andaman and Nicobar'
    WHEN 'Andaman and Nicobar Islands' THEN 'Andaman and Nicobar'
    WHEN 'Jammu & Kashmir' THEN 'Jammu and Kashmir'
    WHEN 'Dadra & Nagar Haveli' THEN 'Dadra and Nagar Haveli'
    WHEN 'Daman & Diu' THEN 'Daman and Diu'
    ELSE TRIM(COALESCE(${col}, 'Unknown'))
  END)`;
}

export function canonCommoditySql(col = 'Commodity'): string {
  return `(CASE TRIM(REGEXP_REPLACE(COALESCE(${col}, ''), '\\s+', ' ', 'g'))
    WHEN 'Bengal Gram(Gram)(Whole)' THEN 'Bengal Gram (Gram)(Whole)'
    WHEN 'Green Chilli' THEN 'Green Chili'
    WHEN 'Paddy(Dhan)(Common)' THEN 'Paddy (Dhan)(Common)'
    WHEN 'Paddy(Dhan)(Basmati)' THEN 'Paddy (Dhan)(Basmati)'
    WHEN 'Arhar (Tur/Red Gram)(Whole)' THEN 'Arhar (Tur/Red Gram)(Whole)'
    WHEN 'Soyabean' THEN 'Soybean'
    WHEN 'Soyabeen' THEN 'Soybean'
    ELSE TRIM(REGEXP_REPLACE(COALESCE(${col}, 'Unknown'), '\\s+', ' ', 'g'))
  END)`;
}
