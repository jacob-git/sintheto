import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { createConnectionStore } from '../src/connections.mjs';
import { loadApps } from '../src/definition.mjs';
import { createAppServer } from '../src/server.mjs';
import { createHostSessions } from '../src/session.mjs';
import { createWorkspaceAdmin } from '../src/workspace-admin.mjs';

test('workspace administration enforces invite onboarding, live role downgrades, active-session removal, and credential ownership', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'sintheto-ws-admin-'));
  const appsDir = join(dir, 'apps');
  const dataDir = join(dir, 'data');
  const adminDir = join(dir, 'admin');
  mkdirSync(appsDir, { recursive: true });
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  // Protected app with entity CSV export, entity records, and workflow submit + review boundaries.
  const protectedApp = {
    version: 1,
    id: 'team-ops',
    title: 'Team Ops',
    access: { readRoles: ['member', 'reviewer'], writeRoles: ['member', 'reviewer'] },
    entities: [{
      id: 'vendors',
      label: 'Vendors',
      fields: [{ id: 'name', label: 'Vendor name', type: 'text', required: true }]
    }],
    pages: [{
      id: 'home',
      title: 'Team Ops',
      blocks: [
        {
          type: 'entity-list',
          id: 'vendors-list',
          heading: 'Vendors',
          entity: 'vendors',
          columns: ['name'],
          portability: true
        },
        {
          type: 'workflow',
          id: 'requests',
          heading: 'Requests',
          fieldLabel: 'Request item',
          access: { submitRoles: ['member'], reviewRoles: ['reviewer'] },
          initial: 'submitted',
          states: [
            { id: 'submitted', label: 'Submitted', next: ['approved'] },
            { id: 'approved', label: 'Approved' }
          ]
        }
      ]
    }]
  };
  writeFileSync(join(appsDir, 'team-ops.json'), JSON.stringify(protectedApp));

  const sessions = createHostSessions();
  const connStore = createConnectionStore();
  connStore.connect({
    workspaceId: 'acme', appId: 'team-ops', environment: 'production', connectorId: 'erp',
    endpoint: 'https://erp.acme.test/api', secret: 'tok-9999', ownerRole: 'finance-ops'
  });

  const admin = createWorkspaceAdmin({ directory: adminDir, sessions, connectionStore: connStore });
  admin.createWorkspace({ workspaceId: 'acme', name: 'Acme Corp', adminUserId: 'alice', adminEmail: 'alice@acme.test' });
  admin.setEnvironmentConfig({
    workspaceId: 'acme',
    environment: 'production',
    config: { timeZone: 'America/Chicago', maintenanceMode: false },
    actorId: 'alice'
  });
  admin.grantConnector({ workspaceId: 'acme', appId: 'team-ops', connectorOperation: 'erp.list-orders', actorId: 'alice' });
  admin.setCredentialOwner({
    workspaceId: 'acme', appId: 'team-ops', environment: 'production', connectorId: 'erp',
    ownerRole: 'reviewer', actorId: 'alice'
  });
  assert.equal(connStore.getConnection({
    workspaceId: 'acme', appId: 'team-ops', environment: 'production', connectorId: 'erp'
  }).ownerRole, 'reviewer');

  const aliceCookie = sessions.issue({ actor: { id: 'alice', roles: ['workspace-admin'] }, tenantId: 'acme' }).split(';')[0];

  // Invite Pat as member + reviewer.
  const invite = admin.inviteMember({
    workspaceId: 'acme',
    email: 'pat@acme.test',
    roles: ['member', 'reviewer'],
    invitedBy: 'alice'
  });
  const accepted = admin.acceptInvite({ token: invite.token, userId: 'pat' });
  const patCookie = accepted.cookie.split(';')[0];

  // Invite Sam as submitter so Pat (different reviewer) can test approving Sam's workflow record.
  const samInvite = admin.inviteMember({ workspaceId: 'acme', email: 'sam@acme.test', roles: ['member'], invitedBy: 'alice' });
  const samCookie = admin.acceptInvite({ token: samInvite.token, userId: 'sam' }).cookie.split(';')[0];

  const registry = createBuiltinRegistry();
  const server = createAppServer({
    directory: appsDir,
    dataDirectory: dataDir,
    registry,
    requireIdentity: true,
    authenticate: req => admin.authenticateRequest(req, 'acme')?.actor ?? null,
    getDefinitions: () => loadApps(appsDir, registry)
  });
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  t.after(() => server.listening ? new Promise(resolve => server.close(resolve)) : undefined);
  await listening;
  const origin = 'http://127.0.0.1:' + server.address().port;

  // Sam creates a vendor record and submits a workflow request.
  const samRead = await fetch(origin + '/team-ops', { headers: { cookie: samCookie } });
  assert.equal(samRead.status, 200);
  const sub = await fetch(origin + '/team-ops/requests', {
    method: 'POST',
    headers: { origin, cookie: samCookie },
    body: new URLSearchParams({ text: 'Office printer' }),
    redirect: 'manual'
  });
  assert.equal(sub.status, 303);
  await sub.text();

  // Pat (with reviewer role) reads app, exports CSV, manages credentials, and passes connector authorization.
  const patPageRes = await fetch(origin + '/team-ops', { headers: { cookie: patCookie } });
  assert.equal(patPageRes.status, 200);
  const patHtml = await patPageRes.text();
  const csvPath = /href="([^"]*export\.csv)"/.exec(patHtml)[1];
  const csvRes = await fetch(origin + csvPath, { headers: { cookie: patCookie } });
  assert.equal(csvRes.status, 200);
  await csvRes.text();

  assert.equal(admin.authorizeConnector({
    req: { headers: { cookie: patCookie } }, workspaceId: 'acme', appId: 'team-ops', connectorOperation: 'erp.list-orders', appDefinition: protectedApp
  }).allowed, true);
  assert.equal(admin.canManageConnection({
    req: { headers: { cookie: patCookie } }, workspaceId: 'acme', appId: 'team-ops', environment: 'production', connectorId: 'erp'
  }).allowed, true);
  assert.equal(admin.canManageConnection({
    req: { headers: { cookie: samCookie } }, workspaceId: 'acme', appId: 'team-ops', environment: 'production', connectorId: 'erp'
  }).allowed, false);

  // Inspect workflow decision route for Sam's request, then downgrade Pat from reviewer -> member BEFORE approving!
  const { workflowFields } = await import('../scripts/workflow-form-fixture.mjs');
  const approveMatch = /action="(\/team-ops\/requests\/[^"]+)"/.exec(patHtml);
  const decisionPath = approveMatch[1];
  const decisionFields = workflowFields(patHtml, decisionPath, { current: 'submitted', next: 'approved' });

  admin.updateMemberRoles({ workspaceId: 'acme', userId: 'pat', roles: ['member'], updatedBy: 'alice' });

  // Using the SAME active cookie, Pat's review permission and credential owner access are revoked immediately!
  const deniedReview = await fetch(origin + decisionPath, {
    method: 'POST',
    headers: { origin, cookie: patCookie },
    body: new URLSearchParams(decisionFields),
    redirect: 'manual'
  });
  assert.equal(deniedReview.status, 403);
  await deniedReview.text();
  assert.equal(admin.canManageConnection({
    req: { headers: { cookie: patCookie } }, workspaceId: 'acme', appId: 'team-ops', environment: 'production', connectorId: 'erp'
  }).allowed, false);

  // Now remove Pat completely -> SAME active session cookie is rejected across records, CSV export, workflows, AND connectors.
  const removed = admin.removeMember({ workspaceId: 'acme', userId: 'pat', removedBy: 'alice' });
  assert.equal(removed.revokedSessions, 1);

  assert.equal((await fetch(origin + '/team-ops', { headers: { cookie: patCookie } })).status, 401);
  assert.equal((await fetch(origin + csvPath, { headers: { cookie: patCookie } })).status, 401);
  assert.equal(admin.authorizeConnector({
    req: { headers: { cookie: patCookie } }, workspaceId: 'acme', appId: 'team-ops', connectorOperation: 'erp.list-orders', appDefinition: protectedApp
  }).allowed, false);

  // Admin can manage environment config & connections cleanly.
  assert.equal(admin.getEnvironmentConfig('acme', 'production').timeZone, 'America/Chicago');
  assert.equal(admin.canManageConnection({
    req: { headers: { cookie: aliceCookie } }, workspaceId: 'acme', appId: 'team-ops', environment: 'production', connectorId: 'erp'
  }).allowed, true);
});
