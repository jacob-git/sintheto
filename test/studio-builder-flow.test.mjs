import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { validate } from '../src/definition.mjs';
import { createAppServer, createBuiltinRegistry } from '../src/index.mjs';
import { createMemoryStorage } from '../src/preview.mjs';
import {
  collectPageFlow,
  removePageAndCleanRefs,
  renamePageId,
  reorderPage,
  validatePageFlows
} from '../src/studio-builder-flow.mjs';

test('text capability validates and renders declarative page links', async t => {
  const registry = createBuiltinRegistry();
  const validApp = {
    version: 1,
    id: 'text-links-demo',
    title: 'Text Links Demo',
    pages: [
      {
        id: 'home',
        title: 'Home',
        blocks: [
          {
            type: 'text',
            heading: 'Start here',
            body: 'Choose your next step.',
            links: [
              { page: 'intake', label: 'Submit request' },
              { page: 'queue', label: 'Open queue' }
            ]
          }
        ]
      },
      {
        id: 'intake',
        title: 'Intake',
        blocks: [{ type: 'workflow-intake', heading: 'New request', source: 'requests' }]
      },
      {
        id: 'queue',
        title: 'Queue',
        blocks: [
          {
            type: 'workflow',
            id: 'requests',
            heading: 'Requests',
            fieldLabel: 'Summary',
            initial: 'new',
            detailPage: 'request',
            intakePage: 'intake',
            states: [{ id: 'new', label: 'New', next: ['done'] }, { id: 'done', label: 'Done' }]
          }
        ]
      },
      {
        id: 'request',
        title: 'Request',
        recordSource: 'requests',
        blocks: [{ type: 'record', heading: 'Request details' }]
      }
    ]
  };

  assert.doesNotThrow(() => validate(structuredClone(validApp), registry));

  const server = createAppServer({
    registry,
    storage: createMemoryStorage(),
    getDefinitions: () => ({ apps: new Map([[validApp.id, validate(structuredClone(validApp), registry)]]), errors: [] })
  });
  await once(server.listen(0, '127.0.0.1'), 'listening');
  t.after(() => new Promise(done => { server.close(done); server.closeAllConnections(); }));
  const origin = 'http://127.0.0.1:' + server.address().port;

  const res = await fetch(origin + '/' + validApp.id);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /<div class="ops-actions"><a href="\/text-links-demo\/intake">Submit request<\/a><a href="\/text-links-demo\/queue">Open queue<\/a><\/div>/);

  // Reject > 4 links and empty links array.
  const tooMany = structuredClone(validApp);
  tooMany.pages[0].blocks[0].links = [
    { page: 'intake', label: 'One' },
    { page: 'queue', label: 'Two' },
    { page: 'intake', label: 'Three' },
    { page: 'queue', label: 'Four' },
    { page: 'home', label: 'Five' }
  ];
  assert.throws(() => validate(tooMany, registry), /too many links/);

  const emptyLinks = structuredClone(validApp);
  emptyLinks.pages[0].blocks[0].links = [];
  assert.throws(() => validate(emptyLinks, registry), /list of 1 to 100/);

  // Reject missing page target or recordSource detail page target with page-reference code.
  const missingTarget = structuredClone(validApp);
  missingTarget.pages[0].blocks[0].links = [{ page: 'missing-page', label: 'Broken' }];
  assert.throws(() => validate(missingTarget, registry), err => err.code === 'page-reference');

  const detailTarget = structuredClone(validApp);
  detailTarget.pages[0].blocks[0].links = [{ page: 'request', label: 'Record' }];
  assert.throws(() => validate(detailTarget, registry), err => err.code === 'page-reference');
});

test('reorderPage and renamePageId update page order and rewrite all blueprint references', () => {
  const app = {
    version: 1,
    id: 'flow-test',
    title: 'Flow Test',
    pages: [
      {
        id: 'home',
        title: 'Home',
        blocks: [
          { type: 'text', heading: 'Welcome', body: 'Go', links: [{ page: 'intake', label: 'Submit' }] },
          {
            type: 'operations-overview',
            eyebrow: 'Ops',
            heading: 'Overview',
            body: 'Summary',
            source: 'requests',
            links: [{ page: 'intake', label: 'New' }],
            metrics: [{ label: 'Open', page: 'intake' }]
          }
        ]
      },
      {
        id: 'intake',
        title: 'Intake',
        blocks: [{ type: 'workflow-intake', heading: 'Submit', source: 'requests' }]
      },
      {
        id: 'queue',
        title: 'Queue',
        blocks: [
          {
            type: 'workflow',
            id: 'requests',
            heading: 'Requests',
            fieldLabel: 'Title',
            initial: 'open',
            intakePage: 'intake',
            detailPage: 'detail',
            states: [{ id: 'open', label: 'Open', next: [] }]
          },
          { type: 'records', heading: 'All', source: 'requests', detailPage: 'detail' }
        ]
      },
      {
        id: 'detail',
        title: 'Detail',
        recordSource: 'requests',
        blocks: [{ type: 'record', heading: 'Detail' }]
      }
    ]
  };

  assert.equal(reorderPage(app, 'home', -1), false);
  assert.equal(reorderPage(app, 'intake', 1), true);
  assert.deepEqual(app.pages.map(p => p.id), ['home', 'queue', 'intake', 'detail']);

  assert.equal(renamePageId(app, 'home', 'start').ok, false);
  assert.equal(renamePageId(app, 'intake', 'Invalid Slug').ok, false);
  assert.equal(renamePageId(app, 'intake', 'queue').ok, false);
  assert.equal(renamePageId(app, 'intake', 'home').ok, false);

  const renameIntake = renamePageId(app, 'intake', 'submit-request');
  assert.equal(renameIntake.ok, true);
  assert.equal(renameIntake.updatedRefs, 4);
  assert.equal(app.pages[0].blocks[0].links[0].page, 'submit-request');
  assert.equal(app.pages[0].blocks[1].links[0].page, 'submit-request');
  assert.equal(app.pages[0].blocks[1].metrics[0].page, 'submit-request');
  assert.equal(app.pages[1].blocks[0].intakePage, 'submit-request');

  const renameDetail = renamePageId(app, 'detail', 'request-view');
  assert.equal(renameDetail.ok, true);
  assert.equal(renameDetail.updatedRefs, 2);
  assert.equal(app.pages[1].blocks[0].detailPage, 'request-view');
  assert.equal(app.pages[1].blocks[1].detailPage, 'request-view');
});

