import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { loadStarter, loadStarterCatalog, loadStarterManifest } from '../src/starter-templates.mjs';
import { createStudioServer } from '../src/studio.mjs';

const studio = '/__sintheto/studio';

test('starter catalog exposes consistent versions, capabilities, presets, reset behavior, and upgrade notes', async () => {
  const catalog = await loadStarterCatalog();
  assert.equal(catalog.length, 8);
  for (const manifest of catalog) {
    assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
    assert.ok(manifest.audience.length > 0);
    assert.ok(manifest.job.length > 0);
    assert.ok(manifest.capabilities.length > 0);
    assert.deepEqual(manifest.connectors, []);
    assert.ok(manifest.setupFields.length >= 3);
    assert.deepEqual(manifest.fixturePresets, ['sample', 'blank']);
    assert.match(manifest.resetBehavior, /memory/i);
    assert.ok(manifest.upgradeNotes.length >= 1);
    assert.equal(manifest.upgradeNotes[0].version, manifest.version);
    assert.deepEqual(await loadStarterManifest(manifest.id), manifest);

    const blank = await loadStarter(manifest.id, Date.now(), { preset: 'blank' });
    assert.ok(blank.fixtures.every(collection => collection.rows.length === 0));
  }
  await assert.rejects(() => loadStarter('purchase-approvals', Date.now(), { preset: 'unknown' }), /sample or blank/);
});

test('starter can be previewed before choosing, started blank, reset, and copied into independent drafts', async t => {
  const draftDirectory = await mkdtemp(join(tmpdir(), 'sintheto-starter-contract-'));
  t.after(() => rm(draftDirectory, { recursive: true, force: true }));
  const server = createStudioServer({ draftDirectory });
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;

  const get = async path => {
    const response = await fetch(origin + path);
    assert.equal(response.status, 200);
    return response;
  };
  const post = async (path, values) => {
    const response = await fetch(origin + path, {
      method: 'POST', headers: { origin }, body: new URLSearchParams(values), redirect: 'manual'
    });
    return { status: response.status, location: response.headers.get('location'), html: await response.text() };
  };
  const revision = async () => (await (await get(studio)).text()).match(/name="revision" value="([^"]+)"/)[1];

  // Start an existing draft first and verify pre-selection starter preview does not disturb it.
  assert.equal((await post(studio + '/draft', {
    revision: await revision(),
    goal: 'Create a website called "Existing Draft" with "Keep me intact."'
  })).status, 303);

  const blueprint = await (await get(studio + '/blueprints/purchase-approvals')).text();
  assert.match(blueprint, /Starter delivery contract[\s\S]*v1\.1\.0[\s\S]*Procurement leads/);
  assert.match(blueprint, /href="\/__sintheto\/studio\/starter-preview\/purchase-approvals">Preview starter/);

  const previewRes = await get(studio + '/starter-preview/purchase-approvals?device=phone');
  assert.match(previewRes.headers.get('content-security-policy'), /frame-src 'self'/);
  const previewHtml = await previewRes.text();
  assert.match(previewHtml, /Purchase approvals[\s\S]*v1\.1\.0/);
  assert.match(previewHtml, /class="phone"[^>]+src="\/__sintheto\/studio\/starter-view\/purchase-approvals\/northline"/);
  assert.match(previewHtml, /Use starter with sample data/);
  assert.match(previewHtml, /Start blank \(your own data\)/);

  const viewRes = await get(studio + '/starter-view/purchase-approvals/northline');
  assert.match(viewRes.headers.get('content-security-policy'), /form-action 'none'/);
  assert.match(await viewRes.text(), /--sin-accent:#4338ca[\s\S]*Requests in register<\/dt><dd>24<\/dd>/);

  const darkPreviewHtml = await (await get(studio + '/starter-preview/purchase-approvals?theme=dark')).text();
  assert.match(darkPreviewHtml, /aria-label="Preview theme"/);
  assert.match(darkPreviewHtml, /src="\/__sintheto\/studio\/starter-view\/purchase-approvals\/northline\?theme=dark"/);
  const darkViewHtml = await (await get(studio + '/starter-view/purchase-approvals/northline?theme=dark')).text();
  assert.match(darkViewHtml, /color-scheme:dark;[^"]*--sin-canvas:#101525/);

  const adminView = await (await get(studio + '/starter-view/admin-operations/admin-operations')).text();
  assert.match(adminView, /--sin-accent:#33475b[\s\S]*Visible requests<\/dt><dd>3<\/dd>/);

  // Open draft was not replaced by previewing starters.
  assert.equal(JSON.parse(await (await get(studio + '/export')).text()).title, 'Existing Draft');

  // Choose Service Desk blank, enter own record, then toggle reset-preview between sample and blank.
  assert.equal((await post(studio + '/template', {
    revision: await revision(), template: 'service-desk', preset: 'blank'
  })).status, 303);
  assert.match(await (await get('/service-desk')).text(), /New requests<\/dt><dd>0<\/dd>/);
  assert.doesNotMatch(await (await get('/service-desk')).text(), /class="ops-breakdown"/);
  assert.equal((await post('/service-desk/tickets', {
    text: 'Own workspace request', category: 'Access', team: 'Finance', priority: 'Routine'
  })).status, 303);
  assert.match(await (await get('/service-desk/queue')).text(), /Own workspace request/);

  assert.equal((await post(studio + '/reset-preview', { revision: await revision(), preset: 'sample' })).status, 303);
  const resetQueue = await (await get('/service-desk/queue')).text();
  assert.match(resetQueue, /Replace damaged headset at reception/);
  assert.doesNotMatch(resetQueue, /Own workspace request/);

  assert.equal((await post(studio + '/reset-preview', { revision: await revision(), preset: 'blank' })).status, 303);
  assert.match(await (await get('/service-desk')).text(), /New requests<\/dt><dd>0<\/dd>/);
  assert.doesNotMatch(await (await get('/service-desk')).text(), /class="ops-breakdown"/);

  // Create two independent saved copies from the same starter and edit them independently.
  assert.equal((await post(studio + '/save-copy', { revision: await revision(), name: 'IT Service Desk' })).status, 303);
  assert.equal((await post(studio + '/edit', { revision: await revision(), title: 'IT Help Desk' })).status, 303);
  assert.equal((await post(studio + '/template', { revision: await revision(), template: 'service-desk', preset: 'blank' })).status, 303);
  assert.equal((await post(studio + '/save-copy', { revision: await revision(), name: 'Facilities Service Desk' })).status, 303);
  assert.equal((await post(studio + '/edit', { revision: await revision(), title: 'Facilities Help Desk' })).status, 303);

  const gallery = await (await get(studio)).text();
  const itId = gallery.match(/name="draftId" value="([^"]+)"><strong>IT Service Desk<\/strong>/)[1];
  const facId = gallery.match(/name="draftId" value="([^"]+)"><strong>Facilities Service Desk<\/strong>/)[1];
  assert.notEqual(itId, facId);

  assert.equal((await post(studio + '/open-draft', { revision: await revision(), draftId: itId })).status, 303);
  assert.equal(JSON.parse(await (await get(studio + '/export')).text()).title, 'IT Help Desk');
  assert.equal((await post(studio + '/open-draft', { revision: await revision(), draftId: facId })).status, 303);
  assert.equal(JSON.parse(await (await get(studio + '/export')).text()).title, 'Facilities Help Desk');
});
