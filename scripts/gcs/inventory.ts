import { DuckDBInstance } from '@duckdb/node-api';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export interface ColumnSchema {
  name: string;
  type: string;
}

export interface ParquetIntegrityAudit {
  year: number | null;
  readable: boolean;
  rowCount: number;
  cleanedRowCount: number;
  invalidPriceCount: number;
  outlierCount: number;
  duplicateKeyCount: number;
  minDate: string | null;
  maxDate: string | null;
  nullCounts: Record<string, number>;
  error?: string;
}

export interface DatasetManifestEntry {
  fileName: string;
  sourcePath: string;
  destinationObjectPath: string;
  fileFormat: string;
  datasetType: 'agmarknet_parquet' | 'duckdb_warehouse' | 'agmarknet_support' | 'msp' | 'arrivals' | 'crop_calendar' | 'metadata_geo' | 'metadata_attribution';
  fileSizeBytes: number;
  fileSizeHuman: string;
  sha256: string;
  yearCoverage: string;
  rowCount: number | null;
  columnNames: string[];
  schema: ColumnSchema[];
  integrity?: ParquetIntegrityAudit;
}

export interface DatasetManifest {
  generatedAt: string;
  bucketName: string;
  dataRoot: string;
  summary: {
    totalFilesOnDisk: number;
    totalBytesOnDisk: number;
    totalSizeHuman: string;
    parquetFilesPresent: number;
    parquetBytesOnDisk: number;
    parquetTotalRows: number;
    parquetCleanedRows: number;
    expectedYears: number[];
    presentYears: number[];
    missingYears: number[];
    missingPartitionFiles: string[];
    schemaConsistentAcrossParquet: boolean;
    schemaInconsistencies: string[];
    corruptedFiles: string[];
    emptyFiles: string[];
  };
  duckdbTables: Array<{ table: string; rowCount: number }>;
  entries: DatasetManifestEntry[];
}

const DATA_ROOT = path.resolve(process.env.MANDIPULSE_DATA_ROOT || './data');
const OUT_PATH = path.resolve('data-manifests/dataset-manifest.json');
const EXPECTED_YEARS = Array.from({ length: 26 }, (_, i) => 2001 + i);

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let val = bytes / 1024;
  let u = 0;
  while (val >= 1024 && u < units.length - 1) {
    val /= 1024;
    u++;
  }
  return `${val.toFixed(2)} ${units[u]}`;
}

function sha256File(absPath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(absPath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full));
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out.sort();
}

function mapDestination(relPath: string): {
  destinationObjectPath: string;
  datasetType: DatasetManifestEntry['datasetType'];
} {
  const norm = relPath.replace(/\\/g, '/');
  const base = path.basename(norm);

  if (norm.startsWith('raw/parquet/')) {
    return {
      destinationObjectPath: `agmarknet/raw/parquet/${base}`,
      datasetType: 'agmarknet_parquet',
    };
  }
  if (norm === 'processed/mandipulse.duckdb') {
    return {
      destinationObjectPath: `agmarknet/cleaned/${base}`,
      datasetType: 'duckdb_warehouse',
    };
  }
  if (norm === 'raw/agmarknet/state_monthly.csv.gz') {
    return {
      destinationObjectPath: `arrivals/${base}`,
      datasetType: 'arrivals',
    };
  }
  if (norm.startsWith('raw/agmarknet/')) {
    return {
      destinationObjectPath: `agmarknet/raw/reference/${base}`,
      datasetType: 'agmarknet_support',
    };
  }
  if (norm === 'raw/upag/msp.csv.gz') {
    return {
      destinationObjectPath: `msp/${base}`,
      datasetType: 'msp',
    };
  }
  if (norm === 'raw/upag/crop_calendar.csv.gz') {
    return {
      destinationObjectPath: `crop-calendars/${base}`,
      datasetType: 'crop_calendar',
    };
  }
  if (norm.startsWith('raw/upag/')) {
    return {
      destinationObjectPath: `msp/supporting/${base}`,
      datasetType: 'msp',
    };
  }
  if (norm.startsWith('raw/geo/')) {
    return {
      destinationObjectPath: `metadata/geo/${base}`,
      datasetType: 'metadata_geo',
    };
  }
  if (norm.startsWith('raw/attribution/')) {
    return {
      destinationObjectPath: `metadata/attribution/${base}`,
      datasetType: 'metadata_attribution',
    };
  }
  return {
    destinationObjectPath: `metadata/other/${norm}`,
    datasetType: 'metadata_attribution',
  };
}

