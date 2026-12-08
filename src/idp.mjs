import { createHash, createPublicKey, randomBytes, timingSafeEqual, verify } from 'node:crypto';
import { checkedActor } from './access.mjs';
import { createHostSessions } from './session.mjs';
import { id } from './validation.mjs';

const maxJwtBytes = 16 * 1024;
const maxTokenResponseBytes = 64 * 1024;
const supportedAlgs = Object.freeze({ RS256: 'RSA', ES256: 'EC' });
const loopbackHosts = new Set(['127.0.0.1', '::1', '[::1]']);

const sha256Hex = value => createHash('sha256').update(value).digest('hex');
const sha256Buf = value => createHash('sha256').update(value).digest();
const safeEqual = (left, right) => timingSafeEqual(sha256Buf(String(left)), sha256Buf(String(right)));
const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function decodeSegmentJson(segment, label) {
  if (!/^[A-Za-z0-9_-]+$/.test(segment)) throw new Error('Malformed ' + label + ' segment.');
  let parsed;
  try { parsed = JSON.parse(Buffer.from(segment, 'base64url').toString('utf8')); }
  catch { throw new Error('Invalid JSON in ' + label + '.'); }
  if (!isPlainObject(parsed)) throw new Error('Expected object in ' + label + '.');
  return parsed;
}

function assertEndpointUrl(raw, label) {
  if (typeof raw !== 'string' || !raw.trim()) throw new TypeError(label + ' must be a valid URL.');
  let parsed;
  try { parsed = new URL(raw); }
  catch { throw new TypeError(label + ' must be a valid URL.'); }
  if (parsed.username || parsed.password) throw new TypeError(label + ' must not include credentials.');
  const host = parsed.hostname.toLowerCase();
  const isHttps = parsed.protocol === 'https:';
  const isLoopbackHttp = parsed.protocol === 'http:' && loopbackHosts.has(host);
  if (!isHttps && !isLoopbackHttp) {
    throw new TypeError(label + ' must use https:// (http:// is allowed only for loopback 127.0.0.1 or [::1]).');
  }
  return raw;
}

function resolveVerificationKey(jwks, header) {
  const keys = Array.isArray(jwks) ? jwks : Array.isArray(jwks?.keys) ? jwks.keys : null;
  if (!keys?.length) throw new Error('No JWKS verification keys are available.');
  const expectedKty = supportedAlgs[header.alg];
  const candidates = keys.filter(entry => {
    if (!isPlainObject(entry) || entry.kty !== expectedKty) return false;
    if (entry.use && entry.use !== 'sig') return false;
    if (entry.alg && entry.alg !== header.alg) return false;
    if (header.kid !== undefined) return entry.kid === header.kid;
    return true;
  });
  if (header.kid !== undefined) {
    if (!candidates.length) throw new Error('No matching signing key found for kid.');
    if (candidates.length > 1) throw new Error('Ambiguous signing key for kid.');
    return createPublicKey({ key: candidates[0], format: 'jwk' });
  }
  if (candidates.length !== 1) throw new Error('ID token requires kid when multiple or zero keys match.');
  return createPublicKey({ key: candidates[0], format: 'jwk' });
}

export function verifySignedIdToken(token, { issuer, audience, nonce, jwks, now = Date.now, clockSkewSeconds = 60 } = {}) {
  if (typeof token !== 'string' || !token || Buffer.byteLength(token, 'utf8') > maxJwtBytes) {
    throw new Error('ID token is missing or exceeds maximum size.');
  }
  if (typeof issuer !== 'string' || !issuer || typeof audience !== 'string' || !audience) {
    throw new TypeError('Issuer and audience are required.');
  }
  if (!Number.isFinite(clockSkewSeconds) || clockSkewSeconds < 0 || clockSkewSeconds > 300) {
    throw new RangeError('Clock skew must be between 0 and 300 seconds.');
  }
  const parts = token.split('.');
  if (parts.length !== 3 || parts.some(part => !part)) throw new Error('ID token must be a 3-segment compact JWS.');
  const [headerB64, payloadB64, signatureB64] = parts;
  if (!/^[A-Za-z0-9_-]+$/.test(signatureB64)) throw new Error('Malformed ID token signature encoding.');
  const header = decodeSegmentJson(headerB64, 'ID token header');
  if (!Object.hasOwn(supportedAlgs, header.alg)) {
    throw new Error('Unsupported ID token signing algorithm.');
  }
  const key = resolveVerificationKey(jwks, header);
  const signingInput = Buffer.from(headerB64 + '.' + payloadB64, 'utf8');
  const signature = Buffer.from(signatureB64, 'base64url');
  const verified = header.alg === 'ES256'
    ? verify('sha256', signingInput, { key, dsaEncoding: 'ieee-p1363' }, signature)
    : verify('sha256', signingInput, key, signature);
  if (!verified) throw new Error('ID token signature verification failed.');

  const claims = decodeSegmentJson(payloadB64, 'ID token payload');
  if (claims.iss !== issuer) throw new Error('ID token issuer mismatch.');
  const audValid = typeof claims.aud === 'string'
    ? claims.aud === audience
    : Array.isArray(claims.aud) && claims.aud.includes(audience);
  if (!audValid) throw new Error('ID token audience mismatch.');
  if (typeof claims.sub !== 'string' || !claims.sub.trim() || claims.sub.length > 200) {
    throw new Error('ID token subject is invalid.');
  }
  if (nonce !== undefined && (typeof claims.nonce !== 'string' || !safeEqual(claims.nonce, nonce))) {
    throw new Error('ID token nonce mismatch.');
  }
  const nowSeconds = Math.floor(now() / 1000);
  if (typeof claims.exp !== 'number' || !Number.isFinite(claims.exp) || nowSeconds >= claims.exp + clockSkewSeconds) {
    throw new Error('ID token has expired.');
  }
  if (claims.nbf !== undefined && (typeof claims.nbf !== 'number' || !Number.isFinite(claims.nbf) || nowSeconds + clockSkewSeconds < claims.nbf)) {
    throw new Error('ID token is not valid yet.');
  }
  if (claims.iat !== undefined && (typeof claims.iat !== 'number' || !Number.isFinite(claims.iat) || claims.iat > nowSeconds + clockSkewSeconds)) {
    throw new Error('ID token issued-at timestamp is invalid.');
  }
  return Object.freeze({ ...claims });
}

