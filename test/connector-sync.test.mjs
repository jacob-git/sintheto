import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createSyncEngine, signWebhookPayload, verifyWebhookSignature } from '../src/connector-sync.mjs';

test('webhook HMAC signing and verification enforce integrity and replay timestamp bounds', () => {
  const secret = 'webhook-signing-secret-v1';
  const payload = JSON.stringify({ eventId: 'evt-1', externalId: 'ext-9', status: 'paid' });
  const nowMs = Date.parse('2026-12-07T12:00:00Z');
  const nowSec = Math.floor(nowMs / 1000);

  const signed = signWebhookPayload({ payload, timestamp: nowSec, secret });
  assert.equal(verifyWebhookSignature({
    payload,
    signatureHeader: signed.signature,
    timestampHeader: signed.timestamp,
    secret,
    now: () => nowMs
  }).ok, true);

  // Tampered payload rejected.
  const tampered = verifyWebhookSignature({
    payload: '{"eventId":"evt-1","externalId":"ext-9","status":"void"}',
    signatureHeader: signed.signature,
    timestampHeader: signed.timestamp,
    secret,
    now: () => nowMs
  });
  assert.equal(tampered.ok, false);
  assert.equal(tampered.code, 'invalid-signature');

  // Wrong secret rejected.
  const wrongSecret = verifyWebhookSignature({
    payload,
    signatureHeader: signed.signature,
    timestampHeader: signed.timestamp,
    secret: 'wrong-secret',
    now: () => nowMs
  });
  assert.equal(wrongSecret.ok, false);
  assert.equal(wrongSecret.code, 'invalid-signature');

  // Stale timestamp rejected (> maxSkewSeconds).
  const stale = verifyWebhookSignature({
    payload,
    signatureHeader: signed.signature,
    timestampHeader: String(nowSec - 601),
    secret,
    now: () => nowMs
  });
  assert.equal(stale.ok, false);
  assert.equal(stale.code, 'stale-timestamp');

  // Missing header rejected.
  const missing = verifyWebhookSignature({
    payload,
    signatureHeader: '',
    timestampHeader: signed.timestamp,
    secret,
    now: () => nowMs
  });
  assert.equal(missing.ok, false);
  assert.equal(missing.code, 'missing-signature');
});

