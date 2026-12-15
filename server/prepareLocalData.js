import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { parseKuponkuExcel } from '../src/services/parseKuponkuExcel.js';

function atomicWrite(file, text) {
  const temporary = `${file}.${randomUUID()}.tmp`;
  try { fs.writeFileSync(temporary, text); fs.renameSync(temporary, file); }
  finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
}

export function prepareLocalData(directory) {
  const main = fs.readFileSync(path.join(directory, 'data.xlsx'));
  const kup = fs.readFileSync(path.join(directory, 'data_kuponku.xlsx'));
  const extraPath = path.join(directory, 'data_outstanding.xlsx');
  const extra = fs.existsSync(extraPath) ? fs.readFileSync(extraPath) : Buffer.alloc(0);
  const version = createHash('sha256').update(main).update(kup).update(extra).digest('hex');
  const kupVersion = createHash('sha256').update(kup).digest('hex');
  const metadataFile = path.join(directory, 'data-version.json');
  let old;
  try { old = JSON.parse(fs.readFileSync(metadataFile, 'utf8')); } catch {}
  const summaryFile = path.join(directory, 'kuponku_summary.json');
  if (old?.kuponkuVersion !== kupVersion || !fs.existsSync(summaryFile)) {
    const rows = parseKuponkuExcel(kup, () => {}, { aggregate: true });
    atomicWrite(summaryFile, JSON.stringify(rows));
  }
  if (old?.version === version) return old;
  const updatedAt = new Date(Math.max(fs.existsSync(extraPath) ? fs.statSync(extraPath).mtimeMs : 0, fs.statSync(path.join(directory, 'data.xlsx')).mtimeMs, fs.statSync(path.join(directory, 'data_kuponku.xlsx')).mtimeMs)).toISOString();
  const metadata = { version, kuponkuVersion: kupVersion, updatedAt };
  atomicWrite(metadataFile, JSON.stringify(metadata));
  return metadata;
}
