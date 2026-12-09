import { randomUUID } from 'node:crypto';
import { createActionConfirmations } from './action-confirmation.mjs';
import { canReadApp, canWriteApp, checkedActor, filterWorkflowRecords } from './access.mjs';
import { createServer } from 'node:http';
import { performance } from 'node:perf_hooks';
import { workflowReturnQuery } from './capabilities/workflow.mjs';
import { entityListReturnQuery } from './capabilities/entity-list.mjs';
import { serializeEntityCsv } from './entity-csv.mjs';
import { createBuiltinRegistry } from './capabilities/builtins.mjs';
import { CollectionLimitError, createFileStorage } from './storage.mjs';
import { appAction, appPages, docsPath, getStartedPath, pagePath, previewPath, remixStarterPath, studioPath, walkBlocks } from './application.mjs';
import { entityCollection } from './entities.mjs';
import { exportCatalog } from './catalog.mjs';
import { DefinitionLimitError, loadApps } from './definition.mjs';
import { createPresentation } from './presentation.mjs';
import { localize } from './localization.mjs';
import { createTheme } from './theme.mjs';
import { esc, index, page, render } from './render.mjs';
import { fingerprint } from './fingerprint.mjs';
import { actionFormLimit } from './form-limits.mjs';
import { blueprintDownload, blueprintPage, blueprintsPath, blueprintScript, blueprintScriptPath, matchBlueprintRoute } from './blueprints.mjs';
import { sampleRemixStarter } from './starter-templates.mjs';
import { getStartedPage, setupCopyPath, setupCopyScript, starterDownloadPath, welcomeBlueprint } from './get-started.mjs';
import { docsSchemaJson, docsSchemaPath, docsScript, docsScriptPath, renderDocPage, renderDocsIndex } from './docs-site.mjs';

const headers = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  'x-content-type-options': 'nosniff'
};
function respond(res, status, body, extra = {}) {
  if (res.headersSent || res.writableEnded) return;
  res.writeHead(status, { ...headers, ...extra }); res.end(body);
}
const problemTitles = new Map([
  [401, 'Sign-in required'], [403, 'Permission required'], [404, 'Not found'], [409, 'Something changed'],
  [413, 'Form too large'], [429, 'Workspace busy'], [500, 'Request could not be completed'],
  [504, 'Request timed out'], [507, 'Workspace limit reached']
]);
function sendProblem(res, status, message, extra, locale, recovery, reference) {
  if (res.headersSent || res.writableEnded) return;
  const active = locale ?? localize({});
  const title = problemTitles.get(status) ?? 'Request not accepted';
  const { href = '/', label = active.msg('chrome.allApps'), note, theme } = recovery ?? {};
  respond(res, status, page(title, '<section class="app-problem" aria-labelledby="problem-heading">' +
    '<p class="problem-code">HTTP ' + status + '</p><h1 id="problem-heading">' + esc(title) + '</h1><p>' + esc(message) + '</p>' +
    (note ? '<p>' + esc(note) + '</p>' : '') +
    (reference ? '<p>Support reference: <code>' + esc(reference) + '</code></p>' : '') + '<a href="' + esc(href) + '">' + esc(label) +
    '</a></section>', [], theme, active), extra);
}
function redirect(res, location, extra) {
  if (res.headersSent || res.writableEnded) return;
  res.writeHead(303, { ...headers, ...extra, location }); res.end();
}
function abortError(signal) {
  const reason = signal?.reason;
  const message = reason instanceof Error ? reason.message : String(reason || 'Operation aborted');
  const error = new Error(message, reason instanceof Error ? { cause: reason } : undefined);
  error.name = 'AbortError';
  return error;
}
function raceSignal(promise, signal) {
  if (signal?.aborted) {
    Promise.resolve(promise).catch(() => {});
    return Promise.reject(abortError(signal));
  }
  if (!signal) return Promise.resolve(promise);
  const work = Promise.resolve(promise);
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      work.catch(() => {});
      reject(abortError(signal));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    work.then(
      value => { signal.removeEventListener('abort', onAbort); resolve(value); },
      error => { signal.removeEventListener('abort', onAbort); reject(error); }
    );
  });
}
function validateTimeout(value, label) {
  if (value === Infinity) return value;
  if (!Number.isSafeInteger(value) || value < 50 || value > 300_000) {
    throw new RangeError(label + ' must be an integer from 50 to 300000');
  }
  return value;
}
function parsePublicOrigin(value) {
  if (value === undefined) return null;
  if (typeof value !== 'string' || !value.trim()) {
    throw new TypeError('publicOrigin must be a non-empty http:// or https:// origin string.');
  }
  let parsed;
  try { parsed = new URL(value.trim()); }
  catch { throw new TypeError('publicOrigin must be a valid URL origin.'); }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new TypeError('publicOrigin must use http:// or https://.');
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== '/') {
    throw new TypeError('publicOrigin must be an origin without path, query, fragment, or credentials.');
  }
  return Object.freeze({ origin: parsed.origin, host: parsed.host });
}
async function form(req, limit, signal) {
  if (signal?.aborted) throw abortError(signal);
  if (Number(req.headers['content-length']) > limit) return null;
  const onAbort = () => req.destroy(abortError(signal));
  signal?.addEventListener('abort', onAbort, { once: true });
  const chunks = [];
  let bytes = 0;
  try {
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      bytes += chunk.length;
      if (bytes > limit) return null;
      chunks.push(chunk);
    }
    return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
}
export function createAppServer(options) {
  const server = createServer();
  server.on('request', attachAppRuntime(server, options));
  return server;
}

