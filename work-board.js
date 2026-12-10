// Bảng công việc cá nhân: mục tiêu & việc giao từ Bảng MVGSM tổng tự hiện ở đây; mỗi người tự sắp xếp,
// chọn ngày làm, ghi chú và thêm việc riêng. Quản lý xem được bảng của từng nhân viên.
(() => {
  const root = document.querySelector('[data-work-board]');
  if (!root) return;
  const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const fmt = (value) => (value === null || value === undefined || value === '' ? '—' : Number(value).toLocaleString('vi-VN', { maximumFractionDigits: 2 }));
  // Số gọn cho ô nhỏ: 82.500.000 -> 82,5 tr; 1.200.000.000 -> 1,2 tỷ.
  const compact = (value) => {
    if (value === null || value === undefined || value === '') return '—';
    const n = Number(value);
    if (Math.abs(n) >= 1e9) return `${(n / 1e9).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} tỷ`;
    if (Math.abs(n) >= 1e6) return `${(n / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} tr`;
    return fmt(n);
  };
  const level = (rate) => (rate === null ? 'is-none' : rate >= 100 ? 'is-good' : rate >= 70 ? 'is-warn' : 'is-bad');
  const rateOf = (result, target) => (result === null || !target ? null : Math.round((result / target) * 1000) / 10);
  const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const columns = [['todo', 'Cần làm', '📝'], ['doing', 'Đang làm', '⏳'], ['done', 'Hoàn thành', '✅']];
  const request = async (url, options = {}) => {
    const response = await fetch(url, { cache: 'no-store', headers: { 'Content-Type': 'application/json' }, ...options });
    const body = await response.text();
    if (!response.ok) throw new Error(body || 'Có lỗi xảy ra, vui lòng thử lại.');
    return body ? JSON.parse(body) : {};
  };
  const params = new URLSearchParams(location.search);
  let month = /^\d{4}-\d{2}$/.test(params.get('month') || '') ? params.get('month') : today.slice(0, 7);
  let viewUser = params.get('user') || '';
  let data = null;

  const monthLabel = (key) => `Tháng ${Number(key.slice(5))}/${key.slice(0, 4)}`;
  const shortDate = (key) => `${key.slice(8, 10)}/${key.slice(5, 7)}`;
  const avatar = (user) => `<span class="wb-avatar">${user?.picture ? `<img src="${escape(user.picture)}" alt="" referrerpolicy="no-referrer" />` : escape((user?.name || '?').charAt(0).toUpperCase())}</span>`;
  const goalOf = (id) => data.assigned.find((goal) => goal.goalId === id);
  const firstLine = (value) => String(value || '').split('\n')[0];

  function render() {
    const own = data.own;
    root.innerHTML = `
      <div class="wb-head">
        <div>
          <span class="wb-eyebrow">CÔNG VIỆC</span>
          <h1>Bảng công việc</h1>
          <p>${own ? 'Việc được giao từ Bảng MVGSM tổng tự hiện ở đây. Bạn tự sắp xếp, chọn ngày làm và thêm việc riêng.' : `Đang xem bảng của <b>${escape(data.user.name)}</b>`}</p>
        </div>
        <div class="wb-actions">
          ${own ? '' : `<a class="wb-back" href="work-progress.html?month=${month}">← Theo dõi tiến độ</a>`}
          <label class="wb-field">Tháng<input type="month" value="${month}" data-month /></label>
        </div>
      </div>
      ${trackTable()}
      <section class="wb-kanban">
        ${columns.map(([status, label, icon]) => {
          const cards = data.cards.filter((card) => card.status === status).sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || (a.order || 0) - (b.order || 0));
          return `<div class="wb-col is-${status}" data-col="${status}">
            <header><span>${icon} ${label}</span><em>${cards.length}</em>${status === 'todo' && own ? '<button type="button" class="wb-add" data-add title="Thêm việc">＋</button>' : ''}</header>
            <div class="wb-cards" data-drop="${status}">${cards.map(cardHtml).join('') || `<p class="wb-col-empty">${status === 'done' ? 'Việc đạt đủ mục tiêu sẽ tự vào đây' : status === 'doing' ? 'Nhập số đã đạt, việc sẽ tự vào đây' : 'Chưa có việc'}</p>`}</div>
          </div>`;
        }).join('')}
      </section>`;
    bind();
  }

  // Theo dõi mục tiêu: mỗi dòng một mục tiêu được giao, cột là các tuần (đạt / mục tiêu) và cả tháng.
  function trackTable() {
    if (!data.assigned.length) return '';
    const cell = (result, target, title) => {
      const rate = rateOf(result, target);
      return `<td class="${level(rate)}" title="${escape(title)}: ${fmt(result)} / ${fmt(target)}${rate === null ? '' : ` (${rate.toLocaleString('vi-VN')}%)`}"><div class="wb-cell"><b>${compact(result)}</b><i>/ ${compact(target)}</i></div><span class="wb-mini ${level(rate)}"><i style="width:${Math.min(100, rate || 0)}%"></i></span></td>`;
    };
    return `<section class="wb-track">
      <header><h2>📊 Theo dõi mục tiêu · ${monthLabel(month)}</h2><small>Kết quả lấy từ Báo cáo tuần MVGSM · đạt / mục tiêu</small></header>
      <div class="wb-track-wrap"><table class="wb-track-table">
        <thead><tr><th class="is-goal">Mục tiêu</th>${data.weeks.map((week) => `<th title="${escape(week.label)}">${escape(week.label.split(' (')[0])}<small>${escape((week.label.match(/\((.*)\)/) || [])[1] || '')}</small></th>`).join('')}<th class="is-month">Cả tháng</th><th class="is-rate">TLHT</th></tr></thead>
        <tbody>${data.assigned.map((goal) => {
          const rate = rateOf(goal.result, goal.target);
          return `<tr><th class="is-goal"><span class="wb-tag">${escape(goal.section)}</span><b>${escape(firstLine(goal.name))}</b></th>${goal.weeks.map((week) => cell(week.result, week.target, week.label)).join('')}${cell(goal.result, goal.target, 'Cả tháng').replace('<td class="', '<td class="is-month ')}<td class="is-rate">${rate === null ? '<span class="wb-dash">—</span>' : `<span class="wb-rate ${level(rate)}">${rate.toLocaleString('vi-VN')}%</span>`}</td></tr>`;
        }).join('')}</tbody>
      </table></div>
    </section>`;
  }

  function goalCard(goal) {
    const rate = rateOf(goal.result, goal.target);
    return `<article class="wb-goal">
      <div class="wb-goal-top"><span class="wb-tag">${escape(goal.section)}${goal.code ? ` · ${escape(goal.code)}` : ''}</span>${rate === null ? '' : `<span class="wb-rate ${level(rate)}">${rate.toLocaleString('vi-VN')}%</span>`}</div>
      <h3>${escape(firstLine(goal.name))}</h3>
      <div class="wb-goal-nums"><span>Mục tiêu tháng <b>${fmt(goal.target)}</b></span><span>Kết quả <b>${fmt(goal.result)}</b></span></div>
      <span class="wb-bar ${level(rate)}"><i style="width:${Math.min(100, rate || 0)}%"></i></span>
      <div class="wb-weeks">${goal.weeks.map((week) => `<span title="${escape(week.label)}: ${fmt(week.result)} / ${fmt(week.target)}${week.mine !== null ? ` · bạn nộp ${fmt(week.mine)}` : ''}" class="${level(rateOf(week.result, week.target))}"><small>${escape(week.label.split(' (')[0])}</small><b>${compact(week.result)}</b><i>/ ${compact(week.target)}</i></span>`).join('')}</div>
    </article>`;
  }

  // Đơn vị trong ngoặc ở cuối tên việc, VD "Họp sáng thứ Hai (buổi)" -> "buổi".
  const unitOf = (title) => (/\(([^()]{1,20})\)\s*$/.exec(String(title || '')) || [])[1] || '';

  function cardHtml(card) {
    const goal = goalOf(card.goalId);
    const unit = unitOf(card.title);
    const hasNumbers = card.target !== null && card.target !== undefined || card.done !== null && card.done !== undefined;
    const cardRate = rateOf(card.done ?? null, card.target);
    const overdue = card.date && card.date < today && card.status !== 'done';
    return `<article class="wb-card${card.origin === 'mvgsm' ? ' is-mvgsm' : ''}" data-card="${escape(card.id)}">
      <div class="wb-card-top">${card.origin === 'mvgsm' ? '<span class="wb-chip is-mvgsm">MVGSM giao</span>' : '<span class="wb-chip">Việc của tôi</span>'}${card.date ? `<span class="wb-date${overdue ? ' is-overdue' : card.date === today ? ' is-today' : ''}">📅 ${card.date === today ? 'Hôm nay' : shortDate(card.date)}</span>` : ''}</div>
      <b>${escape(card.title)}</b>
      ${card.detail ? `<small>${escape(card.detail)}</small>` : ''}
      ${goal ? `<span class="wb-link">🎯 ${escape(firstLine(goal.name))}</span>` : ''}
      ${hasNumbers ? `<div class="wb-progress"><span>Đạt <b>${fmt(card.done ?? 0)}</b>${card.target ? ` / ${fmt(card.target)}` : ''}${unit ? ` ${escape(unit)}` : ''}</span>${cardRate === null ? '' : `<em class="${level(cardRate)}">${cardRate.toLocaleString('vi-VN')}%</em>`}${card.target ? `<span class="wb-mini ${level(cardRate)}"><i style="width:${Math.min(100, cardRate || 0)}%"></i></span>` : ''}</div>` : ''}
      ${card.note ? `<p class="wb-note">${escape(card.note)}</p>` : ''}
    </article>`;
  }

  function openEditor(card) {
    const own = !card || card.origin === 'own';
    const dialog = document.createElement('div');
    dialog.className = 'wb-modal';
    dialog.innerHTML = `<form class="wb-modal-card" role="dialog" aria-modal="true">
      <button type="button" class="wb-close" data-close aria-label="Đóng">×</button>
      <h2>${card ? (own ? 'Sửa công việc' : 'Việc được giao') : 'Thêm công việc'}</h2>
      ${own ? `<label>Tên công việc<input name="title" maxlength="200" required value="${escape(card?.title || '')}" placeholder="VD: Quay video 3 mã ngôi sao" /></label>
        <label>Thuộc mục tiêu<select name="goalId"><option value="">— Không gắn mục tiêu —</option>${data.assigned.map((goal) => `<option value="${escape(goal.goalId)}" ${goal.goalId === card?.goalId ? 'selected' : ''}>${escape(`${goal.section}: ${firstLine(goal.name)}`)}</option>`).join('')}</select></label>`
        : `<div class="wb-assigned"><b>${escape(card.title)}</b>${card.detail ? `<small>Chiến lược: ${escape(card.detail)}</small>` : ''}${goalOf(card.goalId) ? `<small>🎯 ${escape(firstLine(goalOf(card.goalId).name))}</small>` : ''}<em>Nội dung do quản lý giao trong Bảng MVGSM tổng.</em></div>`}
      <div class="wb-row"><div class="wb-auto-date"><span>Ngày làm</span><b>📅 ${card?.date && card.date !== today ? `${shortDate(card.date)} → ` : ''}Hôm nay ${shortDate(today)}</b><small>Tự ghi theo ngày cập nhật</small></div>
        <label data-status-field>Trạng thái<select name="status">${columns.map(([value, label]) => `<option value="${value}" ${value === (card?.status || 'todo') ? 'selected' : ''}>${label}</option>`).join('')}</select></label></div>
      <div class="wb-row"><label>Mục tiêu (số)${unitOf(card?.title) ? ` · ${escape(unitOf(card.title))}` : ''}${card?.targetLocked ? ' 🔒' : ''}<input name="target" type="number" min="0" step="any" inputmode="decimal" value="${card?.target ?? ''}" placeholder="VD: 4" ${card?.targetLocked ? 'readonly title="Mục tiêu do quản lý đặt trong Bảng MVGSM tổng"' : ''} /></label>
        <label>Đã đạt (số)<input name="done" type="number" min="0" step="any" inputmode="decimal" value="${card?.done ?? ''}" placeholder="VD: 2" /></label></div>
      <p class="wb-auto-note" data-auto-note></p>
      <label>Ghi chú<textarea name="note" rows="3" maxlength="2000" placeholder="Tự ghi kế hoạch, tiến độ…">${escape(card?.note || '')}</textarea></label>
      <p class="wb-error" hidden></p>
      <div class="wb-modal-actions">${card && own ? '<button type="button" class="wb-btn is-danger" data-delete>Xóa</button>' : '<span></span>'}<button type="submit" class="wb-btn is-primary">Lưu</button></div>
    </form>`;
    document.body.append(dialog);
    const form = dialog.querySelector('form');
    const close = () => dialog.remove();
    dialog.addEventListener('click', (event) => { if (event.target === dialog || event.target.closest('[data-close]')) close(); });
    // Có mục tiêu số thì cột tự chạy theo số đã đạt; không có mới chọn trạng thái tay.
    const syncAuto = () => {
      const target = Number(form.target.value);
      const done = Number(form.done.value) || 0;
      const auto = form.target.value !== '' && target > 0;
      form.querySelector('[data-status-field]').hidden = auto;
      const note = form.querySelector('[data-auto-note]');
      note.hidden = !auto;
      if (auto) note.innerHTML = done >= target ? '✅ Đạt đủ mục tiêu · việc sẽ chuyển sang <b>Hoàn thành</b>' : done > 0 ? `⏳ Còn ${fmt(target - done)} nữa · việc nằm ở <b>Đang làm</b>` : '📝 Nhập số đã đạt để việc chuyển sang <b>Đang làm</b>';
    };
    form.target.addEventListener('input', syncAuto);
    form.done.addEventListener('input', syncAuto);
    syncAuto();
    (card ? form.done : form.querySelector('input, select, textarea'))?.focus();
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(form));
      try {
        await saveCard({ ...(card || {}), ...values, id: card?.id || '' });
        close();
      } catch (error) {
        const box = form.querySelector('.wb-error');
        box.textContent = error.message;
        box.hidden = false;
      }
    });
    form.querySelector('[data-delete]')?.addEventListener('click', async () => {
      if (!confirm('Xóa công việc này?')) return;
      Object.assign(data, await request(`/api/work-board/cards/${card.id}?month=${month}`, { method: 'DELETE' }));
      close();
      render();
    });
  }

  async function saveCard(card) {
    Object.assign(data, await request(`/api/work-board/cards?month=${month}`, { method: 'POST', body: JSON.stringify({ card }) }));
    render();
  }

  function bind() {
    root.querySelector('[data-month]').addEventListener('change', (event) => { if (event.target.value) { month = event.target.value; load(); } });
    root.querySelector('[data-user]')?.addEventListener('change', (event) => { viewUser = event.target.value; load(); });
    root.querySelector('[data-add]')?.addEventListener('click', () => openEditor(null));
    if (!data.own) return;
    root.querySelectorAll('[data-card]').forEach((element) => {
      const card = data.cards.find((item) => item.id === element.dataset.card);
      element.addEventListener('click', () => openEditor(card));
    });
  }

  async function load() {
    root.innerHTML = '<p class="wb-loading">Đang tải…</p>';
    try {
      data = await request(`/api/work-board?month=${month}${viewUser ? `&user=${encodeURIComponent(viewUser)}` : ''}`);
      const url = new URL(location.href);
      url.searchParams.set('month', month);
      if (viewUser && !data.own) url.searchParams.set('user', viewUser); else url.searchParams.delete('user');
      history.replaceState(null, '', url);
      render();
    } catch (error) {
      root.innerHTML = `<p class="wb-loading">${escape(error.message)}</p>`;
    }
  }
  load();
})();
