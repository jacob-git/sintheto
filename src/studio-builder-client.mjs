const SLUG_RE = /^[a-z][a-z0-9-]{0,47}$/;
const MAX_CORE_BYTES = 131072;
const textEncoder = new TextEncoder();

const payloadEl = document.getElementById('sintheto-builder-data');
const payload = payloadEl ? JSON.parse(payloadEl.textContent || '{}') : {};
const starters = Array.isArray(payload.starters) ? payload.starters : [];
const starterMap = new Map(starters.map(item => [item.id, item]));

const starterSelect = document.getElementById('builder-starter-select');
const pagesListEl = document.getElementById('builder-pages-list');
const addPageBtn = document.getElementById('builder-add-page');
const paletteFilterEl = document.getElementById('builder-palette-filter');
const paletteGroupsEl = document.getElementById('builder-palette-groups');
const centerEl = document.getElementById('builder-canvas-region');
const canvasFrameEl = document.getElementById('builder-canvas-frame');
const canvasContentEl = document.getElementById('builder-canvas-content');
const jsonBytesEl = document.getElementById('builder-json-bytes');
const validationBoxEl = document.getElementById('builder-validation-box');
const jsonOutputEl = document.getElementById('builder-json-output');
const inspectorEl = document.getElementById('builder-inspector');
const validityPillEl = document.getElementById('builder-validity');
const statusEl = document.getElementById('builder-status');
const undoBtn = document.getElementById('builder-undo');
const redoBtn = document.getElementById('builder-redo');
const copyJsonBtn = document.getElementById('builder-copy-json');
const downloadJsonBtn = document.getElementById('builder-download-json');
const importBtn = document.getElementById('builder-import-btn');
const importInput = document.getElementById('builder-import-input');

const viewButtons = [...document.querySelectorAll('[data-view-mode]')];
const deviceButtons = [...document.querySelectorAll('[data-device-mode]')];
const themeButtons = [...document.querySelectorAll('[data-theme-mode]')];

function clone(value) {
  return structuredClone(value);
}

function makeBlankApp() {
  return {
    version: 1,
    id: 'custom-app',
    title: 'Custom Operations App',
    blocks: [
      {
        type: 'text',
        heading: 'Welcome',
        body: 'Drag components from the left palette or click any component to start building.'
      }
    ]
  };
}

function resolveInitialStarter() {
  const hash = location.hash || '';
  const match = /starter=([a-z0-9-]+)/i.exec(hash);
  if (match && starterMap.has(match[1])) return match[1];
  const query = new URLSearchParams(location.search).get('starter');
  if (query && starterMap.has(query)) return query;
  return null;
}

const initialStarterId = resolveInitialStarter();
let starterKey = initialStarterId || (payload.initialDraft ? '__draft' : '__blank');
let blueprint = initialStarterId
  ? clone(starterMap.get(initialStarterId).definition)
  : payload.initialDraft
    ? clone(payload.initialDraft)
    : makeBlankApp();

const state = {
  activePageId: 'home',
  selectedPath: null,
  viewMode: 'split',
  deviceMode: 'desktop',
  themeMode: 'light',
  undoStack: [],
  redoStack: [],
  dragSource: null
};

function setStatus(message) {
  if (statusEl) statusEl.textContent = message;
}

function toSlug(input, existingSet, fallback = 'item') {
  const base = String(input || '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^[^a-z]+/, '')
    .slice(0, 48)
    .replace(/-+$/, '') || fallback;
  if (!existingSet || !existingSet.has(base)) return base;
  for (let i = 2; ; i++) {
    const suffix = '-' + i;
    const candidate = base.slice(0, 48 - suffix.length) + suffix;
    if (!existingSet.has(candidate)) return candidate;
  }
}

function getPages(app = blueprint) {
  if (Array.isArray(app.pages)) return app.pages;
  return [{ id: 'home', title: app.title || 'Home', blocks: Array.isArray(app.blocks) ? app.blocks : [] }];
}

function ensureMultiPage(app = blueprint) {
  if (Array.isArray(app.pages)) return app.pages;
  const homeBlocks = Array.isArray(app.blocks) ? app.blocks : [];
  app.pages = [{ id: 'home', title: app.title || 'Home', blocks: homeBlocks }];
  delete app.blocks;
  return app.pages;
}

function getActivePage(app = blueprint) {
  const pages = getPages(app);
  const found = pages.find(page => page.id === state.activePageId);
  if (found) return found;
  state.activePageId = pages[0]?.id || 'home';
  return pages[0];
}

function* walkBlockEntries(blocks, pathPrefix = []) {
  if (!Array.isArray(blocks)) return;
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    const path = [...pathPrefix, i];
    yield { block, path };
    if (block?.type === 'layout' && Array.isArray(block.blocks)) {
      yield* walkBlockEntries(block.blocks, path);
    }
  }
}

function collectActionIds(app = blueprint) {
  const ids = new Set();
  for (const page of getPages(app)) {
    for (const { block } of walkBlockEntries(page.blocks)) {
      if (typeof block?.id === 'string') ids.add(block.id);
    }
  }
  return ids;
}

function collectWorkflows(app = blueprint) {
  const workflows = [];
  for (const page of getPages(app)) {
    for (const { block } of walkBlockEntries(page.blocks)) {
      if (block?.type === 'workflow') workflows.push({ block, page });
    }
  }
  return workflows;
}

function ensureEntity(app, preferredId = 'items', preferredLabel = 'Work Items') {
  if (!Array.isArray(app.entities)) app.entities = [];
  if (app.entities.length) return app.entities[0];
  const entityId = toSlug(preferredId, new Set(), 'items');
  const entity = {
    id: entityId,
    label: preferredLabel,
    fields: [
      { id: 'name', label: 'Name', type: 'text', required: true },
      { id: 'category', label: 'Category', type: 'text' },
      { id: 'amount', label: 'Amount', type: 'number', default: 0 },
      { id: 'active', label: 'Active', type: 'boolean', default: true }
    ]
  };
  app.entities.push(entity);
  return entity;
}

function ensureWorkflow(app, activePageId) {
  const existing = collectWorkflows(app);
  if (existing.length) return existing[0];
  const ids = collectActionIds(app);
  const wfId = toSlug('requests', ids, 'requests');
  const wf = {
    type: 'workflow',
    id: wfId,
    heading: 'Approval queue',
    fieldLabel: 'Request summary',
    initial: 'submitted',
    pageSize: 25,
    queueFilters: true,
    states: [
      { id: 'submitted', label: 'Submitted', next: ['approved', 'declined'] },
      { id: 'approved', label: 'Approved', next: [] },
      { id: 'declined', label: 'Declined', next: [] }
    ]
  };
  const pages = ensureMultiPage(app);
  const queueId = toSlug('queue', new Set(pages.map(p => p.id)), 'queue');
  const targetPage = queueId === activePageId
    ? { id: toSlug('review-queue', new Set(pages.map(p => p.id)), 'review-queue'), title: 'Review queue', blocks: [wf] }
    : { id: queueId, title: 'Queue', blocks: [wf] };
  pages.push(targetPage);
  return { block: wf, page: targetPage };
}

function ensureRecordDetailPage(app, workflowBlock) {
  const pages = getPages(app);
  const existing = pages.find(p => p.recordSource === workflowBlock.id);
  if (existing) return existing.id;
  const allPages = ensureMultiPage(app);
  const detailId = toSlug(workflowBlock.id + '-detail', new Set(allPages.map(p => p.id)), 'detail');
  allPages.push({
    id: detailId,
    title: 'Request detail',
    recordSource: workflowBlock.id,
    blocks: [{ type: 'record', heading: 'Record details' }]
  });
  return detailId;
}

