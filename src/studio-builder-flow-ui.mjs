import { collectPageFlow, getBlueprintPages, renamePageId, reorderPage, walkFlowBlocks } from './studio-builder-flow.mjs';

const SVG_NS = 'http://www.w3.org/2000/svg';

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'text') node.textContent = v;
    else if (k === 'class') node.className = v;
    else if (k === 'disabled') node.disabled = true;
    else node.setAttribute(k, String(v));
  }
  for (const child of children) if (child) node.append(child);
  return node;
}

function svgEl(tag, attrs = {}, text = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (text !== null) node.textContent = text;
  return node;
}

export function makeJumpBtn(label, targetPageId, className, onNavigate) {
  const btn = el('button', { type: 'button', class: className, text: label });
  btn.addEventListener('click', event => { event.stopPropagation(); onNavigate(targetPageId); });
  return btn;
}

export function renderPagesRailView({ pagesListEl, pages, activePage, onSelect, onReorder, onRemove }) {
  pagesListEl.textContent = '';
  pages.forEach((page, index) => {
    const btn = el('button', { type: 'button', class: 'page-btn', 'aria-current': page.id === activePage.id ? 'page' : null },
      el('span', { text: page.title + (page.recordSource ? ' (detail)' : '') }),
      el('span', { class: 'page-count', text: String((page.blocks || []).length) }));
    btn.addEventListener('click', () => onSelect(page.id));
    const li = el('li', { class: 'page-row' }, btn);

    if (pages.length > 1) {
      const up = el('button', { type: 'button', class: 'btn btn-sm page-move', text: '↑', disabled: index === 0, 'aria-label': 'Move page ' + page.title + ' up' });
      up.addEventListener('click', () => onReorder(page.id, -1));
      const down = el('button', { type: 'button', class: 'btn btn-sm page-move', text: '↓', disabled: index === pages.length - 1, 'aria-label': 'Move page ' + page.title + ' down' });
      down.addEventListener('click', () => onReorder(page.id, 1));
      li.append(up, down);
    }
    if (page.id !== 'home' && pages.length > 1) {
      const rm = el('button', { type: 'button', class: 'btn btn-sm page-remove', text: 'x', 'aria-label': 'Remove page ' + page.title });
      rm.addEventListener('click', () => onRemove(page));
      li.append(rm);
    }
    pagesListEl.append(li);
  });
}

export function renderCanvasNavBar(blueprint, activePage, onNavigate) {
  const frag = document.createDocumentFragment();
  const pages = getBlueprintPages(blueprint);
  const regularPages = pages.filter(p => !p.recordSource);

  if (regularPages.length > 1 || activePage.recordSource) {
    const nav = el('nav', { class: 'canvas-app-nav', 'aria-label': 'App page navigation' },
      el('span', { class: 'canvas-app-nav-brand', text: blueprint.title || 'App' }));
    for (const p of regularPages) {
      const tab = el('button', { type: 'button', class: 'canvas-nav-tab', text: p.title || p.id, 'aria-current': p.id === activePage.id ? 'page' : null });
      tab.addEventListener('click', () => onNavigate(p.id));
      nav.append(tab);
    }
    frag.append(nav);
  }

  if (activePage.recordSource) {
    const bar = el('div', { class: 'canvas-detail-bar' },
      el('span', { text: 'Detail route for workflow "' + activePage.recordSource + '"' }));
    const host = pages.find(p => {
      let ok = false;
      walkFlowBlocks(p.blocks, b => {
        if ((b.type === 'workflow' && b.id === activePage.recordSource) ||
            (b.type === 'records' && b.source === activePage.recordSource && b.detailPage === activePage.id)) ok = true;
      });
      return ok;
    });
    if (host) {
      const back = el('button', { type: 'button', class: 'btn btn-sm', text: '<- Back to ' + (host.title || host.id) });
      back.addEventListener('click', () => onNavigate(host.id));
      bar.append(back);
    }
    frag.append(bar);
  }
  return frag;
}

