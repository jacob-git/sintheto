import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { createBuiltinRegistry } from './capabilities/builtins.mjs';
import { id } from './validation.mjs';
import { createReceiptWriter } from './receipts.mjs';
import { appAction, appPages, pagePath, walkBlocks } from './application.mjs';
import { entityCollection } from './entities.mjs';
import { loadApps } from './definition.mjs';
import { esc, index, page, render } from './render.mjs';

const headers = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  'x-content-type-options': 'nosniff'
};
function respond(res, status, body, extra = {}) {
  res.writeHead(status, { ...headers, ...extra }); res.end(body);
}
function problem(res, status, message) {
  respond(res, status, page(String(status), '<h1>' + status + '</h1><p>' + esc(message) + '</p><a href="/">All apps</a>'));
}
function redirect(res, location) {
  res.writeHead(303, { ...headers, location }); res.end();
}
async function form(req) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > 4096) return null;
    chunks.push(chunk);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}
function collectionStore(directory) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const file = (app, collection) => {
    id(app, 'app storage id'); id(collection, 'collection storage id');
    return join(directory, app + '.' + collection + '.json');
  };
  return {
    read(app, workflow) {
      try { return JSON.parse(readFileSync(file(app, workflow), 'utf8')); }
      catch (error) { if (error.code === 'ENOENT') return []; throw error; }
    },
    save(app, workflow, rows) {
      const filePath = file(app, workflow);
      const tmp = filePath + '.tmp';
      writeFileSync(tmp, JSON.stringify(rows) + '\n', { mode: 0o600 });
      renameSync(tmp, filePath);
    }
  };
}
export function createAppServer({ directory, dataDirectory, registry = createBuiltinRegistry(), assets = new Map(), workflow = {} }) {
  const store = collectionStore(dataDirectory);
  const now = workflow.now ?? Date.now;
  const publishReceipt = createReceiptWriter(join(dataDirectory, 'receipts'));
  const deliverReceipt = workflow.deliverReceipt ?? ((_receipt, persist) => persist());
  const entityStore = collectionStore(join(dataDirectory, 'entities'));
  const appHeaders = assets.size ? {
    'content-security-policy': headers['content-security-policy'] + "; script-src 'self'"
  } : {};
  const server = createServer(async (req, res) => {
    try {
      const host = req.headers.host;
      const port = server.address()?.port;
      if (![('127.0.0.1:' + port), ('localhost:' + port)].includes(host)) {
        return problem(res, 400, 'Use the local server URL.');
      }
      if (req.method !== 'GET' && req.method !== 'POST') {
        res.setHeader('allow', 'GET, POST');
        return problem(res, 405, 'Method not supported.');
      }
      const url = new URL(req.url, 'http://' + host);
      if (url.origin !== 'http://' + host) return problem(res, 400, 'Invalid request URL.');
      if (req.method === 'GET' && assets.has(url.pathname)) {
        return respond(res, 200, assets.get(url.pathname), { 'content-type': 'text/javascript; charset=utf-8' });
      }
      const segments = url.pathname.split('/').filter(Boolean);
      const definitions = await loadApps(directory, registry);
      if (req.method === 'GET' && !segments.length) return respond(res, 200, index(definitions));
      const [appId, blockId, ...actionSegments] = segments;
      const app = definitions.apps.get(appId);
      if (!app) return problem(res, 404, 'App not found.');
      const entities = entityCollection(app);
      const assertEntity = entityId => {
        if (!entities.has(entityId)) throw new Error('Unknown entity collection: ' + entityId);
      };
      const entityCache = new Map();
      const entityAccess = {
        entities,
        readEntity: entityId => {
          assertEntity(entityId);
          if (!entityCache.has(entityId)) entityCache.set(entityId, entityStore.read(appId, entityId));
          return entityCache.get(entityId);
        }
      };
      if (req.method === 'GET') {
        const page = appPages(app).find(candidate => candidate.id === (blockId ?? 'home'));
        if (!page) return problem(res, 404, 'Page not found.');
        const readRecords = collection => store.read(appId, collection);
        const [recordId] = actionSegments;
        if (page.recordSource) {
          if (actionSegments.length !== 1) return problem(res, 404, 'Record not found.');
          const record = readRecords(page.recordSource).find(item => item.id === recordId);
          if (!record) return problem(res, 404, 'Record not found.');
          return respond(res, 200, render(app, page, registry, readRecords, record, { ...entityAccess, query: url.searchParams }), appHeaders);
        }
        if (actionSegments.length !== 0) return problem(res, 404, 'Page not found.');
        return respond(res, 200, render(app, page, registry, readRecords, undefined, { ...entityAccess, query: url.searchParams }), appHeaders);
      }
      const match = appAction(app, registry, blockId);
      if (!match) return problem(res, 404, 'Route not found.');
      const { block, capability: { action }, page } = match;
      if (req.headers.origin !== 'http://' + host) return problem(res, 403, 'Submit from the app page.');
      if (req.headers['content-type']?.split(';')[0].trim() !== 'application/x-www-form-urlencoded') {
        return problem(res, 415, 'Only form submissions are supported.');
      }
      const data = await form(req);
      if (!data) return problem(res, 413, 'Form is too large.');
      const error = await action(block, {
        now,
        segments: actionSegments,
        data,
        ...entityAccess,
        saveEntity: (entityId, rows) => { assertEntity(entityId); entityStore.save(appId, entityId, rows); },
        readRecords: () => store.read(appId, blockId),
        saveRecords: rows => store.save(appId, blockId, rows)
      });
      if (error) return problem(res, error.status, error.message);
      return redirect(res, pagePath(appId, page.id));
    } catch (error) {
      console.error('Sintheto:', error.message);
      if (!res.headersSent) problem(res, 500, 'Sintheto could not complete this request.');
      else res.end();
    }
  });
  let interval;
  let scanning = false;
  let stopped = false;
  async function work() {
    if (stopped || scanning) return;
    scanning = true;
    try {
      const { apps } = await loadApps(directory, registry);
      if (stopped) return;
      const time = now();
      for (const app of apps.values()) {
        for (const page of appPages(app)) {
          for (const { block, capability } of walkBlocks(page.blocks, registry)) {
            if (!capability.tick) continue;
            capability.tick(block, {
              now: time,
              readRecords: () => store.read(app.id, block.id),
              saveRecords: rows => store.save(app.id, block.id, rows),
              writeReceipt: receipt => deliverReceipt(receipt, () => publishReceipt(app.id, block.id, receipt))
            });
          }
        }
      }
    } catch (error) {
      console.error('Sintheto workflow worker:', error.message);
    } finally { scanning = false; }
  }
  server.on('listening', () => {
    stopped = false;
    interval = setInterval(work, workflow.pollMs ?? 500);
    interval.unref();
    work();
  });
  server.on('close', () => {
    stopped = true;
    clearInterval(interval);
  });
  return server;
}
