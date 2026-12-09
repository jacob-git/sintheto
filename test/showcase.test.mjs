import { workflowFields } from '../scripts/workflow-form-fixture.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const cliPath = new URL('../src/cli.mjs', import.meta.url).pathname;
async function startShowcase(t, root) {
  const child = spawn(process.execPath, [cliPath, 'showcase', '--port', '0'], { cwd: root, stdio: ['ignore', 'pipe', 'inherit'] });
  const close = async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const done = once(child, 'exit'); child.kill(); await done;
    }
  };
  t.after(close);
  const origin = await new Promise((resolve, reject) => {
    let output = '';
    const timeout = setTimeout(() => reject(new Error('Showcase did not start')), 5000);
    child.stdout.on('data', chunk => {
      output += chunk;
      const found = /http:\/\/127\.0\.0\.1:\d+/.exec(output);
      if (found) { clearTimeout(timeout); resolve(found[0]); }
    });
    child.once('error', error => { clearTimeout(timeout); reject(error); });
    child.once('exit', code => { clearTimeout(timeout); reject(new Error('Showcase exited: ' + code)); });
  });
  return { origin, close };
}

test('one showcase serves four curated workspaces with independent fixtures and blueprints', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-showcase-'));
  const { origin, close } = await startShowcase(t, root);
  t.after(async () => {
    try { assert.deepEqual(await readdir(root), []); }
    finally { await rm(root, { recursive: true, force: true }); }
  });
  const get = async route => {
    const response = await fetch(origin + route);
    assert.equal(response.status, 200);
    return response.text();
  };
  const submit = async (route, values) => {
    const response = await fetch(origin + route, { method: 'POST', body: new URLSearchParams(values),
      headers: { origin }, redirect: 'manual' });
    return { status: response.status, html: await response.text(), location: response.headers.get('location') };
  };
  const post = async (route, values) => (await submit(route, values)).status;
  const home = await get('/');
  const studio = '/__sintheto/studio';
  assert.match(home, /href="\/__sintheto\/studio">Open Studio/);
  assert.match(home, /href="#apps">Explore demos/);
  assert.match(await get('/__sintheto/get-started'), /href="\/__sintheto\/studio">Open Studio/);
  assert.match(home, /<h2 id="apps" tabindex="-1">Explore the demos<\/h2>/);
  const directory = home.match(/<ul class="app-grid">([\s\S]*?)<\/ul>/)?.[1];
  const demos = [...directory.matchAll(/class="app-card" href="\/([^"]+)"/g)].map(([, id]) => id);
  assert.deepEqual(demos, ['northline', 'hospital-facilities', 'service-desk', 'customer-onboarding']);
  assert.equal((await fetch(origin + '/directory')).status, 404);
  const blueprints = [...directory.matchAll(/class="app-blueprint" href="([^"]+)"/g)].map(([, path]) => path);
  assert.equal(blueprints.length, [...directory.matchAll(/class="app-card"/g)].length);
  const customizers = [...directory.matchAll(/class="app-customize" href="([^"]+)"/g)].map(([, path]) => path);
  assert.equal(customizers.length, demos.length);
  assert.match(directory, /For Procurement leads and department budget owners/);
  assert.ok(customizers.includes('/__sintheto/studio/starter-preview/purchase-approvals'));
  for (const path of blueprints) assert.match(await get(path), /Read-only blueprint/);
  const blueprintPath = '/__sintheto/blueprints/northline';
  const blueprint = await get(blueprintPath);
  const ruleLink = blueprint.match(/href="#(json-[\w-]+)">If Estimated cost is at least \$5,000/)[1];
  const rulePath = JSON.parse(Buffer.from(ruleLink.slice(5), 'base64url'));
  assert.match(blueprint, new RegExp('id="' + ruleLink + '" tabindex="-1"><span class="indent"> +</span>\\{'));
  assert.match(blueprint, /Move to Escalated review/);
  assert.match(blueprint, /Set a deadline 48 hours after submission/);
  assert.doesNotMatch(blueprint, /Vehicle safety inspection kits/);
  const download = await fetch(origin + blueprintPath + '/download');
  assert.equal(download.headers.get('content-disposition'), 'attachment; filename="northline.json"');
  const downloaded = await download.text();
  const definition = JSON.parse(downloaded);
  assert.deepEqual(definition, JSON.parse(await readFile(new URL('../apps/northline.json', import.meta.url))));
  assert.deepEqual(rulePath.reduce((node, key) => node[key], definition).when, { op: 'gte', field: 'amount', value: 5000 });
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
  const source = blueprint.match(/<code id="blueprint-json">([\s\S]+?)<\/code>/)[1]
    .replace(/<\/?span\b[^>]*>/g, '').replace(/&([a-z]+|#39);/g, (_, name) => entities[name]);
  assert.equal(source, downloaded);
  assert.equal((await fetch(origin + blueprintPath + '/download', { method: 'POST' })).status, 404);
  const overview = await get('/northline');
  assert.match(overview, /class="app-body workspace-app"/);
  assert.match(overview, /data-density="compact"[^>]+--sin-accent:#4338ca/);
  assert.match(overview, /Requests in register<\/dt><dd>24<\/dd>/);
  assert.match(overview, /Awaiting a decision<\/dt><dd>14<\/dd>/);
  assert.match(overview, /Escalated review<\/dt><dd>4<\/dd>/);
  assert.match(overview, /Approved spend<\/dt><dd>\$17,005\.00<\/dd>/);
  assert.match(overview, /class="app-monogram" aria-hidden="true">NS<\/span>/);
  assert.match(overview, /<svg class="app-nav-icon"[^>]+>[\s\S]*?<span>Spend overview<\/span>/);
  assert.match(overview, /class="ops-metric-linked"><dt>Awaiting a decision<\/dt>/);
  assert.match(overview, /data-tone="warning"><dt>Escalated review<\/dt>/);
  assert.match(overview, /data-tone="success"><dt>Approved spend<\/dt>/);
  assert.match(overview, /class="ops-breakdown" role="region" aria-label="Status breakdown"[\s\S]*class="ops-bar-segment"/);
  assert.match(overview, /class="ops-attention" aria-label="Needs attention"[\s\S]*Rugged tablets for the night shift/);
  assert.match(overview, /class="ops-breakdown ops-category-breakdown" role="region" aria-label="Breakdown by Department"/);
  assert.match(overview, /\.workspace-app \.ops-actions\{[^}]*flex:0 1 auto;min-width:0;max-width:100%\}/);
  assert.doesNotMatch(overview, /\.workspace-app \.ops-actions\{[^}]*flex:none/);
  assert.match(overview, /class="app-nav-count" data-alert="true">14<\/span>/);
  assert.match(overview, /href="\/northline\/register"[^>]*aria-label="Requests in register: 24 · Open Purchase register"/);
  assert.match(overview, /href="\/northline\/requests\?spend\.state=escalated-review"[^>]*aria-label="Escalated review: 4 · Filter in Review queue"/);
  assert.match(await get('/northline/requests?spend.state=escalated-review'), /4 matching requests/);
  assert.match(await get('/northline/requests?spend.state=approved'), /Vehicle safety inspection kits/);
  const register = await get('/northline/register');
  assert.match(register, /workflow-register-table/);
  assert.match(register, /workflow-register-cards/);
  assert.match(register, /Vehicle safety inspection kits/);
  const historical = await get('/northline/purchase/10000000-0000-4000-8000-000000000005');
  assert.match(historical, /Dec 1, 2026, 7:12 PM UTC/);
  assert.match(historical, /<dt>Due<\/dt><dd><time datetime=/);
  assert.doesNotMatch(historical, /Overdue/);
  assert.match(historical, /Status: Declined[\s\S]*Decline purchase[\s\S]*datetime="2026-12-01T19:12:00.000Z"[\s\S]*same visit is already covered/);
  const intake = await get('/northline/intake');
  assert.match(intake, /New purchase request[\s\S]*Submit and view request/);
  assert.doesNotMatch(intake, /class="workflow-rows"/);
  assert.equal(await post('/northline/spend', { text: 'Invalid', team: 'Not an option', supplier: 'Synthetic', amount: '1' }), 422);
  const supplier = 'Example Supplier <test>';
  const rejected = await submit('/northline/spend', { text: 'Inventory scanners', team: 'Technology', supplier, amount: '-5' });
  assert.equal(rejected.status, 422);
  assert.match(rejected.html, /<h1 id="main-content" tabindex="-1">Request a purchase<\/h1>/);
  assert.match(rejected.html, /name="text"[^>]*value="Inventory scanners"/);
  assert.match(rejected.html, /value="Technology" selected/);
  assert.match(rejected.html, /name="supplier"[^>]*value="Example Supplier &lt;test&gt;"/);
  assert.match(rejected.html, /name="amount" required aria-invalid="true" aria-describedby="field-spend\.amount-error" autofocus[^>]*value="-5"/);
  assert.match(rejected.html, /id="field-spend\.amount-error">Estimated cost must be greater than \$0/);
  assert.equal(await post('/northline/spend', { text: 'Storage crates', team: 'Facilities', supplier, amount: '4999' }), 303);
  const created = await submit('/northline/spend', { text: 'Inventory scanners', team: 'Technology', supplier, amount: '5000', _sintheto_focus: 'record' });
  assert.equal(created.status, 303);
  assert.match(created.location, /^\/northline\/purchase\/[0-9a-f-]{36}#main-content$/);
  assert.match(await get(created.location.split('#')[0]), /Inventory scanners[\s\S]*Decision history[\s\S]*Submitted/);
  const queue = await get('/northline/requests');
  assert.doesNotMatch(queue, /name="text"|Vehicle safety inspection kits/);
  assert.match(queue, /href="#workflow-spend\.[0-9a-f-]{36}">Jump to first result/);
  assert.match(queue, /data-tone="warning"><div class="workflow-record-heading"><strong><a[^>]+>Inventory scanners/);
  assert.match(queue, /Inventory scanners<\/a><\/strong><span class="record-state">Escalated review[\s\S]*Storage crates<\/a><\/strong><span class="record-state">Standard review/);
  assert.match(queue, /Page 1 of 2/);
  assert.match(queue, /<details name="workflow-spend\.[0-9a-f-]{36}-decisions"><summary aria-label="Approve purchase · Inventory scanners"><svg class="action-icon"[^>]+>[\s\S]*?<span data-action-tone="success">Approve purchase<\/span><\/summary>/);
  assert.match(queue, /\$5,480\.00/);
  assert.doesNotMatch(queue, /<details name="workflow-spend\.[^"]+" open/);
  assert.match(queue, /<select name="spend\.deadline">[\s\S]*<option value="overdue">Overdue<\/option>/);
  assert.doesNotMatch(queue, /Needs escalation/);
  assert.doesNotMatch(queue, /Replace six returns workstations[\s\S]*?workflow-deadline-tag[\s\S]*?Emergency generator transfer-switch service/);
  assert.match(queue, /Rugged tablets for the night shift[\s\S]*?class="workflow-deadline-tag">Overdue<\/strong>[\s\S]*?Replace two warehouse lift batteries[\s\S]*?class="workflow-deadline-tag">Overdue<\/strong>/);
  const secondPage = await get('/northline/requests?spend.page=2');
  assert.match(secondPage, /Page 2 of 2/);
  assert.match(secondPage, /Spare barcode scanners for inbound/);
  assert.doesNotMatch(secondPage, /Inventory scanners/);
  const allStatuses = await get('/northline/requests?spend.state=*&spend.q=vehicle+safety');
  assert.match(allStatuses, /Vehicle safety inspection kits/);
  const empty = await get('/northline/requests?spend.q=no-such-purchase');
  assert.match(empty, /No requests match these filters/);
  assert.doesNotMatch(empty, /Jump to first result/);
  const narrowed = await get('/northline/requests?spend.q=scanners');
  assert.match(narrowed, /Inventory scanners/);
  assert.doesNotMatch(narrowed, /Storage crates/);
  const overdue = await get('/northline/requests?spend.deadline=overdue');
  assert.match(overdue, /6 matching requests/);
  assert.match(overdue, /Rugged tablets for the night shift[\s\S]*Replace two warehouse lift batteries[\s\S]*Queue monitors for the dispatch desk[\s\S]*Weatherproof gate labels[\s\S]*Expand asset labeling at the Dallas hub[\s\S]*Spare barcode scanners for inbound/);
  assert.doesNotMatch(overdue, /Replace six returns workstations|Emergency generator transfer-switch service|Inventory scanners|Storage crates|Counter microphones for the service desk|Vehicle safety inspection kits|Duplicate dock maintenance visit/);
  const overdueEscalated = await get('/northline/requests?spend.state=escalated-review&spend.deadline=overdue');
  assert.match(overdueEscalated, /2 matching requests/);
  assert.match(overdueEscalated, /Rugged tablets for the night shift[\s\S]*Replace two warehouse lift batteries/);
  assert.doesNotMatch(overdueEscalated, /Replace six returns workstations|Emergency generator transfer-switch service|Inventory scanners/);
  assert.match(await get('/northline/requests?spend.state=*&spend.deadline=overdue'), /6 matching requests/);
  const details = await get('/northline/register');
  const link = details.match(/href="(\/northline\/purchase\/[0-9a-f-]{36})">Inventory scanners/)[1];
  const id = link.split('/').at(-1);
  assert.match(await get(link), /Example Supplier &lt;test&gt;/);
  const approvalPath = '/northline/spend/' + id;
  const approval = workflowFields(queue, approvalPath, { current: 'escalated-review', decision: 'approve-escalated' });
  const noConfirmation = await submit(approvalPath, approval);
  assert.equal(noConfirmation.status, 422);
  assert.match(noConfirmation.html, /data-density="compact"[^>]+--sin-accent:#4338ca/);
  assert.match(noConfirmation.html, /aria-label="Confirm approval decision · Inventory scanners" aria-invalid="true"[^>]*autofocus/);
  assert.match(noConfirmation.html, /<details name="workflow-spend\.[0-9a-f-]{36}-decisions" open><summary aria-label="Approve purchase · Inventory scanners">/);
  assert.equal((noConfirmation.html.match(/-decisions" open/g) ?? []).length, 1);
  const approved = await submit(approvalPath, { ...approval, approved: 'yes', decisionReason: 'Replaces failed equipment', _sintheto_focus: 'record' });
  assert.deepEqual({ status: approved.status, location: approved.location }, { status: 303, location: '/northline/requests#workflow-filters-spend' });
  assert.doesNotMatch(await get('/northline/requests'), /Inventory scanners/);
  assert.match(await get(link), /Status: Approved[\s\S]*Decision history[\s\S]*Approve purchase[\s\S]*Replaces failed equipment/);
  const crateLink = details.match(/href="(\/northline\/purchase\/[0-9a-f-]{36})">Storage crates/)[1];
  const declinePath = '/northline/spend/' + crateLink.split('/').at(-1);
  assert.equal(await post(declinePath, workflowFields(await get('/northline/requests'), declinePath, {
    current: 'standard-review', decision: 'decline-standard', approved: 'yes', decisionReason: 'Existing stock is sufficient'
  })), 303);
  assert.match(await get(crateLink), /Status: Declined[\s\S]*Decision history[\s\S]*Decline purchase[\s\S]*Existing stock is sufficient/);
  assert.match(await get('/northline'), /Approved spend<\/dt><dd>\$22,005\.00<\/dd>/);

  const hospital = '/hospital-facilities';
  const board = hospital + '/equipment?availability-board.q=LC-042';
  assert.match(await get(hospital), /Awaiting release review<\/dt><dd>1<\/dd>/);
  const onHold = await get(board);
  assert.match(onHold, /data-typography="humanist" data-density="comfortable"[^>]+--sin-accent:#006b68/);
  assert.match(onHold, /Linen cart · LC-042/);
  assert.match(onHold, /<td>On hold<\/td>/);
  assert.match(onHold, /1 matching record/);
  assert.match(onHold, /entity-mobile-cards/);
  const workOrder = hospital + '/repairs/51000000-0000-4000-8000-000000000002';
  const release = workflowFields(await get(hospital + '/queue'), workOrder, { current: 'release-review', next: 'released' });
  assert.equal(await post(workOrder, release), 422);
  assert.equal(await post(workOrder, { ...release, approved: 'yes' }), 303);
  assert.match(await get(board), /<td>Available<\/td>/);
  assert.match(await get(hospital), /Awaiting release review<\/dt><dd>0<\/dd>/);
  assert.match(await get(hospital + '/history'), /LC-042: Worn caster/);
  assert.match(await get('/northline'), /Approved spend<\/dt><dd>\$22,005\.00<\/dd>/);

  const service = '/service-desk';
  assert.match(await get(service), /data-density="compact"[^>]+--sin-accent:#1456a0/);
  assert.match(await get(service + '/queue?tickets.deadline=escalation'), /Provision queue access for new dispatcher/);
  const serviceIssue = await get(service + '/request/20000000-0000-4000-8000-000000000002');
  assert.match(serviceIssue, /Nia Brooks/);
  assert.match(serviceIssue, /Needs escalation/);

  const onboarding = '/customer-onboarding';
  const launchQueue = onboarding + '/queue';
  assert.match(await get(onboarding), /data-typography="humanist"[^>]+--sin-accent:#994525/);
  assert.match(await get(launchQueue), /Harbor &amp; Pine store rollout<\/a><\/strong><span class="record-state">Blocked/);
  const intakeResult = await submit(onboarding + '/rollouts', {
    text: 'Alder second site', account: 'alder', track: 'Guided setup', milestone: 'Approve the first service request'
  });
  assert.equal(intakeResult.status, 303);
  assert.match(intakeResult.location, /^\/customer-onboarding\/rollout\/[0-9a-f-]{36}#main-content$/);
  const launchAction = onboarding + '/rollouts/' + intakeResult.location.split('/').at(-1).split('#')[0];
  const launchDecision = async values => submit(launchAction, workflowFields(await get(launchQueue), launchAction, values));
  const startSetup = { current: 'kickoff', next: 'implementing' };
  const noLead = await launchDecision(startSetup);
  assert.equal(noLead.status, 422);
  assert.match(noLead.html, /Assign an implementation lead/);
  assert.equal((await launchDecision({ _sintheto_assignee: 'noah' })).status, 303);
  assert.equal((await launchDecision(startSetup)).status, 303);
  assert.equal((await launchDecision({
    current: 'implementing', decision: 'request-review', decisionReason: 'Alder approved the first request.'
  })).status, 303);
  const handoff = { current: 'launch-review', decision: 'complete-handoff', decisionReason: 'Follow up with the site lead next week.' };
  assert.equal((await launchDecision(handoff)).status, 422);
  assert.equal((await launchDecision({ ...handoff, approved: 'yes' })).status, 303);
  const handoffPage = await get(intakeResult.location.split('#')[0]);
  assert.match(handoffPage, /Status: Handed off/);
  assert.match(handoffPage, /Follow up with the site lead next week/);
  assert.match(handoffPage, /Noah Patel/);

  const studioPage = await get(studio);
  assert.match(studioPage, /href="\/">Back to showcase/);
  assert.match(studioPage, /Featured walkthroughs[\s\S]*Purchase approvals[\s\S]*More operational and reference starters[\s\S]*Asset register/);
  assert.match(studioPage, /class="starter-art" aria-label="Template preview" style="background:#e6eaff;color:#18243a/);
  assert.match(studioPage, /class="starter-mini-metrics">[\s\S]*?<strong[^>]*>24<\/strong><span>Requests in register<\/span>/);
  assert.match(studioPage, /href="\/__sintheto\/studio\/starter-preview\/purchase-approvals">Preview starter/);
  assert.match(await get(studio + '/blueprints/purchase-approvals'), /If Estimated cost is at least \$5,000/);
  assert.equal(await post(studio + '/template', { template: 'purchase-approvals', revision: '0' }), 303);
  assert.match(await get(studio), /href="\/__sintheto\/studio\/preview">Open preview/);
  const draft = studio + '/apps/northline';
  assert.match(await get(studio + '/preview?device=phone'), /class="phone"[^>]+src="\/__sintheto\/studio\/apps\/northline"/);
  const draftOverview = await get(draft);
  assert.match(draftOverview, /href="\/__sintheto\/studio\/apps\/northline\/requests"/);
  assert.match(draftOverview, /data-density="compact"[^>]+--sin-accent:#4338ca/);
  assert.match(await get(draft + '/intake'), /action="\/__sintheto\/studio\/apps\/northline\/spend"/);
  const draftRequest = await submit(draft + '/spend', { text: 'Draft-only monitor', team: 'Technology', supplier, amount: '6000' });
  assert.equal(draftRequest.status, 303);
  assert.match(draftRequest.location, /^\/__sintheto\/studio\/apps\/northline\/purchase\/[0-9a-f-]{36}#main-content$/);
  const draftRegister = await get(draft + '/register');
  const detail = draftRegister.match(/href="(\/__sintheto\/studio\/apps\/northline\/purchase\/[0-9a-f-]{36})">Draft-only monitor/)[1];
  assert.equal(draftRequest.location, detail + '#main-content');
  assert.match(await get(detail), /Status: Escalated review/);
  const draftOverdue = await get(draft + '/requests?spend.deadline=overdue');
  assert.match(draftOverdue, /6 matching requests/);
  assert.doesNotMatch(draftOverdue, /Draft-only monitor/);
  const liveRegister = await get('/northline/register');
  assert.match(liveRegister, /Inventory scanners/);
  assert.doesNotMatch(liveRegister, /Draft-only monitor/);
  assert.doesNotMatch(draftRegister, /Inventory scanners/);
  assert.equal(await post(studio + '/template', { template: 'customer-onboarding', revision: '1' }), 303);
  const onboardingPreview = await get(studio + '/apps/customer-onboarding/register');
  assert.match(onboardingPreview, /--sin-accent:#994525/);
  assert.match(onboardingPreview, /Meridian inventory workspace/);
  assert.doesNotMatch(onboardingPreview, /Alder second site/);
  assert.equal(await post(studio + '/template', { template: 'resource-hub', revision: '2' }), 303);
  assert.match(await get(studio), /--sin-accent:#5234bc/);
  assert.match(await get(studio + '/apps/resource-hub'), /class="app-body editorial-app" data-typography="editorial"[^>]+--sin-accent:#7a5311/);

  await close();
  const fresh = await startShowcase(t, root);
  const resetOverview = await (await fetch(fresh.origin + '/northline')).text();
  assert.match(resetOverview, /Requests in register<\/dt><dd>24<\/dd>/);
  assert.match(resetOverview, /Awaiting a decision<\/dt><dd>14<\/dd>/);
  assert.match(resetOverview, /Approved spend<\/dt><dd>\$17,005\.00<\/dd>/);
  const resetRegister = await (await fetch(fresh.origin + '/northline/register')).text();
  assert.doesNotMatch(resetRegister, /Inventory scanners|Storage crates/);

  const esGet = async route => {
    const response = await fetch(fresh.origin + route, { headers: { 'accept-language': 'es' } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-language'), 'es');
    return response.text();
  };
  const esPost = async (route, values) => {
    const response = await fetch(fresh.origin + route, {
      method: 'POST', body: new URLSearchParams(values),
      headers: { origin: fresh.origin, 'accept-language': 'es' }, redirect: 'manual'
    });
    return { status: response.status, location: response.headers.get('location'), html: await response.text() };
  };
  const esOverview = await esGet('/northline');
  const expectedSpend = new Intl.NumberFormat('es', { style: 'currency', currency: 'USD' }).format(17005);
  assert.match(esOverview, /<html lang="es">[\s\S]*Mesa de gastos de Northline/);
  assert.match(esOverview, /Ir al contenido principal/);
  assert.match(esOverview, /Abrir Registro de compras/);
  assert.match(esOverview, /Filtrar en Cola de revisión/);
  assert.match(esOverview, /Distribución por estado/);
  assert.ok(esOverview.includes(expectedSpend), 'expected localized spend ' + expectedSpend);

  const esInvalid = await esPost('/northline/spend', { text: 'Escáner térmico', team: 'Technology', supplier: 'Ejemplo', amount: '-5' });
  assert.equal(esInvalid.status, 422);
  assert.match(esInvalid.html, /El costo estimado debe ser mayor que \$0\./);

  const esCreated = await esPost('/northline/spend', {
    text: 'Escáner térmico de almacén', team: 'Technology', supplier: 'Ejemplo S.A.', amount: '5500'
  });
  assert.equal(esCreated.status, 303);
  const esQueue = await esGet('/northline/requests');
  assert.match(esQueue, /15 solicitudes coincidentes[\s\S]*Escáner térmico de almacén<\/a><\/strong><span class="record-state">Revisión escalada/);
  assert.match(esQueue, /Confirmar decisión de aprobación/);
  const esRecordUrl = esCreated.location.split('#')[0];
  const esAction = '/northline/spend/' + esRecordUrl.split('/').at(-1);
  const esApprovePayload = workflowFields(esQueue, esAction, { current: 'escalated-review', decision: 'approve-escalated' });
  const esMissingConfirm = await esPost(esAction, esApprovePayload);
  assert.equal(esMissingConfirm.status, 422);
  assert.match(esMissingConfirm.html, /Confirma primero la decisión de aprobación/);
  const esApproved = await esPost(esAction, { ...esApprovePayload, approved: 'yes', decisionReason: 'Equipo crítico aprobado' });
  assert.equal(esApproved.status, 303);
  const esDetail = await esGet(esRecordUrl);
  assert.match(esDetail, /Estado: Aprobada[\s\S]*Historial de decisiones[\s\S]*Aprobar compra[\s\S]*Equipo crítico aprobado/);
  const esUpdatedTotal = new Intl.NumberFormat('es', { style: 'currency', currency: 'USD' }).format(22505);
  assert.ok((await esGet('/northline')).includes(esUpdatedTotal));

  await fresh.close();
});

test('Northline fixtures reconcile work states and action timelines with the JSON definition', async () => {
  const load = async path => JSON.parse(await readFile(new URL(path, import.meta.url)));
  const [app, fixtures] = await Promise.all([load('../apps/northline.json'), load('../examples/northline-fixtures.json')]);
  const workflow = app.pages.flatMap(page => page.blocks).find(block => block.type === 'workflow');
  assert.deepEqual(workflow.deadline, { hours: 48, activeStates: ['standard-review', 'escalated-review'] });
  const knownTeams = workflow.textFields.find(field => field.id === 'team').choices;
  assert.deepEqual(new Set(fixtures.map(row => row.values.team)), new Set(knownTeams));
  assert.equal(new Set(fixtures.map(row => row.id)).size, 24);
  let lastDate = -Infinity;
  let lastDueInHours = -Infinity;
  for (const row of fixtures) {
    const [submitted, decision] = row.history;
    assert.equal(submitted.kind, 'submitted');
    assert.equal(submitted.to, row.values.amount >= 5000 ? 'escalated-review' : 'standard-review');
    assert.ok(Date.parse(submitted.at) > lastDate);
    lastDate = Date.parse(submitted.at);
    assert.equal(Number.isInteger(row.dueInHours), true);
    assert.ok(row.dueInHours < workflow.deadline.hours);
    assert.ok(row.dueInHours > lastDueInHours);
    lastDueInHours = row.dueInHours;
    assert.equal(row.history.at(-1).to, row.state);
    if (decision) {
      const action = workflow.decisionActions.find(item => item.id === decision.action);
      assert.equal(decision.kind, 'decision');
      assert.equal(submitted.to, decision.from);
      assert.equal(action.from, decision.from);
      assert.equal(action.to, decision.to);
      assert.ok(decision.reason.trim());
      assert.ok(Date.parse(decision.at) > Date.parse(submitted.at));
    }
  }
  assert.equal(fixtures.filter(row => row.state.endsWith('-review')).length, 14);
  assert.equal(fixtures.filter(row => row.state === 'escalated-review').length, 4);
  assert.equal(fixtures.filter(row => row.state === 'escalated-review' && row.dueInHours < 0).length, 2);
  assert.equal(fixtures.filter(row => row.state === 'escalated-review' && row.dueInHours > 0).length, 2);
  assert.equal(fixtures.filter(row => row.state === 'standard-review' && row.dueInHours < 0).length, 4);
  assert.equal(fixtures.filter(row => row.state === 'standard-review' && row.dueInHours > 0).length, 6);
  assert.ok(fixtures.some(row => ['approved', 'declined'].includes(row.state) && row.dueInHours < 0));
  assert.equal(fixtures.filter(row => row.state === 'declined').length, 3);
  assert.equal(fixtures.filter(row => row.state === 'approved').reduce((sum, row) => sum + row.values.amount, 0), 17005);
});