export function renderFlowSvg(flow, activePageId, onNavigate) {
  const nodeW = 148, nodeH = 54, gapX = 28;
  const cols = Math.max(flow.navPages.length, flow.detailPages.length, 1);
  const width = Math.max(520, cols * (nodeW + gapX) + 40);
  const height = flow.detailPages.length ? 220 : 120;

  const svg = svgEl('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': 'App page flow diagram' });
  const defs = svgEl('defs');
  const marker = svgEl('marker', { id: 'sin-flow-arrow', viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 6, markerHeight: 6, orient: 'auto-start-reverse' });
  marker.append(svgEl('path', { d: 'M 0 1 L 10 5 L 0 9 z', fill: '#6138d1' }));
  defs.append(marker);
  svg.append(defs);

  const coords = new Map();
  flow.navPages.forEach((p, idx) => coords.set(p.id, { x: 20 + idx * (nodeW + gapX), y: 20 }));
  flow.detailPages.forEach((p, idx) => coords.set(p.id, { x: 20 + idx * (nodeW + gapX), y: 140 }));

  flow.edges.forEach((edge, idx) => {
    const from = coords.get(edge.fromPage), to = coords.get(edge.toPage);
    if (!from || !to) return;
    const x1 = from.x + nodeW / 2, x2 = to.x + nodeW / 2;
    const y1 = from.y < to.y ? from.y + nodeH : from.y, y2 = from.y < to.y ? to.y : to.y + nodeH;
    const arc = from.y === to.y ? from.y + nodeH + 22 + (idx % 3) * 10 : (y1 + y2) / 2;
    svg.append(svgEl('path', {
      d: from.y === to.y ? `M ${x1} ${from.y + nodeH} Q ${(x1 + x2) / 2} ${arc} ${x2} ${to.y + nodeH}` : `M ${x1} ${y1} C ${x1} ${arc}, ${x2} ${arc}, ${x2} ${y2}`,
      fill: 'none', stroke: edge.kind === 'detail' ? '#0d9488' : '#6138d1', 'stroke-width': 2, 'marker-end': 'url(#sin-flow-arrow)'
    }));
  });

  for (const p of flow.pages) {
    const pos = coords.get(p.id);
    if (!pos) continue;
    const g = svgEl('g');
    g.style.cursor = 'pointer';
    g.addEventListener('click', () => onNavigate(p.id, { openCanvas: true }));
    g.append(
      svgEl('rect', { x: pos.x, y: pos.y, width: nodeW, height: nodeH, rx: 10, fill: p.id === activePageId ? '#f2ecfc' : '#ffffff', stroke: p.id === activePageId ? '#6138d1' : '#cbd5e1', 'stroke-width': p.id === activePageId ? 2.5 : 1.5 }),
      svgEl('text', { x: pos.x + 10, y: pos.y + 22, 'font-size': 12, 'font-weight': 700, fill: '#1b152b' }, p.title.length > 18 ? p.title.slice(0, 17) + '…' : p.title),
      svgEl('text', { x: pos.x + 10, y: pos.y + 40, 'font-size': 10, fill: '#5a5072' }, p.isDetail ? 'detail: /' + p.id : '/' + p.id)
    );
    svg.append(g);
  }
  return el('div', { class: 'flow-svg-wrap' }, svg);
}

export function renderFlowView(container, blueprint, activePageId, { onNavigate, onAddPage }) {
  if (!container) return;
  container.textContent = '';
  const flow = collectPageFlow(blueprint);
  const pageTitleMap = new Map(flow.pages.map(p => [p.id, p.title]));

  const addBtn = el('button', { type: 'button', class: 'btn btn-sm', text: '+ Add page' });
  addBtn.addEventListener('click', onAddPage);
  container.append(
    el('div', { class: 'flow-head' },
      el('div', {},
        el('h2', { text: 'Page flow & navigation' }),
        el('p', { class: 'inspector-note', text: flow.navPages.length + ' nav page(s), ' + flow.detailPages.length + ' detail route(s), ' + flow.edges.length + ' connection(s).' })),
      addBtn)
  );

  const strip = el('div', { class: 'flow-nav-strip' }, el('span', { class: 'toolbar-label', text: 'Top nav order:' }));
  flow.navPages.forEach((p, idx) => {
    const pill = el('button', { type: 'button', class: 'btn btn-sm', text: (idx + 1) + '. ' + p.title });
    pill.addEventListener('click', () => onNavigate(p.id, { openCanvas: true }));
    strip.append(pill);
  });
  container.append(strip, renderFlowSvg(flow, activePageId, onNavigate));
  for (const warn of flow.warnings) container.append(el('div', { class: 'flow-warning', text: warn }));

  const grid = el('div', { class: 'flow-grid' });
  for (const p of flow.pages) {
    const inCount = flow.edges.filter(e => e.toPage === p.id).length;
    const edgeList = el('div', { class: 'flow-edge-list' });
    for (const edge of flow.edges.filter(e => e.fromPage === p.id)) {
      const btn = el('button', { type: 'button', class: 'flow-edge-btn', text: edge.label + ' -> ' + (pageTitleMap.get(edge.toPage) || edge.toPage) + ' (' + edge.kind + ')' });
      btn.addEventListener('click', () => onNavigate(edge.toPage, { openCanvas: true }));
      edgeList.append(btn);
    }
    const editBtn = el('button', { type: 'button', class: 'btn btn-sm', text: 'Edit page' });
    editBtn.addEventListener('click', () => onNavigate(p.id, { openCanvas: true }));
    grid.append(el('article', { class: 'flow-card' + (p.id === activePageId ? ' is-active' : '') },
      el('div', { class: 'flow-card-head' }, el('h3', { text: p.title }), el('span', { class: 'state-pill', text: '/' + p.id })),
      el('p', { class: 'inspector-note', text: (p.isDetail ? 'Record detail (' + p.recordSource + ')' : 'Navigation page') + ' · ' + p.blockCount + ' block(s) · ' + inCount + ' incoming' }),
      edgeList, editBtn));
  }
  container.append(grid);
}

