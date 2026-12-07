import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';

function markdownFiles() {
  const roots = ['README.md', 'SECURITY.md', 'CONTRIBUTING.md'];
  const docFiles = readdirSync('docs')
    .filter(name => name.endsWith('.md'))
    .map(name => join('docs', name));
  return [...roots, ...docFiles];
}

test('onboarding docs, operator guides, and markdown relative links resolve to existing files', () => {
  for (const required of [
    'docs/getting-started-author.md',
    'docs/getting-started-operator.md',
    'docs/support.md',
    'docs/data-security-policy.md',
    'docs/operations-runbook.md',
    'docs/operational-limits.md',
    'docs/workspace-admin.md',
    'docs/compatibility.md'
  ]) {
    assert.equal(existsSync(required), true, 'Missing required doc file: ' + required);
  }

  const linkPattern = /\[[^\]]+\]\(([^)]+)\)/g;
  const broken = [];
  for (const file of markdownFiles()) {
    const content = readFileSync(file, 'utf8');
    // Strip fenced code blocks before matching markdown links cleanly.
    const cleanContent = content.replace(/```[\s\S]*?```/g, '');
    for (const match of cleanContent.matchAll(linkPattern)) {
      const target = match[1].trim();
      if (!target || target.startsWith('#') || /^[a-z]+:/i.test(target)) continue;
      const relativeFile = target.split('#')[0];
      if (!relativeFile) continue;
      const resolvedPath = resolve(dirname(file), relativeFile);
      if (!existsSync(resolvedPath)) {
        broken.push(file + ' -> ' + target + ' (' + resolvedPath + ')');
      }
    }
  }
  assert.deepEqual(broken, [], 'Broken relative documentation links: ' + broken.join('; '));
});
