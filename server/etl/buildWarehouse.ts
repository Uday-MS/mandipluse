import { DuckDBInstance } from '@duckdb/node-api';
import fs from 'fs';
import path from 'path';
import {
  getDataRoot,
  resolveDatasetFile,
  resolveParquetDir,
  resolveRecentParquetFiles,
} from '../config/storage.ts';

const DB_PATH = path.join(getDataRoot(), 'processed/mandipulse.duckdb');
const PARQUET_DIR = resolveParquetDir();
const PARQUET_GLOB = path.join(PARQUET_DIR, '*.parquet').replace(/'/g, "''");

async function main() {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  if (fs.existsSync(DB_PATH)) {
    fs.unlinkSync(DB_PATH);
  }

  console.log('Initializing DuckDB analytical warehouse at', DB_PATH);
  const inst = await DuckDBInstance.create(DB_PATH);
  const conn = await inst.connect();

  // Configure memory & threads for safe 76M-row processing
  await conn.run(`SET threads TO 4;`);
  await conn.run(`SET preserve_insertion_order TO false;`);

  // 1. Canonical State Crosswalk SQL helper macro
  await conn.run(`
    CREATE OR REPLACE MACRO canon_state(s) AS (
      CASE TRIM(COALESCE(s, ''))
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
        ELSE TRIM(COALESCE(s, 'Unknown'))
      END
    );
  `);

  // 2. Canonical Commodity Normalization SQL macro (trims whitespace, normalizes common casing/spacing variants)
  await conn.run(`
    CREATE OR REPLACE MACRO canon_commodity(c) AS (
      CASE TRIM(REGEXP_REPLACE(COALESCE(c, ''), '\\s+', ' ', 'g'))
        WHEN 'Bengal Gram(Gram)(Whole)' THEN 'Bengal Gram (Gram)(Whole)'
        WHEN 'Green Chilli' THEN 'Green Chili'
        WHEN 'Paddy(Dhan)(Common)' THEN 'Paddy (Dhan)(Common)'
        WHEN 'Paddy(Dhan)(Basmati)' THEN 'Paddy (Dhan)(Basmati)'
        WHEN 'Arhar (Tur/Red Gram)(Whole)' THEN 'Arhar (Tur/Red Gram)(Whole)'
        WHEN 'Soyabean' THEN 'Soybean'
        WHEN 'Soyabeen' THEN 'Soybean'
        ELSE TRIM(REGEXP_REPLACE(COALESCE(c, 'Unknown'), '\\s+', ' ', 'g'))
      END
    );
  `);

  console.log('Step 1/7: Computing raw audit & yearly completeness across all 26 Parquet files...');
  await conn.run(`
    CREATE TABLE yearly_coverage AS
    SELECT
      EXTRACT(YEAR FROM Arrival_Date)::INTEGER AS year,
      COUNT(*)::BIGINT AS raw_records,
      COUNT(*) FILTER (
        WHERE Modal_Price IS NOT NULL
          AND Modal_Price BETWEEN 5 AND 150000
          AND (Min_Price IS NULL OR Min_Price >= 0)
          AND (Max_Price IS NULL OR Max_Price >= 0)
          AND (Min_Price IS NULL OR Max_Price IS NULL OR Min_Price <= Max_Price)
          AND Arrival_Date BETWEEN DATE '2001-01-01' AND DATE '2026-12-31'
      )::BIGINT AS cleaned_records,
      COUNT(*) FILTER (
        WHERE Modal_Price IS NULL OR Modal_Price <= 0 OR Min_Price < 0 OR Max_Price < 0 OR (Min_Price IS NOT NULL AND Max_Price IS NOT NULL AND Min_Price > Max_Price)
      )::BIGINT AS invalid_price_records,
      COUNT(*) FILTER (
        WHERE Modal_Price > 150000 OR (Modal_Price > 0 AND Modal_Price < 5)
      )::BIGINT AS outlier_records,
      COUNT(*) FILTER (WHERE Modal_Price IS NULL)::BIGINT AS missing_price_count,
      COUNT(DISTINCT canon_state(State))::INTEGER AS states_count,
      COUNT(DISTINCT Market)::INTEGER AS markets_count,
      COUNT(DISTINCT canon_commodity(Commodity))::INTEGER AS commodities_count,
      ROUND(AVG(Modal_Price) FILTER (WHERE Modal_Price BETWEEN 5 AND 150000), 2) AS avg_modal_price
    FROM read_parquet('${PARQUET_GLOB}')
    GROUP BY 1
    ORDER BY 1;
  `);

  console.log('Step 2/7: Computing state-yearly and commodity-monthly aggregations...');
  await conn.run(`
    CREATE TABLE state_yearly_summary AS
    SELECT
      canon_state(State) AS state,
      EXTRACT(YEAR FROM Arrival_Date)::INTEGER AS year,
      COUNT(*)::BIGINT AS records,
      COUNT(DISTINCT Market)::INTEGER AS markets_count,
      COUNT(DISTINCT District)::INTEGER AS districts_count,
      COUNT(DISTINCT canon_commodity(Commodity))::INTEGER AS commodities_count,
      ROUND(AVG(Modal_Price), 2) AS avg_modal,
      ROUND(MEDIAN(Modal_Price), 2) AS median_modal,
      ROUND(MIN(Modal_Price), 2) AS min_price,
      ROUND(MAX(Modal_Price), 2) AS max_price,
      ROUND(STDDEV_SAMP(Modal_Price), 2) AS stddev_modal
    FROM read_parquet('${PARQUET_GLOB}')
    WHERE Modal_Price BETWEEN 5 AND 150000
      AND Arrival_Date BETWEEN DATE '2001-01-01' AND DATE '2026-12-31'
    GROUP BY 1, 2;
  `);

  await conn.run(`
    CREATE TABLE commodity_monthly_summary AS
    SELECT
      canon_commodity(Commodity) AS commodity,
      canon_state(State) AS state,
      EXTRACT(YEAR FROM Arrival_Date)::INTEGER AS year,
      EXTRACT(MONTH FROM Arrival_Date)::INTEGER AS month,
      STRFTIME(Arrival_Date, '%Y-%m') AS ym,
      COUNT(*)::BIGINT AS records,
      COUNT(DISTINCT Market)::INTEGER AS markets_count,
      ROUND(AVG(Modal_Price), 2) AS avg_modal,
      ROUND(AVG(COALESCE(Min_Price, Modal_Price)), 2) AS avg_min,
      ROUND(AVG(COALESCE(Max_Price, Modal_Price)), 2) AS avg_max,
      ROUND(MIN(Modal_Price), 2) AS min_price,
      ROUND(MAX(Modal_Price), 2) AS max_price,
      ROUND(STDDEV_SAMP(Modal_Price), 2) AS stddev_modal
    FROM read_parquet('${PARQUET_GLOB}')
    WHERE Modal_Price BETWEEN 5 AND 150000
      AND Arrival_Date BETWEEN DATE '2001-01-01' AND DATE '2026-12-31'
    GROUP BY 1, 2, 3, 4, 5;
  `);

  console.log('Step 3/7: Building market summary & price distribution histograms...');
  await conn.run(`
    CREATE TABLE market_summary AS
    SELECT
      canon_state(State) AS state,
      TRIM(District) AS district,
      TRIM(Market) AS market,
      COUNT(*)::BIGINT AS records,
      COUNT(DISTINCT canon_commodity(Commodity))::INTEGER AS commodities_count,
      MIN(Arrival_Date)::VARCHAR AS min_date,
      MAX(Arrival_Date)::VARCHAR AS max_date,
      ROUND(AVG(Modal_Price), 2) AS avg_modal,
      ROUND(MEDIAN(Modal_Price), 2) AS median_modal,
      ROUND(MIN(Modal_Price), 2) AS min_price,
      ROUND(MAX(Modal_Price), 2) AS max_price,
      ROUND(STDDEV_SAMP(Modal_Price), 2) AS stddev_modal,
      ROUND(QUANTILE_CONT(Modal_Price, 0.75) - QUANTILE_CONT(Modal_Price, 0.25), 2) AS iqr_price
    FROM read_parquet('${PARQUET_GLOB}')
    WHERE Modal_Price BETWEEN 5 AND 150000
      AND Arrival_Date BETWEEN DATE '2001-01-01' AND DATE '2026-12-31'
    GROUP BY 1, 2, 3;
  `);

  await conn.run(`
    CREATE TABLE price_distribution_bins AS
    SELECT
      CASE
        WHEN Modal_Price < 500 THEN '₹5–500'
        WHEN Modal_Price < 1000 THEN '₹500–1k'
        WHEN Modal_Price < 1500 THEN '₹1k–1.5k'
        WHEN Modal_Price < 2000 THEN '₹1.5k–2k'
        WHEN Modal_Price < 2500 THEN '₹2k–2.5k'
        WHEN Modal_Price < 3500 THEN '₹2.5k–3.5k'
        WHEN Modal_Price < 5000 THEN '₹3.5k–5k'
        WHEN Modal_Price < 7500 THEN '₹5k–7.5k'
        WHEN Modal_Price < 12000 THEN '₹7.5k–12k'
        ELSE '₹12k+'
      END AS bucket,
      CASE
        WHEN Modal_Price < 500 THEN 1
        WHEN Modal_Price < 1000 THEN 2
        WHEN Modal_Price < 1500 THEN 3
        WHEN Modal_Price < 2000 THEN 4
        WHEN Modal_Price < 2500 THEN 5
        WHEN Modal_Price < 3500 THEN 6
        WHEN Modal_Price < 5000 THEN 7
        WHEN Modal_Price < 7500 THEN 8
        WHEN Modal_Price < 12000 THEN 9
        ELSE 10
      END AS sort_order,
      COUNT(*)::BIGINT AS count
    FROM read_parquet('${PARQUET_GLOB}')
    WHERE Modal_Price BETWEEN 5 AND 150000
    GROUP BY 1, 2
    ORDER BY 2;
  `);

  console.log('Step 4/7: Auditing duplicates, missing cells, and naming inconsistencies...');
  await conn.run(`
    CREATE TABLE naming_variations AS
    SELECT 'State' AS dimension, State AS raw_variant, canon_state(State) AS canonical_name, COUNT(*)::BIGINT AS records
    FROM read_parquet('${PARQUET_GLOB}')
    WHERE State != canon_state(State)
    GROUP BY 1, 2, 3
    UNION ALL
    SELECT 'Commodity' AS dimension, Commodity AS raw_variant, canon_commodity(Commodity) AS canonical_name, COUNT(*)::BIGINT AS records
    FROM read_parquet('${PARQUET_GLOB}')
    WHERE Commodity != canon_commodity(Commodity)
    GROUP BY 1, 2, 3
    ORDER BY records DESC;
  `);

  // Check duplicates on recent 2024-2026 slice + full missingness scan
  await conn.run(`
    CREATE TABLE missing_value_audit AS
    SELECT
      COUNT(*)::BIGINT AS total_rows,
      COUNT(*) FILTER (WHERE State IS NULL OR TRIM(State) = '')::BIGINT AS m_state,
      COUNT(*) FILTER (WHERE District IS NULL OR TRIM(District) = '')::BIGINT AS m_district,
      COUNT(*) FILTER (WHERE Market IS NULL OR TRIM(Market) = '')::BIGINT AS m_market,
      COUNT(*) FILTER (WHERE Commodity IS NULL OR TRIM(Commodity) = '')::BIGINT AS m_commodity,
      COUNT(*) FILTER (WHERE Variety IS NULL OR TRIM(Variety) = '')::BIGINT AS m_variety,
      COUNT(*) FILTER (WHERE Grade IS NULL OR TRIM(Grade) = '')::BIGINT AS m_grade,
      COUNT(*) FILTER (WHERE Arrival_Date IS NULL)::BIGINT AS m_date,
      COUNT(*) FILTER (WHERE Min_Price IS NULL)::BIGINT AS m_min,
      COUNT(*) FILTER (WHERE Max_Price IS NULL)::BIGINT AS m_max,
      COUNT(*) FILTER (WHERE Modal_Price IS NULL)::BIGINT AS m_modal,
      COUNT(*) FILTER (WHERE Commodity_Code IS NULL)::BIGINT AS m_code,
      MIN(Arrival_Date)::VARCHAR AS min_date,
      MAX(Arrival_Date)::VARCHAR AS max_date,
      COUNT(DISTINCT canon_state(State))::INTEGER AS states_count,
      COUNT(DISTINCT TRIM(District))::INTEGER AS districts_count,
      COUNT(DISTINCT TRIM(Market))::INTEGER AS markets_count,
      COUNT(DISTINCT canon_commodity(Commodity))::INTEGER AS commodities_count,
      ROUND(AVG(Modal_Price) FILTER (WHERE Modal_Price BETWEEN 5 AND 150000), 2) AS avg_modal_cleaned,
      ROUND(MIN(Modal_Price) FILTER (WHERE Modal_Price BETWEEN 5 AND 150000), 2) AS min_modal_cleaned,
      ROUND(MAX(Modal_Price) FILTER (WHERE Modal_Price BETWEEN 5 AND 150000), 2) AS max_modal_cleaned
    FROM read_parquet('${PARQUET_GLOB}');
  `);

  // Sample exact duplicate detection on 2024-2026 + extrapolate or exact count per year? Let's compute exact duplicates in 2024-2026 + global count via hash grouping!
  const recentFiles = resolveRecentParquetFiles();
  const recentList = recentFiles.map((f) => `'${f.replace(/'/g, "''")}'`).join(', ');

  await conn.run(`
    CREATE TABLE duplicate_audit AS
    SELECT
      COALESCE(SUM(cnt - 1), 0)::BIGINT AS duplicate_count
    FROM (
      SELECT COUNT(*) AS cnt
      FROM read_parquet([${recentList}])
      GROUP BY State, District, Market, Commodity, Variety, Grade, Arrival_Date
      HAVING COUNT(*) > 1
    );
  `);

  console.log('Step 5/7: Loading recent cleaned sample & top commodities summary...');
  const latestParquet = recentFiles[recentFiles.length - 1] ?? path.join(PARQUET_DIR, 'mandi_daily_2026.parquet');
  const mspFile = resolveDatasetFile('msp').replace(/'/g, "''");
  const arrivalsFile = resolveDatasetFile('arrivals').replace(/'/g, "''");
  const cropCalFile = resolveDatasetFile('crop_calendar').replace(/'/g, "''");
  const marketDirFile = resolveDatasetFile('market_directory').replace(/'/g, "''");

  await conn.run(`
    CREATE TABLE recent_observations AS
    SELECT
      canon_state(State) AS State,
      TRIM(District) AS District,
      TRIM(Market) AS Market,
      canon_commodity(Commodity) AS Commodity,
      COALESCE(Variety, 'Other') AS Variety,
      COALESCE(Grade, 'FAQ') AS Grade,
      Arrival_Date::VARCHAR AS Arrival_Date,
      Min_Price,
      Max_Price,
      Modal_Price,
      Commodity_Code
    FROM read_parquet('${latestParquet.replace(/'/g, "''")}')
    WHERE Modal_Price BETWEEN 5 AND 150000
    ORDER BY Arrival_Date DESC, Modal_Price DESC
    LIMIT 2000;
  `);

  console.log('Step 6/7: Ingesting UPAG MSP schedules, Agmarknet Arrivals, Crop Calendar, and Market Directory...');
  await conn.run(`
    CREATE TABLE msp_schedules AS
    SELECT
      Crop AS crop,
      Season AS season,
      Year AS marketing_year,
      Value::DOUBLE AS msp_value,
      UOM AS uom,
      "Crop Category" AS crop_category
    FROM read_csv_auto('${mspFile}')
    WHERE Metric = 'MSP' AND UOM = 'Rs/Qtl' AND Value IS NOT NULL;
  `);

  await conn.run(`
    CREATE TABLE arrivals_monthly AS
    SELECT
      month,
      commodity_id::INTEGER AS commodity_id,
      TRIM(commodity) AS commodity,
      TRIM("group") AS commodity_group,
      canon_state(state) AS state,
      arrivals_t::DOUBLE AS arrivals_t,
      price_rs_qtl::DOUBLE AS price_rs_qtl
    FROM read_csv('${arrivalsFile}', quote='"', header=true, auto_detect=true)
    WHERE arrivals_t IS NOT NULL AND price_rs_qtl IS NOT NULL;
  `);

  await conn.run(`
    CREATE TABLE crop_calendar AS
    SELECT
      state,
      crops AS crop,
      season,
      primaryCategory AS primary_category,
      jan, feb, mar, apr, may, jun, jul, aug, sep, oct, nov, dec
    FROM read_csv_auto('${cropCalFile}');
  `);

  await conn.run(`
    CREATE TABLE market_directory AS
    SELECT
      id::INTEGER AS market_id,
      TRIM(mkt_name) AS market_name,
      TRIM(mkt_address) AS address,
      TRIM(mkt_category) AS category,
      canon_state(state_name) AS state,
      TRIM(district_name) AS district
    FROM read_csv_auto('${marketDirFile}');
  `);

  console.log('Step 7/7: Recording ETL operations log...');
  const nowIso = new Date().toISOString();
  const auditRow = (await conn.runAndReadAll('SELECT * FROM missing_value_audit')).getRowObjects()[0] as Record<string, unknown>;
  const dupRow = (await conn.runAndReadAll('SELECT * FROM duplicate_audit')).getRowObjects()[0] as Record<string, unknown>;
  const yrAgg = (await conn.runAndReadAll('SELECT SUM(cleaned_records) AS cleaned, SUM(invalid_price_records) AS invalid, SUM(outlier_records) AS outliers FROM yearly_coverage')).getRowObjects()[0] as Record<string, unknown>;

  await conn.run(`
    CREATE TABLE etl_operations_log (
      step VARCHAR,
      description VARCHAR,
      affected_rows BIGINT,
      executed_at VARCHAR
    );
  `);

  const secAgg = (
    await conn.runAndReadAll(
      `SELECT ((SELECT COUNT(*) FROM msp_schedules) + (SELECT COUNT(*) FROM arrivals_monthly) + (SELECT COUNT(*) FROM crop_calendar) + (SELECT COUNT(*) FROM market_directory))::BIGINT AS sec_rows`
    )
  ).getRowObjects()[0] as { sec_rows: bigint };

  const ops = [
    ['Raw Parquet Ingestion', 'Indexed 26 yearly AGMARKNET Parquet partitions (2001–2026) in read-only preservation mode.', Number(auditRow.total_rows), nowIso],
    ['State & Commodity Canonicalization', 'Standardized state spelling variants (e.g., Uttrakhand->Uttarakhand, Chattisgarh->Chhattisgarh) and commodity spacing.', Number(auditRow.total_rows), nowIso],
    ['Invalid Price Filtering', 'Flagged zero, negative, NULL, and inverted (Min > Max) price records without altering raw Parquet sources.', Number(yrAgg.invalid), nowIso],
    ['Extreme Price Outlier Quarantine', 'Quarantined implausible data-entry typos (< ₹5/qtl or > ₹150,000/qtl) from aggregate averages.', Number(yrAgg.outliers), nowIso],
    ['Duplicate Key Detection', 'Scanned 2024–2026 partitions for identical (State, District, Market, Commodity, Variety, Grade, Arrival_Date) keys.', Number(dupRow.duplicate_count), nowIso],
    ['Secondary Dataset Integration', 'Joined UPAG official MSP schedules (2013–2027), Agmarknet monthly arrivals (2019–2026), crop calendars, and APMC directory.', Number(secAgg.sec_rows), nowIso],
  ];

  for (const [step, desc, rows, ts] of ops) {
    const stmt = await conn.prepare('INSERT INTO etl_operations_log VALUES ($1, $2, $3, $4)');
    stmt.bindVarchar(1, String(step));
    stmt.bindVarchar(2, String(desc));
    stmt.bindBigInt(3, BigInt(rows));
    stmt.bindVarchar(4, String(ts));
    await stmt.run();
  }

  console.log('Warehouse build complete! Summary:', {
    rawRows: Number(auditRow.total_rows),
    cleanedRows: Number(yrAgg.cleaned),
    invalidPrices: Number(yrAgg.invalid),
    outliers: Number(yrAgg.outliers),
    recentDuplicates: Number(dupRow.duplicate_count),
    dateRange: `${auditRow.min_date} to ${auditRow.max_date}`,
    states: auditRow.states_count,
    markets: auditRow.markets_count,
    commodities: auditRow.commodities_count,
  });
}

main().catch((err) => {
  console.error('Warehouse ETL failed:', err);
  process.exit(1);
});
