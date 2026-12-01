import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { DuckDBInstance } from '@duckdb/node-api';
import { resolveParquetDir } from '../../server/config/storage.ts';

const HF_DATASET = 'DHIVAKARNAIDUSUNKARI/mandi-india-daily-prices-2001-2026';
const PINNED_REVISION = '62ad5b49bc00c60b6303ddf3d74ea0718addb59b';
const TREE_URL = `https://huggingface.co/api/datasets/${HF_DATASET}/tree/${PINNED_REVISION}/data/mandi_daily_by_year`;

const EXPECTED_SCHEMA = [
  'State:VARCHAR',
  'District:VARCHAR',
  'Market:VARCHAR',
  'Commodity:VARCHAR',
  'Variety:VARCHAR',
  'Grade:VARCHAR',
  'Arrival_Date:DATE',
  'Min_Price:DOUBLE',
  'Max_Price:DOUBLE',
  'Modal_Price:DOUBLE',
  'Commodity_Code:BIGINT',
].join('|');

interface HfTreeItem {
  type: string;
  size: number;
  path: string;
  lfs?: {
    oid: string;
    size: number;
  };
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

async function downloadFile(url: string, destPath: string): Promise<void> {
  const resp = await fetch(url, {
    redirect: 'follow',
    headers: { 'User-Agent': 'MandiPulse-DataRestore/1.0' },
  });
  if (!resp.ok || !resp.body) {
    throw new Error(`HTTP ${resp.status} ${resp.statusText} fetching ${url}`);
  }
  const fileStream = fs.createWriteStream(destPath);
  const reader = resp.body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        await new Promise<void>((resolve, reject) => {
          const ok = fileStream.write(value, (err) => (err ? reject(err) : resolve()));
          if (!ok) fileStream.once('drain', resolve);
        });
      }
    }
  } finally {
    await new Promise<void>((resolve, reject) => {
      fileStream.end((err?: Error | null) => (err ? reject(err) : resolve()));
    });
  }
}

async function main() {
  const parquetDir = resolveParquetDir();
  fs.mkdirSync(parquetDir, { recursive: true });

  console.log(`Inspecting pinned Hugging Face revision ${PINNED_REVISION} of ${HF_DATASET}...`);
  const treeResp = await fetch(TREE_URL);
  if (!treeResp.ok) {
    throw new Error(`Failed to fetch HuggingFace tree: HTTP ${treeResp.status}`);
  }
  const items = (await treeResp.json()) as HfTreeItem[];
  const parquetItems = items
    .filter((it) => it.type === 'file' && /mandi_daily_\d{4}\.parquet$/.test(it.path))
    .sort((a, b) => a.path.localeCompare(b.path));

  console.log(`Found ${parquetItems.length} Parquet files in pinned revision.`);

  const memInst = await DuckDBInstance.create(':memory:');
  const conn = await memInst.connect();

  let downloaded = 0;
  let skippedExisting = 0;
  let failed = 0;

  for (const item of parquetItems) {
    const fileName = path.basename(item.path);
    const targetPath = path.join(parquetDir, fileName);
    const expectedSha = item.lfs?.oid ?? null;
    const expectedSize = item.lfs?.size ?? item.size;

    // Never overwrite or replace existing verified partitions
    if (fs.existsSync(targetPath)) {
      const actualSize = fs.statSync(targetPath).size;
      const actualSha = await sha256File(targetPath);
      if (actualSize === expectedSize && (!expectedSha || actualSha === expectedSha)) {
        console.log(`[PRESERVED] ${fileName} already present and matches pinned revision (${actualSize} B)`);
        skippedExisting++;
        continue;
      } else {
        console.warn(
          `[PRESERVED-DIFF] ${fileName} exists locally with size=${actualSize} sha=${actualSha.slice(0, 12)} (expected size=${expectedSize}); refusing to overwrite existing partition.`
        );
        skippedExisting++;
        continue;
      }
    }

    const url = `https://huggingface.co/datasets/${HF_DATASET}/resolve/${PINNED_REVISION}/${item.path}`;
    const tmpPath = `${targetPath}.part`;
    if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);

    console.log(`[DOWNLOAD] ${fileName} (${(expectedSize / (1024 * 1024)).toFixed(2)} MB)...`);
    try {
      await downloadFile(url, tmpPath);

      const stat = fs.statSync(tmpPath);
      if (stat.size !== expectedSize) {
        throw new Error(`Size mismatch: expected ${expectedSize}, got ${stat.size}`);
      }

      const sha = await sha256File(tmpPath);
      if (expectedSha && sha !== expectedSha) {
        throw new Error(`SHA-256 mismatch: expected ${expectedSha}, got ${sha}`);
      }

      const escaped = tmpPath.replace(/'/g, "''");
      const desc = (await conn.runAndReadAll(`DESCRIBE SELECT * FROM read_parquet('${escaped}')`)).getRowObjects() as Array<
        Record<string, unknown>
      >;
      const sig = desc.map((r) => `${r.column_name}:${r.column_type}`).join('|');
      if (sig !== EXPECTED_SCHEMA) {
        throw new Error(`Schema mismatch in ${fileName}: ${sig}`);
      }

      const cntRow = (
        await conn.runAndReadAll(`SELECT COUNT(*)::BIGINT AS c FROM read_parquet('${escaped}')`)
      ).getRowObjects()[0] as { c: bigint };

      fs.renameSync(tmpPath, targetPath);
      console.log(
        `[OK] Restored ${fileName}: rows=${Number(cntRow.c).toLocaleString()}, size=${stat.size} B, sha256=${sha.slice(0, 12)}...`
      );
      downloaded++;
    } catch (err) {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      console.error(`[FAIL] ${fileName}: ${(err as Error).message}`);
      failed++;
    }
  }

  conn.disconnectSync();
  console.log(`\nRestore summary: preserved=${skippedExisting}, downloaded=${downloaded}, failed=${failed}`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('Restore failed:', err);
  process.exit(1);
});
