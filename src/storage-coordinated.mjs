import { randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createFileStorage } from './storage.mjs';
import { id, text } from './validation.mjs';

export class StorageConflictError extends Error {
  constructor(scope, app, collection, expectedVersion, actualVersion) {
    super(
      'Storage conflict on ' + scope + '/' + app + '/' + collection +
      ': expected version ' + expectedVersion + ', current version is ' + actualVersion + '.'
    );
    this.name = 'StorageConflictError';
    this.code = 'STORAGE_CONFLICT';
    this.expectedVersion = expectedVersion;
    this.actualVersion = actualVersion;
  }
}

export class WorkerLeaseError extends Error {
  constructor(message, { holder = null } = {}) {
    super(message);
    this.name = 'WorkerLeaseError';
    this.code = 'WORKER_LEASE_ERROR';
    this.holder = holder;
  }
}

function ownedDirectory(path) {
  try { mkdirSync(path, { recursive: true, mode: 0o700 }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  if (!lstatSync(path).isDirectory()) throw new Error('Storage path must be a directory: ' + path);
  return path;
}

function writeJsonAtomic(filePath, value) {
  const temp = filePath + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(temp, JSON.stringify(value) + '\n', { flag: 'wx', mode: 0o600 });
    renameSync(temp, filePath);
  } finally {
    try { unlinkSync(temp); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}

function readJsonOptional(filePath) {
  try { return JSON.parse(readFileSync(filePath, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

const delay = ms => new Promise(resolveDelay => setTimeout(resolveDelay, ms));

export function createCoordinatedStorage(
  directory,
  { leaseMs = 5000, lockTimeoutMs = 2000, now = () => Date.now(), maxRows, maxBytes, maxReceipts, maxReceiptBytes } = {}
) {
  if (!Number.isInteger(leaseMs) || leaseMs < 10 || leaseMs > 300_000) {
    throw new RangeError('leaseMs must be an integer between 10 and 300000');
  }
  if (!Number.isInteger(lockTimeoutMs) || lockTimeoutMs < 10 || lockTimeoutMs > 60_000) {
    throw new RangeError('lockTimeoutMs must be an integer between 10 and 60000');
  }

  const rootDir = resolve(directory);
  const base = createFileStorage(rootDir, { maxRows, maxBytes, maxReceipts, maxReceiptBytes });
  const locksDir = ownedDirectory(join(rootDir, '.locks'));
  const versionsDir = ownedDirectory(join(rootDir, '.versions'));

  function checkCollectionArgs(scope, app, collection) {
    if (scope !== 'workflow' && scope !== 'entity') throw new Error('Unsupported storage scope: ' + scope);
    id(app, 'app storage id');
    id(collection, 'collection storage id');
    return scope + '.' + app + '.' + collection;
  }

  function versionPath(key) { return join(versionsDir, key + '.ver.json'); }
  function lockPath(key) { return join(locksDir, key + '.lock'); }

  function readCurrentVersion(key) {
    const entry = readJsonOptional(versionPath(key));
    return Number.isInteger(entry?.version) ? entry.version : 0;
  }

  function writeNextVersion(key, version) {
    writeJsonAtomic(versionPath(key), { version, updatedAt: new Date(now()).toISOString() });
  }

  function tryAcquireFileLock(filePath, owner) {
    const token = randomUUID();
    const currentMs = now();
    try {
      writeFileSync(filePath, JSON.stringify({ owner, token, acquiredAt: currentMs }), { flag: 'wx', mode: 0o600 });
      return token;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const existing = readJsonOptional(filePath);
      if (existing && Number.isFinite(existing.acquiredAt) && existing.acquiredAt + leaseMs <= currentMs) {
        try { unlinkSync(filePath); } catch {}
        try {
          writeFileSync(filePath, JSON.stringify({ owner, token, acquiredAt: now() }), { flag: 'wx', mode: 0o600 });
          return token;
        } catch (retryError) {
          if (retryError.code !== 'EEXIST') throw retryError;
        }
      }
      return null;
    }
  }

  function releaseFileLock(filePath, token) {
    const existing = readJsonOptional(filePath);
    if (!existing || existing.token === token) {
      try { unlinkSync(filePath); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
  }

  async function acquireFileLockAsync(filePath, owner) {
    const deadline = Date.now() + lockTimeoutMs;
    while (true) {
      const token = tryAcquireFileLock(filePath, owner);
      if (token) return token;
      if (Date.now() >= deadline) {
        throw new WorkerLeaseError('Timed out acquiring exclusive lock for ' + owner);
      }
      await delay(3);
    }
  }

  function readVersioned(scope, app, collection) {
    const key = checkCollectionArgs(scope, app, collection);
    return { version: readCurrentVersion(key), rows: base.read(scope, app, collection) };
  }

  function saveVersioned(scope, app, collection, rows, expectedVersion) {
    const key = checkCollectionArgs(scope, app, collection);
    if (!Number.isInteger(expectedVersion) || expectedVersion < 0) {
      throw new TypeError('expectedVersion must be a non-negative integer');
    }
    const lockFile = lockPath(key);
    const lockToken = tryAcquireFileLock(lockFile, 'saveVersioned');
    if (!lockToken) {
      const current = readCurrentVersion(key);
      throw new StorageConflictError(scope, app, collection, expectedVersion, current);
    }
    try {
      const actualVersion = readCurrentVersion(key);
      if (actualVersion !== expectedVersion) {
        throw new StorageConflictError(scope, app, collection, expectedVersion, actualVersion);
      }
      base.save(scope, app, collection, rows);
      const nextVersion = actualVersion + 1;
      writeNextVersion(key, nextVersion);
      return nextVersion;
    } finally {
      releaseFileLock(lockFile, lockToken);
    }
  }

  async function updateAtomic(scope, app, collection, mutator) {
    if (typeof mutator !== 'function') throw new TypeError('updateAtomic requires a mutator function');
    const key = checkCollectionArgs(scope, app, collection);
    const lockFile = lockPath(key);
    const lockToken = await acquireFileLockAsync(lockFile, 'updateAtomic');
    try {
      const currentVersion = readCurrentVersion(key);
      const currentRows = base.read(scope, app, collection);
      const nextRows = await mutator(currentRows);
      if (!Array.isArray(nextRows)) throw new TypeError('updateAtomic mutator must return a row array');
      base.save(scope, app, collection, nextRows);
      const nextVersion = currentVersion + 1;
      writeNextVersion(key, nextVersion);
      return { version: nextVersion, rows: nextRows };
    } finally {
      releaseFileLock(lockFile, lockToken);
    }
  }

  function leaseFileFor(task) {
    id(task, 'worker task');
    return {
      leaseFile: join(locksDir, task + '.lease.json'),
      mutexFile: join(locksDir, task + '.lease.mutex')
    };
  }

  function withLeaseMutex(mutexFile, owner, fn) {
    const token = tryAcquireFileLock(mutexFile, owner);
    if (!token) throw new WorkerLeaseError('Worker lease coordination mutex is busy for ' + owner);
    try { return fn(); }
    finally { releaseFileLock(mutexFile, token); }
  }

  return Object.freeze({
    read: base.read,
    save(scope, app, collection, rows) {
      const key = checkCollectionArgs(scope, app, collection);
      const currentVersion = readCurrentVersion(key);
      base.save(scope, app, collection, rows);
      writeNextVersion(key, currentVersion + 1);
    },
    writeReceipt: base.writeReceipt,
    readVersioned,
    saveVersioned,
    updateAtomic,

    acquireWorkerLease(workerId, { task = 'workflow-worker', strict = false } = {}) {
      text(workerId, 'workerId', 120);
      const { leaseFile, mutexFile } = leaseFileFor(task);
      return withLeaseMutex(mutexFile, workerId, () => {
        const currentMs = now();
        const existing = readJsonOptional(leaseFile);
        let reclaimedFrom = null;
        if (existing && Number.isFinite(existing.expiresAt)) {
          if (existing.expiresAt > currentMs && existing.workerId !== workerId) {
            if (strict) {
              throw new WorkerLeaseError('Worker lease for ' + task + ' is currently held by ' + existing.workerId, {
                holder: existing.workerId
              });
            }
            return { acquired: false, holder: existing.workerId, expiresAt: existing.expiresAt };
          }
          if (existing.expiresAt <= currentMs) {
            reclaimedFrom = existing.workerId;
          }
        }
        const token = randomUUID();
        const expiresAt = currentMs + leaseMs;
        writeJsonAtomic(leaseFile, { workerId, task, token, acquiredAt: currentMs, expiresAt });
        return { acquired: true, workerId, task, token, acquiredAt: currentMs, expiresAt, reclaimedFrom };
      });
    },

    renewWorkerLease(workerId, token, { task = 'workflow-worker' } = {}) {
      text(workerId, 'workerId', 120);
      text(token, 'lease token', 120);
      const { leaseFile, mutexFile } = leaseFileFor(task);
      return withLeaseMutex(mutexFile, workerId, () => {
        const existing = readJsonOptional(leaseFile);
        if (!existing || existing.workerId !== workerId || existing.token !== token) {
          throw new WorkerLeaseError('Worker lease for ' + task + ' is not held by ' + workerId, {
            holder: existing?.workerId ?? null
          });
        }
        const currentMs = now();
        const expiresAt = currentMs + leaseMs;
        writeJsonAtomic(leaseFile, { ...existing, expiresAt });
        return { renewed: true, workerId, task, token, expiresAt };
      });
    },

    releaseWorkerLease(workerId, token, { task = 'workflow-worker' } = {}) {
      text(workerId, 'workerId', 120);
      text(token, 'lease token', 120);
      const { leaseFile, mutexFile } = leaseFileFor(task);
      return withLeaseMutex(mutexFile, workerId, () => {
        const existing = readJsonOptional(leaseFile);
        if (!existing || existing.workerId !== workerId || existing.token !== token) {
          return { released: false };
        }
        try { unlinkSync(leaseFile); } catch (error) { if (error.code !== 'ENOENT') throw error; }
        return { released: true };
      });
    }
  });
}
