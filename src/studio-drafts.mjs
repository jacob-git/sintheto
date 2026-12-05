import { randomUUID } from 'node:crypto';
import { constants, closeSync, fstatSync, mkdirSync, openSync, readSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { validate } from './definition.mjs';
import { shape, text } from './validation.mjs';

const maxDrafts = 30;
const maxDefinitionBytes = 128 * 1024;
const maxStoreBytes = maxDrafts * (maxDefinitionBytes + 1024);
const keyPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const metadata = ({ id, name, revision, updatedAt }) => ({ id, name, revision, updatedAt });
const copyDefinition = (definition, registry) => {
  const raw = JSON.stringify(definition);
  if (typeof raw !== 'string' || Buffer.byteLength(raw) > maxDefinitionBytes) throw new Error('A saved blueprint must be at most 128 KiB.');
  return validate(JSON.parse(raw), registry);
};
export class StaleStudioSaveError extends Error {
  constructor() { super('The saved draft changed. Reopen it before saving again.'); }
}

export function createStudioDraftStore(directory, registry) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const path = join(directory, 'studio-drafts.json');
  const read = () => {
    let fd;
    try {
      fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
      const stat = fstatSync(fd);
      if (!stat.isFile() || stat.size > maxStoreBytes) throw new Error('Draft storage limit.');
      const bytes = Buffer.alloc(stat.size + 1);
      let length = 0;
      while (length < bytes.length) {
        const count = readSync(fd, bytes, length, bytes.length - length, null);
        if (!count) break;
        length += count;
      }
      if (length !== stat.size) throw new Error('Draft store changed while being read.');
      const store = JSON.parse(bytes.toString('utf8', 0, length));
      shape(store, ['version', 'drafts'], 'Draft store');
      if (store.version !== 1 || !Array.isArray(store.drafts) || store.drafts.length > maxDrafts) throw new Error('Invalid draft store.');
      const seen = new Set();
      for (const draft of store.drafts) {
        shape(draft, ['id', 'name', 'revision', 'updatedAt', 'definition'], 'Saved draft');
        if (typeof draft.id !== 'string' || !keyPattern.test(draft.id) || seen.has(draft.id) ||
          !Number.isSafeInteger(draft.revision) || draft.revision < 1 || typeof draft.updatedAt !== 'string' ||
          !Number.isFinite(Date.parse(draft.updatedAt))) throw new Error('Invalid saved draft.');
        seen.add(draft.id);
        text(draft.name, 'Draft name', 100);
        // Validate against the installed runtime when opening, so one obsolete draft does not hide the rest.
        if (!draft.definition || typeof draft.definition !== 'object' ||
            Buffer.byteLength(JSON.stringify(draft.definition)) > maxDefinitionBytes) throw new Error('Invalid saved blueprint.');
      }
      return store.drafts;
    } catch (error) {
      if (error.code === 'ENOENT' && fd === undefined) return [];
      throw new Error('Unable to read the local Studio draft store. The saved file was not changed.');
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
  };
  const write = drafts => {
    const next = JSON.stringify({ version: 1, drafts }) + '\n';
    if (Buffer.byteLength(next) > maxStoreBytes) throw new Error('This workspace has reached its draft storage limit.');
    const temp = path + '.' + randomUUID() + '.tmp';
    try {
      writeFileSync(temp, next, { flag: 'wx', mode: 0o600 });
      renameSync(temp, path);
    } catch {
      throw new Error('Unable to save the Studio draft locally.');
    } finally {
      try { unlinkSync(temp); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
  };
  read(); // Fail closed before serving if an existing store is unreadable.
  return {
    list: () => read().map(metadata).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.name.localeCompare(b.name)),
    open: key => {
      if (typeof key !== 'string' || !keyPattern.test(key)) return null;
      const draft = read().find(item => item.id === key);
      return draft ? { ...metadata(draft), definition: copyDefinition(draft.definition, registry) } : null;
    },
    save(definition, { name, active } = {}) {
      const drafts = read();
      const index = active ? drafts.findIndex(item => item.id === active.id) : -1;
      const prior = drafts[index];
      if (active && (!prior || prior.revision !== active.revision)) throw new StaleStudioSaveError();
      if (!prior && drafts.length >= maxDrafts) throw new Error('This local workspace supports up to 30 saved drafts.');
      const label = prior?.name ?? name?.trim();
      text(label, 'Draft name', 100);
      const revision = (prior?.revision ?? 0) + 1;
      if (!Number.isSafeInteger(revision)) throw new Error('Create a copy to continue saving this draft.');
      const entry = { id: prior?.id ?? randomUUID(), name: label, revision,
        updatedAt: new Date().toISOString(), definition: copyDefinition(definition, registry) };
      if (prior) drafts[index] = entry;
      else drafts.push(entry);
      write(drafts);
      return metadata(entry);
    }
  };
}