function createBlockForType(type, app, activePage) {
  const actionIds = collectActionIds(app);
  switch (type) {
    case 'text':
      return {
        type: 'text',
        heading: 'Section heading',
        body: 'Describe what this team uses this page for.'
      };
    case 'content-page':
      return {
        type: 'content-page',
        heading: 'Team guide',
        body: 'Share instructions, policy notes, or next steps here.',
        sections: [
          { heading: 'Key steps', body: 'Outline how requests are reviewed and completed.' }
        ]
      };
    case 'layout':
      return {
        type: 'layout',
        mode: 'regions',
        heading: 'Two-column layout',
        blocks: [
          { type: 'text', heading: 'Left column', body: 'Drop or add components inside this layout container.' }
        ]
      };
    case 'entity-form': {
      const entity = ensureEntity(app);
      return {
        type: 'entity-form',
        id: toSlug(entity.id + '-form', actionIds, 'entity-form'),
        heading: 'Add ' + entity.label.toLowerCase(),
        entity: entity.id
      };
    }
    case 'form': {
      const entity = ensureEntity(app);
      return {
        type: 'form',
        id: toSlug(entity.id + '-intake', actionIds, 'guided-form'),
        heading: 'Submit ' + entity.label.toLowerCase(),
        entity: entity.id,
        intro: 'Complete the required fields below to record a new entry.'
      };
    }
    case 'entity-list': {
      const entity = ensureEntity(app);
      const scalarCols = entity.fields.filter(f => f.type !== 'reference').slice(0, 3).map(f => f.id);
      return {
        type: 'entity-list',
        id: toSlug(entity.id + '-list', actionIds, 'entity-list'),
        heading: entity.label,
        entity: entity.id,
        columns: scalarCols.length ? scalarCols : [entity.fields[0].id],
        search: scalarCols.slice(0, 1),
        pageSize: 20,
        editable: true
      };
    }
    case 'browse-detail': {
      const entity = ensureEntity(app);
      const scalarCols = entity.fields.filter(f => f.type !== 'reference').slice(0, 3).map(f => f.id);
      if (!Array.isArray(activePage.selections)) activePage.selections = [];
      let binding = activePage.selections.find(sel => sel.entity === entity.id);
      if (!binding) {
        const selId = toSlug(entity.id + '-sel', new Set(activePage.selections.map(s => s.id)), 'selection');
        binding = { id: selId, entity: entity.id };
        activePage.selections.push(binding);
      }
      return {
        type: 'browse-detail',
        id: toSlug(entity.id + '-browser', actionIds, 'browse-detail'),
        entity: entity.id,
        selection: binding.id,
        list: {
          heading: 'Browse ' + entity.label.toLowerCase(),
          columns: scalarCols.length ? scalarCols : [entity.fields[0].id],
          search: scalarCols.slice(0, 1),
          pageSize: 20
        },
        detail: { heading: 'Selected record' }
      };
    }
    case 'workflow':
      return {
        type: 'workflow',
        id: toSlug('requests', actionIds, 'requests'),
        heading: 'Approval queue',
        fieldLabel: 'Request title',
        initial: 'submitted',
        pageSize: 25,
        queueFilters: true,
        states: [
          { id: 'submitted', label: 'Submitted', next: ['approved', 'declined'] },
          { id: 'approved', label: 'Approved', next: [] },
          { id: 'declined', label: 'Declined', next: [] }
        ]
      };
    case 'workflow-intake': {
      const { block: wf } = ensureWorkflow(app, activePage.id);
      return {
        type: 'workflow-intake',
        heading: 'New ' + wf.heading.toLowerCase(),
        source: wf.id
      };
    }
    case 'records': {
      const { block: wf } = ensureWorkflow(app, activePage.id);
      const detailPage = ensureRecordDetailPage(app, wf);
      return {
        type: 'records',
        heading: 'All ' + wf.heading.toLowerCase(),
        source: wf.id,
        detailPage
      };
    }
    case 'operations-overview': {
      const workflows = collectWorkflows(app);
      if (workflows.length) {
        const wf = workflows[0].block;
        return {
          type: 'operations-overview',
          eyebrow: 'Operations summary',
          heading: 'Live queue overview',
          body: 'Monitor active submissions and completed approvals across the team.',
          source: wf.id,
          links: [],
          metrics: [
            { label: 'Active', states: [wf.initial] },
            { label: 'Total requests' }
          ]
        };
      }
      const entity = ensureEntity(app);
      return {
        type: 'operations-overview',
        eyebrow: 'Directory summary',
        heading: 'Records overview',
        body: 'Track active records in ' + entity.label + '.',
        entitySource: entity.id,
        links: [],
        metrics: [
          { label: 'Total ' + entity.label.toLowerCase() }
        ]
      };
    }
    case 'chart': {
      const { block: wf } = ensureWorkflow(app, activePage.id);
      return {
        type: 'chart',
        heading: wf.heading + ' by status',
        data: wf.id,
        kind: 'bar'
      };
    }
    case 'table': {
      const { block: wf } = ensureWorkflow(app, activePage.id);
      return {
        type: 'table',
        heading: wf.heading + ' table',
        data: wf.id,
        columns: [
          { key: 'text', label: 'Request' },
          { key: 'state', label: 'Status' }
        ]
      };
    }
    case 'dashboard': {
      const { block: wf } = ensureWorkflow(app, activePage.id);
      return {
        type: 'dashboard',
        id: toSlug('ops-dashboard', actionIds, 'ops-dashboard'),
        heading: 'Operations dashboard',
        datasets: [{ id: 'primary', workflow: wf.id }],
        widgets: [
          { id: 'status-chart', type: 'chart', title: 'By status', dataset: 'primary', kind: 'donut' },
          { id: 'recent-rows', type: 'table', title: 'Recent items', dataset: 'primary' }
        ]
      };
    }
    case 'connector-table':
      return {
        type: 'connector-table',
        heading: 'External catalog',
        connector: 'demo-catalog',
        operation: 'list',
        input: { catalog: 'equipment' },
        columns: ['item', 'units', 'available']
      };
    default:
      return {
        type: 'text',
        heading: 'New block',
        body: 'Configure this block from the inspector.'
      };
  }
}

function getContainerByPath(containerPath = []) {
  const page = getActivePage();
  let blocks = Array.isArray(blueprint.pages) ? page.blocks : (blueprint.blocks ??= []);
  for (const idx of containerPath) {
    const parent = blocks[idx];
    if (!parent || parent.type !== 'layout') return null;
    if (!Array.isArray(parent.blocks)) parent.blocks = [];
    blocks = parent.blocks;
  }
  return blocks;
}

function getBlockByPath(path) {
  if (!Array.isArray(path) || !path.length) return null;
  const container = getContainerByPath(path.slice(0, -1));
  return container?.[path[path.length - 1]] ?? null;
}

function samePath(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  return a.every((v, i) => v === b[i]);
}

function isPrefixPath(prefix, candidate) {
  if (prefix.length > candidate.length) return false;
  return prefix.every((v, i) => v === candidate[i]);
}

function commitMutation(mutator, nextSelectedPath = state.selectedPath) {
  state.undoStack.push({
    blueprint: clone(blueprint),
    activePageId: state.activePageId,
    selectedPath: state.selectedPath ? [...state.selectedPath] : null
  });
  if (state.undoStack.length > 50) state.undoStack.shift();
  state.redoStack.length = 0;

  mutator();
  state.selectedPath = nextSelectedPath;
  renderAll();
}

function undo() {
  if (!state.undoStack.length) return;
  const prev = state.undoStack.pop();
  state.redoStack.push({
    blueprint: clone(blueprint),
    activePageId: state.activePageId,
    selectedPath: state.selectedPath ? [...state.selectedPath] : null
  });
  blueprint = prev.blueprint;
  state.activePageId = prev.activePageId;
  state.selectedPath = prev.selectedPath;
  renderAll();
  setStatus('Undid last change.');
}

function redo() {
  if (!state.redoStack.length) return;
  const next = state.redoStack.pop();
  state.undoStack.push({
    blueprint: clone(blueprint),
    activePageId: state.activePageId,
    selectedPath: state.selectedPath ? [...state.selectedPath] : null
  });
  blueprint = next.blueprint;
  state.activePageId = next.activePageId;
  state.selectedPath = next.selectedPath;
  renderAll();
  setStatus('Redid change.');
}

function insertNewComponent(type, containerPath = [], index = null) {
  let placedPath = null;
  commitMutation(() => {
    const page = getActivePage();
    const newBlock = createBlockForType(type, blueprint, page);
    const list = getContainerByPath(containerPath);
    if (!list) return;
    const at = index === null ? list.length : Math.max(0, Math.min(index, list.length));
    list.splice(at, 0, newBlock);
    placedPath = [...containerPath, at];
  });
  state.selectedPath = placedPath;
  renderAll();
  setStatus('Added ' + type + ' component.');
}

function moveBlockTo(sourcePath, targetContainerPath, targetIndex) {
  if (!Array.isArray(sourcePath) || !sourcePath.length) return;
  if (isPrefixPath(sourcePath, targetContainerPath)) {
    setStatus('Cannot drop a layout container inside itself.');
    return;
  }
  let nextSelected = null;
  commitMutation(() => {
    const srcParentPath = sourcePath.slice(0, -1);
    const srcIdx = sourcePath[sourcePath.length - 1];
    const srcList = getContainerByPath(srcParentPath);
    if (!srcList || srcIdx < 0 || srcIdx >= srcList.length) return;
    const [item] = srcList.splice(srcIdx, 1);

    // Adjust parent path if removing from an earlier sibling inside the same ancestor list
    let adjParentPath = [...targetContainerPath];
    for (let d = 0; d < adjParentPath.length; d++) {
      if (srcParentPath.length === d && adjParentPath[d] > srcIdx) {
        adjParentPath[d]--;
      }
    }
    const dstList = getContainerByPath(adjParentPath);
    if (!dstList) return;
    let insertAt = targetIndex;
    if (samePath(srcParentPath, adjParentPath) && targetIndex > srcIdx) {
      insertAt--;
    }
    insertAt = Math.max(0, Math.min(insertAt, dstList.length));
    dstList.splice(insertAt, 0, item);
    nextSelected = [...adjParentPath, insertAt];
  });
  if (nextSelected) state.selectedPath = nextSelected;
  renderAll();
  setStatus('Moved component.');
}

function nudgeBlock(path, delta) {
  const parentPath = path.slice(0, -1);
  const idx = path[path.length - 1];
  const list = getContainerByPath(parentPath);
  if (!list) return;
  const nextIdx = idx + delta;
  if (nextIdx < 0 || nextIdx >= list.length) return;
  commitMutation(() => {
    const [item] = list.splice(idx, 1);
    list.splice(nextIdx, 0, item);
  }, [...parentPath, nextIdx]);
  setStatus(delta < 0 ? 'Moved component up.' : 'Moved component down.');
}

function duplicateBlock(path) {
  const parentPath = path.slice(0, -1);
  const idx = path[path.length - 1];
  const list = getContainerByPath(parentPath);
  if (!list || !list[idx]) return;
  commitMutation(() => {
    const copy = clone(list[idx]);
    const existing = collectActionIds(blueprint);
    const reassignIds = blk => {
      if (blk && typeof blk.id === 'string') {
        blk.id = toSlug(blk.id, existing, 'block');
        existing.add(blk.id);
      }
      if (blk?.type === 'layout' && Array.isArray(blk.blocks)) {
        blk.blocks.forEach(reassignIds);
      }
    };
    reassignIds(copy);
    list.splice(idx + 1, 0, copy);
  }, [...parentPath, idx + 1]);
  setStatus('Duplicated component.');
}

