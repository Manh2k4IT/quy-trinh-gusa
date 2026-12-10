/*
From Uiverse.io by Novaxlo - https://uiverse.io/Novaxlo/kind-snail-5
MIT License, Copyright (c) Novaxlo (Novaxlo)

Capybara loader for every page of the app (styles in capybara-loader.css):
- a whole-page cover while a page opens, and while the next page opens after clicking a link;
- a small capybara in every "Đang tải..." placeholder, until the page puts the real content there.
Loaded in <head> so the cover is up before the page draws.
*/
(() => {
  const drawing = '<div class="gusa-capy-loader" aria-hidden="true"><div class="gusa-capy-body"><div class="gusa-capy-head"><div class="gusa-capy-ear"><div class="gusa-capy-ear-inner"></div></div><div class="gusa-capy-ear"></div><div class="gusa-capy-mouth"><div class="gusa-capy-lip"></div><div class="gusa-capy-lip"></div></div><div class="gusa-capy-eye"></div><div class="gusa-capy-eye"></div></div><div class="gusa-capy-leg"></div><div class="gusa-capy-leg2"></div><div class="gusa-capy-leg2"></div><div class="gusa-capy-torso"></div></div><div class="gusa-capy-track"><div class="gusa-capy-line"></div></div></div>';

  // ---------------------------------------------------------------- whole-page cover
  const cover = document.createElement('div');
  cover.className = 'gusa-capy-page is-visible';
  if (localStorage.getItem('gusa-theme') === 'dark') cover.classList.add('is-dark');
  cover.setAttribute('role', 'status');
  cover.innerHTML = `${drawing}<p class="gusa-capy-page-text">Đang tải...</p>`;
  const hide = () => cover.classList.remove('is-visible');
  const show = () => {
    cover.classList.toggle('is-dark', document.body?.dataset.theme === 'dark' || localStorage.getItem('gusa-theme') === 'dark');
    cover.classList.add('is-visible');
  };

  const mount = () => {
    if (document.body) { document.body.append(cover); return true; }
    return false;
  };
  if (!mount()) {
    const watcher = new MutationObserver(() => { if (mount()) watcher.disconnect(); });
    watcher.observe(document.documentElement, { childList: true });
  }
  // Gỡ màn che ngay khi nội dung trang đã dựng xong, không đợi ảnh, âm thanh hay font tải hết.
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', hide, { once: true });
  else hide();
  window.addEventListener('load', hide);
  // Never leave the page covered, even if something is slow.
  setTimeout(hide, 4000);
  // Coming back with the browser's Back button shows the page as it was.
  window.addEventListener('pageshow', (event) => { if (event.persisted) hide(); });

  // Clicking a link to another page of the app covers this one until the next page arrives.
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
    if (!link || link.target && link.target !== '_self' || link.hasAttribute('download')) return;
    const url = new URL(link.href, location.href);
    if (url.origin !== location.origin || url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/')) return;
    if (url.pathname === location.pathname && url.search === location.search) return;
    if (!/\.html$|\/$/.test(url.pathname)) return;
    show();
    setTimeout(hide, 8000);
  });

  // ---------------------------------------------------------------- "Đang tải..." placeholders
  // Block placeholders only: list empties and status lines. Not buttons, names or uploads ("Đang tải lên").
  const placeholders = [
    '.notification-empty', '.announcement-empty', '.library-empty', '.kpi-empty', '.salary-empty', '.wr-empty',
    '.online-report-empty', '.attendance-empty-state', '.recruit-hint', '.recruit-status', '.production-status',
    '[data-proposal-choice-status]', '[data-report-choice-status]', '.report-empty', '.proposal-list-empty',
  ].join(',');
  const loading = (text) => /^Đang tải(?! lên)/.test(text.trim());

  function refresh(element) {
    const loader = element.querySelector(':scope > .gusa-capy-loader');
    const text = (loader ? [...element.childNodes].filter((node) => node !== loader).map((node) => node.textContent).join('') : element.textContent);
    if (loading(text)) {
      if (!loader) {
        element.insertAdjacentHTML('afterbegin', drawing);
        element.classList.add('gusa-capy-inline');
        if (element.closest('.notification-menu, .notification-list')) element.classList.add('is-tiny');
      }
    } else if (element.classList.contains('gusa-capy-inline')) {
      loader?.remove();
      element.classList.remove('gusa-capy-inline', 'is-tiny');
    }
  }

  let queued = false;
  const scan = () => {
    queued = false;
    document.querySelectorAll(placeholders).forEach(refresh);
  };
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(scan); } };
  document.addEventListener('DOMContentLoaded', () => {
    scan();
    new MutationObserver(queue).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
})();
