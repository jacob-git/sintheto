import { fail, id, list, shape } from './validation.mjs';

const rolePattern = /^[a-z][a-z0-9-]{0,47}$/;
const actorPattern = /^[A-Za-z0-9][A-Za-z0-9_.:@-]{0,119}$/;

export function checkedActor(value) {
  if (!value || typeof value.id !== 'string' || !actorPattern.test(value.id) ||
      !Array.isArray(value.roles) || value.roles.length > 32 ||
      value.roles.some(role => typeof role !== 'string' || !rolePattern.test(role))) return null;
  return Object.freeze({ id: value.id, roles: Object.freeze([...new Set(value.roles)]) });
}
function roleList(roles, at) {
  list(roles, at);
  if (roles.length > 16 || new Set(roles).size !== roles.length) fail(at + ': use up to 16 distinct roles');
  for (const role of roles) id(role, at);
}
export function validateAppAccess(app) {
  if (!Object.hasOwn(app, 'access')) return;
  shape(app.access, ['readRoles', 'writeRoles'], 'app.access');
  roleList(app.access.readRoles, 'app.access.readRoles');
  roleList(app.access.writeRoles, 'app.access.writeRoles');
  if (app.access.writeRoles.some(role => !app.access.readRoles.includes(role))) fail('app.access write roles must also have read access');
}
export function validateWorkflowAccess(block, at) {
  if (!Object.hasOwn(block, 'access')) return;
  shape(block.access, ['submitRoles', 'reviewRoles'], at + '.access');
  roleList(block.access.submitRoles, at + '.access.submitRoles');
  roleList(block.access.reviewRoles, at + '.access.reviewRoles');
  if (block.events || block.durable?.timers) fail(at + ': protected workflows do not support automatic state changes');
}
export function validateAccessLinks(block, app, at) {
  if (!block.access) return;
  if (!app.access) fail(at + ': protected workflow requires app-level access');
  if ([...block.access.submitRoles, ...block.access.reviewRoles].some(role => !app.access.writeRoles.includes(role))) {
    fail(at + ': workflow roles must be allowed to write this app');
  }
}
export const hasRole = (actor, roles) => Boolean(actor && roles.some(role => actor.roles.includes(role)));
export const canReadApp = (app, actor) => !app.access || hasRole(actor, app.access.readRoles);
export const canWriteApp = (app, actor) => !app.access || hasRole(actor, app.access.writeRoles);
export const canSubmit = (block, actor) => !block.access || hasRole(actor, block.access.submitRoles);
export function canReview(block, actor, row) {
  if (!block.access) return true;
  return hasRole(actor, block.access.reviewRoles) && typeof row.createdBy === 'string' &&
    actorPattern.test(row.createdBy) && actor.id !== row.createdBy;
}
export function filterWorkflowRecords(block, rows, actor) {
  if (!block?.access) return rows;
  if (hasRole(actor, block.access.reviewRoles)) return rows;
  if (!actor || !hasRole(actor, block.access.submitRoles)) return [];
  return rows.filter(row => row.createdBy === actor.id);
}
