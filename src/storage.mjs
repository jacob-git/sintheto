import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createReceiptWriter } from './receipts.mjs';
import { id } from './validation.mjs';

export function createFileStorage(directory) {
  const scopes = new Map([
    ['workflow', directory],
    ['entity', join(directory, 'entities')]
  ]);
  for (const location of scopes.values()) mkdirSync(location, { recursive: true, mode: 0o700 });
  const file = (scope, app, collection) => {
    const location = scopes.get(scope);
    if (!location) throw new Error('Unsupported storage scope: ' + scope);
    id(app, 'app storage id'); id(collection, 'collection storage id');
    return join(location, app + '.' + collection + '.json');
  };
  return {
    read(scope, app, collection) {
      try { return JSON.parse(readFileSync(file(scope, app, collection), 'utf8')); }
      catch (error) { if (error.code === 'ENOENT') return []; throw error; }
    },
    save(scope, app, collection, rows) {
      const path = file(scope, app, collection);
      const temp = path + '.' + randomUUID() + '.tmp';
      try {
        writeFileSync(temp, JSON.stringify(rows) + '\n', { flag: 'wx', mode: 0o600 });
        renameSync(temp, path);
      } finally {
        try { unlinkSync(temp); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      }
    },
    writeReceipt: createReceiptWriter(join(directory, 'receipts'))
  };
}
