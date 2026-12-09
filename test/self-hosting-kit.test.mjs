import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createAppServer, createBuiltinRegistry } from '../src/index.mjs';

const blueprint = {
  version: 1,
  id: 'ops-desk',
  title: 'Ops Desk',
  blocks: [
    {
      type: 'workflow',
      id: 'requests',
      heading: 'Requests',
      fieldLabel: 'Request',
      initial: 'new',
      states: [
        { id: 'new', label: 'New', next: ['done'] },
        { id: 'done', label: 'Done' }
      ]
    }
  ]
};

function sendRawHttp({ port, method = 'GET', path = '/', headers = {}, body = '' }) {
  return new Promise((resolveResponse, rejectResponse) => {
    const req = httpRequest({ hostname: '127.0.0.1', port, method, path, headers }, res => {
      let chunks = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { chunks += chunk; });
      res.on('end', () => resolveResponse({ status: res.statusCode, body: chunks }));
    });
    req.once('error', rejectResponse);
    if (body) req.write(body);
    req.end();
  });
}

test('createAppServer validates publicOrigin and enforces proxy Host and Origin checks alongside loopback', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-public-origin-'));
  const appsDir = join(root, 'apps');
  const dataDir = join(root, 'records');
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(appsDir);
  await mkdir(dataDir);
  await writeFile(join(appsDir, 'ops-desk.json'), JSON.stringify(blueprint));

  const registry = createBuiltinRegistry();
  for (const invalid of ['', 'ftp://ops.example.com', 'https://ops.example.com/subpath', 'https://user@ops.example.com', 'https://ops.example.com?a=1']) {
    assert.throws(() => createAppServer({
      directory: appsDir, dataDirectory: dataDir, registry, publicOrigin: invalid
    }), TypeError);
  }

  const server = createAppServer({
    directory: appsDir,
    dataDirectory: dataDir,
    registry,
    publicOrigin: 'https://ops.example.com'
  });
  await once(server.listen(0, '127.0.0.1'), 'listening');
  t.after(() => new Promise(done => { server.close(done); server.closeAllConnections(); }));
  const port = server.address().port;
  const base = 'http://127.0.0.1:' + port;

  // Spoofed Host header is rejected with 400.
  const spoofedHost = await sendRawHttp({ port, path: '/ops-desk', headers: { host: 'evil.example' } });
  assert.equal(spoofedHost.status, 400);

  // Reverse-proxied Host matches publicOrigin.
  const okGet = await sendRawHttp({ port, path: '/ops-desk', headers: { host: 'ops.example.com' } });
  assert.equal(okGet.status, 200);
  assert.match(okGet.body, /Ops Desk/);

  // Wrong Origin on POST is rejected with 403 even when Host matches.
  const wrongSchemePost = await sendRawHttp({
    port,
    method: 'POST',
    path: '/ops-desk/requests',
    headers: {
      host: 'ops.example.com',
      origin: 'http://ops.example.com',
      'content-type': 'application/x-www-form-urlencoded',
      'content-length': Buffer.byteLength('text=Should+fail')
    },
    body: 'text=Should+fail'
  });
  assert.equal(wrongSchemePost.status, 403);

  // Valid HTTPS publicOrigin POST succeeds.
  const okPost = await sendRawHttp({
    port,
    method: 'POST',
    path: '/ops-desk/requests',
    headers: {
      host: 'ops.example.com',
      origin: 'https://ops.example.com',
      'content-type': 'application/x-www-form-urlencoded',
      'content-length': Buffer.byteLength('text=Replace+router')
    },
    body: 'text=Replace+router'
  });
  assert.equal(okPost.status, 303);

  // Loopback continues to work for local healthchecks.
  const loopbackGet = await fetch(base + '/ops-desk');
  assert.equal(loopbackGet.status, 200);
  assert.match(await loopbackGet.text(), /Replace router/);
});

test('self-hosting starter kit serves managed releases with /healthz, audit trail, and clean SIGTERM shutdown', async t => {
  chmodSync('examples/self-hosting/upgrade.sh', 0o755);
  const root = await mkdtemp(join(tmpdir(), 'sintheto-kit-'));
  const drafts = join(root, 'drafts');
  const releaseDir = join(root, 'releases');
  const dataDir = join(root, 'records');
  const auditDir = join(root, 'audit');
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(drafts);
  await mkdir(releaseDir);
  await mkdir(dataDir);
  await mkdir(auditDir);
  await writeFile(join(drafts, 'ops-desk.json'), JSON.stringify(blueprint));

  const pub = spawnSync(process.execPath, ['src/cli.mjs', 'publish', drafts, '--release-dir', releaseDir, '--data-dir', dataDir], { encoding: 'utf8' });
  assert.equal(pub.status, 0, pub.stderr);

  const child = spawn(process.execPath, ['examples/self-hosting/server.mjs'], {
    env: {
      ...process.env,
      PORT: '0',
      HOST: '127.0.0.1',
      SINTHETO_RELEASE_DIR: releaseDir,
      SINTHETO_DATA_DIR: dataDir,
      SINTHETO_AUDIT_DIR: auditDir,
      SINTHETO_PUBLIC_ORIGIN: 'https://ops.example.com'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; });

  const localUrl = await new Promise((resolveUrl, rejectUrl) => {
    const timer = setTimeout(() => rejectUrl(new Error('Self-hosting server did not start: ' + stderr)), 5000);
    child.stdout.on('data', () => {
      const match = /http:\/\/127\.0\.0\.1:\d+/.exec(stdout);
      if (match) { clearTimeout(timer); resolveUrl(match[0]); }
    });
    child.once('error', error => { clearTimeout(timer); rejectUrl(error); });
    child.once('exit', code => { clearTimeout(timer); rejectUrl(new Error('Self-hosting server exited: ' + code + ' ' + stderr)); });
  });

  let healthRes;
  try {
    healthRes = await fetch(localUrl + '/healthz');
  } catch (err) {
    throw new Error('healthz fetch failed: ' + err.message + '; stdout=' + stdout + '; stderr=' + stderr);
  }
  assert.equal(healthRes.status, 200);
  const health = await healthRes.json();
  assert.equal(health.status, 'healthy');

  const childPort = Number(new URL(localUrl).port);
  const postRes = await sendRawHttp({
    port: childPort,
    method: 'POST',
    path: '/ops-desk/requests',
    headers: {
      host: 'ops.example.com',
      origin: 'https://ops.example.com',
      'content-type': 'application/x-www-form-urlencoded',
      'content-length': Buffer.byteLength('text=Provision+rack')
    },
    body: 'text=Provision+rack'
  });
  assert.equal(postRes.status, 303);

  const exited = once(child, 'exit');
  child.kill('SIGTERM');
  const [exitCode] = await exited;
  assert.equal(exitCode, 0);

  const auditFiles = await readdir(auditDir);
  assert.ok(auditFiles.length > 0);
});
