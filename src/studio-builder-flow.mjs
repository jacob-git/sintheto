export const FLOW_SLUG_RE = /^[a-z][a-z0-9-]{0,47}$/;

export function walkFlowBlocks(blocks, visitor, depth = 0) {
  if (!Array.isArray(blocks) || depth > 8) return;
  for (const block of blocks) {
    if (!block || typeof block !== 'object') continue;
    visitor(block);
    if (block.type === 'layout' && Array.isArray(block.blocks)) {
      walkFlowBlocks(block.blocks, visitor, depth + 1);
    }
  }
}

export function getBlueprintPages(app) {
  if (Array.isArray(app?.pages)) return app.pages;
  return [{ id: 'home', title: app?.title || 'Home', blocks: Array.isArray(app?.blocks) ? app.blocks : [] }];
}

export function reorderPage(app, pageId, delta) {
  if (!Array.isArray(app?.pages)) return false;
  const index = app.pages.findIndex(p => p.id === pageId);
  if (index < 0) return false;
  const target = index + delta;
  if (target < 0 || target >= app.pages.length) return false;
  const [page] = app.pages.splice(index, 1);
  app.pages.splice(target, 0, page);
  return true;
}

export function renamePageId(app, oldId, rawNewId) {
  if (!Array.isArray(app?.pages)) return { ok: false, error: 'Add a second page before renaming slugs.' };
  if (oldId === 'home') return { ok: false, error: 'The home page slug must stay "home".' };
  const page = app.pages.find(p => p.id === oldId);
  if (!page) return { ok: false, error: 'Page "' + oldId + '" was not found.' };
  const newId = String(rawNewId ?? '').trim();
  if (!FLOW_SLUG_RE.test(newId)) {
    return { ok: false, error: 'Page slug must match ^[a-z][a-z0-9-]{0,47}$.' };
  }
  if (newId === 'home') return { ok: false, error: 'Only the home page may use slug "home".' };
  if (newId === oldId) return { ok: true, id: newId, updatedRefs: 0 };
  if (app.pages.some(p => p.id === newId)) {
    return { ok: false, error: 'Page slug "' + newId + '" is already in use.' };
  }
  page.id = newId;
  let updatedRefs = 0;
  for (const entry of app.pages) {
    walkFlowBlocks(entry.blocks, block => {
      if ((block.type === 'text' || block.type === 'operations-overview') && Array.isArray(block.links)) {
        for (const link of block.links) {
          if (link?.page === oldId) { link.page = newId; updatedRefs++; }
        }
      }
      if (block.type === 'operations-overview' && Array.isArray(block.metrics)) {
        for (const metric of block.metrics) {
          if (metric?.page === oldId) { metric.page = newId; updatedRefs++; }
        }
      }
      if (block.type === 'records' && block.detailPage === oldId) {
        block.detailPage = newId; updatedRefs++;
      }
      if (block.type === 'workflow') {
        if (block.detailPage === oldId) { block.detailPage = newId; updatedRefs++; }
        if (block.intakePage === oldId) { block.intakePage = newId; updatedRefs++; }
      }
    });
  }
  return { ok: true, id: newId, updatedRefs };
}

