import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createAppServer, createHostSessions } from '@pallattu/sintheto';

const actor = { id: 'example-user', roles: ['member'] };
const request = cookie => ({ headers: { cookie } });
const pair = cookie => cookie.split(';')[0];

test('host sessions expire, rotate, and revoke scoped identity without trusting browser-provided roles', () => {
  let now = 100;
  const sessions = createHostSessions({ ttlSeconds: 2, capacity: 2, now: () => now });
  const tenant = sessions.issue({ actor, tenantId: 'alpha' });
  const local = sessions.issue({ actor });
  assert.match(local, /^__Host-sintheto=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=2$/);
  assert.equal(sessions.authenticate(request(pair(tenant))), null);
  assert.equal(sessions.authenticateMembership(request(pair(tenant)), 'beta'), null);
  assert.equal(sessions.authenticateMembership(request(pair(local)), 'alpha'), null);
  assert.deepEqual(sessions.authenticateMembership(request(pair(tenant)), 'alpha'), { tenantId: 'alpha', actor });
  assert.deepEqual(sessions.authenticate(request(pair(local))), actor);
  assert.equal(sessions.authenticate(request(pair(local) + '; ' + pair(local))), null);
  assert.throws(() => sessions.issue({ actor, tenantId: 'beta', replace: request(pair(tenant)) }), /capacity reached/);
  const rotated = sessions.issue({ actor, replace: request(pair(local)) });
  assert.equal(sessions.authenticate(request(pair(local))), null);
  assert.deepEqual(sessions.authenticate(request(pair(rotated))), actor);
  assert.match(sessions.revoke(request(pair(rotated))), /Max-Age=0$/);
  assert.equal(sessions.authenticate(request(pair(rotated))), null);
  const next = sessions.issue({ actor, tenantId: 'beta' });
  assert.equal(sessions.revokeActor(actor.id, 'alpha'), 1);
  assert.equal(sessions.authenticateMembership(request(pair(tenant)), 'alpha'), null);
  assert.deepEqual(sessions.authenticateMembership(request(pair(next)), 'beta'), { tenantId: 'beta', actor });
  now += 2000;
  assert.equal(sessions.authenticateMembership(request(pair(next)), 'beta'), null);
  assert.throws(() => sessions.issue({ actor: { id: 'unverified' } }), /host-verified actor/);
});

test('a protected host page accepts an issued session and rejects it after revocation', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'sintheto-signin-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, 'protected.json'), JSON.stringify({
    version: 1, id: 'protected', title: 'Member Workspace',
    access: { readRoles: ['member'], writeRoles: ['member'] },
    blocks: [{ type: 'text', heading: 'Members only', body: 'Private synthetic text.' }]
  }));
  const sessions = createHostSessions();
  const server = createAppServer({ directory, dataDirectory: join(directory, 'records'), authenticate: sessions.authenticate });
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  t.after(() => new Promise(resolve => {
    server.close(resolve); server.closeAllConnections();
  }));
  const base = 'http://127.0.0.1:' + server.address().port;
  const open = headers => fetch(base + '/protected', { headers });
  assert.equal((await open({ 'x-user': actor.id, 'x-roles': 'member' })).status, 401);
  const cookie = pair(sessions.issue({ actor }));
  const authenticated = await open({ cookie });
  assert.equal(authenticated.status, 200);
  assert.match(await authenticated.text(), /Private synthetic text/);
  sessions.revoke(request(cookie));
  assert.equal((await open({ cookie })).status, 401);
});
