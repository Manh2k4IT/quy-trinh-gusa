/*
Trang trí Giáng sinh: dây đèn nhấp nháy trên đầu trang, tuyết rơi nhẹ, mũ Noel trên logo.
Tự bật từ 01/12 đến 01/01. Bấm lời chúc trên thanh đầu trang để gọi xe tuần lộc.
Không chặn thao tác: mọi lớp trang trí đều pointer-events: none. Người dùng chọn giảm chuyển động thì không có tuyết.
*/
(() => {
  const now = new Date();
  const inSeason = now.getMonth() === 11 || (now.getMonth() === 0 && now.getDate() === 1);
  if (!inSeason || window.__gusaChristmas) return;
  window.__gusaChristmas = true;

  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const santaGif = 'https://blogger.googleusercontent.com/img/b/R29vZ2xl/AVvXsEg-jvQ-w9geFeGks1mnKhC7dsfcLSHHIp0wqwDdXh7aF8BzOhwvxAiIP1-TIfv4hJeWIHOjmzJgHZCaXkWuwawDMUiGl3U2a7nGIldZaoQ4WaHlGt2eBmGPwFVtvRiWCCvFIj-71JJCrlY/';
  const bulbColors = ['#e5484d', '#f5b83d', '#30a46c', '#3e8ef7', '#f76b15'];

  const css = `
/* Thanh menu bên trái kiểu Noel: nền xanh thông chuyển đỏ rượu, chữ sáng dễ đọc, cây thông ở dưới */
html body .sidebar { isolation: isolate; border-right-color: rgba(255,255,255,.08) !important; background: linear-gradient(180deg, #0f3a2b 0%, #12402f 42%, #2c2a26 72%, #4a1d26 100%) !important; color: #eef3ee; }
@media (min-width: 601px) { html body .sidebar { position: relative; } }
html body .sidebar::after { content: ''; position: absolute; inset: 0 0 65px 0; z-index: -1; pointer-events: none; background: url('data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%20240%20760%22%20preserveAspectRatio%3D%22xMidYMax%20slice%22%3E%3Ccircle%20cx%3D%2220%22%20cy%3D%2240%22%20r%3D%221.8%22%20fill%3D%22%23ffffff%22%20opacity%3D%220.55%22%2F%3E%3Ccircle%20cx%3D%22205%22%20cy%3D%2270%22%20r%3D%221.1%22%20fill%3D%22%23ffffff%22%20opacity%3D%220.35%22%2F%3E%3Ccircle%20cx%3D%22150%22%20cy%3D%22160%22%20r%3D%221.1%22%20fill%3D%22%23ffffff%22%20opacity%3D%220.55%22%2F%3E%3Ccircle%20cx%3D%2245%22%20cy%3D%22250%22%20r%3D%221.8%22%20fill%3D%22%23ffffff%22%20opacity%3D%220.35%22%2F%3E%3Ccircle%20cx%3D%22215%22%20cy%3D%22330%22%20r%3D%221.1%22%20fill%3D%22%23ffffff%22%20opacity%3D%220.55%22%2F%3E%3Ccircle%20cx%3D%22100%22%20cy%3D%22380%22%20r%3D%221.1%22%20fill%3D%22%23ffffff%22%20opacity%3D%220.35%22%2F%3E%3Ccircle%20cx%3D%2225%22%20cy%3D%22470%22%20r%3D%221.8%22%20fill%3D%22%23ffffff%22%20opacity%3D%220.55%22%2F%3E%3Ccircle%20cx%3D%22180%22%20cy%3D%22530%22%20r%3D%221.1%22%20fill%3D%22%23ffffff%22%20opacity%3D%220.35%22%2F%3E%3Ccircle%20cx%3D%22125%22%20cy%3D%2290%22%20r%3D%221.1%22%20fill%3D%22%23ffffff%22%20opacity%3D%220.55%22%2F%3E%3Ccircle%20cx%3D%2270%22%20cy%3D%22590%22%20r%3D%221.8%22%20fill%3D%22%23ffffff%22%20opacity%3D%220.35%22%2F%3E%3Ccircle%20cx%3D%22230%22%20cy%3D%22200%22%20r%3D%221.1%22%20fill%3D%22%23ffffff%22%20opacity%3D%220.55%22%2F%3E%3Ccircle%20cx%3D%2290%22%20cy%3D%22130%22%20r%3D%221.1%22%20fill%3D%22%23ffffff%22%20opacity%3D%220.35%22%2F%3E%3Cg%20transform%3D%22translate(42%20150)%20rotate(10)%22%20stroke%3D%22%23ffffff%22%20stroke-opacity%3D%22.22%22%20stroke-width%3D%221.3%22%20stroke-linecap%3D%22round%22%3E%3Cpath%20transform%3D%22rotate(0)%22%20d%3D%22M0%20-9V9M-3.15%20-6.3L0%20-4.05L3.15%20-6.3M-3.15%206.3L0%204.05L3.15%206.3%22%2F%3E%3Cpath%20transform%3D%22rotate(60)%22%20d%3D%22M0%20-9V9M-3.15%20-6.3L0%20-4.05L3.15%20-6.3M-3.15%206.3L0%204.05L3.15%206.3%22%2F%3E%3Cpath%20transform%3D%22rotate(120)%22%20d%3D%22M0%20-9V9M-3.15%20-6.3L0%20-4.05L3.15%20-6.3M-3.15%206.3L0%204.05L3.15%206.3%22%2F%3E%3C%2Fg%3E%3Cg%20transform%3D%22translate(178%20260)%20rotate(25)%22%20stroke%3D%22%23ffffff%22%20stroke-opacity%3D%22.22%22%20stroke-width%3D%221.3%22%20stroke-linecap%3D%22round%22%3E%3Cpath%20transform%3D%22rotate(0)%22%20d%3D%22M0%20-7V7M-2.4499999999999997%20-4.8999999999999995L0%20-3.15L2.4499999999999997%20-4.8999999999999995M-2.4499999999999997%204.8999999999999995L0%203.15L2.4499999999999997%204.8999999999999995%22%2F%3E%3Cpath%20transform%3D%22rotate(60)%22%20d%3D%22M0%20-7V7M-2.4499999999999997%20-4.8999999999999995L0%20-3.15L2.4499999999999997%20-4.8999999999999995M-2.4499999999999997%204.8999999999999995L0%203.15L2.4499999999999997%204.8999999999999995%22%2F%3E%3Cpath%20transform%3D%22rotate(120)%22%20d%3D%22M0%20-7V7M-2.4499999999999997%20-4.8999999999999995L0%20-3.15L2.4499999999999997%20-4.8999999999999995M-2.4499999999999997%204.8999999999999995L0%203.15L2.4499999999999997%204.8999999999999995%22%2F%3E%3C%2Fg%3E%3Cg%20transform%3D%22translate(70%20350)%20rotate(0)%22%20stroke%3D%22%23ffffff%22%20stroke-opacity%3D%22.22%22%20stroke-width%3D%221.3%22%20stroke-linecap%3D%22round%22%3E%3Cpath%20transform%3D%22rotate(0)%22%20d%3D%22M0%20-6V6M-2.0999999999999996%20-4.199999999999999L0%20-2.7L2.0999999999999996%20-4.199999999999999M-2.0999999999999996%204.199999999999999L0%202.7L2.0999999999999996%204.199999999999999%22%2F%3E%3Cpath%20transform%3D%22rotate(60)%22%20d%3D%22M0%20-6V6M-2.0999999999999996%20-4.199999999999999L0%20-2.7L2.0999999999999996%20-4.199999999999999M-2.0999999999999996%204.199999999999999L0%202.7L2.0999999999999996%204.199999999999999%22%2F%3E%3Cpath%20transform%3D%22rotate(120)%22%20d%3D%22M0%20-6V6M-2.0999999999999996%20-4.199999999999999L0%20-2.7L2.0999999999999996%20-4.199999999999999M-2.0999999999999996%204.199999999999999L0%202.7L2.0999999999999996%204.199999999999999%22%2F%3E%3C%2Fg%3E%3Cg%20transform%3D%22translate(205%20440)%20rotate(15)%22%20stroke%3D%22%23ffffff%22%20stroke-opacity%3D%22.22%22%20stroke-width%3D%221.3%22%20stroke-linecap%3D%22round%22%3E%3Cpath%20transform%3D%22rotate(0)%22%20d%3D%22M0%20-9V9M-3.15%20-6.3L0%20-4.05L3.15%20-6.3M-3.15%206.3L0%204.05L3.15%206.3%22%2F%3E%3Cpath%20transform%3D%22rotate(60)%22%20d%3D%22M0%20-9V9M-3.15%20-6.3L0%20-4.05L3.15%20-6.3M-3.15%206.3L0%204.05L3.15%206.3%22%2F%3E%3Cpath%20transform%3D%22rotate(120)%22%20d%3D%22M0%20-9V9M-3.15%20-6.3L0%20-4.05L3.15%20-6.3M-3.15%206.3L0%204.05L3.15%206.3%22%2F%3E%3C%2Fg%3E%3Cg%20transform%3D%22translate(34%20540)%20rotate(30)%22%20stroke%3D%22%23ffffff%22%20stroke-opacity%3D%22.22%22%20stroke-width%3D%221.3%22%20stroke-linecap%3D%22round%22%3E%3Cpath%20transform%3D%22rotate(0)%22%20d%3D%22M0%20-7V7M-2.4499999999999997%20-4.8999999999999995L0%20-3.15L2.4499999999999997%20-4.8999999999999995M-2.4499999999999997%204.8999999999999995L0%203.15L2.4499999999999997%204.8999999999999995%22%2F%3E%3Cpath%20transform%3D%22rotate(60)%22%20d%3D%22M0%20-7V7M-2.4499999999999997%20-4.8999999999999995L0%20-3.15L2.4499999999999997%20-4.8999999999999995M-2.4499999999999997%204.8999999999999995L0%203.15L2.4499999999999997%204.8999999999999995%22%2F%3E%3Cpath%20transform%3D%22rotate(120)%22%20d%3D%22M0%20-7V7M-2.4499999999999997%20-4.8999999999999995L0%20-3.15L2.4499999999999997%20-4.8999999999999995M-2.4499999999999997%204.8999999999999995L0%203.15L2.4499999999999997%204.8999999999999995%22%2F%3E%3C%2Fg%3E%3Cpath%20d%3D%22M0%20694Q60%20668%20120%20688T240%20678V760H0Z%22%20fill%3D%22%23ffffff%22%20opacity%3D%22.12%22%2F%3E%3Cpath%20d%3D%22M26%20650L37.935%20681.5H14.065Z%22%20fill%3D%22%231f6b45%22%2F%3E%3Cpath%20d%3D%22M26%20650L29.819200000000002%20659.8L27.1935%20658.4L24.5678%20660.5L22.180799999999998%20659.8Z%22%20fill%3D%22%23ffffff%22%20opacity%3D%22.85%22%2F%3E%3Ccircle%20cx%3D%2219.43575%22%20cy%3D%22678.5%22%20r%3D%222.4%22%20fill%3D%22%23e5484d%22%2F%3E%3Ccircle%20cx%3D%2227.1935%22%20cy%3D%22676.5%22%20r%3D%222.4%22%20fill%3D%22%23f5c451%22%2F%3E%3Ccircle%20cx%3D%2233.161%22%20cy%3D%22674.5%22%20r%3D%222.4%22%20fill%3D%22%235fb3f0%22%2F%3E%3Cpath%20d%3D%22M26%20671L42.709%20702.5H9.291Z%22%20fill%3D%22%231f6b45%22%2F%3E%3Cpath%20d%3D%22M26%20671L31.34688%20680.8L27.6709%20679.4L23.99492%20681.5L20.65312%20680.8Z%22%20fill%3D%22%23ffffff%22%20opacity%3D%22.85%22%2F%3E%3Ccircle%20cx%3D%2216.810049999999997%22%20cy%3D%22699.5%22%20r%3D%222.4%22%20fill%3D%22%23f5c451%22%2F%3E%3Ccircle%20cx%3D%2227.6709%22%20cy%3D%22697.5%22%20r%3D%222.4%22%20fill%3D%22%235fb3f0%22%2F%3E%3Ccircle%20cx%3D%2236.0254%22%20cy%3D%22695.5%22%20r%3D%222.4%22%20fill%3D%22%23ffffff%22%2F%3E%3Cpath%20d%3D%22M26%20688.5L47.483000000000004%20720H4.5169999999999995Z%22%20fill%3D%22%231f6b45%22%2F%3E%3Cpath%20d%3D%22M26%20688.5L32.87456%20698.3L28.1483%20696.9L23.42204%20699L19.125439999999998%20698.3Z%22%20fill%3D%22%23ffffff%22%20opacity%3D%22.85%22%2F%3E%3Ccircle%20cx%3D%2214.184349999999998%22%20cy%3D%22717%22%20r%3D%222.4%22%20fill%3D%22%235fb3f0%22%2F%3E%3Ccircle%20cx%3D%2228.1483%22%20cy%3D%22715%22%20r%3D%222.4%22%20fill%3D%22%23ffffff%22%2F%3E%3Ccircle%20cx%3D%2238.8898%22%20cy%3D%22713%22%20r%3D%222.4%22%20fill%3D%22%23e5484d%22%2F%3E%3Crect%20x%3D%2222.5%22%20y%3D%22711.6%22%20width%3D%227%22%20height%3D%229.8%22%20fill%3D%22%235a3a2a%22%2F%3E%3Cpath%20d%3D%22M26%20642l2.6%205.2%205.6.8-4.1%203.9%201%205.6-5.1-2.7-5.1%202.7%201-5.6-4.1-3.9%205.6-.8Z%22%20fill%3D%22%23f5c451%22%2F%3E%3Cpath%20d%3D%22M212%20610L229.732%20656.8H194.268Z%22%20fill%3D%22%231d7a4b%22%2F%3E%3Cpath%20d%3D%22M212%20610L217.67424%20624.56L213.7732%20622.48L209.87216%20625.6L206.32576%20624.56Z%22%20fill%3D%22%23ffffff%22%20opacity%3D%22.85%22%2F%3E%3Ccircle%20cx%3D%22202.2474%22%20cy%3D%22653.8%22%20r%3D%223%22%20fill%3D%22%23e5484d%22%2F%3E%3Ccircle%20cx%3D%22213.7732%22%20cy%3D%22651.8%22%20r%3D%223%22%20fill%3D%22%23f5c451%22%2F%3E%3Ccircle%20cx%3D%22222.6392%22%20cy%3D%22649.8%22%20r%3D%223%22%20fill%3D%22%235fb3f0%22%2F%3E%3Cpath%20d%3D%22M212%20641.2L236.8248%20688H187.1752Z%22%20fill%3D%22%231d7a4b%22%2F%3E%3Cpath%20d%3D%22M212%20641.2L219.943936%20655.76L214.48248%20653.6800000000001L209.021024%20656.8000000000001L204.056064%20655.76Z%22%20fill%3D%22%23ffffff%22%20opacity%3D%22.85%22%2F%3E%3Ccircle%20cx%3D%22198.34636%22%20cy%3D%22685%22%20r%3D%223%22%20fill%3D%22%23f5c451%22%2F%3E%3Ccircle%20cx%3D%22214.48248%22%20cy%3D%22683%22%20r%3D%223%22%20fill%3D%22%235fb3f0%22%2F%3E%3Ccircle%20cx%3D%22226.89488%22%20cy%3D%22681%22%20r%3D%223%22%20fill%3D%22%23ffffff%22%2F%3E%3Cpath%20d%3D%22M212%20667.2L243.9176%20714H180.0824Z%22%20fill%3D%22%231d7a4b%22%2F%3E%3Cpath%20d%3D%22M212%20667.2L222.213632%20681.76L215.19176%20679.6800000000001L208.16988800000001%20682.8000000000001L201.786368%20681.76Z%22%20fill%3D%22%23ffffff%22%20opacity%3D%22.85%22%2F%3E%3Ccircle%20cx%3D%22194.44532%22%20cy%3D%22711%22%20r%3D%223%22%20fill%3D%22%235fb3f0%22%2F%3E%3Ccircle%20cx%3D%22215.19176%22%20cy%3D%22709%22%20r%3D%223%22%20fill%3D%22%23ffffff%22%2F%3E%3Ccircle%20cx%3D%22231.15055999999998%22%20cy%3D%22707%22%20r%3D%223%22%20fill%3D%22%23e5484d%22%2F%3E%3Crect%20x%3D%22206.8%22%20y%3D%22701.52%22%20width%3D%2210.4%22%20height%3D%2214.560000000000002%22%20fill%3D%22%235a3a2a%22%2F%3E%3Cpath%20d%3D%22M212%20602l2.6%205.2%205.6.8-4.1%203.9%201%205.6-5.1-2.7-5.1%202.7%201-5.6-4.1-3.9%205.6-.8Z%22%20fill%3D%22%23f5c451%22%2F%3E%3Cpath%20d%3D%22M150%20672L159.889%20698.1H140.111Z%22%20fill%3D%22%232a8a57%22%2F%3E%3Cpath%20d%3D%22M150%20672L153.16448%20680.12L150.9889%20678.96L148.81332%20680.7L146.83552%20680.12Z%22%20fill%3D%22%23ffffff%22%20opacity%3D%22.85%22%2F%3E%3Ccircle%20cx%3D%22144.56105%22%20cy%3D%22695.1%22%20r%3D%222.4%22%20fill%3D%22%23e5484d%22%2F%3E%3Ccircle%20cx%3D%22150.9889%22%20cy%3D%22693.1%22%20r%3D%222.4%22%20fill%3D%22%23f5c451%22%2F%3E%3Ccircle%20cx%3D%22155.9334%22%20cy%3D%22691.1%22%20r%3D%222.4%22%20fill%3D%22%235fb3f0%22%2F%3E%3Cpath%20d%3D%22M150%20689.4L163.8446%20715.5H136.1554Z%22%20fill%3D%22%232a8a57%22%2F%3E%3Cpath%20d%3D%22M150%20689.4L154.430272%20697.52L151.38446%20696.36L148.338648%20698.1L145.569728%20697.52Z%22%20fill%3D%22%23ffffff%22%20opacity%3D%22.85%22%2F%3E%3Ccircle%20cx%3D%22142.38547%22%20cy%3D%22712.5%22%20r%3D%222.4%22%20fill%3D%22%23f5c451%22%2F%3E%3Ccircle%20cx%3D%22151.38446%22%20cy%3D%22710.5%22%20r%3D%222.4%22%20fill%3D%22%235fb3f0%22%2F%3E%3Ccircle%20cx%3D%22158.30676%22%20cy%3D%22708.5%22%20r%3D%222.4%22%20fill%3D%22%23ffffff%22%2F%3E%3Cpath%20d%3D%22M150%20703.9L167.8002%20730H132.1998Z%22%20fill%3D%22%232a8a57%22%2F%3E%3Cpath%20d%3D%22M150%20703.9L155.696064%20712.02L151.78002%20710.86L147.863976%20712.6L144.303936%20712.02Z%22%20fill%3D%22%23ffffff%22%20opacity%3D%22.85%22%2F%3E%3Ccircle%20cx%3D%22140.20989%22%20cy%3D%22727%22%20r%3D%222.4%22%20fill%3D%22%235fb3f0%22%2F%3E%3Ccircle%20cx%3D%22151.78002%22%20cy%3D%22725%22%20r%3D%222.4%22%20fill%3D%22%23ffffff%22%2F%3E%3Ccircle%20cx%3D%22160.68012%22%20cy%3D%22723%22%20r%3D%222.4%22%20fill%3D%22%23e5484d%22%2F%3E%3Crect%20x%3D%22147.1%22%20y%3D%22723.04%22%20width%3D%225.800000000000001%22%20height%3D%228.120000000000001%22%20fill%3D%22%235a3a2a%22%2F%3E%3Cpath%20d%3D%22M150%20664l2.6%205.2%205.6.8-4.1%203.9%201%205.6-5.1-2.7-5.1%202.7%201-5.6-4.1-3.9%205.6-.8Z%22%20fill%3D%22%23f5c451%22%2F%3E%3Cpath%20d%3D%22M0%20716Q70%20696%20140%20716T240%20708V760H0Z%22%20fill%3D%22%23ffffff%22%20opacity%3D%22.2%22%2F%3E%3C%2Fsvg%3E') center bottom / 100% auto no-repeat; }
html body .sidebar .sidebar-brand { color: #ffffff !important; border-bottom-color: rgba(255,255,255,.1) !important; }
html body .sidebar .sidebar-toggle { color: rgba(255,255,255,.75) !important; }
html body .sidebar .sidebar-toggle:hover { color: #fff !important; background: rgba(255,255,255,.1) !important; }
html body .sidebar .menu-label { display: flex; align-items: center; gap: .6rem; color: rgba(236,244,238,.62) !important; }
html body .sidebar .menu-label::after { content: ""; flex: 1; height: 1px; margin-right: .6rem; background: rgba(255,255,255,.12); }
html body .sidebar .menu-item { color: #eaf1ec !important; }
html body .sidebar .menu-item .menu-icon { color: rgba(234,241,236,.82) !important; background: transparent !important; box-shadow: none !important; }
html body .sidebar .menu-item:hover { color: #ffffff !important; background: rgba(255,255,255,.08) !important; }
html body .sidebar .menu-item:hover .menu-icon { color: #ffffff !important; }
html body .sidebar .menu-item.is-active { color: #ffffff !important; background: rgba(255,255,255,.15) !important; box-shadow: inset 0 0 0 1px rgba(255,255,255,.28); }
html body .sidebar .menu-item.is-active::before { background: #f5c451 !important; }
html body .sidebar .menu-item.is-active .menu-icon { color: #ffffff !important; background: rgba(255,255,255,.16) !important; }
html body .sidebar .menu-disclosure { color: rgba(255,255,255,.7) !important; }
html body .sidebar .menu-disclosure:hover { color: #fff !important; border-color: rgba(255,255,255,.2) !important; background: rgba(255,255,255,.1) !important; }
html body .sidebar .menu-subitems { border-left-color: rgba(255,255,255,.18) !important; }
html body .sidebar .menu-subitem { color: rgba(234,241,236,.78) !important; }
html body .sidebar .menu-subitem:hover { color: #fff !important; background: rgba(255,255,255,.08) !important; }
html body .sidebar .sidebar-scroll { scrollbar-color: rgba(255,255,255,.25) transparent; }
html body .sidebar .sidebar-scroll::-webkit-scrollbar-thumb { background: rgba(255,255,255,.25) !important; }
html body .sidebar .sidebar-account { color: #ffffff !important; border-top-color: rgba(255,255,255,.12) !important; background: #3d1820 !important; }
html body .sidebar .sidebar-account small { color: rgba(255,255,255,.68) !important; }
@media print { html body .sidebar::after { display: none; } }
/* gusa-xmas-sidebar-bg */
.gusa-xmas-lights { position: fixed; top: 0; left: 0; right: 0; height: 15px; z-index: 2147482000; pointer-events: none; overflow: hidden; }
.gusa-xmas-lights svg { display: block; width: 100%; height: 15px; }
.gusa-xmas-bulb { animation: gusa-xmas-twinkle 2.4s ease-in-out infinite; transform-box: fill-box; transform-origin: center top; }
.gusa-xmas-bulb:nth-of-type(3n) { animation-delay: .8s; }
.gusa-xmas-bulb:nth-of-type(3n+1) { animation-delay: 1.6s; }
@keyframes gusa-xmas-twinkle { 0%, 100% { opacity: 1; filter: drop-shadow(0 0 3px currentColor); } 50% { opacity: .45; filter: none; } }
.gusa-xmas-snow { position: fixed; inset: 0; z-index: 2147481999; pointer-events: none; }
.gusa-xmas-hat-host { position: relative; overflow: visible !important; }
.gusa-xmas-hat-host.is-large .gusa-xmas-hat { top: -26px; right: -18px; width: 52px; height: 44px; }
.gusa-xmas-hat { position: absolute; top: -13px; right: -9px; width: 26px; height: 22px; transform: rotate(18deg); pointer-events: none; z-index: 2; filter: drop-shadow(0 1px 1px rgba(0, 0, 0, .18)); }
.gusa-xmas-greeting { display: inline-flex; align-items: center; gap: .35rem; height: 32px; margin-right: .35rem; padding: 0 .8rem 0 .55rem; border: 1px solid #f3d2d3; border-radius: 999px; color: #b42328; background: linear-gradient(90deg, #fff5f5, #f3fbf6); font: inherit; font-size: .8rem; font-weight: 700; white-space: nowrap; cursor: pointer; transition: transform .15s, box-shadow .15s; }
.gusa-xmas-greeting:hover { transform: translateY(-1px); box-shadow: 0 4px 12px rgba(180, 35, 40, .14); }
.gusa-xmas-greeting span { font-size: 1rem; }
.gusa-xmas-greeting b { color: #1f7a4a; font-weight: 700; }
body[data-theme="dark"] .gusa-xmas-greeting { border-color: #5b2a2d; color: #ff9b9f; background: linear-gradient(90deg, #2a1d20, #18291f); }
body[data-theme="dark"] .gusa-xmas-greeting b { color: #7fd6a4; }
.gusa-xmas-login-greeting { margin: .55rem 0 0; color: #b42328; font-size: .95rem; font-weight: 700; letter-spacing: .01em; }
.gusa-xmas-login-greeting b { color: #1f7a4a; }
.gusa-xmas-sleigh { position: fixed; top: 74px; left: 0; z-index: 2147482000; width: 340px; pointer-events: none; filter: drop-shadow(0 4px 5px rgba(16, 24, 40, .2)); animation: gusa-xmas-fly 14s linear forwards; }
.gusa-xmas-sleigh svg { display: block; width: 100%; height: auto; overflow: visible; }
.gusa-xmas-sleigh.is-gif { width: auto; filter: none; }
.gusa-xmas-sleigh-gif { display: block; max-width: none; width: auto; height: 30px; }
.gusa-xmas-sleigh.is-gif { top: 15px; animation-duration: 22s; }
.gusa-xmas-sleigh .leg { transform-box: fill-box; transform-origin: 50% 0; animation: gusa-xmas-leg .36s ease-in-out infinite alternate; }
.gusa-xmas-sleigh .leg.b { animation-direction: alternate-reverse; }
.gusa-xmas-sleigh .deer { animation: gusa-xmas-bob .36s ease-in-out infinite alternate; }
.gusa-xmas-sleigh .deer:nth-of-type(even) { animation-delay: -.18s; }
.gusa-xmas-sleigh .sled { animation: gusa-xmas-bob .72s ease-in-out infinite alternate; }
.gusa-xmas-sleigh .nose { animation: gusa-xmas-nose 1s ease-in-out infinite alternate; }
@keyframes gusa-xmas-fly { from { transform: translate(100vw, 0); } to { transform: translate(-100%, 0); } }
.gusa-xmas-sleigh:not(.is-gif) { animation-name: gusa-xmas-fly-right; }
@keyframes gusa-xmas-fly-right { 0% { transform: translate(-100%, 0); } 25% { transform: translate(calc(25vw - 75%), 24px); } 50% { transform: translate(calc(50vw - 50%), -6px); } 75% { transform: translate(calc(75vw - 25%), 20px); } 100% { transform: translate(100vw, 0); } }
@keyframes gusa-xmas-leg { from { transform: rotate(32deg); } to { transform: rotate(-32deg); } }
@keyframes gusa-xmas-bob { from { transform: translateY(0); } to { transform: translateY(-3px); } }
@keyframes gusa-xmas-nose { from { opacity: 1; } to { opacity: .55; } }
@media (max-width: 900px) { html body .topbar .gusa-xmas-greeting { display: none !important; } .gusa-xmas-sleigh { width: 230px; } }
@media print { .gusa-xmas-lights, .gusa-xmas-snow, .gusa-xmas-hat, .gusa-xmas-greeting, .gusa-xmas-sleigh, .gusa-xmas-login-greeting { display: none !important; } }
@media (prefers-reduced-motion: reduce) { .gusa-xmas-bulb { animation: none; } }
`;

  function lights() {
    const wrap = document.createElement('div');
    wrap.className = 'gusa-xmas-lights';
    wrap.setAttribute('aria-hidden', 'true');
    const width = Math.max(window.innerWidth, 1200);
    const step = 38;
    let wire = 'M0 1.5';
    let bulbs = '';
    for (let x = 0, index = 0; x <= width + step; x += step, index += 1) {
      wire += ` Q${x + step / 2} 8 ${x + step} 1.5`;
      const bx = x + step / 2;
      const color = bulbColors[index % bulbColors.length];
      bulbs += `<g class="gusa-xmas-bulb" style="color:${color}"><rect x="${bx - 1.6}" y="4" width="3.2" height="2.6" rx=".6" fill="#4b5563"/><ellipse cx="${bx}" cy="10" rx="2.8" ry="4" fill="${color}"/><ellipse cx="${bx - .9}" cy="8.8" rx=".8" ry="1.3" fill="#fff" opacity=".55"/></g>`;
    }
    wrap.innerHTML = `<svg viewBox="0 0 ${width} 15" preserveAspectRatio="xMinYMin slice" xmlns="http://www.w3.org/2000/svg"><path d="${wire}" fill="none" stroke="#2f4a3a" stroke-width="1.1"/>${bulbs}</svg>`;
    return wrap;
  }

  function hat() {
    const host = document.querySelector('.sidebar-brand .mini-logo, .brand-logo-embed, .mini-logo');
    if (!host || host.querySelector('.gusa-xmas-hat')) return;
    host.classList.add('gusa-xmas-hat-host');
    if (host.getBoundingClientRect().width > 90) host.classList.add('is-large');
    host.insertAdjacentHTML('beforeend', '<svg class="gusa-xmas-hat" viewBox="0 0 52 44" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><path d="M6 34 C10 14 24 4 38 8 C44 10 46 18 47 26 L44 27 C42 20 38 16 34 17 C30 24 28 30 28 34 Z" fill="#d93036"/><rect x="2" y="31" width="32" height="10" rx="5" fill="#fff"/><circle cx="45" cy="29" r="6" fill="#fff"/></svg>');
  }

  function reindeerDrawing(x, lead) {
    const leg = (lx, cls) => `<line class="leg ${cls}" x1="${lx}" y1="55" x2="${lx}" y2="76" stroke="#7a4b2a" stroke-width="3" stroke-linecap="round"/>`;
    return `<g transform="translate(${x} 0)"><g class="deer">
      ${leg(13, 'b')}${leg(31, 'b')}
      <path d="M6 50 Q4 44 10 43 L30 42 Q38 42 39 50 Q38 58 30 58 L12 58 Q5 57 6 50 Z" fill="#b07a4c"/>
      <path d="M7 47 Q2 45 3 41 Q7 42 9 45 Z" fill="#f3e7d6"/>
      <path d="M30 46 L36 30 L42 31 L38 50 Z" fill="#b07a4c"/>
      <ellipse cx="44" cy="29" rx="8" ry="5" fill="#b07a4c" transform="rotate(12 44 29)"/>
      <ellipse cx="39" cy="24.5" rx="3.2" ry="1.6" fill="#8a5a35" transform="rotate(-35 39 24.5)"/>
      <circle cx="45" cy="27" r="1.2" fill="#2b1a10"/>
      <circle class="${lead ? 'nose' : ''}" cx="51.5" cy="31" r="${lead ? 2.8 : 1.8}" fill="${lead ? '#e53935' : '#3b2416'}"/>
      <path d="M40 24 L37 14 M37 14 L33 10 M37 14 L39 8 M38.5 18 L43 14" fill="none" stroke="#5d3a22" stroke-width="1.8" stroke-linecap="round"/>
      <path d="M33 42 Q37 45 40 40" fill="none" stroke="#c62828" stroke-width="2.2"/>
      <circle cx="36" cy="44" r="1.6" fill="#f5c542"/>
      ${leg(16, 'a')}${leg(34, 'a')}
    </g></g>`;
  }

  function sleighDrawing() {
    const deer = [0, 1, 2, 3].map((index) => reindeerDrawing(132 + index * 52, index === 3)).join('');
    return `<svg viewBox="0 0 345 84" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path d="M96 45 Q130 49 166 47 Q192 46 218 47 Q244 46 270 47 Q296 46 322 47" fill="none" stroke="#7a4b2a" stroke-width="1.4"/>
      <path d="M86 33 Q128 30 182 29" fill="none" stroke="#5d3a22" stroke-width="1.1"/>
      <g class="sled">
        <path d="M6 79 L98 79 Q112 79 110 68 Q108 62 102 64" fill="none" stroke="#e0a526" stroke-width="3.2" stroke-linecap="round"/>
        <path d="M24 70 L24 79 M50 70 L50 79 M76 70 L76 79" stroke="#e0a526" stroke-width="2.4"/>
        <ellipse cx="30" cy="34" rx="15" ry="13" fill="#8d6e4f"/>
        <rect x="20" y="18" width="10" height="9" rx="1.5" fill="#3e8ef7"/><rect x="31" y="15" width="9" height="12" rx="1.5" fill="#30a46c"/>
        <path d="M25 18 L25 27 M35.5 15 L35.5 27" stroke="#f5c542" stroke-width="1.5"/>
        <ellipse cx="64" cy="40" rx="15" ry="13" fill="#d32f2f"/>
        <rect x="50" y="45" width="28" height="4" rx="2" fill="#fff"/>
        <circle cx="68" cy="25" r="8.5" fill="#f6c9a4"/>
        <path d="M60 27 Q60 40 69 41 Q78 40 77 27 Q73 32 68.5 31 Q64 32 60 27 Z" fill="#fff"/>
        <circle cx="70.5" cy="24" r="1.1" fill="#2b1a10"/>
        <path d="M59 21 Q66 6 82 12 L84 15 Q74 13 77 20 Z" fill="#d32f2f"/>
        <rect x="58.5" y="18.5" width="19" height="4.5" rx="2.2" fill="#fff"/>
        <circle cx="85" cy="15" r="3.4" fill="#fff"/>
        <path d="M74 38 Q82 34 86 33" fill="none" stroke="#d32f2f" stroke-width="5" stroke-linecap="round"/>
        <circle cx="87" cy="33" r="2.8" fill="#fff"/>
        <path d="M4 24 Q2 16 10 16 L19 16 L21 44 L94 44 Q104 45 101 58 L96 71 L18 71 Q5 71 5 56 Z" fill="#c62828"/>
        <path d="M21 48 L92 48" stroke="#f5c542" stroke-width="2"/>
        <path d="M10 22 Q8 40 14 64" fill="none" stroke="#f5c542" stroke-width="1.6" opacity=".8"/>
      </g>
      ${deer}
    </svg>`;
  }

  // Ông già Noel kéo xe tuần lộc bay ngang màn hình.
  let sleighFlying = false;
  function flySleigh() {
    if (reduceMotion || sleighFlying || document.hidden) return;
    sleighFlying = true;
    const sleigh = document.createElement('div');
    sleigh.className = 'gusa-xmas-sleigh';
    sleigh.setAttribute('aria-hidden', 'true');
    
    // Ảnh GIF ông già Noel; không tải được thì dùng hình vẽ sẵn.
    const gif = new Image();
    gif.alt = '';
    gif.decoding = 'async';
    gif.referrerPolicy = 'no-referrer';
    gif.className = 'gusa-xmas-sleigh-gif';
    gif.addEventListener('error', () => { sleigh.classList.remove('is-gif'); sleigh.innerHTML = sleighDrawing(); }, { once: true });
    gif.src = santaGif;
    sleigh.classList.add('is-gif');
    sleigh.append(gif);
    sleigh.addEventListener('animationend', (event) => {
      if (event.target !== sleigh) return;
      sleigh.remove();
      sleighFlying = false;
    });
    document.body.append(sleigh);
  }

  // Lời chúc trên thanh đầu trang (bấm để gọi xe tuần lộc); trang đăng nhập có dòng chúc dưới logo.
  function greeting() {
    const actions = document.querySelector('.topbar .top-actions');
    if (actions && !actions.querySelector('.gusa-xmas-greeting')) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'gusa-xmas-greeting';
      chip.title = 'Giáng sinh an lành!';
      chip.innerHTML = '<span aria-hidden="true">🎄</span>Giáng sinh <b>an lành</b>';
      chip.addEventListener('click', flySleigh);
      actions.prepend(chip);
      return;
    }
    const brand = document.querySelector('.brand');
    if (brand && !brand.querySelector('.gusa-xmas-login-greeting')) {
      brand.insertAdjacentHTML('beforeend', '<p class="gusa-xmas-login-greeting">🎄 Giáng sinh an lành <b>&amp; năm mới hạnh phúc</b> 🎁</p>');
    }
  }

  function snow() {
    const canvas = document.createElement('canvas');
    canvas.className = 'gusa-xmas-snow';
    canvas.setAttribute('aria-hidden', 'true');
    const context = canvas.getContext('2d');
    let flakes = [];
    let frame = 0;
    let running = false;
    let last = 0;
    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = window.innerWidth * ratio;
      canvas.height = window.innerHeight * ratio;
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      const count = Math.round(Math.min(70, Math.max(24, window.innerWidth / 22)));
      flakes = Array.from({ length: count }, (_, index) => flakes[index] || makeFlake(true));
    };
    const makeFlake = (anywhere) => ({
      x: Math.random() * window.innerWidth,
      y: anywhere ? Math.random() * window.innerHeight : -10,
      r: 1.2 + Math.random() * 2.6,
      speed: 18 + Math.random() * 34,
      drift: Math.random() * Math.PI * 2,
      sway: 8 + Math.random() * 18,
      alpha: .45 + Math.random() * .45,
    });
    const draw = (time) => {
      if (!running) return;
      const dt = Math.min(0.05, (time - (last || time)) / 1000);
      last = time;
      context.clearRect(0, 0, window.innerWidth, window.innerHeight);
      const dark = document.body.dataset.theme === 'dark';
      for (const flake of flakes) {
        flake.y += flake.speed * dt;
        flake.drift += dt * 0.9;
        const x = flake.x + Math.sin(flake.drift) * flake.sway;
        if (flake.y > window.innerHeight + 10) Object.assign(flake, makeFlake(false));
        context.beginPath();
        context.arc(x, flake.y, flake.r, 0, Math.PI * 2);
        context.fillStyle = dark ? `rgba(255,255,255,${flake.alpha})` : `rgba(170,198,232,${flake.alpha})`;
        context.fill();
      }
      frame = requestAnimationFrame(draw);
    };
    return {
      canvas,
      start() {
        if (running) return;
        running = true;
        canvas.hidden = false;
        resize();
        last = 0;
        frame = requestAnimationFrame(draw);
      },
      stop() {
        running = false;
        cancelAnimationFrame(frame);
        context.clearRect(0, 0, canvas.width, canvas.height);
        canvas.hidden = true;
      },
      resize,
      get running() { return running; },
    };
  }

  function start() {
    const style = document.createElement('style');
    style.id = 'gusa-christmas-style';
    style.textContent = css;
    document.head.append(style);
    document.body.append(lights());
    hat();
    greeting();
    if (!reduceMotion) {
      setTimeout(flySleigh, 2500);
      setInterval(flySleigh, 25000);
    }

    if (reduceMotion) return;
    const flakes = snow();
    document.body.append(flakes.canvas);
    flakes.start();
    window.addEventListener('resize', () => { if (flakes.running) flakes.resize(); });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { if (flakes.running) { flakes.stop(); flakes.paused = true; } }
      else if (flakes.paused) { flakes.paused = false; flakes.start(); }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
