const copy = document.getElementById('copy-json');
const json = document.getElementById('blueprint-json');
const status = document.getElementById('copy-status');

copy.hidden = false;
copy.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(json.textContent);
    status.textContent = 'JSON copied.';
  } catch {
    status.textContent = 'Clipboard unavailable. Use Download JSON or select the code to copy it.';
  }
});
