import { Router, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import {
  cachedQuery,
  canonCommoditySql,
  canonStateSql,
  getParquetGlobForRange,
  queryDuckDB,
} from '../db.ts';
import {
  getStorageMode,
  resolveParquetDir,
  resolveRecentParquetFiles,
} from '../config/storage.ts';
import { getSimplifiedIndiaGeoJSON } from '../services/geoService.ts';
import { generateGroundedMarketInsight } from '../services/geminiInsightService.ts';
import {
  computeDataQualityScore,
  computeIsolationForestScores,
  computeSilhouetteScore,
  evaluateRegressionMetrics,
  fitGradientBoosting,
  fitRandomForest,
  mean,
  pearsonCorrelation,
  predictLinear,
  projectPCA2D,
  quantile,
  runKMeans,
  solveLinearRegression,
  standardizeMatrix,
  stdDev,
} from '../../src/utils/mlEngine.ts';

export const apiRouter = Router();

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Explicit MSP crop -> AGMARKNET commodity mapping
const MSP_TO_MANDI_MAP: Record<string, string[]> = {
  Wheat: ['Wheat'],
  'Paddy Common': ['Paddy (Dhan)(Common)', 'Paddy(Dhan)(Common)'],
  "Paddy(F)/Grade'A'": ['Paddy (Dhan)(Basmati)', 'Paddy (Dhan)(Common)'],
  Maize: ['Maize'],
  Bajra: ['Bajra(Pearl Millet/Cumbu)'],
  'Jowar-Hybrid': ['Jowar(Sorghum)'],
  Ragi: ['Ragi (Finger Millet)'],
  Barley: ['Barley (Jau)'],
  Gram: ['Bengal Gram (Gram)(Whole)'],
  'Tur (Arhar)': ['Arhar (Tur/Red Gram)(Whole)'],
  Moong: ['Green Gram (Moong)(Whole)'],
  Urad: ['Black Gram (Urd Beans)(Whole)'],
  'Lentil (Masur)': ['Lentil (Masur)(Whole)'],
  Groundnut: ['Groundnut'],
  'Rapeseed/ mustard': ['Mustard'],
  'Soyabean Yellow': ['Soybean', 'Soyabean'],
  SunflowerSeed: ['Sunflower'],
  Sesamum: ['Sesamum(Sesame,Gingelly,Til)'],
  Safflower: ['Safflower'],
  'Medium Staple Cotton': ['Cotton'],
  'Long Staple Cotton': ['Cotton'],
  Jute: ['Jute'],
  'Copra (Milling)': ['Copra'],
};

function strParam(v: unknown, fallback = 'All'): string {
  return typeof v === 'string' && v.trim() ? v.trim() : fallback;
}

function safeDate(v: unknown, fallback: string): string {
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.trim())) {
    return v.trim();
  }
  return fallback;
}

// 1. Health Check
apiRouter.get('/health', async (_req: Request, res: Response) => {
  try {
    const row = await queryDuckDB('SELECT total_rows, min_date, max_date FROM missing_value_audit LIMIT 1');
    res.json({
      ok: true,
      warehouseReady: row.length > 0,
      storageMode: getStorageMode(),
      dataRootConfigured: Boolean(process.env.MANDIPULSE_DATA_ROOT),
      stats: row[0] ?? null,
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: (err as Error).message });
  }
});

