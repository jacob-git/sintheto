import { once } from 'node:events';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import flagshipThemes from '../examples/flagship-themes.json' with { type: 'json' };
import { appPages, builderPath, builderScriptPath, docsPath, getStartedPath } from '../src/application.mjs';
import { blueprintScriptPath, blueprintsPath } from '../src/blueprints.mjs';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { validate } from '../src/definition.mjs';
import { docsSchemaPath, docsScriptPath, listDocEntries } from '../src/docs-site.mjs';
import { setupCopyPath, starterDownloadPath } from '../src/get-started.mjs';
import { createMemoryStorage } from '../src/preview.mjs';
import { createAppServer } from '../src/server.mjs';
import { loadStarter, loadStarterCatalog, showcaseStarters } from '../src/starter-templates.mjs';
import { mountShowcaseStudio } from '../src/studio.mjs';

const staticDemoScript = `document.addEventListener('submit', event => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || form.method.toLowerCase() !== 'post') return;
  event.preventDefault();
  let notice = document.getElementById('sin-static-notice');
  if (!notice) {
    notice = document.createElement('div');
    notice.id = 'sin-static-notice';
    notice.setAttribute('role', 'status');
    notice.style.cssText = 'position:fixed;bottom:1rem;right:1rem;z-index:99;max-width:26rem;padding:.85rem 1rem;border:1px solid #d8cfea;border-radius:.75rem;background:#ffffff;color:#211b34;box-shadow:0 12px 28px -8px rgba(15,23,42,.22);font:600 .86rem/1.45 system-ui,-apple-system,sans-serif';
    const text = document.createElement('div');
    text.textContent = 'This live demo is read-only on GitHub Pages. Run the interactive showcase locally: ';
    const code = document.createElement('code');
    code.textContent = 'npx @pallattu/sintheto showcase';
    code.style.cssText = 'display:inline-block;margin-top:.3rem;padding:.2rem .45rem;border-radius:.35rem;background:#f1ebfc;color:#412594;font-family:ui-monospace,monospace';
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = 'Dismiss';
    close.style.cssText = 'display:block;margin-top:.55rem;padding:.28rem .65rem;border:1px solid #d8cfea;border-radius:.45rem;background:#fcfbfe;color:#412594;font:600 .78rem system-ui,sans-serif;cursor:pointer';
    close.addEventListener('click', () => notice.remove());
    notice.append(text, code, close);
    document.body.append(notice);
  }
});
`;

function relativeHref(fromOutPath, toOutPath, hash = '') {
  const rel = posix.relative(posix.dirname(fromOutPath), toOutPath);
  return (rel || posix.basename(toOutPath)) + hash;
}

function rewriteHtml(html, sourceUrl, outPath, routeMap, { injectStaticScript = true, fallbackOutPath = 'index.html' } = {}) {
  const base = 'http://127.0.0.1' + sourceUrl;
  const resolveTarget = raw => {
    if (!raw || raw.startsWith('#') || /^(?:https?:|mailto:|tel:|data:|javascript:)/i.test(raw)) return null;
    let parsed;
    try { parsed = new URL(raw, base); } catch { return null; }
    if (parsed.origin !== 'http://127.0.0.1') return null;
    const exactKey = parsed.pathname + parsed.search;
    const mapped = routeMap.get(exactKey) ?? routeMap.get(parsed.pathname) ?? fallbackOutPath;
    return relativeHref(outPath, mapped, parsed.hash);
  };

  let out = html.replace(/\b(href|src)="([^"]*)"/g, (full, attr, val) => {
    const rewritten = resolveTarget(val);
    return rewritten === null ? full : attr + '="' + rewritten + '"';
  });

  if (injectStaticScript && out.includes('</body>')) {
    const scriptRel = relativeHref(outPath, 'assets/static-demo.js');
    out = out.replace('</body>', '<script type="module" src="' + scriptRel + '"></script></body>');
  }
  return out;
}

