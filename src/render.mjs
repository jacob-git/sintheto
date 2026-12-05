import { editorialCss, workspaceCss } from './workspace-ui.mjs';
import { appPages, pagePath, walkBlocks } from './application.mjs';

import { createPageState } from './page-state.mjs';
import { defaultPresentation } from './presentation.mjs';
import { localize } from './localization.mjs';
import { defaultTheme, tokenCss } from './theme.mjs';
import { homeContent, homeCss } from './home.mjs';

const symbols = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (value) => String(value).replace(/[&<>"']/g, (x) => symbols[x]);
const css = 'body{font:1rem/1.6 system-ui,sans-serif;background:var(--sin-canvas,#f2f5f5);color:var(--sin-text,#172924);margin:0}main{max-width:48rem;margin:auto;padding:1.5rem}section{background:var(--sin-surface,#fff);border:1px solid var(--sin-border,#ccdcda);border-radius:var(--sin-radius,12px);padding:1.25rem;margin:1rem 0}a{color:var(--sin-accent,#145f51)}input,select,textarea,button{font:inherit;padding:.45rem .65rem;max-width:100%;box-sizing:border-box}input,select,textarea{background:var(--sin-surface,#fff);color:var(--sin-text,#172924);border:1px solid var(--sin-input-border,#6d847d);border-radius:5px}button{margin:.25rem;border:1px solid var(--sin-accent,#145f51);border-radius:5px;background:var(--sin-accent-surface,#e9f6f0);color:var(--sin-accent-text,#103b32);cursor:pointer}li{margin:.7rem 0}form{display:flex;align-items:center;flex-wrap:wrap;gap:.35rem}nav a{display:inline-block;margin-right:1rem}.layout-regions>.layout-content{display:grid;gap:1rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,18rem),1fr))}h1,h2{line-height:1.2}.entity-table{overflow-x:auto;margin:1rem 0}.entity-table table{border-collapse:collapse;width:100%}.entity-table tr[data-selected]{background:var(--sin-accent-surface,#e9f6f0)}.entity-table th,.entity-table td{padding:.5rem;text-align:left;border-bottom:1px solid var(--sin-border,#ccdcda)}.entity-pager{display:flex;gap:.75rem;flex-wrap:wrap}.entity-controls label{display:grid;gap:.2rem}.entity-detail dl{display:grid;grid-template-columns:auto 1fr;gap:.3rem .75rem}.pallattu-chart-mount:not([hidden]),.pallattu-deck-mount:not([hidden]){min-height:250px}.pallattu-deck-mount .pd-chart-export-bar{display:none}.content-pattern header{background:var(--sin-accent-surface,#e8f3ec);border-radius:14px;padding:1rem 1.25rem}.content-pattern header h2{margin-top:0}.form-pattern-intro{color:var(--sin-muted,#36594b)}.browse-detail-pattern{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);align-items:start;gap:1rem}.browse-detail-pattern>div{min-width:0}.entity-mobile-cards{display:none;list-style:none;padding:0}.entity-mobile-cards li{border:1px solid var(--sin-border,#ccdcda);border-radius:10px;padding:.7rem;margin-bottom:.7rem}.entity-mobile-cards dl{display:grid;grid-template-columns:1fr 1fr;gap:.35rem;margin:0 0 .7rem}.entity-mobile-cards dd{margin:0;overflow-wrap:anywhere}.entity-mobile-cards button,.entity-mobile-cards a{display:inline-block;padding:.45rem 0}@media(max-width:650px){.browse-detail-pattern{grid-template-columns:minmax(0,1fr);gap:0}.entity-adaptive-table{display:none}.entity-mobile-cards{display:block}.browse-detail-pattern[data-selection-active="true"]>.browse-list,.browse-detail-pattern[data-selection-active="false"]>.browse-detail-panel{display:none}}.skip-link{position:absolute;inset:.5rem auto auto .5rem;z-index:2;background:var(--sin-surface,#fff);padding:.5rem}.skip-link:not(:focus){clip-path:inset(50%);width:1px;height:1px;overflow:hidden;white-space:nowrap}.workflow-register-cards{display:none}.theme-component{display:contents}.app-body :focus-visible{outline:3px solid var(--sin-focus);outline-offset:3px}.app-body section{color:var(--sin-text)}pre{white-space:pre-wrap;overflow-wrap:anywhere}';
export function page(title, content, scripts = [], theme = defaultTheme, locale = localize({}), shell) {
  return '<!doctype html><html lang="' + esc(locale.lang) + '"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(title) + '</title><style>' + css + (shell === 'workspace' ? workspaceCss : shell === 'editorial' ? workspaceCss + editorialCss : '') + '</style><body class="app-body' + (shell === 'workspace' ? ' workspace-app' : shell === 'editorial' ? ' editorial-app' : '') + '" style="color-scheme:' + theme.scheme + ';' + tokenCss(theme.tokens) + '"><a class="skip-link" href="#main-content">' + esc(locale.t('Skip to content')) + '</a><main id="main-content" tabindex="-1">' + content + '</main>' +
    scripts.map(path => '<script type="module" src="' + esc(path) + '"></script>').join('') + '</body></html>';
}
export function index(definitions) {
  return '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="description" content="Sintheto runs declarative application definitions as-is.">' +
    '<title>Sintheto | App workspace</title><style>' + css + homeCss + '</style></head>' +
    '<body class="home">' + homeContent(definitions, esc) + '</body></html>';
}
export function render(app, current, registry, readRecords, record, entityAccess, theme = defaultTheme, locale = localize(app), presentation = defaultPresentation) {
  const { t } = locale;
  const workflows = new Map();
  for (const appPage of appPages(app)) {
    for (const { block } of walkBlocks(appPage.blocks, registry)) {
      if (block.type === 'workflow') workflows.set(block.id, block);
    }
  }
  const context = {
    locale, presentation,
    workflowStates: id => workflows.get(id)?.states ?? [],
    workflowDefinition: id => workflows.get(id),
    recordSource: current.recordSource,
    appId: app.id, pageId: current.id, readRecords, record, registry, ...entityAccess,
    pageState: createPageState({ appId: app.id, page: current, query: entityAccess?.query ?? new URLSearchParams(), readEntity: entityAccess?.readEntity }),
    renderBlocks: blocks => blocks.map(block => {
      const markup = registry.get(block.type).render(block, context);
      const tokens = theme.componentTokens(block.type);
      return tokens ? '<div class="theme-component" style="' + tokenCss(tokens) + '">' + markup + '</div>' : markup;
    }).join('')
  };
  const localLinks = appPages(app).filter(p => !p.recordSource).map(p =>
    '<a href="' + esc(pagePath(app.id, p.id)) + '"' +
    (p.id === current.id ? ' aria-current="page"' : '') + '>' + esc(t(p.title)) + '</a>'
  );
  const nav = '<nav aria-label="' + esc(t('Application')) + '"><a href="/">' + esc(t('All apps')) + '</a>' +
    (app.pages ? localLinks.join('') : '') + '</nav>';
  const scripts = new Set();
  for (const { capability } of walkBlocks(current.blocks, registry)) {
    for (const script of capability.scripts) scripts.add(script);
  }
  const previewBanner = entityAccess?.preview ?
    '<p role="note"><strong>Draft preview:</strong> sample data only.</p>' : '';
  if (app.presentation === 'workspace') {
    const icon = '<svg width="42" height="42" viewBox="0 0 32 32" aria-hidden="true" fill="none"><path d="m4 24 8-15 6 10 4-7 6 12H4Z" stroke="currentColor" stroke-width="2"/></svg>';
    const rail = '<aside class="workspace-rail"><div class="workspace-identity">' + icon + '<span>' + esc(t(app.title)) +
      '<small>Operations workspace</small></span></div><nav aria-label="' + esc(t('Application')) + '">' + localLinks.join('') +
      '</nav><a href="/">' + esc(t('All apps')) + '</a></aside>';
    const main = '<div class="workspace-main">' + previewBanner + '<header><h1>' + esc(t(current.title)) +
      '</h1><span class="workspace-context">Local workspace</span></header>' + context.renderBlocks(current.blocks) + '</div>';
    return page(t(current.title), rail + main, [...scripts], theme, locale, 'workspace');
  }
  if (app.presentation === 'editorial') {
    const masthead = '<header class="editorial-masthead"><a href="' + esc(pagePath(app.id, 'home')) + '">' +
      esc(t(app.title)) + '</a>' + nav + '</header>';
    return page(t(current.title), previewBanner + masthead + '<h1>' + esc(t(current.title)) + '</h1>' +
      context.renderBlocks(current.blocks), [...scripts], theme, locale, 'editorial');
  }
  return page(t(current.title), previewBanner + nav + '<h1>' + esc(t(current.title)) + '</h1>' + context.renderBlocks(current.blocks), [...scripts], theme, locale);
}
