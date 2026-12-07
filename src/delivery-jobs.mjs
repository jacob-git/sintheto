import { randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fail, id, text } from './validation.mjs';

const jobStatuses = new Set(['queued', 'delivering', 'retry-wait', 'delivered', 'uncertain', 'failed', 'reconciled']);

function ownedDirectory(path) {
  try { mkdirSync(path, { recursive: true, mode: 0o700 }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  if (!lstatSync(path).isDirectory()) throw new Error('Delivery queue path must be a directory: ' + path);
  return path;
}

function writeJsonAtomic(filePath, value) {
  const temp = filePath + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(temp, JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    renameSync(temp, filePath);
  } finally {
    try { unlinkSync(temp); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}

export function createDeliveryQueue({
  directory,
  now = () => Date.now(),
  maxAttempts = 5,
  baseBackoffMs = 500,
  maxBackoffMs = 60_000
} = {}) {
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 50) {
    throw new RangeError('maxAttempts must be an integer from 1 to 50');
  }
  if (!Number.isInteger(baseBackoffMs) || baseBackoffMs < 0 || baseBackoffMs > 60_000) {
    throw new RangeError('baseBackoffMs must be an integer from 0 to 60000');
  }
  if (!Number.isInteger(maxBackoffMs) || maxBackoffMs < baseBackoffMs) {
    throw new RangeError('maxBackoffMs must be at least baseBackoffMs');
  }

  const statePath = directory ? join(ownedDirectory(resolve(directory)), 'delivery-jobs.json') : null;
  const jobs = new Map();
  const idempotencyIndex = new Map();
  const rateLimits = new Map();

  function load() {
    if (!statePath) return;
    let raw;
    try { raw = readFileSync(statePath, 'utf8'); }
    catch (error) { if (error.code === 'ENOENT') return; throw error; }
    const saved = JSON.parse(raw);
    let dirty = false;
    for (const entry of saved.jobs ?? []) {
      if (entry.status === 'delivering') {
        entry.status = 'uncertain';
        entry.lastError = {
          kind: 'temporary-failure',
          code: 'interrupted-delivery',
          message: 'Previous delivery attempt was interrupted before acknowledgement.',
          uncertain: true
        };
        dirty = true;
      }
      jobs.set(entry.jobId, entry);
      idempotencyIndex.set(entry.idempotencyKey, entry.jobId);
    }
    for (const [key, until] of Object.entries(saved.rateLimits ?? {})) {
      if (Number.isFinite(until)) rateLimits.set(key, until);
    }
    if (dirty) persist();
  }

  function persist() {
    if (!statePath) return;
    writeJsonAtomic(statePath, {
      jobs: [...jobs.values()],
      rateLimits: Object.fromEntries([...rateLimits.entries()])
    });
  }

  load();

  function view(job) {
    if (!job) return null;
    return structuredClone(job);
  }

  function throttleKeyFor(job) {
    return job.connectionScope?.scopeKey ?? job.connector;
  }

  return Object.freeze({
    enqueue({
      idempotencyKey,
      appId,
      revision = '1',
      recordId,
      connector,
      operation,
      connectionScope = null,
      input = {},
      idempotentProvider = true
    } = {}) {
      text(idempotencyKey, 'delivery idempotencyKey', 128);
      id(appId, 'delivery appId');
      text(String(revision), 'delivery revision', 64);
      text(String(recordId), 'delivery recordId', 128);
      id(connector, 'delivery connector');
      id(operation, 'delivery operation');
      if (typeof idempotentProvider !== 'boolean') fail('delivery idempotentProvider must be a boolean');

      const existingId = idempotencyIndex.get(idempotencyKey);
      if (existingId && jobs.has(existingId)) {
        return { job: view(jobs.get(existingId)), duplicate: true };
      }

      const createdMs = now();
      const job = {
        jobId: randomUUID(),
        idempotencyKey,
        appId,
        revision: String(revision),
        recordId: String(recordId),
        connector,
        operation,
        connectionScope: connectionScope ? { ...connectionScope } : null,
        input: structuredClone(input ?? {}),
        idempotentProvider,
        status: 'queued',
        attemptLimit: maxAttempts,
        nextAttemptAt: createdMs,
        createdAt: new Date(createdMs).toISOString(),
        updatedAt: new Date(createdMs).toISOString(),
        completedAt: null,
        externalId: null,
        summary: '',
        lastError: null,
        reconciledBy: null,
        reconciledAt: null,
        reconcileNote: '',
        attempts: [],
        replays: []
      };
      jobs.set(job.jobId, job);
      idempotencyIndex.set(idempotencyKey, job.jobId);
      persist();
      return { job: view(job), duplicate: false };
    },

    async processDue({ execute, limit = 20 } = {}) {
      if (typeof execute !== 'function') throw new TypeError('processDue requires an execute handler');
      let processed = 0, delivered = 0, retryWait = 0, uncertain = 0, failed = 0, skipped = 0;

      for (const job of jobs.values()) {
        if (processed >= limit) break;
        if (job.status !== 'queued' && job.status !== 'retry-wait') continue;

        const currentMs = now();
        const throttleKey = throttleKeyFor(job);
        const limitedUntil = rateLimits.get(throttleKey) ?? 0;
        if (job.nextAttemptAt > currentMs || limitedUntil > currentMs) {
          skipped++;
          continue;
        }

        processed++;
        const attemptNumber = job.attempts.length + 1;
        const startedAtMs = currentMs;
        job.status = 'delivering';
        job.updatedAt = new Date(startedAtMs).toISOString();
        persist();

        try {
          const outcome = await execute({
            jobId: job.jobId,
            idempotencyKey: job.idempotencyKey,
            appId: job.appId,
            revision: job.revision,
            recordId: job.recordId,
            connector: job.connector,
            operation: job.operation,
            connectionScope: job.connectionScope ? { ...job.connectionScope } : null,
            input: structuredClone(job.input),
            attempt: attemptNumber
          });
          const finishedMs = now();
          job.status = 'delivered';
          job.externalId = outcome?.externalId ?? job.externalId;
          job.summary = typeof outcome?.summary === 'string' ? outcome.summary : '';
          job.lastError = null;
          job.completedAt = new Date(finishedMs).toISOString();
          job.updatedAt = job.completedAt;
          job.attempts.push({
            attempt: attemptNumber,
            startedAt: new Date(startedAtMs).toISOString(),
            finishedAt: job.completedAt,
            outcome: 'delivered',
            externalId: job.externalId,
            summary: job.summary
          });
          delivered++;
        } catch (error) {
          const finishedMs = now();
          const finishedIso = new Date(finishedMs).toISOString();
          const kind = error?.kind ?? 'permanent-failure';
          const code = error?.code ?? kind;
          const status = error?.status ?? null;
          const retryAfterMs = Number.isFinite(error?.retryAfterMs) ? error.retryAfterMs : null;
          const isUncertain = Boolean(error?.uncertain);

          if (isUncertain) {
            const guidance = job.idempotentProvider
              ? 'Delivery outcome is uncertain after dispatch. Replay with the same jobId/idempotencyKey to verify or complete idempotent delivery.'
              : 'Delivery outcome is uncertain on a non-idempotent provider. Inspect the external record and call reconcile() with its externalId before retrying.';
            job.status = 'uncertain';
            job.lastError = { kind, code, status, message: error?.message || 'Uncertain delivery result.', uncertain: true, guidance };
            job.updatedAt = finishedIso;
            job.attempts.push({
              attempt: attemptNumber,
              startedAt: new Date(startedAtMs).toISOString(),
              finishedAt: finishedIso,
              outcome: 'uncertain',
              kind,
              code,
              status,
              message: job.lastError.message,
              guidance
            });
            uncertain++;
          } else if (kind === 'temporary-failure' || (error?.retryable === true && kind !== 'permanent-failure')) {
            if (retryAfterMs !== null && retryAfterMs > 0) {
              const nextLimit = finishedMs + retryAfterMs;
              rateLimits.set(throttleKey, Math.max(rateLimits.get(throttleKey) ?? 0, nextLimit));
            }
            const backoff = Math.min(maxBackoffMs, baseBackoffMs * (2 ** Math.max(0, attemptNumber - 1)));
            const blockedUntil = Math.max(finishedMs + backoff, rateLimits.get(throttleKey) ?? 0);
            job.attempts.push({
              attempt: attemptNumber,
              startedAt: new Date(startedAtMs).toISOString(),
              finishedAt: finishedIso,
              outcome: 'temporary-failure',
              kind,
              code,
              status,
              retryAfterMs,
              message: error?.message || 'Temporary provider failure.'
            });
            job.lastError = { kind, code, status, retryAfterMs, message: error?.message || 'Temporary provider failure.', uncertain: false };
            job.updatedAt = finishedIso;
            if (job.attempts.length < job.attemptLimit) {
              job.status = 'retry-wait';
              job.nextAttemptAt = blockedUntil;
              retryWait++;
            } else {
              job.status = 'failed';
              job.completedAt = finishedIso;
              failed++;
            }
          } else {
            job.status = 'failed';
            job.completedAt = finishedIso;
            job.updatedAt = finishedIso;
            job.lastError = { kind, code, status, message: error?.message || 'Permanent delivery failure.', uncertain: false };
            job.attempts.push({
              attempt: attemptNumber,
              startedAt: new Date(startedAtMs).toISOString(),
              finishedAt: finishedIso,
              outcome: 'failed',
              kind,
              code,
              status,
              message: job.lastError.message
            });
            failed++;
          }
        }
        persist();
      }

      return { processed, delivered, retryWait, uncertain, failed, skipped };
    },

    replay(jobId, { actor = 'operator', reason = 'Operator requested manual replay' } = {}) {
      const job = jobs.get(jobId);
      if (!job) fail('Unknown delivery job: ' + jobId);
      if (job.status === 'delivered' || job.status === 'reconciled') {
        fail('Cannot replay an already completed delivery job (' + job.status + ').');
      }
      text(actor, 'replay actor', 120);
      text(reason, 'replay reason', 240);
      const replayMs = now();
      if (job.attempts.length >= job.attemptLimit) job.attemptLimit = job.attempts.length + 1;
      job.replays.push({ actor, reason, at: new Date(replayMs).toISOString() });
      job.status = 'queued';
      job.nextAttemptAt = replayMs;
      job.completedAt = null;
      job.updatedAt = new Date(replayMs).toISOString();
      persist();
      return view(job);
    },

    reconcile(jobId, { actor = 'operator', externalId, note = '' } = {}) {
      const job = jobs.get(jobId);
      if (!job) fail('Unknown delivery job: ' + jobId);
      if (!['uncertain', 'failed', 'retry-wait'].includes(job.status)) {
        fail('Only uncertain, failed, or waiting jobs can be manually reconciled.');
      }
      text(actor, 'reconcile actor', 120);
      text(String(externalId ?? ''), 'reconcile externalId', 128);
      if (typeof note !== 'string' || note.length > 240) fail('Reconcile note must be at most 240 characters.');
      const doneMs = now();
      job.status = 'reconciled';
      job.externalId = String(externalId).trim();
      job.reconciledBy = actor;
      job.reconciledAt = new Date(doneMs).toISOString();
      job.reconcileNote = note.trim();
      job.completedAt = job.reconciledAt;
      job.updatedAt = job.reconciledAt;
      persist();
      return view(job);
    },

    getJob: jobId => view(jobs.get(jobId)),
    findByIdempotencyKey: key => view(jobs.get(idempotencyIndex.get(key))),
    listJobs(filter = {}) {
      if (filter.status && !jobStatuses.has(filter.status)) fail('Unsupported job status filter: ' + filter.status);
      return [...jobs.values()]
        .filter(job =>
          (!filter.status || job.status === filter.status) &&
          (!filter.appId || job.appId === filter.appId) &&
          (!filter.recordId || job.recordId === filter.recordId) &&
          (!filter.connector || job.connector === filter.connector))
        .map(view);
    },
    summarize() {
      const counts = { queued: 0, delivering: 0, 'retry-wait': 0, delivered: 0, uncertain: 0, failed: 0, reconciled: 0 };
      for (const job of jobs.values()) counts[job.status]++;
      return Object.freeze({ total: jobs.size, ...counts });
    }
  });
}
