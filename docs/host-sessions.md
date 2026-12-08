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

## Production OIDC identity-provider integration

When your host authenticates users through an external OpenID Connect (OIDC)
identity provider (IdP), `@pallattu/sintheto` provides `createOidcHostAuth`
and `verifySignedIdToken` built exclusively on Node's `node:crypto` module
with zero third-party runtime dependencies:

```js
import { createAppServer, createHostSessions, createOidcHostAuth } from '@pallattu/sintheto';

const sessions = createHostSessions({ ttlSeconds: 1800 });
const oidc = createOidcHostAuth({
  issuer: 'https://idp.example.com',
  clientId: process.env.OIDC_CLIENT_ID,
  clientSecret: process.env.OIDC_CLIENT_SECRET,
  redirectUri: 'https://apps.example.com/auth/callback',
  authorizeEndpoint: 'https://idp.example.com/oauth2/authorize',
  tokenEndpoint: 'https://idp.example.com/oauth2/token',
  jwks: async () => fetchJwksFromIdp(), // JWKS with RS256 or ES256 public keys
  roleClaim: 'groups',
  roleMap: {
    'idp-spend-reviewers': 'reviewer',
    'idp-spend-requesters': 'requester'
  },
  sessions
});

const appServer = createAppServer({
  directory: './blueprints',
  dataDirectory: './records',
  authenticate: oidc.authenticate
});
```

### Login, callback, logout, and revocation flow

1. **Login (`GET /auth/login`)**: Call `oidc.startLogin({ returnTo })` (only
   application-relative paths starting with a single `/` are accepted). Set
   `stateCookie` on the response and redirect the browser to `authorizationUrl`,
   which includes PKCE `S256` (`code_challenge`), `state`, and `nonce`.
2. **Callback (`GET /auth/callback`)**: Call
   `await oidc.handleCallback({ code, state, request })`. The helper verifies
   `state` against the single-use `__Host-` state cookie, exchanges the
   authorization code with `code_verifier`, verifies the `RS256` or `ES256`
   signature and `iss`, `aud`, `nonce`, `exp`, `nbf`, and `iat` claims on the
   ID token, maps IdP groups strictly via `roleMap` (rejecting users with no
   mapped role), rotates any existing session cookie, and returns `{ setCookie, clearStateCookie, returnTo }`.
3. **Logout (`POST /auth/logout`)**: Call `oidc.handleLogout({ request })` and
   send `clearCookie` to immediately invalidate the server session and clear
   the browser cookie.
4. **Role/access removal**: Call `oidc.revokeUser(actorId)` from a backchannel
   webhook or workspace admin handler to immediately revoke all active
   sessions for that user.

Automated tests in `test/idp-integration.test.mjs` verify the full PKCE
authorization code exchange, `RS256`/`ES256` JWKS verification, claim and
signature rejection, replay protection, role mapping, session rotation,
logout, and `revokeUser` against an ephemeral OIDC HTTP server and protected
`createAppServer` routes. Studio's fictional identity switcher stays isolated
from `createOidcHostAuth` and cannot mint real host sessions.
