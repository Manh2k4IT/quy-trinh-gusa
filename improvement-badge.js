// Report page: the number of software improvement suggestions waiting for Admin/CEO on their card.
(() => {
  const card = document.querySelector('[data-report-access="improvement"]');
  if (!card) return;
  fetch('/api/improvements', { credentials: 'same-origin', cache: 'no-store' })
    .then((response) => (response.ok ? response.json() : null))
    .then((data) => {
      if (!data?.canApprove) return;
      const waiting = data.items.filter((item) => item.status === 'pending').length;
      const badge = card.querySelector('[data-improvement-unread]');
      badge.querySelector('[data-improvement-unread-count]').textContent = waiting > 99 ? '99+' : String(waiting);
      badge.hidden = !waiting;
    })
    .catch(() => {});
})();
