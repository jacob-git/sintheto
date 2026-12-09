export const uiFont = 'system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif';

export const lightPalette = Object.freeze({
  canvas: '#f8f7fb', surface: '#ffffff', text: '#211b34', muted: '#595568',
  border: '#e7e3ef', inputBorder: '#8e829e', accent: '#5234bc',
  accentSurface: '#f1ebfc', accentText: '#412594', focus: '#5234bc',
  successSurface: '#e3f4ea', successText: '#14532d',
  warningSurface: '#fef3d6', warningText: '#783f04',
  dangerSurface: '#fde8e8', dangerText: '#9b1c1c',
  radius: 16
});

export function appMonogram(title = '') {
  const words = String(title).trim().match(/[\p{L}\p{N}]+/gu) ?? [];
  if (!words.length) return 'A';
  if (words.length === 1) return words[0][0].toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

const dangerTerms = new Set([
  'blocked', 'declined', 'rejected', 'failed', 'cancelled', 'canceled', 'escalation', 'critical', 'urgent'
]);
const warningTerms = new Set([
  'escalated-review', 'escalated', 'release-review', 'launch-review', 'verification',
  'flagged', 'reported', 'in-repair', 'waitlisted', 'manager-review', 'overdue',
  'priority', 'time sensitive', 'high'
]);
const successTerms = new Set([
  'approved', 'released', 'ready', 'resolved', 'handed-off', 'confirmed',
  'completed', 'done', 'checked-in', 'closed'
]);

export function semanticTone(value) {
  const normalized = String(value ?? '').trim().toLowerCase();
  if (!normalized) return '';
  if (dangerTerms.has(normalized)) return 'danger';
  if (warningTerms.has(normalized)) return 'warning';
  if (successTerms.has(normalized)) return 'success';
  return '';
}

const iconSvg = body =>
  '<svg class="app-nav-icon" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';

function blockTypes(blocks = []) {
  const types = new Set();
  for (const block of blocks) {
    if (!block?.type) continue;
    types.add(block.type);
    if (Array.isArray(block.blocks)) {
      for (const type of blockTypes(block.blocks)) types.add(type);
    }
  }
  return types;
}

export function navIcon(page = {}) {
  const id = String(page.id ?? '').toLowerCase();
  const types = blockTypes(page.blocks);
  if (id === 'home' || types.has('operations-overview')) {
    return iconSvg('<rect x="2" y="2" width="5" height="5" rx="1"/><rect x="9" y="2" width="5" height="5" rx="1"/><rect x="2" y="9" width="5" height="5" rx="1"/><rect x="9" y="9" width="5" height="5" rx="1"/>');
  }
  if (/(^|-)(intake|add|plan|new)(-|$)/.test(id) || (id === 'register' && (types.has('form') || types.has('workflow-intake'))) ||
      ((types.has('workflow-intake') || types.has('form')) && !types.has('records'))) {
    return iconSvg('<rect x="2" y="2" width="12" height="12" rx="2"/><path d="M8 5.2v5.6M5.2 8h5.6"/>');
  }
  if (/(requests|queue|maintenance)/.test(id) || types.has('workflow')) {
    return iconSvg('<path d="M2.5 9.5h3.3l1.1 1.8h2.2l1.1-1.8h3.3"/><rect x="2.5" y="2.5" width="11" height="11" rx="2"/>');
  }
  if (/(register|history|log)/.test(id) || types.has('records')) {
    return iconSvg('<path d="M5.5 4.2h8M5.5 8h8M5.5 11.8h8M2.5 4.2h.5M2.5 8h.5M2.5 11.8h.5"/>');
  }
  if (/(equipment|roster|assets|locations|directory)/.test(id) || types.has('browse-detail') || types.has('entity-list')) {
    return iconSvg('<rect x="2" y="3" width="12" height="10" rx="1.8"/><path d="M2 6.8h12M6.2 6.8v6.2"/>');
  }
  if (/(assignments|checklist)/.test(id)) {
    return iconSvg('<rect x="2" y="2" width="12" height="12" rx="2"/><path d="m5.2 8.2 2 2 3.8-4"/>');
  }
  if (/(edit|organize|settings)/.test(id)) {
    return iconSvg('<path d="M2.5 4.8h11M2.5 11.2h11"/><circle cx="6" cy="4.8" r="1.4"/><circle cx="10.5" cy="11.2" r="1.4"/>');
  }
  return iconSvg('<path d="M3.2 2.5h6.5l3.1 3.1v7.9a1 1 0 0 1-1 1H3.2a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1Z"/><path d="M9.5 2.5v3.2h3.3M5 8.5h6M5 11h4"/>');
}

const actionSvg = body =>
  '<svg class="action-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';

export function actionIcon(tone = '') {
  if (tone === 'success') {
    return actionSvg('<circle cx="8" cy="8" r="6.2"/><path d="m5.4 8.2 1.8 1.8 3.6-3.8"/>');
  }
  if (tone === 'danger') {
    return actionSvg('<circle cx="8" cy="8" r="6.2"/><path d="m5.8 5.8 4.4 4.4M10.2 5.8l-4.4 4.4"/>');
  }
  if (tone === 'assign') {
    return actionSvg('<circle cx="6.2" cy="5.5" r="2.3"/><path d="M2.2 13a4 4 0 0 1 8 0M12.5 5.2v4M10.5 7.2h4"/>');
  }
  return actionSvg('<circle cx="8" cy="8" r="6.2"/><path d="M6 8h4M8.4 6l2 2-2 2"/>');
}

export const sinthetoMark = '<svg width="36" height="36" viewBox="0 0 40 40" fill="none" aria-hidden="true"><rect width="40" height="40" rx="11" fill="#241d43"/><path d="m9 16 11-6 11 6-11 6-11-6Z" stroke="#e5ddff" stroke-width="1.55" stroke-linejoin="round"/><path d="m10 22 10 5.5L30 22m-20 5 10 5.5L30 27" stroke="#e5ddff" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"/></svg>';
