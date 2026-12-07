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

export const sinthetoMark = '<svg width="36" height="36" viewBox="0 0 40 40" fill="none" aria-hidden="true"><rect width="40" height="40" rx="11" fill="#241d43"/><path d="m9 16 11-6 11 6-11 6-11-6Z" stroke="#e5ddff" stroke-width="1.55" stroke-linejoin="round"/><path d="m10 22 10 5.5L30 22m-20 5 10 5.5L30 27" stroke="#e5ddff" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"/></svg>';
