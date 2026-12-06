import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createReceiptWriter } from './receipts.mjs';
import { id } from './validation.mjs';

export class CollectionLimitError extends Error {
  constructor() { super('This collection has reached its storage limit.'); }
}

export function createFileStorage(directory, { maxRows = Infinity, maxBytes = Infinity, maxReceipts, maxReceiptBytes, readOnly = false } = {}) {
  const scopes = new Map([
    ['workflow', directory],
    ['entity', join(directory, 'entities')]
  ]);
  if (!readOnly) for (const location of scopes.values()) mkdirSync(location, { recursive: true, mode: 0o700 });
  const file = (scope, app, collection) => {
    const location = scopes.get(scope);
    if (!location) throw new Error('Unsupported storage scope: ' + scope);
    id(app, 'app storage id'); id(collection, 'collection storage id');
    return join(location, app + '.' + collection + '.json');
  };
  function read(scope, app, collection) {
    try {
      const path = file(scope, app, collection);
      if (maxBytes !== Infinity && statSync(path).size > maxBytes) throw new CollectionLimitError();
      const body = readFileSync(path);
      if (body.length > maxBytes) throw new CollectionLimitError();
      const rows = JSON.parse(body.toString('utf8'));
      if (rows.length > maxRows) throw new CollectionLimitError();
      return rows;
    }
    catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  }
  if (readOnly) return { read };
  return {
    read,
    save(scope, app, collection, rows) {
      const path = file(scope, app, collection);
      if (rows.length > maxRows) throw new CollectionLimitError();
      const body = JSON.stringify(rows) + '\n';
      if (Buffer.byteLength(body) > maxBytes) throw new CollectionLimitError();
      const temp = path + '.' + randomUUID() + '.tmp';
      try {
        writeFileSync(temp, body, { flag: 'wx', mode: 0o600 });
        renameSync(temp, path);
      } finally {
        try { unlinkSync(temp); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      }
    },
    writeReceipt: createReceiptWriter(join(directory, 'receipts'), { maxReceipts, maxReceiptBytes })
  };
}
