import assert from 'node:assert/strict';

// HTTP fixtures submit the revision rendered for the selected queue row,
// just as a regular browser form does.
export function workflowFields(html, action, fields) {
  const route = action.split('?')[0];
  for (const match of html.matchAll(/<form\b[^>]*\baction="([^"]+)"[^>]*>([\s\S]*?)<\/form>/g)) {
    if (match[1].split('?')[0] !== route) continue;
    const revision = /name="_sintheto_revision" value="([a-f0-9]{64})"/.exec(match[2])?.[1];
    if (revision) return { ...fields, _sintheto_revision: revision };
  }
  assert.fail('No rendered decision form for ' + route);
}
