function wireDocFilter(input, container, statusEl) {
  if (!input || !container) return;
  const groups = [...container.querySelectorAll('[data-doc-group]')];
  input.addEventListener('input', () => {
    const query = input.value.trim().toLowerCase();
    let visibleCount = 0;
    for (const group of groups) {
      let groupVisible = 0;
      for (const item of group.querySelectorAll('[data-doc-item]')) {
        const text = (item.dataset.docTitle || item.textContent || '').toLowerCase();
        const match = !query || text.includes(query);
        item.hidden = !match;
        if (match) {
          groupVisible++;
          visibleCount++;
        }
      }
      group.hidden = groupVisible === 0;
    }
    if (statusEl) {
      statusEl.textContent = query ? visibleCount + (visibleCount === 1 ? ' guide' : ' guides') + ' matching' : '';
    }
  });
}

wireDocFilter(
  document.getElementById('docs-filter'),
  document.querySelector('.docs-sidebar'),
  document.getElementById('docs-filter-status')
);
wireDocFilter(
  document.getElementById('docs-filter-mobile'),
  document.querySelector('.docs-mobile-nav-body'),
  document.getElementById('docs-filter-status-mobile')
);

for (const button of document.querySelectorAll('[data-copy-code]')) {
  button.hidden = false;
  button.addEventListener('click', async () => {
    const code = button.closest('.doc-code')?.querySelector('pre code');
    if (!code) return;
    try {
      await navigator.clipboard?.writeText(code.textContent ?? '');
      const original = button.textContent;
      button.textContent = 'Copied';
      setTimeout(() => { button.textContent = original; }, 1600);
    } catch {
      button.textContent = 'Copy unavailable';
    }
  });
}
