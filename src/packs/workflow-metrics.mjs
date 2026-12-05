import { esc } from '../render.mjs';

export const chartKinds = new Set(['bar', 'horizontalBar', 'donut']);

export function workflowCounts(states, records) {
  const totals = new Map(states.map(state => [state.id, 0]));
  for (const row of records) if (totals.has(row.state)) totals.set(row.state, totals.get(row.state) + 1);
  return states.map(state => ({ state: state.label, count: totals.get(state.id) }));
}

export function countsTable(rows, title) {
  return '<div class="entity-table"><table><caption>' + esc(title) + '</caption><thead><tr>' +
    '<th scope="col">Status</th><th scope="col">Count</th></tr></thead><tbody>' +
    rows.map(row => '<tr><th scope="row">' + esc(row.state) + '</th><td>' + row.count + '</td></tr>').join('') +
    '</tbody></table></div>';
}
