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
const flowPaneEl = document.getElementById('builder-flow-pane');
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
const railTabButtons = [...document.querySelectorAll('[data-rail-tab]')];
const buildPanelEl = document.getElementById('builder-build-panel');
const dataPanelEl = document.getElementById('builder-data-panel');
const workflowsPanelEl = document.getElementById('builder-workflows-panel');
const saveServerBtn = document.getElementById('builder-save-server');
const openPreviewLink = document.getElementById('builder-open-preview');

const viewButtons = [...document.querySelectorAll('[data-view-mode]')];
const deviceButtons = [...document.querySelectorAll('[data-device-mode]')];
const themeButtons = [...document.querySelectorAll('[data-theme-mode]')];
const themePresetSelect = document.getElementById('builder-theme-preset');

const THEME_PRESETS = payload.themePresets || {};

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
  railTab: 'build',
  selectedEntityId: null,
  selectedWorkflowId: null,
  viewMode: 'split',
  deviceMode: 'desktop',
  themeMode: 'light',
  themePreset: 'default',
  serverRevision: payload.revision ?? '',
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

const getPages = (app = blueprint) => getBlueprintPages(app);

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

function createSplitIntakePage(app, workflowBlock) {
  const pages = ensureMultiPage(app);
  const detailPage = ensureRecordDetailPage(app, workflowBlock);
  const intakeId = toSlug(workflowBlock.id + '-intake', new Set(pages.map(p => p.id)), 'intake');
  pages.push({
    id: intakeId,
    title: 'Submit ' + (workflowBlock.heading || 'request').toLowerCase(),
    blocks: [{ type: 'workflow-intake', heading: 'New ' + (workflowBlock.heading || 'request').toLowerCase(), source: workflowBlock.id }]
  });
  workflowBlock.detailPage = detailPage;
  workflowBlock.intakePage = intakeId;
  return intakeId;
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
    case 'form': case 'pallattu-form': {
      const entity = ensureEntity(app);
      return {
        type,
        id: toSlug(entity.id + (type === 'pallattu-form' ? '-pallattu-form' : '-intake'), actionIds, 'guided-form'),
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
      const firstPage = getPages(app).find(p => !p.recordSource) || { id: 'home', title: 'Home' };
      const defaultLinks = [{ page: firstPage.id, label: 'Open ' + firstPage.title }];
      const workflows = collectWorkflows(app);
      if (workflows.length) {
        const wf = workflows[0].block;
        return {
          type: 'operations-overview',
          eyebrow: 'Operations summary',
          heading: 'Live queue overview',
          body: 'Monitor active submissions and completed approvals across the team.',
          source: wf.id,
          links: defaultLinks,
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
        links: defaultLinks,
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
  const installedSet = payload.localMode && Array.isArray(payload.installedCapabilities)
    ? new Set(payload.installedCapabilities)
    : null;
  for (const page of pages) {
    for (const { block } of walkBlockEntries(page.blocks)) {
      if (!block || typeof block.type !== 'string') {
        errors.push('Every block must declare a string "type".');
        continue;
      }
      if (installedSet && !installedSet.has(block.type)) {
        errors.push('Block "' + block.type + '" requires an optional runtime pack not currently mounted on this local Studio server (valid for JSON export).');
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
      if ((block.type === 'entity-form' || block.type === 'form' || block.type === 'pallattu-form' || block.type === 'entity-list') && !entityIds.has(block.entity)) {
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

  errors.push(...validatePageFlows(app, pageMap, workflowMap));
  return { errors, bytes };
}

function summarizeBlock(block) {
  if (!block) return '';
  if (block.type === 'text') return (block.body || '').slice(0, 120);
  if (block.type === 'content-page') return (block.sections?.length || 0) + ' sections';
  if (block.type === 'layout') return 'Mode: ' + (block.mode || 'regions') + ' · ' + (block.blocks?.length || 0) + ' nested blocks';
  if (block.type === 'entity-form' || block.type === 'form' || block.type === 'pallattu-form') return 'Entity: ' + block.entity;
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
    if (summary && !['text', 'content-page', 'operations-overview'].includes(block.type)) {
      const p = document.createElement('p');
      p.className = 'canvas-block-summary';
      p.textContent = summary;
      card.appendChild(p);
    }

    if (block.type === 'layout') {
      const childWrap = document.createElement('div');
      childWrap.className = 'canvas-block-children' + (block.mode === 'regions' ? ' preview-regions' : '');
      childWrap.appendChild(renderBlockList(Array.isArray(block.blocks) ? block.blocks : [], path));
      card.appendChild(childWrap);
    } else {
      const previewEl = renderBlockPreview(block);
      if (previewEl) card.appendChild(previewEl);
    }

    stack.appendChild(card);
  }

  stack.appendChild(makeDropZone(containerPath, blocks.length));
  return stack;
}

function navigateToPage(pageId, { openCanvas = false } = {}) {
  const target = getPages().find(p => p.id === pageId);
  if (!target) return;
  state.activePageId = pageId;
  state.selectedPath = null;
  if (openCanvas && state.viewMode === 'flow') state.viewMode = 'split';
  renderAll();
  setStatus('Opened page ' + target.title + '.');
}

function addNewPage() {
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
}

function renderPagesRail() {
  renderPagesRailView({
    pagesListEl,
    pages: getPages(),
    activePage: getActivePage(),
    onSelect: id => navigateToPage(id),
    onReorder: (id, delta) => {
      commitMutation(() => { reorderPage(blueprint, id, delta); }, null);
      setStatus('Updated page order.');
    },
    onRemove: page => {
      commitMutation(() => {
        removePageAndCleanRefs(blueprint, page.id);
        if (state.activePageId === page.id) state.activePageId = 'home';
      }, null);
      setStatus('Removed page ' + page.title + '.');
    }
  });
}

const CHART_COLORS = ['#6138d1', '#0d9488', '#d97706', '#2563eb', '#be185d', '#475569'];

function renderSvgChart(kind, labels, values) {
  const ns = 'http://www.w3.org/2000/svg';
  const wrap = document.createElement('div');
  wrap.className = 'preview-chart';

  const items = labels.length ? labels.map((lbl, idx) => ({
    label: lbl,
    value: values[idx] ?? 2,
    color: CHART_COLORS[idx % CHART_COLORS.length]
  })) : [{ label: 'Total', value: 4, color: CHART_COLORS[0] }];
  const maxVal = Math.max(1, ...items.map(i => i.value));

  const svg = document.createElementNS(ns, 'svg');
  if (kind === 'donut') {
    svg.setAttribute('viewBox', '0 0 220 110');
    svg.setAttribute('aria-label', 'Donut chart preview');
    const total = Math.max(1, items.reduce((sum, i) => sum + i.value, 0));
    const r = 36;
    const circ = 2 * Math.PI * r;
    let offset = 0;
    for (const item of items) {
      const dash = (item.value / total) * circ;
      const circle = document.createElementNS(ns, 'circle');
      circle.setAttribute('cx', '110');
      circle.setAttribute('cy', '55');
      circle.setAttribute('r', String(r));
      circle.setAttribute('fill', 'none');
      circle.setAttribute('stroke', item.color);
      circle.setAttribute('stroke-width', '18');
      circle.setAttribute('stroke-dasharray', dash.toFixed(2) + ' ' + circ.toFixed(2));
      circle.setAttribute('stroke-dashoffset', (-offset).toFixed(2));
      circle.setAttribute('transform', 'rotate(-90 110 55)');
      svg.appendChild(circle);
      offset += dash;
    }
  } else if (kind === 'horizontalBar') {
    const h = Math.max(70, items.length * 24 + 12);
    svg.setAttribute('viewBox', '0 0 280 ' + h);
    svg.setAttribute('aria-label', 'Horizontal bar chart preview');
    items.forEach((item, idx) => {
      const y = 8 + idx * 24;
      const barW = Math.max(12, Math.round((item.value / maxVal) * 165));
      const rect = document.createElementNS(ns, 'rect');
      rect.setAttribute('x', '90');
      rect.setAttribute('y', String(y));
      rect.setAttribute('width', String(barW));
      rect.setAttribute('height', '15');
      rect.setAttribute('rx', '3');
      rect.setAttribute('fill', item.color);
      const lbl = document.createElementNS(ns, 'text');
      lbl.setAttribute('x', '4');
      lbl.setAttribute('y', String(y + 11));
      lbl.setAttribute('font-size', '10');
      lbl.setAttribute('fill', 'currentColor');
      lbl.textContent = item.label.slice(0, 14);
      const val = document.createElementNS(ns, 'text');
      val.setAttribute('x', String(96 + barW));
      val.setAttribute('y', String(y + 11));
      val.setAttribute('font-size', '10');
      val.setAttribute('fill', 'currentColor');
      val.textContent = String(item.value);
      svg.append(rect, lbl, val);
    });
  } else {
    svg.setAttribute('viewBox', '0 0 280 112');
    svg.setAttribute('aria-label', 'Bar chart preview');
    const slotW = 240 / items.length;
    const barW = Math.min(44, Math.max(18, slotW - 14));
    items.forEach((item, idx) => {
      const x = 20 + idx * slotW + (slotW - barW) / 2;
      const barH = Math.max(10, Math.round((item.value / maxVal) * 70));
      const y = 86 - barH;
      const rect = document.createElementNS(ns, 'rect');
      rect.setAttribute('x', String(x));
      rect.setAttribute('y', String(y));
      rect.setAttribute('width', String(barW));
      rect.setAttribute('height', String(barH));
      rect.setAttribute('rx', '4');
      rect.setAttribute('fill', item.color);
      const val = document.createElementNS(ns, 'text');
      val.setAttribute('x', String(x + barW / 2));
      val.setAttribute('y', String(y - 4));
      val.setAttribute('text-anchor', 'middle');
      val.setAttribute('font-size', '10');
      val.setAttribute('fill', 'currentColor');
      val.textContent = String(item.value);
      const lbl = document.createElementNS(ns, 'text');
      lbl.setAttribute('x', String(x + barW / 2));
      lbl.setAttribute('y', '102');
      lbl.setAttribute('text-anchor', 'middle');
      lbl.setAttribute('font-size', '9');
      lbl.setAttribute('fill', 'currentColor');
      lbl.textContent = item.label.slice(0, 10);
      svg.append(rect, val, lbl);
    });
  }
  wrap.appendChild(svg);

  const legend = document.createElement('div');
  legend.className = 'preview-chart-legend';
  for (const item of items) {
    const entry = document.createElement('span');
    const dot = document.createElement('i');
    dot.style.background = item.color;
    const txt = document.createTextNode(item.label + ' (' + item.value + ')');
    entry.append(dot, txt);
    legend.appendChild(entry);
  }
  wrap.appendChild(legend);
  return wrap;
}

function sampleFieldValue(field, rowIndex) {
  if (!field) return 'Sample';
  const curSymbols = { USD: '$', EUR: 'EUR ', GBP: 'GBP ' };
  if (field.type === 'boolean') return rowIndex % 2 === 0 ? 'Yes' : 'No';
  if (field.type === 'number') {
    const val = (rowIndex + 1) * 1450;
    return field.currency ? (curSymbols[field.currency] || '') + val.toLocaleString('en-US') : String(val);
  }
  if (field.type === 'date') return '2026-12-1' + (rowIndex + 1);
  if (field.type === 'time') return '0' + (8 + rowIndex) + ':30';
  if (field.type === 'reference') return 'REC-00' + (rowIndex + 1);
  return (field.label || field.id) + ' ' + (rowIndex + 1);
}

function makeSampleTable(columns, fieldsById) {
  const wrap = document.createElement('div');
  wrap.className = 'preview-table-wrap';
  const table = document.createElement('table');
  table.className = 'preview-table';
  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  for (const col of columns) {
    const th = document.createElement('th');
    th.textContent = fieldsById?.get(col)?.label || col;
    headRow.appendChild(th);
  }
  thead.appendChild(headRow);
  const tbody = document.createElement('tbody');
  for (let r = 0; r < 2; r++) {
    const tr = document.createElement('tr');
    for (const col of columns) {
      const td = document.createElement('td');
      td.textContent = sampleFieldValue(fieldsById?.get(col), r);
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  table.append(thead, tbody);
  wrap.appendChild(table);
  return wrap;
}

function renderBlockPreview(block) {
  if (!block) return null;
  const wrap = document.createElement('div');
  wrap.className = 'preview-body';
  const entities = blueprint.entities ?? [];
  const workflows = collectWorkflows(blueprint).map(entry => entry.block);

  switch (block.type) {
    case 'text': {
      const p = document.createElement('p');
      p.className = 'preview-copy';
      p.textContent = block.body || '';
      wrap.appendChild(p);
      if (block.links?.length) {
        const bar = document.createElement('div');
        bar.className = 'preview-toolbar';
        for (const lnk of block.links) {
          bar.appendChild(makeJumpBtn((lnk.label || lnk.page) + ' ->', lnk.page, 'preview-link-btn', navigateToPage));
        }
        wrap.appendChild(bar);
      }
      return wrap;
    }

    case 'content-page': {
      const p = document.createElement('p');
      p.className = 'preview-copy';
      p.textContent = block.body || '';
      wrap.appendChild(p);
      for (const sec of (block.sections ?? []).slice(0, 2)) {
        const card = document.createElement('div');
        card.className = 'preview-detail-card';
        const h4 = document.createElement('h4');
        h4.textContent = sec.heading;
        const body = document.createElement('p');
        body.className = 'preview-copy';
        body.textContent = sec.body;
        card.append(h4, body);
        wrap.appendChild(card);
      }
      return wrap;
    }

    case 'entity-form': case 'form': case 'pallattu-form': {
      const ent = entities.find(e => e.id === block.entity);
      if (block.intro) {
        const intro = document.createElement('p');
        intro.className = 'preview-copy';
        intro.textContent = block.intro;
        wrap.appendChild(intro);
      }
      const form = document.createElement('div');
      form.className = 'preview-form';
      for (const f of (ent?.fields ?? []).slice(0, 4)) {
        const fld = document.createElement('div');
        fld.className = 'preview-field';
        const lbl = document.createElement('span');
        lbl.textContent = f.label + (f.required ? ' *' : '');
        const inp = document.createElement('div');
        inp.className = 'preview-input';
        inp.textContent = f.type === 'boolean' ? '[ ] Yes / No'
          : f.type === 'date' ? 'YYYY-MM-DD'
          : f.type === 'reference' ? 'Select ' + f.target + '...'
          : f.currency ? f.currency + ' amount'
          : 'Enter ' + f.label.toLowerCase();
        fld.append(lbl, inp);
        form.appendChild(fld);
      }
      const btn = document.createElement('span');
      btn.className = 'preview-btn';
      btn.textContent = 'Save record';
      form.appendChild(btn);
      wrap.appendChild(form);
      return wrap;
    }

    case 'entity-list': {
      const ent = entities.find(e => e.id === block.entity);
      const fieldMap = new Map((ent?.fields ?? []).map(f => [f.id, f]));
      if (block.search?.length || block.filters?.length || block.portability) {
        const bar = document.createElement('div');
        bar.className = 'preview-toolbar';
        if (block.search?.length) {
          const search = document.createElement('div');
          search.className = 'preview-search';
          search.textContent = 'Search ' + block.search.join(', ') + '...';
          bar.appendChild(search);
        }
        if (block.filters?.length) {
          const flt = document.createElement('span');
          flt.className = 'preview-pill';
          flt.textContent = 'Filters: ' + block.filters.length;
          bar.appendChild(flt);
        }
        if (block.portability) {
          const csv = document.createElement('span');
          csv.className = 'preview-pill';
          csv.textContent = 'CSV export / import';
          bar.appendChild(csv);
        }
        wrap.appendChild(bar);
      }
      wrap.appendChild(makeSampleTable(block.columns ?? [], fieldMap));
      return wrap;
    }

    case 'browse-detail': {
      const ent = entities.find(e => e.id === block.entity);
      const fieldMap = new Map((ent?.fields ?? []).map(f => [f.id, f]));
      const split = document.createElement('div');
      split.className = 'preview-split';
      split.appendChild(makeSampleTable(block.list?.columns ?? [], fieldMap));
      const detail = document.createElement('div');
      detail.className = 'preview-detail-card';
      const h4 = document.createElement('h4');
      h4.textContent = block.detail?.heading || 'Selected record';
      const dl = document.createElement('dl');
      dl.className = 'preview-detail-dl';
      const detailIds = block.detail?.fields?.length ? block.detail.fields : (ent?.fields ?? []).slice(0, 4).map(f => f.id);
      for (const fid of detailIds) {
        const f = fieldMap.get(fid);
        const row = document.createElement('div');
        const dt = document.createElement('dt');
        dt.textContent = f?.label || fid;
        const dd = document.createElement('dd');
        dd.textContent = sampleFieldValue(f, 0);
        row.append(dt, dd);
        dl.appendChild(row);
      }
      detail.append(h4, dl);
      split.appendChild(detail);
      wrap.appendChild(split);
      return wrap;
    }

    case 'workflow': {
      if (block.queueFilters || block.deadline) {
        const bar = document.createElement('div');
        bar.className = 'preview-toolbar';
        if (block.queueFilters) {
          const search = document.createElement('div');
          search.className = 'preview-search';
          search.textContent = 'Search requests & filter status...';
          bar.appendChild(search);
        }
        if (block.deadline) {
          const sla = document.createElement('span');
          sla.className = 'preview-pill';
          sla.textContent = 'SLA: ' + block.deadline.hours + 'h';
          bar.appendChild(sla);
        }
        wrap.appendChild(bar);
      }
      const q = document.createElement('div');
      q.className = 'preview-queue';
      const states = (block.states ?? []).slice(0, 2);
      states.forEach((st, idx) => {
        const row = document.createElement('div');
        row.className = 'preview-queue-row';
        const left = document.createElement('strong');
        left.textContent = (block.fieldLabel || 'Item') + ' #' + (101 + idx);
        const right = document.createElement('div');
        right.className = 'preview-toolbar';
        const pill = document.createElement('span');
        pill.className = 'preview-pill';
        pill.textContent = st.label;
        right.appendChild(pill);
        const firstDec = (block.decisionActions ?? []).find(a => a.from === st.id);
        if (firstDec) {
          const act = document.createElement('span');
          act.className = 'preview-btn';
          act.textContent = firstDec.label;
          right.appendChild(act);
        }
        row.append(left, right);
        q.appendChild(row);
      });
      wrap.appendChild(q);
      if (block.detailPage) {
        wrap.appendChild(makeJumpBtn('Open sample detail ->', block.detailPage, 'preview-row-link', navigateToPage));
      }
      return wrap;
    }

    case 'workflow-intake': {
      const wf = workflows.find(w => w.id === block.source);
      const form = document.createElement('div');
      form.className = 'preview-form';
      const fld = document.createElement('div');
      fld.className = 'preview-field';
      const lbl = document.createElement('span');
      lbl.textContent = wf?.fieldLabel || 'Request title *';
      const inp = document.createElement('div');
      inp.className = 'preview-input';
      inp.textContent = 'Enter request details...';
      fld.append(lbl, inp);
      form.appendChild(fld);
      for (const nf of (wf?.numberFields ?? []).slice(0, 2)) {
        const nfWrap = document.createElement('div');
        nfWrap.className = 'preview-field';
        const nfLbl = document.createElement('span');
        nfLbl.textContent = nf.label;
        const nfInp = document.createElement('div');
        nfInp.className = 'preview-input';
        nfInp.textContent = '0';
        nfWrap.append(nfLbl, nfInp);
        form.appendChild(nfWrap);
      }
      const btn = document.createElement('span');
      btn.className = 'preview-btn';
      btn.textContent = 'Submit request';
      form.appendChild(btn);
      wrap.appendChild(form);
      if (wf) {
        const destId = wf.detailPage || collectWorkflows(blueprint).find(w => w.block.id === wf.id)?.page?.id;
        if (destId) {
          wrap.appendChild(makeJumpBtn(wf.detailPage ? 'After submit -> detail' : 'Open queue ->', destId, 'preview-link-btn', navigateToPage));
        }
      }
      return wrap;
    }

    case 'records': {
      wrap.appendChild(makeSampleTable(block.columns?.length ? block.columns : ['id', 'text', 'state']));
      if (block.detailPage) {
        wrap.appendChild(makeJumpBtn('Open sample detail ->', block.detailPage, 'preview-row-link', navigateToPage));
      }
      return wrap;
    }

    case 'operations-overview': {
      if (block.eyebrow) {
        const eb = document.createElement('p');
        eb.className = 'preview-eyebrow';
        eb.textContent = block.eyebrow;
        wrap.appendChild(eb);
      }
      if (block.body) {
        const body = document.createElement('p');
        body.className = 'preview-copy';
        body.textContent = block.body;
        wrap.appendChild(body);
      }
      const grid = document.createElement('div');
      grid.className = 'preview-kpi-grid';
      const curSymbols = { USD: '$', EUR: 'EUR ', GBP: 'GBP ' };
      (block.metrics ?? []).forEach((m, idx) => {
        const card = document.createElement(m.page ? 'button' : 'div');
        card.className = 'preview-kpi-card' + (m.page ? ' is-clickable' : '');
        if (m.page) {
          card.type = 'button';
          card.addEventListener('click', event => { event.stopPropagation(); navigateToPage(m.page); });
        }
        const val = document.createElement('strong');
        val.textContent = m.currency ? (curSymbols[m.currency] || '') + ((idx + 1) * 4250).toLocaleString('en-US')
          : m.sum ? String((idx + 2) * 140)
          : String((idx + 1) * 6);
        const lbl = document.createElement('span');
        lbl.textContent = m.label + (m.page ? ' ->' : '');
        card.append(val, lbl);
        grid.appendChild(card);
      });
      wrap.appendChild(grid);
      if (block.links?.length) {
        const bar = document.createElement('div');
        bar.className = 'preview-toolbar';
        for (const lnk of block.links) {
          bar.appendChild(makeJumpBtn((lnk.label || lnk.page) + ' ->', lnk.page, 'preview-link-btn', navigateToPage));
        }
        wrap.appendChild(bar);
      }
      return wrap;
    }

    case 'chart': {
      const wf = workflows.find(w => w.id === block.data);
      const labels = (wf?.states ?? []).map(s => s.label);
      const vals = labels.map((_, idx) => 8 - (idx % 4) * 2);
      wrap.appendChild(renderSvgChart(block.kind || 'bar', labels, vals));
      return wrap;
    }

    case 'table': {
      const cols = (block.columns ?? []).map(c => c.key);
      const map = new Map((block.columns ?? []).map(c => [c.key, { label: c.label, type: 'text' }]));
      wrap.appendChild(makeSampleTable(cols.length ? cols : ['text', 'state'], map));
      return wrap;
    }

    case 'dashboard': {
      const grid = document.createElement('div');
      grid.className = 'preview-dashboard-grid';
      for (const w of (block.widgets ?? []).slice(0, 4)) {
        const card = document.createElement('div');
        card.className = 'preview-widget';
        const h4 = document.createElement('h4');
        h4.textContent = w.title || w.id;
        card.appendChild(h4);
        const ds = (block.datasets ?? []).find(d => d.id === w.dataset);
        const wf = workflows.find(item => item.id === ds?.workflow);
        if (w.type === 'chart') {
          const labels = (wf?.states ?? []).map(s => s.label);
          card.appendChild(renderSvgChart(w.kind || 'bar', labels, labels.map((_, i) => 6 - i)));
        } else {
          card.appendChild(makeSampleTable(['text', 'state']));
        }
        grid.appendChild(card);
      }
      wrap.appendChild(grid);
      return wrap;
    }

    case 'connector-table': {
      wrap.appendChild(makeSampleTable(block.columns?.length ? block.columns : ['item', 'status']));
      return wrap;
    }

    default:
      return null;
  }
}

function applyCanvasTheme() {
  const preset = THEME_PRESETS[state.themePreset] || THEME_PRESETS.default;
  const dark = state.themeMode === 'dark';
  const activeTokens = dark ? THEME_PRESETS.midnight : preset;
  canvasFrameEl.className = 'canvas-frame ' +
    (state.deviceMode === 'phone' ? 'is-phone ' : '') +
    (dark ? 'is-dark' : 'is-light');
  canvasFrameEl.style.setProperty('--sin-canvas', activeTokens.canvas);
  canvasFrameEl.style.setProperty('--sin-surface', activeTokens.surface);
  canvasFrameEl.style.setProperty('--sin-text', activeTokens.text);
  canvasFrameEl.style.setProperty('--sin-muted', activeTokens.muted);
  canvasFrameEl.style.setProperty('--sin-border', activeTokens.border);
  canvasFrameEl.style.setProperty('--sin-input-border', activeTokens.inputBorder);
  canvasFrameEl.style.setProperty('--sin-accent', activeTokens.accent);
  canvasFrameEl.style.setProperty('--sin-accent-surface', activeTokens.accentSurface);
  canvasFrameEl.style.setProperty('--sin-accent-text', activeTokens.accentText);
  canvasFrameEl.style.background = activeTokens.canvas;
  canvasFrameEl.style.color = activeTokens.text;
  canvasFrameEl.style.fontFamily = preset.font;
}

function renderCanvas() {
  const activePage = getActivePage();
  applyCanvasTheme();

  canvasContentEl.textContent = '';
  canvasContentEl.appendChild(renderCanvasNavBar(blueprint, activePage, id => navigateToPage(id)));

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
      })
    );
    renderPageSettingsExtras(card, blueprint, activePage, pages, commitMutation, {
      clone,
      makeTextInputRow,
      setStatus,
      onRenamed: nextId => { state.activePageId = nextId; renderAll(); },
      renderInspector
    });
    card.appendChild(hint);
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
      renderTextLinksInspector(card, selectedBlock, regularPages, commitMutation, { makeDivider, makeSectionHead, makeTextInputRow, makeSelectRow });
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

    case 'entity-form': case 'form': case 'pallattu-form': {
      card.appendChild(makeTextInputRow('Block ID slug', selectedBlock.id, val => {
        const next = val.trim();
        if (next) commitMutation(() => { selectedBlock.id = next; });
      }));
      card.appendChild(makeTextInputRow('Heading', selectedBlock.heading, val => {
        const next = val.trim();
        if (next) commitMutation(() => { selectedBlock.heading = next; });
      }));
      if (selectedBlock.type === 'form' || selectedBlock.type === 'pallattu-form') {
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
      renderWorkflowFlowInspector(
        card,
        selectedBlock,
        getActivePage(),
        pages,
        commitMutation,
        wf => ensureRecordDetailPage(blueprint, wf),
        wf => createSplitIntakePage(blueprint, wf),
        { makeDivider, makeSectionHead, makeSelectRow }
      );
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

function renderRailTabs() {
  for (const btn of railTabButtons) {
    btn.setAttribute('aria-selected', String(btn.dataset.railTab === state.railTab));
  }
  if (buildPanelEl) buildPanelEl.hidden = state.railTab !== 'build';
  if (dataPanelEl) dataPanelEl.hidden = state.railTab !== 'data';
  if (workflowsPanelEl) workflowsPanelEl.hidden = state.railTab !== 'workflows';
}

function pruneRemovedEntityField(entityId, fieldId, fallbackFieldId) {
  for (const page of getPages(blueprint)) {
    for (const { block } of walkBlockEntries(page.blocks)) {
      if (block.type === 'entity-list' && block.entity === entityId) {
        block.columns = (block.columns ?? []).filter(c => c !== fieldId);
        if (!block.columns.length && fallbackFieldId) block.columns = [fallbackFieldId];
        if (block.search) {
          block.search = block.search.filter(c => c !== fieldId);
          if (!block.search.length) delete block.search;
        }
        if (block.filters) {
          block.filters = block.filters.filter(c => c !== fieldId);
          if (!block.filters.length) delete block.filters;
        }
        if (block.sort) {
          block.sort = block.sort.filter(c => c !== fieldId);
          if (!block.sort.length) delete block.sort;
        }
      } else if (block.type === 'browse-detail' && block.entity === entityId) {
        if (block.list) {
          block.list.columns = (block.list.columns ?? []).filter(c => c !== fieldId);
          if (!block.list.columns.length && fallbackFieldId) block.list.columns = [fallbackFieldId];
          if (block.list.search) {
            block.list.search = block.list.search.filter(c => c !== fieldId);
            if (!block.list.search.length) delete block.list.search;
          }
          if (block.list.filters) {
            block.list.filters = block.list.filters.filter(c => c !== fieldId);
            if (!block.list.filters.length) delete block.list.filters;
          }
          if (block.list.sort) {
            block.list.sort = block.list.sort.filter(c => c !== fieldId);
            if (!block.list.sort.length) delete block.list.sort;
          }
        }
        if (block.detail?.fields) {
          block.detail.fields = block.detail.fields.filter(c => c !== fieldId);
          if (!block.detail.fields.length) delete block.detail.fields;
        }
      } else if (block.type === 'operations-overview' && block.entitySource === entityId) {
        for (const metric of block.metrics ?? []) {
          if (metric.sum === fieldId) {
            delete metric.sum;
            delete metric.currency;
          }
          if (metric.where?.field === fieldId) delete metric.where;
        }
      }
    }
  }
}

function pruneRemovedWorkflowState(workflow, stateId) {
  for (const st of workflow.states ?? []) {
    if (Array.isArray(st.next)) {
      st.next = st.next.filter(n => n !== stateId);
    }
  }
  if (Array.isArray(workflow.decisionActions)) {
    workflow.decisionActions = workflow.decisionActions.filter(a => a.from !== stateId && a.to !== stateId);
    if (!workflow.decisionActions.length) delete workflow.decisionActions;
  }
  if (Array.isArray(workflow.queuePriority)) {
    workflow.queuePriority = workflow.queuePriority.filter(s => s !== stateId);
    if (!workflow.queuePriority.length) delete workflow.queuePriority;
  }
  if (workflow.deadline && Array.isArray(workflow.deadline.activeStates)) {
    workflow.deadline.activeStates = workflow.deadline.activeStates.filter(s => s !== stateId);
    if (!workflow.deadline.activeStates.length) workflow.deadline.activeStates = [workflow.initial];
  }
  for (const page of getPages(blueprint)) {
    for (const { block } of walkBlockEntries(page.blocks)) {
      if (block.type === 'operations-overview' && block.source === workflow.id) {
        for (const metric of block.metrics ?? []) {
          if (Array.isArray(metric.states)) {
            metric.states = metric.states.filter(s => s !== stateId);
            if (!metric.states.length) delete metric.states;
          }
        }
      }
    }
  }
}

function renderDataPanel() {
  if (!dataPanelEl) return;
  dataPanelEl.textContent = '';

  const entities = blueprint.entities ?? [];
  const head = document.createElement('div');
  head.className = 'rail-header';
  const title = document.createElement('h2');
  title.className = 'rail-title';
  title.textContent = 'Entities (' + entities.length + ')';
  const addEntBtn = document.createElement('button');
  addEntBtn.type = 'button';
  addEntBtn.className = 'btn btn-sm';
  addEntBtn.textContent = '+ Add entity';
  addEntBtn.addEventListener('click', () => {
    let createdId = null;
    commitMutation(() => {
      blueprint.entities ??= [];
      createdId = toSlug('entity-' + (blueprint.entities.length + 1), new Set(blueprint.entities.map(e => e.id)), 'items');
      blueprint.entities.push({
        id: createdId,
        label: 'New Entity ' + (blueprint.entities.length + 1),
        fields: [{ id: 'name', label: 'Name', type: 'text', required: true }]
      });
    });
    if (createdId) {
      state.selectedEntityId = createdId;
      renderAll();
      setStatus('Added entity ' + createdId + '.');
    }
  });
  head.append(title, addEntBtn);
  dataPanelEl.appendChild(head);

  if (!entities.length) {
    const empty = document.createElement('p');
    empty.className = 'inspector-note';
    empty.textContent = 'No data entities yet. Click + Add entity to define records and fields.';
    dataPanelEl.appendChild(empty);
    return;
  }

  let selected = entities.find(e => e.id === state.selectedEntityId) ?? entities[0];
  state.selectedEntityId = selected.id;

  const list = document.createElement('ul');
  list.className = 'page-list';
  for (const ent of entities) {
    const li = document.createElement('li');
    li.className = 'page-row';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'page-btn';
    if (ent.id === selected.id) btn.setAttribute('aria-current', 'page');
    const nameSpan = document.createElement('span');
    nameSpan.textContent = ent.label;
    const countSpan = document.createElement('span');
    countSpan.className = 'page-count';
    countSpan.textContent = String((ent.fields ?? []).length);
    btn.append(nameSpan, countSpan);
    btn.addEventListener('click', () => {
      state.selectedEntityId = ent.id;
      renderDataPanel();
    });
    li.appendChild(btn);
    list.appendChild(li);
  }
  dataPanelEl.appendChild(list);

  const card = document.createElement('section');
  card.className = 'model-card';
  card.appendChild(makeSectionHead('Entity: ' + selected.id, 'Delete', () => {
    const inUseByBlock = getPages(blueprint).some(page =>
      [...walkBlockEntries(page.blocks)].some(({ block }) =>
        block.entity === selected.id || block.entitySource === selected.id
      )
    );
    const inUseByRef = entities.some(e => e.id !== selected.id && (e.fields ?? []).some(f => f.type === 'reference' && f.target === selected.id));
    if (inUseByBlock || inUseByRef) {
      setStatus('Remove blocks or reference fields targeting "' + selected.id + '" before deleting it.');
      return;
    }
    commitMutation(() => {
      blueprint.entities = (blueprint.entities ?? []).filter(e => e.id !== selected.id);
      if (!blueprint.entities.length) delete blueprint.entities;
    });
    state.selectedEntityId = null;
    renderAll();
    setStatus('Removed entity.');
  }));

  card.appendChild(makeTextInputRow('Display label', selected.label, val => {
    const next = val.trim();
    if (next) commitMutation(() => { selected.label = next; });
  }));

  card.appendChild(makeDivider());
  card.appendChild(makeSectionHead('Fields (' + (selected.fields ?? []).length + ')'));

  for (let i = 0; i < (selected.fields ?? []).length; i++) {
    const f = selected.fields[i];
    const row = document.createElement('div');
    row.className = 'rule-row';
    const typeLabel = f.type + (f.currency ? ' (' + f.currency + ')' : '') + (f.target ? ' -> ' + f.target : '');
    const rowHead = makeSectionHead(f.id + ' · ' + typeLabel, selected.fields.length > 1 ? 'Remove' : null, () => {
      commitMutation(() => {
        selected.fields.splice(i, 1);
        pruneRemovedEntityField(selected.id, f.id, selected.fields[0]?.id);
      });
      setStatus('Removed field ' + f.id + '.');
    });
    row.append(
      rowHead,
      makeTextInputRow('Label', f.label, val => {
        const next = val.trim();
        if (next) commitMutation(() => { f.label = next; });
      }),
      makeCheckRow('Required', Boolean(f.required), checked => {
        commitMutation(() => {
          if (checked) f.required = true;
          else delete f.required;
        });
      })
    );
    card.appendChild(row);
  }

  card.appendChild(makeDivider());
  card.appendChild(makeSectionHead('Add field'));
  const addBox = document.createElement('div');
  addBox.className = 'sub-card';

  const newLabel = document.createElement('input');
  newLabel.id = 'new-field-label';
  newLabel.placeholder = 'Field label (e.g. Budget)';

  const newType = document.createElement('select');
  newType.id = 'new-field-type';
  for (const [val, label] of [
    ['text', 'Text'],
    ['number', 'Number'],
    ['currency', 'Currency (USD/EUR/GBP)'],
    ['boolean', 'Yes/No (Boolean)'],
    ['date', 'Date'],
    ['time', 'Time'],
    ['reference', 'Reference to entity']
  ]) {
    const opt = document.createElement('option');
    opt.value = val;
    opt.textContent = label;
    newType.appendChild(opt);
  }

  const curSelect = document.createElement('select');
  curSelect.id = 'new-field-currency';
  for (const c of ['USD', 'EUR', 'GBP']) {
    const opt = document.createElement('option');
    opt.value = c;
    opt.textContent = c;
    curSelect.appendChild(opt);
  }
  const curRow = makeFieldRow('Currency', curSelect);
  curRow.hidden = true;

  const targetSelect = document.createElement('select');
  targetSelect.id = 'new-field-target';
  for (const ent of entities) {
    const opt = document.createElement('option');
    opt.value = ent.id;
    opt.textContent = ent.label + ' (' + ent.id + ')';
    targetSelect.appendChild(opt);
  }
  const targetRow = makeFieldRow('Target entity', targetSelect);
  targetRow.hidden = true;

  newType.addEventListener('change', () => {
    curRow.hidden = newType.value !== 'currency';
    targetRow.hidden = newType.value !== 'reference';
  });

  let newReq = false;
  const reqToggle = makeCheckRow('Required field', false, checked => { newReq = checked; });

  const addFieldBtn = document.createElement('button');
  addFieldBtn.type = 'button';
  addFieldBtn.className = 'btn btn-primary btn-sm';
  addFieldBtn.textContent = '+ Add field';
  addFieldBtn.addEventListener('click', () => {
    const labelText = newLabel.value.trim();
    if (!labelText) {
      setStatus('Enter a field label first.');
      return;
    }
    const kind = newType.value;
    commitMutation(() => {
      const existingIds = new Set((selected.fields ?? []).map(x => x.id));
      const fieldId = toSlug(labelText, existingIds, 'field');
      const nextField = {
        id: fieldId,
        label: labelText,
        type: kind === 'currency' ? 'number' : kind,
        ...(kind === 'currency' ? { currency: curSelect.value } : {}),
        ...(kind === 'reference' ? { target: targetSelect.value } : {}),
        ...(newReq ? { required: true } : {})
      };
      selected.fields.push(nextField);
    });
    setStatus('Added field ' + labelText + '.');
  });

  addBox.append(
    makeFieldRow('Label', newLabel),
    makeFieldRow('Field type', newType),
    curRow,
    targetRow,
    reqToggle,
    addFieldBtn
  );
  card.appendChild(addBox);
  dataPanelEl.appendChild(card);
}

function renderWorkflowsPanel() {
  if (!workflowsPanelEl) return;
  workflowsPanelEl.textContent = '';

  const workflows = collectWorkflows(blueprint);
  const head = document.createElement('div');
  head.className = 'rail-header';
  const title = document.createElement('h2');
  title.className = 'rail-title';
  title.textContent = 'Workflows (' + workflows.length + ')';
  const addWfBtn = document.createElement('button');
  addWfBtn.type = 'button';
  addWfBtn.className = 'btn btn-sm';
  addWfBtn.textContent = '+ Add workflow';
  addWfBtn.addEventListener('click', () => {
    insertNewComponent('workflow', []);
    const updated = collectWorkflows(blueprint);
    state.selectedWorkflowId = updated[updated.length - 1]?.block.id ?? null;
    renderWorkflowsPanel();
  });
  head.append(title, addWfBtn);
  workflowsPanelEl.appendChild(head);

  if (!workflows.length) {
    const empty = document.createElement('p');
    empty.className = 'inspector-note';
    empty.textContent = 'No workflows yet. Click + Add workflow to create states and approvals.';
    workflowsPanelEl.appendChild(empty);
    return;
  }

  let selectedEntry = workflows.find(w => w.block.id === state.selectedWorkflowId) ?? workflows[0];
  const wf = selectedEntry.block;
  state.selectedWorkflowId = wf.id;

  const wfList = document.createElement('ul');
  wfList.className = 'page-list';
  for (const item of workflows) {
    const li = document.createElement('li');
    li.className = 'page-row';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'page-btn';
    if (item.block.id === wf.id) btn.setAttribute('aria-current', 'page');
    const lbl = document.createElement('span');
    lbl.textContent = item.block.heading || item.block.id;
    const cnt = document.createElement('span');
    cnt.className = 'page-count';
    cnt.textContent = String((item.block.states ?? []).length);
    btn.append(lbl, cnt);
    btn.addEventListener('click', () => {
      state.selectedWorkflowId = item.block.id;
      renderWorkflowsPanel();
    });
    li.appendChild(btn);
    wfList.appendChild(li);
  }
  workflowsPanelEl.appendChild(wfList);

  // States & transitions card
  const statesCard = document.createElement('section');
  statesCard.className = 'model-card';
  statesCard.appendChild(makeSectionHead('States & transitions'));
  statesCard.appendChild(makeSelectRow(
    'Initial state',
    (wf.states ?? []).map(s => [s.id, s.label + ' (' + s.id + ')']),
    wf.initial,
    val => commitMutation(() => { wf.initial = val; })
  ));

  for (let i = 0; i < (wf.states ?? []).length; i++) {
    const st = wf.states[i];
    const box = document.createElement('div');
    box.className = 'rule-row';
    const canRemove = wf.states.length > 1 && wf.initial !== st.id;
    box.appendChild(makeSectionHead(st.id, canRemove ? 'Remove' : null, () => {
      commitMutation(() => {
        wf.states.splice(i, 1);
        pruneRemovedWorkflowState(wf, st.id);
      });
      setStatus('Removed state ' + st.id + '.');
    }));
    box.appendChild(makeTextInputRow('Label', st.label, val => {
      const next = val.trim();
      if (next) commitMutation(() => { st.label = next; });
    }));
    const otherStates = wf.states.filter(other => other.id !== st.id);
    if (otherStates.length) {
      box.appendChild(makeCheckGridRow('Next allowed states', otherStates, st.next ?? [], nextIds => {
        commitMutation(() => {
          if (nextIds.length) st.next = nextIds;
          else delete st.next;
        });
      }));
    }
    statesCard.appendChild(box);
  }

  const addStateWrap = document.createElement('div');
  addStateWrap.className = 'toolbar-group';
  const newStateInput = document.createElement('input');
  newStateInput.className = 'palette-filter';
  newStateInput.placeholder = 'New state label...';
  const addStateBtn = document.createElement('button');
  addStateBtn.type = 'button';
  addStateBtn.className = 'btn btn-primary btn-sm';
  addStateBtn.textContent = '+ Add state';
  addStateBtn.addEventListener('click', () => {
    const labelText = newStateInput.value.trim();
    if (!labelText) return;
    commitMutation(() => {
      const existing = new Set((wf.states ?? []).map(s => s.id));
      wf.states.push({ id: toSlug(labelText, existing, 'state'), label: labelText });
    });
    setStatus('Added state ' + labelText + '.');
  });
  addStateWrap.append(newStateInput, addStateBtn);
  statesCard.appendChild(addStateWrap);
  workflowsPanelEl.appendChild(statesCard);

  // Named decision actions card
  const decCard = document.createElement('section');
  decCard.className = 'model-card';
  const decisions = wf.decisionActions ?? [];
  decCard.appendChild(makeSectionHead('Decision buttons (' + decisions.length + ')'));

  decisions.forEach((act, idx) => {
    const box = document.createElement('div');
    box.className = 'rule-row';
    box.appendChild(makeSectionHead(act.from + ' -> ' + act.to, 'Remove', () => {
      commitMutation(() => {
        wf.decisionActions.splice(idx, 1);
        if (!wf.decisionActions.length) delete wf.decisionActions;
      });
    }));
    box.appendChild(makeTextInputRow('Button label', act.label, val => {
      const next = val.trim();
      if (next) commitMutation(() => { act.label = next; });
    }));
    box.appendChild(makeTextInputRow('Reason prompt (optional)', act.reasonLabel || '', val => {
      const next = val.trim();
      commitMutation(() => {
        if (next) act.reasonLabel = next;
        else delete act.reasonLabel;
      });
    }));
    decCard.appendChild(box);
  });

  const usedEdges = new Set(decisions.map(a => a.from + ':' + a.to));
  const availableEdges = [];
  for (const st of wf.states ?? []) {
    for (const targetId of st.next ?? []) {
      const key = st.id + ':' + targetId;
      if (!usedEdges.has(key)) {
        availableEdges.push([key, st.label + ' -> ' + targetId]);
      }
    }
  }
  if (availableEdges.length) {
    const addDecBox = document.createElement('div');
    addDecBox.className = 'sub-card';
    const edgeSel = document.createElement('select');
    edgeSel.id = 'new-decision-edge';
    for (const [val, textLabel] of availableEdges) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = textLabel;
      edgeSel.appendChild(opt);
    }
    const decLabel = document.createElement('input');
    decLabel.id = 'new-decision-label';
    decLabel.placeholder = 'Button text (e.g. Approve)';
    const decReason = document.createElement('input');
    decReason.id = 'new-decision-reason';
    decReason.placeholder = 'Reason prompt (optional)';
    const addDecBtn = document.createElement('button');
    addDecBtn.type = 'button';
    addDecBtn.className = 'btn btn-primary btn-sm';
    addDecBtn.textContent = '+ Add decision';
    addDecBtn.addEventListener('click', () => {
      const labelText = decLabel.value.trim();
      if (!labelText) return;
      const [from, to] = edgeSel.value.split(':');
      const reason = decReason.value.trim();
      commitMutation(() => {
        wf.decisionActions ??= [];
        const existing = new Set(wf.decisionActions.map(a => a.id));
        wf.decisionActions.push({
          id: toSlug(labelText, existing, 'decision'),
          label: labelText,
          from,
          to,
          ...(reason ? { reasonLabel: reason } : {})
        });
      });
      setStatus('Added decision ' + labelText + '.');
    });
    addDecBox.append(
      makeFieldRow('Transition edge', edgeSel),
      makeFieldRow('Button label', decLabel),
      makeFieldRow('Reason prompt', decReason),
      addDecBtn
    );
    decCard.appendChild(addDecBox);
  }
  workflowsPanelEl.appendChild(decCard);

  // Numeric fields & intake routing rules card
  const numCard = document.createElement('section');
  numCard.className = 'model-card';
  const numFields = wf.numberFields ?? [];
  numCard.appendChild(makeSectionHead('Numeric fields & routing rules'));

  numFields.forEach((nf, idx) => {
    const box = document.createElement('div');
    box.className = 'rule-row';
    box.appendChild(makeSectionHead(nf.id, 'Remove', () => {
      commitMutation(() => {
        wf.numberFields.splice(idx, 1);
        if (!wf.numberFields.length) delete wf.numberFields;
        if (wf.events?.created) {
          wf.events.created = wf.events.created.filter(r => r.if?.field !== nf.id);
          if (!wf.events.created.length) delete wf.events.created;
          if (!Object.keys(wf.events).length) delete wf.events;
        }
      });
    }));
    box.appendChild(makeTextInputRow('Label', nf.label, val => {
      const next = val.trim();
      if (next) commitMutation(() => { nf.label = next; });
    }));
    box.appendChild(makeCheckRow('Required', Boolean(nf.required), checked => {
      commitMutation(() => {
        if (checked) nf.required = true;
        else delete nf.required;
      });
    }));
    numCard.appendChild(box);
  });

  const addNumWrap = document.createElement('div');
  addNumWrap.className = 'toolbar-group';
  const numInput = document.createElement('input');
  numInput.className = 'palette-filter';
  numInput.placeholder = 'Numeric field (e.g. Amount)';
  const addNumBtn = document.createElement('button');
  addNumBtn.type = 'button';
  addNumBtn.className = 'btn btn-sm';
  addNumBtn.textContent = '+ Add field';
  addNumBtn.addEventListener('click', () => {
    const labelText = numInput.value.trim();
    if (!labelText) return;
    commitMutation(() => {
      wf.numberFields ??= [];
      const existing = new Set(wf.numberFields.map(f => f.id));
      wf.numberFields.push({ id: toSlug(labelText, existing, 'amount'), label: labelText, required: true });
    });
    setStatus('Added numeric field ' + labelText + '.');
  });
  addNumWrap.append(numInput, addNumBtn);
  numCard.appendChild(addNumWrap);

  const createdRules = wf.events?.created ?? [];
  if (createdRules.length) {
    numCard.appendChild(makeDivider());
    numCard.appendChild(makeSectionHead('On create routing rules (' + createdRules.length + ')'));
    createdRules.forEach((rule, idx) => {
      if (!rule?.if) return;
      const box = document.createElement('div');
      box.className = 'rule-row';
      const targetState = rule.then?.[0]?.state ?? '?';
      box.appendChild(makeSectionHead(
        rule.if.field + ' ' + rule.if.op + ' ' + rule.if.value + ' -> ' + targetState,
        'Remove',
        () => commitMutation(() => {
          wf.events.created.splice(idx, 1);
          if (!wf.events.created.length) delete wf.events.created;
          if (!Object.keys(wf.events).length) delete wf.events;
        })
      ));
      numCard.appendChild(box);
    });
  }

  if (numFields.length && (wf.states ?? []).length > 1) {
    const ruleBox = document.createElement('div');
    ruleBox.className = 'sub-card';
    const rField = document.createElement('select');
    rField.id = 'new-rule-field';
    for (const nf of numFields) {
      const opt = document.createElement('option');
      opt.value = nf.id;
      opt.textContent = nf.label;
      rField.appendChild(opt);
    }
    const rOp = document.createElement('select');
    rOp.id = 'new-rule-op';
    for (const [op, txt] of [['gte', 'At least (>=)'], ['gt', 'Greater than (>)'], ['lte', 'At most (<=)'], ['lt', 'Less than (<)'], ['eq', 'Equals (=)']]) {
      const opt = document.createElement('option');
      opt.value = op;
      opt.textContent = txt;
      rOp.appendChild(opt);
    }
    const rVal = document.createElement('input');
    rVal.id = 'new-rule-val';
    rVal.type = 'number';
    rVal.value = '500';
    const rTarget = document.createElement('select');
    rTarget.id = 'new-rule-target';
    for (const st of wf.states) {
      const opt = document.createElement('option');
      opt.value = st.id;
      opt.textContent = st.label + ' (' + st.id + ')';
      rTarget.appendChild(opt);
    }
    const addRuleBtn = document.createElement('button');
    addRuleBtn.type = 'button';
    addRuleBtn.className = 'btn btn-primary btn-sm';
    addRuleBtn.textContent = '+ Add routing rule';
    addRuleBtn.addEventListener('click', () => {
      const numVal = Number(rVal.value);
      if (!Number.isFinite(numVal)) return;
      commitMutation(() => {
        wf.events ??= {};
        wf.events.created ??= [];
        wf.events.created.push({
          if: { field: rField.value, op: rOp.value, value: numVal },
          then: [{ action: 'set-state', state: rTarget.value }]
        });
      });
      setStatus('Added routing rule.');
    });
    ruleBox.append(
      makeFieldRow('If field', rField),
      makeFieldRow('Condition', rOp),
      makeFieldRow('Threshold number', rVal),
      makeFieldRow('Set initial state', rTarget),
      addRuleBtn
    );
    numCard.appendChild(ruleBox);
  }
  workflowsPanelEl.appendChild(numCard);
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
  if (themePresetSelect) themePresetSelect.value = state.themePreset;
}

function renderAll() {
  renderRailTabs();
  renderToolbarControls();
  renderPagesRail();
  renderDataPanel();
  renderWorkflowsPanel();
  renderCanvas();
  renderFlowView(flowPaneEl, blueprint, state.activePageId, { onNavigate: navigateToPage, onAddPage: addNewPage });
  renderJsonPane();
  renderInspector();
}

for (const tabBtn of railTabButtons) {
  tabBtn.addEventListener('click', () => {
    state.railTab = tabBtn.dataset.railTab;
    renderRailTabs();
  });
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
    if (state.themeMode === 'light' && state.themePreset === 'midnight') {
      state.themePreset = 'default';
    }
    renderAll();
  });
}

if (themePresetSelect) {
  themePresetSelect.addEventListener('change', () => {
    state.themePreset = themePresetSelect.value;
    if (state.themePreset === 'midnight') state.themeMode = 'dark';
    else if (state.themeMode === 'dark') state.themeMode = 'light';
    renderAll();
    setStatus('Applied ' + state.themePreset + ' preview theme.');
  });
}

undoBtn.addEventListener('click', undo);
redoBtn.addEventListener('click', redo);

addPageBtn.addEventListener('click', addNewPage);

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

if (saveServerBtn && payload.localMode && payload.savePath) {
  saveServerBtn.addEventListener('click', async () => {
    saveServerBtn.disabled = true;
    setStatus('Validating and saving to Studio...');
    try {
      const response = await fetch(payload.savePath, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          definition: blueprint,
          revision: state.serverRevision
        })
      });
      const data = await response.json();
      if (!response.ok || !data.ok) {
        validityPillEl.className = 'validity-pill is-invalid';
        validityPillEl.textContent = response.status === 409 ? 'Revision conflict' : 'Validation error';
        validationBoxEl.className = 'validation-box is-invalid';
        validationBoxEl.textContent = '';
        const strong = document.createElement('strong');
        strong.textContent = data.error || 'Server rejected blueprint save.';
        validationBoxEl.appendChild(strong);
        setStatus(data.error || 'Could not save to Studio.');
        return;
      }
      state.serverRevision = data.revision;
      if (openPreviewLink && data.previewHref) {
        openPreviewLink.href = data.previewHref;
        openPreviewLink.hidden = false;
      }
      validityPillEl.className = 'validity-pill is-valid';
      validityPillEl.textContent = 'Saved v1';
      validationBoxEl.className = 'validation-box is-valid';
      validationBoxEl.textContent = '';
      const strong = document.createElement('strong');
      strong.textContent = 'Saved and verified by Sintheto runtime.';
      validationBoxEl.appendChild(strong);
      setStatus('Saved "' + blueprint.title + '" to Studio.');
    } catch {
      setStatus('Network error while saving to Studio.');
    } finally {
      saveServerBtn.disabled = false;
    }
  });
}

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
