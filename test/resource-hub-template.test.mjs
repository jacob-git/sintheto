import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createStudioServer } from '../src/studio.mjs';

const studio = '/__sintheto/studio';
const app = '/resource-hub';
const policyTaskId = '71000000-0000-4000-8000-000000000002';

test('resource hub starter provides searchable policies, onboarding task completion, and maintenance guidance', async t => {
  const server = createStudioServer();
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const get = async path => {
    const response = await fetch(origin + path);
    assert.equal(response.status, 200);
    return response.text();
  };
  const post = async (path, values) => {
    const response = await fetch(origin + path, {
      method: 'POST', headers: { origin }, body: new URLSearchParams(values), redirect: 'manual'
    });
    return { status: response.status, location: response.headers.get('location'), html: await response.text() };
  };

  assert.equal((await post(studio + '/template', { template: 'resource-hub', revision: 0 })).status, 303);
  const home = await get(app);
  assert.match(home, /class="app-body editorial-app" data-typography="editorial"[^>]+--sin-accent:#7a5311/);
  assert.match(home, /6 matching records/);
  assert.match(home, /Expense and travel policy/);

  const policySearch = await get(app + '?guide-index.q=expense');
  assert.match(policySearch, /1 matching record/);
  assert.match(policySearch, /Expense and travel policy/);
  assert.doesNotMatch(policySearch, /Access and security basics/);
  const policyHref = policySearch.match(/href="(\/resource-hub\?[^"]+selection%3Aguide[^"]+)"/)[1].replaceAll('&amp;', '&');
  const policyDetail = await get(policyHref);
  assert.match(policyDetail.split('<div class="browse-detail-panel">')[1], /Finance Operations[\s\S]*Attach itemized receipts within five business days/);

  const categoryFilter = await get(app + '?guide-index.filter-category=Policies');
  assert.match(categoryFilter, /2 matching records/);
  assert.match(categoryFilter, /Expense and travel policy[\s\S]*Access and security basics/);

  const onboarding = await get(app + '/onboarding');
  assert.match(onboarding, /Read the expense and travel policy/);
  const editTask = await get(app + '/onboarding?tasks.record=' + policyTaskId);
  const [, revision] = editTask.match(/name="_sintheto_revision" value="([a-f0-9]{64})"/);
  const saved = await post(app + '/tasks/' + policyTaskId, {
    _sintheto_revision: revision,
    task: 'Read the expense and travel policy',
    phase: 'Day 1',
    guide: '70000000-0000-4000-8000-000000000001',
    done: 'true',
    notes: 'Reviewed $5,000 escalation threshold.'
  });
  assert.equal(saved.status, 303);
  assert.match(await get(app + '/onboarding?tasks.filter-done=true'), /1 matching record[\s\S]*Read the expense and travel policy/);
  const openTasks = (await get(app + '/onboarding?tasks.filter-done=false')).split('<ul class="entity-saved">')[0];
  assert.match(openTasks, /3 matching records/);
  assert.doesNotMatch(openTasks, /Read the expense and travel policy/);

  assert.match(await get(app + '/first-week'), /Days 2–3/);
  assert.match(await get(app + '/agreements'), /Write down decisions/);
  const maintain = await get(app + '/maintain');
  assert.match(maintain, /Keep this reference hub useful/);
  assert.equal((await post(app + '/add-guide', {
    title: 'Quarterly audit checklist',
    category: 'Policies',
    owner: 'Operations Lead',
    updated: '2026-12-06',
    summary: 'Steps for reviewing active workspace policies.',
    guidance: 'Verify owner and review date for each guide.'
  })).status, 303);
  assert.match(await get(app + '?guide-index.q=Quarterly+audit'), /Quarterly audit checklist/);

  const exported = await get(studio + '/export');
  assert.equal(JSON.parse(exported).id, 'resource-hub');
  assert.doesNotMatch(exported, /Finance Operations|Quarterly audit checklist|Reviewed \$5,000/);
});