export function attachAppRuntime(server, { directory, dataDirectory, registry = createBuiltinRegistry(), assets = new Map(), workflow = {}, theme, renderers, storage = createFileStorage(dataDirectory),
  registryForApp = () => registry, appThemes = {}, getDefinitions = () => loadApps(directory, registry, { registryForApp }),
  previewReview, reviewPath = previewPath, appPrefix = '', publicOrigin, studioRoutes, mountStudio, sharedBlueprints = [],
  authenticate, requireIdentity = false, maxRequests = Infinity, requestTimeoutMs = Infinity, workerTimeoutMs = Infinity, writeAudit, onDiagnostic }) {
  requestTimeoutMs = validateTimeout(requestTimeoutMs, 'requestTimeoutMs');
  workerTimeoutMs = validateTimeout(workerTimeoutMs, 'workerTimeoutMs');
  const normalizedPublicOrigin = parsePublicOrigin(publicOrigin);
  if (onDiagnostic !== undefined && typeof onDiagnostic !== 'function') throw new TypeError('onDiagnostic must be a function');
  const report = event => {
    try { Promise.resolve(onDiagnostic(Object.freeze(event))).catch(() => {}); }
    catch { /* An optional observer must not change runtime behavior. */ }
  };
  const definitionsFor = async (source, correlationId = null) => {
    try {
      const result = await getDefinitions();
      if (onDiagnostic && result.errors?.length) {
        report({ type: 'definitions.skipped', source, count: result.errors.length, ...(correlationId ? { correlationId } : {}) });
      }
      return result;
    } catch (error) {
      if (onDiagnostic) report({ type: 'definitions.unavailable', source,
        failure: error instanceof DefinitionLimitError ? 'capacity' : 'load', ...(correlationId ? { correlationId } : {}) });
      throw error;
    }
  };
  const activeTheme = createTheme(theme, registry);
  if (!appThemes || typeof appThemes !== 'object' || Array.isArray(appThemes)) throw new TypeError('appThemes must be an object keyed by app ID.');
  const themesByApp = new Map(Object.entries(appThemes).map(([id, spec]) => [id, createTheme(spec, registryForApp(id))]));
  const presentation = createPresentation(renderers);
  const now = workflow.now ?? Date.now;
  const deliverReceipt = workflow.deliverReceipt ?? ((_receipt, persist) => persist());
  const appHeaders = previewReview ? {
    'content-security-policy': headers['content-security-policy'].replace("frame-ancestors 'none'", "frame-ancestors 'self'")
  } : assets.size ? {
    'content-security-policy': headers['content-security-policy'].replace("style-src 'unsafe-inline'", "style-src 'self' 'unsafe-inline'") + "; script-src 'self'"
  } : {};
  const sharedDefinitions = new Map(sharedBlueprints.map(app => [app.id, fingerprint(app)]));
  const shared = app => sharedDefinitions.has(app.id) && sharedDefinitions.get(app.id) === fingerprint(app);
  const scriptHeaders = { 'content-security-policy': headers['content-security-policy'] + "; script-src 'self'" };
  const studioEditorHeaders = { 'content-security-policy': scriptHeaders['content-security-policy'] + "; connect-src 'self'" };
  const showcaseStudio = mountStudio?.(server);
  const confirmations = createActionConfirmations();
  let pending = 0;
  const handleRequest = async (req, res) => {
    let observedApp, observedAction, safeGet, actionReturn, checkChange;
    const rawCorrelation = req.headers['x-correlation-id'];
    const correlationId = typeof rawCorrelation === 'string' && /^[a-zA-Z0-9._-]{4,64}$/.test(rawCorrelation.trim())
      ? rawCorrelation.trim()
      : randomUUID();
    res.setHeader('x-correlation-id', correlationId);
    const problem = (res, status, message, recovery) => sendProblem(
      res, status, message, previewReview ? appHeaders : {}, undefined, recovery, status >= 500 ? correlationId : undefined
    );
    if (onDiagnostic) {
      const started = performance.now();
      res.once('close', () => report({
        type: 'http.request', correlationId, method: ['GET', 'POST'].includes(req.method) ? req.method : 'OTHER',
        status: res.writableFinished ? res.statusCode : null, elapsedMs: performance.now() - started,
        app: observedApp ?? null, action: observedAction ?? null
      }));
    }
    if (pending >= maxRequests) return problem(res, 429, 'This workspace is busy. Try again.');
    pending++;
    const controller = new AbortController();
    let timedOut = false;
    let timeoutHandle;
    const onClientClose = () => {
      if (!res.writableFinished && !controller.signal.aborted) {
        controller.abort(new Error('client-disconnected'));
      }
    };
    res.once('close', onClientClose);
    if (requestTimeoutMs !== Infinity) {
      timeoutHandle = setTimeout(() => {
        timedOut = true;
        controller.abort(new Error('request-timeout'));
        if (onDiagnostic) report({
          type: 'http.timeout', correlationId, timeoutMs: requestTimeoutMs,
          app: observedApp ?? null, action: observedAction ?? null
        });
        if (!res.headersSent) problem(res, 504, 'This request exceeded the workspace execution limit.', actionReturn ?? safeGet);
        else if (!res.writableEnded) res.end();
      }, requestTimeoutMs);
      timeoutHandle.unref?.();
    }
    try {
      const host = req.headers.host;
      const port = server.address()?.port;
      const allowedHosts = new Map([
        ['127.0.0.1:' + port, 'http://127.0.0.1:' + port],
        ['localhost:' + port, 'http://localhost:' + port]
      ]);
      if (normalizedPublicOrigin) {
        allowedHosts.set(normalizedPublicOrigin.host, normalizedPublicOrigin.origin);
      }
      const expectedOrigin = allowedHosts.get(host);
      if (!expectedOrigin) {
        return problem(res, 400, normalizedPublicOrigin ? 'Use the configured server URL.' : 'Use the local server URL.');
      }
      if (req.method !== 'GET' && req.method !== 'POST') {
        res.setHeader('allow', 'GET, POST');
        return problem(res, 405, 'Method not supported.');
      }
      const url = new URL(req.url, expectedOrigin);
      if (url.origin !== expectedOrigin) return problem(res, 400, 'Invalid request URL.');
      const isAsset = req.method === 'GET' && assets.has(url.pathname);
      const actor = authenticate && (!isAsset || requireIdentity)
        ? checkedActor(await raceSignal(authenticate(req, { signal: controller.signal }), controller.signal))
        : null;
      if (requireIdentity && !actor) return problem(res, 401, 'Sign in to this workspace.');
      if (isAsset) {
        const type = url.pathname.endsWith('.css') ? 'text/css' : 'text/javascript';
        return respond(res, 200, assets.get(url.pathname), { 'content-type': type + '; charset=utf-8' });
      }
      if (req.method === 'GET') {
        if (url.pathname === getStartedPath) {
          return respond(res, 200, getStartedPage(url.searchParams.get('path'), Boolean(studioRoutes || showcaseStudio)), scriptHeaders);
        }
        if (url.pathname === starterDownloadPath) {
          const result = blueprintDownload(welcomeBlueprint);
          return respond(res, result.status, result.body, result.headers);
        }
        if (url.pathname === setupCopyPath) {
          return respond(res, 200, setupCopyScript, { 'content-type': 'text/javascript; charset=utf-8' });
        }
        if (url.pathname === docsPath || url.pathname === docsPath + '/') {
          return respond(res, 200, renderDocsIndex({ studioHref: showcaseStudio ? studioPath : undefined }), scriptHeaders);
        }
        if (url.pathname === docsScriptPath) {
          return respond(res, 200, docsScript, { 'content-type': 'text/javascript; charset=utf-8' });
        }
        if (url.pathname === docsSchemaPath) {
          return respond(res, 200, docsSchemaJson, { 'content-type': 'application/json; charset=utf-8' });
        }
        if (url.pathname.startsWith(docsPath + '/')) {
          const slug = url.pathname.slice(docsPath.length + 1).replace(/\/+$/, '');
          const html = /^[a-z0-9-]+$/.test(slug)
            ? renderDocPage(slug, { studioHref: showcaseStudio ? studioPath : undefined })
            : null;
          if (html) return respond(res, 200, html, scriptHeaders);
          return problem(res, 404, 'Documentation page not found.', { href: docsPath, label: 'All documentation' });
        }
      }
      if (req.method === 'GET' && url.pathname === blueprintScriptPath && (studioRoutes || showcaseStudio || sharedDefinitions.size)) {
        return respond(res, 200, blueprintScript, { 'content-type': 'text/javascript; charset=utf-8' });
      }
      if (req.method === 'GET' && previewReview && url.pathname === reviewPath) {
        const preview = previewReview(url.searchParams.get('device'), actor);
        if (!preview) return problem(res, 404, 'Create or import a draft first.');
        return respond(res, 200, preview, {
          'content-security-policy': headers['content-security-policy'] + "; frame-src 'self'"
        });
      }
      const draftRoute = appPrefix && url.pathname.startsWith(appPrefix + '/');
      if (!draftRoute && (url.pathname === studioPath || url.pathname.startsWith(studioPath + '/'))) {
        if (showcaseStudio) return await showcaseStudio(req, res);
        if (studioRoutes) {
          const result = await studioRoutes(req, url);
          const responseHeaders = result.autosave ? studioEditorHeaders : result.allowScript ? scriptHeaders : result.headers;
          return respond(res, result.status, result.body, responseHeaders);
        }
      }
      if (req.method === 'GET' && url.pathname === '/__sintheto/catalog') {
        return respond(res, 200, JSON.stringify(exportCatalog(registry)), { 'content-type': 'application/json; charset=utf-8' });
      }
      if (appPrefix && !draftRoute) return problem(res, 404, 'Page not found.');
      const segments = url.pathname.slice(appPrefix.length).split('/').filter(Boolean);
      const definitions = await raceSignal(definitionsFor('request', correlationId), controller.signal);
      if (req.method === 'GET' && !segments.length) {
        const visible = new Map([...definitions.apps].filter(([, app]) => canReadApp(app, actor)));
        const blueprints = new Map([...visible.values()].filter(shared).map(app => [app.id, blueprintsPath + '/' + app.id]));
        return respond(res, 200, index({ ...definitions, apps: visible, blueprints, appThemes, studioHref: showcaseStudio ? studioPath : undefined }));
      }
      if (url.pathname.startsWith(blueprintsPath + '/')) {
        const match = req.method === 'GET' && matchBlueprintRoute(url.pathname, blueprintsPath);
        const app = match && definitions.apps.get(match.id);
        if (!app || !canReadApp(app, actor) || !shared(app)) return problem(res, 404, 'Blueprint not found.');
        const starter = showcaseStudio && sampleRemixStarter(app.id);
        const result = match.download ? blueprintDownload(app) : blueprintPage(app, registryForApp(app.id), {
          href: url.pathname, back: '/#apps', backLabel: 'All apps', open: '/' + app.id,
          remix: starter ? remixStarterPath(starter) : undefined
        });
        return respond(res, result.status, result.body, match.download ? result.headers : scriptHeaders);
      }
      const [appId, blockId, ...actionSegments] = segments;
      const app = definitions.apps.get(appId);
      if (!app) return problem(res, 404, 'App not found.');
      observedApp = app.id;
      const appRegistry = registryForApp(appId);
      if (app.access && !actor) return problem(res, 401, 'Sign in with an authorized account. In Studio, choose a simulated identity before opening this preview.');
      if (!canReadApp(app, actor)) return problem(res, 403, 'This account cannot open the app.');
      const pageTheme = themesByApp.get(appId) ?? activeTheme;
      const returnTo = (id = 'home', search = '', label = 'Back to the app') =>
        ({ href: pagePath(appId, id, undefined, appPrefix) + search, label, theme: pageTheme });
      safeGet = returnTo();
      if (req.method === 'POST' && !canWriteApp(app, actor)) return problem(res, 403, 'This account cannot change the app.', safeGet);
      const entities = entityCollection(app);
      const assertEntity = entityId => {
        if (!entities.has(entityId)) throw new Error('Unknown entity collection: ' + entityId);
      };
      const entityCache = new Map();
      const entityAccess = {
        entities, actor, preview: Boolean(previewReview), appPrefix,
        readEntity: entityId => {
          assertEntity(entityId);
          if (!entityCache.has(entityId)) entityCache.set(entityId, storage.read('entity', appId, entityId));
          return entityCache.get(entityId);
        }
      };
      const workflowCache = new Map();
      const readRecords = collection => {
        if (!workflowCache.has(collection)) {
          const block = appAction(app, appRegistry, collection)?.block;
          workflowCache.set(collection, filterWorkflowRecords(block?.type === 'workflow' ? block : undefined,
            storage.read('workflow', appId, collection), actor));
        }
        return workflowCache.get(collection);
      };
      const renderPage = (status, page, record, formIssue) => {
        const locale = localize(app, req.headers['accept-language']);
        const languageHeaders = { ...appHeaders, 'content-language': locale.lang, vary: 'Accept-Language' };
        const confirmation = req.method === 'GET' && status === 200 ? confirmations.take({
          cookie: req.headers.cookie, url: url.pathname + url.search, actor,
          canSee: (block, id) => readRecords(block).some(row => row.id === id)
        }) : undefined;
        const context = { ...entityAccess, query: url.searchParams, formIssue, confirmation, renderedAt: now() };
        return respond(res, status, render(app, page, appRegistry, readRecords, record, context, pageTheme, locale, presentation), languageHeaders);
      };
      if (req.method === 'GET') {
        if (actionSegments.length === 1 && actionSegments[0] === 'export.csv') {
          const match = appAction(app, appRegistry, blockId);
          if (!match || match.block.type !== 'entity-list' || !match.block.portability) return problem(res, 404, 'Page not found.', safeGet);
          const csv = serializeEntityCsv(entities.get(match.block.entity), entityAccess.readEntity(match.block.entity), {
            includeArchived: Boolean(match.block.lifecycle && url.searchParams.get('includeArchived') === '1'),
            includeComputed: url.searchParams.get('includeComputed') === '1'
          });
          return respond(res, 200, csv, {
            'content-type': 'text/csv; charset=utf-8',
            'content-disposition': 'attachment; filename="' + match.block.entity + '.csv"'
          });
        }
        const page = appPages(app).find(candidate => candidate.id === (blockId ?? 'home'));
        if (!page) return problem(res, 404, 'Page not found.', safeGet);
        const [recordId] = actionSegments;
        if (page.recordSource) {
          const source = appAction(app, appRegistry, page.recordSource)?.page;
          // Give unavailable and unauthorized records the same safe return.
          if (source && !source.recordSource) safeGet = returnTo(source.id, '', 'Open the queue');
          if (actionSegments.length !== 1) return problem(res, 404, 'Record not found.', safeGet);
          const record = readRecords(page.recordSource).find(item => item.id === recordId);
          if (!record) return problem(res, 404, 'Record not found.', safeGet);
          return renderPage(200, page, record);
        }
        if (actionSegments.length !== 0) return problem(res, 404, 'Page not found.', safeGet);
        safeGet = returnTo(page.id, '', 'Reopen the page');
        return renderPage(200, page);
      }
      const match = appAction(app, appRegistry, blockId);
      if (!match) return problem(res, 404, 'Route not found.', safeGet);
      const { block, capability: { action }, page } = match;
      const intakePage = block.type === 'workflow' && !actionSegments.length && block.intakePage ?
        appPages(app).find(candidate => candidate.id === block.intakePage) : undefined;
      observedAction = block.id;
      if (req.headers.origin !== expectedOrigin) return problem(res, 403, 'Submit from the app page.', safeGet);
      const search = block.type === 'entity-list' ? entityListReturnQuery(block, url.searchParams)
        : block.type === 'workflow' ? workflowReturnQuery(block, url.searchParams, actionSegments.length > 0) : '';
      const returnPage = intakePage ?? page;
      actionReturn = returnPage.recordSource ? safeGet : returnTo(returnPage.id, intakePage ? '' : search, 'Return to the page');
      if (req.headers['content-type']?.split(';')[0].trim() !== 'application/x-www-form-urlencoded') {
        return problem(res, 415, 'Only form submissions are supported.', actionReturn);
      }
      const limit = actionFormLimit(block, actionSegments, entityAccess.entities);
      const data = await form(req, limit, controller.signal);
      if (!data) {
        res.setHeader('connection', 'close');
        return problem(res, 413, 'This form exceeds the ' + limit + ' byte submission limit. Return to the form and shorten long text or remove repeated fields, then try again.', actionReturn);
      }
      if (previewReview && definitions !== await raceSignal(definitionsFor('request'), controller.signal)) {
        return problem(res, 409, 'The active draft changed. Open the preview again.', { ...actionReturn, href: reviewPath, label: 'Reopen the preview' });
      }
      // Split intake cannot confirm a save; if persistence throws, go to the
      // source queue instead. Do not send another POST or assert it failed.
      checkChange = intakePage ? returnTo(page.id, '', 'Open the queue') : actionReturn;
      const result = await raceSignal(action(block, {
        now,
        signal: controller.signal,
        segments: actionSegments,
        data,
        query: url.searchParams,
        ...entityAccess,
        saveEntity: (entityId, rows) => { assertEntity(entityId); storage.save('entity', appId, entityId, rows); },
        readRecords: () => storage.read('workflow', appId, blockId),
        saveRecords: rows => storage.save('workflow', appId, blockId, rows)
      }), controller.signal);
      if (result?.status) {
        if (onDiagnostic && block.type === 'workflow') report({
          type: 'workflow.rejected', correlationId, app: app.id, action: block.id, status: result.status
        });
        if (block.type === 'workflow' && [409, 422].includes(result.status)) {
          return renderPage(result.status, intakePage ?? page, undefined, { blockId, recordId: actionSegments[0], data, error: result });
        }
        if (block.type === 'entity-list' && (
          ['entity-revision-conflict', 'entity-import-preview', 'entity-import-error', 'entity-import-stale'].includes(result.code) ||
          (actionSegments.length === 2 && ['archive', 'restore'].includes(actionSegments[1]) && [409, 422].includes(result.status))
        )) {
          return renderPage(result.status, page, undefined, { blockId, recordId: actionSegments[0] === 'import' ? undefined : actionSegments[0], error: result });
        }
        const locale = localize(app, req.headers['accept-language']);
        return sendProblem(res, result.status, locale.error(result), { ...(previewReview ? appHeaders : {}), 'content-language': locale.lang, vary: 'Accept-Language' }, locale, actionReturn);
      }
      if (writeAudit) {
        try {
          await raceSignal(writeAudit({
            type: 'action.completed', correlationId, at: new Date(now()).toISOString(), actor: actor?.id ?? null,
            app: app.id, action: block.id, release: definitions.releaseId ?? null, definition: fingerprint(app)
          }), controller.signal);
        } catch (auditError) {
          if (timedOut || (controller.signal.aborted && auditError?.name === 'AbortError')) throw auditError;
          console.error('Sintheto: could not write action audit event.');
        }
      }
      const anchor = result?.focus ? '#' + encodeURIComponent(result.focus) : '';
      const location = intakePage && result?.createdRecord ?
        pagePath(appId, block.detailPage, result.createdRecord, appPrefix) + '#main-content' :
        pagePath(appId, page.id, undefined, appPrefix) + search + anchor;
      const cookie = block.type === 'workflow' && confirmations.issue({
        location, actor, blockId: block.id, outcome: result?.confirmation, secure: Boolean(req.socket.encrypted)
      });
      return redirect(res, location, { ...(previewReview ? appHeaders : {}), ...(cookie ? { 'set-cookie': cookie } : {}) });
    } catch (error) {
      if (timedOut || (controller.signal.aborted && error?.name === 'AbortError')) {
        if (timedOut && !res.headersSent) {
          problem(res, 504, 'This request exceeded the workspace execution limit.', actionReturn ?? safeGet);
        }
        return;
      }
      if ((error instanceof CollectionLimitError || error instanceof DefinitionLimitError) && !res.headersSent) {
        return problem(res, 507, error.message, actionReturn ?? safeGet);
      }
      console.error('Sintheto:', onDiagnostic ? 'Request failed.' : error.message);
      if (!res.headersSent) problem(res, 500, checkChange ? 'Sintheto could not confirm this change.' :
        'Sintheto could not load the requested information.', checkChange ? {
        ...checkChange, note: 'Check whether your change was saved before submitting again.'
      } : actionReturn ?? safeGet);
      else if (!res.writableEnded) res.end();
    } finally {
      clearTimeout(timeoutHandle);
      res.off('close', onClientClose);
      pending--;
    }
  };
  let interval;
  let scanning = false;
  let stopped = false;
  let workerAbort = new AbortController();
  let activeWorkerController = null;
  async function work() {
    if (stopped || scanning) return;
    scanning = true;
    let observedApp, observedAction;
    try {
      const { apps } = await definitionsFor('worker');
      if (stopped) return;
      const time = now();
      for (const app of apps.values()) {
        const appRegistry = registryForApp(app.id);
        const entityCache = new Map();
        const readEntity = entityId => {
          if (!entityCache.has(entityId)) entityCache.set(entityId, storage.read('entity', app.id, entityId));
          return entityCache.get(entityId);
        };
        for (const page of appPages(app)) {
          for (const { block, capability } of walkBlocks(page.blocks, appRegistry)) {
            if (!capability.tick) continue;
            if (stopped) return;
            observedApp = app.id;
            observedAction = block.id;
            const tickController = new AbortController();
            let tickTimer;
            let tickTimedOut = false;
            activeWorkerController = tickController;
            const onServerAbort = () => tickController.abort(abortError({ reason: new Error('worker-stopped') }));
            workerAbort.signal.addEventListener('abort', onServerAbort, { once: true });
            if (workerTimeoutMs !== Infinity) {
              tickTimer = setTimeout(() => {
                tickTimedOut = true;
                tickController.abort(new Error('worker-timeout'));
              }, workerTimeoutMs);
              tickTimer.unref?.();
            }
            try {
              const tickResult = capability.tick(block, {
                now: time, signal: tickController.signal, readEntity,
                readRecords: () => storage.read('workflow', app.id, block.id),
                saveRecords: rows => storage.save('workflow', app.id, block.id, rows),
                writeReceipt: receipt => {
                  try { return deliverReceipt(receipt, () => storage.writeReceipt(app.id, block.id, receipt)); }
                  catch (error) {
                    if (onDiagnostic) report({ type: 'workflow.receipt-failed', app: app.id, action: block.id });
                    throw error;
                  }
                }
              });
              if (tickResult && typeof tickResult.then === 'function') {
                await raceSignal(tickResult, tickController.signal);
              }
            } catch (error) {
              if (tickTimedOut && !stopped) {
                if (onDiagnostic) report({ type: 'workflow.worker-failed', app: observedApp, action: observedAction, failure: 'timeout' });
              } else if (stopped && tickController.signal.aborted) {
                return;
              } else {
                throw error;
              }
            } finally {
              clearTimeout(tickTimer);
              workerAbort.signal.removeEventListener('abort', onServerAbort);
              if (activeWorkerController === tickController) activeWorkerController = null;
            }
          }
        }
      }
    } catch (error) {
      if (onDiagnostic && observedAction) report({ type: 'workflow.worker-failed', app: observedApp, action: observedAction });
      if (!(error instanceof DefinitionLimitError)) console.error('Sintheto workflow worker:', onDiagnostic ? 'Scan failed.' : error.message);
    } finally { scanning = false; }
  }
  server.on('listening', () => {
    stopped = false;
    workerAbort = new AbortController();
    interval = setInterval(work, workflow.pollMs ?? 500);
    interval.unref();
    work();
  });
  server.on('close', () => {
    stopped = true;
    clearInterval(interval);
    workerAbort.abort(new Error('worker-stopped'));
    activeWorkerController?.abort(new Error('worker-stopped'));
  });
  return handleRequest;
}
