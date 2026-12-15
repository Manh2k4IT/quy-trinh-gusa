/*
Gom các lệnh đọc trùng nhau trên cùng một trang (máy chủ chèn file này vào <head> của mọi trang).
Menu, chuông, nút công việc và trang hiện tại thường cùng hỏi /api/me, /api/notifications...
ngay lúc mở trang: lệnh đầu đi tới máy chủ, các lệnh sau dùng lại đúng câu trả lời đó.
Kết quả chỉ dùng lại trong 2 giây, và bỏ ngay khi có thay đổi (sự kiện trực tiếp, quay lại tab,
hoặc bất kỳ lệnh ghi nào), nên không bao giờ hiện dữ liệu cũ.
*/
(() => {
  if (window.__gusaSharedFetch || typeof window.fetch !== 'function') return;
  window.__gusaSharedFetch = true;
  const sharedPaths = new Set(['/api/me', '/api/notifications', '/api/report-notifications', '/api/production/count', '/api/menu-visibility']);
  const reuseMs = 2000;
  const entries = new Map();
  const originalFetch = window.fetch.bind(window);
  const forget = () => entries.clear();

  window.fetch = (input, init) => {
    if (typeof input !== 'string' && !(input instanceof URL)) {
      if (input?.method && input.method.toUpperCase() !== 'GET') forget();
      return originalFetch(input, init);
    }
    const method = String(init?.method || 'GET').toUpperCase();
    if (method !== 'GET') {
      forget();
      return originalFetch(input, init);
    }
    let key = '';
    try {
      const url = new URL(String(input), location.href);
      if (url.origin === location.origin && !url.search && sharedPaths.has(url.pathname)) key = url.pathname;
    } catch {}
    if (!key || init?.signal) return originalFetch(input, init);
    const entry = entries.get(key);
    if (entry && (entry.pending || Date.now() - entry.at < reuseMs)) return entry.promise.then((response) => response.clone());
    const next = { pending: true, at: 0 };
    next.promise = originalFetch(input, init).then((response) => {
      next.pending = false;
      next.at = Date.now();
      if (!response.ok) entries.delete(key);
      return response;
    }, (error) => {
      entries.delete(key);
      throw error;
    });
    entries.set(key, next);
    return next.promise.then((response) => response.clone());
  };

  // Có thay đổi thì lần đọc kế tiếp phải lấy dữ liệu mới. Đăng ký sớm nhất nên chạy trước mọi trình nghe khác.
  document.addEventListener('gusa:live', forget);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) forget(); });
})();
