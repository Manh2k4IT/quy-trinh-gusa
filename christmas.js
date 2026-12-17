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
@media (max-width: 900px) { .gusa-xmas-greeting { display: none; } .gusa-xmas-sleigh { width: 230px; } }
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
