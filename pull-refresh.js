/*
Vuốt xuống để tải lại trang trên điện thoại.
Trang cuộn trong khung nội dung (thân trang bị khóa cuộn), nên trình duyệt và app không tự làm được việc này.
Chỉ chạy khi vuốt từ chỗ mọi khung cuộn đều đang ở trên cùng; kéo đủ xa rồi thả tay thì trang tải lại.
*/
(() => {
  if (window.__gusaPullRefresh) return;
  window.__gusaPullRefresh = true;
  if (!('ontouchstart' in window) && !(navigator.maxTouchPoints > 0)) return;

  const THRESHOLD = 72; // khoảng kéo (px) để tải lại
  const MAX_PULL = 110;
  let startX = 0;
  let startY = 0;
  let pulling = false;
  let tracking = false;
  let distance = 0;
  let indicator = null;

  const css = `
.gusa-ptr { position: fixed; top: 0; left: 50%; z-index: 2147483000; display: grid; width: 40px; height: 40px; place-items: center; margin-left: -20px; border-radius: 50%; color: #1e4f8a; background: #fff; box-shadow: 0 4px 14px rgba(15, 30, 50, .18); pointer-events: none; opacity: 0; transform: translateY(-48px); }
.gusa-ptr svg { width: 22px; height: 22px; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
.gusa-ptr.is-ready { color: #fff; background: #1e4f8a; }
.gusa-ptr.is-loading svg { animation: gusa-ptr-spin .8s linear infinite; }
.gusa-ptr.is-back { transition: transform .2s ease, opacity .2s ease; }
body[data-theme="dark"] .gusa-ptr { color: #9cc3ff; background: #1f2b3b; }
body[data-theme="dark"] .gusa-ptr.is-ready { color: #0f1722; background: #9cc3ff; }
@keyframes gusa-ptr-spin { to { transform: rotate(360deg); } }
@media print { .gusa-ptr { display: none; } }
`;

  function ensureIndicator() {
    if (indicator) return indicator;
    const style = document.createElement('style');
    style.textContent = css;
    document.head.append(style);
    indicator = document.createElement('div');
    indicator.className = 'gusa-ptr';
    indicator.setAttribute('aria-hidden', 'true');
    indicator.innerHTML = '<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/></svg>';
    document.body.append(indicator);
    return indicator;
  }

  // Mọi khung cuộn chứa điểm chạm (và cả trang) phải đang ở trên cùng.
  function atTop(target) {
    for (let node = target; node && node !== document.documentElement; node = node.parentElement) {
      if (node.scrollTop > 0) return false;
    }
    return (document.scrollingElement?.scrollTop || 0) <= 0;
  }

  function blocked(target) {
    if (!(target instanceof Element)) return true;
    // Không bắt khi đang nhập liệu, kéo thả, ký tên, xem bản đồ/khung chọn, hoặc có hộp thoại đang mở.
    if (target.closest('input, textarea, select, [contenteditable="true"], canvas, iframe, [draggable="true"], [data-no-pull-refresh], dialog[open], [role="dialog"], .modal, .modal-backdrop')) return true;
    if (document.querySelector('dialog[open]')) return true;
    return false;
  }

  function render() {
    const el = ensureIndicator();
    const pull = Math.min(distance, MAX_PULL);
    el.classList.remove('is-back');
    el.classList.toggle('is-ready', pull >= THRESHOLD);
    el.style.opacity = String(Math.min(1, pull / THRESHOLD));
    el.style.transform = `translateY(${pull * 0.8 - 20}px) rotate(${pull * 3}deg)`;
  }

  function reset() {
    if (!indicator) return;
    indicator.classList.add('is-back');
    indicator.classList.remove('is-ready');
    indicator.style.opacity = '0';
    indicator.style.transform = 'translateY(-48px)';
  }

  document.addEventListener('touchstart', (event) => {
    tracking = false;
    pulling = false;
    distance = 0;
    if (event.touches.length !== 1 || blocked(event.target) || !atTop(event.target)) return;
    tracking = true;
    startX = event.touches[0].clientX;
    startY = event.touches[0].clientY;
  }, { passive: true });

  document.addEventListener('touchmove', (event) => {
    if (!tracking) return;
    const dx = event.touches[0].clientX - startX;
    const dy = event.touches[0].clientY - startY;
    if (!pulling) {
      if (dy < 8) { if (dy < -4 || Math.abs(dx) > 10) tracking = false; return; }
      if (Math.abs(dx) > dy) { tracking = false; return; } // vuốt ngang: bỏ qua
      pulling = true;
    }
    distance = Math.max(0, dy * 0.6);
    render();
  }, { passive: true });

  const finish = () => {
    if (!tracking) return;
    tracking = false;
    if (pulling && distance >= THRESHOLD) {
      const el = ensureIndicator();
      el.classList.add('is-loading', 'is-ready');
      el.style.opacity = '1';
      el.style.transform = `translateY(${THRESHOLD * 0.8 - 20}px)`;
      window.location.reload();
      return;
    }
    pulling = false;
    reset();
  };
  document.addEventListener('touchend', finish, { passive: true });
  document.addEventListener('touchcancel', () => { tracking = false; pulling = false; reset(); }, { passive: true });
})();
