import { appendFileSync, constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { join } from 'node:path';

const filename = 'actions.audit.jsonl';
export function createLocalAudit(directory) {
  const file = join(directory, filename);
  return event => appendFileSync(file, JSON.stringify(event) + '\n', { mode: 0o600 });
}

const maxAuditBytes = 16 * 1024 * 1024;

export async function readLocalAuditEvent(directory, eventId) {
  if (typeof eventId !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(eventId)) {
    throw new Error('Use a full action audit event ID.');
  }
  const file = await open(join(directory, filename), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) |
    (constants.O_NONBLOCK ?? 0)).catch(() => { throw new Error('Could not open the local action audit log.'); });
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > maxAuditBytes) throw new Error('Use a local audit log segment up to 16 MiB.');
    const data = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < stat.size) {
      const { bytesRead } = await file.read(data, offset, stat.size - offset, offset);
      if (!bytesRead) throw new Error('The action audit log changed during the read.');
      offset += bytesRead;
    }
    let found;
    for (const line of data.toString('utf8').split('\n')) {
      if (!line) continue;
      let event;
      try { event = JSON.parse(line); }
      catch { throw new Error('The action audit log contains an incomplete or invalid entry.'); }
      if (event?.eventId !== eventId) continue;
      if (found) throw new Error('The action audit event ID is not unique.');
      found = event;
    }
    if (!found) throw new Error('The action audit event was not found.');
    return found;
  } finally { await file.close(); }
}
