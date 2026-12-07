# Team and workspace administration

Multi-member deployments use [workspace-admin.mjs](../src/workspace-admin.mjs) (`createWorkspaceAdmin`) together with [session.mjs](../src/session.mjs) (`createHostSessions`) to enforce membership, live role updates, environment configuration, and credential ownership across records, exports, workflows, and connectors.

## Onboarding, role changes, and active-session removal

1. **Workspace bootstrap**: `createWorkspace({ workspaceId, name, adminUserId, adminEmail })` creates the tenant workspace and seeds the first `workspace-admin`.
2. **Invitations**: `inviteMember({ workspaceId, email, roles, invitedBy })` generates a single-use expiring invite token (stored as a SHA-256 hash) for the assigned roles. `acceptInvite({ token, userId })` activates membership and issues a workspace-scoped host session cookie via `createHostSessions`.
3. **Live role enforcement**: `authenticateRequest(req, workspaceId)` validates the session cookie and resolves the member's **current** roles from workspace state on every request. Downgrading a role via `updateMemberRoles(...)` immediately blocks restricted workflow reviews or admin controls on the very next request using the same session cookie.
4. **Removal**: `removeMember({ workspaceId, userId, removedBy })` marks membership `removed` and immediately revokes all active host sessions for that user in the workspace via `sessions.revokeActor(userId, workspaceId)`.

## Environment configuration, connector grants, and credential ownership

- **Scoped environments**: `setEnvironmentConfig({ workspaceId, environment, config, actorId })` stores `development`, `staging`, or `production` configuration restricted to `workspace-admin`.
- **Per-app connector boundaries**: `grantConnector` / `revokeConnectorGrant` and `authorizeConnector` restrict which operations each app can invoke and verify active workspace membership on every check.
- **Credential ownership**: `setCredentialOwner` designates the accountable `ownerRole` (for example `finance-ops`) for a `(workspaceId, appId, environment, connectorId)` connection while keeping all secrets isolated in `createConnectionStore`. `canManageConnection` limits credential rotation and testing to `workspace-admin` or that assigned `ownerRole`.