function deleteBlock(path) {
  const parentPath = path.slice(0, -1);
  const idx = path[path.length - 1];
  const list = getContainerByPath(parentPath);
  if (!list || idx < 0 || idx >= list.length) return;
  commitMutation(() => {
    list.splice(idx, 1);
  }, null);
  setStatus('Deleted component.');
}

function validateDraft(app) {
  const errors = [];
  if (!app || typeof app !== 'object' || Array.isArray(app)) {
    return { errors: ['Blueprint must be a JSON object.'], bytes: 0 };
  }
  const core = clone(app);
  delete core.translations;
  const bytes = textEncoder.encode(JSON.stringify(core, null, 2)).length;
  if (bytes > MAX_CORE_BYTES) {
    errors.push('Core blueprint exceeds 128 KiB (' + bytes + ' bytes).');
  }
  if (app.version !== 1) errors.push('Top-level "version" must be 1.');
  if (typeof app.id !== 'string' || !SLUG_RE.test(app.id)) {
    errors.push('App "id" must be a lowercase slug matching ^[a-z][a-z0-9-]{0,47}$.');
  }
  if (typeof app.title !== 'string' || !app.title.trim() || app.title.length > 200) {
    errors.push('App "title" must be nonblank text up to 200 characters.');
  }

  const hasBlocks = Array.isArray(app.blocks);
  const hasPages = Array.isArray(app.pages);
  if (hasBlocks === hasPages) {
    errors.push('Blueprint must define exactly one of "blocks" or "pages".');
  }

  const entityIds = new Set();
  for (const entity of app.entities ?? []) {
    if (!entity || typeof entity.id !== 'string' || !SLUG_RE.test(entity.id)) {
      errors.push('Entity ID must be a valid lowercase slug.');
      continue;
    }
    if (entityIds.has(entity.id)) errors.push('Duplicate entity ID: ' + entity.id);
    entityIds.add(entity.id);
    if (!Array.isArray(entity.fields) || !entity.fields.length) {
      errors.push('Entity "' + entity.id + '" must have at least one field.');
    }
  }
  for (const entity of app.entities ?? []) {
    const fieldIds = new Set();
    for (const field of entity.fields ?? []) {
      if (!field?.id || fieldIds.has(field.id)) {
        errors.push('Duplicate or missing field ID on entity "' + entity.id + '".');
      }
      if (field?.id) fieldIds.add(field.id);
      if (field?.type === 'reference' && !entityIds.has(field.target)) {
        errors.push('Field "' + entity.id + '.' + field.id + '" targets unknown entity "' + field.target + '".');
      }
    }
  }

  const pageMap = new Map();
  const pages = getPages(app);
  if (hasPages) {
    if (!pages.some(p => p.id === 'home')) {
      errors.push('Multi-page apps require a "home" page.');
    }
    for (const page of pages) {
      if (!page?.id || !SLUG_RE.test(page.id)) {
        errors.push('Page ID must be a valid lowercase slug.');
      } else if (pageMap.has(page.id)) {
        errors.push('Duplicate page ID: ' + page.id);
      } else {
        pageMap.set(page.id, page);
      }
      if (!Array.isArray(page.blocks) || !page.blocks.length) {
        errors.push('Page "' + (page?.id || '?') + '" must contain at least one block.');
      }
    }
  } else if (hasBlocks && !app.blocks.length) {
    errors.push('Single-page app must contain at least one block.');
  }

  const workflowMap = new Map();
  const actionIds = new Set();
  for (const page of pages) {
    for (const { block } of walkBlockEntries(page.blocks)) {
      if (!block || typeof block.type !== 'string') {
        errors.push('Every block must declare a string "type".');
        continue;
      }
      if (block.id) {
        if (!SLUG_RE.test(block.id)) errors.push('Invalid block ID slug: ' + block.id);
        else if (actionIds.has(block.id)) errors.push('Duplicate block ID: ' + block.id);
        actionIds.add(block.id);
      }
      if (block.type === 'workflow') {
        workflowMap.set(block.id, { block, page });
        const stateIds = new Set((block.states ?? []).map(s => s.id));
        if (!stateIds.has(block.initial)) {
          errors.push('Workflow "' + block.id + '" initial state "' + block.initial + '" is not declared.');
        }
        for (const st of block.states ?? []) {
          for (const target of st.next ?? []) {
            if (!stateIds.has(target)) {
              errors.push('Workflow "' + block.id + '" state "' + st.id + '" transitions to undeclared state "' + target + '".');
            }
          }
        }
      }
    }
  }

  for (const page of pages) {
    const selectionIds = new Set((page.selections ?? []).map(s => s.id));
    for (const { block } of walkBlockEntries(page.blocks)) {
      if ((block.type === 'entity-form' || block.type === 'form' || block.type === 'entity-list') && !entityIds.has(block.entity)) {
        errors.push(block.type + ' "' + (block.heading || block.id) + '" points to unknown entity "' + block.entity + '".');
      }
      if (block.type === 'browse-detail') {
        if (!entityIds.has(block.entity)) errors.push('browse-detail points to unknown entity "' + block.entity + '".');
        if (!selectionIds.has(block.selection)) errors.push('browse-detail selection "' + block.selection + '" is missing from page selections.');
      }
      if (block.type === 'workflow-intake' && !workflowMap.has(block.source)) {
        errors.push('workflow-intake source "' + block.source + '" is not a declared workflow.');
      }
      if (block.type === 'records') {
        if (!workflowMap.has(block.source)) errors.push('records source "' + block.source + '" is not a declared workflow.');
        if (hasPages && pageMap.get(block.detailPage)?.recordSource !== block.source) {
          errors.push('records detailPage "' + block.detailPage + '" must have recordSource "' + block.source + '".');
        }
      }
    }
  }

  return { errors, bytes };
}

function summarizeBlock(block) {
  if (!block) return '';
  if (block.type === 'text') return (block.body || '').slice(0, 120);
  if (block.type === 'content-page') return (block.sections?.length || 0) + ' sections';
  if (block.type === 'layout') return 'Mode: ' + (block.mode || 'regions') + ' · ' + (block.blocks?.length || 0) + ' nested blocks';
  if (block.type === 'entity-form' || block.type === 'form') return 'Entity: ' + block.entity;
  if (block.type === 'entity-list') return 'Entity: ' + block.entity + ' · Columns: ' + (block.columns || []).join(', ');
  if (block.type === 'browse-detail') return 'Entity: ' + block.entity + ' · Columns: ' + (block.list?.columns || []).join(', ');
  if (block.type === 'workflow') return (block.states?.length || 0) + ' states · Initial: ' + block.initial;
  if (block.type === 'workflow-intake') return 'Submits to workflow: ' + block.source;
  if (block.type === 'records') return 'Workflow: ' + block.source + ' -> Detail page: ' + block.detailPage;
  if (block.type === 'operations-overview') return (block.metrics?.length || 0) + ' KPI metrics';
  if (block.type === 'chart') return 'Workflow: ' + block.data + ' · Kind: ' + (block.kind || 'bar');
  if (block.type === 'table') return 'Workflow: ' + block.data;
  if (block.type === 'dashboard') return (block.widgets?.length || 0) + ' dashboard widgets';
  if (block.type === 'connector-table') return 'Connector: ' + block.connector + '.' + block.operation;
  return '';
}

function makeDropZone(containerPath, insertIndex, emptyLabel = null) {
  const zone = document.createElement('div');
  zone.className = 'builder-dropzone' + (emptyLabel ? ' is-empty-zone' : '');
  if (emptyLabel) zone.textContent = emptyLabel;
  zone.addEventListener('dragover', event => {
    event.preventDefault();
    event.dataTransfer.dropEffect = state.dragSource?.kind === 'palette' ? 'copy' : 'move';
    zone.classList.add('is-drop-target');
  });
  zone.addEventListener('dragleave', () => {
    zone.classList.remove('is-drop-target');
  });
  zone.addEventListener('drop', event => {
    event.preventDefault();
    zone.classList.remove('is-drop-target');
    const paletteType = event.dataTransfer.getData('application/x-sintheto-palette');
    const rawBlockPath = event.dataTransfer.getData('application/x-sintheto-block');
    if (paletteType) {
      insertNewComponent(paletteType, containerPath, insertIndex);
    } else if (rawBlockPath) {
      try {
        const srcPath = JSON.parse(rawBlockPath);
        moveBlockTo(srcPath, containerPath, insertIndex);
      } catch {
        // Ignore malformed drag payload
      }
    }
    state.dragSource = null;
  });
  return zone;
}

