import { randomUUID } from 'node:crypto';
import { constants, closeSync, fstatSync, mkdirSync, openSync, readSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { join } from 'node:path';
import { validate } from './definition.mjs';
import { id as checkId, shape, text } from './validation.mjs';

const maxDrafts = 30;
const maxDefinitionBytes = 128 * 1024;
const maxPriorRevisions = 4;
const maxStoreBytes = maxDrafts * ((1 + maxPriorRevisions) * (maxDefinitionBytes + 1024));
const keyPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
function checkStarter(starter) {
  shape(starter, ['id', 'version', 'preset'], 'Starter provenance');
  checkId(starter.id, 'Starter ID');
  if (typeof starter.version !== 'string' || !/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(starter.version) ||
      !['sample', 'empty'].includes(starter.preset)) throw new Error('Invalid starter release or fixture preset.');
  return { id: starter.id, version: starter.version, preset: starter.preset };
}
const metadata = ({ id, name, revision, updatedAt, starter }) => ({ id, name, revision, updatedAt, ...(starter ? { starter } : {}) });
const snapshot = ({ revision, updatedAt, definition }) => ({ revision, updatedAt, definition });
const timeline = entry => (entry.history ?? []).map(({ revision, updatedAt, definition }) =>
  ({ revision, updatedAt, title: definition.title }));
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
      const checkRevision = draft => {
        if (!Number.isSafeInteger(draft.revision) || draft.revision < 1 || typeof draft.updatedAt !== 'string' ||
            !Number.isFinite(Date.parse(draft.updatedAt))) throw new Error('Invalid saved draft revision.');
        // Apply schema validation when opening: obsolete drafts must not hide the rest.
        if (!draft.definition || typeof draft.definition !== 'object' || Array.isArray(draft.definition) ||
            Buffer.byteLength(JSON.stringify(draft.definition)) > maxDefinitionBytes) throw new Error('Invalid saved blueprint.');
      };
      for (const draft of store.drafts) {
        shape(draft, ['id', 'name', 'revision', 'updatedAt', 'definition', 'history', 'starter'], 'Saved draft');
        if (Object.hasOwn(draft, 'starter')) checkStarter(draft.starter);
        if (typeof draft.id !== 'string' || !keyPattern.test(draft.id) || seen.has(draft.id)) throw new Error('Invalid saved draft.');
        seen.add(draft.id);
        text(draft.name, 'Draft name', 100);
        checkRevision(draft);
        if (Object.hasOwn(draft, 'history') && (!Array.isArray(draft.history) || draft.history.length > maxPriorRevisions)) {
          throw new Error('Invalid draft history.');
        }
        let latest = draft.revision;
        for (const prior of draft.history ?? []) {
          shape(prior, ['revision', 'updatedAt', 'definition'], 'Draft history');
          checkRevision(prior);
          if (prior.revision >= latest || prior.definition.id !== draft.definition.id) throw new Error('Invalid draft history order.');
          latest = prior.revision;
        }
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
  function persist(drafts, index, definition, name, restoring = false, source) {
    const prior = drafts[index];
    const checked = copyDefinition(definition, registry);
    const starter = prior?.starter ?? (source === undefined ? undefined : checkStarter(source));
    if (prior && checked.id !== prior.definition.id) throw new Error('A saved draft cannot change its app ID.');
    if (prior && !restoring && isDeepStrictEqual(checked, prior.definition)) return metadata(prior);
    const revision = (prior?.revision ?? 0) + 1;
    if (!Number.isSafeInteger(revision)) throw new Error('Create a copy to continue saving this draft.');
    const entry = { id: prior?.id ?? randomUUID(), name, revision, updatedAt: new Date().toISOString(), definition: checked,
      ...(starter ? { starter } : {}),
      ...(prior ? { history: [snapshot(prior), ...(prior.history ?? [])].slice(0, maxPriorRevisions) } : {}) };
    if (prior) drafts[index] = entry;
    else drafts.push(entry);
    write(drafts);
    return metadata(entry);
  }
  function requireCurrent(drafts, active) {
    const index = drafts.findIndex(item => item.id === active.id);
    if (index === -1 || drafts[index].revision !== active.revision) throw new StaleStudioSaveError();
    return index;
  }
  read(); // Fail closed before serving if an existing store is unreadable.
  return {
    list(active) {
      const drafts = read();
      const current = active && drafts.find(item => item.id === active.id);
      const changed = Boolean(active && current?.revision !== active.revision);
      return {
        drafts: drafts.map(metadata).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.name.localeCompare(b.name)),
        history: current && !changed ? timeline(current) : [],
        changed
      };
    },
    open: key => {
      if (typeof key !== 'string' || !keyPattern.test(key)) return null;
      const draft = read().find(item => item.id === key);
      return draft ? { ...metadata(draft), definition: copyDefinition(draft.definition, registry) } : null;
    },
    save(definition, { name, active, starter } = {}) {
      const drafts = read();
      const index = active ? requireCurrent(drafts, active) : -1;
      if (index === -1 && drafts.length >= maxDrafts) throw new Error('This local workspace supports up to 30 saved drafts.');
      const label = drafts[index]?.name ?? name?.trim();
      text(label, 'Draft name', 100);
      return persist(drafts, index, definition, label, false, starter);
    },
    inspect(active, revision) {
      const drafts = read();
      const draft = drafts[requireCurrent(drafts, active)];
      const prior = draft.history?.find(item => item.revision === revision);
      return prior ? { ...snapshot(prior), definition: copyDefinition(prior.definition, registry),
        head: draft.revision, current: copyDefinition(draft.definition, registry) } : null;
    },
    restore(active, revision) {
      const drafts = read();
      const index = requireCurrent(drafts, active);
      const draft = drafts[index];
      const prior = draft.history?.find(item => item.revision === revision);
      if (!prior) return null;
      const definition = copyDefinition(prior.definition, registry);
      return { ...persist(drafts, index, definition, draft.name, true), definition };
    }
  };
}