export function removePageAndCleanRefs(app, pageId) {
  if (!Array.isArray(app?.pages) || app.pages.length <= 1) {
    return { ok: false, error: 'Cannot remove the only remaining page.' };
  }
  if (pageId === 'home') return { ok: false, error: 'The home page cannot be removed.' };
  const index = app.pages.findIndex(p => p.id === pageId);
  if (index < 0) return { ok: false, error: 'Page "' + pageId + '" was not found.' };
  app.pages.splice(index, 1);

  const regularPages = app.pages.filter(p => !p.recordSource);
  const detailBySource = new Map();
  for (const p of app.pages) {
    if (p.recordSource && !detailBySource.has(p.recordSource)) detailBySource.set(p.recordSource, p.id);
  }

  for (const entry of app.pages) {
    walkFlowBlocks(entry.blocks, block => {
      if (block.type === 'text' && Array.isArray(block.links)) {
        block.links = block.links.filter(lnk => lnk?.page !== pageId);
        if (!block.links.length) delete block.links;
      }
      if (block.type === 'operations-overview') {
        if (Array.isArray(block.links)) {
          block.links = block.links.filter(lnk => lnk?.page !== pageId);
          if (!block.links.length && regularPages.length) {
            block.links.push({ page: regularPages[0].id, label: 'Open ' + regularPages[0].title });
          }
        }
        if (Array.isArray(block.metrics)) {
          for (const metric of block.metrics) {
            if (metric?.page === pageId) delete metric.page;
          }
        }
      }
      if (block.type === 'records' && block.detailPage === pageId) {
        const replacement = detailBySource.get(block.source);
        if (replacement) block.detailPage = replacement;
        else delete block.detailPage;
      }
      if (block.type === 'workflow') {
        if (block.detailPage === pageId) {
          delete block.detailPage;
          delete block.intakePage;
        } else if (block.intakePage === pageId) {
          delete block.intakePage;
        }
      }
    });
  }

  let collapsed = false;
  if (app.pages.length === 1 && app.pages[0].id === 'home') {
    app.blocks = app.pages[0].blocks;
    delete app.pages;
    collapsed = true;
  }
  return { ok: true, collapsed };
}

export function validatePageFlows(app, pageMap, workflowMap) {
  const pages = getBlueprintPages(app);
  const resolvedPages = pageMap ?? new Map(pages.filter(p => p?.id).map(p => [p.id, p]));
  const resolvedWorkflows = workflowMap ?? (() => {
    const map = new Map();
    for (const page of pages) {
      walkFlowBlocks(page.blocks, block => {
        if (block.type === 'workflow' && block.id) map.set(block.id, { block, page });
      });
    }
    return map;
  })();

  const errors = [];
  for (const page of pages) {
    walkFlowBlocks(page.blocks, block => {
      if (block.type === 'text' && Object.hasOwn(block, 'links')) {
        if (!Array.isArray(block.links) || block.links.length < 1 || block.links.length > 4) {
          errors.push('Text block "' + (block.heading || '') + '" links must contain 1 to 4 entries.');
        } else {
          for (const link of block.links) {
            const target = resolvedPages.get(link?.page);
            if (!target || target.recordSource) {
              errors.push('Text link "' + (link?.label || '?') + '" must target a regular app page.');
            }
            if (!link?.label || !String(link.label).trim()) {
              errors.push('Text link on page "' + page.id + '" needs a button label.');
            }
          }
        }
      }
      if (block.type === 'operations-overview') {
        if (!Array.isArray(block.links) || block.links.length < 1 || block.links.length > 3) {
          errors.push('Operations overview "' + (block.heading || '') + '" requires 1 to 3 shortcut links.');
        } else {
          for (const link of block.links) {
            const target = resolvedPages.get(link?.page);
            if (!target || target.recordSource) {
              errors.push('Overview shortcut "' + (link?.label || '?') + '" must target a regular app page.');
            }
          }
        }
        for (const metric of block.metrics ?? []) {
          if (metric?.page) {
            const target = resolvedPages.get(metric.page);
            if (!target || target.recordSource) {
              errors.push('Overview metric "' + (metric.label || '?') + '" drill-down must target a regular app page.');
            }
          }
        }
      }
      if (block.type === 'workflow') {
        if (block.detailPage && resolvedPages.get(block.detailPage)?.recordSource !== block.id) {
          errors.push('Workflow "' + block.id + '" detailPage "' + block.detailPage + '" must have recordSource "' + block.id + '".');
        }
        if (block.intakePage) {
          if (!block.detailPage) {
            errors.push('Workflow "' + block.id + '" split intakePage requires a detailPage.');
          }
          const intake = resolvedPages.get(block.intakePage);
          let intakeCount = 0;
          if (intake) {
            walkFlowBlocks(intake.blocks, inner => {
              if (inner.type === 'workflow-intake' && inner.source === block.id) intakeCount++;
            });
          }
          if (!intake || intake.id === page.id || intake.recordSource || intakeCount !== 1) {
            errors.push('Workflow "' + block.id + '" intakePage "' + block.intakePage + '" must be another regular page with one matching workflow-intake block.');
          }
        }
        if (block.detailPage && !resolvedWorkflows.has(block.id)) {
          errors.push('Workflow "' + block.id + '" is missing from workflow index.');
        }
      }
    });
  }
  return errors;
}

