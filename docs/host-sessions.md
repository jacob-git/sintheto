# Connect host sign-in to Sintheto

Sintheto authorizes verified actors; it does not implement your login
page, passwords, or an identity-provider protocol. If the embedding
host already resolves authenticated requests, pass its trusted resolver
as `authenticate(req)` and return `{ id, roles }` or `null`.
Never use a role or user ID supplied directly by a browser header or
blueprint.

For a single-process host that needs local cookie sessions, the package
provides `createHostSessions()`:

```js
import { createAppServer, createHostSessions } from '@pallattu/sintheto';

const sessions = createHostSessions({ ttlSeconds: 1800 });
const appServer = createAppServer({
  directory: './blueprints',
  dataDirectory: './records',
  authenticate: sessions.authenticate
});
appServer.listen(3000, '127.0.0.1');

// In your host's successful, verified sign-in callback only:
const setCookie = sessions.issue({
  actor: verifiedActor, // server-mapped { id, roles } from your host
  replace: request
});
response.setHeader('Set-Cookie', setCookie);
```

Terminate HTTPS at the trusted host and keep the app listener private
on loopback. The current listener checks its own local Host and Origin.
A gateway must check the browser's external origin before forwarding
write requests, then adapt them to the internal origin. Do not blindly
rewrite Origin or expose the app listener directly. The issued
cookie is host-only, Secure, HttpOnly, and SameSite=Lax. The browser
gets a random token rather than roles or claims; the process stores only
its digest and the resolved session information.

For a dedicated tenant listener, pass
`authenticate: sessions.authenticateMembership` and issue only after
verifying membership, by passing `tenantId` to `issue`. Tenant sessions
do not work for another tenant or on the global authenticator. Tenants
using separate origins can use one cookie name; hosts that must keep
sessions separate on one origin can configure distinct `__Host-` names.

Handle logout via your host's protected logout action: send the clearing
cookie returned by `sessions.revoke(request)`. If a user's roles or
membership change, call `sessions.revokeActor(id, tenantId)` (omit
`tenantId` for a global session) and require a new sign-in. Sessions
expire after an absolute timeout, do not survive restarts, and are not
shared between instances. Production multi-instance hosts should use
their existing durable session service and membership checks instead.

Repository tests issue sessions from synthetic verified identities and
check expiry, rotation, revocation, and protected HTTP routes. No live
identity provider was used. The Studio role switcher is a separate local
demo and cannot issue real host sessions.