function renderBlockList(blocks, containerPath) {
  const stack = document.createElement('div');
  stack.className = 'canvas-stack';

  if (!blocks.length) {
    stack.appendChild(makeDropZone(containerPath, 0, 'Drop a component here'));
    return stack;
  }

  for (let i = 0; i < blocks.length; i++) {
    stack.appendChild(makeDropZone(containerPath, i));
    const block = blocks[i];
    const path = [...containerPath, i];

    const card = document.createElement('div');
    card.className = 'canvas-block' + (samePath(state.selectedPath, path) ? ' is-selected' : '');
    card.draggable = true;
    card.tabIndex = 0;
    card.setAttribute('data-block-path', JSON.stringify(path));

    card.addEventListener('click', event => {
      if (event.target.closest('.canvas-block-actions')) return;
      event.stopPropagation();
      state.selectedPath = path;
      renderAll();
    });
    card.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        if (event.target !== card) return;
        event.preventDefault();
        state.selectedPath = path;
        renderAll();
      }
    });
    card.addEventListener('dragstart', event => {
      event.stopPropagation();
      state.dragSource = { kind: 'block', path };
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('application/x-sintheto-block', JSON.stringify(path));
    });
    card.addEventListener('dragend', () => {
      state.dragSource = null;
      document.querySelectorAll('.is-drop-target').forEach(el => el.classList.remove('is-drop-target'));
    });

    const head = document.createElement('div');
    head.className = 'canvas-block-head';

    const meta = document.createElement('div');
    meta.className = 'canvas-block-meta';
    const tag = document.createElement('span');
    tag.className = 'canvas-type-tag';
    tag.textContent = block.type;
    const title = document.createElement('h3');
    title.className = 'canvas-block-title';
    title.textContent = block.heading || block.list?.heading || block.title || block.id || block.type;
    meta.append(tag, title);

    const actions = document.createElement('div');
    actions.className = 'canvas-block-actions';

    const mkBtn = (label, ariaLabel, disabled, onClick) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-sm';
      btn.textContent = label;
      btn.setAttribute('aria-label', ariaLabel);
      btn.disabled = disabled;
      btn.addEventListener('click', event => {
        event.stopPropagation();
        onClick();
      });
      return btn;
    };

    const blockName = title.textContent;
    actions.append(
      mkBtn('Up', 'Move ' + blockName + ' up', i === 0, () => nudgeBlock(path, -1)),
      mkBtn('Down', 'Move ' + blockName + ' down', i === blocks.length - 1, () => nudgeBlock(path, 1)),
      mkBtn('Copy', 'Duplicate ' + blockName, false, () => duplicateBlock(path)),
      mkBtn('Delete', 'Delete ' + blockName, false, () => deleteBlock(path))
    );

    head.append(meta, actions);
    card.appendChild(head);

    const summary = summarizeBlock(block);
    if (summary) {
      const p = document.createElement('p');
      p.className = 'canvas-block-summary';
      p.textContent = summary;
      card.appendChild(p);
    }

    if (block.type === 'layout') {
      const childWrap = document.createElement('div');
      childWrap.className = 'canvas-block-children';
      childWrap.appendChild(renderBlockList(Array.isArray(block.blocks) ? block.blocks : [], path));
      card.appendChild(childWrap);
    }

    stack.appendChild(card);
  }

  stack.appendChild(makeDropZone(containerPath, blocks.length));
  return stack;
}

function renderPagesRail() {
  const pages = getPages();
  const active = getActivePage();
  pagesListEl.textContent = '';

  for (const page of pages) {
    const li = document.createElement('li');
    li.className = 'page-row';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'page-btn';
    if (page.id === active.id) btn.setAttribute('aria-current', 'page');

    const titleSpan = document.createElement('span');
    titleSpan.textContent = page.title + (page.recordSource ? ' (detail)' : '');
    const countSpan = document.createElement('span');
    countSpan.className = 'page-count';
    countSpan.textContent = String((page.blocks || []).length);
    btn.append(titleSpan, countSpan);
    btn.addEventListener('click', () => {
      state.activePageId = page.id;
      state.selectedPath = null;
      renderAll();
    });
    li.appendChild(btn);

    if (page.id !== 'home' && pages.length > 1) {
      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'btn btn-sm page-remove';
      rmBtn.textContent = 'x';
      rmBtn.setAttribute('aria-label', 'Remove page ' + page.title);
      rmBtn.addEventListener('click', () => {
        commitMutation(() => {
          const all = ensureMultiPage(blueprint);
          const idx = all.findIndex(p => p.id === page.id);
          if (idx >= 0) all.splice(idx, 1);
          if (all.length === 1 && all[0].id === 'home') {
            blueprint.blocks = all[0].blocks;
            delete blueprint.pages;
          }
          if (state.activePageId === page.id) state.activePageId = 'home';
        }, null);
        setStatus('Removed page ' + page.title + '.');
      });
      li.appendChild(rmBtn);
    }

    pagesListEl.appendChild(li);
  }
}

function renderCanvas() {
  const activePage = getActivePage();
  canvasFrameEl.className = 'canvas-frame ' +
    (state.deviceMode === 'phone' ? 'is-phone ' : '') +
    (state.themeMode === 'dark' ? 'is-dark' : 'is-light');

  canvasContentEl.textContent = '';

  const header = document.createElement('div');
  header.className = 'canvas-app-header';
  const h1 = document.createElement('h1');
  h1.textContent = blueprint.title + ' / ' + activePage.title;
  const sub = document.createElement('span');
  sub.className = 'canvas-app-sub';
  sub.textContent = activePage.recordSource
    ? 'Detail route for workflow "' + activePage.recordSource + '"'
    : 'Page ID: ' + activePage.id;
  header.append(h1, sub);
  canvasContentEl.appendChild(header);

  if (activePage.recordSource) {
    const note = document.createElement('p');
    note.className = 'canvas-notice';
    note.textContent = 'This detail page renders records for workflow "' + activePage.recordSource + '".';
    canvasContentEl.appendChild(note);
  }

  canvasContentEl.appendChild(renderBlockList(activePage.blocks || [], []));
}

function renderJsonPane() {
  const jsonText = JSON.stringify(blueprint, null, 2);
  jsonOutputEl.textContent = jsonText;

  const { errors, bytes } = validateDraft(blueprint);
  const kib = (bytes / 1024).toFixed(1);
  jsonBytesEl.textContent = kib + ' KiB / 128 KiB';

  validationBoxEl.className = 'validation-box ' + (errors.length ? 'is-invalid' : 'is-valid');
  validationBoxEl.textContent = '';
  const summary = document.createElement('strong');
  if (errors.length === 0) {
    summary.textContent = 'Valid v1 blueprint';
    validationBoxEl.appendChild(summary);
    validityPillEl.className = 'validity-pill is-valid';
    validityPillEl.textContent = 'Valid v1';
  } else {
    summary.textContent = errors.length + ' validation issue(s):';
    validationBoxEl.appendChild(summary);
    const ul = document.createElement('ul');
    for (const err of errors) {
      const li = document.createElement('li');
      li.textContent = err;
      ul.appendChild(li);
    }
    validationBoxEl.appendChild(ul);
    validityPillEl.className = 'validity-pill is-invalid';
    validityPillEl.textContent = errors.length + ' issue(s)';
  }
}

function makeFieldRow(labelText, inputEl) {
  const wrap = document.createElement('div');
  wrap.className = 'field-row';
  const label = document.createElement('label');
  label.textContent = labelText;
  label.htmlFor = inputEl.id;
  wrap.append(label, inputEl);
  return wrap;
}

let inspCounter = 0;
const nextId = prefix => prefix + '-' + (++inspCounter);

function makeTextInputRow(labelText, value, onCommit, { multiline = false, type = 'text', min, max } = {}) {
  const el = document.createElement(multiline ? 'textarea' : 'input');
  el.id = nextId('insp');
  if (!multiline) el.type = type;
  if (min !== undefined) el.min = String(min);
  if (max !== undefined) el.max = String(max);
  el.value = value ?? '';
  el.addEventListener('change', () => onCommit(el.value));
  return makeFieldRow(labelText, el);
}

function makeSelectRow(labelText, choices, current, onCommit) {
  const sel = document.createElement('select');
  sel.id = nextId('insp');
  for (const choice of choices) {
    const [val, textLabel] = Array.isArray(choice) ? choice : [choice, choice];
    const opt = document.createElement('option');
    opt.value = val;
    opt.textContent = textLabel;
    if (String(current ?? '') === String(val)) opt.selected = true;
    sel.appendChild(opt);
  }
  sel.addEventListener('change', () => onCommit(sel.value));
  return makeFieldRow(labelText, sel);
}

function makeCheckRow(labelText, checked, onCommit) {
  const label = document.createElement('label');
  label.className = 'check-row';
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.checked = Boolean(checked);
  box.addEventListener('change', () => onCommit(box.checked));
  const span = document.createElement('span');
  span.textContent = labelText;
  label.append(box, span);
  return label;
}

function makeCheckGridRow(labelText, options, selectedValues, onCommit, { minSelected = 0 } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'field-row';
  const heading = document.createElement('label');
  heading.textContent = labelText;
  const grid = document.createElement('div');
  grid.className = 'check-grid';
  const selected = new Set(selectedValues ?? []);

  for (const item of options) {
    const [val, itemLabel] = Array.isArray(item) ? item : [item.id, item.label || item.id];
    const row = document.createElement('label');
    row.className = 'check-row';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = selected.has(val);
    box.addEventListener('change', () => {
      const next = new Set(selected);
      if (box.checked) next.add(val);
      else if (next.size > minSelected) next.delete(val);
      else {
        box.checked = true;
        return;
      }
      onCommit(options.map(o => (Array.isArray(o) ? o[0] : o.id)).filter(id => next.has(id)));
    });
    const textSpan = document.createElement('span');
    textSpan.textContent = itemLabel;
    row.append(box, textSpan);
    grid.appendChild(row);
  }
  wrap.append(heading, grid);
  return wrap;
}

function makeDivider() {
  const hr = document.createElement('hr');
  hr.className = 'inspector-divider';
  return hr;
}

function makeSectionHead(title, actionLabel, onAction) {
  const row = document.createElement('div');
  row.className = 'inspector-section-head';
  const span = document.createElement('span');
  span.textContent = title;
  row.appendChild(span);
  if (actionLabel && onAction) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-sm';
    btn.textContent = actionLabel;
    btn.addEventListener('click', onAction);
    row.appendChild(btn);
  }
  return row;
}

