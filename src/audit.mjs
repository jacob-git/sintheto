import { appendFileSync } from 'node:fs';
import { join } from 'node:path';

export function createLocalAudit(directory) {
  const file = join(directory, 'actions.audit.jsonl');
  return event => appendFileSync(file, JSON.stringify(event) + '\n', { mode: 0o600 });
}
