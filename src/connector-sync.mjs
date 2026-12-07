import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fail, id, text } from './validation.mjs';

const ownershipModes = new Set(['external', 'local', 'latest']);

function ownedDirectory(path) {
  try { mkdirSync(path, { recursive: true, mode: 0o700 }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  if (!lstatSync(path).isDirectory()) throw new Error('Sync storage path must be a directory: ' + path);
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

export function signWebhookPayload({ payload, timestamp, secret }) {
  if (typeof secret !== 'string' || !secret.length) fail('Webhook signing secret is required.');
  const ts = Number(timestamp);
  if (!Number.isSafeInteger(ts) || ts < 0) fail('Webhook timestamp must be a non-negative integer in epoch seconds.');
  const body = Buffer.isBuffer(payload) ? payload.toString('utf8') : String(payload ?? '');
  const digest = createHmac('sha256', secret).update(ts + '.' + body).digest('hex');
  return { timestamp: String(ts), signature: 'sha256=' + digest };
}

export function verifyWebhookSignature({
  payload,
  signatureHeader,
  timestampHeader,
  secret,
  maxSkewSeconds = 300,
  now = () => Date.now()
} = {}) {
  if (typeof secret !== 'string' || !secret.length) fail('Webhook verification secret is required.');
  if (typeof signatureHeader !== 'string' || !signatureHeader.trim()) {
    return { ok: false, code: 'missing-signature', error: 'Missing webhook signature header.' };
  }
  if (typeof timestampHeader !== 'string' || !/^\d+$/.test(timestampHeader.trim())) {
    return { ok: false, code: 'invalid-timestamp', error: 'Missing or invalid webhook timestamp header.' };
  }
  const ts = Number(timestampHeader.trim());
  const nowSeconds = Math.floor(now() / 1000);
  if (!Number.isSafeInteger(ts) || Math.abs(nowSeconds - ts) > maxSkewSeconds) {
    return { ok: false, code: 'stale-timestamp', error: 'Webhook timestamp is outside the allowed clock skew window.' };
  }
  const rawSig = signatureHeader.trim().replace(/^sha256=/i, '').toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(rawSig)) {
    return { ok: false, code: 'invalid-signature', error: 'Malformed webhook HMAC signature.' };
  }
  const body = Buffer.isBuffer(payload) ? payload.toString('utf8') : String(payload ?? '');
  const expectedHex = createHmac('sha256', secret).update(ts + '.' + body).digest('hex');
  const providedBuf = Buffer.from(rawSig, 'hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (providedBuf.length !== expectedBuf.length || !timingSafeEqual(providedBuf, expectedBuf)) {
    return { ok: false, code: 'invalid-signature', error: 'Webhook signature mismatch.' };
  }
  return { ok: true, timestamp: ts };
}

export function createSyncEngine({
  directory,
  streamId,
  ownership = {},
  externalIdField = 'externalId',
  now = () => Date.now()
} = {}) {
  id(streamId, 'sync streamId');
  text(externalIdField, 'externalIdField', 64);
  for (const [field, mode] of Object.entries(ownership)) {
    text(field, 'ownership field', 64);
    if (!ownershipModes.has(mode)) fail('Unsupported ownership mode for ' + field + ': ' + mode);
  }

  const statePath = directory ? join(ownedDirectory(resolve(directory)), streamId + '.sync.json') : null;
  let state = {
    cursor: null,
    records: {},
    versions: {},
    localTimes: {},
    seenEventIds: [],
    history: []
  };
  let seenSet = new Set();

  if (statePath) {
    try {
      const loaded = JSON.parse(readFileSync(statePath, 'utf8'));
      state = {
        cursor: loaded.cursor ?? null,
        records: loaded.records ?? {},
        versions: loaded.versions ?? {},
        localTimes: loaded.localTimes ?? {},
        seenEventIds: Array.isArray(loaded.seenEventIds) ? loaded.seenEventIds : [],
        history: Array.isArray(loaded.history) ? loaded.history : []
      };
      seenSet = new Set(state.seenEventIds);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }

  function persist() {
    if (!statePath) return;
    writeJsonAtomic(statePath, state);
  }

  function applySingleEvent({ eventId, externalId, sequence = 0, occurredAt, data = {}, source = 'webhook' } = {}, { deferPersist = false } = {}) {
    text(String(eventId ?? ''), 'sync eventId', 128);
    text(String(externalId ?? ''), 'sync externalId', 128);
    if (!Number.isInteger(sequence) || sequence < 0) fail('sync event sequence must be a non-negative integer');
    const occurredMs = typeof occurredAt === 'number' ? occurredAt : Date.parse(occurredAt);
    if (!Number.isFinite(occurredMs)) fail('sync event occurredAt must be a valid timestamp');
    const occurredIso = new Date(occurredMs).toISOString();
    const recordedAt = new Date(now()).toISOString();

    if (seenSet.has(eventId)) {
      state.history.push({
        action: 'duplicate-ignored',
        eventId,
        externalId,
        sequence,
        occurredAt: occurredIso,
        source,
        at: recordedAt
      });
      if (!deferPersist) persist();
      return {
        status: 'duplicate-ignored',
        record: state.records[externalId] ? structuredClone(state.records[externalId]) : null,
        preservedFields: []
      };
    }

    seenSet.add(eventId);
    state.seenEventIds.push(eventId);

    const prevVersion = state.versions[externalId];
    if (prevVersion && (sequence < prevVersion.sequence ||
        (sequence === prevVersion.sequence && occurredMs < prevVersion.occurredMs))) {
      state.history.push({
        action: 'out-of-order-ignored',
        eventId,
        externalId,
        sequence,
        occurredAt: occurredIso,
        previousSequence: prevVersion.sequence,
        previousOccurredAt: prevVersion.occurredAt,
        source,
        at: recordedAt
      });
      if (!deferPersist) persist();
      return {
        status: 'out-of-order-ignored',
        record: state.records[externalId] ? structuredClone(state.records[externalId]) : null,
        preservedFields: []
      };
    }

    const existing = state.records[externalId];
    const next = existing ? { ...existing } : { [externalIdField]: externalId };
    const preservedFields = [];
    const localFieldTimes = state.localTimes[externalId] ?? {};

    for (const [field, incomingValue] of Object.entries(data ?? {})) {
      if (field === externalIdField) continue;
      const mode = ownership[field] ?? 'external';
      if (mode === 'local' && existing && Object.hasOwn(existing, field)) {
        preservedFields.push(field);
        continue;
      }
      if (mode === 'latest' && existing && Object.hasOwn(existing, field)) {
        const localMs = localFieldTimes[field] ?? -1;
        if (localMs > occurredMs) {
          preservedFields.push(field);
          continue;
        }
      }
      next[field] = structuredClone(incomingValue);
    }

    state.records[externalId] = next;
    state.versions[externalId] = { sequence, occurredAt: occurredIso, occurredMs, eventId };
    state.history.push({
      action: existing ? 'updated' : 'created',
      eventId,
      externalId,
      sequence,
      occurredAt: occurredIso,
      source,
      preservedFields,
      at: recordedAt
    });
    if (!deferPersist) persist();
    return {
      status: existing ? 'updated' : 'created',
      record: structuredClone(next),
      preservedFields
    };
  }

  return Object.freeze({
    applyLocalEdit(externalId, patch = {}, { actor = 'user', at } = {}) {
      text(String(externalId ?? ''), 'sync externalId', 128);
      text(actor, 'sync actor', 120);
      const editMs = at === undefined ? now() : (typeof at === 'number' ? at : Date.parse(at));
      if (!Number.isFinite(editMs)) fail('sync edit timestamp must be valid');
      const existing = state.records[externalId] ?? { [externalIdField]: externalId };
      const next = { ...existing };
      const localTimes = { ...(state.localTimes[externalId] ?? {}) };
      const editedFields = [];
      for (const [field, value] of Object.entries(patch ?? {})) {
        if (field === externalIdField) continue;
        next[field] = structuredClone(value);
        localTimes[field] = editMs;
        editedFields.push(field);
      }
      state.records[externalId] = next;
      state.localTimes[externalId] = localTimes;
      state.history.push({
        action: 'local-edit',
        externalId,
        fields: editedFields,
        actor,
        at: new Date(editMs).toISOString()
      });
      persist();
      return structuredClone(next);
    },

    applyInboundEvent(event) {
      return applySingleEvent(event);
    },

    async runScheduledSync({ fetchPage, mode = 'incremental', startCursor = undefined, maxPages = 50 } = {}) {
      if (typeof fetchPage !== 'function') throw new TypeError('runScheduledSync requires a fetchPage function');
      if (!['incremental', 'backfill'].includes(mode)) fail('Sync mode must be incremental or backfill');
      if (!Number.isInteger(maxPages) || maxPages < 1 || maxPages > 500) fail('maxPages must be an integer from 1 to 500');

      const initialCursor = mode === 'backfill' ? (startCursor ?? null) : (state.cursor ?? null);
      let cursor = initialCursor;
      let pagesProcessed = 0;
      const counts = { created: 0, updated: 0, duplicateIgnored: 0, outOfOrderIgnored: 0 };

      for (let pageIndex = 0; pageIndex < maxPages; pageIndex++) {
        const page = await fetchPage(cursor);
        const items = Array.isArray(page?.items) ? page.items : [];
        for (const item of items) {
          const res = applySingleEvent({ ...item, source: mode }, { deferPersist: true });
          if (res.status === 'created') counts.created++;
          else if (res.status === 'updated') counts.updated++;
          else if (res.status === 'duplicate-ignored') counts.duplicateIgnored++;
          else if (res.status === 'out-of-order-ignored') counts.outOfOrderIgnored++;
        }
        pagesProcessed++;
        cursor = page?.nextCursor ?? null;
        if (mode === 'incremental') state.cursor = cursor;
        persist();
        if (!page?.hasMore) break;
      }

      return { mode, pagesProcessed, startCursor: initialCursor, endCursor: cursor, counts };
    },

    getState: () => Object.freeze({
      streamId,
      cursor: state.cursor,
      recordCount: Object.keys(state.records).length,
      seenEvents: state.seenEventIds.length,
      historyLength: state.history.length
    }),
    getRecord: externalId => (state.records[externalId] ? structuredClone(state.records[externalId]) : null),
    listRecords: () => Object.values(state.records).map(record => structuredClone(record)),
    getHistory: externalId => (externalId
      ? state.history.filter(entry => entry.externalId === externalId)
      : state.history.slice())
  });
}