function detectFormat(fileName: string): string {
  if (fileName.endsWith('.parquet')) return 'parquet';
  if (fileName.endsWith('.duckdb')) return 'duckdb';
  if (fileName.endsWith('.csv.gz')) return 'csv.gz';
  if (fileName.endsWith('.csv')) return 'csv';
  if (fileName.endsWith('.geojson')) return 'geojson';
  if (fileName.endsWith('.md')) return 'markdown';
  return 'text';
}

function toNum(v: unknown): number {
  if (typeof v === 'bigint') return Number(v);
  return Number(v ?? 0);
}

function formatDuckVal(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'object' && 'days' in v && typeof (v as { days: unknown }).days === 'number') {
    return new Date((v as { days: number }).days * 86400000).toISOString().slice(0, 10);
  }
  return String(v);
}

async function main() {
  if (!fs.existsSync(DATA_ROOT)) {
    throw new Error(`Data root not found: ${DATA_ROOT}`);
  }

  // Open an in-memory DuckDB connection for completely read-only file inspection
  const memInst = await DuckDBInstance.create(':memory:');
  const conn = await memInst.connect();

  const files = walkFiles(DATA_ROOT);
  const entries: DatasetManifestEntry[] = [];
  const presentYears: number[] = [];
  const corruptedFiles: string[] = [];
  const emptyFiles: string[] = [];
  const parquetSignatures = new Map<string, string[]>();

  for (const absPath of files) {
    const relFromData = path.relative(DATA_ROOT, absPath).replace(/\\/g, '/');
    const relFromRepo = path.relative(process.cwd(), absPath).replace(/\\/g, '/');
    const stat = fs.statSync(absPath);
    if (stat.size === 0) {
      emptyFiles.push(relFromRepo);
    }
    const sha256 = await sha256File(absPath);
    const fileName = path.basename(absPath);
    const fileFormat = detectFormat(fileName);
    const { destinationObjectPath, datasetType } = mapDestination(relFromData);

    let rowCount: number | null = null;
    let schema: ColumnSchema[] = [];
    let yearCoverage = 'N/A';
    let integrity: ParquetIntegrityAudit | undefined;

    const escapedPath = absPath.replace(/'/g, "''");

    if (fileFormat === 'parquet') {
      const yearMatch = fileName.match(/mandi_daily_(\d{4})\.parquet$/);
      const yr = yearMatch ? Number(yearMatch[1]) : null;
      if (yr) presentYears.push(yr);

      try {
        const descRows = (
          await conn.runAndReadAll(`DESCRIBE SELECT * FROM read_parquet('${escapedPath}')`)
        ).getRowObjects() as Array<Record<string, unknown>>;

        schema = descRows.map((r) => ({
          name: String(r.column_name),
          type: String(r.column_type),
        }));

        const sig = schema.map((s) => `${s.name}:${s.type}`).join('|');
        const list = parquetSignatures.get(sig) ?? [];
        list.push(fileName);
        parquetSignatures.set(sig, list);

        const statsRow = (
          await conn.runAndReadAll(`
            SELECT
              COUNT(*)::BIGINT AS total_rows,
              COUNT(*) FILTER (
                WHERE Modal_Price IS NOT NULL
                  AND Modal_Price BETWEEN 5 AND 150000
                  AND (Min_Price IS NULL OR Min_Price >= 0)
                  AND (Max_Price IS NULL OR Max_Price >= 0)
                  AND (Min_Price IS NULL OR Max_Price IS NULL OR Min_Price <= Max_Price)
                  AND Arrival_Date BETWEEN DATE '2001-01-01' AND DATE '2026-12-31'
              )::BIGINT AS cleaned_rows,
              COUNT(*) FILTER (
                WHERE Modal_Price IS NULL OR Modal_Price <= 0 OR Min_Price < 0 OR Max_Price < 0
                  OR (Min_Price IS NOT NULL AND Max_Price IS NOT NULL AND Min_Price > Max_Price)
              )::BIGINT AS invalid_prices,
              COUNT(*) FILTER (
                WHERE Modal_Price > 150000 OR (Modal_Price > 0 AND Modal_Price < 5)
              )::BIGINT AS outliers,
              MIN(Arrival_Date) AS min_date,
              MAX(Arrival_Date) AS max_date,
              COUNT(*) FILTER (WHERE State IS NULL OR TRIM(State) = '')::BIGINT AS n_state,
              COUNT(*) FILTER (WHERE District IS NULL OR TRIM(District) = '')::BIGINT AS n_district,
              COUNT(*) FILTER (WHERE Market IS NULL OR TRIM(Market) = '')::BIGINT AS n_market,
              COUNT(*) FILTER (WHERE Commodity IS NULL OR TRIM(Commodity) = '')::BIGINT AS n_commodity,
              COUNT(*) FILTER (WHERE Variety IS NULL OR TRIM(Variety) = '')::BIGINT AS n_variety,
              COUNT(*) FILTER (WHERE Grade IS NULL OR TRIM(Grade) = '')::BIGINT AS n_grade,
              COUNT(*) FILTER (WHERE Arrival_Date IS NULL)::BIGINT AS n_date,
              COUNT(*) FILTER (WHERE Min_Price IS NULL)::BIGINT AS n_min_price,
              COUNT(*) FILTER (WHERE Max_Price IS NULL)::BIGINT AS n_max_price,
              COUNT(*) FILTER (WHERE Modal_Price IS NULL)::BIGINT AS n_modal_price,
              COUNT(*) FILTER (WHERE Commodity_Code IS NULL)::BIGINT AS n_commodity_code
            FROM read_parquet('${escapedPath}')
          `)
        ).getRowObjects()[0] as Record<string, unknown>;

        const dupRow = (
          await conn.runAndReadAll(`
            SELECT COALESCE(SUM(cnt - 1), 0)::BIGINT AS dup_count
            FROM (
              SELECT COUNT(*) AS cnt
              FROM read_parquet('${escapedPath}')
              GROUP BY State, District, Market, Commodity, Variety, Grade, Arrival_Date
              HAVING COUNT(*) > 1
            )
          `)
        ).getRowObjects()[0] as Record<string, unknown>;

        rowCount = toNum(statsRow.total_rows);
        const minDate = formatDuckVal(statsRow.min_date);
        const maxDate = formatDuckVal(statsRow.max_date);
        yearCoverage = minDate && maxDate ? `${minDate} to ${maxDate}` : String(yr ?? 'Unknown');

        integrity = {
          year: yr,
          readable: true,
          rowCount,
          cleanedRowCount: toNum(statsRow.cleaned_rows),
          invalidPriceCount: toNum(statsRow.invalid_prices),
          outlierCount: toNum(statsRow.outliers),
          duplicateKeyCount: toNum(dupRow.dup_count),
          minDate,
          maxDate,
          nullCounts: {
            State: toNum(statsRow.n_state),
            District: toNum(statsRow.n_district),
            Market: toNum(statsRow.n_market),
            Commodity: toNum(statsRow.n_commodity),
            Variety: toNum(statsRow.n_variety),
            Grade: toNum(statsRow.n_grade),
            Arrival_Date: toNum(statsRow.n_date),
            Min_Price: toNum(statsRow.n_min_price),
            Max_Price: toNum(statsRow.n_max_price),
            Modal_Price: toNum(statsRow.n_modal_price),
            Commodity_Code: toNum(statsRow.n_commodity_code),
          },
        };
      } catch (err) {
        corruptedFiles.push(relFromRepo);
        integrity = {
          year: yr,
          readable: false,
          rowCount: 0,
          cleanedRowCount: 0,
          invalidPriceCount: 0,
          outlierCount: 0,
          duplicateKeyCount: 0,
          minDate: null,
          maxDate: null,
          nullCounts: {},
          error: (err as Error).message,
        };
      }
    } else if (fileFormat === 'csv' || fileFormat === 'csv.gz') {
      try {
        const readExpr =
          fileName === 'state_monthly.csv.gz'
            ? `read_csv('${escapedPath}', quote='"', header=true, auto_detect=true)`
            : `read_csv_auto('${escapedPath}')`;
        const descRows = (await conn.runAndReadAll(`DESCRIBE SELECT * FROM ${readExpr}`)).getRowObjects() as Array<
          Record<string, unknown>
        >;
        schema = descRows.map((r) => ({
          name: String(r.column_name),
          type: String(r.column_type),
        }));
        const cntRow = (await conn.runAndReadAll(`SELECT COUNT(*)::BIGINT AS c FROM ${readExpr}`)).getRowObjects()[0] as Record<
          string,
          unknown
        >;
        rowCount = toNum(cntRow.c);

        if (fileName === 'state_monthly.csv.gz') {
          const span = (
            await conn.runAndReadAll(`SELECT MIN(month) AS mn, MAX(month) AS mx FROM ${readExpr}`)
          ).getRowObjects()[0] as Record<string, unknown>;
          yearCoverage = `${span.mn} to ${span.mx}`;
        } else if (fileName === 'msp.csv.gz') {
          const span = (
            await conn.runAndReadAll(`SELECT MIN(Year) AS mn, MAX(Year) AS mx FROM ${readExpr}`)
          ).getRowObjects()[0] as Record<string, unknown>;
          yearCoverage = `${span.mn} to ${span.mx}`;
        } else if (fileName === 'apy_state.csv.gz') {
          const span = (
            await conn.runAndReadAll(`SELECT MIN("Crop Year") AS mn, MAX("Crop Year") AS mx FROM ${readExpr}`)
          ).getRowObjects()[0] as Record<string, unknown>;
          yearCoverage = `${span.mn} to ${span.mx}`;
        } else if (fileName === 'fci_procurement.csv.gz') {
          const span = (
            await conn.runAndReadAll(`SELECT MIN(years) AS mn, MAX(years) AS mx FROM ${readExpr}`)
          ).getRowObjects()[0] as Record<string, unknown>;
          yearCoverage = `${span.mn} to ${span.mx}`;
        } else if (fileName === 'crop_calendar.csv.gz') {
          yearCoverage = 'Pan-India seasonal crop cycles';
        } else {
          yearCoverage = 'Reference lookup';
        }
      } catch (err) {
        corruptedFiles.push(relFromRepo);
        yearCoverage = `Inspect failed: ${(err as Error).message}`;
      }
    } else if (fileFormat === 'geojson') {
      const geo = JSON.parse(fs.readFileSync(absPath, 'utf8')) as { features?: Array<{ properties?: Record<string, unknown> }> };
      rowCount = geo.features?.length ?? 0;
      const sampleProps = Object.keys(geo.features?.[0]?.properties ?? {});
      schema = sampleProps.map((p) => ({ name: p, type: 'JSON_PROPERTY' }));
      yearCoverage = 'India State Boundaries (36 features)';
    } else if (fileFormat === 'duckdb') {
      yearCoverage = 'Aggregated 2001–2026 (from 11 available Parquet partitions)';
    } else {
      const lines = stat.size > 0 ? fs.readFileSync(absPath, 'utf8').split(/\r?\n/).length : 0;
      rowCount = lines;
      yearCoverage = 'Documentation / License';
    }

    entries.push({
      fileName,
      sourcePath: relFromRepo,
      destinationObjectPath,
      fileFormat,
      datasetType,
      fileSizeBytes: stat.size,
      fileSizeHuman: formatBytes(stat.size),
      sha256,
      yearCoverage,
      rowCount,
      columnNames: schema.map((s) => s.name),
      schema,
      ...(integrity ? { integrity } : {}),
    });
  }

  // Inspect existing DuckDB warehouse in strict READ_ONLY mode (never modifying it)
  const duckdbPath = path.join(DATA_ROOT, 'processed/mandipulse.duckdb');
  const duckdbTables: Array<{ table: string; rowCount: number }> = [];
  if (fs.existsSync(duckdbPath)) {
    const roInst = await DuckDBInstance.create(duckdbPath, { access_mode: 'READ_ONLY' });
    const roConn = await roInst.connect();
    const tbls = (
      await roConn.runAndReadAll(
        `SELECT table_name FROM information_schema.tables WHERE table_schema = 'main' ORDER BY table_name`
      )
    ).getRowObjects() as Array<{ table_name: string }>;
    for (const t of tbls) {
      const c = (
        await roConn.runAndReadAll(`SELECT COUNT(*)::BIGINT AS n FROM "${t.table_name}"`)
      ).getRowObjects()[0] as { n: bigint };
      duckdbTables.push({ table: t.table_name, rowCount: Number(c.n) });
    }
    const dbEntry = entries.find((e) => e.fileFormat === 'duckdb');
    if (dbEntry) {
      dbEntry.rowCount = duckdbTables.reduce((s, x) => s + x.rowCount, 0);
      dbEntry.columnNames = duckdbTables.map((t) => t.table);
      dbEntry.schema = duckdbTables.map((t) => ({ name: t.table, type: `TABLE (${t.rowCount} rows)` }));
    }
    roConn.disconnectSync();
  }

  const sortedPresentYears = [...presentYears].sort((a, b) => a - b);
  const missingYears = EXPECTED_YEARS.filter((y) => !sortedPresentYears.includes(y));
  const missingPartitionFiles = missingYears.map((y) => `data/raw/parquet/mandi_daily_${y}.parquet`);

  const parquetEntries = entries.filter((e) => e.fileFormat === 'parquet');
  const totalBytesOnDisk = entries.reduce((s, e) => s + e.fileSizeBytes, 0);
  const parquetBytesOnDisk = parquetEntries.reduce((s, e) => s + e.fileSizeBytes, 0);
  const parquetTotalRows = parquetEntries.reduce((s, e) => s + (e.rowCount ?? 0), 0);
  const parquetCleanedRows = parquetEntries.reduce((s, e) => s + (e.integrity?.cleanedRowCount ?? 0), 0);

  const schemaInconsistencies: string[] = [];
  if (parquetSignatures.size > 1) {
    for (const [sig, fls] of parquetSignatures.entries()) {
      schemaInconsistencies.push(`${fls.join(', ')} => ${sig}`);
    }
  }

  const manifest: DatasetManifest = {
    generatedAt: new Date().toISOString(),
    bucketName: 'mandipulse-data',
    dataRoot: path.relative(process.cwd(), DATA_ROOT) || './data',
    summary: {
      totalFilesOnDisk: entries.length,
      totalBytesOnDisk,
      totalSizeHuman: formatBytes(totalBytesOnDisk),
      parquetFilesPresent: parquetEntries.length,
      parquetBytesOnDisk,
      parquetTotalRows,
      parquetCleanedRows,
      expectedYears: EXPECTED_YEARS,
      presentYears: sortedPresentYears,
      missingYears,
      missingPartitionFiles,
      schemaConsistentAcrossParquet: parquetSignatures.size <= 1,
      schemaInconsistencies,
      corruptedFiles,
      emptyFiles,
    },
    duckdbTables,
    entries,
  };

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, JSON.stringify(manifest, null, 2));
  console.log('Generated dataset manifest at', OUT_PATH);
  console.log('Summary:', JSON.stringify(manifest.summary, null, 2));
  console.log('DuckDB tables:', JSON.stringify(manifest.duckdbTables));
}

main().catch((err) => {
  console.error('Inventory failed:', err);
  process.exit(1);
});
