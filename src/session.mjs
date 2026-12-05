import { createHash, randomBytes } from 'node:crypto';
import { checkedActor } from './access.mjs';
import { id } from './validation.mjs';

const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const digest = token => createHash('sha256').update(token).digest('hex');

export function createHostSessions({ name = '__Host-sintheto', ttlSeconds = 1800, capacity = 1000, now = Date.now } = {}) {
  if (typeof name !== 'string' || !/^__Host-[A-Za-z0-9-]{1,48}$/.test(name)) {
    throw new TypeError('Use a __Host- session cookie name');
  }
  if (!Number.isSafeInteger(ttlSeconds) || ttlSeconds < 1 || ttlSeconds > 86_400) {
    throw new RangeError('Session TTL must be between 1 and 86400 seconds');
  }
  if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > 100_000) {
    throw new RangeError('Session capacity must be between 1 and 100000');
  }
  if (typeof now !== 'function') throw new TypeError('Session clock must be a function');
  const store = new Map();
  const cookie = (token, seconds) => name + '=' + token + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' + seconds;
  const lookup = req => {
    const header = req?.headers?.cookie;
    if (typeof header !== 'string' || header.length > 8192) return null;
    let found;
    const prefix = name + '=';
    for (const part of header.split(';')) {
      const pair = part.trim();
      if (!pair.startsWith(prefix)) continue;
      if (found !== undefined) return null;
      found = pair.slice(prefix.length);
    }
    return found && tokenPattern.test(found) ? digest(found) : null;
  };
  const clock = () => {
    const time = now();
    if (!Number.isSafeInteger(time)) throw new Error('Invalid session clock');
    return time;
  };
  const read = req => {
    const key = lookup(req);
    const entry = key && store.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= clock()) { store.delete(key); return null; }
    return entry;
  };

  return Object.freeze({
    issue({ actor, tenantId = null, replace } = {}) {
      const checked = checkedActor(actor);
      if (!checked) throw new TypeError('Use a host-verified actor to issue a session');
      if (tenantId !== null) id(tenantId, 'session tenant ID');
      const time = clock();
      const old = lookup(replace);
      const replacing = old && store.get(old);
      const replacesSameScope = replacing && replacing.tenantId === tenantId;
      if (store.size >= capacity) {
        for (const [key, entry] of store) if (entry.expiresAt <= time) store.delete(key);
        if (store.size >= capacity && !(replacesSameScope && store.has(old))) throw new Error('Session capacity reached');
      }
      const token = randomBytes(32).toString('base64url');
      if (replacesSameScope) store.delete(old);
      store.set(digest(token), Object.freeze({ actor: checked, tenantId, expiresAt: time + ttlSeconds * 1000 }));
      return cookie(token, ttlSeconds);
    },
    authenticate(req) {
      const entry = read(req);
      return entry?.tenantId === null ? entry.actor : null;
    },
    authenticateMembership(req, tenantId) {
      if (typeof tenantId !== 'string') return null;
      const entry = read(req);
      return entry?.tenantId === tenantId ? { tenantId, actor: entry.actor } : null;
    },
    revoke(req) {
      const key = lookup(req);
      if (key) store.delete(key);
      return cookie('', 0);
    },
    revokeActor(actorId, tenantId = null) {
      let count = 0;
      for (const [key, entry] of store) {
        if (entry.actor.id === actorId && entry.tenantId === tenantId) { store.delete(key); count++; }
      }
      return count;
    }
  });
}
