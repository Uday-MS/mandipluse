import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDataQualityScore,
  computeIsolationForestScores,
  computeSilhouetteScore,
  evaluateRegressionMetrics,
  fitGradientBoosting,
  fitRandomForest,
  pearsonCorrelation,
  predictLinear,
  projectPCA2D,
  runKMeans,
  solveLinearRegression,
  standardizeMatrix,
} from './mlEngine';

test('standardizeMatrix and projectPCA2D preserve row count and zero-center features', () => {
  const X = [
    [100, 10, 50],
    [200, 20, 60],
    [300, 30, 70],
    [400, 40, 80],
    [500, 50, 90],
  ];
  const { scaled, means } = standardizeMatrix(X);
  assert.equal(scaled.length, 5);
  assert.equal(means[0], 300);
  const meanCol0 = scaled.reduce((s, r) => s + r[0], 0) / scaled.length;
  assert.ok(Math.abs(meanCol0) < 1e-9);

  const pca = projectPCA2D(scaled);
  assert.equal(pca.length, 5);
  assert.equal(pca[0].length, 2);
});

test('runKMeans separates distinct clusters with high silhouette score', () => {
  const clusterA = [
    [0, 0],
    [0.1, 0.2],
    [-0.1, 0.1],
    [0.2, -0.1],
  ];
  const clusterB = [
    [10, 10],
    [10.2, 9.8],
    [9.9, 10.1],
    [10.1, 10.2],
  ];
  const data = [...clusterA, ...clusterB];
  const { labels, inertia } = runKMeans(data, 2, 42);
  assert.equal(labels.length, 8);
  assert.ok(inertia < 1.0);
  // First 4 share label, last 4 share different label
  assert.equal(new Set(labels.slice(0, 4)).size, 1);
  assert.equal(new Set(labels.slice(4, 8)).size, 1);
  assert.notEqual(labels[0], labels[4]);

  const sil = computeSilhouetteScore(data, labels);
  assert.ok(sil > 0.9, `Expected silhouette > 0.9, got ${sil}`);
});

test('Isolation Forest assigns higher anomaly score to extreme outlier', () => {
  const pts: number[][] = [];
  for (let i = 0; i < 40; i++) {
    pts.push([100 + (i % 5), 10 + (i % 3)]);
  }
  pts.push([950, 400]); // Extreme outlier at last index
  const scores = computeIsolationForestScores(pts, 50, 7);
  const normalAvg = scores.slice(0, 40).reduce((s, x) => s + x, 0) / 40;
  const outlierScore = scores[40];
  assert.ok(outlierScore > normalAvg + 0.12, `Outlier ${outlierScore} should exceed normal avg ${normalAvg}`);
});

test('Linear Regression, Random Forest, and Gradient Boosting learn linear/nonlinear signals', () => {
  const X: number[][] = [];
  const y: number[] = [];
  for (let i = 1; i <= 30; i++) {
    X.push([i, i * 2]);
    y.push(10 + 3 * i);
  }
  const w = solveLinearRegression(X, y);
  const linPreds = X.map((row) => predictLinear(w, row));
  const linMetrics = evaluateRegressionMetrics(y, linPreds);
  assert.ok(linMetrics.mae < 1.0, `Expected linear MAE < 1, got ${linMetrics.mae}`);
  assert.ok((linMetrics.r2 ?? 0) > 0.99);

  const rfPredict = fitRandomForest(X, y, 20, 4, 11);
  const rfMetrics = evaluateRegressionMetrics(y, X.map(rfPredict));
  assert.ok((rfMetrics.r2 ?? 0) > 0.9);

  const gbPredict = fitGradientBoosting(X, y, 25, 0.2, 3);
  const gbMetrics = evaluateRegressionMetrics(y, X.map(gbPredict));
  assert.ok((gbMetrics.r2 ?? 0) > 0.95);
});

test('pearsonCorrelation computes exact +1 and -1 relationships', () => {
  assert.ok(Math.abs((pearsonCorrelation([1, 2, 3, 4], [2, 4, 6, 8]) ?? 0) - 1) < 1e-9);
  assert.ok(Math.abs((pearsonCorrelation([1, 2, 3, 4], [8, 6, 4, 2]) ?? 0) + 1) < 1e-9);
});

test('computeDataQualityScore penalizes invalid prices and duplicates transparently', () => {
  const perfect = computeDataQualityScore({
    rawCount: 1000,
    cleanedCount: 1000,
    duplicateCount: 0,
    missingCells: 0,
    totalCells: 11000,
    invalidPrices: 0,
    namingVariationsCount: 0,
  });
  assert.equal(perfect.overall, 100);

  const degraded = computeDataQualityScore({
    rawCount: 1000,
    cleanedCount: 850,
    duplicateCount: 50,
    missingCells: 1100,
    totalCells: 11000,
    invalidPrices: 100,
    namingVariationsCount: 50,
  });
  assert.ok(degraded.overall < 95 && degraded.overall > 80);
});