// 2. GeoJSON India Map
apiRouter.get('/geojson/india', (_req: Request, res: Response) => {
  try {
    res.json(getSimplifiedIndiaGeoJSON());
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// 3. Filter Options
apiRouter.get('/filters', async (req: Request, res: Response) => {
  try {
    const state = strParam(req.query.state);
    const district = strParam(req.query.district);
    const commodity = strParam(req.query.commodity);

    const base = await cachedQuery('filters_base_v1', 600_000, async () => {
      const states = await queryDuckDB<{ state: string }>(
        `SELECT DISTINCT state FROM state_yearly_summary WHERE state != 'Unknown' ORDER BY state`
      );
      const commodities = await queryDuckDB<{ commodity: string; records: number }>(
        `SELECT commodity, SUM(records)::BIGINT AS records
         FROM commodity_monthly_summary
         GROUP BY commodity
         ORDER BY records DESC
         LIMIT 200`
      );
      const audit = await queryDuckDB<{ min_date: string; max_date: string }>(
        `SELECT min_date, max_date FROM missing_value_audit LIMIT 1`
      );
      return {
        states: states.map((s) => s.state),
        commodities,
        minDate: audit[0]?.min_date ?? '2001-01-10',
        maxDate: audit[0]?.max_date ?? '2026-04-21',
      };
    });

    let districts: string[] = [];
    if (state !== 'All') {
      const dRows = await queryDuckDB<{ district: string }>(
        `SELECT DISTINCT district FROM market_summary WHERE state = $1 AND district != '' ORDER BY district LIMIT 150`,
        [state]
      );
      districts = dRows.map((d) => d.district);
    }

    let markets: string[] = [];
    if (state !== 'All' || district !== 'All') {
      const mConds: string[] = [];
      const mParams: string[] = [];
      let idx = 1;
      if (state !== 'All') {
        mConds.push(`state = $${idx++}`);
        mParams.push(state);
      }
      if (district !== 'All') {
        mConds.push(`district = $${idx++}`);
        mParams.push(district);
      }
      const mRows = await queryDuckDB<{ market: string }>(
        `SELECT market FROM market_summary WHERE ${mConds.join(' AND ')} ORDER BY records DESC LIMIT 200`,
        mParams
      );
      markets = mRows.map((m) => m.market);
    }

    let varieties: string[] = [];
    let grades: string[] = [];
    if (commodity !== 'All') {
      const recentFiles = resolveRecentParquetFiles();
      if (recentFiles.length > 0) {
        const pqList = recentFiles.map((f) => `'${f.replace(/'/g, "''")}'`).join(', ');
        const vRows = await queryDuckDB<{ v: string }>(
          `SELECT DISTINCT COALESCE(Variety, 'Other') AS v FROM read_parquet([${pqList}]) WHERE ${canonCommoditySql('Commodity')} = $1 ORDER BY 1 LIMIT 40`,
          [commodity]
        );
        const gRows = await queryDuckDB<{ g: string }>(
          `SELECT DISTINCT COALESCE(Grade, 'FAQ') AS g FROM read_parquet([${pqList}]) WHERE ${canonCommoditySql('Commodity')} = $1 ORDER BY 1 LIMIT 20`,
          [commodity]
        );
        varieties = vRows.map((r) => r.v);
        grades = gRows.map((r) => r.g);
      }
    }

    res.json({
      ...base,
      districts,
      markets,
      varieties,
      grades,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// 4. Overview KPIs & Charts
apiRouter.get('/overview', async (req: Request, res: Response) => {
  try {
    const state = strParam(req.query.state);
    const district = strParam(req.query.district);
    const market = strParam(req.query.market);
    const commodity = strParam(req.query.commodity);
    const variety = strParam(req.query.variety);
    const grade = strParam(req.query.grade);
    const startDate = safeDate(req.query.startDate, '2001-01-10');
    const endDate = safeDate(req.query.endDate, '2026-04-21');

    const cacheKey = `overview:${state}:${district}:${market}:${commodity}:${variety}:${grade}:${startDate}:${endDate}`;

    const payload = await cachedQuery(cacheKey, 120_000, async () => {
      const isGlobalAll =
        state === 'All' &&
        district === 'All' &&
        market === 'All' &&
        commodity === 'All' &&
        variety === 'All' &&
        grade === 'All' &&
        startDate === '2001-01-10' &&
        endDate === '2026-04-21';

      const audit = (await queryDuckDB<Record<string, unknown>>(`SELECT * FROM missing_value_audit LIMIT 1`))[0];
      const yrSum = (
        await queryDuckDB<Record<string, unknown>>(
          `SELECT SUM(cleaned_records)::BIGINT AS cleaned, SUM(outlier_records)::BIGINT AS outliers, SUM(invalid_price_records)::BIGINT AS invalids FROM yearly_coverage`
        )
      )[0];
      const etlMeta = await queryDuckDB<{ executed_at: string }>(
        `SELECT executed_at FROM etl_operations_log LIMIT 1`
      );

      const attribution = {
        primarySource: 'AGMARKNET via HuggingFace (mandi-india-daily-prices-2001-2026)',
        primaryUrl: 'https://huggingface.co/datasets/DHIVAKARNAIDUSUNKARI/mandi-india-daily-prices-2001-2026',
        arrivalsSource: 'AGMARKNET State-Monthly Arrivals & UPAG Crop Statistics (herrrickshaw/india-mandi-arrivals)',
        mspSource: 'UPAG / CACP Official Minimum Support Prices (2013–2027)',
        license: 'Government Open Data License – India (GODL-India)',
        lastModified: '2026-11-04T19:11:07Z',
        processedAt: etlMeta[0]?.executed_at ?? new Date().toISOString(),
        totalRawRecords: Number(audit.total_rows),
        totalCleanedRecords: Number(yrSum.cleaned),
      };

      if (isGlobalAll) {
        const yearlyCoverage = await queryDuckDB<Record<string, unknown>>(
          `SELECT year, cleaned_records AS records, markets_count AS markets, commodities_count AS commodities, avg_modal_price
           FROM yearly_coverage ORDER BY year`
        );
        const priceTimeline = await queryDuckDB<Record<string, unknown>>(
          `SELECT
             ym AS period,
             ROUND(SUM(avg_modal * records) / NULLIF(SUM(records), 0), 2) AS avgModal,
             ROUND(SUM(avg_min * records) / NULLIF(SUM(records), 0), 2) AS avgMin,
             ROUND(SUM(avg_max * records) / NULLIF(SUM(records), 0), 2) AS avgMax,
             SUM(records)::BIGINT AS records
           FROM commodity_monthly_summary
           WHERE year >= 2018
           GROUP BY ym
           ORDER BY ym`
        );
        const stateComparison = await queryDuckDB<Record<string, unknown>>(
          `SELECT
             state,
             ROUND(SUM(avg_modal * records) / NULLIF(SUM(records), 0), 2) AS avgModal,
             MAX(markets_count)::INTEGER AS marketsCount,
             SUM(records)::BIGINT AS records
           FROM state_yearly_summary
           GROUP BY state
           ORDER BY records DESC
           LIMIT 18`
        );
        const topCommodities = await queryDuckDB<Record<string, unknown>>(
          `SELECT
             commodity,
             ROUND(SUM(avg_modal * records) / NULLIF(SUM(records), 0), 2) AS avgModal,
             ROUND(MIN(min_price), 2) AS minPrice,
             ROUND(MAX(max_price), 2) AS maxPrice,
             SUM(records)::BIGINT AS records,
             ROUND(AVG(stddev_modal) / NULLIF(AVG(avg_modal), 0) * 100, 1) AS volatilityPct
           FROM commodity_monthly_summary
           GROUP BY commodity
           HAVING SUM(records) >= 50000
           ORDER BY avgModal DESC
           LIMIT 12`
        );
        const priceDistribution = await queryDuckDB<Record<string, unknown>>(
          `SELECT bucket, count FROM price_distribution_bins ORDER BY sort_order`
        );
        const monthlyRaw = await queryDuckDB<{ month: number; avgModal: number; records: number }>(
          `SELECT
             month,
             ROUND(SUM(avg_modal * records) / NULLIF(SUM(records), 0), 2) AS avgModal,
             SUM(records)::BIGINT AS records
           FROM commodity_monthly_summary
           GROUP BY month
           ORDER BY month`
        );
        const monthlySeasonality = monthlyRaw.map((m) => ({
          monthNum: m.month,
          month: MONTH_NAMES[m.month - 1] ?? String(m.month),
          avgModal: m.avgModal,
          records: m.records,
        }));
        const recentObservations = await queryDuckDB<Record<string, unknown>>(
          `SELECT * FROM recent_observations LIMIT 25`
        );

        return {
          kpis: {
            totalRecords: Number(yrSum.cleaned),
            statesCount: Number(audit.states_count),
            districtsCount: Number(audit.districts_count),
            marketsCount: Number(audit.markets_count),
            commoditiesCount: Number(audit.commodities_count),
            minDate: String(audit.min_date),
            maxDate: String(audit.max_date),
            avgModalPrice: Number(audit.avg_modal_cleaned),
            highestObservedPrice: Number(audit.max_modal_cleaned),
            lowestObservedPrice: Number(audit.min_modal_cleaned),
            anomalyCount: Number(yrSum.outliers),
          },
          priceTimeline,
          stateComparison,
          topCommodities,
          priceDistribution,
          monthlySeasonality,
          yearlyCoverage,
          recentObservations,
          attribution,
        };
      }

      // Filtered overview: query monthly warehouse when possible, or Parquet directly if district/market/variety/grade specified
      const useRawParquet = district !== 'All' || market !== 'All' || variety !== 'All' || grade !== 'All';

      if (!useRawParquet) {
        const startYm = startDate.slice(0, 7);
        const endYm = endDate.slice(0, 7);
        const conds = [`ym >= $1`, `ym <= $2`];
        const params: Array<string | number> = [startYm, endYm];
        let idx = 3;
        if (state !== 'All') {
          conds.push(`state = $${idx++}`);
          params.push(state);
        }
        if (commodity !== 'All') {
          conds.push(`commodity = $${idx++}`);
          params.push(commodity);
        }
        const whereSql = `WHERE ${conds.join(' AND ')}`;

        const kpiRow = (
          await queryDuckDB<Record<string, unknown>>(
            `SELECT
               COALESCE(SUM(records), 0)::BIGINT AS totalRecords,
               COUNT(DISTINCT state)::INTEGER AS statesCount,
               COUNT(DISTINCT commodity)::INTEGER AS commoditiesCount,
               COALESCE(MAX(markets_count), 0)::INTEGER AS marketsCount,
               ROUND(SUM(avg_modal * records) / NULLIF(SUM(records), 0), 2) AS avgModalPrice,
               ROUND(MAX(max_price), 2) AS highestObservedPrice,
               ROUND(MIN(min_price), 2) AS lowestObservedPrice
             FROM commodity_monthly_summary
             ${whereSql}`,
            params
          )
        )[0];

        const priceTimeline = await queryDuckDB<Record<string, unknown>>(
          `SELECT
             ym AS period,
             ROUND(SUM(avg_modal * records) / NULLIF(SUM(records), 0), 2) AS avgModal,
             ROUND(SUM(avg_min * records) / NULLIF(SUM(records), 0), 2) AS avgMin,
             ROUND(SUM(avg_max * records) / NULLIF(SUM(records), 0), 2) AS avgMax,
             SUM(records)::BIGINT AS records
           FROM commodity_monthly_summary
           ${whereSql}
           GROUP BY ym
           ORDER BY ym`,
          params
        );

        const stateComparison = await queryDuckDB<Record<string, unknown>>(
          `SELECT
             state,
             ROUND(SUM(avg_modal * records) / NULLIF(SUM(records), 0), 2) AS avgModal,
             MAX(markets_count)::INTEGER AS marketsCount,
             SUM(records)::BIGINT AS records
           FROM commodity_monthly_summary
           ${whereSql}
           GROUP BY state
           ORDER BY avgModal DESC
           LIMIT 18`,
          params
        );

        const topCommodities = await queryDuckDB<Record<string, unknown>>(
          `SELECT
             commodity,
             ROUND(SUM(avg_modal * records) / NULLIF(SUM(records), 0), 2) AS avgModal,
             ROUND(MIN(min_price), 2) AS minPrice,
             ROUND(MAX(max_price), 2) AS maxPrice,
             SUM(records)::BIGINT AS records,
             ROUND(AVG(stddev_modal) / NULLIF(AVG(avg_modal), 0) * 100, 1) AS volatilityPct
           FROM commodity_monthly_summary
           ${whereSql}
           GROUP BY commodity
           ORDER BY records DESC
           LIMIT 12`,
          params
        );

        const monthlyRaw = await queryDuckDB<{ month: number; avgModal: number; records: number }>(
          `SELECT
             month,
             ROUND(SUM(avg_modal * records) / NULLIF(SUM(records), 0), 2) AS avgModal,
             SUM(records)::BIGINT AS records
           FROM commodity_monthly_summary
           ${whereSql}
           GROUP BY month
           ORDER BY month`,
          params
        );

        const yearlyCoverage = await queryDuckDB<Record<string, unknown>>(
          `SELECT
             year,
             SUM(records)::BIGINT AS records,
             MAX(markets_count)::INTEGER AS markets,
             COUNT(DISTINCT commodity)::INTEGER AS commodities
           FROM commodity_monthly_summary
           ${whereSql}
           GROUP BY year
           ORDER BY year`,
          params
        );

        // Fetch recent matching rows from latest relevant Parquet partition
        const pqFiles = getParquetGlobForRange(
          startDate < '2024-01-01' ? '2024-01-01' : startDate,
          endDate
        );
        const pqList = pqFiles.map((f) => `'${f.replace(/'/g, "''")}'`).join(', ');
        const pqConds = [`Modal_Price BETWEEN 5 AND 150000`, `Arrival_Date BETWEEN CAST($1 AS DATE) AND CAST($2 AS DATE)`];
        const pqParams: Array<string | number> = [startDate, endDate];
        let pIdx = 3;
        if (state !== 'All') {
          pqConds.push(`${canonStateSql('State')} = $${pIdx++}`);
          pqParams.push(state);
        }
        if (commodity !== 'All') {
          pqConds.push(`${canonCommoditySql('Commodity')} = $${pIdx++}`);
          pqParams.push(commodity);
        }
        const recentObservations = pqFiles.length
          ? await queryDuckDB<Record<string, unknown>>(
              `SELECT
                 ${canonStateSql('State')} AS State,
                 TRIM(District) AS District,
                 TRIM(Market) AS Market,
                 ${canonCommoditySql('Commodity')} AS Commodity,
                 COALESCE(Variety, 'Other') AS Variety,
                 COALESCE(Grade, 'FAQ') AS Grade,
                 Arrival_Date::VARCHAR AS Arrival_Date,
                 Min_Price, Max_Price, Modal_Price, Commodity_Code
               FROM read_parquet([${pqList}])
               WHERE ${pqConds.join(' AND ')}
               ORDER BY Arrival_Date DESC
               LIMIT 25`,
              pqParams
            )
          : [];

        const distCountRows =
          state !== 'All'
            ? await queryDuckDB<{ d: number }>(
                `SELECT COUNT(DISTINCT district)::INTEGER AS d FROM market_summary WHERE state = $1`,
                [state]
              )
            : [{ d: Number(audit.districts_count) }];

        const priceDistribution = pqFiles.length
          ? await queryDuckDB<Record<string, unknown>>(
              `SELECT
                 CASE
                   WHEN Modal_Price < 500 THEN '₹5–500'
                   WHEN Modal_Price < 1000 THEN '₹500–1k'
                   WHEN Modal_Price < 1500 THEN '₹1k–1.5k'
                   WHEN Modal_Price < 2000 THEN '₹1.5k–2k'
                   WHEN Modal_Price < 3000 THEN '₹2k–3k'
                   WHEN Modal_Price < 5000 THEN '₹3k–5k'
                   WHEN Modal_Price < 8000 THEN '₹5k–8k'
                   ELSE '₹8k+'
                 END AS bucket,
                 COUNT(*)::BIGINT AS count
               FROM read_parquet([${pqList}])
               WHERE ${pqConds.join(' AND ')}
               GROUP BY 1
               ORDER BY MIN(Modal_Price)`,
              pqParams
            )
          : [];

        return {
          kpis: {
            totalRecords: Number(kpiRow?.totalRecords ?? 0),
            statesCount: Number(kpiRow?.statesCount ?? 0),
            districtsCount: Number(distCountRows[0]?.d ?? 0),
            marketsCount: Number(kpiRow?.marketsCount ?? 0),
            commoditiesCount: Number(kpiRow?.commoditiesCount ?? 0),
            minDate: startDate,
            maxDate: endDate,
            avgModalPrice: Number(kpiRow?.avgModalPrice ?? 0),
            highestObservedPrice: Number(kpiRow?.highestObservedPrice ?? 0),
            lowestObservedPrice: Number(kpiRow?.lowestObservedPrice ?? 0),
            anomalyCount: 0,
          },
          priceTimeline,
          stateComparison,
          topCommodities,
          priceDistribution,
          monthlySeasonality: monthlyRaw.map((m) => ({
            monthNum: m.month,
            month: MONTH_NAMES[m.month - 1] ?? String(m.month),
            avgModal: m.avgModal,
            records: m.records,
          })),
          yearlyCoverage,
          recentObservations,
          attribution,
        };
      }

      // Raw Parquet filtered path (district / market / variety / grade)
      const pqFiles = getParquetGlobForRange(startDate, endDate);
      if (!pqFiles.length) {
        return {
          kpis: {
            totalRecords: 0,
            statesCount: 0,
            districtsCount: 0,
            marketsCount: 0,
            commoditiesCount: 0,
            minDate: startDate,
            maxDate: endDate,
            avgModalPrice: 0,
            highestObservedPrice: 0,
            lowestObservedPrice: 0,
            anomalyCount: 0,
          },
          priceTimeline: [],
          stateComparison: [],
          topCommodities: [],
          priceDistribution: [],
          monthlySeasonality: [],
          yearlyCoverage: [],
          recentObservations: [],
          attribution,
        };
      }
      const pqList = pqFiles.map((f) => `'${f.replace(/'/g, "''")}'`).join(', ');
      const pqConds = [`Modal_Price BETWEEN 5 AND 150000`, `Arrival_Date BETWEEN CAST($1 AS DATE) AND CAST($2 AS DATE)`];
      const pqParams: Array<string | number> = [startDate, endDate];
      let pIdx = 3;
      if (state !== 'All') {
        pqConds.push(`${canonStateSql('State')} = $${pIdx++}`);
        pqParams.push(state);
      }
      if (district !== 'All') {
        pqConds.push(`TRIM(District) = $${pIdx++}`);
        pqParams.push(district);
      }
      if (market !== 'All') {
        pqConds.push(`TRIM(Market) = $${pIdx++}`);
        pqParams.push(market);
      }
      if (commodity !== 'All') {
        pqConds.push(`${canonCommoditySql('Commodity')} = $${pIdx++}`);
        pqParams.push(commodity);
      }
      if (variety !== 'All') {
        pqConds.push(`COALESCE(Variety, 'Other') = $${pIdx++}`);
        pqParams.push(variety);
      }
      if (grade !== 'All') {
        pqConds.push(`COALESCE(Grade, 'FAQ') = $${pIdx++}`);
        pqParams.push(grade);
      }
      const wherePq = `WHERE ${pqConds.join(' AND ')}`;

      const kpiRow = (
        await queryDuckDB<Record<string, unknown>>(
          `SELECT
             COUNT(*)::BIGINT AS totalRecords,
             COUNT(DISTINCT ${canonStateSql('State')})::INTEGER AS statesCount,
             COUNT(DISTINCT TRIM(District))::INTEGER AS districtsCount,
             COUNT(DISTINCT TRIM(Market))::INTEGER AS marketsCount,
             COUNT(DISTINCT ${canonCommoditySql('Commodity')})::INTEGER AS commoditiesCount,
             MIN(Arrival_Date)::VARCHAR AS minDate,
             MAX(Arrival_Date)::VARCHAR AS maxDate,
             ROUND(AVG(Modal_Price), 2) AS avgModalPrice,
             ROUND(MAX(Modal_Price), 2) AS highestObservedPrice,
             ROUND(MIN(Modal_Price), 2) AS lowestObservedPrice
           FROM read_parquet([${pqList}])
           ${wherePq}`,
          pqParams
        )
      )[0];

      const priceTimeline = await queryDuckDB<Record<string, unknown>>(
        `SELECT
           STRFTIME(Arrival_Date, '%Y-%m') AS period,
           ROUND(AVG(Modal_Price), 2) AS avgModal,
           ROUND(AVG(COALESCE(Min_Price, Modal_Price)), 2) AS avgMin,
           ROUND(AVG(COALESCE(Max_Price, Modal_Price)), 2) AS avgMax,
           COUNT(*)::BIGINT AS records
         FROM read_parquet([${pqList}])
         ${wherePq}
         GROUP BY 1
         ORDER BY 1`,
        pqParams
      );

      const stateComparison = await queryDuckDB<Record<string, unknown>>(
        `SELECT
           ${canonStateSql('State')} AS state,
           ROUND(AVG(Modal_Price), 2) AS avgModal,
           COUNT(DISTINCT Market)::INTEGER AS marketsCount,
           COUNT(*)::BIGINT AS records
         FROM read_parquet([${pqList}])
         ${wherePq}
         GROUP BY 1
         ORDER BY avgModal DESC
         LIMIT 18`,
        pqParams
      );

      const topCommodities = await queryDuckDB<Record<string, unknown>>(
        `SELECT
           ${canonCommoditySql('Commodity')} AS commodity,
           ROUND(AVG(Modal_Price), 2) AS avgModal,
           ROUND(MIN(Modal_Price), 2) AS minPrice,
           ROUND(MAX(Modal_Price), 2) AS maxPrice,
           COUNT(*)::BIGINT AS records,
           ROUND(STDDEV_SAMP(Modal_Price) / NULLIF(AVG(Modal_Price), 0) * 100, 1) AS volatilityPct
         FROM read_parquet([${pqList}])
         ${wherePq}
         GROUP BY 1
         ORDER BY records DESC
         LIMIT 12`,
        pqParams
      );

      const monthlyRaw = await queryDuckDB<{ month: number; avgModal: number; records: number }>(
        `SELECT
           EXTRACT(MONTH FROM Arrival_Date)::INTEGER AS month,
           ROUND(AVG(Modal_Price), 2) AS avgModal,
           COUNT(*)::BIGINT AS records
         FROM read_parquet([${pqList}])
         ${wherePq}
         GROUP BY 1
         ORDER BY 1`,
        pqParams
      );

      const yearlyCoverage = await queryDuckDB<Record<string, unknown>>(
        `SELECT
           EXTRACT(YEAR FROM Arrival_Date)::INTEGER AS year,
           COUNT(*)::BIGINT AS records,
           COUNT(DISTINCT Market)::INTEGER AS markets,
           COUNT(DISTINCT Commodity)::INTEGER AS commodities
         FROM read_parquet([${pqList}])
         ${wherePq}
         GROUP BY 1
         ORDER BY 1`,
        pqParams
      );

      const priceDistribution = await queryDuckDB<Record<string, unknown>>(
        `SELECT
           CASE
             WHEN Modal_Price < 500 THEN '₹5–500'
             WHEN Modal_Price < 1000 THEN '₹500–1k'
             WHEN Modal_Price < 1500 THEN '₹1k–1.5k'
             WHEN Modal_Price < 2000 THEN '₹1.5k–2k'
             WHEN Modal_Price < 3000 THEN '₹2k–3k'
             WHEN Modal_Price < 5000 THEN '₹3k–5k'
             WHEN Modal_Price < 8000 THEN '₹5k–8k'
             ELSE '₹8k+'
           END AS bucket,
           COUNT(*)::BIGINT AS count
         FROM read_parquet([${pqList}])
         ${wherePq}
         GROUP BY 1
         ORDER BY MIN(Modal_Price)`,
        pqParams
      );

      const recentObservations = await queryDuckDB<Record<string, unknown>>(
        `SELECT
           ${canonStateSql('State')} AS State,
           TRIM(District) AS District,
           TRIM(Market) AS Market,
           ${canonCommoditySql('Commodity')} AS Commodity,
           COALESCE(Variety, 'Other') AS Variety,
           COALESCE(Grade, 'FAQ') AS Grade,
           Arrival_Date::VARCHAR AS Arrival_Date,
           Min_Price, Max_Price, Modal_Price, Commodity_Code
         FROM read_parquet([${pqList}])
         ${wherePq}
         ORDER BY Arrival_Date DESC
         LIMIT 25`,
        pqParams
      );

      return {
        kpis: {
          totalRecords: Number(kpiRow?.totalRecords ?? 0),
          statesCount: Number(kpiRow?.statesCount ?? 0),
          districtsCount: Number(kpiRow?.districtsCount ?? 0),
          marketsCount: Number(kpiRow?.marketsCount ?? 0),
          commoditiesCount: Number(kpiRow?.commoditiesCount ?? 0),
          minDate: String(kpiRow?.minDate ?? startDate),
          maxDate: String(kpiRow?.maxDate ?? endDate),
          avgModalPrice: Number(kpiRow?.avgModalPrice ?? 0),
          highestObservedPrice: Number(kpiRow?.highestObservedPrice ?? 0),
          lowestObservedPrice: Number(kpiRow?.lowestObservedPrice ?? 0),
          anomalyCount: 0,
        },
        priceTimeline,
        stateComparison,
        topCommodities,
        priceDistribution,
        monthlySeasonality: monthlyRaw.map((m) => ({
          monthNum: m.month,
          month: MONTH_NAMES[m.month - 1] ?? String(m.month),
          avgModal: m.avgModal,
          records: m.records,
        })),
        yearlyCoverage,
        recentObservations,
        attribution,
      };
    });

    res.json(payload);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// 5. Datasets Attribution & Inventory
apiRouter.get('/datasets', async (_req: Request, res: Response) => {
  try {
    const parquetDir = resolveParquetDir();
    const files = fs.existsSync(parquetDir)
      ? fs
          .readdirSync(parquetDir)
          .filter((f) => f.endsWith('.parquet'))
          .sort()
          .map((f) => {
            const stat = fs.statSync(path.join(parquetDir, f));
            return {
              file: f,
              year: Number(f.match(/\d{4}/)?.[0] ?? 0),
              sizeMB: Number((stat.size / (1024 * 1024)).toFixed(2)),
            };
          })
      : [];

    const audit = (await queryDuckDB<Record<string, unknown>>(`SELECT * FROM missing_value_audit LIMIT 1`))[0];
    const yearly = await queryDuckDB<Record<string, unknown>>(`SELECT * FROM yearly_coverage ORDER BY year`);
    const etlMeta = await queryDuckDB<{ executed_at: string }>(
      `SELECT executed_at FROM etl_operations_log ORDER BY executed_at DESC LIMIT 1`
    );
    const mspStats = (
      await queryDuckDB<{ n: number; min_y: string; max_y: string }>(
        `SELECT COUNT(*)::INTEGER AS n, MIN(marketing_year) AS min_y, MAX(marketing_year) AS max_y FROM msp_schedules`
      )
    )[0];
    const arrStats = (
      await queryDuckDB<{ n: number; states: number; comms: number; min_m: string; max_m: string }>(
        `SELECT COUNT(*)::INTEGER AS n, COUNT(DISTINCT state)::INTEGER AS states, COUNT(DISTINCT commodity)::INTEGER AS comms, MIN(month) AS min_m, MAX(month) AS max_m FROM arrivals_monthly`
      )
    )[0];
    const calCount = await queryDuckDB<{ n: number }>(`SELECT COUNT(*)::INTEGER AS n FROM crop_calendar`);
    const dirCount = await queryDuckDB<{ n: number }>(`SELECT COUNT(*)::INTEGER AS n FROM market_directory`);

    const expectedYears = Array.from({ length: 26 }, (_, i) => 2001 + i);
    const yearlyByYr = new Map(yearly.map((y) => [Number(y.year), y]));
    const fileByYr = new Map(files.map((f) => [f.year, f]));
    const yearMatrix = expectedYears.map((yr) => {
      const yRow = yearlyByYr.get(yr);
      const fRow = fileByYr.get(yr);
      const present = Boolean(fRow && yRow);
      return {
        year: yr,
        present,
        file: fRow?.file ?? `mandi_daily_${yr}.parquet`,
        sizeMB: fRow?.sizeMB ?? 0,
        rawRecords: Number(yRow?.raw_records ?? 0),
        cleanedRecords: Number(yRow?.cleaned_records ?? 0),
      };
    });
    const presentYears = yearMatrix.filter((y) => y.present).map((y) => y.year);
    const missingYears = yearMatrix.filter((y) => !y.present).map((y) => y.year);

    res.json({
      sources: [
        {
          id: 'hf-mandi-daily',
          name: 'India Mandi Daily Commodity Prices (2001–2026)',
          provider: 'AGMARKNET / Ministry of Agriculture & Farmers Welfare (compiled via HuggingFace)',
          url: 'https://huggingface.co/datasets/DHIVAKARNAIDUSUNKARI/mandi-india-daily-prices-2001-2026',
          license: 'Government Open Data License – India (GODL-India)',
          records: Number(audit.total_rows),
          coverage: `${audit.min_date} to ${audit.max_date}`,
          limitations: 'Does not contain arrival quantity/volume column; price analysis only.',
        },
        {
          id: 'agmarknet-arrivals',
          name: 'AGMARKNET State-Monthly Arrivals & Weighted Prices',
          provider: 'herrrickshaw/india-mandi-arrivals (AGMARKNET extraction)',
          url: 'https://github.com/herrrickshaw/india-mandi-arrivals',
          license: 'MIT / GODL-India',
          records: arrStats?.n ?? 0,
          coverage: `${arrStats?.min_m ?? '2019-01'} to ${arrStats?.max_m ?? '2026-11'} (${arrStats?.states ?? 0} States, ${arrStats?.comms ?? 0} Commodities)`,
          limitations: 'State-level monthly aggregation in Metric Tonnes.',
        },
        {
          id: 'upag-msp',
          name: 'UPAG / CACP Official Minimum Support Price (MSP) Schedules',
          provider: 'Unified Portal for Agricultural Statistics (UPAG)',
          url: 'https://upag.gov.in',
          license: 'GODL-India',
          records: mspStats?.n ?? 0,
          coverage: `${mspStats?.min_y ?? '2013-14'} to ${mspStats?.max_y ?? '2026-27'} (mandated crops/variants)`,
          limitations: 'MSP applies strictly to FAQ grade at marketing year level (Rs/Quintal).',
        },
        {
          id: 'upag-calendar',
          name: 'UPAG State-Wise Crop Sowing & Harvesting Calendar',
          provider: 'UPAG / Ministry of Agriculture',
          url: 'https://upag.gov.in',
          license: 'GODL-India',
          records: calCount[0]?.n ?? 0,
          coverage: 'Pan-India seasonal crop cycles',
          limitations: 'Presence indicators by state and month.',
        },
        {
          id: 'agmarknet-directory',
          name: 'AGMARKNET Official APMC Market Directory',
          provider: 'Directorate of Marketing & Inspection (DMI)',
          url: 'https://agmarknet.gov.in',
          license: 'GODL-India',
          records: dirCount[0]?.n ?? 0,
          coverage: 'Registered APMC & sub-market yards nationwide',
          limitations: 'Directory metadata (address, category, district); lat/lon coordinates not present in source.',
        },
      ],
      parquetFiles: files,
      yearlySummary: yearly,
      coverageSummary: {
        earliestDailyDate: String(audit.min_date),
        latestDailyDate: String(audit.max_date),
        datasetRefreshDate: etlMeta[0]?.executed_at ?? new Date().toISOString(),
        presentYears,
        missingYears,
        arrivalsCoverage: `${arrStats?.min_m ?? '2019-01'} to ${arrStats?.max_m ?? '2026-11'}`,
        mspCoverage: `${mspStats?.min_y ?? '2013-14'} to ${mspStats?.max_y ?? '2026-27'}`,
        yearMatrix,
      },
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// 6. Data Quality Center
apiRouter.get('/data-quality', async (_req: Request, res: Response) => {
  try {
    const report = await cachedQuery('data_quality_v2', 600_000, async () => {
      const audit = (await queryDuckDB<Record<string, unknown>>(`SELECT * FROM missing_value_audit LIMIT 1`))[0];
      const dup = (await queryDuckDB<{ duplicate_count: number }>(`SELECT duplicate_count FROM duplicate_audit LIMIT 1`))[0];
      const yearly = await queryDuckDB<Record<string, unknown>>(`SELECT * FROM yearly_coverage ORDER BY year`);
      const variations = await queryDuckDB<Record<string, unknown>>(
        `SELECT dimension, raw_variant AS rawVariant, canonical_name AS canonicalName, records FROM naming_variations ORDER BY records DESC LIMIT 30`
      );
      const opsLog = await queryDuckDB<Record<string, unknown>>(
        `SELECT step, description, affected_rows AS affectedRows, executed_at AS timestamp FROM etl_operations_log`
      );
      const arrSpan = (
        await queryDuckDB<{ min_m: string; max_m: string }>(
          `SELECT MIN(month) AS min_m, MAX(month) AS max_m FROM arrivals_monthly`
        )
      )[0];
      const mspSpan = (
        await queryDuckDB<{ min_y: string; max_y: string }>(
          `SELECT MIN(marketing_year) AS min_y, MAX(marketing_year) AS max_y FROM msp_schedules`
        )
      )[0];

      const totalRows = Number(audit.total_rows);
      const cleanedRows = yearly.reduce((s, r) => s + Number(r.cleaned_records), 0);
      const invalidPrices = yearly.reduce((s, r) => s + Number(r.invalid_price_records), 0);
      const outliers = yearly.reduce((s, r) => s + Number(r.outlier_records), 0);
      const variationsRows = variations.reduce((s, v) => s + Number(v.records), 0);
      const duplicateCount = Number(dup?.duplicate_count ?? 0);

      const expectedYears = Array.from({ length: 26 }, (_, i) => 2001 + i);
      const yearlyByYr = new Map(yearly.map((y) => [Number(y.year), y]));
      const presentYears = expectedYears.filter((yr) => yearlyByYr.has(yr));
      const missingYears = expectedYears.filter((yr) => !yearlyByYr.has(yr));

      const missingCols = [
        { column: 'State', missingCount: Number(audit.m_state) },
        { column: 'District', missingCount: Number(audit.m_district) },
        { column: 'Market', missingCount: Number(audit.m_market) },
        { column: 'Commodity', missingCount: Number(audit.m_commodity) },
        { column: 'Variety', missingCount: Number(audit.m_variety) },
        { column: 'Grade', missingCount: Number(audit.m_grade) },
        { column: 'Arrival_Date', missingCount: Number(audit.m_date) },
        { column: 'Min_Price', missingCount: Number(audit.m_min) },
        { column: 'Max_Price', missingCount: Number(audit.m_max) },
        { column: 'Modal_Price', missingCount: Number(audit.m_modal) },
        { column: 'Commodity_Code', missingCount: Number(audit.m_code) },
      ].map((m) => ({
        ...m,
        missingPct: Number(((m.missingCount / Math.max(1, totalRows)) * 100).toFixed(4)),
      }));

      const totalMissingCells = missingCols.reduce((s, m) => s + m.missingCount, 0);
      const scores = computeDataQualityScore({
        rawCount: totalRows,
        cleanedCount: cleanedRows,
        duplicateCount,
        missingCells: totalMissingCells,
        totalCells: totalRows * 11,
        invalidPrices: invalidPrices + outliers,
        namingVariationsCount: variationsRows,
      });

      return {
        originalRecordCount: totalRows,
        processedRecordCount: cleanedRows,
        duplicateCount,
        missingValueStats: missingCols,
        invalidPriceRecords: invalidPrices,
        dateParsingErrors: 0,
        outlierCount: outliers,
        commodityNamingVariations: variations.filter((v) => v.dimension === 'Commodity'),
        marketNamingVariations: variations.filter((v) => v.dimension === 'State'),
        yearlyCompleteness: yearly.map((y) => ({
          year: Number(y.year),
          rawRecords: Number(y.raw_records),
          cleanedRecords: Number(y.cleaned_records),
          validPct: Number(((Number(y.cleaned_records) / Math.max(1, Number(y.raw_records))) * 100).toFixed(2)),
          missingPriceCount: Number(y.missing_price_count),
          outlierCount: Number(y.outlier_records),
        })),
        qualityScore: {
          ...scores,
          methodology:
            'Weighted score: 30% Cell Completeness + 30% Price/Date Validity (₹5–₹150k/qtl, Min<=Max) + 20% Key Uniqueness + 20% Canonical Naming Consistency.',
        },
        operationsLog: opsLog,
        coverageMeta: {
          earliestDailyDate: String(audit.min_date),
          latestDailyDate: String(audit.max_date),
          datasetRefreshDate: String(opsLog[0]?.timestamp ?? new Date().toISOString()),
          presentYears,
          missingYears,
          arrivalsCoverage: `${arrSpan?.min_m ?? '2019-01'} to ${arrSpan?.max_m ?? '2026-11'}`,
          mspCoverage: `${mspSpan?.min_y ?? '2013-14'} to ${mspSpan?.max_y ?? '2026-27'}`,
        },
      };
    });
    res.json(report);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// 7. States Summary (for National Market Explorer & Geographic Intelligence)
apiRouter.get('/states', async (req: Request, res: Response) => {
  try {
    const commodity = strParam(req.query.commodity);
    const year = req.query.year ? Number(req.query.year) : null;

    if (commodity === 'All' && !year) {
      const rows = await queryDuckDB<Record<string, unknown>>(
        `SELECT
           state,
           SUM(records)::BIGINT AS records,
           MAX(markets_count)::INTEGER AS marketsCount,
           MAX(districts_count)::INTEGER AS districtsCount,
           MAX(commodities_count)::INTEGER AS commoditiesCount,
           ROUND(SUM(avg_modal * records) / NULLIF(SUM(records), 0), 2) AS avgModal,
           ROUND(AVG(median_modal), 2) AS medianModal,
           ROUND(MIN(min_price), 2) AS minPrice,
           ROUND(MAX(max_price), 2) AS maxPrice,
           ROUND(AVG(stddev_modal), 2) AS avgVolatility
         FROM state_yearly_summary
         GROUP BY state
         ORDER BY records DESC`
      );
      return res.json({ states: rows });
    }

    if (commodity === 'All' && year) {
      const rows = await queryDuckDB<Record<string, unknown>>(
        `SELECT
           state,
           records,
           markets_count AS marketsCount,
           districts_count AS districtsCount,
           commodities_count AS commoditiesCount,
           avg_modal AS avgModal,
           median_modal AS medianModal,
           min_price AS minPrice,
           max_price AS maxPrice,
           stddev_modal AS avgVolatility
         FROM state_yearly_summary
         WHERE year = $1
         ORDER BY records DESC`,
        [year]
      );
      return res.json({ states: rows });
    }

    const conds = [`commodity = $1`];
    const params: Array<string | number> = [commodity];
    if (year) {
      conds.push(`year = $2`);
      params.push(year);
    }
    const rows = await queryDuckDB<Record<string, unknown>>(
      `SELECT
         state,
         SUM(records)::BIGINT AS records,
         MAX(markets_count)::INTEGER AS marketsCount,
         ROUND(SUM(avg_modal * records) / NULLIF(SUM(records), 0), 2) AS avgModal,
         ROUND(MIN(min_price), 2) AS minPrice,
         ROUND(MAX(max_price), 2) AS maxPrice,
         ROUND(AVG(stddev_modal), 2) AS avgVolatility
       FROM commodity_monthly_summary
       WHERE ${conds.join(' AND ')}
       GROUP BY state
       ORDER BY avgModal DESC`,
      params
    );
    res.json({ states: rows });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// 8. Markets Explorer
apiRouter.get('/markets', async (req: Request, res: Response) => {
  try {
    const state = strParam(req.query.state);
    const district = strParam(req.query.district);
    const search = strParam(req.query.search, '');
    const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 60));

    const conds: string[] = [];
    const params: Array<string | number> = [];
    let idx = 1;
    if (state !== 'All') {
      conds.push(`m.state = $${idx++}`);
      params.push(state);
    }
    if (district !== 'All') {
      conds.push(`m.district = $${idx++}`);
      params.push(district);
    }
    if (search) {
      conds.push(`(LOWER(m.market) LIKE '%' || LOWER($${idx}) || '%' OR LOWER(m.district) LIKE '%' || LOWER($${idx}) || '%')`);
      params.push(search);
      idx++;
    }
    const whereSql = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    params.push(limit);

    const markets = await queryDuckDB<Record<string, unknown>>(
      `SELECT
         m.market, m.district, m.state, m.records, m.commodities_count AS commoditiesCount,
         m.min_date AS minDate, m.max_date AS maxDate,
         m.avg_modal AS avgModal, m.median_modal AS medianModal,
         m.min_price AS minPrice, m.max_price AS maxPrice,
         m.stddev_modal AS stddevModal, m.iqr_price AS iqrPrice,
         d.category AS marketCategory, d.address AS marketAddress
       FROM market_summary m
       LEFT JOIN market_directory d
         ON LOWER(TRIM(m.market)) = LOWER(TRIM(d.market_name)) AND m.state = d.state
       ${whereSql}
       ORDER BY m.records DESC
       LIMIT $${idx}`,
      params
    );

    const districts =
      state !== 'All'
        ? await queryDuckDB<Record<string, unknown>>(
            `SELECT
               district,
               COUNT(*)::INTEGER AS marketsCount,
               SUM(records)::BIGINT AS records,
               ROUND(AVG(avg_modal), 2) AS avgModal
             FROM market_summary
             WHERE state = $1
             GROUP BY district
             ORDER BY records DESC
             LIMIT 60`,
            [state]
          )
        : [];

    res.json({ markets, districts });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// 9. Commodity Intelligence
apiRouter.get('/commodities', async (req: Request, res: Response) => {
  try {
    const commodity = strParam(req.query.commodity, 'Tomato');
    const compareWith = strParam(req.query.compareWith, '');
    const startDate = safeDate(req.query.startDate, '2018-01-01');
    const endDate = safeDate(req.query.endDate, '2026-04-21');

    const payload = await cachedQuery(
      `commodities:${commodity}:${compareWith}:${startDate}:${endDate}`,
      300_000,
      async () => {
        const profile = (
          await queryDuckDB<Record<string, unknown>>(
            `SELECT
               commodity,
               SUM(records)::BIGINT AS totalRecords,
               COUNT(DISTINCT state)::INTEGER AS statesCount,
               MAX(markets_count)::INTEGER AS peakMonthlyMarkets,
               MIN(ym) AS minMonth,
               MAX(ym) AS maxMonth,
               ROUND(MIN(min_price), 2) AS historicalMin,
               ROUND(MAX(max_price), 2) AS historicalMax,
               ROUND(SUM(avg_modal * records) / NULLIF(SUM(records), 0), 2) AS avgModal,
               ROUND(AVG(stddev_modal), 2) AS avgVolatility,
               ROUND(AVG(stddev_modal) / NULLIF(AVG(avg_modal), 0) * 100, 1) AS cvPct
             FROM commodity_monthly_summary
             WHERE commodity = $1 AND ym BETWEEN $2 AND $3
             GROUP BY commodity`,
            [commodity, startDate.slice(0, 7), endDate.slice(0, 7)]
          )
        )[0] ?? null;

        const monthlySeries = await queryDuckDB<Record<string, unknown>>(
          `SELECT
             ym AS period,
             ROUND(SUM(avg_modal * records) / NULLIF(SUM(records), 0), 2) AS avgModal,
             ROUND(SUM(avg_min * records) / NULLIF(SUM(records), 0), 2) AS avgMin,
             ROUND(SUM(avg_max * records) / NULLIF(SUM(records), 0), 2) AS avgMax,
             SUM(records)::BIGINT AS records
           FROM commodity_monthly_summary
           WHERE commodity = $1 AND ym BETWEEN $2 AND $3
           GROUP BY ym
           ORDER BY ym`,
          [commodity, startDate.slice(0, 7), endDate.slice(0, 7)]
        );

        const yearlySeries = await queryDuckDB<Record<string, unknown>>(
          `SELECT
             year,
             ROUND(SUM(avg_modal * records) / NULLIF(SUM(records), 0), 2) AS avgModal,
             ROUND(MIN(min_price), 2) AS minPrice,
             ROUND(MAX(max_price), 2) AS maxPrice,
             SUM(records)::BIGINT AS records
           FROM commodity_monthly_summary
           WHERE commodity = $1
           GROUP BY year
           ORDER BY year`,
          [commodity]
        );

        const stateComparison = await queryDuckDB<Record<string, unknown>>(
          `SELECT
             state,
             SUM(records)::BIGINT AS records,
             ROUND(SUM(avg_modal * records) / NULLIF(SUM(records), 0), 2) AS avgModal,
             ROUND(MIN(min_price), 2) AS minPrice,
             ROUND(MAX(max_price), 2) AS maxPrice,
             ROUND(AVG(stddev_modal), 2) AS volatility
           FROM commodity_monthly_summary
           WHERE commodity = $1 AND ym BETWEEN $2 AND $3
           GROUP BY state
           ORDER BY avgModal DESC`,
          [commodity, startDate.slice(0, 7), endDate.slice(0, 7)]
        );

        const seasonalRaw = await queryDuckDB<{ month: number; avgModal: number; records: number }>(
          `SELECT
             month,
             ROUND(SUM(avg_modal * records) / NULLIF(SUM(records), 0), 2) AS avgModal,
             SUM(records)::BIGINT AS records
           FROM commodity_monthly_summary
           WHERE commodity = $1
           GROUP BY month
           ORDER BY month`,
          [commodity]
        );

        // Variety-wise comparison & price distribution from recent 2025–2026 Parquet partitions
        const pqFiles = getParquetGlobForRange('2025-01-01', endDate);
        const pqList = pqFiles.map((f) => `'${f.replace(/'/g, "''")}'`).join(', ');
        const varietyComparison = pqFiles.length
          ? await queryDuckDB<Record<string, unknown>>(
              `SELECT
                 COALESCE(Variety, 'Other') AS variety,
                 COUNT(*)::BIGINT AS records,
                 ROUND(AVG(Modal_Price), 2) AS avgModal,
                 ROUND(MIN(Min_Price), 2) AS minPrice,
                 ROUND(MAX(Max_Price), 2) AS maxPrice,
                 ROUND(STDDEV_SAMP(Modal_Price), 2) AS volatility
               FROM read_parquet([${pqList}])
               WHERE ${canonCommoditySql('Commodity')} = $1 AND Modal_Price BETWEEN 5 AND 150000
               GROUP BY 1
               ORDER BY records DESC
               LIMIT 15`,
              [commodity]
            )
          : [];

        const distributionBins = pqFiles.length
          ? await queryDuckDB<Record<string, unknown>>(
              `SELECT
                 FLOOR(Modal_Price / 500) * 500 AS binStart,
                 COUNT(*)::BIGINT AS count
               FROM read_parquet([${pqList}])
               WHERE ${canonCommoditySql('Commodity')} = $1 AND Modal_Price BETWEEN 5 AND 25000
               GROUP BY 1
               ORDER BY 1
               LIMIT 30`,
              [commodity]
            )
          : [];

        let comparisonSeries: Record<string, unknown>[] = [];
        if (compareWith && compareWith !== 'None') {
          comparisonSeries = await queryDuckDB<Record<string, unknown>>(
            `SELECT
               ym AS period,
               ROUND(SUM(avg_modal * records) / NULLIF(SUM(records), 0), 2) AS compareAvgModal
             FROM commodity_monthly_summary
             WHERE commodity = $1 AND ym BETWEEN $2 AND $3
             GROUP BY ym
             ORDER BY ym`,
            [compareWith, startDate.slice(0, 7), endDate.slice(0, 7)]
          );
        }

        return {
          profile,
          monthlySeries,
          yearlySeries,
          stateComparison,
          seasonalPattern: seasonalRaw.map((s) => ({
            monthNum: s.month,
            month: MONTH_NAMES[s.month - 1] ?? String(s.month),
            avgModal: s.avgModal,
            records: s.records,
          })),
          varietyComparison,
          distributionBins,
          comparisonSeries,
        };
      }
    );

    res.json(payload);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// 10. Price Trends & Distribution / Visualization Lab
apiRouter.get('/price-trends', async (req: Request, res: Response) => {
  try {
    const commodity = strParam(req.query.commodity, 'Tomato');
    const state = strParam(req.query.state, 'All');
    const market = strParam(req.query.market, 'All');
    const interval = strParam(req.query.interval, 'monthly'); // daily | weekly | monthly | yearly
    const startDate = safeDate(req.query.startDate, '2022-01-01');
    const endDate = safeDate(req.query.endDate, '2026-04-21');

    const payload = await cachedQuery(
      `price-trends:${commodity}:${state}:${market}:${interval}:${startDate}:${endDate}`,
      300_000,
      async () => {
        const useSummaryFastPath = market === 'All' && (interval === 'monthly' || interval === 'yearly');
        let rawSeries: Array<{
          period: string;
          avgModal: number;
          minPrice: number;
          maxPrice: number;
          volatility: number;
          records: number;
        }> = [];
        let yoy: Record<string, unknown>[] = [];
        let boxplotStats: Record<string, unknown>[] = [];

        if (useSummaryFastPath) {
          const sumConds = [`commodity = $1`, `ym BETWEEN $2 AND $3`];
          const sumParams: string[] = [commodity, startDate.slice(0, 7), endDate.slice(0, 7)];
          if (state !== 'All') {
            sumConds.push(`state = $4`);
            sumParams.push(state);
          }
          const sumWhere = `WHERE ${sumConds.join(' AND ')}`;
          const periodCol = interval === 'yearly' ? `year::VARCHAR` : `ym`;

          rawSeries = await queryDuckDB(
            `SELECT
               ${periodCol} AS period,
               ROUND(SUM(avg_modal * records) / NULLIF(SUM(records), 0), 2) AS avgModal,
               ROUND(MIN(min_price), 2) AS minPrice,
               ROUND(MAX(max_price), 2) AS maxPrice,
               ROUND(COALESCE(AVG(stddev_modal), 0), 2) AS volatility,
               SUM(records)::BIGINT AS records
             FROM commodity_monthly_summary
             ${sumWhere}
             GROUP BY 1
             ORDER BY 1`,
            sumParams
          );

          yoy = await queryDuckDB<Record<string, unknown>>(
            `SELECT
               year,
               month,
               ROUND(SUM(avg_modal * records) / NULLIF(SUM(records), 0), 2) AS avgModal
             FROM commodity_monthly_summary
             ${sumWhere}
             GROUP BY 1, 2
             ORDER BY 1, 2`,
            sumParams
          );

          // Boxplot quartiles from recent matching Parquet partitions
          const boxStart = startDate < '2025-01-01' ? '2025-01-01' : startDate;
          const pqFiles = getParquetGlobForRange(boxStart, endDate);
          if (pqFiles.length) {
            const pqList = pqFiles.map((f) => `'${f.replace(/'/g, "''")}'`).join(', ');
            const bConds = [
              `Modal_Price BETWEEN 5 AND 150000`,
              `Arrival_Date BETWEEN CAST($1 AS DATE) AND CAST($2 AS DATE)`,
              `${canonCommoditySql('Commodity')} = $3`,
            ];
            const bParams: Array<string | number> = [boxStart, endDate, commodity];
            if (state !== 'All') {
              bConds.push(`${canonStateSql('State')} = $4`);
              bParams.push(state);
            }
            boxplotStats = await queryDuckDB<Record<string, unknown>>(
              `SELECT
                 ${canonStateSql('State')} AS groupName,
                 COUNT(*)::BIGINT AS records,
                 ROUND(MIN(Modal_Price), 2) AS min,
                 ROUND(QUANTILE_CONT(Modal_Price, 0.25), 2) AS q1,
                 ROUND(MEDIAN(Modal_Price), 2) AS median,
                 ROUND(QUANTILE_CONT(Modal_Price, 0.75), 2) AS q3,
                 ROUND(MAX(Modal_Price), 2) AS max,
                 ROUND(AVG(Modal_Price), 2) AS mean
               FROM read_parquet([${pqList}])
               WHERE ${bConds.join(' AND ')}
               GROUP BY 1
               HAVING COUNT(*) >= 5
               ORDER BY records DESC
               LIMIT 10`,
              bParams
            );
          }
        } else {
          const pqFiles = getParquetGlobForRange(startDate, endDate);
          if (!pqFiles.length) {
            return { series: [], yoy: [], boxplotStats: [] };
          }
          const pqList = pqFiles.map((f) => `'${f.replace(/'/g, "''")}'`).join(', ');
          const conds = [
            `Modal_Price BETWEEN 5 AND 150000`,
            `Arrival_Date BETWEEN CAST($1 AS DATE) AND CAST($2 AS DATE)`,
            `${canonCommoditySql('Commodity')} = $3`,
          ];
          const params: Array<string | number> = [startDate, endDate, commodity];
          let idx = 4;
          if (state !== 'All') {
            conds.push(`${canonStateSql('State')} = $${idx++}`);
            params.push(state);
          }
          if (market !== 'All') {
            conds.push(`TRIM(Market) = $${idx++}`);
            params.push(market);
          }
          const whereSql = `WHERE ${conds.join(' AND ')}`;

          const dateExpr =
            interval === 'daily'
              ? `Arrival_Date::VARCHAR`
              : interval === 'weekly'
                ? `DATE_TRUNC('week', Arrival_Date)::VARCHAR`
                : interval === 'yearly'
                  ? `EXTRACT(YEAR FROM Arrival_Date)::VARCHAR`
                  : `STRFTIME(Arrival_Date, '%Y-%m')`;

          rawSeries = await queryDuckDB(
            `SELECT
               ${dateExpr} AS period,
               ROUND(AVG(Modal_Price), 2) AS avgModal,
               ROUND(MIN(Modal_Price), 2) AS minPrice,
               ROUND(MAX(Modal_Price), 2) AS maxPrice,
               ROUND(COALESCE(STDDEV_SAMP(Modal_Price), 0), 2) AS volatility,
               COUNT(*)::BIGINT AS records
             FROM read_parquet([${pqList}])
             ${whereSql}
             GROUP BY 1
             ORDER BY 1
             LIMIT 1200`,
            params
          );

          yoy = await queryDuckDB<Record<string, unknown>>(
            `SELECT
               EXTRACT(YEAR FROM Arrival_Date)::INTEGER AS year,
               EXTRACT(MONTH FROM Arrival_Date)::INTEGER AS month,
               ROUND(AVG(Modal_Price), 2) AS avgModal
             FROM read_parquet([${pqList}])
             ${whereSql}
             GROUP BY 1, 2
             ORDER BY 1, 2`,
            params
          );

          boxplotStats = await queryDuckDB<Record<string, unknown>>(
            `SELECT
               ${canonStateSql('State')} AS groupName,
               COUNT(*)::BIGINT AS records,
               ROUND(MIN(Modal_Price), 2) AS min,
               ROUND(QUANTILE_CONT(Modal_Price, 0.25), 2) AS q1,
               ROUND(MEDIAN(Modal_Price), 2) AS median,
               ROUND(QUANTILE_CONT(Modal_Price, 0.75), 2) AS q3,
               ROUND(MAX(Modal_Price), 2) AS max,
               ROUND(AVG(Modal_Price), 2) AS mean
             FROM read_parquet([${pqList}])
             ${whereSql}
             GROUP BY 1
             HAVING COUNT(*) >= 5
             ORDER BY records DESC
             LIMIT 10`,
            params
          );
        }

        const series = rawSeries.map((pt, i) => {
          const w3 = rawSeries.slice(Math.max(0, i - 2), i + 1).map((x) => x.avgModal);
          const w7 = rawSeries.slice(Math.max(0, i - 6), i + 1).map((x) => x.avgModal);
          return {
            ...pt,
            ma3: Number(mean(w3).toFixed(2)),
            ma7: Number(mean(w7).toFixed(2)),
            rollingStd: Number(stdDev(w7).toFixed(2)),
          };
        });

        return { series, yoy, boxplotStats };
      }
    );

    res.json(payload);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// 11. Market Comparison Engine & Smart Mandi Finder
apiRouter.get('/market-comparison', async (req: Request, res: Response) => {
  try {
    const commodity = strParam(req.query.commodity, 'Tomato');
    const state = strParam(req.query.state, 'Karnataka');
    const startDate = safeDate(req.query.startDate, '2025-01-01');
    const endDate = safeDate(req.query.endDate, '2026-04-21');
    const marketsParam = strParam(req.query.markets, '');
    const selectedMarkets = marketsParam ? marketsParam.split(',').map((s) => s.trim()).filter(Boolean) : [];

    const payload = await cachedQuery(
      `market-comp:${commodity}:${state}:${startDate}:${endDate}:${marketsParam}`,
      300_000,
      async () => {
        const pqFiles = getParquetGlobForRange(startDate, endDate);
        if (!pqFiles.length) return { rankings: [], historicalComparison: [], smartFindings: [] };
        const pqList = pqFiles.map((f) => `'${f.replace(/'/g, "''")}'`).join(', ');

        const conds = [
          `Modal_Price BETWEEN 5 AND 150000`,
          `Arrival_Date BETWEEN CAST($1 AS DATE) AND CAST($2 AS DATE)`,
          `${canonCommoditySql('Commodity')} = $3`,
        ];
        const params: Array<string | number> = [startDate, endDate, commodity];
        let idx = 4;
        if (state !== 'All') {
          conds.push(`${canonStateSql('State')} = $${idx++}`);
          params.push(state);
        }

        const rankings = await queryDuckDB<Record<string, unknown>>(
          `SELECT
             TRIM(Market) AS market,
             TRIM(District) AS district,
             ${canonStateSql('State')} AS state,
             COUNT(*)::BIGINT AS observations,
             COUNT(DISTINCT Variety)::INTEGER AS varietiesCount,
             ROUND(AVG(Modal_Price), 2) AS avgModal,
             ROUND(MEDIAN(Modal_Price), 2) AS medianModal,
             ROUND(MIN(Min_Price), 2) AS minPrice,
             ROUND(MAX(Max_Price), 2) AS maxPrice,
             ROUND(COALESCE(STDDEV_SAMP(Modal_Price), 0), 2) AS volatility,
             MIN(Arrival_Date)::VARCHAR AS firstDate,
             MAX(Arrival_Date)::VARCHAR AS latestDate,
             ARG_MAX(Modal_Price, Arrival_Date) AS latestModalPrice
           FROM read_parquet([${pqList}])
           WHERE ${conds.join(' AND ')}
           GROUP BY 1, 2, 3
           HAVING COUNT(*) >= 3
           ORDER BY avgModal DESC
           LIMIT 35`,
          params
        );

        const compareMarkets = selectedMarkets.length
          ? selectedMarkets
          : rankings.slice(0, 4).map((r) => String(r.market));

        let historicalComparison: Record<string, unknown>[] = [];
        if (compareMarkets.length > 0) {
          const mPlaceholders = compareMarkets.map((_, i) => `$${idx + i}`).join(', ');
          historicalComparison = await queryDuckDB<Record<string, unknown>>(
            `SELECT
               STRFTIME(Arrival_Date, '%Y-%m') AS period,
               TRIM(Market) AS market,
               ROUND(AVG(Modal_Price), 2) AS avgModal,
               COUNT(*)::BIGINT AS records
             FROM read_parquet([${pqList}])
             WHERE ${conds.join(' AND ')} AND TRIM(Market) IN (${mPlaceholders})
             GROUP BY 1, 2
             ORDER BY 1, 2`,
            [...params, ...compareMarkets]
          );
        }

        const overallAvg = rankings.length ? mean(rankings.map((r) => Number(r.avgModal))) : 0;

        const smartFindings = rankings.slice(0, 5).map((r) => {
          const obs = Number(r.observations);
          const diff = Number(r.avgModal) - overallAvg;
          const caveats: string[] = [];
          if (obs < 15) caveats.push(`Low observation sample (${obs} days)`);
          if (Number(r.varietiesCount) > 1) caveats.push(`${r.varietiesCount} varieties pooled`);
          return {
            market: r.market,
            district: r.district,
            state: r.state,
            avgModal: r.avgModal,
            latestModalPrice: r.latestModalPrice,
            latestDate: r.latestDate,
            observations: obs,
            diffFromPeerAvg: Number(diff.toFixed(2)),
            caveat: caveats.length ? caveats.join(' · ') : 'Consistent multi-day coverage',
          };
        });

        return {
          commodity,
          state,
          overallPeerAvg: Number(overallAvg.toFixed(2)),
          selectedMarkets: compareMarkets,
          rankings,
          historicalComparison,
          smartFindings,
        };
      }
    );

    res.json(payload);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// 12. Seasonal Analytics & Crop Calendar
apiRouter.get('/seasonality', async (req: Request, res: Response) => {
  try {
    const commodity = strParam(req.query.commodity, 'Onion');
    const state = strParam(req.query.state, 'All');

    const conds = [`commodity = $1`];
    const params: string[] = [commodity];
    if (state !== 'All') {
      conds.push(`state = $2`);
      params.push(state);
    }
    const whereSql = `WHERE ${conds.join(' AND ')}`;

    const monthlyRaw = await queryDuckDB<{ month: number; avgModal: number; minPrice: number; maxPrice: number; records: number }>(
      `SELECT
         month,
         ROUND(SUM(avg_modal * records) / NULLIF(SUM(records), 0), 2) AS avgModal,
         ROUND(MIN(min_price), 2) AS minPrice,
         ROUND(MAX(max_price), 2) AS maxPrice,
         SUM(records)::BIGINT AS records
       FROM commodity_monthly_summary
       ${whereSql}
       GROUP BY month
       ORDER BY month`,
      params
    );

    const overallAvg = monthlyRaw.length ? mean(monthlyRaw.map((m) => m.avgModal)) : 1;
    const monthlyIndex = monthlyRaw.map((m) => ({
      monthNum: m.month,
      month: MONTH_NAMES[m.month - 1] ?? String(m.month),
      avgModal: m.avgModal,
      seasonalIndex: Number(((m.avgModal / Math.max(1, overallAvg)) * 100).toFixed(1)),
      records: m.records,
    }));

    const heatmapMatrix = await queryDuckDB<Record<string, unknown>>(
      `SELECT
         year,
         month,
         ROUND(SUM(avg_modal * records) / NULLIF(SUM(records), 0), 2) AS avgModal,
         SUM(records)::BIGINT AS records
       FROM commodity_monthly_summary
       ${whereSql} AND year >= 2015
       GROUP BY year, month
       ORDER BY year, month`,
      params
    );

    const baseName = commodity.split('(')[0].trim();
    const calendar = await queryDuckDB<Record<string, unknown>>(
      `SELECT state, crop, season, primary_category AS category, jan, feb, mar, apr, may, jun, jul, aug, sep, oct, nov, dec
       FROM crop_calendar
       WHERE LOWER(crop) LIKE '%' || LOWER($1) || '%'
       LIMIT 15`,
      [baseName]
    );

    res.json({ commodity, state, monthlyIndex, heatmapMatrix, calendar });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// 13. Market Clustering (K-Means + Elbow + Silhouette + 2D PCA)
apiRouter.get('/market-clusters', async (req: Request, res: Response) => {
  try {
    const state = strParam(req.query.state, 'All');
    const k = Math.max(2, Math.min(8, Number(req.query.k) || 4));

    const conds = [`records >= 500`, `stddev_modal IS NOT NULL`];
    const params: string[] = [];
    if (state !== 'All') {
      conds.push(`state = $1`);
      params.push(state);
    }

    const rows = await queryDuckDB<{
      market: string;
      state: string;
      district: string;
      records: number;
      avg_modal: number;
      median_modal: number;
      stddev_modal: number;
      min_price: number;
      max_price: number;
    }>(
      `SELECT market, state, district, records, avg_modal, median_modal, stddev_modal, min_price, max_price
       FROM market_summary
       WHERE ${conds.join(' AND ')}
       ORDER BY records DESC
       LIMIT 320`,
      params
    );

    if (rows.length < 6) {
      return res.json({ k, silhouetteScore: 0, elbowCurve: [], clusters: [], points: [] });
    }

    const features = rows.map((r) => [
      r.avg_modal,
      r.median_modal,
      r.stddev_modal,
      r.max_price - r.min_price,
      Math.log10(Math.max(1, r.records)),
    ]);

    const { scaled } = standardizeMatrix(features);
    const pca = projectPCA2D(scaled);

    const elbowCurve: Array<{ k: number; inertia: number; silhouette: number }> = [];
    for (let testK = 2; testK <= Math.min(7, rows.length - 1); testK++) {
      const km = runKMeans(scaled, testK, 42);
      const sil = computeSilhouetteScore(scaled, km.labels);
      elbowCurve.push({ k: testK, inertia: Number(km.inertia.toFixed(1)), silhouette: sil });
    }

    const chosen = runKMeans(scaled, k, 42);
    const silhouetteScore = computeSilhouetteScore(scaled, chosen.labels);

    const points = rows.map((r, i) => ({
      market: r.market,
      state: r.state,
      district: r.district,
      clusterId: chosen.labels[i],
      pc1: pca[i][0],
      pc2: pca[i][1],
      avgModal: r.avg_modal,
      medianModal: r.median_modal,
      volatility: r.stddev_modal,
      priceRange: Number((r.max_price - r.min_price).toFixed(2)),
      observations: r.records,
    }));

    const clusterGroups = new Map<number, typeof points>();
    for (const p of points) {
      const list = clusterGroups.get(p.clusterId) ?? [];
      list.push(p);
      clusterGroups.set(p.clusterId, list);
    }

    const clusters = Array.from(clusterGroups.entries())
      .map(([cid, pts]) => {
        const avgModal = Number(mean(pts.map((p) => p.avgModal)).toFixed(2));
        const avgVolatility = Number(mean(pts.map((p) => p.volatility)).toFixed(2));
        const avgRange = Number(mean(pts.map((p) => p.priceRange)).toFixed(2));
        const avgObs = Math.round(mean(pts.map((p) => p.observations)));
        let label = `Cluster ${cid + 1}`;
        if (avgModal > 4200) label = 'High-Value / Cash Crop Hubs';
        else if (avgVolatility > 2200) label = 'High-Volatility Trading Centers';
        else if (avgObs > 30000) label = 'High-Volume Benchmark Mandis';
        else label = 'Regional Staple Markets';
        return {
          clusterId: cid,
          label,
          count: pts.length,
          avgModal,
          avgVolatility,
          avgRange,
          description: `${pts.length} markets · Avg modal ₹${avgModal.toLocaleString('en-IN')}/qtl · Avg volatility ₹${avgVolatility.toLocaleString('en-IN')}`,
        };
      })
      .sort((a, b) => a.clusterId - b.clusterId);

    res.json({ k, silhouetteScore, elbowCurve, clusters, points });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// 14. Anomaly Detection (Isolation Forest + IQR + Rolling Z-Score)
apiRouter.get('/anomalies', async (req: Request, res: Response) => {
  try {
    const commodity = strParam(req.query.commodity, 'Tomato');
    const state = strParam(req.query.state, 'Maharashtra');
    const startDate = safeDate(req.query.startDate, '2024-01-01');
    const endDate = safeDate(req.query.endDate, '2026-04-21');

    const payload = await cachedQuery(
      `anomalies:${commodity}:${state}:${startDate}:${endDate}`,
      300_000,
      async () => {
        const pqFiles = getParquetGlobForRange(startDate, endDate);
        if (!pqFiles.length) return { anomalies: [], timeline: [] };
        const pqList = pqFiles.map((f) => `'${f.replace(/'/g, "''")}'`).join(', ');

        const conds = [
          `Modal_Price BETWEEN 5 AND 150000`,
          `Arrival_Date BETWEEN CAST($1 AS DATE) AND CAST($2 AS DATE)`,
          `${canonCommoditySql('Commodity')} = $3`,
        ];
        const params: Array<string | number> = [startDate, endDate, commodity];
        if (state !== 'All') {
          conds.push(`${canonStateSql('State')} = $4`);
          params.push(state);
        }

        const daily = await queryDuckDB<{
          date: string;
          avgModal: number;
          maxModal: number;
          minModal: number;
          topMarket: string;
          topState: string;
          records: number;
        }>(
          `SELECT
             Arrival_Date::VARCHAR AS date,
             ROUND(AVG(Modal_Price), 2) AS avgModal,
             ROUND(MAX(Modal_Price), 2) AS maxModal,
             ROUND(MIN(Modal_Price), 2) AS minModal,
             ARG_MAX(TRIM(Market), Modal_Price) AS topMarket,
             ARG_MAX(${canonStateSql('State')}, Modal_Price) AS topState,
             COUNT(*)::BIGINT AS records
           FROM read_parquet([${pqList}])
           WHERE ${conds.join(' AND ')}
           GROUP BY Arrival_Date
           ORDER BY Arrival_Date`,
          params
        );

        if (daily.length < 15) {
          return { anomalies: [], timeline: daily, insufficientNote: 'Need at least 15 daily observations.' };
        }

        const prices = daily.map((d) => d.avgModal);
        const sorted = [...prices].sort((a, b) => a - b);
        const q1 = quantile(sorted, 0.25);
        const q3 = quantile(sorted, 0.75);
        const iqr = q3 - q1;
        const lowerFence = q1 - 1.5 * iqr;
        const upperFence = q3 + 1.5 * iqr;

        const rollingBaselines = daily.map((_, i) => {
          const win = prices.slice(Math.max(0, i - 14), i + 1);
          return { m: mean(win), sd: Math.max(1, stdDev(win)) };
        });

        const isoFeatures = daily.map((d, i) => [
          d.avgModal,
          d.avgModal - rollingBaselines[i].m,
          d.maxModal - d.minModal,
        ]);
        const { scaled } = standardizeMatrix(isoFeatures);
        const isoScores = computeIsolationForestScores(scaled, 45, 99);

        const anomalies: Array<Record<string, unknown>> = [];
        const timeline = daily.map((d, i) => {
          const base = rollingBaselines[i].m;
          const z = (d.avgModal - base) / rollingBaselines[i].sd;
          const methods: string[] = [];
          if (d.avgModal > upperFence || d.avgModal < lowerFence) methods.push('IQR Fence');
          if (Math.abs(z) >= 2.2) methods.push('Rolling Z-Score');
          if (isoScores[i] >= 0.62) methods.push('Isolation Forest');

          const isAnomaly = methods.length >= 2 || (Math.abs(z) >= 2.6 && isoScores[i] >= 0.58);
          const deviationPct = base > 0 ? Number((((d.avgModal - base) / base) * 100).toFixed(1)) : 0;

          if (isAnomaly) {
            anomalies.push({
              date: d.date,
              market: d.topMarket,
              state: d.topState,
              commodity,
              observedPrice: d.avgModal,
              baselinePrice: Number(base.toFixed(2)),
              deviationPct,
              direction: d.avgModal >= base ? 'spike' : 'drop',
              methods,
              isolationScore: isoScores[i],
              zScore: Number(z.toFixed(2)),
            });
          }

          return {
            date: d.date,
            avgModal: d.avgModal,
            baseline: Number(base.toFixed(2)),
            isAnomaly,
            isolationScore: isoScores[i],
          };
        });

        anomalies.sort((a, b) => Math.abs(Number(b.deviationPct)) - Math.abs(Number(a.deviationPct)));
        return {
          commodity,
          state,
          iqrBounds: { q1: Number(q1.toFixed(2)), q3: Number(q3.toFixed(2)), lowerFence: Number(lowerFence.toFixed(2)), upperFence: Number(upperFence.toFixed(2)) },
          anomalies: anomalies.slice(0, 60),
          timeline: timeline.slice(-365),
        };
      }
    );

    res.json(payload);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// 15. MSP Intelligence
apiRouter.get('/msp-comparison', async (req: Request, res: Response) => {
  try {
    const crop = strParam(req.query.crop, 'Wheat');
    const supportedCommodities = Object.keys(MSP_TO_MANDI_MAP);
    const mandiCommodities = MSP_TO_MANDI_MAP[crop];

    if (!mandiCommodities) {
      return res.json({
        supportedCommodities,
        selectedCommodity: crop,
        unitNote: 'Rs/Quintal',
        methodologyNote: 'MSP comparison requires matching Fair Average Quality (FAQ) crop definitions.',
        unavailableReason: `No official UPAG MSP schedule is mapped for "${crop}". Only the 23 CACP-mandated field crops with matching AGMARKNET series can be compared reliably.`,
        summary: {
          latestMsp: null,
          latestMarketingYear: null,
          avgMandiModal: null,
          priceDiff: null,
          pctDiff: null,
          aboveMspPct: null,
          belowMspCount: 0,
          totalCompared: 0,
        },
        yearlyComparison: [],
        stateComparison: [],
      });
    }

    const mspRows = await queryDuckDB<{
      crop: string;
      season: string;
      marketing_year: string;
      msp_value: number;
      uom: string;
    }>(
      `SELECT crop, season, marketing_year, msp_value, uom
       FROM msp_schedules
       WHERE crop = $1
       ORDER BY marketing_year`,
      [crop]
    );

    const placeholders = mandiCommodities.map((_, i) => `$${i + 1}`).join(', ');
    const mandiYearly = await queryDuckDB<{
      year: number;
      avgModal: number;
      records: number;
    }>(
      `SELECT
         year,
         ROUND(SUM(avg_modal * records) / NULLIF(SUM(records), 0), 2) AS avgModal,
         SUM(records)::BIGINT AS records
       FROM commodity_monthly_summary
       WHERE commodity IN (${placeholders}) AND year >= 2013
       GROUP BY year
       ORDER BY year`,
      mandiCommodities
    );

    const mandiByYear = new Map(mandiYearly.map((r) => [r.year, r]));
    const yearlyComparison = mspRows.map((m) => {
      const startYr = Number(m.marketing_year.slice(0, 4));
      const mandi = mandiByYear.get(startYr);
      const avgMandiModal = mandi ? mandi.avgModal : null;
      const diff = avgMandiModal !== null ? Number((avgMandiModal - m.msp_value).toFixed(2)) : null;
      const pctDiff = diff !== null ? Number(((diff / m.msp_value) * 100).toFixed(1)) : null;
      return {
        marketingYear: m.marketing_year,
        season: m.season,
        msp: m.msp_value,
        avgMandiModal,
        diff,
        pctDiff,
        aboveMspShare: avgMandiModal !== null ? (avgMandiModal >= m.msp_value ? 100 : 0) : null,
        observations: mandi?.records ?? 0,
      };
    });

    const latestMspRow = mspRows[mspRows.length - 1];
    const latestYearNum = latestMspRow ? Number(latestMspRow.marketing_year.slice(0, 4)) : 2025;
    const compareYear = mandiByYear.has(latestYearNum) ? latestYearNum : Math.max(...Array.from(mandiByYear.keys()), 2024);
    const activeMsp = mspRows.find((r) => Number(r.marketing_year.slice(0, 4)) === compareYear) ?? latestMspRow;

    const stateRows = activeMsp
      ? await queryDuckDB<{ state: string; avgModal: number; observations: number }>(
          `SELECT
             state,
             ROUND(SUM(avg_modal * records) / NULLIF(SUM(records), 0), 2) AS avgModal,
             SUM(records)::BIGINT AS observations
           FROM commodity_monthly_summary
           WHERE commodity IN (${placeholders}) AND year = $${mandiCommodities.length + 1}
           GROUP BY state
           HAVING SUM(records) >= 20
           ORDER BY avgModal DESC`,
          [...mandiCommodities, compareYear]
        )
      : [];

    const stateComparison = activeMsp
      ? stateRows.map((s) => {
          const diff = Number((s.avgModal - activeMsp.msp_value).toFixed(2));
          return {
            state: s.state,
            avgModal: s.avgModal,
            msp: activeMsp.msp_value,
            diff,
            pctDiff: Number(((diff / activeMsp.msp_value) * 100).toFixed(1)),
            aboveMspPct: s.avgModal >= activeMsp.msp_value ? 100 : 0,
            observations: s.observations,
          };
        })
      : [];

    const validYears = yearlyComparison.filter((y) => y.avgMandiModal !== null);
    const aboveCount = stateComparison.filter((s) => s.diff >= 0).length;
    const latestCompared = validYears[validYears.length - 1];

    res.json({
      supportedCommodities,
      selectedCommodity: crop,
      unitNote: 'All comparisons in ₹/Quintal (UPAG FAQ MSP vs AGMARKNET Modal Price).',
      methodologyNote: `Matched UPAG "${crop}" against AGMARKNET series [${mandiCommodities.join(', ')}] for marketing year ${activeMsp?.marketing_year ?? 'N/A'}.`,
      unavailableReason: null,
      summary: {
        latestMsp: activeMsp?.msp_value ?? null,
        latestMarketingYear: activeMsp?.marketing_year ?? null,
        avgMandiModal: latestCompared?.avgMandiModal ?? null,
        priceDiff: latestCompared?.diff ?? null,
        pctDiff: latestCompared?.pctDiff ?? null,
        aboveMspPct: stateComparison.length ? Number(((aboveCount / stateComparison.length) * 100).toFixed(1)) : null,
        belowMspCount: stateComparison.length - aboveCount,
        totalCompared: stateComparison.length,
      },
      yearlyComparison,
      stateComparison,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// 16. Arrivals & Supply Analytics
apiRouter.get('/arrivals', async (req: Request, res: Response) => {
  try {
    const commodity = strParam(req.query.commodity, 'Onion');
    const state = strParam(req.query.state, 'All');

    const meta = await cachedQuery('arrivals_meta_v1', 600_000, async () => {
      const commodities = await queryDuckDB<{ commodity: string }>(
        `SELECT commodity FROM arrivals_monthly GROUP BY commodity ORDER BY SUM(arrivals_t) DESC LIMIT 120`
      );
      const states = await queryDuckDB<{ state: string }>(
        `SELECT DISTINCT state FROM arrivals_monthly ORDER BY state`
      );
      return {
        commodities: commodities.map((c) => c.commodity),
        states: states.map((s) => s.state),
      };
    });

    const baseName = commodity.split('(')[0].trim();
    const conds = [`LOWER(commodity) = LOWER($1)`];
    const params: string[] = [baseName];
    if (state !== 'All') {
      conds.push(`state = $2`);
      params.push(state);
    }

    let monthlyTrends = await queryDuckDB<{
      period: string;
      arrivalsTonnes: number;
      weightedModalPrice: number;
    }>(
      `SELECT
         month AS period,
         ROUND(SUM(arrivals_t), 2) AS arrivalsTonnes,
         ROUND(SUM(price_rs_qtl * arrivals_t) / NULLIF(SUM(arrivals_t), 0), 2) AS weightedModalPrice
       FROM arrivals_monthly
       WHERE ${conds.join(' AND ')}
       GROUP BY month
       ORDER BY month`,
      params
    );

    if (!monthlyTrends.length) {
      return res.json({
        available: false,
        sourceName: 'AGMARKNET State-Monthly Arrivals (herrrickshaw/india-mandi-arrivals)',
        sourceNote: 'Arrivals quantities are measured in Metric Tonnes (MT) from AGMARKNET state-monthly records.',
        unavailableReason: `No verified arrival volume records exist for "${commodity}"${state !== 'All' ? ` in ${state}` : ''}. Price-only datasets cannot be used to infer arrival quantities.`,
        commodities: meta.commodities,
        states: meta.states,
        summary: { totalArrivalsTonnes: 0, avgModalPrice: 0, correlation: null, monthsCovered: 0 },
        monthlyTrends: [],
        stateArrivals: [],
        scatterPoints: [],
      });
    }

    const stateArrivalsRaw = await queryDuckDB<{
      state: string;
      arrivalsTonnes: number;
      weightedModalPrice: number;
    }>(
      `SELECT
         state,
         ROUND(SUM(arrivals_t), 2) AS arrivalsTonnes,
         ROUND(SUM(price_rs_qtl * arrivals_t) / NULLIF(SUM(arrivals_t), 0), 2) AS weightedModalPrice
       FROM arrivals_monthly
       WHERE LOWER(commodity) = LOWER($1)
       GROUP BY state
       ORDER BY arrivalsTonnes DESC`,
      [baseName]
    );

    const totalAllStates = stateArrivalsRaw.reduce((s, r) => s + r.arrivalsTonnes, 0) || 1;
    const stateArrivals = stateArrivalsRaw.map((s) => ({
      ...s,
      sharePct: Number(((s.arrivalsTonnes / totalAllStates) * 100).toFixed(1)),
    }));

    const scatterPoints = await queryDuckDB<Record<string, unknown>>(
      `SELECT state, month AS period, ROUND(arrivals_t, 2) AS arrivalsTonnes, ROUND(price_rs_qtl, 2) AS modalPrice
       FROM arrivals_monthly
       WHERE ${conds.join(' AND ')}
       ORDER BY month DESC
       LIMIT 300`,
      params
    );

    const corr = pearsonCorrelation(
      monthlyTrends.map((m) => m.arrivalsTonnes),
      monthlyTrends.map((m) => m.weightedModalPrice)
    );

    const totalTonnes = monthlyTrends.reduce((s, m) => s + m.arrivalsTonnes, 0);
    const avgPrice = mean(monthlyTrends.map((m) => m.weightedModalPrice));

    res.json({
      available: true,
      sourceName: 'AGMARKNET State-Monthly Arrivals (2019–2026)',
      sourceNote: 'Authentic AGMARKNET state-monthly arrivals in Metric Tonnes paired with arrival-weighted modal prices (₹/qtl).',
      unavailableReason: null,
      commodities: meta.commodities,
      states: meta.states,
      summary: {
        totalArrivalsTonnes: Number(totalTonnes.toFixed(1)),
        avgModalPrice: Number(avgPrice.toFixed(2)),
        correlation: corr !== null ? Number(corr.toFixed(3)) : null,
        monthsCovered: monthlyTrends.length,
      },
      monthlyTrends,
      stateArrivals: stateArrivals.slice(0, 15),
      scatterPoints,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// 17. Commodity Relationships (Correlation Matrix & Scatter Pairs)
apiRouter.get('/relationships', async (req: Request, res: Response) => {
  try {
    const state = strParam(req.query.state, 'All');
    const commoditiesParam = strParam(
      req.query.commodities,
      'Tomato,Onion,Potato,Wheat,Maize,Soybean,Rice,Apple'
    );
    const requested = commoditiesParam
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 10);

    const placeholders = requested.map((_, i) => `$${i + 1}`).join(', ');
    const params: string[] = [...requested];
    let stateSql = '';
    if (state !== 'All') {
      stateSql = `AND state = $${requested.length + 1}`;
      params.push(state);
    }

    const rows = await queryDuckDB<{ commodity: string; ym: string; avgModal: number }>(
      `SELECT
         commodity,
         ym,
         ROUND(SUM(avg_modal * records) / NULLIF(SUM(records), 0), 2) AS avgModal
       FROM commodity_monthly_summary
       WHERE commodity IN (${placeholders}) ${stateSql} AND year >= 2018
       GROUP BY commodity, ym
       ORDER BY ym`,
      params
    );

    const byComm = new Map<string, Map<string, number>>();
    for (const c of requested) byComm.set(c, new Map());
    for (const r of rows) {
      byComm.get(r.commodity)?.set(r.ym, r.avgModal);
    }

    const activeCommodities = requested.filter((c) => (byComm.get(c)?.size ?? 0) >= 6);
    const matrix: Array<{ x: string; y: string; r: number | null; overlapMonths: number }> = [];
    for (const c1 of activeCommodities) {
      for (const c2 of activeCommodities) {
        const m1 = byComm.get(c1)!;
        const m2 = byComm.get(c2)!;
        const commonMonths = Array.from(m1.keys()).filter((k) => m2.has(k));
        const r =
          c1 === c2
            ? 1
            : pearsonCorrelation(
                commonMonths.map((k) => m1.get(k)!),
                commonMonths.map((k) => m2.get(k)!)
              );
        matrix.push({
          x: c1,
          y: c2,
          r: r !== null ? Number(r.toFixed(3)) : null,
          overlapMonths: commonMonths.length,
        });
      }
    }

    // Default scatter pair between first 2 active commodities
    const pairA = strParam(req.query.pairA, activeCommodities[0] ?? 'Tomato');
    const pairB = strParam(req.query.pairB, activeCommodities[1] ?? 'Onion');
    const mA = byComm.get(pairA) ?? new Map<string, number>();
    const mB = byComm.get(pairB) ?? new Map<string, number>();
    const scatterPair = Array.from(mA.keys())
      .filter((k) => mB.has(k))
      .sort()
      .map((ym) => ({ period: ym, xPrice: mA.get(ym)!, yPrice: mB.get(ym)! }));

    res.json({
      commodities: activeCommodities,
      matrix,
      pairA,
      pairB,
      scatterPair,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// 18. Paginated Raw/Cleaned Data Exploration & CSV Export
apiRouter.get('/prices', async (req: Request, res: Response) => {
  try {
    const state = strParam(req.query.state);
    const district = strParam(req.query.district);
    const market = strParam(req.query.market);
    const commodity = strParam(req.query.commodity);
    const search = strParam(req.query.search, '');
    const startDate = safeDate(req.query.startDate, '2025-01-01');
    const endDate = safeDate(req.query.endDate, '2026-04-21');
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(200, Math.max(10, Number(req.query.pageSize) || 50));
    const offset = (page - 1) * pageSize;

    const pqFiles = getParquetGlobForRange(startDate, endDate);
    if (!pqFiles.length) return res.json({ total: 0, page, pageSize, rows: [] });
    const pqList = pqFiles.map((f) => `'${f.replace(/'/g, "''")}'`).join(', ');

    const conds = [`Modal_Price BETWEEN 5 AND 150000`, `Arrival_Date BETWEEN CAST($1 AS DATE) AND CAST($2 AS DATE)`];
    const params: Array<string | number> = [startDate, endDate];
    let idx = 3;
    if (state !== 'All') {
      conds.push(`${canonStateSql('State')} = $${idx++}`);
      params.push(state);
    }
    if (district !== 'All') {
      conds.push(`TRIM(District) = $${idx++}`);
      params.push(district);
    }
    if (market !== 'All') {
      conds.push(`TRIM(Market) = $${idx++}`);
      params.push(market);
    }
    if (commodity !== 'All') {
      conds.push(`${canonCommoditySql('Commodity')} = $${idx++}`);
      params.push(commodity);
    }
    if (search) {
      conds.push(`(LOWER(Market) LIKE '%' || LOWER($${idx}) || '%' OR LOWER(Commodity) LIKE '%' || LOWER($${idx}) || '%' OR LOWER(District) LIKE '%' || LOWER($${idx}) || '%')`);
      params.push(search);
      idx++;
    }

    const whereSql = `WHERE ${conds.join(' AND ')}`;
    const countRow = await queryDuckDB<{ total: number }>(
      `SELECT COUNT(*)::BIGINT AS total FROM read_parquet([${pqList}]) ${whereSql}`,
      params
    );

    const rows = await queryDuckDB<Record<string, unknown>>(
      `SELECT
         ${canonStateSql('State')} AS State,
         TRIM(District) AS District,
         TRIM(Market) AS Market,
         ${canonCommoditySql('Commodity')} AS Commodity,
         COALESCE(Variety, 'Other') AS Variety,
         COALESCE(Grade, 'FAQ') AS Grade,
         Arrival_Date::VARCHAR AS Arrival_Date,
         Min_Price, Max_Price, Modal_Price, Commodity_Code
       FROM read_parquet([${pqList}])
       ${whereSql}
       ORDER BY Arrival_Date DESC
       LIMIT $${idx} OFFSET $${idx + 1}`,
      [...params, pageSize, offset]
    );

    res.json({
      total: Number(countRow[0]?.total ?? 0),
      page,
      pageSize,
      rows,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// 19. ML Forecasting & Model Laboratory (Chronological Split)
async function trainAndEvaluateForecast(params: {
  commodity: string;
  state: string;
  market: string;
  horizonMonths: number;
}) {
  const { commodity, state, market, horizonMonths } = params;
  const conds = [`commodity = $1`];
  const qParams: string[] = [commodity];
  if (state !== 'All') {
    conds.push(`state = $2`);
    qParams.push(state);
  }

  let seriesRows: Array<{ date: string; price: number }> = [];

  if (market !== 'All') {
    const pqFiles = getParquetGlobForRange('2018-01-01', '2026-04-21');
    if (pqFiles.length) {
      const pqList = pqFiles.map((f) => `'${f.replace(/'/g, "''")}'`).join(', ');
      const rows = await queryDuckDB<{ ym: string; price: number }>(
        `SELECT
           STRFTIME(Arrival_Date, '%Y-%m') AS ym,
           ROUND(AVG(Modal_Price), 2) AS price
         FROM read_parquet([${pqList}])
         WHERE ${canonCommoditySql('Commodity')} = $1 AND TRIM(Market) = $2 AND Modal_Price BETWEEN 5 AND 150000
         GROUP BY 1
         ORDER BY 1`,
        [commodity, market]
      );
      seriesRows = rows.map((r) => ({ date: r.ym, price: r.price }));
    }
  } else {
    const rows = await queryDuckDB<{ ym: string; price: number }>(
      `SELECT
         ym,
         ROUND(SUM(avg_modal * records) / NULLIF(SUM(records), 0), 2) AS price
       FROM commodity_monthly_summary
       WHERE ${conds.join(' AND ')}
       GROUP BY ym
       ORDER BY ym`,
      qParams
    );
    seriesRows = rows.map((r) => ({ date: r.ym, price: r.price }));
  }

  if (seriesRows.length < 24) {
    return {
      commodity,
      state,
      market,
      observationsUsed: seriesRows.length,
      trainCount: 0,
      testCount: 0,
      splitDate: '',
      limitations: [
        `Insufficient chronological history (${seriesRows.length} monthly points; at least 24 required for lag features and chronological validation).`,
      ],
      metrics: [],
      series: [],
    };
  }

  // Construct strictly causal lag features (Lag-1, Lag-2, Lag-3, Rolling-3 Mean, Month Sin/Cos)
  const X: number[][] = [];
  const y: number[] = [];
  const dates: string[] = [];
  const naivePredsAll: number[] = [];

  for (let i = 6; i < seriesRows.length; i++) {
    const lag1 = seriesRows[i - 1].price;
    const lag2 = seriesRows[i - 2].price;
    const lag3 = seriesRows[i - 3].price;
    const lag6 = seriesRows[i - 6].price;
    const roll3 = (lag1 + lag2 + lag3) / 3;
    const monthNum = Number(seriesRows[i].date.slice(5, 7));
    const sinM = Math.sin((2 * Math.PI * monthNum) / 12);
    const cosM = Math.cos((2 * Math.PI * monthNum) / 12);

    X.push([lag1, lag2, lag3, lag6, roll3, sinM, cosM]);
    y.push(seriesRows[i].price);
    dates.push(seriesRows[i].date);
    naivePredsAll.push(lag1);
  }

  // Chronological 80/20 split (NO random shuffling)
  const splitIdx = Math.max(12, Math.floor(X.length * 0.8));
  const XTrain = X.slice(0, splitIdx);
  const yTrain = y.slice(0, splitIdx);
  const XTest = X.slice(splitIdx);
  const yTest = y.slice(splitIdx);
  const naiveTest = naivePredsAll.slice(splitIdx);

  // Scale features using ONLY training statistics (prevent data leakage)
  const { scaled: XTrainScaled, means, stds } = standardizeMatrix(XTrain);
  const scaleRow = (row: number[]) => row.map((v, j) => (v - means[j]) / stds[j]);
  const XTestScaled = XTest.map(scaleRow);

  const linW = solveLinearRegression(XTrainScaled, yTrain, 0.5);
  const rfPredict = fitRandomForest(XTrainScaled, yTrain, 24, 4, 42);
  const gbPredict = fitGradientBoosting(XTrainScaled, yTrain, 28, 0.14, 3);

  const linTrain = XTrainScaled.map((r) => predictLinear(linW, r));
  const linTest = XTestScaled.map((r) => predictLinear(linW, r));
  const rfTrain = XTrainScaled.map(rfPredict);
  const rfTest = XTestScaled.map(rfPredict);
  const gbTrain = XTrainScaled.map(gbPredict);
  const gbTest = XTestScaled.map(gbPredict);

  const mNaive = evaluateRegressionMetrics(yTest, naiveTest);
  const mLin = evaluateRegressionMetrics(yTest, linTest);
  const mRf = evaluateRegressionMetrics(yTest, rfTest);
  const mGb = evaluateRegressionMetrics(yTest, gbTest);

  const allModels = [
    { model: 'Naive Persistence (t-1)', ...mNaive },
    { model: 'Linear Regression (Ridge)', ...mLin },
    { model: 'Random Forest Regressor', ...mRf },
    { model: 'Gradient Boosting Regressor', ...mGb },
  ];
  const minRmse = Math.min(...allModels.map((m) => m.rmse));
  const metrics = allModels.map((m) => ({ ...m, isBest: m.rmse === minRmse }));

  const residualSd = Math.max(50, stdDev(yTest.map((actual, i) => actual - gbTest[i])));

  const series: Array<Record<string, unknown>> = dates.map((d, i) => {
    const isTrain = i < splitIdx;
    const tIdx = i - splitIdx;
    return {
      date: d,
      actual: y[i],
      naiveBaseline: isTrain ? null : Number(naiveTest[tIdx].toFixed(2)),
      linearRegression: Number((isTrain ? linTrain[i] : linTest[tIdx]).toFixed(2)),
      randomForest: Number((isTrain ? rfTrain[i] : rfTest[tIdx]).toFixed(2)),
      gradientBoosting: Number((isTrain ? gbTrain[i] : gbTest[tIdx]).toFixed(2)),
      lowerBound: null,
      upperBound: null,
      split: isTrain ? 'train' : 'test',
    };
  });

  // Iterative recursive multi-step forecast for horizonMonths
  const historyPrices = seriesRows.map((r) => r.price);
  let lastYm = seriesRows[seriesRows.length - 1].date;
  for (let h = 1; h <= horizonMonths; h++) {
    const [yrStr, moStr] = lastYm.split('-');
    let yr = Number(yrStr);
    let mo = Number(moStr) + 1;
    if (mo > 12) {
      mo = 1;
      yr++;
    }
    lastYm = `${yr}-${String(mo).padStart(2, '0')}`;

    const n = historyPrices.length;
    const lag1 = historyPrices[n - 1];
    const lag2 = historyPrices[n - 2];
    const lag3 = historyPrices[n - 3];
    const lag6 = historyPrices[n - 6];
    const roll3 = (lag1 + lag2 + lag3) / 3;
    const sinM = Math.sin((2 * Math.PI * mo) / 12);
    const cosM = Math.cos((2 * Math.PI * mo) / 12);
    const featScaled = scaleRow([lag1, lag2, lag3, lag6, roll3, sinM, cosM]);

    const pLin = Math.max(5, predictLinear(linW, featScaled));
    const pRf = Math.max(5, rfPredict(featScaled));
    const pGb = Math.max(5, gbPredict(featScaled));

    historyPrices.push(pGb);
    const band = residualSd * Math.sqrt(h) * 1.28; // ~80% expanding interval

    series.push({
      date: lastYm,
      actual: null,
      naiveBaseline: Number(lag1.toFixed(2)),
      linearRegression: Number(pLin.toFixed(2)),
      randomForest: Number(pRf.toFixed(2)),
      gradientBoosting: Number(pGb.toFixed(2)),
      lowerBound: Number(Math.max(5, pGb - band).toFixed(2)),
      upperBound: Number((pGb + band).toFixed(2)),
      split: 'forecast',
    });
  }

  return {
    commodity,
    state,
    market,
    observationsUsed: seriesRows.length,
    trainCount: XTrain.length,
    testCount: XTest.length,
    splitDate: dates[splitIdx] ?? '',
    limitations: [
      'Chronological 80/20 holdout evaluation only (no future observations leak into training scalers or lag features).',
      'Weather shocks, export bans, and arrival volume spikes are external drivers not captured in univariate price lags.',
      'Forecast uncertainty widens by sqrt(horizon) based on empirical out-of-sample residual dispersion.',
    ],
    metrics,
    series: series.slice(-60),
  };
}

apiRouter.get('/model-metrics', async (req: Request, res: Response) => {
  try {
    const commodity = strParam(req.query.commodity, 'Tomato');
    const state = strParam(req.query.state, 'All');
    const market = strParam(req.query.market, 'All');
    const horizon = Math.max(1, Math.min(12, Number(req.query.horizon) || 6));
    const result = await trainAndEvaluateForecast({ commodity, state, market, horizonMonths: horizon });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

apiRouter.post('/models/train', async (req: Request, res: Response) => {
  try {
    const commodity = strParam(req.body?.commodity, 'Tomato');
    const state = strParam(req.body?.state, 'All');
    const market = strParam(req.body?.market, 'All');
    const horizon = Math.max(1, Math.min(12, Number(req.body?.horizon) || 6));
    const result = await trainAndEvaluateForecast({ commodity, state, market, horizonMonths: horizon });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

apiRouter.post('/models/predict', async (req: Request, res: Response) => {
  try {
    const commodity = strParam(req.body?.commodity, 'Tomato');
    const state = strParam(req.body?.state, 'All');
    const market = strParam(req.body?.market, 'All');
    const horizon = Math.max(1, Math.min(12, Number(req.body?.horizon) || 6));
    const result = await trainAndEvaluateForecast({ commodity, state, market, horizonMonths: horizon });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// 20. Gemini AI Analytical Assistant
apiRouter.post('/ai/insights', async (req: Request, res: Response) => {
  try {
    const result = await generateGroundedMarketInsight({
      question: String(req.body?.question ?? ''),
      state: typeof req.body?.state === 'string' ? req.body.state : 'All',
      commodity: typeof req.body?.commodity === 'string' ? req.body.commodity : 'All',
      startDate: typeof req.body?.startDate === 'string' ? req.body.startDate : undefined,
      endDate: typeof req.body?.endDate === 'string' ? req.body.endDate : undefined,
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});
