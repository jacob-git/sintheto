import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createAppServer, createHostSessions, createOidcHostAuth, verifySignedIdToken } from '@pallattu/sintheto';

function signJwt({ header, payload, privateKey, alg }) {
  const head = Buffer.from(JSON.stringify(header)).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const input = Buffer.from(head + '.' + body, 'utf8');
  const sig = alg === 'ES256'
    ? sign('sha256', input, { key: privateKey, dsaEncoding: 'ieee-p1363' })
    : sign('sha256', input, privateKey);
  return head + '.' + body + '.' + sig.toString('base64url');
}

const cookiePair = cookie => cookie.split(';')[0];

test('verifySignedIdToken enforces RS256/ES256 signatures, issuer, audience, nonce, and timestamps', () => {
  const { publicKey: rsaPub, privateKey: rsaPriv } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const { publicKey: ecPub, privateKey: ecPriv } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const rsaJwk = { ...rsaPub.export({ format: 'jwk' }), kid: 'rsa-1', use: 'sig', alg: 'RS256' };
  const ecJwk = { ...ecPub.export({ format: 'jwk' }), kid: 'ec-1', use: 'sig', alg: 'ES256' };
  const jwks = { keys: [rsaJwk, ecJwk] };
  let nowMs = 1_700_000_000_000;
  const nowSec = Math.floor(nowMs / 1000);
  const basePayload = {
    iss: 'https://idp.example.test',
    aud: 'sintheto-client',
    sub: 'user-123',
    nonce: 'nonce-abc',
    iat: nowSec - 10,
    exp: nowSec + 300
  };

  const rsToken = signJwt({
    header: { alg: 'RS256', kid: 'rsa-1', typ: 'JWT' },
    payload: basePayload,
    privateKey: rsaPriv,
    alg: 'RS256'
  });
  const verifiedRs = verifySignedIdToken(rsToken, {
    issuer: 'https://idp.example.test', audience: 'sintheto-client', nonce: 'nonce-abc', jwks, now: () => nowMs
  });
  assert.equal(verifiedRs.sub, 'user-123');

  const esToken = signJwt({
    header: { alg: 'ES256', kid: 'ec-1', typ: 'JWT' },
    payload: { ...basePayload, aud: ['other', 'sintheto-client'] },
    privateKey: ecPriv,
    alg: 'ES256'
  });
  const verifiedEs = verifySignedIdToken(esToken, {
    issuer: 'https://idp.example.test', audience: 'sintheto-client', nonce: 'nonce-abc', jwks, now: () => nowMs
  });
  assert.equal(verifiedEs.sub, 'user-123');

  const noneToken = Buffer.from(JSON.stringify({ alg: 'none' })).toString('base64url') + '.' +
    Buffer.from(JSON.stringify(basePayload)).toString('base64url') + '.sig';
  assert.throws(() => verifySignedIdToken(noneToken, {
    issuer: 'https://idp.example.test', audience: 'sintheto-client', jwks, now: () => nowMs
  }), /Unsupported/);

  const parts = rsToken.split('.');
  const tampered = parts[0] + '.' + parts[1] + '.' + Buffer.from('bad-signature').toString('base64url');
  assert.throws(() => verifySignedIdToken(tampered, {
    issuer: 'https://idp.example.test', audience: 'sintheto-client', jwks, now: () => nowMs
  }), /signature verification failed/);

  for (const [override, msg] of [
    [{ iss: 'https://evil.test' }, /issuer/],
    [{ aud: 'wrong-app' }, /audience/],
    [{ nonce: 'wrong-nonce' }, /nonce/],
    [{ exp: nowSec - 120 }, /expired/],
    [{ nbf: nowSec + 300 }, /not valid yet/]
  ]) {
    const bad = signJwt({
      header: { alg: 'RS256', kid: 'rsa-1', typ: 'JWT' },
      payload: { ...basePayload, ...override },
      privateKey: rsaPriv,
      alg: 'RS256'
    });
    assert.throws(() => verifySignedIdToken(bad, {
      issuer: 'https://idp.example.test', audience: 'sintheto-client', nonce: 'nonce-abc', jwks, now: () => nowMs
    }), msg);
  }
});