function normalizeRoleMap(roleMap) {
  const entries = roleMap instanceof Map ? [...roleMap.entries()]
    : isPlainObject(roleMap) ? Object.entries(roleMap) : null;
  if (!entries?.length) throw new TypeError('roleMap must map at least one external claim value to Sintheto role IDs.');
  const clean = new Map();
  for (const [external, mapped] of entries) {
    if (typeof external !== 'string' || !external.trim()) throw new TypeError('External role claim keys must be non-empty strings.');
    const list = Array.isArray(mapped) ? mapped : [mapped];
    if (!list.length) throw new TypeError('Mapped roles cannot be empty.');
    clean.set(external, list.map(role => { id(role, 'OIDC mapped role'); return role; }));
  }
  return clean;
}

function readSingleCookie(cookieHeader, name) {
  if (typeof cookieHeader !== 'string' || cookieHeader.length > 8192) return null;
  let found = null;
  const prefix = name + '=';
  for (const part of cookieHeader.split(';')) {
    const trimmed = part.trim();
    if (!trimmed.startsWith(prefix)) continue;
    if (found !== null) return null;
    found = trimmed.slice(prefix.length);
  }
  return found || null;
}

async function readBoundedJson(response) {
  const media = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
  const length = response.headers.get('content-length');
  if (!response.ok || media !== 'application/json' || !response.body ||
      (length !== null && (!/^\d+$/.test(length) || Number(length) > maxTokenResponseBytes))) {
    if (response.body) void response.body.cancel().catch(() => {});
    throw new Error('OIDC token exchange failed.');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  let raw = '';
  let finished = false;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) { finished = true; break; }
      bytes += value.byteLength;
      if (bytes > maxTokenResponseBytes) throw new Error('OIDC token response exceeded size limit.');
      raw += decoder.decode(value, { stream: true });
    }
    const parsed = JSON.parse(raw + decoder.decode());
    if (!isPlainObject(parsed)) throw new Error('OIDC token response must be a JSON object.');
    return parsed;
  } finally {
    if (!finished) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export function createOidcHostAuth({
  issuer,
  clientId,
  clientSecret,
  redirectUri,
  authorizeEndpoint,
  tokenEndpoint,
  jwks,
  roleClaim = 'roles',
  roleMap,
  sessions = createHostSessions(),
  stateCookieName = '__Host-sintheto-oidc',
  stateTtlSeconds = 300,
  maxPending = 500,
  tenantId = null,
  now = Date.now,
  fetchImpl = fetch,
  clockSkewSeconds = 60
} = {}) {
  assertEndpointUrl(issuer, 'OIDC issuer');
  assertEndpointUrl(authorizeEndpoint, 'OIDC authorizeEndpoint');
  assertEndpointUrl(tokenEndpoint, 'OIDC tokenEndpoint');
  assertEndpointUrl(redirectUri, 'OIDC redirectUri');
  if (typeof clientId !== 'string' || !clientId.trim()) throw new TypeError('OIDC clientId is required.');
  if (clientSecret !== undefined && (typeof clientSecret !== 'string' || !clientSecret)) {
    throw new TypeError('OIDC clientSecret must be a non-empty string when provided.');
  }
  if (typeof roleClaim !== 'string' || !roleClaim.trim()) throw new TypeError('OIDC roleClaim must be a non-empty string.');
  if (typeof stateCookieName !== 'string' || !/^__Host-[A-Za-z0-9-]{1,48}$/.test(stateCookieName)) {
    throw new TypeError('Use a __Host- OIDC state cookie name.');
  }
  if (!Number.isSafeInteger(stateTtlSeconds) || stateTtlSeconds < 30 || stateTtlSeconds > 1800) {
    throw new RangeError('OIDC state TTL must be between 30 and 1800 seconds.');
  }
  if (!Number.isSafeInteger(maxPending) || maxPending < 1 || maxPending > 10_000) {
    throw new RangeError('OIDC maxPending must be between 1 and 10000.');
  }
  if (tenantId !== null) id(tenantId, 'OIDC tenant ID');
  const mappedRoles = normalizeRoleMap(roleMap);
  const pending = new Map();
  const clearStateCookie = stateCookieName + '=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0';

  return Object.freeze({
    authenticate: sessions.authenticate,
    authenticateMembership: sessions.authenticateMembership,
    sessions,
    startLogin({ returnTo = '/' } = {}) {
      if (typeof returnTo !== 'string' || !returnTo.startsWith('/') || returnTo.startsWith('//') || /[\r\n\0]/.test(returnTo)) {
        throw new Error('returnTo must be a safe application-relative path.');
      }
      const time = now();
      if (pending.size >= maxPending) {
        for (const [key, entry] of pending) if (entry.expiresAt <= time) pending.delete(key);
        if (pending.size >= maxPending) throw new Error('Too many pending OIDC sign-in requests.');
      }
      const state = randomBytes(24).toString('base64url');
      const nonce = randomBytes(24).toString('base64url');
      const codeVerifier = randomBytes(32).toString('base64url');
      const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');
      pending.set(sha256Hex(state), {
        nonce, codeVerifier, returnTo, expiresAt: time + stateTtlSeconds * 1000
      });
      const url = new URL(authorizeEndpoint);
      url.searchParams.set('response_type', 'code');
      url.searchParams.set('client_id', clientId);
      url.searchParams.set('redirect_uri', redirectUri);
      url.searchParams.set('scope', 'openid profile email');
      url.searchParams.set('state', state);
      url.searchParams.set('nonce', nonce);
      url.searchParams.set('code_challenge', codeChallenge);
      url.searchParams.set('code_challenge_method', 'S256');
      const stateCookie = stateCookieName + '=' + state + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' + stateTtlSeconds;
      return { authorizationUrl: url.toString(), stateCookie };
    },
    async handleCallback({ code, state, stateCookie, request } = {}) {
      if (typeof code !== 'string' || !code || code.length > 2048 || typeof state !== 'string' || !state || state.length > 512) {
        throw new Error('Invalid OIDC callback parameters.');
      }
      const cookieVal = stateCookie !== undefined
        ? (stateCookie.includes('=') ? readSingleCookie(stateCookie, stateCookieName) : stateCookie)
        : readSingleCookie(request?.headers?.cookie, stateCookieName);
      if (!cookieVal || !safeEqual(cookieVal, state)) {
        throw new Error('OIDC state validation failed.');
      }
      const stateKey = sha256Hex(state);
      const entry = pending.get(stateKey);
      pending.delete(stateKey);
      if (!entry || entry.expiresAt <= now()) {
        throw new Error('OIDC sign-in request is missing or expired.');
      }
      const body = new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
        client_id: clientId,
        code_verifier: entry.codeVerifier
      });
      if (clientSecret !== undefined) body.set('client_secret', clientSecret);
      const tokenResponse = await fetchImpl(tokenEndpoint, {
        method: 'POST',
        redirect: 'error',
        headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
        signal: AbortSignal.timeout(15_000)
      });
      const tokens = await readBoundedJson(tokenResponse);
      const activeJwks = typeof jwks === 'function' ? await jwks() : jwks;
      const claims = verifySignedIdToken(tokens.id_token, {
        issuer, audience: clientId, nonce: entry.nonce, jwks: activeJwks, now, clockSkewSeconds
      });
      const rawRoles = Array.isArray(claims[roleClaim]) ? claims[roleClaim]
        : typeof claims[roleClaim] === 'string' ? [claims[roleClaim]] : [];
      const roles = new Set();
      for (const value of rawRoles) {
        for (const mapped of mappedRoles.get(value) ?? []) roles.add(mapped);
      }
      if (!roles.size) throw new Error('Signed-in identity does not map to any authorized Sintheto role.');
      const actor = checkedActor({ id: claims.sub, roles: [...roles] });
      const setCookie = sessions.issue({ actor, tenantId, replace: request });
      return { actor, claims, setCookie, clearStateCookie, returnTo: entry.returnTo };
    },
    handleLogout({ request } = {}) {
      return { clearCookie: sessions.revoke(request) };
    },
    revokeUser(actorId) {
      return sessions.revokeActor(actorId, tenantId);
    }
  });
}
