import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { canReadApp, checkedActor } from './access.mjs';
import { fail, id, list, text } from './validation.mjs';

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const operationPattern = /^[a-z][a-z0-9-]{0,47}\.[a-z][a-z0-9-]{0,47}$/;
const hashToken = token => createHash('sha256').update(String(token)).digest('hex');

function ownedDirectory(path) {
  try { mkdirSync(path, { recursive: true, mode: 0o700 }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  if (!lstatSync(path).isDirectory()) throw new Error('Workspace admin directory must be a directory: ' + path);
  return path;
}

function writeJsonAtomic(filePath, value) {
  const temp = filePath + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(temp, JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    renameSync(temp, filePath);
  } finally {
    try { unlinkSync(temp); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}

function checkEmail(value, at = 'email') {
  text(value, at, 200);
  if (!emailPattern.test(value.trim())) fail(at + ' must be a valid email address.');
  return value.trim().toLowerCase();
}

function checkRoles(roles, at = 'roles') {
  list(roles, at);
  if (roles.length > 16 || new Set(roles).size !== roles.length) fail(at + ': use 1 to 16 distinct roles');
  for (const role of roles) id(role, at);
  return [...roles];
}

export function createWorkspaceAdmin({
  directory,
  sessions = null,
  connectionStore = null,
  allowedEnvironments = ['development', 'staging', 'production'],
  now = () => Date.now()
} = {}) {
  const envSet = new Set(allowedEnvironments);
  const statePath = directory ? join(ownedDirectory(resolve(directory)), 'workspace-admin.json') : null;

  let state = {
    workspaces: {},
    invites: {}
  };

  if (statePath) {
    try {
      const loaded = JSON.parse(readFileSync(statePath, 'utf8'));
      state = {
        workspaces: loaded.workspaces ?? {},
        invites: loaded.invites ?? {}
      };
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }

  function persist() {
    if (!statePath) return;
    writeJsonAtomic(statePath, state);
  }

  function requireWorkspace(workspaceId) {
    id(workspaceId, 'workspaceId');
    const ws = state.workspaces[workspaceId];
    if (!ws) fail('Unknown workspace: ' + workspaceId);
    return ws;
  }

  function requireAdminActor(ws, actorId) {
    text(actorId, 'admin actorId', 120);
    const member = ws.members[actorId];
    if (!member || member.status !== 'active' || !member.roles.includes('workspace-admin')) {
      fail('Only an active workspace-admin may perform this administrative action.');
    }
    return member;
  }

  function activeAdminCount(ws) {
    return Object.values(ws.members).filter(m => m.status === 'active' && m.roles.includes('workspace-admin')).length;
  }

  function ownerKey(appId, environment, connectorId) {
    return [appId, environment, connectorId].join('/');
  }

  return Object.freeze({
    createWorkspace({ workspaceId, name, adminUserId, adminEmail } = {}) {
      id(workspaceId, 'workspaceId');
      text(name, 'workspace name', 120);
      if (state.workspaces[workspaceId]) fail('Workspace already exists: ' + workspaceId);
      const actor = checkedActor({ id: adminUserId, roles: ['workspace-admin'] });
      if (!actor) fail('Invalid initial adminUserId.');
      const email = checkEmail(adminEmail, 'adminEmail');
      const createdAt = new Date(now()).toISOString();
      state.workspaces[workspaceId] = {
        workspaceId,
        name: name.trim(),
        createdAt,
        members: {
          [actor.id]: {
            userId: actor.id,
            email,
            roles: ['workspace-admin'],
            status: 'active',
            joinedAt: createdAt
          }
        },
        environments: {},
        connectorGrants: {},
        credentialOwners: {}
      };
      persist();
      return structuredClone(state.workspaces[workspaceId]);
    },

    setEnvironmentConfig({ workspaceId, environment, config = {}, actorId } = {}) {
      const ws = requireWorkspace(workspaceId);
      requireAdminActor(ws, actorId);
      id(environment, 'environment');
      if (!envSet.has(environment)) fail('Unsupported environment: ' + environment);
      if (!config || typeof config !== 'object' || Array.isArray(config)) {
        fail('Environment config must be an object.');
      }
      ws.environments[environment] = {
        ...structuredClone(config),
        updatedBy: actorId,
        updatedAt: new Date(now()).toISOString()
      };
      persist();
      return structuredClone(ws.environments[environment]);
    },

    getEnvironmentConfig(workspaceId, environment) {
      const ws = requireWorkspace(workspaceId);
      return ws.environments[environment] ? structuredClone(ws.environments[environment]) : null;
    },

    grantConnector({ workspaceId, appId, connectorOperation, actorId } = {}) {
      const ws = requireWorkspace(workspaceId);
      requireAdminActor(ws, actorId);
      id(appId, 'grant appId');
      if (typeof connectorOperation !== 'string' || !operationPattern.test(connectorOperation)) {
        fail('Use connector.operation syntax for connector grants.');
      }
      const existing = ws.connectorGrants[appId] ?? [];
      if (!existing.includes(connectorOperation)) ws.connectorGrants[appId] = [...existing, connectorOperation];
      persist();
      return [...ws.connectorGrants[appId]];
    },

    revokeConnectorGrant({ workspaceId, appId, connectorOperation, actorId } = {}) {
      const ws = requireWorkspace(workspaceId);
      requireAdminActor(ws, actorId);
      id(appId, 'grant appId');
      const existing = ws.connectorGrants[appId] ?? [];
      ws.connectorGrants[appId] = existing.filter(item => item !== connectorOperation);
      persist();
      return [...ws.connectorGrants[appId]];
    },

    setCredentialOwner({ workspaceId, appId, environment, connectorId, ownerRole, actorId } = {}) {
      const ws = requireWorkspace(workspaceId);
      requireAdminActor(ws, actorId);
      id(appId, 'appId');
      id(environment, 'environment');
      if (!envSet.has(environment)) fail('Unsupported environment: ' + environment);
      id(connectorId, 'connectorId');
      id(ownerRole, 'ownerRole');
      const key = ownerKey(appId, environment, connectorId);
      ws.credentialOwners[key] = {
        appId,
        environment,
        connectorId,
        ownerRole,
        assignedBy: actorId,
        assignedAt: new Date(now()).toISOString()
      };
      if (connectionStore?.getConnection({ workspaceId, appId, environment, connectorId })) {
        connectionStore.reconnect({ workspaceId, appId, environment, connectorId }, { ownerRole });
      }
      persist();
      return structuredClone(ws.credentialOwners[key]);
    },

    inviteMember({ workspaceId, email, roles, invitedBy } = {}) {
      const ws = requireWorkspace(workspaceId);
      requireAdminActor(ws, invitedBy);
      const cleanEmail = checkEmail(email, 'invite email');
      const cleanRoles = checkRoles(roles, 'invite roles');
      const inviteId = randomUUID();
      const token = randomBytes(24).toString('base64url');
      const createdMs = now();
      const expiresMs = createdMs + 7 * 86_400_000;
      state.invites[hashToken(token)] = {
        inviteId,
        workspaceId,
        email: cleanEmail,
        roles: cleanRoles,
        invitedBy,
        status: 'pending',
        createdAt: new Date(createdMs).toISOString(),
        expiresAt: expiresMs
      };
      persist();
      return { inviteId, token, workspaceId, email: cleanEmail, roles: cleanRoles, expiresAt: expiresMs };
    },

    acceptInvite({ token, userId } = {}) {
      text(token, 'invite token', 200);
      const hashed = hashToken(token.trim());
      const invite = state.invites[hashed];
      if (!invite || invite.status !== 'pending') fail('Invitation token is invalid or already used.');
      if (invite.expiresAt <= now()) fail('Invitation token has expired.');
      const ws = requireWorkspace(invite.workspaceId);
      const checked = checkedActor({ id: userId, roles: invite.roles });
      if (!checked) fail('Invalid userId for workspace membership.');
      const joinedAt = new Date(now()).toISOString();
      invite.status = 'accepted';
      invite.acceptedBy = checked.id;
      invite.acceptedAt = joinedAt;
      ws.members[checked.id] = {
        userId: checked.id,
        email: invite.email,
        roles: [...checked.roles],
        status: 'active',
        joinedAt
      };
      persist();
      const cookie = sessions ? sessions.issue({ actor: checked, tenantId: ws.workspaceId }) : null;
      return { member: structuredClone(ws.members[checked.id]), cookie };
    },

    updateMemberRoles({ workspaceId, userId, roles, updatedBy } = {}) {
      const ws = requireWorkspace(workspaceId);
      requireAdminActor(ws, updatedBy);
      text(userId, 'member userId', 120);
      const member = ws.members[userId];
      if (!member || member.status !== 'active') fail('Active workspace member not found: ' + userId);
      const nextRoles = checkRoles(roles, 'member roles');
      if (member.roles.includes('workspace-admin') && !nextRoles.includes('workspace-admin') && activeAdminCount(ws) <= 1) {
        fail('Cannot remove the workspace-admin role from the last workspace administrator.');
      }
      member.roles = nextRoles;
      member.updatedBy = updatedBy;
      member.updatedAt = new Date(now()).toISOString();
      persist();
      return structuredClone(member);
    },

    removeMember({ workspaceId, userId, removedBy } = {}) {
      const ws = requireWorkspace(workspaceId);
      requireAdminActor(ws, removedBy);
      text(userId, 'member userId', 120);
      const member = ws.members[userId];
      if (!member || member.status !== 'active') fail('Active workspace member not found: ' + userId);
      if (member.roles.includes('workspace-admin') && activeAdminCount(ws) <= 1) {
        fail('Cannot remove the last workspace administrator.');
      }
      member.status = 'removed';
      member.removedBy = removedBy;
      member.removedAt = new Date(now()).toISOString();
      const revokedSessions = sessions ? sessions.revokeActor(userId, workspaceId) : 0;
      persist();
      return { member: structuredClone(member), revokedSessions };
    },

    authenticateRequest(req, workspaceId) {
      if (!sessions) throw new Error('Workspace admin requires sessions to authenticate HTTP requests.');
      const ws = state.workspaces[workspaceId];
      if (!ws) return null;
      const membership = sessions.authenticateMembership(req, workspaceId);
      if (!membership) return null;
      const member = ws.members[membership.actor.id];
      if (!member || member.status !== 'active') return null;
      const liveActor = checkedActor({ id: member.userId, roles: member.roles });
      if (!liveActor) return null;
      return { tenantId: workspaceId, actor: liveActor };
    },

    authorizeConnector({ req, workspaceId, appId, connectorOperation, appDefinition = null } = {}) {
      const auth = this.authenticateRequest(req, workspaceId);
      if (!auth) return { allowed: false, actor: null, reason: 'Unauthenticated or removed workspace member.' };
      const ws = state.workspaces[workspaceId];
      const allowedOps = ws.connectorGrants[appId] ?? [];
      if (!allowedOps.includes(connectorOperation)) {
        return { allowed: false, actor: auth.actor, reason: 'Connector operation ' + connectorOperation + ' is not granted to ' + appId + '.' };
      }
      if (appDefinition && !canReadApp(appDefinition, auth.actor)) {
        return { allowed: false, actor: auth.actor, reason: 'Member roles lack read access for app ' + appId + '.' };
      }
      return { allowed: true, actor: auth.actor, reason: '' };
    },

    canManageConnection({ req, workspaceId, appId, environment, connectorId } = {}) {
      const auth = this.authenticateRequest(req, workspaceId);
      if (!auth) return { allowed: false, actor: null, reason: 'Unauthenticated or removed workspace member.' };
      const ws = state.workspaces[workspaceId];
      if (auth.actor.roles.includes('workspace-admin')) return { allowed: true, actor: auth.actor, reason: '' };
      const ownerRecord = ws.credentialOwners[ownerKey(appId, environment, connectorId)];
      const conn = connectionStore?.getConnection({ workspaceId, appId, environment, connectorId });
      const requiredRole = ownerRecord?.ownerRole ?? conn?.ownerRole ?? null;
      if (requiredRole && auth.actor.roles.includes(requiredRole)) {
        return { allowed: true, actor: auth.actor, reason: '' };
      }
      return {
        allowed: false,
        actor: auth.actor,
        reason: 'Requires workspace-admin or assigned credential owner role' + (requiredRole ? ' (' + requiredRole + ')' : '') + '.'
      };
    },

    listMembers(workspaceId) {
      const ws = requireWorkspace(workspaceId);
      return Object.values(ws.members).map(member => structuredClone(member));
    },

    getWorkspace(workspaceId) {
      const ws = requireWorkspace(workspaceId);
      return structuredClone(ws);
    }
  });
}
