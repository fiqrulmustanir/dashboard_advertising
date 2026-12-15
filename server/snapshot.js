import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { validateSnapshotData } from '../src/services/snapshotSchema.js';

export function createSnapshot(data, now = new Date()) {
  const json = JSON.stringify(validateSnapshotData(data));
  const snapshot = {
    format: 'gzip-base64-v1',
    version: createHash('sha256').update(json).digest('hex'),
    updatedAt: now.toISOString(),
    payload: gzipSync(json).toString('base64'),
  };
  // Keep a margin below Vercel's 4.5 MB response limit, including the JSON wrapper.
  if (Buffer.byteLength(JSON.stringify({ ok: true, snapshot })) > 4_000_000) {
    throw new Error('Snapshot melebihi batas pengiriman. Data sebelumnya dipertahankan.');
  }
  return snapshot;
}
