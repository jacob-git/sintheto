const filterInput = document.getElementById('docs-filter');
const filterStatus = document.getElementById('docs-filter-status');

if (filterInput) {
  const groups = [...document.querySelectorAll('.docs-sidebar [data-doc-group]')];
  const updateFilter = () => {
    const query = filterInput.value.trim().toLowerCase();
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
    if (filterStatus) {
      filterStatus.textContent = query ? visibleCount + (visibleCount === 1 ? ' guide' : ' guides') + ' matching' : '';
    }
  };
  filterInput.addEventListener('input', updateFilter);
}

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