export async function buildDemoSite(outDir = 'dist-demo') {
  const targetDir = resolve(outDir);
  await rm(targetDir, { recursive: true, force: true });
  await mkdir(targetDir, { recursive: true });

  const storage = createMemoryStorage();
  const registry = createBuiltinRegistry();
  const apps = new Map();
  for (const key of showcaseStarters.values()) {
    const { definition, fixtures } = await loadStarter(key);
    const app = validate(definition, registry);
    apps.set(app.id, app);
    for (const { scope, collection, rows } of fixtures) storage.save(scope, app.id, collection, rows);
  }

  const server = createAppServer({
    registry,
    storage,
    appThemes: flagshipThemes,
    getDefinitions: () => ({ apps, errors: [] }),
    mountStudio: srv => mountShowcaseStudio(srv),
    sharedBlueprints: [...apps.values()]
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;

  try {
    const entries = [
      { req: '/', out: 'index.html', kind: 'html' },
      { req: getStartedPath, out: 'get-started/index.html', kind: 'html' },
      { req: getStartedPath + '?path=embed', out: 'get-started/embed/index.html', kind: 'html' },
      { req: starterDownloadPath, out: 'get-started/welcome.json', kind: 'raw' },
      { req: setupCopyPath, out: 'assets/get-started-copy.js', kind: 'raw' },
      { req: blueprintScriptPath, out: 'assets/blueprints-copy.js', kind: 'raw' },
      { req: docsPath, out: 'docs/index.html', kind: 'html', fallback: 'docs/index.html' },
      { req: docsScriptPath, out: 'assets/docs.js', kind: 'raw' },
      { req: docsSchemaPath, out: 'docs/app-v1.schema.json', kind: 'raw' },
      { req: '/__sintheto/catalog', out: 'catalog.json', kind: 'raw' },
      { req: '/__sintheto/studio', out: 'studio/index.html', kind: 'html' },
      { req: builderPath + '?static=1', out: 'studio/builder/index.html', kind: 'html', fallback: 'studio/index.html', injectStaticScript: false },
      { req: builderScriptPath, out: 'assets/studio-builder.js', kind: 'raw' },
      { req: '/__sintheto/studio/guide', out: 'studio/guide/index.html', kind: 'html' },
      { req: '/__sintheto/studio/handoff', out: 'studio/handoff/index.html', kind: 'html' },
      { req: '/__sintheto/studio/model', out: 'studio/model/index.html', kind: 'html' }
    ];

    for (const app of apps.values()) {
      entries.push({ req: '/' + app.id, out: app.id + '/index.html', kind: 'html' });
      entries.push({ req: blueprintsPath + '/' + app.id, out: 'blueprints/' + app.id + '/index.html', kind: 'html' });
      entries.push({ req: blueprintsPath + '/' + app.id + '/download', out: 'blueprints/' + app.id + '/download.json', kind: 'raw' });
      for (const page of appPages(app)) {
        if (page.recordSource) {
          for (const row of storage.read('workflow', app.id, page.recordSource)) {
            entries.push({
              req: '/' + app.id + '/' + page.id + '/' + row.id,
              out: app.id + '/' + page.id + '/' + row.id + '/index.html',
              kind: 'html'
            });
          }
        } else {
          const out = page.id === 'home' ? app.id + '/index.html' : app.id + '/' + page.id + '/index.html';
          entries.push({ req: '/' + app.id + '/' + page.id, out, kind: 'html' });
        }
      }
    }

    for (const starter of await loadStarterCatalog(registry)) {
      const { definition } = await loadStarter(starter.id);
      const previewVariants = [
        ['', 'studio/starter-preview/' + starter.id + '/index.html'],
        ['?device=desktop', 'studio/starter-preview/' + starter.id + '/index.html'],
        ['?device=phone', 'studio/starter-preview/' + starter.id + '/phone/index.html'],
        ['?device=desktop&theme=dark', 'studio/starter-preview/' + starter.id + '/dark/index.html'],
        ['?device=phone&theme=dark', 'studio/starter-preview/' + starter.id + '/phone-dark/index.html']
      ];
      for (const [query, out] of previewVariants) {
        entries.push({ req: '/__sintheto/studio/starter-preview/' + starter.id + query, out, kind: 'html', fallback: 'studio/index.html' });
      }
      entries.push({
        req: '/__sintheto/studio/handoff?starter=' + starter.id,
        out: 'studio/handoff/' + starter.id + '/index.html',
        kind: 'html',
        fallback: 'studio/index.html'
      });
      entries.push({
        req: '/__sintheto/studio/blueprints/' + starter.id,
        out: 'studio/blueprints/' + starter.id + '/index.html',
        kind: 'html',
        fallback: 'studio/index.html'
      });
      entries.push({
        req: '/__sintheto/studio/blueprints/' + starter.id + '/download',
        out: 'studio/blueprints/' + starter.id + '/download.json',
        kind: 'raw'
      });

      const viewPrefix = '/__sintheto/studio/starter-view/' + starter.id + '/' + definition.id;
      for (const themeSuffix of ['', '?theme=dark']) {
        const themeFolder = themeSuffix ? 'dark/' : '';
        entries.push({
          req: viewPrefix + themeSuffix,
          out: 'studio/starter-view/' + starter.id + '/' + themeFolder + 'index.html',
          kind: 'html',
          iframe: true
        });
        for (const page of appPages(definition)) {
          if (page.recordSource) continue;
          const out = page.id === 'home'
            ? 'studio/starter-view/' + starter.id + '/' + themeFolder + 'index.html'
            : 'studio/starter-view/' + starter.id + '/' + themeFolder + page.id + '/index.html';
          entries.push({ req: viewPrefix + '/' + page.id + themeSuffix, out, kind: 'html', iframe: true });
        }
      }
    }

    for (const doc of listDocEntries()) {
      entries.push({
        req: docsPath + '/' + doc.slug,
        out: 'docs/' + doc.slug + '/index.html',
        kind: 'html',
        fallback: 'docs/index.html'
      });
    }

    const routeMap = new Map(entries.map(entry => [entry.req, entry.out]));
    routeMap.set(builderPath, 'studio/builder/index.html');
    routeMap.set(docsPath + '/', 'docs/index.html');
    const written = new Set();

    await writeFile(join(targetDir, '.nojekyll'), '', 'utf8');
    await mkdir(join(targetDir, 'assets'), { recursive: true });
    await writeFile(join(targetDir, 'assets/static-demo.js'), staticDemoScript, 'utf8');

    for (const entry of entries) {
      if (written.has(entry.out)) continue;
      written.add(entry.out);
      const response = await fetch(origin + entry.req);
      if (response.status !== 200) {
        throw new Error('Failed to export ' + entry.req + ' (HTTP ' + response.status + ')');
      }
      const raw = await response.text();
      let body = entry.kind === 'html'
        ? rewriteHtml(raw, entry.req, entry.out, routeMap, {
            injectStaticScript: entry.injectStaticScript ?? !entry.iframe,
            fallbackOutPath: entry.fallback ?? 'index.html'
          })
        : raw;
      if (entry.out === 'index.html') {
        body = body.replace(
          '<span class="runtime-label"><span></span>Local workspace</span>',
          '<a class="runtime-label" href="https://github.com/jacob-git/sintheto" target="_blank" rel="noopener"><span></span>Live demo · GitHub</a>'
        );
      }
      const dest = join(targetDir, entry.out);
      await mkdir(dirname(dest), { recursive: true });
      await writeFile(dest, body, 'utf8');
    }

    return { outDir: targetDir, files: written.size + 2, apps: [...apps.keys()] };
  } finally {
    await new Promise(done => {
      server.close(done);
      server.closeAllConnections();
    });
  }
}

const isEntry = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntry) {
  const result = await buildDemoSite(process.argv[2] ?? 'dist-demo');
  console.log(JSON.stringify(result, null, 2));
}
