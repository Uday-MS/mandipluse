export type NavPageId =
  | 'overview'
  | 'national-explorer'
  | 'commodity-intelligence'
  | 'price-trends'
  | 'market-comparison'
  | 'geographic-intelligence'
  | 'seasonal-analytics'
  | 'market-clustering'
  | 'anomaly-detection'
  | 'price-prediction'
  | 'msp-intelligence'
  | 'arrivals-supply'
  | 'commodity-relationships'
  | 'data-exploration'
  | 'data-quality'
  | 'ml-laboratory'
  | 'reports-exports'
  | 'about'
  | 'workspace'
  | 'account';

export interface GlobalFilters {
  state: string;
  district: string;
  market: string;
  commodity: string;
  variety: string;
  grade: string;
  startDate: string;
  endDate: string;
  search: string;
}

export interface OverviewData {
  kpis: {
    totalRecords: number;
    statesCount: number;
    districtsCount: number;
    marketsCount: number;
    commoditiesCount: number;
    minDate: string;
    maxDate: string;
    avgModalPrice: number;
    highestObservedPrice: number;
    lowestObservedPrice: number;
    anomalyCount: number;
  };
  priceTimeline: Array<{
    period: string;
    avgModal: number;
    avgMin: number;
    avgMax: number;
    records: number;
  }>;
  stateComparison: Array<{
    state: string;
    avgModal: number;
    marketsCount: number;
    records: number;
  }>;
  topCommodities: Array<{
    commodity: string;
    avgModal: number;
    minPrice: number;
    maxPrice: number;
    records: number;
    volatilityPct: number;
  }>;
  priceDistribution: Array<{
    bucket: string;
    rangeStart: number;
    rangeEnd: number;
    count: number;
  }>;
  monthlySeasonality: Array<{
    monthNum: number;
    month: string;
    avgModal: number;
    records: number;
  }>;
  yearlyCoverage: Array<{
    year: number;
    records: number;
    markets: number;
    commodities: number;
  }>;
  recentObservations: PriceRecord[];
  attribution: DatasetAttribution;
}

export interface PriceRecord {
  State: string;
  District: string;
  Market: string;
  Commodity: string;
  Variety: string;
  Grade: string;
  Arrival_Date: string;
  Min_Price: number;
  Max_Price: number;
  Modal_Price: number;
  Commodity_Code: number;
}

export interface DatasetAttribution {
  primarySource: string;
  primaryUrl: string;
  arrivalsSource: string;
  mspSource: string;
  license: string;
  lastModified: string;
  processedAt: string;
  totalRawRecords: number;
  totalCleanedRecords: number;
}

export interface FilterOptions {
  states: string[];
  districts: string[];
  markets: string[];
  commodities: Array<{ commodity: string; records: number }>;
  varieties: string[];
  grades: string[];
  minDate: string;
  maxDate: string;
}

export interface DataQualityReport {
  originalRecordCount: number;
  processedRecordCount: number;
  duplicateCount: number;
  missingValueStats: Array<{ column: string; missingCount: number; missingPct: number }>;
  invalidPriceRecords: number;
  dateParsingErrors: number;
  outlierCount: number;
  commodityNamingVariations: Array<{ rawVariant: string; canonicalName: string; records: number }>;
  marketNamingVariations: Array<{ rawVariant: string; canonicalName: string; records: number }>;
  yearlyCompleteness: Array<{
    year: number;
    rawRecords: number;
    cleanedRecords: number;
    validPct: number;
    missingPriceCount: number;
    outlierCount: number;
  }>;
  qualityScore: {
    overall: number;
    completeness: number;
    validity: number;
    uniqueness: number;
    consistency: number;
    methodology: string;
  };
  operationsLog: Array<{
    step: string;
    description: string;
    affectedRows: number;
    timestamp: string;
  }>;
  coverageMeta?: {
    earliestDailyDate: string;
    latestDailyDate: string;
    datasetRefreshDate: string;
    presentYears: number[];
    missingYears: number[];
    arrivalsCoverage: string;
    mspCoverage: string;
  };
}

export interface ClusterResult {
  k: number;
  silhouetteScore: number;
  elbowCurve: Array<{ k: number; inertia: number; silhouette: number }>;
  clusters: Array<{
    clusterId: number;
    label: string;
    count: number;
    avgModal: number;
    avgVolatility: number;
    avgRange: number;
    description: string;
  }>;
  points: Array<{
    market: string;
    state: string;
    district: string;
    clusterId: number;
    pc1: number;
    pc2: number;
    avgModal: number;
    medianModal: number;
    volatility: number;
    priceRange: number;
    observations: number;
  }>;
}

export interface AnomalyItem {
  date: string;
  market: string;
  state: string;
  commodity: string;
  observedPrice: number;
  baselinePrice: number;
  deviationPct: number;
  direction: 'spike' | 'drop';
  methods: string[];
  isolationScore: number;
  zScore: number;
}

export interface ForecastResponse {
  commodity: string;
  state: string;
  market: string;
  observationsUsed: number;
  trainCount: number;
  testCount: number;
  splitDate: string;
  limitations: string[];
  metrics: Array<{
    model: string;
    mae: number;
    rmse: number;
    r2: number | null;
    mape: number | null;
    isBest: boolean;
  }>;
  series: Array<{
    date: string;
    actual: number | null;
    naiveBaseline: number | null;
    linearRegression: number | null;
    randomForest: number | null;
    gradientBoosting: number | null;
    lowerBound: number | null;
    upperBound: number | null;
    split: 'train' | 'test' | 'forecast';
  }>;
}

export interface MspComparisonResponse {
  supportedCommodities: string[];
  selectedCommodity: string;
  unitNote: string;
  methodologyNote: string;
  unavailableReason: string | null;
  summary: {
    latestMsp: number | null;
    latestMarketingYear: string | null;
    avgMandiModal: number | null;
    priceDiff: number | null;
    pctDiff: number | null;
    aboveMspPct: number | null;
    belowMspCount: number;
    totalCompared: number;
  };
  yearlyComparison: Array<{
    marketingYear: string;
    season: string;
    msp: number;
    avgMandiModal: number | null;
    diff: number | null;
    pctDiff: number | null;
    aboveMspShare: number | null;
    observations: number;
  }>;
  stateComparison: Array<{
    state: string;
    avgModal: number;
    msp: number;
    diff: number;
    pctDiff: number;
    aboveMspPct: number;
    observations: number;
  }>;
}

export interface ArrivalsResponse {
  available: boolean;
  sourceName: string;
  sourceNote: string;
  unavailableReason: string | null;
  commodities: string[];
  states: string[];
  summary: {
    totalArrivalsTonnes: number;
    avgModalPrice: number;
    correlation: number | null;
    monthsCovered: number;
  };
  monthlyTrends: Array<{
    period: string;
    arrivalsTonnes: number;
    weightedModalPrice: number;
  }>;
  stateArrivals: Array<{
    state: string;
    arrivalsTonnes: number;
    weightedModalPrice: number;
    sharePct: number;
  }>;
  scatterPoints: Array<{
    state: string;
    period: string;
    arrivalsTonnes: number;
    modalPrice: number;
  }>;
}