test('removePageAndCleanRefs prunes dangling links and collapses single remaining home page', () => {
  const app = {
    version: 1,
    id: 'cleanup-test',
    title: 'Cleanup Test',
    pages: [
      {
        id: 'home',
        title: 'Home',
        blocks: [
          { type: 'text', heading: 'Intro', body: 'Hello', links: [{ page: 'intake', label: 'Start' }] },
          {
            type: 'operations-overview',
            eyebrow: 'Ops',
            heading: 'Overview',
            body: 'Body',
            source: 'requests',
            links: [{ page: 'intake', label: 'Submit' }],
            metrics: [{ label: 'Inbox', page: 'intake' }]
          }
        ]
      },
      {
        id: 'intake',
        title: 'Intake',
        blocks: [{ type: 'workflow-intake', heading: 'Form', source: 'requests' }]
      },
      {
        id: 'queue',
        title: 'Queue',
        blocks: [
          {
            type: 'workflow',
            id: 'requests',
            heading: 'Queue',
            fieldLabel: 'Item',
            initial: 'open',
            intakePage: 'intake',
            detailPage: 'detail',
            states: [{ id: 'open', label: 'Open', next: [] }]
          },
          { type: 'records', heading: 'Register', source: 'requests', detailPage: 'detail' }
        ]
      },
      {
        id: 'detail',
        title: 'Detail',
        recordSource: 'requests',
        blocks: [{ type: 'record', heading: 'Detail' }]
      }
    ]
  };

  assert.equal(removePageAndCleanRefs(app, 'home').ok, false);

  // Removing detail page clears workflow.detailPage, workflow.intakePage, and records.detailPage.
  assert.equal(removePageAndCleanRefs(app, 'detail').ok, true);
  assert.equal(app.pages[2].blocks[0].detailPage, undefined);
  assert.equal(app.pages[2].blocks[0].intakePage, undefined);
  assert.equal(app.pages[2].blocks[1].detailPage, undefined);

  // Removing intake cleans text.links and falls back overview shortcut to a remaining regular page.
  assert.equal(removePageAndCleanRefs(app, 'intake').ok, true);
  assert.equal(app.pages[0].blocks[0].links, undefined);
  assert.equal(app.pages[0].blocks[1].metrics[0].page, undefined);
  assert.equal(app.pages[0].blocks[1].links.length, 1);
  assert.equal(app.pages[0].blocks[1].links[0].page, 'home');

  // Removing queue leaves only home and collapses back to single-page blocks.
  const last = removePageAndCleanRefs(app, 'queue');
  assert.equal(last.ok, true);
  assert.equal(last.collapsed, true);
  assert.equal(app.pages, undefined);
  assert.equal(Array.isArray(app.blocks), true);
});

test('validatePageFlows and collectPageFlow report routes, edges, and dangling warnings', () => {
  const northline = JSON.parse(readFileSync(new URL('../apps/northline.json', import.meta.url), 'utf8'));
  assert.deepEqual(validatePageFlows(northline), []);
  const northFlow = collectPageFlow(northline);
  assert.ok(northFlow.navPages.length >= 3);
  assert.ok(northFlow.edges.some(e => e.kind === 'intake'));
  assert.ok(northFlow.edges.some(e => e.kind === 'detail'));
  assert.deepEqual(northFlow.warnings, []);

  // Flag unlinked detail page and broken link target.
  const broken = {
    version: 1,
    id: 'broken-flow',
    title: 'Broken Flow',
    pages: [
      {
        id: 'home',
        title: 'Home',
        blocks: [{ type: 'text', heading: 'Hi', body: 'There', links: [{ page: 'ghost', label: 'Ghost' }] }]
      },
      {
        id: 'orphan-detail',
        title: 'Orphan Detail',
        recordSource: 'requests',
        blocks: [{ type: 'record', heading: 'Detail' }]
      }
    ]
  };
  const flow = collectPageFlow(broken);
  assert.equal(flow.warnings.length, 2);
  assert.match(flow.warnings[0], /missing page "ghost"/);
  assert.match(flow.warnings[1], /Orphan Detail/);
  assert.ok(validatePageFlows(broken).some(err => err.includes('regular app page')));
});
