// Theo dõi tiến độ (quản lý): dashboard tổng quan công việc trong tháng (thẻ số liệu, trạng thái, nhân viên dẫn đầu,
// việc cần chú ý, biểu đồ theo ngày cập nhật và theo nhân viên), rồi danh sách nhân viên;
// nhấn vào một người để xem bảng tiến độ Cần làm / Đang làm / Hoàn thành của họ.
(() => {
  const root = document.querySelector('[data-work-progress]');
  if (!root) return;
  const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const fmt = (value) => (value === null || value === undefined || value === '' ? '—' : Number(value).toLocaleString('vi-VN', { maximumFractionDigits: 2 }));
  const level = (rate) => (rate === null ? 'is-none' : rate >= 100 ? 'is-good' : rate >= 70 ? 'is-warn' : 'is-bad');
  const rateOf = (done, target) => (!target ? null : Math.round(((done || 0) / target) * 1000) / 10);
  const pct = (rate) => (rate === null ? '—' : `${rate.toLocaleString('vi-VN')}%`);
  const share = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0);
  const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const shortDate = (key) => `${key.slice(8, 10)}/${key.slice(5, 7)}`;
  const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
  const unitOf = (title) => (/\(([^()]{1,20})\)\s*$/.exec(title || '') || [])[1] || '';
  const columns = [['todo', 'Cần làm', '📝'], ['doing', 'Đang làm', '⏳'], ['done', 'Hoàn thành', '✅']];
  // Stacking order in the charts: finished work sits on the baseline.
  const stackOrder = [['done', 'Hoàn thành'], ['doing', 'Đang làm'], ['todo', 'Cần làm']];
  const statusText = { todo: 'Cần làm', doing: 'Đang làm', done: 'Hoàn thành' };
  const STALE_DAYS = 3;
  const params = new URLSearchParams(location.search);
  let month = /^\d{4}-\d{2}$/.test(params.get('month') || '') ? params.get('month') : today.slice(0, 7);
  let selected = params.get('user') || '';
  let query = '';
  let filter = 'all';
  let data = null;

  const avatar = (user, big = false) => `<span class="wp-avatar${big ? ' is-big' : ''}">${user?.picture ? `<img src="${escape(user.picture)}" alt="" referrerpolicy="no-referrer" />` : escape((user?.name || '?').charAt(0).toUpperCase())}</span>`;
  const stack = (entry) => `<div class="wp-stack" aria-hidden="true">${['done', 'doing', 'todo'].map((key) => entry.counts[key] ? `<i class="is-${key}" style="flex:${entry.counts[key]}"></i>` : '').join('')}</div>`;
  const updated = (date) => (date ? `cập nhật ${date === today ? 'hôm nay' : shortDate(date)}` : 'chưa cập nhật');
  const legend = (counts) => `<ul class="wp-legend">${stackOrder.map(([key, label]) => `<li><i class="is-${key}" aria-hidden="true"></i>${label}${counts ? ` <b>${counts[key]}</b>` : ''}</li>`).join('')}</ul>`;
  const isStale = (item) => item.status !== 'done' && (!item.date || daysBetween(item.date, today) >= STALE_DAYS);

  function syncUrl() {
    const url = new URL(location.href);
    url.searchParams.set('month', month);
    if (selected) url.searchParams.set('user', selected); else url.searchParams.delete('user');
    history.replaceState(null, '', url);
  }

  function header() {
    return `<header class="wp-head">
      <div><span class="wp-eyebrow">MVGSM</span><h1>Theo dõi tiến độ</h1><p>Tổng quan công việc trong tháng (việc MVGSM giao và việc tự thêm) — nhấn vào một nhân viên để xem bảng tiến độ của họ.</p></div>
      <label class="wp-month">Tháng<input type="month" value="${month}" data-month /></label>
    </header>`;
  }

  // ---------- Dashboard ----------
  function kpiTiles(people, items) {
    const counts = { todo: 0, doing: 0, done: 0 };
    items.forEach((item) => { counts[item.status] = (counts[item.status] || 0) + 1; });
    const rated = people.filter((entry) => entry.rate !== null);
    const avg = rated.length ? Math.round((rated.reduce((sum, entry) => sum + entry.rate, 0) / rated.length) * 10) / 10 : null;
    const behind = people.filter((entry) => entry.rate !== null && entry.rate < 70).length;
    const assigned = items.filter((item) => item.origin === 'mvgsm').length;
    const updatedToday = items.filter((item) => item.date === today).length;
    const stale = items.filter(isStale).length;
    const tile = (label, value, sub, valueClass = '') => `<article class="wp-kpi"><span>${label}</span><b class="${valueClass}">${value}</b><small>${sub}</small></article>`;
    return `<section class="wp-kpis" aria-label="Số liệu tổng quan">
      ${tile('Công việc', fmt(items.length), `<i class="is-done"></i>${counts.done} hoàn thành · <i class="is-doing"></i>${counts.doing} đang làm`)}
      ${tile('Nhân viên có việc', fmt(people.length), behind ? `<em class="is-bad">⚠️ ${behind} người đang chậm</em>` : 'Không ai chậm tiến độ')}
      ${tile('Tiến độ trung bình', pct(avg), rated.length ? `Tính trên ${rated.length} người có mục tiêu số` : 'Chưa có mục tiêu số', level(avg))}
      ${tile('Việc MVGSM giao', fmt(assigned), `${items.length - assigned} việc nhân viên tự thêm`)}
      ${tile('Cập nhật hôm nay', fmt(updatedToday), stale ? `<em class="is-warn">🕒 ${stale} việc lâu chưa cập nhật</em>` : 'Việc đều được cập nhật')}
    </section>`;
  }

  function statusCard(items) {
    const counts = { todo: 0, doing: 0, done: 0 };
    items.forEach((item) => { counts[item.status] = (counts[item.status] || 0) + 1; });
    const total = items.length;
    const blocks = stackOrder.filter(([key]) => counts[key]).map(([key, label]) => {
      const part = share(counts[key], total);
      return `<span class="wp-seg-block is-${key}" style="flex:${counts[key]}" data-tip="${escape(`${label}: ${counts[key]} việc (${part}%)`)}" tabindex="0" aria-label="${escape(`${label}: ${counts[key]} việc, ${part}%`)}">${part >= 14 ? `${part}%` : ''}</span>`;
    }).join('');
    return `<article class="wp-card-box">
      <header><h2>Trạng thái công việc</h2></header>
      <div class="wp-status-total"><b>${fmt(total)}</b><span>việc trong tháng</span></div>
      ${total ? `<div class="wp-segbar" role="img" aria-label="${escape(stackOrder.map(([key, label]) => `${label} ${counts[key]}`).join(', '))}">${blocks}</div>` : '<p class="wp-card-empty">Chưa có việc nào.</p>'}
      ${legend(counts)}
      <p class="wp-card-note">Tỷ lệ hoàn thành: <b>${share(counts.done, total)}%</b></p>
    </article>`;
  }

  function leadersCard(people) {
    const leaders = people.filter((entry) => entry.rate !== null).sort((a, b) => b.rate - a.rate || b.counts.done - a.counts.done).slice(0, 5);
    return `<article class="wp-card-box">
      <header><h2>Nhân viên dẫn đầu</h2><small>theo tiến độ mục tiêu</small></header>
      ${leaders.length ? `<ol class="wp-meters">${leaders.map((entry) => `<li>
        <button type="button" class="wp-meter-row" data-person="${escape(entry.user.id)}">
          ${avatar(entry.user)}
          <span class="wp-meter-name"><b>${escape(entry.user.name)}</b><small>${entry.counts.done}/${entry.items.length} việc hoàn thành</small></span>
          <span class="wp-meter ${level(entry.rate)}" aria-hidden="true"><i style="width:${Math.min(100, entry.rate)}%"></i></span>
          <span class="wp-rate ${level(entry.rate)}">${pct(entry.rate)}</span>
        </button></li>`).join('')}</ol>` : '<p class="wp-card-empty">Chưa có nhân viên nào có mục tiêu số.</p>'}
    </article>`;
  }

  function attentionCard(items) {
    const withTarget = items.filter((item) => item.target);
    const reached = withTarget.filter((item) => (item.done || 0) >= item.target).length;
    const slow = withTarget.filter((item) => item.status !== 'done' && rateOf(item.done, item.target) < 70).length;
    const stale = items.filter(isStale).length;
    const row = (label, help, count, whole, tone) => `<li class="wp-attn-row">
      <span class="wp-attn-label"><b>${label}</b><small>${help}</small></span>
      <span class="wp-attn-figure"><b>${count}</b><small>/ ${whole}</small></span>
      <span class="wp-meter ${tone}" aria-hidden="true"><i style="width:${share(count, whole)}%"></i></span>
    </li>`;
    return `<article class="wp-card-box">
      <header><h2>Cần chú ý</h2><small>trong tháng</small></header>
      <ul class="wp-attn">
        ${row('✅ Đạt mục tiêu', 'Việc có mục tiêu số đã đạt hoặc vượt', reached, withTarget.length, 'is-good')}
        ${row('⚠️ Đang chậm', 'Việc chưa xong, đạt dưới 70% mục tiêu', slow, withTarget.length, 'is-bad')}
        ${row('🕒 Lâu chưa cập nhật', `Việc chưa xong, ${STALE_DAYS} ngày trở lên chưa cập nhật`, stale, items.length, 'is-warn')}
      </ul>
    </article>`;
  }

  function dailyCard(items) {
    const [year, monthNumber] = month.split('-').map(Number);
    const lastDay = new Date(year, monthNumber, 0).getDate();
    const endDay = month === today.slice(0, 7) ? Number(today.slice(8, 10)) : lastDay;
    const days = Array.from({ length: endDay }, (_, index) => `${month}-${String(index + 1).padStart(2, '0')}`);
    const byDay = Object.fromEntries(days.map((day) => [day, { todo: 0, doing: 0, done: 0 }]));
    items.forEach((item) => { if (byDay[item.date]) byDay[item.date][item.status] += 1; });
    const undated = items.filter((item) => !item.date || item.date.slice(0, 7) !== month).length;
    const peak = Math.max(0, ...days.map((day) => byDay[day].todo + byDay[day].doing + byDay[day].done));
    // Trục dọc theo ngày nhiều việc nhất để cột đủ cao; tổng cả tháng ghi ở tiêu đề trục.
    const monthTotal = days.reduce((sum, day) => sum + byDay[day].todo + byDay[day].doing + byDay[day].done, 0);
    const top = Math.max(4, peak);
    // Mốc tròn sát nhất (tối đa 5 khoảng): 4 → 0..4, 7 → 0, 2, 4, 6, 8, 18 → 0, 5, …, 20.
    const tickStep = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000].find((step) => Math.ceil(top / step) <= 5) || 10000;
    const max = Math.ceil(top / tickStep) * tickStep;
    const ticks = Array.from({ length: max / tickStep + 1 }, (_, index) => index * tickStep);
    const columnsHtml = days.map((day, index) => {
      const counts = byDay[day];
      const total = counts.todo + counts.doing + counts.done;
      const tip = `${shortDate(day)}: ${total} việc — ${stackOrder.map(([key, label]) => `${label} ${counts[key]}`).join(', ')}`;
      const segments = stackOrder.filter(([key]) => counts[key]).map(([key]) => `<i class="is-${key}" style="height:${(counts[key] / max) * 100}%"></i>`).join('');
      // Mọi cột đều ghi ngày; khung hẹp (điện thoại) chỉ ẩn bớt ngày chẵn, hôm nay luôn hiện.
      const minor = day !== today && (index + 1) % 2 === 0;
      return `<div class="wp-col${day === today ? ' is-today' : ''}" data-tip="${escape(tip)}" tabindex="0" aria-label="${escape(tip)}">
        <div class="wp-col-bar">${segments}</div>
        <span class="wp-col-label${minor ? ' is-minor' : ''}">${Number(day.slice(8, 10))}</span>
      </div>`;
    }).join('');
    const tableRows = days.filter((day) => byDay[day].todo + byDay[day].doing + byDay[day].done).map((day) => `<tr><td>${shortDate(day)}</td>${stackOrder.map(([key]) => `<td>${byDay[day][key]}</td>`).join('')}</tr>`).join('');
    return `<article class="wp-card-box is-wide">
      <header><h2>Việc theo ngày cập nhật</h2><small>mỗi việc tính vào ngày cập nhật gần nhất</small></header>
      ${legend()}
      <p class="wp-axis-title">Số việc mỗi ngày · cả tháng ${monthTotal} việc</p>
      <div class="wp-chart" style="--wp-max:${max}">
        <div class="wp-axis" aria-hidden="true">${ticks.slice().reverse().map((tick) => `<span>${fmt(tick)}</span>`).join('')}</div>
        <div class="wp-plot">
          <div class="wp-grid-lines" aria-hidden="true">${ticks.map(() => '<i></i>').join('')}</div>
          <div class="wp-cols">${columnsHtml}</div>
        </div>
      </div>
      <p class="wp-card-note">Ngày trong tháng ${monthNumber}/${year}${undated ? ` · ${undated} việc chưa có ngày cập nhật trong tháng này` : ''}</p>
      ${tableRows ? `<details class="wp-table"><summary>Xem dạng bảng</summary><table><thead><tr><th>Ngày</th>${stackOrder.map(([, label]) => `<th>${label}</th>`).join('')}</tr></thead><tbody>${tableRows}</tbody></table></details>` : ''}
    </article>`;
  }

  function peopleCard(people) {
    const ranked = people.slice().sort((a, b) => b.items.length - a.items.length).slice(0, 8);
    const most = Math.max(1, ...ranked.map((entry) => entry.items.length));
    return `<article class="wp-card-box">
      <header><h2>Tổng hợp theo nhân viên</h2><small>${people.length > 8 ? '8 người nhiều việc nhất' : 'số việc theo trạng thái'}</small></header>
      ${legend()}
      ${ranked.length ? `<ul class="wp-hbars">${ranked.map((entry) => {
        const tip = `${entry.user.name}: ${entry.items.length} việc — ${stackOrder.map(([key, label]) => `${label} ${entry.counts[key]}`).join(', ')}`;
        return `<li><button type="button" class="wp-hbar-row" data-person="${escape(entry.user.id)}" data-tip="${escape(tip)}" aria-label="${escape(tip)}">
          <span class="wp-hbar-name">${escape(entry.user.name)}</span>
          <span class="wp-hbar-track"><span class="wp-hbar" style="width:${(entry.items.length / most) * 100}%">${stackOrder.filter(([key]) => entry.counts[key]).map(([key]) => `<i class="is-${key}" style="flex:${entry.counts[key]}"></i>`).join('')}</span><b>${entry.items.length}</b></span>
        </button></li>`;
      }).join('')}</ul>` : '<p class="wp-card-empty">Chưa có dữ liệu.</p>'}
    </article>`;
  }

  // ---------- Employee list ----------
  function personRow(entry) {
    return `<button type="button" class="wp-row" data-person="${escape(entry.user.id)}">
      ${avatar(entry.user)}
      <span class="wp-row-name"><b>${escape(entry.user.name)}</b><small>${entry.assignedCount} việc MVGSM giao · ${entry.items.length - entry.assignedCount} việc riêng · ${updated(entry.lastUpdate)}</small></span>
      <span class="wp-row-bar">${stack(entry)}<span class="wp-counts">${columns.map(([key, label]) => `<span class="is-${key}">${label} <b>${entry.counts[key]}</b></span>`).join('')}</span></span>
      <span class="wp-rate ${level(entry.rate)}">${pct(entry.rate)}</span>
      <span class="wp-go" aria-hidden="true">›</span>
    </button>`;
  }

  function listView() {
    const all = data.people;
    const items = all.flatMap((entry) => entry.items);
    const shown = all.filter((entry) => {
      if (query && !entry.user.name.toLowerCase().includes(query)) return false;
      if (filter === 'behind') return entry.rate !== null && entry.rate < 70;
      if (filter === 'good') return entry.rate !== null && entry.rate >= 100;
      return true;
    }).sort((a, b) => (a.rate ?? 999) - (b.rate ?? 999));
    if (!all.length) return `${header()}<p class="wp-empty">Tháng này chưa có ai có việc trên Bảng công việc.</p>`;
    return `${header()}
      ${kpiTiles(all, items)}
      <section class="wp-dash is-three">${statusCard(items)}${leadersCard(all)}${attentionCard(items)}</section>
      <section class="wp-dash is-split">${dailyCard(items)}${peopleCard(all)}</section>
      <section class="wp-people">
        <header class="wp-section-head"><h2>Danh sách nhân viên <span class="wp-count">${all.length}</span></h2>
          <div class="wp-tools">
            <input type="search" placeholder="Tìm nhân viên…" value="${escape(query)}" data-search />
            <div class="wp-seg">${[['all', 'Tất cả'], ['behind', 'Đang chậm'], ['good', 'Đạt mục tiêu']].map(([key, label]) => `<button type="button" class="${filter === key ? 'is-active' : ''}" data-filter="${key}">${label}</button>`).join('')}</div>
          </div>
        </header>
        ${shown.length ? `<div class="wp-list">${shown.map(personRow).join('')}</div>` : '<p class="wp-empty">Không có nhân viên phù hợp bộ lọc.</p>'}
      </section>`;
  }

  function cardHtml(item) {
    const rate = rateOf(item.done, item.target);
    const unit = unitOf(item.title);
    const hasNumbers = item.target !== null || item.done !== null;
    const overdue = item.date && item.date < today && item.status !== 'done';
    return `<article class="wb-card wp-card${item.origin === 'mvgsm' ? ' is-mvgsm' : ''}">
      <div class="wb-card-top">${item.origin === 'mvgsm' ? '<span class="wb-chip is-mvgsm">MVGSM giao</span>' : '<span class="wb-chip">Việc riêng</span>'}${item.date ? `<span class="wb-date${overdue ? ' is-overdue' : item.date === today ? ' is-today' : ''}">📅 ${item.date === today ? 'Hôm nay' : shortDate(item.date)}</span>` : ''}</div>
      <b>${escape(item.title)}</b>
      ${item.detail ? `<small>${escape(item.detail)}</small>` : ''}
      ${item.goal ? `<span class="wb-link">🎯 ${escape(item.goal)}</span>` : ''}
      ${hasNumbers ? `<div class="wb-progress"><span>Đạt <b>${fmt(item.done ?? 0)}</b>${item.target ? ` / ${fmt(item.target)}` : ''}${unit ? ` ${escape(unit)}` : ''}</span>${rate === null ? '' : `<em class="${level(rate)}">${rate.toLocaleString('vi-VN')}%</em>`}${item.target ? `<span class="wb-mini ${level(rate)}"><i style="width:${Math.min(100, rate || 0)}%"></i></span>` : ''}</div>` : ''}
      ${item.note ? `<p class="wb-note">${escape(item.note)}</p>` : ''}
    </article>`;
  }

  function detailView(entry) {
    return `${header()}
      <section class="wp-detail-head">
        <button type="button" class="wp-back" data-back>← Tổng quan</button>
        ${avatar(entry.user, true)}
        <div class="wp-detail-name"><b>${escape(entry.user.name)}</b><small>${entry.assignedCount} việc MVGSM giao · ${entry.counts.done}/${entry.items.length} việc hoàn thành · ${updated(entry.lastUpdate)}</small>${stack(entry)}</div>
        <div class="wp-detail-rate"><span>Tiến độ</span><b class="${level(entry.rate)}">${pct(entry.rate)}</b></div>
      </section>
      <section class="wb-kanban">
        ${columns.map(([status, label, icon]) => {
          const cards = entry.items.filter((item) => item.status === status).sort((a, b) => (a.origin === 'mvgsm' ? 0 : 1) - (b.origin === 'mvgsm' ? 0 : 1));
          return `<div class="wb-col is-${status}">
            <header><span>${icon} ${label}</span><em>${cards.length}</em></header>
            <div class="wb-cards">${cards.map(cardHtml).join('') || `<p class="wb-col-empty">Không có việc ${statusText[status].toLowerCase()}</p>`}</div>
          </div>`;
        }).join('')}
      </section>`;
  }

  // One floating tooltip for every chart mark (hover or keyboard focus).
  const tooltip = document.createElement('div');
  tooltip.className = 'wp-tooltip';
  tooltip.hidden = true;
  document.body.append(tooltip);
  const showTip = (target) => {
    const text = target?.dataset.tip;
    if (!text) { tooltip.hidden = true; return; }
    tooltip.textContent = text;
    tooltip.hidden = false;
    const box = target.getBoundingClientRect();
    const tipBox = tooltip.getBoundingClientRect();
    const left = Math.min(window.innerWidth - tipBox.width - 8, Math.max(8, box.left + box.width / 2 - tipBox.width / 2));
    const top = box.top - tipBox.height - 8 < 8 ? box.bottom + 8 : box.top - tipBox.height - 8;
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
  };
  root.addEventListener('mouseover', (event) => showTip(event.target.closest('[data-tip]')));
  root.addEventListener('focusin', (event) => showTip(event.target.closest('[data-tip]')));
  root.addEventListener('mouseleave', () => { tooltip.hidden = true; });
  root.addEventListener('focusout', () => { tooltip.hidden = true; });
  root.addEventListener('scroll', () => { tooltip.hidden = true; }, { passive: true });

  function render() {
    tooltip.hidden = true;
    const entry = selected ? data.people.find((person) => person.user.id === selected) : null;
    if (selected && !entry) selected = '';
    root.innerHTML = entry ? detailView(entry) : listView();
    syncUrl();
    root.querySelector('[data-month]').addEventListener('change', (event) => { if (event.target.value) { month = event.target.value; load(); } });
    root.querySelector('[data-back]')?.addEventListener('click', () => { selected = ''; render(); root.scrollTo({ top: 0 }); });
    root.querySelectorAll('[data-person]').forEach((button) => button.addEventListener('click', () => { selected = button.dataset.person; render(); root.scrollTo({ top: 0 }); }));
    const search = root.querySelector('[data-search]');
    search?.addEventListener('input', () => { query = search.value.trim().toLowerCase(); render(); const again = root.querySelector('[data-search]'); again.focus(); again.setSelectionRange(again.value.length, again.value.length); });
    root.querySelectorAll('[data-filter]').forEach((button) => button.addEventListener('click', () => { filter = button.dataset.filter; render(); }));
  }

  async function load() {
    root.innerHTML = '<p class="wp-empty">Đang tải…</p>';
    try {
      const response = await fetch(`/api/work-board/progress?month=${month}`, { cache: 'no-store' });
      const body = await response.text();
      if (!response.ok) throw new Error(body || 'Không tải được tiến độ.');
      data = JSON.parse(body);
      render();
    } catch (error) {
      root.innerHTML = `<p class="wp-empty">${escape(error.message)}</p>`;
    }
  }

  load();
})();