export function renderPageSettingsExtras(card, blueprint, activePage, pages, commitMutation, { clone, makeTextInputRow, setStatus, onRenamed, renderInspector }) {
  const slugRow = makeTextInputRow('Active page URL slug', activePage.id, val => {
    const check = renamePageId(clone(blueprint), activePage.id, val);
    if (!check.ok) {
      setStatus(check.error);
      renderInspector();
      return;
    }
    let result = null;
    commitMutation(() => { result = renamePageId(blueprint, activePage.id, val); }, null);
    if (result?.ok) {
      onRenamed(result.id);
      setStatus('Renamed page slug to /' + result.id + (result.updatedRefs ? ' (' + result.updatedRefs + ' link(s) updated).' : '.'));
    }
  });
  if (activePage.id === 'home') slugRow.querySelector('input').disabled = true;
  card.append(slugRow);

  if (pages.length > 1) {
    const idx = pages.findIndex(p => p.id === activePage.id);
    const up = el('button', { type: 'button', class: 'btn btn-sm', text: 'Move page up', disabled: idx <= 0 });
    up.addEventListener('click', () => commitMutation(() => { reorderPage(blueprint, activePage.id, -1); }, null));
    const down = el('button', { type: 'button', class: 'btn btn-sm', text: 'Move page down', disabled: idx < 0 || idx >= pages.length - 1 });
    down.addEventListener('click', () => commitMutation(() => { reorderPage(blueprint, activePage.id, 1); }, null));
    card.append(el('div', { class: 'toolbar-group' }, up, down));
  }
}

export function renderTextLinksInspector(card, selectedBlock, regularPages, commitMutation, { makeDivider, makeSectionHead, makeTextInputRow, makeSelectRow }) {
  card.append(makeDivider());
  const links = selectedBlock.links ?? [];
  card.append(makeSectionHead('Page links (' + links.length + '/4)', links.length < 4 && regularPages.length ? '+ Add link' : null, () => {
    commitMutation(() => {
      selectedBlock.links ??= [];
      const target = regularPages.find(p => p.id !== 'home') || regularPages[0];
      selectedBlock.links.push({ page: target.id, label: 'Open ' + target.title });
    });
  }));
  if (!links.length) return;
  const listWrap = el('div', { class: 'sub-list' });
  links.forEach((lnk, idx) => {
    const box = el('div', { class: 'sub-card' },
      makeSectionHead('Link ' + (idx + 1), 'Remove', () => {
        commitMutation(() => {
          selectedBlock.links.splice(idx, 1);
          if (!selectedBlock.links.length) delete selectedBlock.links;
        });
      }),
      makeTextInputRow('Button label', lnk.label, val => {
        const next = val.trim();
        if (next) commitMutation(() => { lnk.label = next; });
      }),
      makeSelectRow('Destination page', regularPages.map(p => [p.id, p.title + ' (' + p.id + ')']), lnk.page, val => {
        commitMutation(() => { lnk.page = val; });
      }));
    listWrap.append(box);
  });
  card.append(listWrap);
}

export function renderWorkflowFlowInspector(card, selectedBlock, activePage, pages, commitMutation, ensureDetailPage, ensureSplitIntake, { makeDivider, makeSectionHead, makeSelectRow }) {
  card.append(makeDivider(), makeSectionHead('Page flow'));
  const matchingDetails = pages.filter(p => p.recordSource === selectedBlock.id);
  card.append(makeSelectRow(
    'Record detail page',
    [['', 'None'], ...matchingDetails.map(p => [p.id, p.title + ' (' + p.id + ')'])],
    selectedBlock.detailPage || '',
    val => commitMutation(() => {
      if (val) selectedBlock.detailPage = val;
      else { delete selectedBlock.detailPage; delete selectedBlock.intakePage; }
    })
  ));
  if (!matchingDetails.length) {
    const btn = el('button', { type: 'button', class: 'btn btn-sm', text: '+ Create detail page' });
    btn.addEventListener('click', () => commitMutation(() => { selectedBlock.detailPage = ensureDetailPage(selectedBlock); }));
    card.append(btn);
  }
  const eligibleIntake = pages.filter(p => {
    if (p.recordSource || p.id === activePage.id) return false;
    let count = 0;
    walkFlowBlocks(p.blocks, b => { if (b.type === 'workflow-intake' && b.source === selectedBlock.id) count++; });
    return count === 1;
  });
  card.append(makeSelectRow(
    'Split intake page',
    [['', 'None (inline form)'], ...eligibleIntake.map(p => [p.id, p.title + ' (' + p.id + ')'])],
    selectedBlock.intakePage || '',
    val => commitMutation(() => {
      if (val) {
        if (!selectedBlock.detailPage) selectedBlock.detailPage = ensureDetailPage(selectedBlock);
        selectedBlock.intakePage = val;
      } else delete selectedBlock.intakePage;
    })
  ));
  if (!selectedBlock.intakePage) {
    const btn = el('button', { type: 'button', class: 'btn btn-sm', text: '+ Create split intake page' });
    btn.addEventListener('click', () => commitMutation(() => { ensureSplitIntake(selectedBlock); }));
    card.append(btn);
  }
}
