/**
 * Pure, deterministic analytical & machine learning algorithms used by MandiPulse.
 * Decoupled from UI and DuckDB IO so every mathematical step can be unit-tested.
 */

export function mean(arr: number[]): number {
  if (!arr.length) return 0;
  let sum = 0;
  for (let i = 0; i < arr.length; i++) sum += arr[i];
  return sum / arr.length;
}

export function stdDev(arr: number[]): number {
  if (arr.length < 2) return 0;
  const m = mean(arr);
  let sq = 0;
  for (let i = 0; i < arr.length; i++) {
    const d = arr[i] - m;
    sq += d * d;
  }
  return Math.sqrt(sq / arr.length);
}

export function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (sorted[base + 1] !== undefined) {
    return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
  }
  return sorted[base];
}

export function pearsonCorrelation(x: number[], y: number[]): number | null {
  if (x.length !== y.length || x.length < 3) return null;
  const mx = mean(x);
  const my = mean(y);
  let num = 0;
  let dx2 = 0;
  let dy2 = 0;
  for (let i = 0; i < x.length; i++) {
    const dx = x[i] - mx;
    const dy = y[i] - my;
    num += dx * dy;
    dx2 += dx * dx;
    dy2 += dy * dy;
  }
  const denom = Math.sqrt(dx2 * dy2);
  if (denom === 0) return null;
  return num / denom;
}

// ---------- StandardScaler & 2D PCA ----------

export function standardizeMatrix(matrix: number[][]): {
  scaled: number[][];
  means: number[];
  stds: number[];
} {
  if (!matrix.length) return { scaled: [], means: [], stds: [] };
  const cols = matrix[0].length;
  const means = new Array<number>(cols).fill(0);
  const stds = new Array<number>(cols).fill(1);
  for (let c = 0; c < cols; c++) {
    const col = matrix.map((r) => r[c]);
    means[c] = mean(col);
    const s = stdDev(col);
    stds[c] = s > 1e-9 ? s : 1;
  }
  const scaled = matrix.map((row) => row.map((v, c) => (v - means[c]) / stds[c]));
  return { scaled, means, stds };
}

function powerIterationTopEigenvector(cov: number[][], iterations = 50): { vec: number[]; val: number } {
  const d = cov.length;
  let v = new Array<number>(d).fill(0).map((_, i) => (i === 0 ? 1 : 0.37 / (i + 1)));
  const norm0 = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  v = v.map((x) => x / norm0);

  let eigenvalue = 0;
  for (let it = 0; it < iterations; it++) {
    const w = new Array<number>(d).fill(0);
    for (let i = 0; i < d; i++) {
      let s = 0;
      for (let j = 0; j < d; j++) s += cov[i][j] * v[j];
      w[i] = s;
    }
    const norm = Math.sqrt(w.reduce((s, x) => s + x * x, 0));
    if (norm < 1e-12) break;
    eigenvalue = norm;
    v = w.map((x) => x / norm);
  }
  return { vec: v, val: eigenvalue };
}

export function projectPCA2D(scaled: number[][]): Array<[number, number]> {
  if (!scaled.length) return [];
  const n = scaled.length;
  const d = scaled[0].length;
  if (d < 2) return scaled.map((r) => [r[0] ?? 0, 0]);

  const cov: number[][] = Array.from({ length: d }, () => new Array<number>(d).fill(0));
  for (let i = 0; i < d; i++) {
    for (let j = i; j < d; j++) {
      let s = 0;
      for (let r = 0; r < n; r++) s += scaled[r][i] * scaled[r][j];
      cov[i][j] = s / Math.max(1, n - 1);
      cov[j][i] = cov[i][j];
    }
  }

  const pc1 = powerIterationTopEigenvector(cov);
  const deflated: number[][] = cov.map((row, i) =>
    row.map((val, j) => val - pc1.val * pc1.vec[i] * pc1.vec[j])
  );
  const pc2 = powerIterationTopEigenvector(deflated);

  return scaled.map((row) => {
    let x = 0;
    let y = 0;
    for (let j = 0; j < d; j++) {
      x += row[j] * pc1.vec[j];
      y += row[j] * pc2.vec[j];
    }
    return [Number(x.toFixed(4)), Number(y.toFixed(4))];
  });
}