export function collectPageFlow(app) {
  const rawPages = getBlueprintPages(app);
  const pageIds = new Set(rawPages.map(p => p.id));
  const workflowHostingPage = new Map();
  const wiredIntakePages = new Set();

  const pages = rawPages.map(p => {
    const types = [];
    walkFlowBlocks(p.blocks, block => {
      if (block.type && !types.includes(block.type)) types.push(block.type);
      if (block.type === 'workflow' && block.id) {
        workflowHostingPage.set(block.id, { pageId: p.id, block });
        if (block.intakePage) wiredIntakePages.add(block.intakePage + ':' + block.id);
      }
    });
    return {
      id: p.id,
      title: p.title || p.id,
      isDetail: Boolean(p.recordSource),
      recordSource: p.recordSource || null,
      blockCount: Array.isArray(p.blocks) ? p.blocks.length : 0,
      blockTypes: types,
      inNav: !p.recordSource
    };
  });

  const edgeKeys = new Set();
  const edges = [];
  const pushEdge = (fromPage, toPage, label, kind) => {
    if (!fromPage || !toPage) return;
    const key = fromPage + '->' + toPage + ':' + kind + ':' + label;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push({ fromPage, toPage, label, kind });
  };

  for (const p of rawPages) {
    walkFlowBlocks(p.blocks, block => {
      if (block.type === 'text') {
        for (const link of block.links ?? []) pushEdge(p.id, link.page, link.label || 'Open', 'link');
      }
      if (block.type === 'operations-overview') {
        for (const link of block.links ?? []) pushEdge(p.id, link.page, link.label || 'Open', 'shortcut');
        for (const metric of block.metrics ?? []) {
          if (metric?.page) pushEdge(p.id, metric.page, metric.label || 'Filter', 'metric');
        }
      }
      if (block.type === 'records' && block.detailPage) {
        pushEdge(p.id, block.detailPage, block.heading || 'Record detail', 'detail');
      }
      if (block.type === 'workflow') {
        if (block.detailPage) pushEdge(p.id, block.detailPage, block.heading || 'Record detail', 'detail');
        if (block.intakePage && block.detailPage) {
          pushEdge(block.intakePage, block.detailPage, 'Submit -> detail', 'intake');
        }
      }
      if (block.type === 'workflow-intake' && block.source) {
        if (!wiredIntakePages.has(p.id + ':' + block.source)) {
          const host = workflowHostingPage.get(block.source);
          if (host && host.pageId !== p.id) {
            pushEdge(p.id, host.pageId, 'Submit -> ' + (host.block.heading || block.source), 'intake');
          }
        }
      }
    });
  }

  const warnings = [];
  const incomingCount = new Map(pages.map(p => [p.id, 0]));
  for (const edge of edges) {
    if (!pageIds.has(edge.toPage)) {
      warnings.push('Page "' + edge.fromPage + '" links to missing page "' + edge.toPage + '".');
    } else {
      incomingCount.set(edge.toPage, (incomingCount.get(edge.toPage) || 0) + 1);
    }
  }
  for (const p of pages) {
    if (p.isDetail && (incomingCount.get(p.id) || 0) === 0) {
      warnings.push('Detail page "' + p.title + '" (' + p.id + ') has no incoming link from any queue, register, or workflow.');
    }
  }

  return {
    pages,
    navPages: pages.filter(p => p.inNav),
    detailPages: pages.filter(p => p.isDetail),
    edges,
    warnings
  };
}
