import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { docsPath, getStartedPath, studioPath } from './application.mjs';
import { renderMarkdown } from './docs-markdown.mjs';
import { esc } from './render.mjs';
import { tokenCss } from './theme.mjs';
import { lightPalette, sinthetoMark, uiFont } from './ui-design.mjs';

export const docsScriptPath = docsPath + '/docs.js';
export const docsSchemaPath = docsPath + '/app-v1.schema.json';
export const docsScript = readFileSync(new URL('./docs-client.mjs', import.meta.url), 'utf8');
export const docsSchemaJson = readFileSync(new URL('../docs/app-v1.schema.json', import.meta.url), 'utf8');

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const repoBlobBase = 'https://github.com/jacob-git/sintheto/blob/main/';

const curatedGroups = [
  {
    id: 'start',
    title: 'Start Here',
    entries: [
      { slug: 'getting-started-author', title: 'Author quickstart', source: 'docs/getting-started-author.md' },
      { slug: 'getting-started-operator', title: 'Operator quickstart', source: 'docs/getting-started-operator.md' },
      { slug: 'self-hosting', title: 'Run or embed Sintheto', source: 'docs/self-hosting.md' },
      { slug: 'self-hosting-kit', title: 'Production container starter kit', source: 'examples/self-hosting/README.md' },
      { slug: 'showcase', title: 'Showcase demos', source: 'docs/showcase.md' }
    ]
  },
  {
    id: 'authoring',
    title: 'Authoring & Blueprints',
    entries: [
      { slug: 'app-definition-v1', title: 'App definition v1', source: 'docs/app-definition-v1.md' },
      { slug: 'modular-blueprints', title: 'Modular JSON blueprints', source: 'docs/modular-blueprints.md' },
      { slug: 'studio', title: 'Studio editor', source: 'docs/studio.md' },
      { slug: 'mcp', title: 'MCP server (VS Code & AI)', source: 'docs/mcp.md' },
      { slug: 'starters', title: 'Starter contract', source: 'docs/starters.md' },
      { slug: 'authoring', title: 'Offline & AI authoring', source: 'docs/authoring.md' },
      { slug: 'preview', title: 'Safe draft preview', source: 'docs/preview.md' },
      { slug: 'catalog', title: 'Installed catalog', source: 'docs/catalog.md' },
      { slug: 'work-surfaces', title: 'Work surfaces & states', source: 'docs/work-surfaces.md' },
      { slug: 'themes', title: 'Design-system themes', source: 'docs/themes.md' },
      { slug: 'data-semantics', title: 'Currency, dates & computed fields', source: 'docs/data-semantics.md' }
    ]
  },
  {
    id: 'operations',
    title: 'Operations & Runtime',
    entries: [
      { slug: 'releases', title: 'Publish, stage & rollback', source: 'docs/releases.md' },
      { slug: 'runtime-versioning', title: 'Runtime versioning & upgrades', source: 'docs/runtime-versioning.md' },
      { slug: 'storage', title: 'Storage & coordinated workers', source: 'docs/storage.md' },
      { slug: 'host-sessions', title: 'Host sign-in & OIDC sessions', source: 'docs/host-sessions.md' },
      { slug: 'tenant-isolation', title: 'Tenant isolation & resource limits', source: 'docs/tenant-isolation.md' },
      { slug: 'workspace-admin', title: 'Workspace administration', source: 'docs/workspace-admin.md' },
      { slug: 'operations-runbook', title: 'Operations runbook', source: 'docs/operations-runbook.md' },
      { slug: 'operational-limits', title: 'Operational limits & benchmarks', source: 'docs/operational-limits.md' },
      { slug: 'runtime-diagnostics', title: 'Runtime diagnostics', source: 'docs/runtime-diagnostics.md' },
      { slug: 'data-security-policy', title: 'Data & security policy', source: 'docs/data-security-policy.md' }
    ]
  },
  {
    id: 'integrations',
    title: 'Integrations & Packs',
    entries: [
      { slug: 'connectors', title: 'Connectors, mapping & sync', source: 'docs/connectors.md' },
      { slug: 'webhook-connector', title: 'Webhook ERP connector example', source: 'examples/webhook-connector/README.md' },
      { slug: 'compatibility', title: 'Pack & connector compatibility', source: 'docs/compatibility.md' },
      { slug: 'pilot-integration-spec', title: 'Flagship ERP integration spec', source: 'docs/pilot-integration-spec.md' }
    ]
  },
  {
    id: 'project',
    title: 'Reference & Project',
    entries: [
      { slug: 'changelog', title: 'Changelog', source: 'CHANGELOG.md' },
      { slug: 'support', title: 'Support & issue reporting', source: 'docs/support.md' },
      { slug: 'contributing', title: 'Contributing', source: 'CONTRIBUTING.md' },
      { slug: 'security', title: 'Security policy', source: 'SECURITY.md' },
      { slug: 'release-readiness', title: 'Release verification & npm', source: 'docs/release-readiness.md' },
      { slug: 'launch-readiness-scorecard', title: 'Launch readiness scorecard', source: 'docs/launch-readiness-scorecard.md' }
    ]
  }
];