test('OIDC host auth performs PKCE login, role mapping, session rotation, logout, and backchannel revocation', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'sintheto-idp-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, 'protected.json'), JSON.stringify({
    version: 1,
    id: 'protected',
    title: 'Reviewer Console',
    access: { readRoles: ['reviewer'], writeRoles: ['reviewer'] },
    blocks: [{ type: 'text', heading: 'Protected', body: 'Verified IdP access.' }]
  }));

  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'idp-key-1', use: 'sig', alg: 'RS256' };

  const issuedCodes = new Map();
  let nextClaims = { groups: ['idp-reviewers', 'unmapped-extra-group'], sub: 'ada-oidc' };
  let clockMs = 1_700_000_000_000;

  const idpServer = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (req.method === 'POST' && url.pathname === '/token') {
      let body = '';
      for await (const chunk of req) body += chunk;
      const params = new URLSearchParams(body);
      const record = issuedCodes.get(params.get('code'));
      if (!record) { res.writeHead(400); res.end(JSON.stringify({ error: 'invalid_grant' })); return; }
      issuedCodes.delete(params.get('code'));
      const challenge = createHash('sha256').update(params.get('code_verifier') ?? '').digest('base64url');
      assert.equal(challenge, record.challenge);
      assert.equal(params.get('client_secret'), 'host-oidc-secret');
      const nowSec = Math.floor(clockMs / 1000);
      const idToken = signJwt({
        header: { alg: 'RS256', kid: 'idp-key-1', typ: 'JWT' },
        payload: {
          iss: 'http://127.0.0.1:' + idpServer.address().port,
          aud: 'sintheto-host',
          sub: record.claims.sub,
          nonce: record.nonce,
          groups: record.claims.groups,
          iat: nowSec,
          exp: nowSec + 300
        },
        privateKey,
        alg: 'RS256'
      });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ token_type: 'Bearer', id_token: idToken }));
      return;
    }
    res.writeHead(404); res.end();
  });
  await once(idpServer.listen(0, '127.0.0.1'), 'listening');
  t.after(() => new Promise(resolve => { idpServer.close(resolve); idpServer.closeAllConnections(); }));
  const idpOrigin = 'http://127.0.0.1:' + idpServer.address().port;

  const sessions = createHostSessions({ now: () => clockMs });
  const auth = createOidcHostAuth({
    issuer: idpOrigin,
    clientId: 'sintheto-host',
    clientSecret: 'host-oidc-secret',
    redirectUri: 'http://127.0.0.1/callback',
    authorizeEndpoint: idpOrigin + '/authorize',
    tokenEndpoint: idpOrigin + '/token',
    jwks: { keys: [jwk] },
    roleClaim: 'groups',
    roleMap: { 'idp-reviewers': 'reviewer' },
    sessions,
    now: () => clockMs
  });

  const appServer = createAppServer({
    directory: dir,
    dataDirectory: join(dir, 'records'),
    authenticate: auth.authenticate
  });
  await once(appServer.listen(0, '127.0.0.1'), 'listening');
  t.after(() => new Promise(resolve => { appServer.close(resolve); appServer.closeAllConnections(); }));
  const appBase = 'http://127.0.0.1:' + appServer.address().port;
  const openProtected = headers => fetch(appBase + '/protected', { headers });

  // 1. Unauthenticated & header-spoofed requests are denied
  assert.equal((await openProtected({})).status, 401);
  assert.equal((await openProtected({ 'x-user': 'ada-oidc', 'x-roles': 'reviewer' })).status, 401);

  // 2. Reject open-redirect returnTo and start PKCE login cleanly
  assert.throws(() => auth.startLogin({ returnTo: '//evil.test/steal' }), /relative path/);
  const login1 = auth.startLogin({ returnTo: '/protected' });
  const authUrl1 = new URL(login1.authorizationUrl);
  assert.equal(authUrl1.searchParams.get('code_challenge_method'), 'S256');
  assert.match(login1.stateCookie, /^__Host-sintheto-oidc=[^;]+; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=300$/);

  const code1 = 'auth-code-1';
  issuedCodes.set(code1, {
    nonce: authUrl1.searchParams.get('nonce'),
    challenge: authUrl1.searchParams.get('code_challenge'),
    claims: nextClaims
  });

  // 3. Mismatched state cookie is rejected; valid callback maps strictly via roleMap & grants access
  await assert.rejects(
    auth.handleCallback({ code: code1, state: authUrl1.searchParams.get('state'), stateCookie: 'wrong-state' }),
    /state validation failed/
  );
  const cb1 = await auth.handleCallback({
    code: code1,
    state: authUrl1.searchParams.get('state'),
    stateCookie: cookiePair(login1.stateCookie)
  });
  assert.deepEqual(cb1.actor, { id: 'ada-oidc', roles: ['reviewer'] });
  assert.equal(cb1.returnTo, '/protected');
  assert.match(cb1.clearStateCookie, /Max-Age=0$/);

  const session1 = cookiePair(cb1.setCookie);
  const page1 = await openProtected({ cookie: session1 });
  assert.equal(page1.status, 200);
  assert.match(await page1.text(), /Verified IdP access/);

  // 4. Replaying the same callback state fails closed
  await assert.rejects(
    auth.handleCallback({
      code: code1,
      state: authUrl1.searchParams.get('state'),
      stateCookie: cookiePair(login1.stateCookie)
    }),
    /missing or expired/
  );

  // 5. Users with zero mapped roles are rejected
  const unmappedLogin = auth.startLogin({ returnTo: '/protected' });
  const unmappedUrl = new URL(unmappedLogin.authorizationUrl);
  issuedCodes.set('unmapped-code', {
    nonce: unmappedUrl.searchParams.get('nonce'),
    challenge: unmappedUrl.searchParams.get('code_challenge'),
    claims: { sub: 'guest-user', groups: ['unknown-group'] }
  });
  await assert.rejects(
    auth.handleCallback({
      code: 'unmapped-code',
      state: unmappedUrl.searchParams.get('state'),
      stateCookie: unmappedLogin.stateCookie
    }),
    /any authorized Sintheto role/
  );

  // 6. Re-login rotates previous session cookie cleanly
  const login2 = auth.startLogin({ returnTo: '/protected' });
  const authUrl2 = new URL(login2.authorizationUrl);
  issuedCodes.set('auth-code-2', {
    nonce: authUrl2.searchParams.get('nonce'),
    challenge: authUrl2.searchParams.get('code_challenge'),
    claims: nextClaims
  });
  const cb2 = await auth.handleCallback({
    code: 'auth-code-2',
    state: authUrl2.searchParams.get('state'),
    stateCookie: login2.stateCookie,
    request: { headers: { cookie: session1 } }
  });
  const session2 = cookiePair(cb2.setCookie);
  assert.notEqual(session2, session1);
  assert.equal((await openProtected({ cookie: session1 })).status, 401);
  assert.equal((await openProtected({ cookie: session2 })).status, 200);

  // 7. Backchannel revokeUser and logout invalidate active sessions
  assert.equal(auth.revokeUser('ada-oidc'), 1);
  assert.equal((await openProtected({ cookie: session2 })).status, 401);

  const login3 = auth.startLogin();
  const authUrl3 = new URL(login3.authorizationUrl);
  issuedCodes.set('auth-code-3', {
    nonce: authUrl3.searchParams.get('nonce'),
    challenge: authUrl3.searchParams.get('code_challenge'),
    claims: nextClaims
  });
  const cb3 = await auth.handleCallback({
    code: 'auth-code-3',
    state: authUrl3.searchParams.get('state'),
    stateCookie: login3.stateCookie
  });
  const session3 = cookiePair(cb3.setCookie);
  assert.equal((await openProtected({ cookie: session3 })).status, 200);
  const { clearCookie } = auth.handleLogout({ request: { headers: { cookie: session3 } } });
  assert.match(clearCookie, /Max-Age=0$/);
  assert.equal((await openProtected({ cookie: session3 })).status, 401);
});
