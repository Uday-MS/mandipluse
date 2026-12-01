import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

interface ManifestEntry {
  fileName: string;
  sourcePath: string;
  destinationObjectPath: string;
  fileSizeBytes: number;
  sha256: string;
}

interface ManifestFile {
  generatedAt: string;
  bucketName: string;
  entries: ManifestEntry[];
}

const MANIFEST_PATH = path.resolve(process.env.MANIFEST_PATH || 'data-manifests/dataset-manifest.json');
const DATA_ROOT = path.resolve(process.env.MANDIPULSE_DATA_ROOT || './data');

function sha256File(absPath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(absPath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

function resolveEntryPath(entry: ManifestEntry): string {
  // Check local relative path first (e.g. data/raw/parquet/...), then GCS FUSE destination path under DATA_ROOT
  const relFromData = entry.sourcePath.replace(/^data[\\/]/, '');
  const localCandidate = path.join(DATA_ROOT, relFromData);
  if (fs.existsSync(localCandidate)) return localCandidate;

  const gcsCandidate = path.join(DATA_ROOT, entry.destinationObjectPath);
  if (fs.existsSync(gcsCandidate)) return gcsCandidate;

  return path.resolve(entry.sourcePath);
}

async function main() {
  if (!fs.existsSync(MANIFEST_PATH)) {
    console.error(`Manifest not found at ${MANIFEST_PATH}. Run: npx tsx scripts/gcs/inventory.ts`);
    process.exit(1);
  }

  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8')) as ManifestFile;
  let passed = 0;
  let failed = 0;

  console.log(`Verifying ${manifest.entries.length} manifest entries against DATA_ROOT=${DATA_ROOT}...`);

  for (const entry of manifest.entries) {
    const targetPath = resolveEntryPath(entry);
    if (!fs.existsSync(targetPath)) {
      console.error(`[FAIL] MISSING: ${entry.sourcePath} (checked ${targetPath})`);
      failed++;
      continue;
    }

    const stat = fs.statSync(targetPath);
    if (stat.size !== entry.fileSizeBytes) {
      console.error(
        `[FAIL] SIZE MISMATCH: ${entry.fileName} expected=${entry.fileSizeBytes} actual=${stat.size}`
      );
      failed++;
      continue;
    }

    const actualSha = await sha256File(targetPath);
    if (actualSha !== entry.sha256) {
      console.error(
        `[FAIL] SHA-256 MISMATCH: ${entry.fileName}\n  expected=${entry.sha256}\n  actual  =${actualSha}`
      );
      failed++;
      continue;
    }

    console.log(`[PASS] ${entry.sourcePath} (${stat.size} bytes) sha256=${actualSha.slice(0, 12)}...`);
    passed++;
  }

  console.log(`\nVerification complete: ${passed} passed, ${failed} failed.`);
  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('SHA-256 verification error:', err);
  process.exit(1);
});