// ---------- Deterministic K-Means + Silhouette ----------

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function sqDist(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    s += d * d;
  }
  return s;
}

export function runKMeans(
  data: number[][],
  k: number,
  seed = 42,
  maxIter = 40
): { labels: number[]; centroids: number[][]; inertia: number } {
  if (!data.length) return { labels: [], centroids: [], inertia: 0 };
  const clampedK = Math.max(1, Math.min(k, data.length));
  const rand = seededRandom(seed);
  const dims = data[0].length;

  // K-Means++ initialization
  const centroids: number[][] = [];
  centroids.push([...data[Math.floor(rand() * data.length)]]);
  while (centroids.length < clampedK) {
    const dists = data.map((pt) => {
      let minD = Infinity;
      for (const c of centroids) {
        const d = sqDist(pt, c);
        if (d < minD) minD = d;
      }
      return minD;
    });
    const total = dists.reduce((s, x) => s + x, 0);
    if (total <= 0) {
      centroids.push([...data[centroids.length % data.length]]);
      continue;
    }
    let threshold = rand() * total;
    let chosen = 0;
    for (let i = 0; i < dists.length; i++) {
      threshold -= dists[i];
      if (threshold <= 0) {
        chosen = i;
        break;
      }
    }
    centroids.push([...data[chosen]]);
  }

  let labels = new Array<number>(data.length).fill(0);
  for (let iter = 0; iter < maxIter; iter++) {
    let changed = false;
    for (let i = 0; i < data.length; i++) {
      let bestC = 0;
      let bestD = Infinity;
      for (let c = 0; c < clampedK; c++) {
        const d = sqDist(data[i], centroids[c]);
        if (d < bestD) {
          bestD = d;
          bestC = c;
        }
      }
      if (labels[i] !== bestC) {
        labels[i] = bestC;
        changed = true;
      }
    }

    const sums: number[][] = Array.from({ length: clampedK }, () => new Array<number>(dims).fill(0));
    const counts = new Array<number>(clampedK).fill(0);
    for (let i = 0; i < data.length; i++) {
      const c = labels[i];
      counts[c]++;
      for (let d = 0; d < dims; d++) sums[c][d] += data[i][d];
    }
    for (let c = 0; c < clampedK; c++) {
      if (counts[c] > 0) {
        for (let d = 0; d < dims; d++) centroids[c][d] = sums[c][d] / counts[c];
      }
    }
    if (!changed) break;
  }

  let inertia = 0;
  for (let i = 0; i < data.length; i++) {
    inertia += sqDist(data[i], centroids[labels[i]]);
  }
  return { labels, centroids, inertia };
}

export function computeSilhouetteScore(data: number[][], labels: number[]): number {
  const n = data.length;
  const uniqueClusters = Array.from(new Set(labels));
  if (n < 3 || uniqueClusters.length < 2) return 0;

  // Subsample up to 250 points deterministically if large for O(N^2) speed
  const step = Math.max(1, Math.floor(n / 250));
  const indices: number[] = [];
  for (let i = 0; i < n; i += step) indices.push(i);

  let totalScore = 0;
  for (const i of indices) {
    const ci = labels[i];
    let aSum = 0;
    let aCount = 0;
    const bSums = new Map<number, { sum: number; count: number }>();

    for (const j of indices) {
      if (i === j) continue;
      const dist = Math.sqrt(sqDist(data[i], data[j]));
      const cj = labels[j];
      if (cj === ci) {
        aSum += dist;
        aCount++;
      } else {
        const prev = bSums.get(cj) ?? { sum: 0, count: 0 };
        prev.sum += dist;
        prev.count++;
        bSums.set(cj, prev);
      }
    }

    const a = aCount > 0 ? aSum / aCount : 0;
    let b = Infinity;
    for (const entry of bSums.values()) {
      const avg = entry.sum / entry.count;
      if (avg < b) b = avg;
    }
    if (!Number.isFinite(b)) continue;
    const denom = Math.max(a, b);
    totalScore += denom > 0 ? (b - a) / denom : 0;
  }
  return Number((totalScore / indices.length).toFixed(4));
}

