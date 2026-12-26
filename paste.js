const box = document.getElementById('text');
const start = document.getElementById('start');
box.addEventListener('input', () => { start.disabled = !box.value.trim(); });
start.addEventListener('click', () => globalThis.__focusReader.openText(box.value));
