import { randomUUID } from 'node:crypto';
import { linkSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { id } from './validation.mjs';

// The temporary file is complete before publication. Linking to a deterministic
// name atomically prevents a replay from publishing a second receipt.
export function createReceiptWriter(directory) {
  return (appId, workflowId, receipt) => {
    id(appId, 'receipt app id'); id(workflowId, 'receipt workflow id');
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(receipt.id)) {
      throw new Error('Invalid receipt ID');
    }
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const destination = join(directory, appId + '.' + workflowId + '.' + receipt.id + '.json');
    const scratch = join(directory, '.' + randomUUID() + '.tmp');
    try {
      writeFileSync(scratch, JSON.stringify(receipt) + '\n', { flag: 'wx', mode: 0o600 });
      try { linkSync(scratch, destination); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
    } finally {
      try { unlinkSync(scratch); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
  };
}