// ---------- Anomaly Detection (IQR + Rolling Z + Isolation Forest) ----------

interface IsoNode {
  splitFeature: number;
  splitValue: number;
  left: IsoNode | null;
  right: IsoNode | null;
  size: number;
}

function cFactor(n: number): number {
  if (n <= 1) return 0;
  if (n === 2) return 1;
  return 2 * (Math.log(n - 1) + 0.5772156649) - (2 * (n - 1)) / n;
}

function buildIsoTree(
  points: number[][],
  height: number,
  maxHeight: number,
  rand: () => number
): IsoNode {
  if (height >= maxHeight || points.length <= 1) {
    return { splitFeature: 0, splitValue: 0, left: null, right: null, size: points.length };
  }
  const dims = points[0].length;
  const feat = Math.floor(rand() * dims);
  let minV = Infinity;
  let maxV = -Infinity;
  for (const p of points) {
    if (p[feat] < minV) minV = p[feat];
    if (p[feat] > maxV) maxV = p[feat];
  }
  if (maxV - minV < 1e-9) {
    return { splitFeature: 0, splitValue: 0, left: null, right: null, size: points.length };
  }
  const splitVal = minV + rand() * (maxV - minV);
  const leftPts: number[][] = [];
  const rightPts: number[][] = [];
  for (const p of points) {
    if (p[feat] < splitVal) leftPts.push(p);
    else rightPts.push(p);
  }
  return {
    splitFeature: feat,
    splitValue: splitVal,
    left: buildIsoTree(leftPts, height + 1, maxHeight, rand),
    right: buildIsoTree(rightPts, height + 1, maxHeight, rand),
    size: points.length,
  };
}

function pathLength(point: number[], node: IsoNode, currentHeight: number): number {
  if (!node.left || !node.right) {
    return currentHeight + cFactor(node.size);
  }
  if (point[node.splitFeature] < node.splitValue) {
    return pathLength(point, node.left, currentHeight + 1);
  }
  return pathLength(point, node.right, currentHeight + 1);
}

export function computeIsolationForestScores(features: number[][], numTrees = 40, seed = 101): number[] {
  if (features.length < 4) return features.map(() => 0.5);
  const rand = seededRandom(seed);
  const sampleSize = Math.min(128, features.length);
  const maxHeight = Math.ceil(Math.log2(sampleSize));
  const trees: IsoNode[] = [];

  for (let t = 0; t < numTrees; t++) {
    const sample: number[][] = [];
    for (let i = 0; i < sampleSize; i++) {
      sample.push(features[Math.floor(rand() * features.length)]);
    }
    trees.push(buildIsoTree(sample, 0, maxHeight, rand));
  }

  const cNorm = cFactor(sampleSize) || 1;
  return features.map((pt) => {
    let avgPath = 0;
    for (const tree of trees) avgPath += pathLength(pt, tree, 0);
    avgPath /= trees.length;
    const score = Math.pow(2, -avgPath / cNorm);
    return Number(score.toFixed(4));
  });
}

// ---------- Chronological ML Models (Linear, Random Forest, GBR) ----------

export function solveLinearRegression(X: number[][], y: number[], ridge = 1e-2): number[] {
  if (!X.length) return [];
  const n = X.length;
  const p = X[0].length + 1; // +1 for intercept
  const Xa = X.map((r) => [1, ...r]);

  // Build (X^T X + ridge*I) and X^T y
  const A: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  const b = new Array<number>(p).fill(0);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < p; j++) {
      b[j] += Xa[i][j] * y[i];
      for (let k = j; k < p; k++) {
        A[j][k] += Xa[i][j] * Xa[i][k];
      }
    }
  }
  for (let j = 0; j < p; j++) {
    for (let k = 0; k < j; k++) A[j][k] = A[k][j];
    if (j > 0) A[j][j] += ridge;
  }

  // Gaussian elimination with partial pivoting
  const aug = A.map((row, idx) => [...row, b[idx]]);
  for (let col = 0; col < p; col++) {
    let pivot = col;
    for (let row = col + 1; row < p; row++) {
      if (Math.abs(aug[row][col]) > Math.abs(aug[pivot][col])) pivot = row;
    }
    [aug[col], aug[pivot]] = [aug[pivot], aug[col]];
    const diag = Math.abs(aug[col][col]) < 1e-10 ? 1e-10 : aug[col][col];
    for (let k = col; k <= p; k++) aug[col][k] /= diag;
    for (let row = 0; row < p; row++) {
      if (row === col) continue;
      const factor = aug[row][col];
      for (let k = col; k <= p; k++) aug[row][k] -= factor * aug[col][k];
    }
  }
  return aug.map((row) => row[p]);
}