function appendEntityListFields(card, target, fields, { allowEditable = true } = {}) {
  const scalarFields = fields.filter(f => f.type !== 'reference');
  card.appendChild(makeTextInputRow('Heading', target.heading || '', val => {
    const next = val.trim();
    if (next) commitMutation(() => { target.heading = next; });
  }));
  card.appendChild(makeTextInputRow('Description', target.description || '', val => {
    const next = val.trim();
    commitMutation(() => {
      if (next) target.description = next;
      else delete target.description;
    });
  }));
  card.appendChild(makeCheckGridRow('Visible columns', fields, target.columns || [], next => {
    commitMutation(() => { target.columns = next; });
  }, { minSelected: 1 }));
  card.appendChild(makeCheckGridRow('Search fields', scalarFields, target.search || [], next => {
    commitMutation(() => {
      if (next.length) target.search = next;
      else delete target.search;
    });
  }));
  card.appendChild(makeCheckGridRow('Filter fields', fields, target.filters || [], next => {
    commitMutation(() => {
      if (next.length) target.filters = next;
      else delete target.filters;
    });
  }));
  card.appendChild(makeCheckGridRow('Sortable fields', scalarFields, target.sort || [], next => {
    commitMutation(() => {
      if (next.length) target.sort = next;
      else delete target.sort;
    });
  }));
  card.appendChild(makeTextInputRow('Page size (1 to 100)', String(target.pageSize ?? 20), val => {
    const num = Number.parseInt(val, 10);
    if (!Number.isInteger(num) || num < 1 || num > 100) return;
    commitMutation(() => { target.pageSize = num; });
  }, { type: 'number', min: 1, max: 100 }));
  card.appendChild(makeCheckRow('Compact secondary filters', Boolean(target.compactFilters), checked => {
    commitMutation(() => {
      if (checked) target.compactFilters = true;
      else delete target.compactFilters;
    });
  }));
  if (allowEditable) {
    card.appendChild(makeSelectRow('Presentation', [['', 'Default table'], ['adaptive', 'Adaptive cards on phone']], target.presentation || '', val => {
      commitMutation(() => {
        if (val) target.presentation = val;
        else delete target.presentation;
      });
    }));
    card.appendChild(makeCheckRow('Allow inline editing', Boolean(target.editable), checked => {
      commitMutation(() => {
        if (checked) target.editable = true;
        else {
          delete target.editable;
          delete target.lifecycle;
        }
      });
    }));
    card.appendChild(makeCheckRow('Enable archive/restore lifecycle', Boolean(target.lifecycle), checked => {
      commitMutation(() => {
        if (checked) {
          target.editable = true;
          target.lifecycle = true;
        } else {
          delete target.lifecycle;
        }
      });
    }));
    card.appendChild(makeCheckRow('Enable CSV import/export', Boolean(target.portability), checked => {
      commitMutation(() => {
        if (checked) target.portability = true;
        else delete target.portability;
      });
    }));
  }
}

