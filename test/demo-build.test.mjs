import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { buildDemoSite } from '../scripts/build-demo.mjs';

async function walkHtml(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await walkHtml(full));
    else if (entry.name.endsWith('.html')) out.push(full);
  }
  return out;
}

test('static GitHub Pages demo builds all flagships, Studio previews, and zero broken links', async t => {
  const outDir = await mkdtemp(join(tmpdir(), 'sintheto-demo-site-'));
  t.after(() => rm(outDir, { recursive: true, force: true }));

  const summary = await buildDemoSite(outDir);
  assert.deepEqual(summary.apps, ['northline', 'hospital-facilities', 'service-desk', 'customer-onboarding']);
  assert.ok(summary.files > 40);

  for (const expected of [
    '.nojekyll',
    'index.html',
    'get-started/index.html',
    'get-started/embed/index.html',
    'docs/index.html',
    'docs/getting-started-author/index.html',
    'docs/modular-blueprints/index.html',
    'docs/runtime-versioning/index.html',
    'docs/self-hosting-kit/index.html',
    'docs/webhook-connector/index.html',
    'docs/changelog/index.html',
    'docs/app-v1.schema.json',
    'studio/index.html',
    'studio/builder/index.html',
    'studio/starter-preview/purchase-approvals/index.html',
    'studio/starter-preview/purchase-approvals/phone/index.html',
    'northline/index.html',
    'northline/requests/index.html',
    'northline/register/index.html',
    'hospital-facilities/index.html',
    'blueprints/northline/index.html',
    'blueprints/northline/download.json',
    'assets/docs.js',
    'assets/studio-builder.js',
    'assets/static-demo.js'
  ]) {
    assert.equal(existsSync(join(outDir, expected)), true, 'Missing built demo file: ' + expected);
  }

  const htmlFiles = await walkHtml(outDir);
  const broken = [];
  for (const file of htmlFiles) {
    const html = await readFile(file, 'utf8');
    for (const match of html.matchAll(/\b(?:href|src)="([^"]*)"/g)) {
      const target = match[1];
      if (!target || target.startsWith('#') || /^(?:https?:|mailto:|tel:|data:|javascript:)/i.test(target)) continue;
      assert.equal(target.startsWith('/'), false, 'Found unrewritten root link ' + target + ' in ' + file);
      const clean = target.split('#')[0].split('?')[0];
      if (!clean) continue;
      const resolved = resolve(dirname(file), clean);
      if (!existsSync(resolved)) broken.push(file + ' -> ' + target);
    }
  }
  assert.deepEqual(broken, [], 'Broken static demo links: ' + broken.join('; '));
});
