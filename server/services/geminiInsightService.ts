import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { queryDuckDB, canonCommoditySql, canonStateSql, getParquetGlobForRange } from '../db.ts';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface InsightRequest {
  question: string;
  state?: string;
  commodity?: string;
  startDate?: string;
  endDate?: string;
}

export interface InsightResponse {
  answer: string;
  model: string;
  groundedContext: {
    summaryStats: Record<string, unknown>[];
    topMarkets: Record<string, unknown>[];
    monthlyTrend: Record<string, unknown>[];
    mspContext: Record<string, unknown>[];
    dataCoverageNote: string;
  };
}

export async function generateGroundedMarketInsight(req: InsightRequest): Promise<InsightResponse> {
  const ai = getGeminiClient();
  if (!ai) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Set GEMINI_API_KEY in Settings > Secrets to enable the AI Analytical Assistant.'
    );
  }

  const question = (req.question || '').trim().slice(0, 600);
  if (!question) {
    throw new Error('Please enter an analytical question.');
  }

  // Extract state/commodity hints from question if not explicitly selected in filters
  const knownStates = await queryDuckDB<{ state: string }>(
    `SELECT DISTINCT state FROM state_yearly_summary ORDER BY state`
  );
  const topCommodities = await queryDuckDB<{ commodity: string }>(
    `SELECT commodity FROM commodity_monthly_summary GROUP BY commodity ORDER BY SUM(records) DESC LIMIT 80`
  );

  const qLower = question.toLowerCase();
  const matchedState =
    req.state && req.state !== 'All'
      ? req.state
      : knownStates.find((s) => qLower.includes(s.state.toLowerCase()))?.state || 'All';

  const matchedCommodity =
    req.commodity && req.commodity !== 'All'
      ? req.commodity
      : topCommodities.find((c) => {
          const base = c.commodity.split('(')[0].trim().toLowerCase();
          return base.length >= 3 && qLower.includes(base);
        })?.commodity || 'All';

  const isoDateRe = /^\d{4}-\d{2}-\d{2}$/;
  const startDate = req.startDate && isoDateRe.test(req.startDate) ? req.startDate : '2024-01-01';
  const endDate = req.endDate && isoDateRe.test(req.endDate) ? req.endDate : '2026-04-21';

  // Retrieve factual context from DuckDB warehouse & Parquet partitions
  const whereClauses: string[] = [];
  const params: Array<string | number> = [];
  let pIdx = 1;

  if (matchedState !== 'All') {
    whereClauses.push(`state = $${pIdx++}`);
    params.push(matchedState);
  }
  if (matchedCommodity !== 'All') {
    whereClauses.push(`commodity = $${pIdx++}`);
    params.push(matchedCommodity);
  }
  const whereSql = whereClauses.length ? `WHERE ${whereClauses.join(' AND ')}` : '';

  const summaryStats = await queryDuckDB(
    `SELECT
       COUNT(DISTINCT commodity) AS commodities_matched,
       COUNT(DISTINCT state) AS states_matched,
       SUM(records)::BIGINT AS total_observations,
       ROUND(AVG(avg_modal), 2) AS avg_modal_price,
       ROUND(MIN(min_price), 2) AS min_price,
       ROUND(MAX(max_price), 2) AS max_price,
       MIN(ym) AS earliest_month,
       MAX(ym) AS latest_month
     FROM commodity_monthly_summary
     ${whereSql}`,
    params
  );

  const monthlyTrend = await queryDuckDB(
    `SELECT
       ym AS month,
       SUM(records)::BIGINT AS observations,
       ROUND(SUM(avg_modal * records) / NULLIF(SUM(records), 0), 2) AS weighted_avg_modal,
       ROUND(AVG(stddev_modal), 2) AS avg_volatility
     FROM commodity_monthly_summary
     ${whereSql}
     GROUP BY ym
     ORDER BY ym DESC
     LIMIT 18`,
    params
  );

  // Top markets from raw Parquet partition if commodity/state specified, else from market_summary
  let topMarkets: Record<string, unknown>[] = [];
  if (matchedCommodity !== 'All' || matchedState !== 'All') {
    const pqFiles = getParquetGlobForRange(startDate, endDate);
    if (pqFiles.length > 0) {
      const pqList = pqFiles.map((f) => `'${f.replace(/'/g, "''")}'`).join(', ');
      const pqConds = [
        `Modal_Price BETWEEN 5 AND 150000`,
        `Arrival_Date BETWEEN CAST($1 AS DATE) AND CAST($2 AS DATE)`,
      ];
      const pqParams: Array<string | number> = [startDate, endDate];
      let idx = 3;
      if (matchedState !== 'All') {
        pqConds.push(`${canonStateSql('State')} = $${idx++}`);
        pqParams.push(matchedState);
      }
      if (matchedCommodity !== 'All') {
        pqConds.push(`${canonCommoditySql('Commodity')} = $${idx++}`);
        pqParams.push(matchedCommodity);
      }
      topMarkets = await queryDuckDB(
        `SELECT
           TRIM(Market) AS market,
           TRIM(District) AS district,
           ${canonStateSql('State')} AS state,
           COUNT(*)::BIGINT AS observations,
           ROUND(AVG(Modal_Price), 2) AS avg_modal_price,
           ROUND(STDDEV_SAMP(Modal_Price), 2) AS volatility,
           MAX(Arrival_Date)::VARCHAR AS latest_date
         FROM read_parquet([${pqList}])
         WHERE ${pqConds.join(' AND ')}
         GROUP BY 1, 2, 3
         HAVING COUNT(*) >= 3
         ORDER BY avg_modal_price DESC
         LIMIT 12`,
        pqParams
      );
    }
  } else {
    topMarkets = await queryDuckDB(
      `SELECT market, district, state, records AS observations, avg_modal AS avg_modal_price, stddev_modal AS volatility, max_date AS latest_date
       FROM market_summary
       ORDER BY records DESC
       LIMIT 12`
    );
  }

  let mspContext: Record<string, unknown>[] = [];
  if (matchedCommodity !== 'All') {
    const baseName = matchedCommodity.split('(')[0].trim();
    mspContext = await queryDuckDB(
      `SELECT crop, season, marketing_year, msp_value, uom
       FROM msp_schedules
       WHERE LOWER(crop) LIKE '%' || LOWER($1) || '%'
       ORDER BY marketing_year DESC
       LIMIT 6`,
      [baseName]
    );
  }

  const contextPayload = {
    resolvedFilters: {
      state: matchedState,
      commodity: matchedCommodity,
      dateWindow: `${startDate} to ${endDate}`,
    },
    summaryStats,
    recentMonthlyTrend: monthlyTrend.reverse(),
    topMarketsByAvgModalPrice: topMarkets,
    mspScheduleContext: mspContext,
  };

  const systemInstruction = [
    'You are the MandiPulse Agricultural Market Intelligence Assistant.',
    'STRICT GROUNDING RULES:',
    '1. Answer ONLY using the factual DuckDB query results provided in the JSON context.',
    '2. Never invent prices, percentages, market names, predictions, or statistics not present in the context.',
    '3. Always cite units as ₹/qtl (Indian Rupees per Quintal) and specify the exact state, commodity, and date coverage from the context.',
    '4. If the retrieved context shows 0 observations or insufficient data to answer a part of the question, explicitly state that the dataset lacks records for that slice.',
    '5. Keep the explanation concise, structured, and actionable for agricultural analysts, traders, and policymakers.',
  ].join('\n');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `User Question: ${question}\n\nVerified Backend Query Context (JSON):\n${JSON.stringify(contextPayload, null, 2)}`,
    config: {
      systemInstruction,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  });

  return {
    answer: response.text || 'Unable to generate insight from the retrieved context.',
    model: 'gemini-4-hydrogen',
    groundedContext: {
      summaryStats,
      topMarkets,
      monthlyTrend,
      mspContext,
      dataCoverageNote: `Grounded on AGMARKNET Parquet + UPAG MSP warehouse (Filter: State=${matchedState}, Commodity=${matchedCommodity}, Window=${startDate}..${endDate}).`,
    },
  };
}
