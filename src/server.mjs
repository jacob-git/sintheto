import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { loadApps } from './definition.mjs';
import { esc, index, page, render } from './render.mjs';

const headers = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  'x-content-type-options': 'nosniff'
};
function respond(res, status, body) {
  res.writeHead(status, headers); res.end(body);
}
function problem(res, status, message) {
  respond(res, status, page(String(status), '<h1>' + status + '</h1><p>' + esc(message) + '</p><a href="/">All apps</a>'));
}
function redirect(res, app) {
  res.writeHead(303, { ...headers, location: '/' + app }); res.end();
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
  const file = (app, workflow) => join(directory, app + '.' + workflow + '.json');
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
export function createAppServer({ directory, dataDirectory }) {
  const store = collectionStore(dataDirectory);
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
      const segments = url.pathname.split('/').filter(Boolean);
      const definitions = await loadApps(directory);
      if (req.method === 'GET' && !segments.length) return respond(res, 200, index(definitions));
      const [appId, workflowId, recordId] = segments;
      const app = definitions.apps.get(appId);
      if (!app) return problem(res, 404, 'App not found.');
      if (req.method === 'GET' && segments.length === 1) {
        return respond(res, 200, render(app, id => store.read(appId, id)));
      }
      const workflow = app.blocks.find(x => x.type === 'workflow' && x.id === workflowId);
      if (req.method !== 'POST' || !workflow || segments.length > 3) return problem(res, 404, 'Route not found.');
      if (req.headers.origin !== 'http://' + host) return problem(res, 403, 'Submit from the app page.');
      if (req.headers['content-type']?.split(';')[0].trim() !== 'application/x-www-form-urlencoded') {
        return problem(res, 415, 'Only form submissions are supported.');
      }
      const data = await form(req);
      if (!data) return problem(res, 413, 'Form is too large.');
      // From read through save there is no await: one server process serializes these mutations.
      const rows = store.read(appId, workflowId);
      if (!recordId) {
        const value = data.get('text')?.trim();
        if (!value || value.length > 200) return problem(res, 422, 'Enter 1 to 200 characters.');
        if (rows.length >= 1000) return problem(res, 409, 'This local demo supports 1,000 records per workflow.');
        rows.push({ id: randomUUID(), text: value, state: workflow.initial });
      } else {
        const row = rows.find(record => record.id === recordId);
        if (!row) return problem(res, 404, 'Record not found.');
        const current = workflow.states.find(state => state.id === row.state);
        const next = data.get('next');
        if (data.get('current') !== row.state || !current?.next?.includes(next)) {
          return problem(res, 409, 'This transition is no longer available. Reload the app.');
        }
        row.state = next;
      }
      store.save(appId, workflowId, rows);
      return redirect(res, appId);
    } catch (error) {
      console.error('Sintheto:', error.message);
      if (!res.headersSent) problem(res, 500, 'Sintheto could not complete this request.');
      else res.end();
    }
  });
  return server;
}