function renderInspector() {
  inspectorEl.textContent = '';
  const selectedBlock = getBlockByPath(state.selectedPath);
  const entities = blueprint.entities ?? [];
  const workflows = collectWorkflows(blueprint).map(entry => entry.block);
  const pages = getPages(blueprint);
  const regularPages = pages.filter(p => !p.recordSource);

  if (!selectedBlock) {
    const card = document.createElement('section');
    card.className = 'inspector-card';
    const h2 = document.createElement('h2');
    h2.textContent = 'App settings';

    const activePage = getActivePage();
    const hint = document.createElement('p');
    hint.className = 'inspector-note';
    hint.textContent = 'Click any component on the canvas to configure it, or drag new components from the left palette.';

    card.append(
      h2,
      makeTextInputRow('App ID slug', blueprint.id || '', val => {
        const nextId = val.trim();
        if (nextId) commitMutation(() => { blueprint.id = nextId; });
      }),
      makeTextInputRow('App title', blueprint.title || '', val => {
        const nextTitle = val.trim();
        if (nextTitle) commitMutation(() => { blueprint.title = nextTitle; });
      }),
      makeTextInputRow('Active page title', activePage.title || '', val => {
        const nextPageTitle = val.trim();
        if (!nextPageTitle) return;
        commitMutation(() => {
          if (Array.isArray(blueprint.pages)) activePage.title = nextPageTitle;
          else blueprint.title = nextPageTitle;
        });
      }),
      makeSelectRow('Presentation layout', [['', 'Standard'], ['workspace', 'Operations workspace'], ['editorial', 'Editorial site']], blueprint.presentation || '', val => {
        commitMutation(() => {
          if (val) blueprint.presentation = val;
          else delete blueprint.presentation;
        });
      }),
      hint
    );
    inspectorEl.appendChild(card);
    return;
  }

  const card = document.createElement('section');
  card.className = 'inspector-card';
  const h2 = document.createElement('h2');
  h2.textContent = 'Component: ' + selectedBlock.type;
  card.appendChild(h2);

  switch (selectedBlock.type) {
    case 'text': {
      card.appendChild(makeTextInputRow('Heading', selectedBlock.heading, val => {
        const next = val.trim();
        if (next) commitMutation(() => { selectedBlock.heading = next; });
      }));
      card.appendChild(makeTextInputRow('Body copy', selectedBlock.body, val => {
        const next = val.trim();
        if (next) commitMutation(() => { selectedBlock.body = next; });
      }, { multiline: true }));
      break;
    }

    case 'content-page': {
      card.appendChild(makeTextInputRow('Heading', selectedBlock.heading, val => {
        const next = val.trim();
        if (next) commitMutation(() => { selectedBlock.heading = next; });
      }));
      card.appendChild(makeTextInputRow('Intro body', selectedBlock.body, val => {
        const next = val.trim();
        if (next) commitMutation(() => { selectedBlock.body = next; });
      }, { multiline: true }));
      card.appendChild(makeDivider());
      const sections = selectedBlock.sections ?? [];
      card.appendChild(makeSectionHead('Article sections (' + sections.length + ')', '+ Add section', () => {
        commitMutation(() => {
          selectedBlock.sections ??= [];
          selectedBlock.sections.push({ heading: 'New section', body: 'Add details for readers.' });
        });
      }));
      const listWrap = document.createElement('div');
      listWrap.className = 'sub-list';
      sections.forEach((sec, idx) => {
        const box = document.createElement('div');
        box.className = 'sub-card';
        const head = makeSectionHead('Section ' + (idx + 1), 'Remove', () => {
          commitMutation(() => { selectedBlock.sections.splice(idx, 1); });
        });
        box.append(
          head,
          makeTextInputRow('Heading', sec.heading, val => {
            const next = val.trim();
            if (next) commitMutation(() => { sec.heading = next; });
          }),
          makeTextInputRow('Body', sec.body, val => {
            const next = val.trim();
            if (next) commitMutation(() => { sec.body = next; });
          }, { multiline: true })
        );
        listWrap.appendChild(box);
      });
      card.appendChild(listWrap);
      break;
    }

    case 'layout': {
      card.appendChild(makeTextInputRow('Heading', selectedBlock.heading || '', val => {
        const next = val.trim();
        commitMutation(() => {
          if (next) selectedBlock.heading = next;
          else delete selectedBlock.heading;
        });
      }));
      card.appendChild(makeSelectRow('Layout mode', ['regions', 'stack', 'section'], selectedBlock.mode, val => {
        commitMutation(() => { selectedBlock.mode = val; });
      }));
      card.appendChild(makeDivider());
      card.appendChild(makeSectionHead('Add nested block'));
      const quickBar = document.createElement('div');
      quickBar.className = 'toolbar-group';
      for (const [type, label] of [['text', '+ Text'], ['entity-form', '+ Form'], ['entity-list', '+ Table']]) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-sm';
        btn.textContent = label;
        btn.addEventListener('click', () => insertNewComponent(type, state.selectedPath));
        quickBar.appendChild(btn);
      }
      card.appendChild(quickBar);
      break;
    }

    case 'entity-form':
    case 'form': {
      card.appendChild(makeTextInputRow('Block ID slug', selectedBlock.id, val => {
        const next = val.trim();
        if (next) commitMutation(() => { selectedBlock.id = next; });
      }));
      card.appendChild(makeTextInputRow('Heading', selectedBlock.heading, val => {
        const next = val.trim();
        if (next) commitMutation(() => { selectedBlock.heading = next; });
      }));
      if (selectedBlock.type === 'form') {
        card.appendChild(makeTextInputRow('Intro text', selectedBlock.intro || '', val => {
          const next = val.trim();
          commitMutation(() => {
            if (next) selectedBlock.intro = next;
            else delete selectedBlock.intro;
          });
        }, { multiline: true }));
      }
      if (entities.length) {
        card.appendChild(makeSelectRow('Target entity', entities.map(e => [e.id, e.label + ' (' + e.id + ')']), selectedBlock.entity, val => {
          commitMutation(() => { selectedBlock.entity = val; });
        }));
      }
      break;
    }

    case 'entity-list': {
      card.appendChild(makeTextInputRow('Block ID slug', selectedBlock.id, val => {
        const next = val.trim();
        if (next) commitMutation(() => { selectedBlock.id = next; });
      }));
      if (entities.length) {
        card.appendChild(makeSelectRow('Entity', entities.map(e => [e.id, e.label + ' (' + e.id + ')']), selectedBlock.entity, val => {
          const targetEntity = entities.find(e => e.id === val);
          if (!targetEntity) return;
          const nextCols = targetEntity.fields.slice(0, 3).map(f => f.id);
          commitMutation(() => {
            selectedBlock.entity = val;
            selectedBlock.columns = nextCols.length ? nextCols : [targetEntity.fields[0].id];
            delete selectedBlock.search;
            delete selectedBlock.filters;
            delete selectedBlock.sort;
          });
        }));
      }
      const entity = entities.find(e => e.id === selectedBlock.entity);
      appendEntityListFields(card, selectedBlock, entity?.fields ?? [], { allowEditable: true });
      break;
    }

    case 'browse-detail': {
      card.appendChild(makeTextInputRow('Block ID slug', selectedBlock.id, val => {
        const next = val.trim();
        if (next) commitMutation(() => { selectedBlock.id = next; });
      }));
      if (entities.length) {
        card.appendChild(makeSelectRow('Entity', entities.map(e => [e.id, e.label + ' (' + e.id + ')']), selectedBlock.entity, val => {
          const targetEntity = entities.find(e => e.id === val);
          if (!targetEntity) return;
          const nextCols = targetEntity.fields.slice(0, 3).map(f => f.id);
          commitMutation(() => {
            selectedBlock.entity = val;
            const activePage = getActivePage();
            activePage.selections ??= [];
            let sel = activePage.selections.find(s => s.id === selectedBlock.selection);
            if (sel) sel.entity = val;
            selectedBlock.list ??= {};
            selectedBlock.list.columns = nextCols.length ? nextCols : [targetEntity.fields[0].id];
            delete selectedBlock.list.search;
            delete selectedBlock.list.filters;
            delete selectedBlock.list.sort;
            if (selectedBlock.detail) delete selectedBlock.detail.fields;
          });
        }));
      }
      const entity = entities.find(e => e.id === selectedBlock.entity);
      const fields = entity?.fields ?? [];
      selectedBlock.list ??= {};
      card.appendChild(makeDivider());
      card.appendChild(makeSectionHead('List panel'));
      appendEntityListFields(card, selectedBlock.list, fields, { allowEditable: false });
      card.appendChild(makeDivider());
      card.appendChild(makeSectionHead('Detail panel'));
      selectedBlock.detail ??= { heading: 'Details' };
      card.appendChild(makeTextInputRow('Detail heading', selectedBlock.detail.heading, val => {
        const next = val.trim();
        if (next) commitMutation(() => { selectedBlock.detail.heading = next; });
      }));
      card.appendChild(makeCheckGridRow('Detail fields (all if empty)', fields, selectedBlock.detail.fields || [], next => {
        commitMutation(() => {
          if (next.length && next.length < fields.length) selectedBlock.detail.fields = next;
          else delete selectedBlock.detail.fields;
        });
      }));
      break;
    }

    case 'workflow': {
      card.appendChild(makeTextInputRow('Workflow ID slug', selectedBlock.id, val => {
        const next = val.trim();
        if (next) commitMutation(() => { selectedBlock.id = next; });
      }));
      card.appendChild(makeTextInputRow('Heading', selectedBlock.heading, val => {
        const next = val.trim();
        if (next) commitMutation(() => { selectedBlock.heading = next; });
      }));
      card.appendChild(makeTextInputRow('Primary field label', selectedBlock.fieldLabel, val => {
        const next = val.trim();
        if (next) commitMutation(() => { selectedBlock.fieldLabel = next; });
      }));
      card.appendChild(makeSelectRow('Initial state', (selectedBlock.states ?? []).map(s => [s.id, s.label + ' (' + s.id + ')']), selectedBlock.initial, val => {
        commitMutation(() => { selectedBlock.initial = val; });
      }));
      card.appendChild(makeTextInputRow('Queue page size (1 to 100)', selectedBlock.pageSize ? String(selectedBlock.pageSize) : '', val => {
        const trimmed = val.trim();
        if (!trimmed) {
          commitMutation(() => { delete selectedBlock.pageSize; });
          return;
        }
        const num = Number.parseInt(trimmed, 10);
        if (Number.isInteger(num) && num >= 1 && num <= 100) {
          commitMutation(() => { selectedBlock.pageSize = num; });
        }
      }, { type: 'number', min: 1, max: 100 }));
      card.appendChild(makeCheckRow('Show queue search and status filters', Boolean(selectedBlock.queueFilters), checked => {
        commitMutation(() => {
          if (checked) selectedBlock.queueFilters = true;
          else {
            delete selectedBlock.queueFilters;
            delete selectedBlock.queuePriority;
          }
        });
      }));
      card.appendChild(makeCheckRow('Compact decision menus', Boolean(selectedBlock.compactDecisions), checked => {
        commitMutation(() => {
          if (checked) selectedBlock.compactDecisions = true;
          else delete selectedBlock.compactDecisions;
        });
      }));
      card.appendChild(makeDivider());
      card.appendChild(makeSectionHead('SLA deadline'));
      card.appendChild(makeCheckRow('Track elapsed hours deadline', Boolean(selectedBlock.deadline), checked => {
        commitMutation(() => {
          if (checked) {
            selectedBlock.deadline = {
              hours: 48,
              activeStates: [selectedBlock.initial]
            };
          } else {
            delete selectedBlock.deadline;
          }
        });
      }));
      if (selectedBlock.deadline) {
        card.appendChild(makeTextInputRow('Due after (hours)', String(selectedBlock.deadline.hours ?? 48), val => {
          const num = Number.parseInt(val, 10);
          if (Number.isInteger(num) && num >= 1 && num <= 8760) {
            commitMutation(() => { selectedBlock.deadline.hours = num; });
          }
        }, { type: 'number', min: 1, max: 8760 }));
        card.appendChild(makeTextInputRow('Escalation hours (optional)', selectedBlock.deadline.escalationHours ? String(selectedBlock.deadline.escalationHours) : '', val => {
          const trimmed = val.trim();
          if (!trimmed) {
            commitMutation(() => { delete selectedBlock.deadline.escalationHours; });
            return;
          }
          const num = Number.parseInt(trimmed, 10);
          if (Number.isInteger(num) && num >= 1 && num <= 8760) {
            commitMutation(() => { selectedBlock.deadline.escalationHours = num; });
          }
        }, { type: 'number', min: 1, max: 8760 }));
        card.appendChild(makeCheckGridRow('Active deadline states', selectedBlock.states ?? [], selectedBlock.deadline.activeStates ?? [], next => {
          commitMutation(() => { selectedBlock.deadline.activeStates = next; });
        }, { minSelected: 1 }));
      }
      const manageBtn = document.createElement('button');
      manageBtn.type = 'button';
      manageBtn.className = 'btn';
      manageBtn.textContent = 'Edit states, decisions & rules';
      manageBtn.addEventListener('click', () => {
        if (typeof state.selectedWorkflowId !== 'undefined') state.selectedWorkflowId = selectedBlock.id;
        if (typeof state.railTab !== 'undefined') state.railTab = 'workflows';
        renderAll();
      });
      card.appendChild(manageBtn);
      break;
    }

    case 'workflow-intake': {
      card.appendChild(makeTextInputRow('Heading', selectedBlock.heading, val => {
        const next = val.trim();
        if (next) commitMutation(() => { selectedBlock.heading = next; });
      }));
      if (workflows.length) {
        card.appendChild(makeSelectRow('Workflow source', workflows.map(w => [w.id, w.heading + ' (' + w.id + ')']), selectedBlock.source, val => {
          commitMutation(() => { selectedBlock.source = val; });
        }));
      }
      break;
    }

    case 'records': {
      card.appendChild(makeTextInputRow('Heading', selectedBlock.heading, val => {
        const next = val.trim();
        if (next) commitMutation(() => { selectedBlock.heading = next; });
      }));
      if (workflows.length) {
        card.appendChild(makeSelectRow('Workflow source', workflows.map(w => [w.id, w.heading + ' (' + w.id + ')']), selectedBlock.source, val => {
          commitMutation(() => { selectedBlock.source = val; });
        }));
      }
      const matchingDetails = pages.filter(p => p.recordSource === selectedBlock.source);
      if (matchingDetails.length) {
        card.appendChild(makeSelectRow('Detail page', matchingDetails.map(p => [p.id, p.title + ' (' + p.id + ')']), selectedBlock.detailPage, val => {
          commitMutation(() => { selectedBlock.detailPage = val; });
        }));
      } else if (selectedBlock.source) {
        const createDetailBtn = document.createElement('button');
        createDetailBtn.type = 'button';
        createDetailBtn.className = 'btn btn-sm';
        createDetailBtn.textContent = '+ Create matching detail page';
        createDetailBtn.addEventListener('click', () => {
          const wf = workflows.find(w => w.id === selectedBlock.source);
          if (!wf) return;
          commitMutation(() => { selectedBlock.detailPage = ensureRecordDetailPage(blueprint, wf); });
        });
        card.appendChild(createDetailBtn);
      }
      break;
    }

    case 'operations-overview': {
      card.appendChild(makeTextInputRow('Eyebrow', selectedBlock.eyebrow || '', val => {
        const next = val.trim();
        if (next) commitMutation(() => { selectedBlock.eyebrow = next; });
      }));
      card.appendChild(makeTextInputRow('Heading', selectedBlock.heading || '', val => {
        const next = val.trim();
        if (next) commitMutation(() => { selectedBlock.heading = next; });
      }));
      card.appendChild(makeTextInputRow('Summary text', selectedBlock.body || '', val => {
        const next = val.trim();
        if (next) commitMutation(() => { selectedBlock.body = next; });
      }, { multiline: true }));

      const sourceChoices = [
        ...workflows.map(w => ['wf:' + w.id, 'Workflow: ' + w.heading]),
        ...entities.map(e => ['ent:' + e.id, 'Entity: ' + e.label])
      ];
      const currentSource = selectedBlock.source ? 'wf:' + selectedBlock.source : (selectedBlock.entitySource ? 'ent:' + selectedBlock.entitySource : '');
      if (sourceChoices.length) {
        card.appendChild(makeSelectRow('Data source', sourceChoices, currentSource, val => {
          commitMutation(() => {
            if (val.startsWith('wf:')) {
              selectedBlock.source = val.slice(3);
              delete selectedBlock.entitySource;
              for (const m of selectedBlock.metrics ?? []) delete m.where;
            } else if (val.startsWith('ent:')) {
              selectedBlock.entitySource = val.slice(4);
              delete selectedBlock.source;
              for (const m of selectedBlock.metrics ?? []) delete m.states;
            }
          });
        }));
      }

      const isWorkflowOverview = Boolean(selectedBlock.source);
      const sourceWf = isWorkflowOverview ? workflows.find(w => w.id === selectedBlock.source) : null;
      const sourceEnt = !isWorkflowOverview ? entities.find(e => e.id === selectedBlock.entitySource) : null;
      const numericFields = isWorkflowOverview
        ? (sourceWf?.numberFields ?? [])
        : (sourceEnt?.fields ?? []).filter(f => f.type === 'number');

      card.appendChild(makeDivider());
      const metrics = selectedBlock.metrics ?? [];
      card.appendChild(makeSectionHead('KPI metrics (' + metrics.length + '/6)', metrics.length < 6 ? '+ Add metric' : null, () => {
        commitMutation(() => {
          selectedBlock.metrics ??= [];
          selectedBlock.metrics.push({ label: 'New metric' });
        });
      }));
      const metricsList = document.createElement('div');
      metricsList.className = 'sub-list';
      metrics.forEach((m, idx) => {
        const box = document.createElement('div');
        box.className = 'sub-card';
        box.appendChild(makeSectionHead('Metric ' + (idx + 1), metrics.length > 1 ? 'Remove' : null, () => {
          commitMutation(() => { selectedBlock.metrics.splice(idx, 1); });
        }));
        box.appendChild(makeTextInputRow('Label', m.label, val => {
          const next = val.trim();
          if (next) commitMutation(() => { m.label = next; });
        }));
        if (isWorkflowOverview && sourceWf) {
          box.appendChild(makeCheckGridRow('Filter states', sourceWf.states ?? [], m.states || [], next => {
            commitMutation(() => {
              if (next.length) m.states = next;
              else delete m.states;
            });
          }));
        }
        if (numericFields.length) {
          box.appendChild(makeSelectRow('Sum field', [['', 'Count records'], ...numericFields.map(f => [f.id, f.label || f.id])], m.sum || '', val => {
            commitMutation(() => {
              if (val) m.sum = val;
              else {
                delete m.sum;
                delete m.currency;
              }
            });
          }));
          if (m.sum) {
            box.appendChild(makeSelectRow('Currency format', [['', 'Plain number'], ['USD', 'USD'], ['EUR', 'EUR'], ['GBP', 'GBP']], m.currency || '', val => {
              commitMutation(() => {
                if (val) m.currency = val;
                else delete m.currency;
              });
            }));
          }
        }
        box.appendChild(makeSelectRow('Drill-down page', [['', 'None'], ...regularPages.map(p => [p.id, p.title])], m.page || '', val => {
          commitMutation(() => {
            if (val) m.page = val;
            else delete m.page;
          });
        }));
        metricsList.appendChild(box);
      });
      card.appendChild(metricsList);

      card.appendChild(makeDivider());
      const links = selectedBlock.links ?? [];
      card.appendChild(makeSectionHead('Shortcuts (' + links.length + '/3)', links.length < 3 && regularPages.length ? '+ Add shortcut' : null, () => {
        commitMutation(() => {
          selectedBlock.links ??= [];
          selectedBlock.links.push({ page: regularPages[0].id, label: 'Open view' });
        });
      }));
      const linkList = document.createElement('div');
      linkList.className = 'sub-list';
      links.forEach((lnk, idx) => {
        const box = document.createElement('div');
        box.className = 'sub-card';
        box.appendChild(makeSectionHead('Shortcut ' + (idx + 1), 'Remove', () => {
          commitMutation(() => { selectedBlock.links.splice(idx, 1); });
        }));
        box.appendChild(makeTextInputRow('Button label', lnk.label, val => {
          const next = val.trim();
          if (next) commitMutation(() => { lnk.label = next; });
        }));
        box.appendChild(makeSelectRow('Destination page', regularPages.map(p => [p.id, p.title]), lnk.page, val => {
          commitMutation(() => { lnk.page = val; });
        }));
        linkList.appendChild(box);
      });
      card.appendChild(linkList);
      break;
    }

    case 'chart': {
      card.appendChild(makeTextInputRow('Heading', selectedBlock.heading, val => {
        const next = val.trim();
        if (next) commitMutation(() => { selectedBlock.heading = next; });
      }));
      if (workflows.length) {
        card.appendChild(makeSelectRow('Workflow dataset', workflows.map(w => [w.id, w.heading + ' (' + w.id + ')']), selectedBlock.data, val => {
          commitMutation(() => { selectedBlock.data = val; });
        }));
      }
      card.appendChild(makeSelectRow('Chart type', [['bar', 'Bar'], ['horizontalBar', 'Horizontal bar'], ['donut', 'Donut']], selectedBlock.kind || 'bar', val => {
        commitMutation(() => { selectedBlock.kind = val; });
      }));
      break;
    }

    case 'table': {
      card.appendChild(makeTextInputRow('Heading', selectedBlock.heading, val => {
        const next = val.trim();
        if (next) commitMutation(() => { selectedBlock.heading = next; });
      }));
      if (workflows.length) {
        card.appendChild(makeSelectRow('Workflow dataset', workflows.map(w => [w.id, w.heading + ' (' + w.id + ')']), selectedBlock.data, val => {
          commitMutation(() => { selectedBlock.data = val; });
        }));
      }
      card.appendChild(makeDivider());
      card.appendChild(makeSectionHead('Visible columns'));
      const currentCols = new Map((selectedBlock.columns ?? []).map(c => [c.key, c.label]));
      const colWrap = document.createElement('div');
      colWrap.className = 'sub-list';
      for (const [key, defaultLabel] of [['id', 'ID'], ['text', 'Request'], ['state', 'Status']]) {
        const enabled = currentCols.has(key);
        const box = document.createElement('div');
        box.className = 'sub-card';
        box.appendChild(makeCheckRow('Include "' + key + '" column', enabled, checked => {
          commitMutation(() => {
            const cols = selectedBlock.columns ?? [];
            if (checked) {
              if (!cols.some(c => c.key === key)) cols.push({ key, label: defaultLabel });
            } else if (cols.length > 1) {
              selectedBlock.columns = cols.filter(c => c.key !== key);
            }
          });
        }));
        if (enabled) {
          box.appendChild(makeTextInputRow('Column label', currentCols.get(key), val => {
            const next = val.trim();
            if (!next) return;
            commitMutation(() => {
              const col = selectedBlock.columns.find(c => c.key === key);
              if (col) col.label = next;
            });
          }));
        }
        colWrap.appendChild(box);
      }
      card.appendChild(colWrap);
      break;
    }

    case 'dashboard': {
      card.appendChild(makeTextInputRow('Dashboard ID slug', selectedBlock.id, val => {
        const next = val.trim();
        if (next) commitMutation(() => { selectedBlock.id = next; });
      }));
      card.appendChild(makeTextInputRow('Heading', selectedBlock.heading, val => {
        const next = val.trim();
        if (next) commitMutation(() => { selectedBlock.heading = next; });
      }));
      card.appendChild(makeDivider());
      const datasets = selectedBlock.datasets ?? [];
      card.appendChild(makeSectionHead('Datasets (' + datasets.length + '/8)', datasets.length < 8 && workflows.length ? '+ Add dataset' : null, () => {
        commitMutation(() => {
          selectedBlock.datasets ??= [];
          const dsId = toSlug('dataset-' + (datasets.length + 1), new Set(datasets.map(d => d.id)), 'dataset');
          selectedBlock.datasets.push({ id: dsId, workflow: workflows[0].id });
        });
      }));
      const dsList = document.createElement('div');
      dsList.className = 'sub-list';
      datasets.forEach((ds, idx) => {
        const box = document.createElement('div');
        box.className = 'sub-card';
        box.appendChild(makeSectionHead(ds.id, datasets.length > 1 ? 'Remove' : null, () => {
          commitMutation(() => {
            const removedId = ds.id;
            selectedBlock.datasets.splice(idx, 1);
            const fallbackId = selectedBlock.datasets[0]?.id;
            if (fallbackId) {
              for (const w of selectedBlock.widgets ?? []) {
                if (w.dataset === removedId) w.dataset = fallbackId;
              }
            }
          });
        }));
        if (workflows.length) {
          box.appendChild(makeSelectRow('Workflow', workflows.map(w => [w.id, w.heading]), ds.workflow, val => {
            commitMutation(() => { ds.workflow = val; });
          }));
        }
        dsList.appendChild(box);
      });
      card.appendChild(dsList);

      card.appendChild(makeDivider());
      const widgets = selectedBlock.widgets ?? [];
      card.appendChild(makeSectionHead('Widgets (' + widgets.length + '/12)', widgets.length < 12 && datasets.length ? '+ Add widget' : null, () => {
        commitMutation(() => {
          selectedBlock.widgets ??= [];
          const wid = toSlug('widget-' + (widgets.length + 1), new Set(widgets.map(w => w.id)), 'widget');
          selectedBlock.widgets.push({ id: wid, type: 'chart', title: 'New widget', dataset: datasets[0].id, kind: 'bar' });
        });
      }));
      const wList = document.createElement('div');
      wList.className = 'sub-list';
      widgets.forEach((w, idx) => {
        const box = document.createElement('div');
        box.className = 'sub-card';
        box.appendChild(makeSectionHead('Widget ' + (idx + 1), widgets.length > 1 ? 'Remove' : null, () => {
          commitMutation(() => { selectedBlock.widgets.splice(idx, 1); });
        }));
        box.appendChild(makeTextInputRow('Title', w.title, val => {
          const next = val.trim();
          if (next) commitMutation(() => { w.title = next; });
        }));
        box.appendChild(makeSelectRow('Type', [['chart', 'Chart'], ['table', 'Table']], w.type, val => {
          commitMutation(() => {
            w.type = val;
            if (val === 'chart') w.kind ||= 'bar';
            else delete w.kind;
          });
        }));
        if (w.type === 'chart') {
          box.appendChild(makeSelectRow('Chart style', [['bar', 'Bar'], ['horizontalBar', 'Horizontal bar'], ['donut', 'Donut']], w.kind || 'bar', val => {
            commitMutation(() => { w.kind = val; });
          }));
        }
        box.appendChild(makeSelectRow('Dataset', datasets.map(d => [d.id, d.id]), w.dataset, val => {
          commitMutation(() => { w.dataset = val; });
        }));
        wList.appendChild(box);
      });
      card.appendChild(wList);
      break;
    }

    case 'connector-table': {
      card.appendChild(makeTextInputRow('Heading', selectedBlock.heading, val => {
        const next = val.trim();
        if (next) commitMutation(() => { selectedBlock.heading = next; });
      }));
      card.appendChild(makeTextInputRow('Connector ID', selectedBlock.connector, val => {
        const next = val.trim();
        if (next) commitMutation(() => { selectedBlock.connector = next; });
      }));
      card.appendChild(makeTextInputRow('Operation ID', selectedBlock.operation, val => {
        const next = val.trim();
        if (next) commitMutation(() => { selectedBlock.operation = next; });
      }));
      card.appendChild(makeTextInputRow('Input JSON object', JSON.stringify(selectedBlock.input ?? {}, null, 2), val => {
        try {
          const parsed = JSON.parse(val);
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            setStatus('Connector input must be a JSON object.');
            return;
          }
          commitMutation(() => { selectedBlock.input = parsed; });
        } catch {
          setStatus('Invalid JSON in connector input.');
        }
      }, { multiline: true }));
      card.appendChild(makeTextInputRow('Output columns (comma-separated)', (selectedBlock.columns ?? []).join(', '), val => {
        const cols = val.split(',').map(s => s.trim()).filter(Boolean);
        if (cols.length) commitMutation(() => { selectedBlock.columns = cols; });
      }));
      break;
    }

    default: {
      if (Object.hasOwn(selectedBlock, 'heading')) {
        card.appendChild(makeTextInputRow('Heading', selectedBlock.heading, val => {
          const next = val.trim();
          if (next) commitMutation(() => { selectedBlock.heading = next; });
        }));
      }
      break;
    }
  }

  card.appendChild(makeDivider());
  const rowActions = document.createElement('div');
  rowActions.className = 'toolbar-group';
  const deselectBtn = document.createElement('button');
  deselectBtn.type = 'button';
  deselectBtn.className = 'btn';
  deselectBtn.textContent = 'App settings';
  deselectBtn.addEventListener('click', () => {
    state.selectedPath = null;
    renderAll();
  });

  const dupBtn = document.createElement('button');
  dupBtn.type = 'button';
  dupBtn.className = 'btn';
  dupBtn.textContent = 'Duplicate';
  dupBtn.addEventListener('click', () => duplicateBlock(state.selectedPath));

  const delBtn = document.createElement('button');
  delBtn.type = 'button';
  delBtn.className = 'btn';
  delBtn.textContent = 'Delete';
  delBtn.addEventListener('click', () => deleteBlock(state.selectedPath));

  rowActions.append(deselectBtn, dupBtn, delBtn);
  card.appendChild(rowActions);
  inspectorEl.appendChild(card);
}

