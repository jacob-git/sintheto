import { randomUUID } from 'node:crypto';
import { linkSync, lstatSync, mkdirSync, opendirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { id } from './validation.mjs';

export class ReceiptLimitError extends Error {
  constructor() { super('This tenant has reached its receipt storage limit.'); }
}

// The directory itself is the accounting source of truth. Count orphaned
// scratch files too, so interrupted writes and restarts cannot reset capacity.
// The host must give this directory one writer process.
export function measureReceiptUsage(directory) {
  let entries;
  try { entries = opendirSync(directory); }
  catch (error) {
    if (error.code === 'ENOENT') return Object.freeze({ files: 0, bytes: 0 });
    throw error;
  }
  let files = 0, bytes = 0;
  try {
    let entry;
    while ((entry = entries.readSync()) !== null) {
      files++;
      const metadata = lstatSync(join(directory, entry.name));
      if (!metadata.isFile()) throw new Error('Receipt storage contains a non-file entry');
      bytes += metadata.size;
    }
  } finally { entries.closeSync(); }
  return Object.freeze({ files, bytes });
}

function checkCapacity(directory, incomingBytes, maxReceipts, maxReceiptBytes) {
  let count = 1, bytes = incomingBytes;
  const check = () => {
    if (count > maxReceipts || bytes > maxReceiptBytes) throw new ReceiptLimitError();
  };
  check();
  const entries = opendirSync(directory);
  try {
    let entry;
    while ((entry = entries.readSync()) !== null) {
      count++;
      check();
      const metadata = lstatSync(join(directory, entry.name));
      if (!metadata.isFile()) throw new Error('Receipt storage contains a non-file entry');
      bytes += metadata.size;
      check();
    }
  } finally { entries.closeSync(); }
}

// The temporary file is complete before publication. Linking to a deterministic
// name atomically prevents a replay from publishing a second receipt.
export function createReceiptWriter(directory, { maxReceipts = Infinity, maxReceiptBytes = Infinity } = {}) {
  return (appId, workflowId, receipt) => {
    id(appId, 'receipt app id'); id(workflowId, 'receipt workflow id');
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(receipt.id)) {
      throw new Error('Invalid receipt ID');
    }
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const destination = join(directory, appId + '.' + workflowId + '.' + receipt.id + '.json');
    const body = JSON.stringify(receipt) + '\n';
    if (maxReceipts !== Infinity || maxReceiptBytes !== Infinity) {
      let existing;
      try { existing = lstatSync(destination); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      if (existing) {
        if (!existing.isFile()) throw new Error('Receipt destination is not a regular file');
        return;
      }
      checkCapacity(directory, Buffer.byteLength(body), maxReceipts, maxReceiptBytes);
    }
    const scratch = join(directory, '.' + randomUUID() + '.tmp');
    try {
      writeFileSync(scratch, body, { flag: 'wx', mode: 0o600 });
      try { linkSync(scratch, destination); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
    } finally {
      try { unlinkSync(scratch); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
  };
}