export function predictLinear(weights: number[], x: number[]): number {
  if (!weights.length) return 0;
  let s = weights[0];
  for (let i = 0; i < x.length; i++) s += (weights[i + 1] ?? 0) * x[i];
  return s;
}

interface TreeNode {
  feature: number;
  threshold: number;
  left: TreeNode | null;
  right: TreeNode | null;
  value: number;
}

function fitRegressionTree(
  X: number[][],
  y: number[],
  depth: number,
  maxDepth: number,
  minSamplesLeaf: number,
  featureSubset?: number[]
): TreeNode {
  const avg = mean(y);
  if (depth >= maxDepth || y.length < minSamplesLeaf * 2) {
    return { feature: -1, threshold: 0, left: null, right: null, value: avg };
  }
  const nFeatures = X[0].length;
  const candidates = featureSubset ?? Array.from({ length: nFeatures }, (_, i) => i);

  let bestFeature = -1;
  let bestThreshold = 0;
  let bestLoss = Infinity;

  for (const f of candidates) {
    const vals = Array.from(new Set(X.map((r) => r[f]))).sort((a, b) => a - b);
    if (vals.length < 2) continue;
    const step = Math.max(1, Math.floor(vals.length / 12));
    for (let i = 0; i < vals.length - 1; i += step) {
      const thresh = (vals[i] + vals[i + 1]) / 2;
      const leftY: number[] = [];
      const rightY: number[] = [];
      for (let r = 0; r < X.length; r++) {
        if (X[r][f] <= thresh) leftY.push(y[r]);
        else rightY.push(y[r]);
      }
      if (leftY.length < minSamplesLeaf || rightY.length < minSamplesLeaf) continue;
      const lm = mean(leftY);
      const rm = mean(rightY);
      let loss = 0;
      for (const v of leftY) loss += (v - lm) * (v - lm);
      for (const v of rightY) loss += (v - rm) * (v - rm);
      if (loss < bestLoss) {
        bestLoss = loss;
        bestFeature = f;
        bestThreshold = thresh;
      }
    }
  }

  if (bestFeature === -1) {
    return { feature: -1, threshold: 0, left: null, right: null, value: avg };
  }

  const lx: number[][] = [];
  const ly: number[] = [];
  const rx: number[][] = [];
  const ry: number[] = [];
  for (let i = 0; i < X.length; i++) {
    if (X[i][bestFeature] <= bestThreshold) {
      lx.push(X[i]);
      ly.push(y[i]);
    } else {
      rx.push(X[i]);
      ry.push(y[i]);
    }
  }

  return {
    feature: bestFeature,
    threshold: bestThreshold,
    left: fitRegressionTree(lx, ly, depth + 1, maxDepth, minSamplesLeaf, featureSubset),
    right: fitRegressionTree(rx, ry, depth + 1, maxDepth, minSamplesLeaf, featureSubset),
    value: avg,
  };
}

function predictTree(node: TreeNode, x: number[]): number {
  if (node.feature === -1 || !node.left || !node.right) return node.value;
  return x[node.feature] <= node.threshold
    ? predictTree(node.left, x)
    : predictTree(node.right, x);
}