function renderToolbarControls() {
  if (starterSelect) starterSelect.value = starterMap.has(starterKey) ? starterKey : '__blank';
  undoBtn.disabled = state.undoStack.length === 0;
  redoBtn.disabled = state.redoStack.length === 0;

  centerEl.className = 'builder-center mode-' + state.viewMode;
  for (const btn of viewButtons) {
    btn.setAttribute('aria-pressed', String(btn.dataset.viewMode === state.viewMode));
  }
  for (const btn of deviceButtons) {
    btn.setAttribute('aria-pressed', String(btn.dataset.deviceMode === state.deviceMode));
  }
  for (const btn of themeButtons) {
    btn.setAttribute('aria-pressed', String(btn.dataset.themeMode === state.themeMode));
  }
}

function renderAll() {
  renderToolbarControls();
  renderPagesRail();
  renderCanvas();
  renderJsonPane();
  renderInspector();
}

// Wire toolbar and palette interactions
if (starterSelect) {
  starterSelect.addEventListener('change', () => {
    const next = starterSelect.value;
    commitMutation(() => {
      if (next === '__blank') {
        starterKey = '__blank';
        blueprint = makeBlankApp();
      } else if (starterMap.has(next)) {
        starterKey = next;
        blueprint = clone(starterMap.get(next).definition);
      }
      state.activePageId = 'home';
    }, null);
    setStatus('Loaded ' + blueprint.title + '.');
  });
}

