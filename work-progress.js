// Theo dõi tiến độ (quản lý): danh sách nhân viên được giao việc từ Bảng MVGSM tổng;
// nhấn vào một người để xem bảng tiến độ Cần làm / Đang làm / Hoàn thành của họ.
(() => {
  const root = document.querySelector('[data-work-progress]');
  if (!root) return;
  const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const fmt = (value) => (value === null || value === undefined || value === '' ? '—' : Number(value).toLocaleString('vi-VN', { maximumFractionDigits: 2 }));
  const level = (rate) => (rate === null ? 'is-none' : rate >= 100 ? 'is-good' : rate >= 70 ? 'is-warn' : 'is-bad');
  const rateOf = (done, target) => (!target ? null : Math.round(((done || 0) / target) * 1000) / 10);
  const pct = (rate) => (rate === null ? '—' : `${rate.toLocaleString('vi-VN')}%`);
  const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const shortDate = (key) => `${key.slice(8, 10)}/${key.slice(5, 7)}`;
  const unitOf = (title) => (/\(([^()]{1,20})\)\s*$/.exec(title || '') || [])[1] || '';
  const columns = [['todo', 'Cần làm', '📝'], ['doing', 'Đang làm', '⏳'], ['done', 'Hoàn thành', '✅']];
  const statusText = { todo: 'Cần làm', doing: 'Đang làm', done: 'Hoàn thành' };
  const params = new URLSearchParams(location.search);
  let month = /^\d{4}-\d{2}$/.test(params.get('month') || '') ? params.get('month') : today.slice(0, 7);
  let selected = params.get('user') || '';
  let query = '';
  let filter = 'all';
  let data = null;

  const avatar = (user, big = false) => `<span class="wp-avatar${big ? ' is-big' : ''}">${user?.picture ? `<img src="${escape(user.picture)}" alt="" referrerpolicy="no-referrer" />` : escape((user?.name || '?').charAt(0).toUpperCase())}</span>`;
  const stack = (entry) => `<div class="wp-stack" aria-hidden="true">${['done', 'doing', 'todo'].map((key) => entry.counts[key] ? `<i class="is-${key}" style="flex:${entry.counts[key]}"></i>` : '').join('')}</div>`;
  const updated = (date) => (date ? `cập nhật ${date === today ? 'hôm nay' : shortDate(date)}` : 'chưa cập nhật');

  function syncUrl() {
    const url = new URL(location.href);
    url.searchParams.set('month', month);
    if (selected) url.searchParams.set('user', selected); else url.searchParams.delete('user');
    history.replaceState(null, '', url);
  }

  function header() {
    return `<header class="wp-head">
      <div><span class="wp-eyebrow">MVGSM</span><h1>Theo dõi tiến độ</h1><p>Nhân viên có việc trong tháng (việc MVGSM giao và việc tự thêm) — nhấn vào một người để xem tiến độ.</p></div>
      <label class="wp-month">Tháng<input type="month" value="${month}" data-month /></label>
    </header>`;
  }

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
    const rated = all.filter((entry) => entry.rate !== null);
    const avg = rated.length ? Math.round((rated.reduce((sum, entry) => sum + entry.rate, 0) / rated.length) * 10) / 10 : null;
    const behind = all.filter((entry) => entry.rate !== null && entry.rate < 70).length;
    const shown = all.filter((entry) => {
      if (query && !entry.user.name.toLowerCase().includes(query)) return false;
      if (filter === 'behind') return entry.rate !== null && entry.rate < 70;
      if (filter === 'good') return entry.rate !== null && entry.rate >= 100;
      return true;
    }).sort((a, b) => (a.rate ?? 999) - (b.rate ?? 999));
    return `${header()}
      <section class="wp-summary">
        <div><span>Nhân viên có việc</span><b>${all.length}</b></div>
        <div><span>Việc hoàn thành</span><b>${items.filter((item) => item.status === 'done').length}<small> / ${items.length}</small></b></div>
        <div><span>Tiến độ trung bình</span><b class="${level(avg)}">${pct(avg)}</b></div>
        <div><span>Đang chậm (&lt; 70%)</span><b class="${behind ? 'is-bad' : ''}">${behind}</b></div>
      </section>
      <div class="wp-tools">
        <input type="search" placeholder="Tìm nhân viên…" value="${escape(query)}" data-search />
        <div class="wp-seg">${[['all', 'Tất cả'], ['behind', 'Đang chậm'], ['good', 'Đạt mục tiêu']].map(([key, label]) => `<button type="button" class="${filter === key ? 'is-active' : ''}" data-filter="${key}">${label}</button>`).join('')}</div>
      </div>
      ${shown.length ? `<div class="wp-list">${shown.map(personRow).join('')}</div>` : `<p class="wp-empty">${all.length ? 'Không có nhân viên phù hợp bộ lọc.' : 'Tháng này chưa có ai có việc trên Bảng công việc.'}</p>`}`;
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
        <button type="button" class="wp-back" data-back>← Danh sách</button>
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

  function render() {
    const entry = selected ? data.people.find((person) => person.user.id === selected) : null;
    if (selected && !entry) selected = '';
    root.innerHTML = entry ? detailView(entry) : listView();
    syncUrl();
    root.querySelector('[data-month]').addEventListener('change', (event) => { if (event.target.value) { month = event.target.value; load(); } });
    root.querySelector('[data-back]')?.addEventListener('click', () => { selected = ''; render(); window.scrollTo({ top: 0 }); });
    root.querySelectorAll('[data-person]').forEach((button) => button.addEventListener('click', () => { selected = button.dataset.person; render(); window.scrollTo({ top: 0 }); }));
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