export function fitRandomForest(
  X: number[][],
  y: number[],
  nTrees = 18,
  maxDepth = 4,
  seed = 77
): (x: number[]) => number {
  if (!X.length) return () => 0;
  const rand = seededRandom(seed);
  const n = X.length;
  const d = X[0].length;
  const mtry = Math.max(2, Math.ceil(Math.sqrt(d)));
  const trees: TreeNode[] = [];

  for (let t = 0; t < nTrees; t++) {
    const bx: number[][] = [];
    const by: number[] = [];
    for (let i = 0; i < n; i++) {
      const idx = Math.floor(rand() * n);
      bx.push(X[idx]);
      by.push(y[idx]);
    }
    const allF = Array.from({ length: d }, (_, i) => i);
    for (let i = allF.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [allF[i], allF[j]] = [allF[j], allF[i]];
    }
    trees.push(fitRegressionTree(bx, by, 0, maxDepth, 3, allF.slice(0, mtry)));
  }

  return (x: number[]) => {
    let s = 0;
    for (const tree of trees) s += predictTree(tree, x);
    return s / trees.length;
  };
}

export function fitGradientBoosting(
  X: number[][],
  y: number[],
  nEstimators = 25,
  learningRate = 0.12,
  maxDepth = 3
): (x: number[]) => number {
  if (!X.length) return () => 0;
  const base = mean(y);
  const preds = new Array<number>(y.length).fill(base);
  const trees: TreeNode[] = [];

  for (let m = 0; m < nEstimators; m++) {
    const residuals = y.map((yi, idx) => yi - preds[idx]);
    const tree = fitRegressionTree(X, residuals, 0, maxDepth, 3);
    trees.push(tree);
    for (let i = 0; i < X.length; i++) {
      preds[i] += learningRate * predictTree(tree, X[i]);
    }
  }

  return (x: number[]) => {
    let s = base;
    for (const tree of trees) s += learningRate * predictTree(tree, x);
    return s;
  };
}

export function evaluateRegressionMetrics(
  actual: number[],
  predicted: number[]
): { mae: number; rmse: number; r2: number | null; mape: number | null } {
  if (!actual.length || actual.length !== predicted.length) {
    return { mae: 0, rmse: 0, r2: null, mape: null };
  }
  let absErr = 0;
  let sqErr = 0;
  let pctErr = 0;
  let pctCount = 0;
  const avgY = mean(actual);
  let ssTot = 0;

  for (let i = 0; i < actual.length; i++) {
    const err = actual[i] - predicted[i];
    absErr += Math.abs(err);
    sqErr += err * err;
    ssTot += (actual[i] - avgY) * (actual[i] - avgY);
    if (Math.abs(actual[i]) > 1e-6) {
      pctErr += Math.abs(err / actual[i]);
      pctCount++;
    }
  }

  const n = actual.length;
  const mae = Number((absErr / n).toFixed(2));
  const rmse = Number(Math.sqrt(sqErr / n).toFixed(2));
  const r2 = ssTot > 1e-6 ? Number((1 - sqErr / ssTot).toFixed(4)) : null;
  const mape = pctCount === n ? Number(((pctErr / n) * 100).toFixed(2)) : null;
  return { mae, rmse, r2, mape };
}

export function computeDataQualityScore(params: {
  rawCount: number;
  cleanedCount: number;
  duplicateCount: number;
  missingCells: number;
  totalCells: number;
  invalidPrices: number;
  namingVariationsCount: number;
}): {
  overall: number;
  completeness: number;
  validity: number;
  uniqueness: number;
  consistency: number;
} {
  const { rawCount, duplicateCount, missingCells, totalCells, invalidPrices, namingVariationsCount } = params;
  if (rawCount <= 0) {
    return { overall: 0, completeness: 0, validity: 0, uniqueness: 0, consistency: 0 };
  }
  const completeness = Math.max(0, Math.min(100, (1 - missingCells / Math.max(1, totalCells)) * 100));
  const validity = Math.max(0, Math.min(100, (1 - invalidPrices / rawCount) * 100));
  const uniqueness = Math.max(0, Math.min(100, (1 - duplicateCount / rawCount) * 100));
  const consistency = Math.max(0, Math.min(100, (1 - namingVariationsCount / rawCount) * 100));
  const overall = 0.3 * completeness + 0.3 * validity + 0.2 * uniqueness + 0.2 * consistency;
  return {
    overall: Number(overall.toFixed(1)),
    completeness: Number(completeness.toFixed(1)),
    validity: Number(validity.toFixed(1)),
    uniqueness: Number(uniqueness.toFixed(1)),
    consistency: Number(consistency.toFixed(1)),
  };
}