test('sync engine handles duplicate/out-of-order events, field ownership, interrupted sync resume, and backfill', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'sintheto-sync-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const clockMs = Date.parse('2026-12-07T12:00:00Z');
  const ownership = {
    title: 'external',
    internalNote: 'local',
    priority: 'latest'
  };
  const engine1 = createSyncEngine({ directory: dir, streamId: 'vendor-bills', ownership, now: () => clockMs });

  // Initial webhook event creates record.
  const ev1 = engine1.applyInboundEvent({
    eventId: 'evt-100',
    externalId: 'bill-1',
    sequence: 2,
    occurredAt: '2026-12-07T10:00:00Z',
    data: { title: 'Boiler Service', internalNote: 'Imported draft', priority: 'normal', amount: 420 }
  });
  assert.equal(ev1.status, 'created');

  // User edits locally-owned and latest-owned fields at 10:30Z.
  engine1.applyLocalEdit('bill-1', {
    internalNote: 'Approved by Facilities lead',
    priority: 'urgent'
  }, { actor: 'ops-sam', at: '2026-12-07T10:30:00Z' });

  // Newer webhook at 11:00Z (sequence 3) tries to overwrite all fields.
  const ev2 = engine1.applyInboundEvent({
    eventId: 'evt-101',
    externalId: 'bill-1',
    sequence: 3,
    occurredAt: '2026-12-07T11:00:00Z',
    data: { title: 'Boiler Service (Final Invoice)', internalNote: 'Should NOT overwrite', priority: 'low', amount: 450 }
  });
  assert.equal(ev2.status, 'updated');
  assert.deepEqual(ev2.preservedFields, ['internalNote']); // priority updated because 11:00Z > 10:30Z
  assert.equal(engine1.getRecord('bill-1').internalNote, 'Approved by Facilities lead');
  assert.equal(engine1.getRecord('bill-1').title, 'Boiler Service (Final Invoice)');
  assert.equal(engine1.getRecord('bill-1').priority, 'low');

  // Repeated eventId is deduplicated cleanly.
  const dup = engine1.applyInboundEvent({
    eventId: 'evt-101',
    externalId: 'bill-1',
    sequence: 3,
    occurredAt: '2026-12-07T11:00:00Z',
    data: { title: 'Should ignore duplicate' }
  });
  assert.equal(dup.status, 'duplicate-ignored');

  // Out-of-order older sequence event does not regress state.
  const stale = engine1.applyInboundEvent({
    eventId: 'evt-099',
    externalId: 'bill-1',
    sequence: 1,
    occurredAt: '2026-12-07T09:00:00Z',
    data: { title: 'Older Draft Name', amount: 300 }
  });
  assert.equal(stale.status, 'out-of-order-ignored');
  assert.equal(engine1.getRecord('bill-1').title, 'Boiler Service (Final Invoice)');
  assert.equal(engine1.getRecord('bill-1').amount, 450);

  // Interrupted 3-page scheduled incremental sync: page 1 succeeds, page 2 fails mid-run.
  const pages = new Map([
    [null, {
      items: [
        { eventId: 'sync-1', externalId: 'bill-2', sequence: 1, occurredAt: '2026-12-07T11:05:00Z', data: { title: 'Filter Kit', amount: 85 } }
      ],
      nextCursor: 'cursor-page-2',
      hasMore: true
    }],
    ['cursor-page-2', {
      items: [
        { eventId: 'sync-2', externalId: 'bill-3', sequence: 1, occurredAt: '2026-12-07T11:10:00Z', data: { title: 'Valve Replacement', amount: 210 } }
      ],
      nextCursor: 'cursor-page-3',
      hasMore: true
    }],
    ['cursor-page-3', {
      items: [
        { eventId: 'sync-3', externalId: 'bill-4', sequence: 1, occurredAt: '2026-12-07T11:15:00Z', data: { title: 'Safety Audit', amount: 600 } }
      ],
      nextCursor: 'cursor-end',
      hasMore: false
    }]
  ]);

  let failPage2 = true;
  const fetchWithOutage = async cursor => {
    if (failPage2 && cursor === 'cursor-page-2') throw new Error('Upstream read timeout');
    return pages.get(cursor);
  };

  await assert.rejects(() => engine1.runScheduledSync({ fetchPage: fetchWithOutage }), /Upstream read timeout/);
  assert.equal(engine1.getState().cursor, 'cursor-page-2');

  // Reload engine from disk after process restart and resume cleanly from cursor-page-2.
  failPage2 = false;
  const engine2 = createSyncEngine({ directory: dir, streamId: 'vendor-bills', ownership, now: () => clockMs });
  assert.equal(engine2.getState().cursor, 'cursor-page-2');

  const resumed = await engine2.runScheduledSync({ fetchPage: fetchWithOutage });
  assert.equal(resumed.startCursor, 'cursor-page-2');
  assert.equal(resumed.endCursor, 'cursor-end');
  assert.equal(resumed.pagesProcessed, 2);
  assert.equal(engine2.listRecords().length, 4);

  // Backfill from historical cursor adds bill-0 without overwriting bill-1's newer title or moving incremental cursor-end.
  const backfill = await engine2.runScheduledSync({
    mode: 'backfill',
    startCursor: 'hist-0',
    fetchPage: async () => ({
      items: [
        { eventId: 'backfill-0', externalId: 'bill-0', sequence: 1, occurredAt: '2026-12-06T08:00:00Z', data: { title: 'Historical Pump', amount: 120 } },
        { eventId: 'backfill-1', externalId: 'bill-1', sequence: 1, occurredAt: '2026-12-06T08:05:00Z', data: { title: 'Stale Historical Title' } }
      ],
      nextCursor: 'hist-end',
      hasMore: false
    })
  });
  assert.deepEqual(backfill.counts, { created: 1, updated: 0, duplicateIgnored: 0, outOfOrderIgnored: 1 });
  assert.equal(engine2.getState().cursor, 'cursor-end');
  assert.equal(engine2.getRecord('bill-0').title, 'Historical Pump');
  assert.equal(engine2.getRecord('bill-1').title, 'Boiler Service (Final Invoice)');

  const bill1History = engine2.getHistory('bill-1').map(entry => entry.action);
  assert.deepEqual(bill1History, [
    'created',
    'local-edit',
    'updated',
    'duplicate-ignored',
    'out-of-order-ignored',
    'out-of-order-ignored'
  ]);
});
