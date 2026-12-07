import { randomUUID } from 'node:crypto';

const cookieName = 'sin_action_confirmation';
const maxAge = 90;
const capacity = 128;
const messages = new Map([
  ['submitted', 'Request submitted.'],
  ['decision', 'Decision saved.'],
  ['assignment', 'Assignment saved.']
]);

// Confirmation is best-effort and never decides whether an action can run.
// The browser receives only an opaque pointer; a bookmark cannot replay it.
export function createActionConfirmations(now = Date.now) {
  const pending = new Map();
  return {
    issue({ location, actor, blockId, outcome, secure = false }) {
      const message = messages.get(outcome?.kind);
      if (!message) return undefined;
      const [url] = location.split('#');
      const token = randomUUID();
      if (pending.size >= capacity) pending.delete(pending.keys().next().value);
      pending.set(token, { url, actor: actor?.id ?? null,
        blockId, recordId: outcome.recordId, message, messageId: 'workflow.saved.' + outcome.kind, expires: now() + maxAge * 1000 });
      return cookieName + '=' + token + '; Path=' + url.split('?')[0] +
        '; HttpOnly; SameSite=Strict; Max-Age=' + maxAge + (secure ? '; Secure' : '');
    },
    take({ cookie, url, actor, canSee }) {
      if (!cookie) return undefined;
      for (const entry of cookie.split(';')) {
        const value = entry.trim();
        if (!value.startsWith(cookieName + '=')) continue;
        const token = value.slice(cookieName.length + 1);
        const entryData = pending.get(token);
        if (!entryData) continue;
        if (entryData.expires <= now()) { pending.delete(token); continue; }
        if (entryData.url !== url || entryData.actor !== (actor?.id ?? null)) continue;
        pending.delete(token);
        if (canSee(entryData.blockId, entryData.recordId)) return entryData;
      }
      return undefined;
    }
  };
}
