// Trang tự cập nhật theo sự kiện, không hỏi server theo chu kỳ:
// - dữ liệu đổi (sự kiện "gusa:live" do admin-menu.js gom từ kênh trực tiếp): tải lại ngay; tab đang ẩn thì để dành tới khi quay lại;
// - quay lại tab: tải lại nếu đã lỡ thay đổi hoặc đã lâu chưa tải;
// - mất kết nối rồi nối lại: admin-menu.js báo "all" để tải lại một lần.
window.gusaAutoRefresh = (refresh, kinds = ['proposals']) => {
  let stale = false;
  let lastRun = Date.now();
  const run = () => {
    stale = false;
    lastRun = Date.now();
    Promise.resolve().then(refresh).catch(() => {});
  };
  document.addEventListener('gusa:live', (event) => {
    const changed = event.detail?.kinds || [];
    if (!changed.includes('all') && !changed.some((kind) => kinds.includes(kind))) return;
    if (document.hidden) stale = true;
    else run();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && (stale || Date.now() - lastRun > 30000)) run();
  });
};
