import { appPages, pagePath, walkBlocks } from './application.mjs';

import { createPageState } from './page-state.mjs';
import { homeContent, homeCss } from './home.mjs';

const symbols = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (value) => String(value).replace(/[&<>"']/g, (x) => symbols[x]);
const css = 'body{font:1rem/1.6 system-ui,sans-serif;background:#f2f5f5;color:#172924;margin:0}main{max-width:48rem;margin:auto;padding:1.5rem}section{background:#fff;border:1px solid #ccdcda;border-radius:12px;padding:1.25rem;margin:1rem 0}a{color:#145f51}input,button{font:inherit;padding:.45rem .65rem;max-width:100%;box-sizing:border-box}input{border:1px solid #6d847d;border-radius:5px}button{margin:.25rem;border:1px solid #145f51;border-radius:5px;background:#e9f6f0;color:#103b32;cursor:pointer}li{margin:.7rem 0}form{display:flex;align-items:center;flex-wrap:wrap;gap:.35rem}nav a{display:inline-block;margin-right:1rem}.layout-regions>.layout-content{display:grid;gap:1rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,18rem),1fr))}h1,h2{line-height:1.2}.entity-table{overflow-x:auto;margin:1rem 0}.entity-table table{border-collapse:collapse;width:100%}.entity-table tr[data-selected]{background:#e9f6f0}.entity-table th,.entity-table td{padding:.5rem;text-align:left;border-bottom:1px solid #ccdcda}.entity-pager{display:flex;gap:.75rem;flex-wrap:wrap}.entity-controls label{display:grid;gap:.2rem}.entity-detail dl{display:grid;grid-template-columns:auto 1fr;gap:.3rem .75rem}.pallattu-chart-mount:not([hidden]),.pallattu-deck-mount:not([hidden]){min-height:250px}.pallattu-deck-mount .pd-chart-export-bar{display:none}.content-pattern header{background:#e8f3ec;border-radius:14px;padding:1rem 1.25rem}.content-pattern header h2{margin-top:0}.form-pattern-intro{color:#36594b}.browse-detail-pattern{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);align-items:start;gap:1rem}.browse-detail-pattern>div{min-width:0}.entity-mobile-cards{display:none;list-style:none;padding:0}.entity-mobile-cards li{border:1px solid #ccdcda;border-radius:10px;padding:.7rem;margin-bottom:.7rem}.entity-mobile-cards dl{display:grid;grid-template-columns:1fr 1fr;gap:.35rem;margin:0 0 .7rem}.entity-mobile-cards dd{margin:0;overflow-wrap:anywhere}.entity-mobile-cards button,.entity-mobile-cards a{display:inline-block;padding:.45rem 0}@media(max-width:650px){.browse-detail-pattern{grid-template-columns:minmax(0,1fr);gap:0}.entity-adaptive-table{display:none}.entity-mobile-cards{display:block}.browse-detail-pattern[data-selection-active="true"]>.browse-list,.browse-detail-pattern[data-selection-active="false"]>.browse-detail-panel{display:none}}pre{white-space:pre-wrap;overflow-wrap:anywhere}';
export function page(title, content, scripts = []) {
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(title) + '</title><style>' + css + '</style><main>' + content + '</main>' +
    scripts.map(path => '<script type="module" src="' + esc(path) + '"></script>').join('') + '</html>';
}
export function index(definitions) {
  return '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="description" content="Sintheto runs declarative application definitions as-is.">' +
    '<title>Sintheto | App workspace</title><style>' + css + homeCss + '</style></head>' +
    '<body class="home">' + homeContent(definitions, esc) + '</body></html>';
}
export function render(app, current, registry, readRecords, record, entityAccess) {
  const workflows = new Map();
  for (const appPage of appPages(app)) {
    for (const { block } of walkBlocks(appPage.blocks, registry)) {
      if (block.type === 'workflow') workflows.set(block.id, block.states);
    }
  }
  const context = {
    workflowStates: id => workflows.get(id) ?? [],
    appId: app.id, pageId: current.id, readRecords, record, registry, ...entityAccess,
    pageState: createPageState({ appId: app.id, page: current, query: entityAccess?.query ?? new URLSearchParams(), readEntity: entityAccess?.readEntity }),
    renderBlocks: blocks => blocks.map(block => registry.get(block.type).render(block, context)).join('')
  };
  const localLinks = appPages(app).filter(p => !p.recordSource).map(p =>
    '<a href="' + esc(pagePath(app.id, p.id)) + '"' +
    (p.id === current.id ? ' aria-current="page"' : '') + '>' + esc(p.title) + '</a>'
  );
  const nav = '<nav aria-label="Application"><a href="/">All apps</a>' +
    (app.pages ? localLinks.join('') : '') + '</nav>';
  const scripts = new Set();
  for (const { capability } of walkBlocks(current.blocks, registry)) {
    for (const script of capability.scripts) scripts.add(script);
  }
  return page(current.title, nav + '<h1>' + esc(current.title) + '</h1>' + context.renderBlocks(current.blocks), [...scripts]);
}
