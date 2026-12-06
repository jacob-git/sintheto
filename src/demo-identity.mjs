import { randomBytes } from 'node:crypto';

const maxSessions = 128;
const lifetimeSeconds = 7200;
export const demoActors = Object.freeze([
  Object.freeze({ id: 'mia-requester', roles: Object.freeze(['requester']), label: 'Mia · Requester' }),
  Object.freeze({ id: 'devon-reviewer', roles: Object.freeze(['reviewer']), label: 'Devon · Reviewer' }),
  Object.freeze({ id: 'taylor-dual-role', roles: Object.freeze(['requester', 'reviewer']), label: 'Taylor · Requester and reviewer' })
]);

// Publicly selectable fictional actors, only in the disposable loopback Studio.
export function createDemoIdentity({ cookieName = 'sin_studio_demo', path = '/' } = {}) {
  const sessions = new Map();
  const cookieToken = req => (req.headers.cookie ?? '').split(';').map(pair => pair.trim())
    .find(pair => pair.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
  return {
    actor(req) {
      const token = cookieToken(req);
      if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
      const session = sessions.get(token);
      if (!session || session.expiry <= Date.now()) {
        sessions.delete(token);
        return null;
      }
      return session.actor;
    },
    select(req, actorId, eligible = demoActors) {
      const actor = eligible.find(entry => entry.id === actorId);
      if (!actor) return null;
      sessions.delete(cookieToken(req));
      for (const [key, session] of sessions) if (session.expiry <= Date.now()) sessions.delete(key);
      while (sessions.size >= maxSessions) sessions.delete(sessions.keys().next().value);
      const token = randomBytes(32).toString('base64url');
      sessions.set(token, { actor, expiry: Date.now() + lifetimeSeconds * 1000 });
      return cookieName + '=' + token + '; Path=' + path + '; HttpOnly; SameSite=Strict; Max-Age=' + lifetimeSeconds;
    }
  };
}