for (const btn of viewButtons) {
  btn.addEventListener('click', () => {
    state.viewMode = btn.dataset.viewMode;
    renderToolbarControls();
  });
}

for (const btn of deviceButtons) {
  btn.addEventListener('click', () => {
    state.deviceMode = btn.dataset.deviceMode;
    renderAll();
  });
}

for (const btn of themeButtons) {
  btn.addEventListener('click', () => {
    state.themeMode = btn.dataset.themeMode;
    renderAll();
  });
}

undoBtn.addEventListener('click', undo);
redoBtn.addEventListener('click', redo);

addPageBtn.addEventListener('click', () => {
  let newPageId = null;
  commitMutation(() => {
    const pages = ensureMultiPage(blueprint);
    const title = 'Page ' + (pages.length + 1);
    newPageId = toSlug('page-' + (pages.length + 1), new Set(pages.map(p => p.id)), 'page');
    pages.push({
      id: newPageId,
      title,
      blocks: [{ type: 'text', heading: title, body: 'Add components to this page from the left palette.' }]
    });
  }, null);
  if (newPageId) {
    state.activePageId = newPageId;
    renderAll();
    setStatus('Added new page.');
  }
});

if (paletteFilterEl && paletteGroupsEl) {
  paletteFilterEl.addEventListener('input', () => {
    const q = paletteFilterEl.value.trim().toLowerCase();
    for (const group of paletteGroupsEl.querySelectorAll('.palette-group')) {
      let visible = 0;
      for (const item of group.querySelectorAll('.palette-item')) {
        const match = !q || item.textContent.toLowerCase().includes(q) || item.dataset.paletteType.includes(q);
        item.hidden = !match;
        if (match) visible++;
      }
      group.hidden = visible === 0;
    }
  });
}

for (const item of document.querySelectorAll('.palette-item')) {
  item.addEventListener('dragstart', event => {
    const type = item.dataset.paletteType;
    state.dragSource = { kind: 'palette', type };
    event.dataTransfer.effectAllowed = 'copy';
    event.dataTransfer.setData('application/x-sintheto-palette', type);
  });
  item.addEventListener('dragend', () => {
    state.dragSource = null;
    document.querySelectorAll('.is-drop-target').forEach(el => el.classList.remove('is-drop-target'));
  });
  item.addEventListener('click', () => {
    insertNewComponent(item.dataset.paletteType, []);
  });
}

copyJsonBtn.addEventListener('click', async () => {
  const json = JSON.stringify(blueprint, null, 2);
  try {
    await navigator.clipboard.writeText(json);
    setStatus('Copied JSON blueprint.');
  } catch {
    setStatus('Copy failed in this browser.');
  }
});

downloadJsonBtn.addEventListener('click', () => {
  const json = JSON.stringify(blueprint, null, 2) + '\n';
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = (blueprint.id || 'sintheto-app') + '.json';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  setStatus('Downloaded ' + link.download + '.');
});

importBtn.addEventListener('click', () => importInput.click());
importInput.addEventListener('change', async () => {
  const file = importInput.files?.[0];
  importInput.value = '';
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Imported file must contain a JSON object.');
    }
    commitMutation(() => {
      blueprint = parsed;
      starterKey = '__custom';
      state.activePageId = 'home';
    }, null);
    setStatus('Imported ' + file.name + '.');
  } catch (error) {
    setStatus('Import error: ' + error.message);
  }
});

document.addEventListener('keydown', event => {
  if (!(event.metaKey || event.ctrlKey)) return;
  if (event.target.matches('input,textarea,select')) return;
  if (event.key.toLowerCase() === 'z') {
    event.preventDefault();
    if (event.shiftKey) redo();
    else undo();
  }
});

canvasFrameEl.addEventListener('click', event => {
  if (event.target === canvasFrameEl || event.target === canvasContentEl) {
    state.selectedPath = null;
    renderAll();
  }
});

renderAll();