function humanTitleFromFilename(file) {
  return file.replace(/\.md$/i, '').replace(/-/g, ' ').replace(/\b\w/g, ch => ch.toUpperCase());
}

let cachedCatalog = null;

export function loadDocsCatalog() {
  if (cachedCatalog) return cachedCatalog;

  const groups = [];
  const entries = [];
  const bySlug = new Map();
  const bySource = new Map();
  const registeredSources = new Set();

  for (const group of curatedGroups) {
    const groupItems = [];
    for (const item of group.entries) {
      const fullPath = join(repoRoot, item.source);
      if (!existsSync(fullPath)) continue;
      registeredSources.add(item.source);
      const entry = {
        slug: item.slug,
        title: item.title,
        groupId: group.id,
        groupTitle: group.title,
        source: item.source,
        raw: readFileSync(fullPath, 'utf8')
      };
      groupItems.push(entry);
      entries.push(entry);
      bySlug.set(entry.slug, entry);
      bySource.set(entry.source, entry);
    }
    if (groupItems.length) {
      groups.push({ id: group.id, title: group.title, entries: groupItems });
    }
  }

  // Auto-include any additional markdown files inside docs/ so every guide is browsable.
  const docsDir = join(repoRoot, 'docs');
  const extraFiles = existsSync(docsDir)
    ? readdirSync(docsDir).filter(name => name.endsWith('.md')).sort((a, b) => a.localeCompare(b))
    : [];
  const extraItems = [];
  for (const file of extraFiles) {
    const source = 'docs/' + file;
    if (registeredSources.has(source)) continue;
    const slug = file.replace(/\.md$/i, '');
    if (bySlug.has(slug)) continue;
    const entry = {
      slug,
      title: humanTitleFromFilename(file),
      groupId: 'walkthroughs',
      groupTitle: 'Walkthroughs & Benchmarks',
      source,
      raw: readFileSync(join(docsDir, file), 'utf8')
    };
    extraItems.push(entry);
    entries.push(entry);
    bySlug.set(entry.slug, entry);
    bySource.set(entry.source, entry);
  }
  if (extraItems.length) {
    groups.push({ id: 'walkthroughs', title: 'Walkthroughs & Benchmarks', entries: extraItems });
  }

  const resolveFor = sourceRelPath => rawHref => {
    const trimmed = String(rawHref ?? '').trim();
    if (!trimmed || trimmed.startsWith('#')) return { href: trimmed || '#', external: false };
    if (/^(?:https?:|mailto:)/i.test(trimmed)) return { href: trimmed, external: /^https?:/i.test(trimmed) };

    const hashIndex = trimmed.indexOf('#');
    const pathPart = hashIndex >= 0 ? trimmed.slice(0, hashIndex) : trimmed;
    const hash = hashIndex >= 0 ? trimmed.slice(hashIndex) : '';
    const cleanPath = pathPart.split('?')[0];
    if (!cleanPath) return { href: hash || '#', external: false };

    const sourceDir = posix.dirname(sourceRelPath);
    const resolvedRepoPath = posix.normalize(sourceDir === '.' ? cleanPath : posix.join(sourceDir, cleanPath));
    if (resolvedRepoPath.startsWith('..')) {
      return { href: repoBlobBase + cleanPath.replace(/^\.\//, '') + hash, external: true };
    }
    if (resolvedRepoPath === 'docs/app-v1.schema.json') {
      return { href: docsSchemaPath, external: false };
    }
    const targetDoc = bySource.get(resolvedRepoPath);
    if (targetDoc) {
      return { href: docsPath + '/' + targetDoc.slug + hash, external: false };
    }
    return { href: repoBlobBase + resolvedRepoPath + hash, external: true };
  };

  for (const [index, entry] of entries.entries()) {
    const rendered = renderMarkdown(entry.raw, { resolveLink: resolveFor(entry.source) });
    entry.title = rendered.title || entry.title;
    entry.description = rendered.description || '';
    entry.html = rendered.html;
    entry.headings = rendered.headings;
    entry.prev = index > 0 ? entries[index - 1] : null;
    entry.next = index < entries.length - 1 ? entries[index + 1] : null;
  }

  cachedCatalog = { groups, entries, bySlug, bySource };
  return cachedCatalog;
}

export function listDocEntries() {
  return loadDocsCatalog().entries.map(({ slug, title, groupId, groupTitle, source, description }) => ({
    slug, title, groupId, groupTitle, source, description
  }));
}

const css = `
:root{color-scheme:light dark;${tokenCss(lightPalette)};--docs-code-bg:#211b34;--docs-code-ink:#f2ecff;--docs-code-bar:#2b2342}
@media(prefers-color-scheme:dark){
  :root{--sin-canvas:#12101a;--sin-surface:#1b1826;--sin-accent-surface:#27213d;--sin-accent:#9d88ff;--sin-accent-text:#cbbfff;--sin-text:#f3f0fa;--sin-muted:#b5aec9;--sin-border:#312b46;--sin-input-border:#453d63;--sin-focus:#cbbfff;--docs-code-bg:#141020;--docs-code-bar:#221c36}
  .docs-bar{background:rgba(27,24,38,.86)}
}
*{box-sizing:border-box}
html,body{margin:0;padding:0;color:var(--sin-text);background:var(--sin-canvas);font:1rem/1.62 ${uiFont};max-width:100%}
a{color:var(--sin-accent-text);text-underline-offset:.2em}
:focus-visible{outline:2px solid var(--sin-focus);outline-offset:3px}
.skip-link{position:absolute;left:-9999px;top:0;padding:.55rem .9rem;background:var(--sin-surface);color:var(--sin-accent-text);font-weight:700;border:2px solid var(--sin-focus);border-radius:.5rem;z-index:50}
.skip-link:focus{left:1rem;top:.75rem}

.docs-bar{position:sticky;top:0;z-index:25;background:rgba(255,255,255,.88);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);border-bottom:1px solid var(--sin-border)}
.docs-bar-inner{width:min(100%,86rem);margin-inline:auto;padding:.65rem clamp(1rem,3vw,2rem);display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:.65rem 1.25rem}
.docs-brand-wrap{display:inline-flex;align-items:center;gap:.55rem}
.docs-brand{display:inline-flex;align-items:center;gap:.55rem;color:var(--sin-text);text-decoration:none;font-size:1.12rem;font-weight:750;letter-spacing:-.04em}
.docs-brand svg{width:1.9rem;height:1.9rem;flex:none}
.docs-pill{display:inline-flex;align-items:center;padding:.12rem .5rem;border:1px solid var(--sin-border);border-radius:999px;background:var(--sin-accent-surface);color:var(--sin-accent-text);font-size:.75rem;font-weight:700}
.docs-top-nav{display:flex;align-items:center;flex-wrap:wrap;gap:.25rem .45rem}
.docs-top-nav a{padding:.34rem .62rem;border-radius:.45rem;color:var(--sin-muted);text-decoration:none;font-size:.9rem;font-weight:620;white-space:nowrap}
.docs-top-nav a:hover{background:var(--sin-accent-surface);color:var(--sin-accent-text)}
.docs-top-nav a[aria-current="page"]{background:var(--sin-accent-surface);color:var(--sin-accent-text);font-weight:700}

.docs-shell{width:min(100%,86rem);margin-inline:auto;padding:clamp(1.25rem,3vw,2.2rem) clamp(1rem,3vw,2rem) 4rem;display:grid;grid-template-columns:16.5rem minmax(0,1fr);gap:1.5rem clamp(1.5rem,4vw,3rem);align-items:start}
.docs-shell.has-toc{grid-template-columns:16.5rem minmax(0,1fr) 13rem}

.docs-sidebar{position:sticky;top:4.8rem;max-height:calc(100vh - 5.8rem);overflow:auto;padding-inline-end:.35rem}
.docs-search-label{display:block;font-size:.78rem;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:var(--sin-muted);margin:0 0 .35rem}
.docs-search{width:100%;min-height:2.35rem;padding:.4rem .68rem;border:1px solid var(--sin-input-border);border-radius:.55rem;background:var(--sin-surface);color:var(--sin-text);font:inherit;font-size:.9rem}
.docs-filter-status{display:block;min-height:1.1rem;margin:.28rem 0 .7rem;font-size:.78rem;color:var(--sin-muted)}
.docs-group{margin:0 0 1.15rem}
.docs-group h2{margin:0 0 .32rem;font-size:.76rem;font-weight:750;letter-spacing:.06em;text-transform:uppercase;color:var(--sin-muted)}
.docs-group ul{list-style:none;margin:0;padding:0;display:grid;gap:.12rem}
.docs-group a{display:block;padding:.3rem .55rem;border-radius:.42rem;color:var(--sin-text);text-decoration:none;font-size:.89rem;line-height:1.35;overflow-wrap:anywhere}
.docs-group a:hover{background:var(--sin-accent-surface);color:var(--sin-accent-text)}
.docs-group a[aria-current="page"]{background:var(--sin-accent-surface);color:var(--sin-accent-text);font-weight:700;box-shadow:inset 2.5px 0 0 var(--sin-accent)}
.docs-group [hidden],.docs-group[hidden]{display:none}

.docs-mobile-nav{display:none;margin:0 0 1rem;border:1px solid var(--sin-border);border-radius:.75rem;background:var(--sin-surface)}
.docs-mobile-nav summary{padding:.65rem .9rem;font-weight:680;cursor:pointer;list-style-position:inside}
.docs-mobile-nav-body{padding:.25rem .9rem .9rem;border-top:1px solid var(--sin-border);max-height:60vh;overflow:auto}

.docs-main{min-width:0;max-width:48rem}
.docs-breadcrumb{display:flex;align-items:center;flex-wrap:wrap;gap:.35rem;margin:0 0 .65rem;font-size:.84rem;color:var(--sin-muted)}
.docs-breadcrumb a{text-decoration:none;color:var(--sin-muted);font-weight:600}
.docs-breadcrumb a:hover{color:var(--sin-accent-text);text-decoration:underline}

.doc-article{min-width:0}
.doc-article h1{margin:0 0 .9rem;font-size:clamp(1.9rem,4vw,2.65rem);font-weight:760;letter-spacing:-.045em;line-height:1.12;overflow-wrap:anywhere}
.doc-article h2{margin:2.1rem 0 .65rem;padding-top:.85rem;border-top:1px solid var(--sin-border);font-size:1.38rem;font-weight:720;letter-spacing:-.025em;line-height:1.22;scroll-margin-top:5rem;overflow-wrap:anywhere}
.doc-article h3{margin:1.5rem 0 .45rem;font-size:1.1rem;font-weight:700;letter-spacing:-.015em;scroll-margin-top:5rem;overflow-wrap:anywhere}
.doc-article h4,.doc-article h5,.doc-article h6{margin:1.2rem 0 .35rem;font-size:1rem;font-weight:700;scroll-margin-top:5rem}
.doc-article p{margin:0 0 .95rem;overflow-wrap:anywhere}
.doc-article ul,.doc-article ol{margin:0 0 1rem;padding-inline-start:1.45rem}
.doc-article li{margin:.28rem 0;overflow-wrap:anywhere}
.doc-article li>ul,.doc-article li>ol{margin:.35rem 0 .35rem}
.doc-article hr{border:0;border-top:1px solid var(--sin-border);margin:1.8rem 0}
.doc-article code{padding:.12em .38em;border:1px solid var(--sin-border);border-radius:.35rem;background:var(--sin-accent-surface);color:var(--sin-accent-text);font:.86em/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;overflow-wrap:anywhere}
.doc-article pre code{padding:0;border:0;background:transparent;color:inherit;font-size:.86rem;line-height:1.6;overflow-wrap:normal}

.doc-code{min-width:0;max-width:100%;margin:1rem 0 1.25rem;border:1px solid var(--sin-border);border-radius:.75rem;overflow:hidden;background:var(--docs-code-bg);color:var(--docs-code-ink)}
.doc-code-bar{display:flex;align-items:center;justify-content:space-between;gap:.5rem;padding:.38rem .85rem;background:var(--docs-code-bar);font-size:.76rem;font-weight:670;letter-spacing:.04em;text-transform:uppercase;color:#cbbfff}
.doc-copy-btn{padding:.2rem .55rem;border:1px solid rgba(255,255,255,.22);border-radius:.38rem;background:transparent;color:#f2ecff;font:inherit;font-size:.75rem;text-transform:none;letter-spacing:0;cursor:pointer}
.doc-copy-btn:hover{background:rgba(255,255,255,.12)}
.doc-code pre{margin:0;padding:.9rem 1rem;overflow-x:auto;font:.86rem/1.6 ui-monospace,SFMono-Regular,Menlo,monospace}

.doc-table{min-width:0;max-width:100%;overflow-x:auto;margin:1rem 0 1.3rem;border:1px solid var(--sin-border);border-radius:.7rem;background:var(--sin-surface)}
.doc-table table{width:100%;border-collapse:collapse;font-size:.91rem;text-align:left}
.doc-table th,.doc-table td{padding:.58rem .8rem;border-bottom:1px solid var(--sin-border);vertical-align:top;overflow-wrap:break-word}
.doc-table th:first-child,.doc-table td:first-child{min-width:7.5rem}
.doc-table th:nth-child(n+2),.doc-table td:nth-child(n+2){min-width:10rem}
.doc-table code{overflow-wrap:break-word;word-break:normal}
.doc-table td:first-child code{white-space:nowrap}
.doc-table thead th{background:var(--sin-accent-surface);font-size:.8rem;font-weight:720;text-transform:uppercase;letter-spacing:.04em;color:var(--sin-muted)}
.doc-table tbody tr:last-child td{border-bottom:0}

.doc-article blockquote{margin:1rem 0 1.15rem;padding:.75rem 1rem;border-inline-start:3px solid var(--sin-accent);border-radius:0 .6rem .6rem 0;background:var(--sin-accent-surface);color:var(--sin-text)}
.doc-article blockquote p:last-child{margin-bottom:0}
.doc-alert-title{font-weight:740;font-size:.85rem;text-transform:uppercase;letter-spacing:.05em;color:var(--sin-accent-text);margin:0 0 .3rem!important}

.docs-pager{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.85rem;margin-top:2.5rem;padding-top:1.35rem;border-top:1px solid var(--sin-border)}
.docs-pager a{display:grid;gap:.18rem;padding:.8rem .95rem;border:1px solid var(--sin-border);border-radius:.75rem;background:var(--sin-surface);text-decoration:none}
.docs-pager a:hover{border-color:var(--sin-accent);background:var(--sin-accent-surface)}
.docs-pager small{font-size:.75rem;font-weight:680;text-transform:uppercase;letter-spacing:.05em;color:var(--sin-muted)}
.docs-pager strong{font-size:.95rem;color:var(--sin-text)}
.docs-pager .next{text-align:right}

.docs-toc{position:sticky;top:4.8rem;max-height:calc(100vh - 5.8rem);overflow:auto;padding-inline-start:.85rem;border-inline-start:1px solid var(--sin-border)}
.docs-toc h2{margin:0 0 .5rem;font-size:.76rem;font-weight:750;letter-spacing:.06em;text-transform:uppercase;color:var(--sin-muted)}
.docs-toc ul{list-style:none;margin:0;padding:0;display:grid;gap:.25rem}
.docs-toc a{display:block;font-size:.82rem;line-height:1.35;color:var(--sin-muted);text-decoration:none;overflow-wrap:anywhere}
.docs-toc a:hover{color:var(--sin-accent-text)}
.docs-toc li.toc-h3 a{padding-inline-start:.7rem;font-size:.79rem}

.docs-hero{padding:clamp(1.3rem,3.5vw,2.2rem);border:1px solid var(--sin-border);border-radius:1rem;background:radial-gradient(ellipse at top right,var(--sin-accent-surface),var(--sin-surface) 75%);margin-bottom:1.6rem}
.docs-hero h1{margin:0 0 .55rem;font-size:clamp(2rem,4.5vw,2.9rem);font-weight:770;letter-spacing:-.05em;line-height:1.08}
.docs-hero p{margin:0;max-width:56ch;color:var(--sin-muted);font-size:1.03rem}
.docs-tracks{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr));gap:.85rem;margin-bottom:2rem}
.docs-track{display:grid;gap:.3rem;padding:1rem;border:1px solid var(--sin-border);border-radius:.85rem;background:var(--sin-surface);text-decoration:none;transition:transform .12s ease,border-color .12s ease}
.docs-track:hover{transform:translateY(-1px);border-color:var(--sin-accent)}
.docs-track strong{font-size:1rem;color:var(--sin-text)}
.docs-track span{font-size:.86rem;color:var(--sin-muted);line-height:1.45}
.docs-directory-group{margin:0 0 1.65rem}
.docs-directory-group h2{margin:0 0 .65rem;font-size:1.12rem;font-weight:730;letter-spacing:-.02em}
.docs-directory-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr));gap:.7rem;list-style:none;margin:0;padding:0}
.docs-directory-grid a{display:grid;gap:.2rem;height:100%;padding:.8rem .9rem;border:1px solid var(--sin-border);border-radius:.7rem;background:var(--sin-surface);text-decoration:none}
.docs-directory-grid a:hover{border-color:var(--sin-accent);background:var(--sin-accent-surface)}
.docs-directory-grid strong{font-size:.94rem;color:var(--sin-text)}
.docs-directory-grid span{font-size:.82rem;color:var(--sin-muted);line-height:1.4;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.docs-source-link{margin-top:1.25rem;font-size:.84rem;color:var(--sin-muted)}

@media(max-width:1239px){
  .docs-shell.has-toc{grid-template-columns:16.5rem minmax(0,1fr)}
  .docs-toc{display:none}
}
@media(max-width:959px){
  .docs-shell,.docs-shell.has-toc{grid-template-columns:minmax(0,1fr);gap:1rem}
  .docs-sidebar{display:none}
  .docs-mobile-nav{display:block}
  .docs-pager{grid-template-columns:1fr}
  .docs-pager .next{text-align:left}
}
`;

function renderSidebarNav(groups, currentSlug) {
  return groups.map(group =>
    '<div class="docs-group" data-doc-group><h2>' + esc(group.title) + '</h2><ul>' +
    group.entries.map(item =>
      '<li><a data-doc-item data-doc-title="' + esc(item.title + ' ' + item.slug + ' ' + group.title) +
      '" href="' + esc(docsPath + '/' + item.slug) + '"' +
      (item.slug === currentSlug ? ' aria-current="page"' : '') + '>' +
      esc(item.title) + '</a></li>'
    ).join('') +
    '</ul></div>'
  ).join('');
}

function renderShell({ title, description, bodyHtml, tocHtml = '', currentSlug = null, studioHref }) {
  const { groups } = loadDocsCatalog();
  const hasToc = Boolean(tocHtml);
  const topNav = [
    '<a href="/">Home</a>',
    '<a href="/#apps">Apps</a>',
    ...(studioHref ? ['<a href="' + esc(studioHref) + '">Studio</a>'] : []),
    '<a href="' + esc(docsPath) + '" aria-current="page">Docs</a>',
    '<a href="' + esc(getStartedPath) + '">Get Started</a>'
  ].join('');

  return '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>' + esc(title) + ' | Sintheto Docs</title>' +
    (description ? '<meta name="description" content="' + esc(description) + '">' : '') +
    '<style>' + css + '</style></head><body>' +
    '<a class="skip-link" href="#docs-content">Skip to content</a>' +
    '<header class="docs-bar"><div class="docs-bar-inner">' +
    '<span class="docs-brand-wrap"><a class="docs-brand" href="/">' + sinthetoMark + '<span>Sintheto</span></a>' +
    '<a class="docs-pill" href="' + esc(docsPath) + '">Docs</a></span>' +
    '<nav class="docs-top-nav" aria-label="Documentation">' + topNav + '</nav>' +
    '</div></header>' +
    '<div class="docs-shell' + (hasToc ? ' has-toc' : '') + '">' +
    '<aside class="docs-sidebar" aria-label="Documentation navigation">' +
    '<label class="docs-search-label" for="docs-filter">Find a guide</label>' +
    '<input id="docs-filter" class="docs-search" type="search" placeholder="Filter ' + loadDocsCatalog().entries.length + ' guides...">' +
    '<span id="docs-filter-status" class="docs-filter-status" role="status"></span>' +
    '<nav aria-label="All guides">' + renderSidebarNav(groups, currentSlug) + '</nav>' +
    '</aside>' +
    '<main id="docs-content" class="docs-main" tabindex="-1">' +
    '<details class="docs-mobile-nav"><summary>Browse documentation (' + loadDocsCatalog().entries.length + ' guides)</summary>' +
    '<div class="docs-mobile-nav-body">' +
    '<label class="docs-search-label" for="docs-filter-mobile">Find a guide</label>' +
    '<input id="docs-filter-mobile" class="docs-search" type="search" placeholder="Filter ' + loadDocsCatalog().entries.length + ' guides...">' +
    '<span id="docs-filter-status-mobile" class="docs-filter-status" role="status"></span>' +
    '<nav aria-label="All guides (mobile)">' + renderSidebarNav(groups, currentSlug) + '</nav></div></details>' +
    bodyHtml +
    '</main>' +
    tocHtml +
    '</div>' +
    '<script type="module" src="' + esc(docsScriptPath) + '"></script>' +
    '</body></html>';
}

export function renderDocsIndex({ studioHref } = {}) {
  const { groups } = loadDocsCatalog();
  const tracks = [
    { slug: 'getting-started-author', title: 'Build your first app', note: 'Choose a starter, edit rules visually in Studio, and export pure JSON.' },
    { slug: 'getting-started-operator', title: 'Host and manage releases', note: 'Validate drafts, stage two-person approvals, back up records, and roll back safely.' },
    { slug: 'self-hosting-kit', title: 'Deploy with Docker & Caddy', note: 'Production host runner with TLS reverse proxy, /healthz, audit logs, and upgrade checks.' },
    { slug: 'mcp', title: 'Author with MCP in VS Code', note: 'Connect Copilot Chat, Cursor, or Claude Code directly to Sintheto without extra API keys.' }
  ];

  const tracksHtml = '<section aria-label="Quick tracks"><div class="docs-tracks">' +
    tracks.map(track =>
      '<a class="docs-track" href="' + esc(docsPath + '/' + track.slug) + '">' +
      '<strong>' + esc(track.title) + '</strong><span>' + esc(track.note) + '</span></a>'
    ).join('') + '</div></section>';

  const directoryHtml = groups.map(group =>
    '<section class="docs-directory-group" aria-labelledby="group-' + esc(group.id) + '">' +
    '<h2 id="group-' + esc(group.id) + '">' + esc(group.title) + '</h2>' +
    '<ul class="docs-directory-grid">' +
    group.entries.map(entry =>
      '<li><a href="' + esc(docsPath + '/' + entry.slug) + '"><strong>' + esc(entry.title) + '</strong>' +
      (entry.description ? '<span>' + esc(entry.description) + '</span>' : '') + '</a></li>'
    ).join('') +
    '</ul></section>'
  ).join('');

  const bodyHtml = '<header class="docs-hero"><h1>Sintheto Documentation</h1>' +
    '<p>Guides and reference contracts for authoring declarative JSON blueprints, connecting integrations, and operating one shared runtime safely.</p></header>' +
    tracksHtml + directoryHtml;

  return renderShell({
    title: 'Documentation',
    description: 'Complete Sintheto documentation: author guides, self-hosting container kit, MCP server, connector contracts, and operational runbooks.',
    bodyHtml,
    studioHref
  });
}

export function renderDocPage(slug, { studioHref } = {}) {
  const { bySlug } = loadDocsCatalog();
  const entry = bySlug.get(slug);
  if (!entry) return null;

  const tocItems = entry.headings.filter(h => h.level === 2 || h.level === 3);
  const tocHtml = tocItems.length >= 2
    ? '<aside class="docs-toc" aria-label="On this page"><h2>On this page</h2><ul>' +
      tocItems.map(h =>
        '<li class="toc-h' + h.level + '"><a href="#' + esc(h.id) + '">' + esc(h.text) + '</a></li>'
      ).join('') + '</ul></aside>'
    : '';

  const pagerHtml = (entry.prev || entry.next)
    ? '<nav class="docs-pager" aria-label="Documentation pagination">' +
      (entry.prev
        ? '<a href="' + esc(docsPath + '/' + entry.prev.slug) + '"><small>Previous</small><strong>' + esc(entry.prev.title) + '</strong></a>'
        : '<span></span>') +
      (entry.next
        ? '<a class="next" href="' + esc(docsPath + '/' + entry.next.slug) + '"><small>Next</small><strong>' + esc(entry.next.title) + '</strong></a>'
        : '<span></span>') +
      '</nav>'
    : '';

  const breadcrumb = '<nav class="docs-breadcrumb" aria-label="Breadcrumb">' +
    '<a href="' + esc(docsPath) + '">Docs</a><span aria-hidden="true">/</span>' +
    '<span>' + esc(entry.groupTitle) + '</span></nav>';

  const sourceNote = '<p class="docs-source-link">Source: <a href="' + esc(repoBlobBase + entry.source) +
    '" target="_blank" rel="noopener">' + esc(entry.source) + '</a></p>';

  const bodyHtml = breadcrumb + '<article class="doc-article">' + entry.html + '</article>' + sourceNote + pagerHtml;

  return renderShell({
    title: entry.title,
    description: entry.description,
    bodyHtml,
    tocHtml,
    currentSlug: entry.slug,
    studioHref
  });
}
