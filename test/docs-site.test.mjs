import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { docsPath, getStartedPath, studioPath } from '../src/application.mjs';
import { renderMarkdown, slugifyHeading } from '../src/docs-markdown.mjs';
import { listDocEntries } from '../src/docs-site.mjs';
import { createAppServer, createBuiltinRegistry } from '../src/index.mjs';
import { createMemoryStorage } from '../src/preview.mjs';
import { mountShowcaseStudio } from '../src/studio.mjs';

test('renderMarkdown converts headings, tables, code fences, alerts, task lists, and escapes unsafe markup', () => {
  assert.equal(slugifyHeading('Named Decisions & Record History'), 'named-decisions-record-history');

  const sample = [
    '# Title Guide',
    '',
    'First intro paragraph with **bold**, *italic*, and `inline_code`.',
    '',
    '> [!NOTE]',
    '> Keep `secrets.json` outside blueprints.',
    '',
    '## Section One',
    '',
    '| Key | Value |',
    '| --- | ---: |',
    '| `port` | 3000 |',
    '',
    '- [x] Completed step',
    '- [ ] Pending step',
    '  - Nested item',
    '',
    '```json',
    '{"version": 1}',
    '```',
    '',
    '### Security Check',
    '',
    '<script>alert(1)</script> and [bad](javascript:alert(1)) and [ok](app-definition-v1.md).'
  ].join('\n');

  const rendered = renderMarkdown(sample, {
    resolveLink: href => ({ href: href.startsWith('app-') ? '/__sintheto/docs/app-definition-v1' : href, external: false })
  });

  assert.equal(rendered.title, 'Title Guide');
  assert.match(rendered.description, /First intro paragraph with bold, italic, and inline_code\./);
  assert.deepEqual(rendered.headings, [
    { level: 2, id: 'section-one', text: 'Section One' },
    { level: 3, id: 'security-check', text: 'Security Check' }
  ]);
  assert.match(rendered.html, /<h1 id="title-guide">Title Guide<\/h1>/);
  assert.match(rendered.html, /<code>inline_code<\/code>/);
  assert.match(rendered.html, /<blockquote class="doc-alert doc-alert-note">/);
  assert.match(rendered.html, /<div class="doc-table"><table>[\s\S]*<td style="text-align:right">3000<\/td>/);
  assert.match(rendered.html, /<input type="checkbox" disabled checked> Completed step/);
  assert.match(rendered.html, /<ul><li>Nested item<\/li><\/ul>/);
  assert.match(rendered.html, /<div class="doc-code">[\s\S]*data-copy-code/);
  assert.doesNotMatch(rendered.html, /<script>/);
  assert.match(rendered.html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(rendered.html, /href="javascript:/);
  assert.match(rendered.html, /href="\/__sintheto\/docs\/app-definition-v1"/);
});

test('server serves complete docs site and wires Docs header links across hub surfaces', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'sintheto-docs-http-'));
  t.after(() => rm(dir, { recursive: true, force: true }));

  const server = createAppServer({
    registry: createBuiltinRegistry(),
    storage: createMemoryStorage(),
    getDefinitions: () => ({ apps: new Map(), errors: [] }),
    mountStudio: srv => mountShowcaseStudio(srv, dir)
  });
  await once(server.listen(0, '127.0.0.1'), 'listening');
  t.after(() => new Promise(done => { server.close(done); server.closeAllConnections(); }));
  const origin = 'http://127.0.0.1:' + server.address().port;

  // Hub headers include Docs link.
  for (const route of ['/', studioPath, getStartedPath]) {
    const res = await fetch(origin + route);
    assert.equal(res.status, 200, 'Expected 200 on ' + route);
    const html = await res.text();
    assert.match(html, new RegExp('href="' + docsPath + '">Docs</a>'));
  }

  // Docs index and key pages.
  const docsHome = await (await fetch(origin + docsPath)).text();
  assert.match(docsHome, /<h1>Sintheto Documentation<\/h1>/);
  assert.match(docsHome, /Modular JSON blueprints/);
  assert.match(docsHome, /Hosted runtime versioning and safe upgrades/);

  const modularRes = await fetch(origin + docsPath + '/modular-blueprints');
  assert.equal(modularRes.status, 200);
  const modularHtml = await modularRes.text();
  assert.match(modularHtml, /<h1 id="modular-json-blueprints">/);
  assert.match(modularHtml, /class="docs-toc"/);
  assert.match(modularHtml, /id="docs-filter-mobile"/);
  assert.match(modularHtml, /\.doc-table td:first-child code\{white-space:nowrap\}/);

  const appDefRes = await fetch(origin + docsPath + '/app-definition-v1');
  assert.equal(appDefRes.status, 200);
  const appDefHtml = await appDefRes.text();
  assert.match(appDefHtml, /id="external-api-calls-and-integrations"/);
  assert.match(appDefHtml, new RegExp('href="' + docsPath + '/connectors"'));
  assert.match(appDefHtml, new RegExp('href="' + docsPath + '/webhook-connector"'));

  const connectorsRes = await fetch(origin + docsPath + '/connectors');
  assert.equal(connectorsRes.status, 200);
  const connectorsHtml = await connectorsRes.text();
  assert.match(connectorsHtml, /<h1 id="calling-external-apis-and-connectors">/);
  assert.match(connectorsHtml, /createDeliveryQueue/);
  assert.match(connectorsHtml, /verifyWebhookSignature/);
  assert.match(connectorsHtml, /connector-table/);

  const schemaRes = await fetch(origin + docsPath + '/app-v1.schema.json');
  assert.equal(schemaRes.status, 200);
  assert.match(schemaRes.headers.get('content-type'), /application\/json/);
  assert.ok(JSON.parse(await schemaRes.text()).properties);

  const scriptRes = await fetch(origin + docsPath + '/docs.js');
  assert.equal(scriptRes.status, 200);
  assert.match(scriptRes.headers.get('content-type'), /text\/javascript/);
  const scriptBody = await scriptRes.text();
  assert.match(scriptBody, /docs-filter/);
  assert.match(scriptBody, /docs-filter-mobile/);

  const missingRes = await fetch(origin + docsPath + '/nonexistent-guide-123');
  assert.equal(missingRes.status, 404);

  const catalogEntries = listDocEntries();
  assert.ok(catalogEntries.length >= 40);
});
