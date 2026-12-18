'use strict';
document.getElementById('pair-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = document.getElementById('err');
  err.textContent = '';
  const code = document.getElementById('code').value;
  try {
    const res = await fetch('/api/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '연결하지 못했어요.');
    location.href = '/#chat';
  } catch (ex) {
    err.textContent = ex.message;
  }
});
