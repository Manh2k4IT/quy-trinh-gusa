(function () {
  const panels = Object.fromEntries([...document.querySelectorAll('[data-wr-panel]')].map((panel) => [panel.dataset.wrPanel, panel]));
  const tabs = document.querySelector('[data-wr-tabs]');
  // Tab icon in its own span so inactive tabs can show it in grey.
  tabs?.querySelectorAll('button').forEach((button) => {
    const match = /^(\S+)\s+(.+)$/.exec(button.textContent.trim());
    if (!match) return;
    const icon = document.createElement('span'); icon.className = 'wr-tab-icon'; icon.setAttribute('aria-hidden', 'true'); icon.textContent = match[1];
    const label = document.createElement('span'); label.textContent = match[2];
    button.replaceChildren(icon, label);
  });
  const statusChip = document.querySelector('[data-wr-status]');
  const dateLabel = document.querySelector('[data-wr-date]');
  const modal = document.querySelector('[data-wr-modal]');
  const modalBody = document.querySelector('[data-wr-modal-body]');
  const typeLabels = { check: 'Đánh dấu hoàn thành', number: 'Nhập số', text: 'Nhập chữ', select: 'Chọn một', photo: 'Chụp ảnh', file: 'Tải file lên', link: 'Dán link' };
  const typeIcons = { check: '✓', number: '123', text: 'Aa', select: '☰', photo: '📷', file: '📎', link: '🔗' };
  const typeShort = { check: 'Hoàn thành', number: 'Số', text: 'Chữ', select: 'Chọn', photo: 'Ảnh', file: 'File', link: 'Link' };
  // Inputs an item can carry next to its main one (e.g. a number with a file attached).
  const extraTypes = ['photo', 'file', 'link', 'text'];
  const extraNames = { photo: 'ảnh', file: 'file', link: 'link', text: 'ghi chú' };
  const partsOf = (item) => [{ type: item.type, extra: false, required: item.required }, ...(item.extras || []).map((extra) => ({ type: extra.type, extra: true, required: extra.required }))];
  const fileAccept = '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.jpg,.jpeg,.png,.webp,.zip';
  const fileSize = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
  const weekdayNames = ['', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
  const weekdayLong = ['', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];
  const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const clock = (value) => new Date(value).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  const shortDate = (key) => (key ? `${key.slice(8, 10)}/${key.slice(5, 7)}/${key.slice(0, 4)}` : '');
  const request = async (url, options = {}) => {
    const response = await fetch(url, { cache: 'no-store', headers: { 'Content-Type': 'application/json' }, ...options });
    const body = await response.text();
    if (!response.ok) throw new Error(body || 'Có lỗi xảy ra, vui lòng thử lại.');
    return body ? JSON.parse(body) : {};
  };
  // Loại báo cáo chọn từ trang Báo cáo công việc: ngày, tuần hoặc tháng · KPI.
  const reportTypes = { daily: 'Báo cáo ngày', weekly: 'Báo cáo tuần', monthly: 'Báo cáo tháng · KPI' };
  const reportType = reportTypes[new URLSearchParams(location.search).get('type')] ? new URLSearchParams(location.search).get('type') : '';
  // Kế hoạch tự lên làm một lần ("once") thuộc Báo cáo ngày.
  const ofType = (frequency) => !reportType || (frequency === 'once' ? 'daily' : frequency || 'daily') === reportType;
  const rawRequest = request;
  const typedRequest = async (url, options = {}) => {
    const body = await rawRequest(url, options);
    if (!reportType || (options.method && options.method !== 'GET')) return body;
    const path = url.split('?')[0];
    if (path === '/api/work-reports/today' && Array.isArray(body.items)) body.items = body.items.filter((item) => ofType(item.template?.schedule?.frequency));
    if (['/api/work-reports/history', '/api/work-reports/overview'].includes(path) && Array.isArray(body.rows)) body.rows = body.rows.filter((row) => ofType(row.frequency));
    if (path === '/api/work-reports/templates' && Array.isArray(body.templates)) body.templates = body.templates.filter((template) => ofType(template.schedule?.frequency));
    return body;
  };
  if (reportType) {
    const heading = document.querySelector('.wr-eyebrow')?.parentElement;
    heading?.querySelector('h1') && (heading.querySelector('h1').textContent = reportTypes[reportType]);
    const eyebrow = document.querySelector('.wr-eyebrow');
    if (eyebrow) eyebrow.innerHTML = '<a href="work-report-choice.html" class="wr-back-link">‹ Báo cáo công việc</a>';
    document.title = `${reportTypes[reportType]} - Quy Trình`;
    const crumb = document.querySelector('.breadcrumbs strong');
    if (crumb) crumb.textContent = reportTypes[reportType];
  }
  // Mở từ menu Quản lý báo cáo / Mẫu báo cáo: đổi tiêu đề trang cho khớp.
  // ?view=manage → Quản lý báo cáo (Tiến độ KPI, Theo dõi); ?view=templates → Mẫu báo cáo (Mẫu báo cáo, Phòng ban & vị trí).
  const managerViews = { manage: { title: 'Quản lý báo cáo', tabs: ['overview', 'kpi'] }, templates: { title: 'Mẫu báo cáo', tabs: ['templates', 'structure'] }, plans: { title: 'Kế hoạch tự lên của nhân viên', tabs: [] } };
  const managerViewKey = new URLSearchParams(location.search).get('view');
  const reportTypeShort = { daily: 'ngày', weekly: 'tuần', monthly: 'tháng · KPI' };
  const managerView = managerViews[managerViewKey] ? (managerViewKey === 'manage' && reportType ? `Quản lý báo cáo ${reportTypeShort[reportType]}` : managerViews[managerViewKey].title) : '';
  if (managerView) {
    document.body.dataset.wrView = managerViewKey;
    const titleElement = document.querySelector('.wr-eyebrow')?.parentElement?.querySelector('h1');
    if (titleElement) titleElement.textContent = managerView;
    const eyebrow = document.querySelector('.wr-eyebrow');
    if (eyebrow) eyebrow.innerHTML = managerViewKey === 'manage' && reportType ? '<a href="work-report-manage.html" class="wr-back-link">‹ Quản lý báo cáo</a>' : 'MVGSM';
    // Trang Kế hoạch tự lên: không có dòng nhỏ phía trên tiêu đề.
    if (managerViewKey === 'plans') { eyebrow?.remove(); document.body.classList.add('wr-is-plans'); }
    document.title = `${managerView} - Quy Trình`;
    const crumb = document.querySelector('.breadcrumbs strong');
    if (crumb) crumb.textContent = managerView;
  }
  const setTabCount = (key, count) => {
    const tab = tabs?.querySelector(`[data-wr-tab="${key}"]`);
    if (!tab) return;
    let badge = tab.querySelector('.wr-tab-count');
    if (!badge) { badge = document.createElement('span'); badge.className = 'wr-tab-count'; tab.append(badge); }
    badge.textContent = count;
  };
  let me = { name: '' };
  let today = null;
  const drafts = {};

  const openModal = (html) => { modalBody.innerHTML = html; modal.hidden = false; };
  const closeModal = () => { modal.hidden = true; modal.classList.remove('is-wide'); modalBody.innerHTML = ''; };
  modal.addEventListener('click', (event) => { if (event.target === modal || event.target.closest('[data-wr-close]')) closeModal(); });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !modal.hidden) closeModal(); });

  // Small labels on report cards: how often the report is due, and whether it counts toward KPI.
  const kindTags = (template) => {
    const frequency = template.schedule?.frequency || 'daily';
    const label = { daily: 'Báo cáo ngày', weekly: 'Báo cáo tuần', monthly: 'Báo cáo tháng', once: 'Việc một lần' }[frequency] || 'Báo cáo ngày';
    const self = template.source === 'self-plan' ? `<span class="wr-tag is-self">🙋 Tự lên</span>${template.optional ? '<span class="wr-tag is-optional">Không bắt buộc</span>' : ''}` : '';
    return `${self}<span class="wr-tag is-${frequency}">${label}</span>${template.kpi ? '<span class="wr-tag is-kpi">📈 KPI</span>' : ''}`;
  };

  const scheduleText = (schedule = {}) => {
    const range = schedule.startDate || schedule.endDate ? ` · ${schedule.startDate ? `từ ${shortDate(schedule.startDate)}` : ''}${schedule.endDate ? ` đến ${shortDate(schedule.endDate)}` : ''}` : '';
    if (schedule.frequency === 'once') return `Một lần, hạn ${shortDate(schedule.dueDate)}`;
    if (schedule.frequency === 'weekly') return `Hằng tuần, ${schedule.openWeekday ? `mở ${weekdayLong[schedule.openWeekday]}, ` : ''}hạn ${weekdayLong[schedule.weekday || 6]}${range}`;
    if (schedule.frequency === 'monthly') return `Hằng tháng, ${schedule.openDay ? `mở ngày ${schedule.openDay}, ` : ''}hạn ngày ${schedule.monthDay || 28}${range}`;
    const days = schedule.weekdays?.length ? schedule.weekdays : [1, 2, 3, 4, 5, 6, 7];
    return `${days.length === 7 ? 'Mỗi ngày' : `Mỗi ${days.map((day) => weekdayNames[day]).join(', ')}`}${range}`;
  };

  // ---------- Photos: camera only, resized and stamped with time, name and item on the device ----------
  function stampPhoto(file, label) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Không đọc được ảnh, vui lòng chụp lại.'));
      reader.onload = () => {
        const image = new Image();
        image.onerror = () => reject(new Error('Không đọc được ảnh, vui lòng chụp lại.'));
        image.onload = () => {
          const scale = Math.min(1, 1280 / Math.max(image.width, image.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(image.width * scale);
          canvas.height = Math.round(image.height * scale);
          const context = canvas.getContext('2d');
          context.drawImage(image, 0, 0, canvas.width, canvas.height);
          const capturedAt = new Date();
          const size = Math.max(16, Math.round(canvas.width / 38));
          const barHeight = size * 2.9;
          context.fillStyle = 'rgba(0, 0, 0, .55)';
          context.fillRect(0, canvas.height - barHeight, canvas.width, barHeight);
          context.fillStyle = '#fff';
          context.font = `700 ${size}px "Be Vietnam Pro", Arial, sans-serif`;
          context.fillText(`${capturedAt.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} · ${capturedAt.toLocaleDateString('vi-VN')}`, size * .8, canvas.height - barHeight + size * 1.25);
          context.font = `500 ${Math.round(size * .85)}px "Be Vietnam Pro", Arial, sans-serif`;
          context.fillText(`${me.name} · ${label}`.slice(0, 80), size * .8, canvas.height - barHeight + size * 2.4);
          resolve({ data: canvas.toDataURL('image/jpeg', .8), capturedAt: capturedAt.toISOString() });
        };
        image.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  // ---------- My reports: one collapsible card per template due in its current period ----------
  const openCards = new Set();
  // A card is one template in one period (a report sent back for changes can sit next to the current one).
  const cardKey = (entry) => `${entry.template.id}|${entry.period.key}`;
  function renderMine() {
    const panel = panels.mine;
    const items = today.items;
    // A weekly/monthly report whose input opens later shows locked and does not count as to-do yet.
    items.forEach((item) => { item.locked = !item.report && Boolean(item.period.opensOn) && today.date < item.period.opensOn; });
    const done = items.filter((item) => (item.report && !item.revision) || item.locked).length;
    // Đã mở xem loại báo cáo này: số đỏ trên thẻ ở trang Báo cáo công việc mất đi cho tới khi có báo cáo mới cần nộp.
    if (reportType && !managerView) {
      try { localStorage.setItem(`gusa-wr-seen:${reportType}`, JSON.stringify(items.filter((item) => !item.locked && (!item.report || item.revision)).map((item) => `${item.template.id}|${item.period.key}|${item.revision ? 'r' : ''}`))); } catch {}
    }
    // Manager pages (Mẫu báo cáo, Quản lý báo cáo) do not show the personal "reports to submit" chip.
    statusChip.hidden = !items.length || Boolean(managerView);
    statusChip.className = `wr-status ${done === items.length ? 'is-done' : 'is-missing'}`;
    statusChip.textContent = done === items.length ? (items.some((item) => item.locked) ? 'Chưa có báo cáo cần nộp lúc này' : `Đã nộp đủ ${items.length} báo cáo`) : `Còn ${items.length - done} báo cáo cần nộp`;
    if (!items.length) {
      panel.innerHTML = '<div class="wr-empty"><span aria-hidden="true">🗂️</span><b>Hôm nay bạn không có báo cáo cần nộp</b><small>Khi Admin/CEO giao mẫu báo cáo cho bạn, nó sẽ hiện ở đây theo đúng lịch nộp. Xem báo cáo cũ ở tab "Lịch sử của tôi".</small></div>';
      return;
    }
    // Reports still to do come first and start open; submitted ones stay folded until tapped.
    const rank = (item) => (item.report ? 2 : item.locked ? 1 : 0);
    const ordered = [...items].sort((a, b) => rank(a) - rank(b));
    ordered.forEach((item) => { if ((!item.report || item.revision) && !item.locked && !item.seenOpen) { openCards.add(cardKey(item)); item.seenOpen = true; } });
    const submitted = items.filter((item) => item.report).length;
    const locked = items.filter((item) => item.locked).length;
    const todo = items.length - done;
    const percent = items.length ? Math.round((done / items.length) * 100) : 0;
    panel.innerHTML = `<div class="wr-mine-hero${todo ? '' : ' is-complete'}">
        <span class="wr-ring" style="--p:${percent}" role="img" aria-label="Đã xong ${done}/${items.length} báo cáo"><b>${done}<small>/${items.length}</small></b></span>
        <div class="wr-mine-text"><b>${todo ? `Còn ${todo} báo cáo cần nộp` : 'Tuyệt vời, bạn đã nộp đủ rồi 🎉'}</b><small>${todo ? 'Mở từng báo cáo bên dưới, điền các mục rồi bấm Nộp. Nộp xong vẫn sửa lại được.' : 'Không còn báo cáo nào cần nộp lúc này. Bạn vẫn có thể mở lại để xem hoặc sửa.'}</small></div>
        <div class="wr-summary"><span class="is-todo"><b>${todo}</b> cần nộp</span><span class="is-done"><b>${submitted}</b> đã nộp</span>${locked ? `<span class="is-locked"><b>${locked}</b> chưa mở</span>` : ''}</div>
      </div>`
      + ordered.map((entry) => {
        const { template, period, report } = entry;
        const state = entry.revision ? ['is-revision', 'Cần chỉnh sửa'] : report ? (report.late ? ['is-late', `Nộp trễ · ${clock(report.submittedAt)}`] : ['is-done', `Đã nộp · ${clock(report.submittedAt)}`]) : entry.locked ? ['is-locked', `Mở từ ${period.opensOn.slice(8, 10)}/${period.opensOn.slice(5, 7)}`] : entry.late ? ['is-missing', 'Quá hạn'] : ['is-pending', 'Chưa nộp'];
        const open = openCards.has(cardKey(entry));
        const frequency = ['daily', 'weekly', 'monthly'].includes(template.schedule?.frequency) ? template.schedule.frequency : 'daily';
        return `<section class="wr-report-card ${state[0]} is-f-${frequency}${open ? ' is-open' : ''}" data-template="${escape(cardKey(entry))}">
          <button type="button" class="wr-card-head" data-toggle-card aria-expanded="${open}">
            <span class="wr-card-icon" aria-hidden="true">${{ daily: '☀️', weekly: '🗓️', monthly: '📆' }[frequency]}<i class="wr-card-dot">${entry.revision ? '✎' : report ? '✓' : entry.locked ? '🔒' : '!'}</i></span>
            <span class="wr-card-title"><span class="wr-card-tags">${kindTags(template)}</span><b>${escape(template.name)}</b><small>${escape(period.label)} · <span class="wr-due">Hạn ${escape(period.dueLabel)} ${escape(template.deadline)}</span> · ${template.items.length} mục</small></span>
            <span class="wr-card-status"><span class="wr-pill ${state[0]}">${state[1]}</span><span class="wr-toggle-label">${open ? 'Thu gọn' : entry.revision ? 'Sửa & nộp lại' : report ? 'Xem / sửa' : entry.locked ? 'Xem' : 'Mở để nộp'}<i class="wr-chev" aria-hidden="true"></i></span></span>
          </button>
          <div class="wr-card-body"></div>
        </section>`;
      }).join('');
    panel.querySelectorAll('[data-toggle-card]').forEach((button) => {
      button.onclick = () => {
        const id = button.closest('[data-template]').dataset.template;
        if (openCards.has(id)) openCards.delete(id); else openCards.add(id);
        renderMine();
      };
    });
    ordered.filter((entry) => openCards.has(cardKey(entry))).forEach(renderForm);
  }

  function renderForm(entry) {
    const { template, period, report } = entry;
    const card = panels.mine.querySelector(`[data-template="${CSS.escape(cardKey(entry))}"] .wr-card-body`);
    if (entry.locked) {
      card.innerHTML = `<div class="wr-locked-note"><b>🔒 Báo cáo này mở nhập từ ngày ${escape(shortDate(period.opensOn))}</b><span>Hạn nộp ${escape(period.dueLabel)} ${escape(template.deadline)}. Gồm ${template.items.length} mục: ${template.items.map((item) => escape(item.label)).join(', ')}.</span></div>`;
      return;
    }
    const answers = Object.fromEntries((report?.answers || []).map((answer) => [answer.itemId, answer]));
    // One draft per item holding every input it has, seeded from the last submission.
    const draft = drafts[cardKey(entry)] ||= Object.fromEntries(template.items.map((item) => {
      const answer = answers[item.id] || {};
      return [item.id, {
        checked: answer.checked, value: answer.value, total: answer.total, note: answer.note || '', link: answer.link || '',
        photos: (answer.photos || []).map((photo) => ({ keep: photo.file, url: photo.url })),
        files: (answer.files || []).map((file) => ({ keep: file.file, name: file.name, size: file.size, url: file.url })),
      }];
    }));
    card.innerHTML = `<form class="wr-form" novalidate>
      ${entry.revision ? `<div class="wr-revision-note"><b>✎ ${escape(entry.revision.by || 'Admin/CEO')} yêu cầu chỉnh sửa KPI ${escape(period.label)}</b><span>${escape(entry.revision.note)}</span><small>Sửa số liệu bên dưới rồi bấm Nộp lại.</small></div>` : ''}
      ${template.requireBeforeCheckout && period.dueLabel === 'hôm nay' && !report ? '<p class="wr-note">🔒 Cần nộp báo cáo này trước khi check-out.</p>' : ''}
      ${template.items.map((item, index) => `<div class="wr-item">
        <div class="wr-item-label"><span class="wr-item-number">${index + 1}</span><b>${escape(item.label)}</b>${item.required ? '<em>Bắt buộc</em>' : ''}</div>
        ${item.hint ? `<p class="wr-item-hint">${escape(item.hint)}</p>` : ''}
        <div class="wr-item-field" data-field="${escape(item.id)}"></div>
      </div>`).join('')}
      <p class="wr-error" data-wr-error role="alert" hidden></p>
      <div class="wr-form-foot"><small>${template.items.length} mục${template.items.some((item) => item.required) ? ` · ${template.items.filter((item) => item.required).length} mục bắt buộc` : ''} · hạn ${escape(period.dueLabel)} ${escape(template.deadline)}</small><button class="wr-submit" type="submit">${report ? 'Cập nhật báo cáo' : 'Nộp báo cáo'}</button></div>
    </form>`;
    template.items.forEach((item) => renderField(card, item, draft[item.id]));
    card.querySelector('form').addEventListener('submit', (event) => submitReport(event, entry, draft));
  }

  // ---------- My history: submitted, late and missed reports over the last 30 days ----------
  let historyFilter = 'all';
  async function renderHistory() {
    const panel = panels.history;
    panel.innerHTML = '<p class="wr-empty">Đang tải...</p>';
    const { rows } = await typedRequest('/api/work-reports/history');
    const statusText = { submitted: 'Đã nộp', late: 'Nộp trễ', missing: 'Không nộp', pending: 'Chưa nộp', overdue: 'Quá hạn – còn nộp trễ được', skipped: 'Không làm (không bắt buộc)' };
    const count = (...statuses) => rows.filter((row) => statuses.includes(row.status)).length;
    const draw = () => {
      const visible = rows.filter((row) => historyFilter === 'all' || (historyFilter === 'missing' ? ['missing', 'pending', 'overdue'].includes(row.status) : row.status === historyFilter));
      const byDay = visible.reduce((map, row) => map.set(row.dueDate, [...(map.get(row.dueDate) || []), row]), new Map());
      panel.innerHTML = `<div class="wr-stats is-four"><div><span>Đã nộp</span><b class="is-done">${count('submitted')}</b></div><div><span>Nộp trễ</span><b class="is-late">${count('late')}</b></div><div><span>Không nộp</span><b class="is-missing">${count('missing')}</b></div><div><span>Đang chờ nộp</span><b class="is-upcoming">${count('pending', 'overdue')}</b></div></div>
        <div class="wr-filter-chips" role="tablist">${[['all', 'Tất cả'], ['submitted', 'Đã nộp'], ['late', 'Nộp trễ'], ['missing', 'Chưa nộp']].map(([value, label]) => `<button type="button" class="${historyFilter === value ? 'is-active' : ''}" data-history-filter="${value}">${label}</button>`).join('')}</div>
        ${visible.length ? [...byDay].map(([day, list]) => `<section class="wr-group"><h3>${escape(new Date(`${day}T00:00:00`).toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit' }))}</h3>
          ${list.map((row) => `<button type="button" class="wr-person wr-history-row is-${row.status}" ${row.reportId ? `data-report="${escape(row.reportId)}"` : row.status === 'overdue' ? 'data-go-mine' : 'disabled'}>
            <span class="wr-card-icon" aria-hidden="true">${row.reportId ? '✓' : row.status === 'pending' ? '✎' : row.status === 'overdue' ? '⏰' : row.status === 'skipped' ? '–' : '!'}</span>
            <span class="wr-person-info"><b>${escape(row.templateName)}</b><small>${escape(row.periodLabel)}${row.dueLabel ? ` · <span class="wr-due">hạn ${escape(row.dueLabel)}</span>` : ''}</small></span>
            ${row.selfPlan ? '<span class="wr-tag is-self">🙋 Tự lên</span>' : ''}<span class="wr-pill is-${row.status === 'pending' ? 'upcoming' : row.status}">${statusText[row.status]}${row.submittedAt ? ` · ${clock(row.submittedAt)}` : ''}</span>
            ${row.reportId ? '<span class="wr-view">Xem ›</span>' : row.status === 'overdue' ? '<span class="wr-view">Nộp trễ ›</span>' : ''}
          </button>`).join('')}</section>`).join('') : '<div class="wr-empty"><span aria-hidden="true">📭</span><b>Không có báo cáo nào</b><small>Thử chọn bộ lọc khác.</small></div>'}`;
      panel.querySelectorAll('[data-history-filter]').forEach((button) => { button.onclick = () => { historyFilter = button.dataset.historyFilter; draw(); }; });
      panel.querySelectorAll('[data-go-mine]').forEach((button) => { button.onclick = () => show('mine'); });
      panel.querySelectorAll('[data-report]').forEach((button) => { button.onclick = async () => openModal(reportDetail((await request(`/api/work-reports/${button.dataset.report}`)).report)); });
    };
    draw();
  }

  // ---------- Kế hoạch của tôi (báo cáo ngày): nhân viên tự tạo công việc, tự đặt hạn ----------
  // Mỗi kế hoạch là một mẫu báo cáo riêng của người tạo: hiện ở "Cần nộp" từ hôm nay tới hạn, nộp bằng các mục đã chọn.
  const planStatusText = { submitted: 'Đã hoàn thành', late: 'Hoàn thành trễ hạn', pending: 'Đang thực hiện', overdue: 'Quá hạn – còn nộp được', missing: 'Không hoàn thành', skipped: 'Không làm (không bắt buộc)', ended: 'Đã kết thúc', idle: 'Hôm nay không có lịch' };
  const planPill = { submitted: 'submitted', late: 'late', pending: 'upcoming', overdue: 'overdue', missing: 'missing', skipped: 'skipped', ended: 'locked', idle: 'locked' };
  const planOrder = ['overdue', 'pending', 'idle', 'missing', 'late', 'submitted', 'skipped', 'ended'];
  const isPlanFinished = (plan) => plan.status === 'ended' || (plan.schedule.frequency === 'once' && ['submitted', 'late', 'missing', 'skipped'].includes(plan.status));
  const planDueText = (plan) => (plan.schedule.frequency === 'once' ? `Hạn ${shortDate(plan.schedule.dueDate)} lúc ${plan.deadline}` : `${scheduleText(plan.schedule)} · hạn ${plan.deadline}`);
  const sortPlans = (list) => [...list].sort((a, b) => planOrder.indexOf(a.status) - planOrder.indexOf(b.status) || String(a.dueDate || a.schedule.dueDate || '').localeCompare(String(b.dueDate || b.schedule.dueDate || '')));
  const planCard = (plan, admin = false) => `<article class="wr-plan-card is-${plan.status}">
      <div class="wr-plan-card-main">
        <div class="wr-plan-card-text">
          <span class="wr-card-tags">${plan.optional ? '<span class="wr-tag is-optional">Không bắt buộc</span>' : '<span class="wr-tag is-required">Bắt buộc</span>'}<span class="wr-tag is-${plan.schedule.frequency === 'once' ? 'once' : 'daily'}">${plan.schedule.frequency === 'once' ? 'Một lần' : 'Hằng ngày'}</span></span>
          <b>${escape(plan.name)}</b>
          <small>${escape(planDueText(plan))} · ${plan.items.length} mục: ${plan.items.map((item) => escape(item.label)).join(', ')}${plan.due !== undefined ? ` · đã nộp ${plan.done}/${plan.due} ngày` : ''}</small>
        </div>
        <span class="wr-pill is-${planPill[plan.status]}">${planStatusText[plan.status]}${plan.submittedAt ? ` · ${dayTime(plan.submittedAt)}` : ''}</span>
      </div>
      <div class="wr-plan-card-actions">
        ${plan.reportId ? `<button type="button" data-plan-report="${escape(plan.reportId)}">Xem báo cáo</button>` : ''}
        ${!admin ? `<button type="button" data-plan-edit="${escape(plan.id)}">Sửa</button>` : ''}
        <button type="button" class="is-danger" data-plan-delete="${escape(plan.id)}">Xóa</button>
      </div>
    </article>`;
  function wirePlanCards(container, plans, refresh) {
    container.querySelectorAll('[data-plan-report]').forEach((button) => { button.onclick = async () => openModal(reportDetail((await request(`/api/work-reports/${button.dataset.planReport}`)).report)); });
    container.querySelectorAll('[data-plan-edit]').forEach((button) => { button.onclick = () => editTemplate(plans.find((plan) => plan.id === button.dataset.planEdit), { plan: true, onSaved: refresh }); });
    container.querySelectorAll('[data-plan-delete]').forEach((button) => {
      button.onclick = async () => {
        if (!confirm('Xóa kế hoạch này? Các bài đã nộp vẫn được giữ trong lịch sử.')) return;
        await request(`/api/work-reports/plans/${button.dataset.planDelete}`, { method: 'DELETE' });
        refresh();
      };
    });
  }
  // Sau khi tạo / sửa / xóa kế hoạch: tải lại "Cần nộp" (kế hoạch hiện ở đó) và danh sách kế hoạch.
  async function refreshPlans() {
    today = await typedRequest('/api/work-reports/today');
    renderMine();
    window.refreshNotifications?.();
    await renderPlan();
  }
  let planFilter = 'active';
  async function renderPlan() {
    const panel = panels.plan;
    if (!panel.innerHTML) panel.innerHTML = '<p class="wr-empty">Đang tải...</p>';
    const { plans } = await request('/api/work-reports/plans');
    const active = sortPlans(plans.filter((plan) => !isPlanFinished(plan)));
    const finished = sortPlans(plans.filter(isPlanFinished));
    setTabCount('plan', active.length);
    const list = planFilter === 'active' ? active : finished;
    panel.innerHTML = `<div class="wr-templates-head"><div class="wr-tpl-intro"><h2>Kế hoạch của tôi</h2><p>Tự tạo công việc, chọn những gì cần nộp khi làm xong (ảnh, file, số, chữ, lựa chọn, link) và tự đặt hạn. Công việc hiện ở tab "Cần nộp" tới ngày hạn.</p></div><button type="button" class="wr-primary wr-tpl-create" data-plan-new><span aria-hidden="true">＋</span> Tạo kế hoạch</button></div>
      <div class="wr-filter-chips" role="tablist">${[['active', `Đang thực hiện (${active.length})`], ['finished', `Đã kết thúc (${finished.length})`]].map(([value, label]) => `<button type="button" class="${planFilter === value ? 'is-active' : ''}" data-plan-filter="${value}">${label}</button>`).join('')}</div>
      ${list.length ? `<div class="wr-plan-list">${list.map((plan) => planCard(plan)).join('')}</div>` : `<div class="wr-empty"><span aria-hidden="true">🗓️</span><b>${planFilter === 'active' ? 'Chưa có kế hoạch nào đang thực hiện' : 'Chưa có kế hoạch nào kết thúc'}</b><small>Bấm "Tạo kế hoạch" để tự lên công việc: đặt tên, chọn các mục cần nộp, chọn hạn và có bắt buộc hay không.</small></div>`}`;
    panel.querySelectorAll('[data-plan-new]').forEach((button) => { button.onclick = () => editTemplate(null, { plan: true, onSaved: refreshPlans }); });
    panel.querySelectorAll('[data-plan-filter]').forEach((button) => { button.onclick = () => { planFilter = button.dataset.planFilter; renderPlan(); }; });
    wirePlanCards(panel, plans, refreshPlans);
  }
  // Theo dõi kế hoạch tự lên (Admin/CEO): lọc thời gian (mặc định tháng này) cho cả dashboard lẫn danh sách chi tiết.
  const planAdminState = { filter: 'all', search: '', range: 'month', from: '', to: '' };
  const pct = (part, whole) => (whole ? Math.round((part / whole) * 1000) / 10 : null);
  const pctText = (value) => (value === null ? '—' : `${value.toLocaleString('vi-VN')}%`);
  const numberText = (value) => Number(value || 0).toLocaleString('vi-VN');
  // Màu trạng thái dùng chung cho mọi biểu đồ của trang (luôn đi kèm nhãn).
  const pdKeys = [['onTime', 'Đúng hạn'], ['late', 'Trễ hạn'], ['missing', 'Không hoàn thành'], ['pending', 'Chưa tới hạn']];
  const miniRing = (value, tone) => `<span class="wr-pd-ring is-${tone}" style="--p:${value ?? 0}" role="img" aria-label="${pctText(value)}"><b>${value === null ? '—' : `${Math.round(value)}%`}</b></span>`;
  function donut(parts, total, label) {
    const radius = 58;
    const length = 2 * Math.PI * radius;
    const shown = parts.filter((part) => part.value);
    const gap = shown.length > 1 ? 2 : 0;
    let offset = 0;
    const arcs = shown.map((part) => {
      const size = (part.value / total) * length;
      const arc = `<circle class="wr-pd-donut-arc" cx="70" cy="70" r="${radius}" stroke="var(${part.color})" stroke-dasharray="${Math.max(0, size - gap)} ${length}" stroke-dashoffset="${-offset}" tabindex="0"><title>${escape(part.label)}: ${part.value} (${pctText(pct(part.value, total))})</title></circle>`;
      offset += size;
      return arc;
    }).join('');
    return `<div class="wr-pd-donut-wrap"><svg class="wr-pd-donut" viewBox="0 0 140 140" role="img" aria-label="${escape(label)}"><circle cx="70" cy="70" r="${radius}" class="wr-pd-donut-track" />${arcs}</svg><div class="wr-pd-donut-center"><b>${numberText(total)}</b><small>${escape(label)}</small></div></div>`;
  }
  // Cột chồng (một trục): mỗi cột chia Đúng hạn / Trễ hạn / Không hoàn thành / Chưa tới hạn; rê chuột để xem số.
  function stackedColumns(items, labelOf, tipOf, highlight) {
    if (!items.length) return '<p class="wr-pd-none">Không có dữ liệu trong khoảng này.</p>';
    const totals = items.map((item) => item.onTime + item.late + item.missing + item.pending);
    const step = Math.max(1, Math.ceil(Math.max(4, ...totals) / 4));
    const scale = step * 4;
    // Nhiều cột: chỉ ghi nhãn cách quãng để không chồng chữ.
    const every = Math.ceil(items.length / 16);
    const cols = items.map((item, index) => {
      const total = totals[index];
      const tip = tipOf(item, total);
      const segments = ['pending', 'missing', 'late', 'onTime'].filter((key) => item[key]).map((key) => `<i class="is-${key}" style="flex:${item[key]}"></i>`).join('');
      return `<div class="wr-pd-col${highlight(item) ? ' is-today' : ''}" tabindex="0" aria-label="${escape(tip)}">
          <span class="wr-pd-stackbar" style="height:${(total / scale) * 100}%">${segments}</span>
          ${total && items.length <= 31 ? `<b class="wr-pd-col-value" style="bottom:${(total / scale) * 100}%">${total}</b>` : ''}
          <span class="wr-pd-tip" role="tooltip">${escape(tip)}</span>
        </div>`;
    }).join('');
    return `<div class="wr-pd-chart" style="--cols:${items.length}">
        <div class="wr-pd-axis" aria-hidden="true">${[4, 3, 2, 1, 0].map((index) => `<span>${index * step}</span>`).join('')}</div>
        <div class="wr-pd-plot">${[1, 2, 3, 4].map((index) => `<i class="wr-pd-grid" style="bottom:${index * 25}%"></i>`).join('')}<div class="wr-pd-cols">${cols}</div></div>
        <div class="wr-pd-labels">${items.map((item, index) => `<span class="${highlight(item) ? 'is-today' : ''}">${index % every === 0 ? labelOf(item) : ''}</span>`).join('')}</div>
      </div>`;
  }
  const pdLegend = (keys = pdKeys) => `<ul class="wr-pd-keys">${keys.map(([key, label]) => `<li><i class="is-${key}"></i>${label}</li>`).join('')}</ul>`;
  const isoWeekdayOf = (key) => new Date(`${key}T00:00:00Z`).getUTCDay() || 7;
  // Khoảng thời gian đang chọn → tham số gửi lên server.
  function planRangeQuery() {
    const day = today.date;
    const { range, from, to } = planAdminState;
    if (range === 'all') return '?all=1';
    let bounds;
    if (range === 'today') bounds = [day, day];
    else if (range === 'week') { const monday = addDays(day, 1 - isoWeekdayOf(day)); bounds = [monday, addDays(monday, 6)]; }
    else if (range === '30') bounds = [addDays(day, -29), day];
    else if (range === 'custom') bounds = [from || to || day, to || from || day];
    else bounds = [`${day.slice(0, 8)}01`, new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0)).toISOString().slice(0, 10)];
    return `?from=${bounds[0]}&to=${bounds[1]}`;
  }
  async function renderPlanAdmin(box) {
    if (!box.innerHTML) box.innerHTML = '<p class="wr-empty">Đang tải kế hoạch...</p>';
    box.classList.add('is-loading');
    const { plans: allPlans, today: day, stats } = await request(`/api/work-reports/plans/all${planRangeQuery()}`).finally(() => box.classList.remove('is-loading'));
    // Kế hoạch có thời gian thực hiện (ngày bắt đầu → ngày hạn / ngày kết thúc) chạm vào khoảng đã chọn.
    const planSpan = (plan) => [
      plan.schedule.startDate || (plan.createdAt ? new Date(plan.createdAt).toLocaleDateString('sv-SE') : '0000-01-01'),
      plan.schedule.frequency === 'once' ? plan.schedule.dueDate : plan.schedule.endDate || '9999-12-31',
    ];
    const plans = planAdminState.range === 'all' ? allPlans : allPlans.filter((plan) => { const [start, end] = planSpan(plan); return start <= stats.to && end >= stats.from; });
    const count = (...statuses) => plans.filter((plan) => statuses.includes(plan.status)).length;
    const owners = new Map(plans.map((plan) => [plan.owner.id, plan.owner]));
    const activePlans = plans.filter((plan) => !isPlanFinished(plan));
    const overdueNow = count('overdue', 'missing');
    // Các lần đến hạn trong khoảng đã chọn.
    const sum = (key) => stats.people.reduce((total, person) => total + (person[key] || 0), 0);
    const onTime = sum('onTime');
    const late = sum('late');
    const missing = sum('missing');
    const skipped = sum('skipped');
    const finished = onTime + late + missing;
    const allOwners = new Map(allPlans.map((plan) => [plan.owner.id, plan.owner]));
    stats.people.forEach((person) => { if (!owners.has(person.id) && allOwners.has(person.id)) owners.set(person.id, allOwners.get(person.id)); });
    const people = [...owners.values()].map((owner) => {
      const numbers = stats.people.find((person) => person.id === owner.id) || { onTime: 0, late: 0, missing: 0, skipped: 0 };
      const mine = plans.filter((plan) => plan.owner.id === owner.id);
      const total = numbers.onTime + numbers.late + numbers.missing;
      return {
        owner, ...numbers, total, done: numbers.onTime + numbers.late, rate: pct(numbers.onTime, total),
        plans: mine.length, active: mine.filter((plan) => !isPlanFinished(plan)).length, overdue: mine.filter((plan) => ['overdue', 'missing'].includes(plan.status)).length,
      };
    });
    const peopleWithOverdue = people.filter((person) => person.overdue).length;
    const statusParts = [
      { label: 'Đang thực hiện', value: count('pending', 'idle'), color: '--pd-bar' },
      { label: 'Quá hạn / không hoàn thành', value: overdueNow, color: '--pd-bad' },
      { label: 'Hoàn thành đúng hạn', value: count('submitted'), color: '--pd-good' },
      { label: 'Hoàn thành trễ hạn', value: count('late'), color: '--pd-warn' },
      { label: 'Không làm / đã kết thúc', value: count('skipped', 'ended'), color: '--pd-other' },
    ];
    const departments = [...plans.reduce((map, plan) => map.set(plan.owner.department || 'Chưa xếp phòng ban', (map.get(plan.owner.department || 'Chưa xếp phòng ban') || 0) + 1), new Map())].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'vi'));
    const departmentMax = Math.max(1, ...departments.map(([, value]) => value));
    const best = people.filter((person) => person.total).sort((a, b) => b.rate - a.rate || b.done - a.done || a.owner.name.localeCompare(b.owner.name, 'vi')).slice(0, 5);
    const busiest = people.filter((person) => person.active).sort((a, b) => b.active - a.active || a.owner.name.localeCompare(b.owner.name, 'vi')).slice(0, 5);
    const latest = people.filter((person) => person.late + person.missing).sort((a, b) => (b.late + b.missing) - (a.late + a.missing) || a.owner.name.localeCompare(b.owner.name, 'vi')).slice(0, 5);
    const tableRows = [...people].sort((a, b) => b.overdue - a.overdue || b.plans - a.plans || a.owner.name.localeCompare(b.owner.name, 'vi'));
    const groups = {
      all: plans,
      active: activePlans,
      late: plans.filter((plan) => ['overdue', 'missing'].includes(plan.status)),
      done: plans.filter((plan) => ['submitted', 'late'].includes(plan.status)),
    };
    const stat = (label, value, rows) => `<div class="wr-pd-stat"><span class="wr-pd-stat-label">${label}</span><b class="wr-pd-stat-value">${value}</b><ul class="wr-pd-stat-list">${rows.map(([color, n, text]) => `<li><i style="background:var(${color})"></i><b>${n}</b> ${text}</li>`).join('')}</ul></div>`;
    const person = (row, pill) => `<li><button type="button" data-plan-person="${escape(row.owner.name)}">${avatarOf(row.owner)}<span class="wr-pd-name"><b>${escape(row.owner.name)}</b><small>${escape(row.owner.department || 'Chưa xếp phòng ban')}</small></span>${pill}</button></li>`;
    const dayLabel = (key) => `${key.slice(8, 10)}/${key.slice(5, 7)}`;
    const fullDate = (key) => `${dayLabel(key)}/${key.slice(0, 4)}`;
    const rangeText = stats.from === stats.to ? fullDate(stats.from) : `${fullDate(stats.from)} – ${fullDate(stats.to)}`;
    const rangeBar = `<div class="wr-dash-toolbar wr-pd-range"><div class="wr-overview-bar"><div class="wr-range-chips" role="tablist" aria-label="Khoảng thời gian">${[['all', 'Tất cả'], ['today', 'Hôm nay'], ['week', 'Tuần này'], ['month', 'Tháng này'], ['30', '30 ngày qua']].map(([value, label]) => `<button type="button" class="${planAdminState.range === value ? 'is-active' : ''}" data-plan-range="${value}">${label}</button>`).join('')}</div>
        <div class="wr-range-inputs"><span>Từ</span><input type="date" value="${stats.from}" aria-label="Từ ngày" data-plan-from /><span>đến</span><input type="date" value="${stats.to}" aria-label="Đến ngày" data-plan-to /></div></div></div>`;
    const draw = () => {
      const term = planAdminState.search.trim().toLowerCase();
      const visible = sortPlans(groups[planAdminState.filter].filter((plan) => !term || `${plan.owner.name} ${plan.owner.department} ${plan.owner.title} ${plan.name}`.toLowerCase().includes(term)));
      const byPerson = visible.reduce((map, plan) => map.set(plan.owner.id, { owner: plan.owner, plans: [...(map.get(plan.owner.id)?.plans || []), plan] }), new Map());
      box.innerHTML = `<div class="wr-pd">
        ${rangeBar}
        <div class="wr-pd-stats">
          ${stat('Kế hoạch', numberText(plans.length), [['--pd-bar', activePlans.length, 'đang thực hiện'], ['--pd-other', plans.length - activePlans.length, 'đã kết thúc']])}
          ${stat('Nhân viên', numberText(owners.size), [['--pd-bad', peopleWithOverdue, 'có việc quá hạn'], ['--pd-bar', people.filter((row) => row.active).length, 'đang có việc']])}
          ${stat('Hoàn thành', numberText(onTime + late), [['--pd-good', onTime, 'đúng hạn'], ['--pd-warn', late, 'trễ hạn']])}
          ${stat('Không hoàn thành', numberText(missing), [['--pd-bad', count('overdue'), 'quá hạn hôm nay'], ['--pd-other', skipped, 'không bắt buộc, bỏ qua']])}
          ${stat('Tỷ lệ đúng hạn', pctText(pct(onTime, finished)), [['--pd-good', pctText(pct(onTime + late, finished)), 'đã hoàn thành'], ['--pd-other', numberText(finished), 'lần đến hạn']])}
        </div>
        <p class="wr-pd-note">Số liệu trong khoảng ${rangeText}, tính theo từng lần đến hạn (việc lặp hằng ngày tính mỗi ngày một lần).</p>
        <div class="wr-pd-row4">
          <section class="wr-pd-card">
            <h3>Trạng thái kế hoạch</h3>
            ${plans.length ? `${donut(statusParts, plans.length, 'kế hoạch')}<ul class="wr-pd-legend">${statusParts.map((part) => `<li><i style="background:var(${part.color})"></i><span>${part.label}</span><b>${part.value}</b></li>`).join('')}</ul>` : '<p class="wr-pd-none">Không có kế hoạch nào trong khoảng này.</p>'}
          </section>
          <section class="wr-pd-card">
            <h3>Thành viên xuất sắc</h3>
            ${best.length ? `<ul class="wr-pd-people">${best.map((row) => person(row, `<span class="wr-pd-pill is-good" title="${row.onTime}/${row.total} lần đúng hạn">${pctText(row.rate)}</span>`)).join('')}</ul>` : '<p class="wr-pd-none">Chưa có kế hoạch nào đến hạn trong khoảng này.</p>'}
          </section>
          <section class="wr-pd-card">
            <h3>Kế hoạch không đúng hạn</h3>
            <div class="wr-pd-late">
              <div>${miniRing(pct(missing, finished), 'bad')}<span><b class="is-bad">${numberText(missing)}</b><small>Không hoàn thành</small></span></div>
              <div>${miniRing(pct(late, finished), 'warn')}<span><b class="is-warn">${numberText(late)}</b><small>Hoàn thành trễ hạn</small></span></div>
            </div>
            <p class="wr-pd-sub">Trên tổng ${numberText(finished)} lần đến hạn trong khoảng này</p>
          </section>
          <section class="wr-pd-card">
            <h3>Theo phòng ban</h3>
            ${departments.length ? `<ul class="wr-pd-hbars">${departments.slice(0, 8).map(([name, value]) => `<li><span>${escape(name)}</span><span class="wr-pd-hbar"><i style="width:${(value / departmentMax) * 100}%"></i></span><b>${value}</b></li>`).join('')}</ul>${departments.length > 8 ? `<p class="wr-pd-sub">và ${departments.length - 8} phòng ban khác</p>` : ''}` : '<p class="wr-pd-none">Không có kế hoạch nào trong khoảng này.</p>'}
          </section>
        </div>
        <div class="wr-pd-row2">
          <section class="wr-pd-card">
            <header><h3>Quá trình hoàn thành theo ngày</h3>${pdLegend()}</header>
            ${stackedColumns(stats.daily, (item) => dayLabel(item.date), (item, total) => `${weekdayLong[isoWeekdayOf(item.date)]} ${dayLabel(item.date)}: ${total} lần đến hạn · ${item.onTime} đúng hạn · ${item.late} trễ hạn · ${item.missing} không hoàn thành${item.pending ? ` · ${item.pending} chưa tới hạn` : ''}`, (item) => item.date === day)}
          </section>
          <section class="wr-pd-card">
            <header><h3>Tổng hợp theo tuần</h3></header>
            ${stackedColumns(stats.weeks, (item) => dayLabel(item.start), (item, total) => `Tuần ${dayLabel(item.start)} – ${dayLabel(item.end)}: ${total} lần đến hạn · ${item.onTime} đúng hạn · ${item.late} trễ hạn · ${item.missing} không hoàn thành${item.pending ? ` · ${item.pending} chưa tới hạn` : ''}`, (item) => item.start <= day && day <= item.end)}
          </section>
        </div>
        <div class="wr-pd-row3">
          <section class="wr-pd-card wr-pd-table-card">
            <header><h3>Chi tiết theo thành viên</h3>${pdLegend(pdKeys.slice(0, 3))}</header>
            ${tableRows.length ? `<div class="wr-pd-table">
              <div class="wr-pd-tr is-head"><span>Thành viên</span><span>Kế hoạch</span><span>Đang làm</span><span>Quá hạn</span><span>Đúng hạn</span><span>Trễ</span><span>Không HT</span><span>Tỷ lệ đúng hạn</span></div>
              ${tableRows.map((row) => `<button type="button" class="wr-pd-tr" data-plan-person="${escape(row.owner.name)}">
                <span class="wr-pd-who">${avatarOf(row.owner)}<span class="wr-pd-name"><b>${escape(row.owner.name)}</b><small>${escape(row.owner.department || 'Chưa xếp phòng ban')}</small></span></span>
                <span>${row.plans}</span><span>${row.active}</span><span class="${row.overdue ? 'is-bad' : ''}">${row.overdue}</span>
                <span>${row.onTime}</span><span>${row.late}</span><span>${row.missing}</span>
                <span class="wr-pd-split" title="${row.onTime} đúng hạn · ${row.late} trễ hạn · ${row.missing} không hoàn thành">${row.total ? ['onTime', 'late', 'missing'].filter((key) => row[key]).map((key) => `<i class="is-${key}" style="flex:${row[key]}"></i>`).join('') : '<small>Chưa đến hạn</small>'}</span>
              </button>`).join('')}
            </div>` : '<p class="wr-pd-none">Không có nhân viên nào có kế hoạch trong khoảng này.</p>'}
          </section>
          <section class="wr-pd-card">
            <h3>Còn nhiều việc nhất</h3>
            ${busiest.length ? `<ul class="wr-pd-people">${busiest.map((row) => person(row, `<span class="wr-pd-pill">${row.active} việc</span>`)).join('')}</ul>` : '<p class="wr-pd-none">Không ai còn việc đang làm.</p>'}
          </section>
          <section class="wr-pd-card">
            <h3>Làm muộn nhiều nhất</h3>
            ${latest.length ? `<ul class="wr-pd-people">${latest.map((row) => person(row, `<span class="wr-pd-pill is-bad" title="${row.late} trễ hạn · ${row.missing} không hoàn thành">${row.late + row.missing} lần</span>`)).join('')}</ul>` : '<p class="wr-pd-none">Không ai trễ hạn trong khoảng này.</p>'}
          </section>
        </div>
        <section class="wr-pd-list" data-plan-list>
          <div class="wr-dash-toolbar"><div class="wr-plan-admin-head"><div class="wr-filter-chips" role="tablist">${[['all', 'Tất cả'], ['active', 'Đang thực hiện'], ['late', 'Quá hạn / không hoàn thành'], ['done', 'Đã hoàn thành']].map(([value, label]) => `<button type="button" class="${planAdminState.filter === value ? 'is-active' : ''}" data-plan-admin-filter="${value}">${label} (${groups[value].length})</button>`).join('')}</div><input type="search" class="kpi-search" placeholder="Tìm nhân viên, công việc..." value="${escape(planAdminState.search)}" data-plan-search /></div></div>
          ${byPerson.size ? [...byPerson.values()].map(({ owner, plans: list }) => `<section class="wr-plan-person"><header>${avatarOf(owner)}<span class="wr-plan-person-name"><b>${escape(owner.name)}</b><small>${escape([owner.department, owner.title].filter(Boolean).join(' · '))}</small></span><em>${list.length} kế hoạch</em></header>${list.map((plan) => planCard(plan, true)).join('')}</section>`).join('') : `<div class="wr-empty"><b>${allPlans.length ? 'Không có kế hoạch nào khớp bộ lọc' : 'Chưa có nhân viên nào tự lên kế hoạch'}</b><small>${allPlans.length ? 'Thử chọn khoảng thời gian hoặc trạng thái khác.' : 'Nhân viên tạo kế hoạch ở Báo cáo ngày › Kế hoạch của tôi.'}</small></div>`}
        </section>
      </div>`;
      const search = box.querySelector('[data-plan-search]');
      search.oninput = () => { planAdminState.search = search.value; const at = search.selectionStart; draw(); const next = box.querySelector('[data-plan-search]'); next.focus(); next.setSelectionRange(at, at); };
      box.querySelectorAll('[data-plan-admin-filter]').forEach((button) => { button.onclick = () => { planAdminState.filter = button.dataset.planAdminFilter; draw(); }; });
      // Đổi khoảng thời gian: tải lại số liệu của khoảng mới.
      const reload = () => renderPlanAdmin(box).catch((error) => { box.innerHTML = `<p class="wr-empty">${escape(error.message)}</p>`; });
      box.querySelectorAll('[data-plan-range]').forEach((button) => { button.onclick = () => { Object.assign(planAdminState, { range: button.dataset.planRange, from: '', to: '' }); reload(); }; });
      box.querySelectorAll('[data-plan-from], [data-plan-to]').forEach((input) => {
        input.onchange = () => {
          const from = box.querySelector('[data-plan-from]').value;
          const to = box.querySelector('[data-plan-to]').value;
          if (!from && !to) return;
          Object.assign(planAdminState, { range: 'custom', from: from && to && from > to ? to : from, to: from && to && from > to ? from : to });
          reload();
        };
      });
      // Bấm một người: lọc danh sách chi tiết theo người đó rồi cuộn xuống.
      box.querySelectorAll('[data-plan-person]').forEach((button) => {
        button.onclick = () => {
          Object.assign(planAdminState, { search: button.dataset.planPerson, filter: 'all' });
          draw();
          box.querySelector('[data-plan-list]').scrollIntoView({ behavior: 'smooth', block: 'start' });
        };
      });
      wirePlanCards(box, allPlans, () => renderPlanAdmin(box));
    };
    draw();
  }

  // ---------- Kho báo cáo: 12 thư mục theo tháng, bấm vào để xem tổng hợp cả tháng ----------
  const archiveCache = new Map();
  const archiveStatusText = { submitted: 'Đã nộp', late: 'Nộp trễ', missing: 'Không nộp', overdue: 'Quá hạn', upcoming: 'Chưa đến hạn' };
  const monthRange = (year, month) => {
    const mm = String(month).padStart(2, '0');
    const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return [`${year}-${mm}-01`, `${year}-${mm}-${String(last).padStart(2, '0')}`];
  };
  const archiveKey = (year, month) => `${reportType || 'all'}|${year}-${month}`;
  const archiveRows = (year, month) => {
    const key = archiveKey(year, month);
    if (!archiveCache.has(key)) {
      const [from, to] = monthRange(year, month);
      archiveCache.set(key, typedRequest(`/api/work-reports/overview?from=${from}&to=${to}`).then((body) => body.rows).catch((error) => { archiveCache.delete(key); throw error; }));
    }
    return archiveCache.get(key);
  };
  const dayTime = (iso) => { if (!iso) return ''; const d = new Date(iso); const two = (n) => String(n).padStart(2, '0'); return two(d.getDate()) + '/' + two(d.getMonth() + 1) + ' ' + two(d.getHours()) + ':' + two(d.getMinutes()); };
  const avatarOf = (person) => `<span class="wr-avatar">${person.picture ? `<img src="${escape(person.picture)}" alt="" referrerpolicy="no-referrer" />` : escape((person.name || '?').charAt(0).toUpperCase())}</span>`;

  async function renderArchive(panel) {
    const state = overviewState.archive;
    const nowYear = Number(today.date.slice(0, 4));
    const nowMonth = Number(today.date.slice(5, 7));
    const typeName = reportType ? ` ${reportTypeShort[reportType]}` : '';
    if (state.month) return renderArchiveMonth(panel, state, typeName);
    // The current month keeps changing, so it is always counted again.
    archiveCache.delete(archiveKey(nowYear, nowMonth));
    const months = Array.from({ length: 12 }, (_, index) => index + 1);
    panel.innerHTML = `<section class="wr-archive">
      <header class="wr-archive-head">
        <button type="button" class="wr-archive-back" data-archive-exit>‹ Tổng quan</button>
        <div class="wr-archive-title"><h2>🗂️ Kho báo cáo${typeName}</h2><p>Mỗi thư mục là một tháng. Bấm vào để xem tổng hợp toàn bộ báo cáo của tháng đó.</p></div>
        <div class="wr-year-switch"><button type="button" data-year="-1" aria-label="Năm trước">‹</button><b>${state.year}</b><button type="button" data-year="1" aria-label="Năm sau" ${state.year >= nowYear ? 'disabled' : ''}>›</button></div>
      </header>
      <div class="wr-folders">${months.map((month) => {
        const future = state.year > nowYear || (state.year === nowYear && month > nowMonth);
        const current = state.year === nowYear && month === nowMonth;
        return `<button type="button" class="wr-folder${future ? ' is-future' : ''}${current ? ' is-current' : ''}" data-month="${month}" ${future ? 'disabled' : ''}>
          <span class="wr-folder-icon" aria-hidden="true"><i class="wr-folder-back"></i><i class="wr-folder-paper"></i><i class="wr-folder-front"><b>${String(month).padStart(2, '0')}</b></i></span>
          <span class="wr-folder-name">Tháng ${month}</span>
          <small data-folder-count>${future ? 'Chưa đến' : 'Đang đếm…'}</small>
          ${current ? '<em class="wr-folder-now">Tháng này</em>' : ''}
        </button>`;
      }).join('')}</div>
    </section>`;
    panel.querySelector('[data-archive-exit]').onclick = () => { overviewState.archive = null; renderOverview(); };
    panel.querySelectorAll('[data-year]').forEach((button) => { button.onclick = () => { state.year += Number(button.dataset.year); renderOverview(); }; });
    panel.querySelectorAll('[data-month]').forEach((button) => { button.onclick = () => { state.month = Number(button.dataset.month); state.search = ''; renderOverview(); window.scrollTo({ top: 0, behavior: 'smooth' }); }; });
    const year = state.year;
    panel.querySelectorAll('.wr-folder:not(.is-future)').forEach(async (folder) => {
      const label = folder.querySelector('[data-folder-count]');
      try {
        const rows = await archiveRows(year, Number(folder.dataset.month));
        if (overviewState.archive !== state || state.year !== year || state.month) return;
        const received = rows.filter((row) => row.reportId).length;
        label.textContent = rows.length ? `${received} báo cáo` : 'Trống';
        folder.classList.toggle('is-empty', !received);
      } catch {
        label.textContent = 'Lỗi tải';
      }
    });
  }

  async function renderArchiveMonth(panel, state, typeName) {
    const { year, month } = state;
    panel.innerHTML = '<p class="wr-empty">Đang tải...</p>';
    let rows;
    try {
      rows = await archiveRows(year, month);
    } catch (error) {
      panel.innerHTML = `<div class="wr-empty"><b>Không tải được báo cáo tháng ${month}/${year}</b><small>${escape(error.message || '')}</small></div>`;
      return;
    }
    if (overviewState.archive !== state || state.month !== month || state.year !== year) return;
    const count = (...statuses) => rows.filter((row) => statuses.includes(row.status)).length;
    const received = rows.filter((row) => row.reportId);
    const people = [...rows.reduce((map, row) => {
      const person = map.get(row.userId) || { ...row, list: [] };
      person.list.push(row);
      return map.set(row.userId, person);
    }, new Map()).values()].sort((a, b) => a.name.localeCompare(b.name, 'vi'));
    const due = rows.length - count('upcoming');
    const rate = due ? Math.round((received.length / due) * 100) : null;
    panel.innerHTML = `<section class="wr-archive">
      <header class="wr-archive-head">
        <button type="button" class="wr-archive-back" data-archive-folders>‹ Kho báo cáo</button>
        <div class="wr-archive-title"><h2>📂 Báo cáo tháng ${month}/${year}</h2><p>Tổng hợp toàn bộ báo cáo trong tháng · ${people.length} nhân viên${rate === null ? '' : ` · tỉ lệ nộp ${rate}%`}</p></div>
        ${received.length ? `<button type="button" class="wr-archive-all" data-archive-all>📄 Xem toàn bộ nội dung (${received.length})</button>` : ''}
      </header>
      <div class="wr-archive-stats">${[['submitted', 'Đúng hạn', count('submitted')], ['late', 'Nộp trễ', count('late')], ['missing', 'Không nộp', count('missing', 'overdue')], ['upcoming', 'Chưa đến hạn', count('upcoming')]].map(([status, label, n]) => `<div class="is-${status}"><b>${n}</b><span>${label}</span></div>`).join('')}</div>
      ${people.length > 1 ? `<input type="search" class="wr-archive-search" placeholder="Tìm nhân viên..." value="${escape(state.search || '')}" data-archive-search />` : ''}
      <div data-archive-body></div>
    </section>`;
    panel.querySelector('[data-archive-folders]').onclick = () => { state.month = null; renderOverview(); };
    const body = panel.querySelector('[data-archive-body]');
    const draw = () => {
      const query = (state.search || '').trim().toLowerCase();
      const shown = people.filter((person) => !query || `${person.name} ${person.title || ''} ${person.department || ''}`.toLowerCase().includes(query));
      body.innerHTML = !rows.length
        ? `<div class="wr-empty"><span aria-hidden="true">📭</span><b>Tháng ${month}/${year} chưa có báo cáo nào</b><small>Không có mẫu báo cáo nào được giao trong tháng này.</small></div>`
        : !shown.length ? '<div class="wr-empty"><span aria-hidden="true">🔍</span><b>Không tìm thấy nhân viên</b><small>Thử từ khóa khác.</small></div>'
          : `<div class="wr-archive-people">${shown.map((person) => {
            const got = person.list.filter((row) => row.reportId).length;
            return `<article class="wr-archive-person">
              <header>${avatarOf(person)}<span class="wr-archive-who"><b>${escape(person.name)}</b><small>${escape([person.title, person.department].filter(Boolean).join(' · '))}</small></span><em>${got}/${person.list.length} đã nộp</em></header>
              <div class="wr-archive-list">${[...person.list].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.templateName.localeCompare(b.templateName, 'vi')).map((row) => `<button type="button" class="wr-archive-row is-${row.status}" ${row.reportId ? `data-report="${escape(row.reportId)}"` : 'disabled'}>
                <span class="wr-archive-row-text"><b>${escape(row.templateName)}</b><small>${escape(row.periodLabel)}</small></span>
                <span class="wr-pill is-${row.status}">${archiveStatusText[row.status] || ''}${row.submittedAt ? ` · ${dayTime(row.submittedAt)}` : ''}</span>
                ${row.reportId ? '<span class="wr-view">Xem ›</span>' : ''}
              </button>`).join('')}</div>
            </article>`;
          }).join('')}</div>`;
      body.querySelectorAll('[data-report]').forEach((button) => { button.onclick = async () => openModal(reportDetail((await request(`/api/work-reports/${button.dataset.report}`)).report)); });
    };
    draw();
    const search = panel.querySelector('[data-archive-search]');
    if (search) search.oninput = () => { state.search = search.value; draw(); };
    const all = panel.querySelector('[data-archive-all]');
    if (all) all.onclick = async () => {
      const label = all.textContent;
      all.disabled = true;
      all.textContent = 'Đang tải nội dung...';
      try {
        // Fetch a few reports at a time so a big month does not flood the server.
        const queue = [...received].sort((a, b) => a.name.localeCompare(b.name, 'vi') || a.dueDate.localeCompare(b.dueDate));
        const results = new Array(queue.length);
        let next = 0;
        await Promise.all(Array.from({ length: Math.min(4, queue.length) }, async () => {
          while (next < queue.length) {
            const index = next++;
            results[index] = (await request(`/api/work-reports/${queue[index].reportId}`)).report;
          }
        }));
        const reports = results.filter(Boolean);
        const byPerson = [...reports.reduce((map, report) => map.set(report.userName, [...(map.get(report.userName) || []), report]), new Map())];
        modal.classList.add('is-wide');
        openModal(`<div class="wr-archive-print">
          <div class="wr-archive-print-head"><div><h2 class="wr-modal-title">📂 Báo cáo tháng ${month}/${year}</h2><p class="wr-modal-sub">${reports.length} báo cáo · ${byPerson.length} nhân viên</p></div><button type="button" class="wr-archive-all" data-archive-print>🖨️ In / lưu PDF</button></div>
          ${byPerson.map(([name, list]) => `<section class="wr-archive-doc-group"><h3>${escape(name)}<small>${list.length} báo cáo</small></h3>
            ${list.map((report) => `<article class="wr-archive-doc"><header><b>${escape(report.templateName)}</b><small>${escape(report.periodLabel || report.date)} · ${report.late ? 'Nộp trễ' : 'Đúng hạn'} · ${escape(dayTime(report.submittedAt))}</small></header>
              <div class="wr-detail">${report.answers.map((answer) => `<div class="wr-detail-row"><b>${escape(answer.label)}</b>${answerView(answer)}</div>`).join('')}</div></article>`).join('')}
          </section>`).join('')}
        </div>`);
        modalBody.querySelector('[data-archive-print]').onclick = () => {
          document.body.classList.add('wr-print-archive');
          const done = () => { document.body.classList.remove('wr-print-archive'); window.removeEventListener('afterprint', done); };
          window.addEventListener('afterprint', done);
          window.print();
        };
      } catch (error) {
        alert(error.message || 'Không tải được nội dung báo cáo.');
      } finally {
        all.disabled = false;
        all.textContent = label;
      }
    };
  }

  function renderField(card, item, value) {
    const host = card.querySelector(`[data-field="${CSS.escape(item.id)}"]`);
    const parts = partsOf(item);
    host.innerHTML = parts.map((part, index) => (part.extra
      ? `<div class="wr-extra"><span class="wr-extra-label">${typeIcons[part.type]} Kèm ${extraNames[part.type]}${part.required ? ' <em>bắt buộc</em>' : ' <small>(không bắt buộc)</small>'}</span><div data-part="${index}"></div></div>`
      : `<div data-part="${index}"></div>`)).join('');
    parts.forEach((part, index) => renderPart(host.querySelector(`[data-part="${index}"]`), item, value, part.type, part.extra));
  }

  function renderPart(field, item, value, type, isExtra) {
    const rerender = () => renderPart(field, item, value, type, isExtra);
    if (type === 'check') {
      field.innerHTML = `<button type="button" class="wr-check${value.checked ? ' is-checked' : ''}"><span aria-hidden="true">${value.checked ? '✓' : ''}</span>${value.checked ? 'Đã hoàn thành' : 'Bấm để đánh dấu đã hoàn thành'}</button>`;
      field.querySelector('button').onclick = () => { value.checked = !value.checked; rerender(); };
    } else if (type === 'number' && item.kpiType === 'ratio' && !isExtra) {
      field.innerHTML = `<div class="wr-ratio"><label>Đã làm được<input type="number" inputmode="decimal" step="any" min="0" value="${escape(value.value ?? '')}" placeholder="VD: 3" data-ratio="value" /></label><span aria-hidden="true">/</span><label>Tổng số phải làm<input type="number" inputmode="decimal" step="any" min="0" value="${escape(value.total ?? '')}" placeholder="VD: 3" data-ratio="total" /></label><small data-ratio-result></small></div>`;
      const result = field.querySelector('[data-ratio-result]');
      const show = () => { const v = Number(value.value); const t = Number(value.total); result.textContent = value.value !== '' && value.value != null && t > 0 ? `= ${Math.round((v / t) * 1000) / 10}% (cần đạt ${item.target || 100}%)` : `Cần đạt ${item.target || 100}%`; };
      field.querySelectorAll('[data-ratio]').forEach((input) => { input.oninput = () => { value[input.dataset.ratio] = input.value; show(); }; });
      show();
    } else if (type === 'number') {
      field.innerHTML = `<input type="number" inputmode="decimal" step="any" value="${escape(value.value ?? '')}" placeholder="Nhập số" />`;
      field.querySelector('input').oninput = (event) => { value.value = event.target.value; };
    } else if (type === 'text') {
      const key = isExtra ? 'note' : 'value';
      field.innerHTML = `<textarea rows="${isExtra ? 2 : 3}" maxlength="2000" placeholder="${isExtra ? 'Ghi chú thêm' : 'Nhập nội dung'}">${escape(value[key] || '')}</textarea>`;
      field.querySelector('textarea').oninput = (event) => { value[key] = event.target.value; };
    } else if (type === 'select') {
      field.innerHTML = `<div class="wr-options">${item.options.map((option) => `<button type="button" class="${value.value === option ? 'is-selected' : ''}" data-option="${escape(option)}">${escape(option)}</button>`).join('')}</div>`;
      field.querySelectorAll('[data-option]').forEach((button) => { button.onclick = () => { value.value = button.dataset.option; rerender(); }; });
    } else if (type === 'link') {
      field.innerHTML = `<div class="wr-link-field"><span aria-hidden="true">🔗</span><input type="url" inputmode="url" value="${escape(value.link)}" placeholder="Dán link, ví dụ https://drive.google.com/..." /><a class="wr-link-open" target="_blank" rel="noopener" hidden>Mở link ↗</a></div>`;
      const input = field.querySelector('input');
      const open = field.querySelector('.wr-link-open');
      const update = () => {
        value.link = input.value.trim();
        const valid = /^https?:\/\/\S+$/i.test(value.link);
        open.hidden = !valid;
        if (valid) open.href = value.link;
        input.classList.toggle('is-invalid', Boolean(value.link) && !valid);
      };
      input.oninput = update;
      update();
    } else if (type === 'file') {
      const files = value.files;
      const minimum = isExtra ? 1 : item.minFiles || 1;
      field.innerHTML = `<div class="wr-files">${files.map((file, index) => `<div class="wr-file"><span class="wr-file-icon" aria-hidden="true">📄</span><span class="wr-file-name"><b>${escape(file.name)}</b><small>${file.size ? fileSize(file.size) : ''}</small></span><button type="button" data-remove-file="${index}" aria-label="Bỏ file">×</button></div>`).join('')}
        ${files.length < 3 ? `<label class="wr-attach"><input type="file" accept="${fileAccept}" hidden /><span aria-hidden="true">📎</span>Chọn file đính kèm<small>PDF, Word, Excel, PowerPoint, ảnh… tối đa 8 MB${minimum > 1 ? ` · cần ${minimum} file` : ''}</small></label>` : ''}</div>`;
      field.querySelectorAll('[data-remove-file]').forEach((button) => { button.onclick = () => { files.splice(Number(button.dataset.removeFile), 1); rerender(); }; });
      const input = field.querySelector('input[type="file"]');
      if (input) input.onchange = () => {
        const file = input.files?.[0];
        if (!file) return;
        if (file.size > 8 * 1024 * 1024) { alert('File quá lớn, tối đa 8 MB.'); return; }
        const reader = new FileReader();
        reader.onload = () => { files.push({ name: file.name, size: file.size, data: reader.result }); rerender(); };
        reader.onerror = () => alert('Không đọc được file, vui lòng chọn lại.');
        reader.readAsDataURL(file);
      };
    } else {
      const photos = value.photos;
      const minimum = isExtra ? 1 : item.minPhotos || 1;
      field.innerHTML = `<div class="wr-photos">${photos.map((photo, index) => `<figure><img src="${escape(photo.url || photo.data)}" alt="Ảnh ${index + 1}" /><button type="button" data-remove="${index}" aria-label="Xóa ảnh">×</button></figure>`).join('')}
        ${photos.length < 6 ? `<label class="wr-camera"><input type="file" accept="image/*" capture="environment" hidden /><span aria-hidden="true">📷</span>Chụp ảnh${minimum > 1 ? ` (cần ${minimum})` : ''}</label>` : ''}</div>`;
      field.querySelectorAll('[data-remove]').forEach((button) => { button.onclick = () => { photos.splice(Number(button.dataset.remove), 1); rerender(); }; });
      const input = field.querySelector('input[type="file"]');
      if (input) input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) return;
        try { photos.push(await stampPhoto(file, item.label)); rerender(); } catch (error) { alert(error.message); }
      };
    }
  }

  async function submitReport(event, entry, draft) {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('.wr-submit');
    const error = form.querySelector('[data-wr-error]');
    error.hidden = true;
    const answers = entry.template.items.map((item) => {
      const value = draft[item.id];
      const answer = { itemId: item.id };
      partsOf(item).forEach(({ type, extra }) => {
        if (type === 'photo') answer.photos = value.photos.map((photo) => (photo.keep ? { keep: photo.keep } : { data: photo.data, capturedAt: photo.capturedAt }));
        else if (type === 'file') answer.files = value.files.map((file) => (file.keep ? { keep: file.keep } : { name: file.name, data: file.data }));
        else if (type === 'check') answer.checked = Boolean(value.checked);
        else if (type === 'link') answer.link = value.link || '';
        else if (type === 'text' && extra) answer.note = value.note || '';
        else {
          answer.value = value.value ?? '';
          if (type === 'number' && item.kpiType === 'ratio' && !extra) answer.total = value.total ?? '';
        }
      });
      return answer;
    });
    button.disabled = true;
    button.textContent = 'Đang gửi...';
    try {
      const { report } = await request('/api/work-reports', { method: 'POST', body: JSON.stringify({ templateId: entry.template.id, periodKey: entry.period.key, answers }) });
      entry.report = report;
      delete drafts[cardKey(entry)];
      openCards.delete(cardKey(entry));
      delete entry.revision;
      renderMine();
      window.refreshNotifications?.();
      openModal(`<div class="wr-done"><span aria-hidden="true">✓</span><h2>${report.late ? 'Đã nộp (trễ hạn)' : 'Đã nộp báo cáo'}</h2><p>Lúc ${clock(report.updatedAt)} · ${escape(report.templateName)}</p><button type="button" data-wr-close>Đã hiểu</button></div>`);
    } catch (submitError) {
      error.textContent = submitError.message;
      error.hidden = false;
      button.disabled = false;
      button.textContent = entry.report ? 'Cập nhật báo cáo' : 'Nộp báo cáo';
    }
  }

  // ---------- Overview ----------
  // Everything a submitted answer holds: main value plus any photos, files, link or note.
  function answerView(answer) {
    const pieces = [];
    if (answer.type === 'check') pieces.push(`<span>${answer.checked ? '✓ Đã hoàn thành' : '✗ Chưa hoàn thành'}</span>`);
    if (answer.type === 'number' && answer.total !== undefined && answer.total !== null) pieces.push(`<span>${escape(answer.value ?? '—')} / ${escape(answer.total)} (${answer.total > 0 && answer.value !== null ? Math.round((answer.value / answer.total) * 1000) / 10 : 0}%)</span>`);
    else if (['number', 'select', 'text'].includes(answer.type)) pieces.push(`<span>${escape(answer.value ?? '') || '—'}</span>`);
    if (answer.link) pieces.push(`<a class="wr-link-view" href="${escape(answer.link)}" target="_blank" rel="noopener">🔗 ${escape(answer.link)}</a>`);
    else if (answer.type === 'link') pieces.push('<span>—</span>');
    if (answer.photos) pieces.push(`<div class="wr-photos is-readonly">${answer.photos.map((photo) => `<a href="${escape(photo.url)}" target="_blank" rel="noopener"><img src="${escape(photo.url)}" alt="${escape(answer.label)}" /></a>`).join('') || '<span>Không có ảnh</span>'}</div>`);
    if (answer.files) pieces.push(`<div class="wr-files">${answer.files.map((file) => `<a class="wr-file" href="${escape(file.url)}"><span class="wr-file-icon" aria-hidden="true">📄</span><span class="wr-file-name"><b>${escape(file.name)}</b><small>${fileSize(file.size)} · Bấm để tải về</small></span></a>`).join('') || '<span>Không có file</span>'}</div>`);
    if (answer.note) pieces.push(`<span class="wr-note-view">📝 ${escape(answer.note)}</span>`);
    return pieces.join('');
  }

  function reportDetail(report) {
    return `<h2 class="wr-modal-title">${escape(report.userName)}</h2><p class="wr-modal-sub">${escape(report.templateName)} · ${escape(report.periodLabel || report.date)} · ${report.late ? 'Nộp trễ' : 'Đúng hạn'} lúc ${clock(report.submittedAt)}</p>
      <div class="wr-detail">${report.answers.map((answer) => `<div class="wr-detail-row"><b>${escape(answer.label)}</b>${answerView(answer)}</div>`).join('')}</div>`;
  }

  // Follow-up for managers: any day range, filterable by status.
  const overviewState = { from: '', to: '', status: 'all', view: (() => { try { return localStorage.getItem('wr-overview-view') || 'matrix'; } catch { return 'matrix'; } })(), search: '', department: '', detail: false };
  const addDays = (key, days) => { const date = new Date(`${key}T00:00:00Z`); date.setUTCDate(date.getUTCDate() + days); return date.toISOString().slice(0, 10); };
  async function renderOverview() {
    const panel = panels.overview;
    if (overviewState.archive) return renderArchive(panel);
    // Mặc định theo loại báo cáo: ngày = hôm nay, tuần = 7 ngày gần nhất, tháng = tháng này.
    overviewState.from ||= reportType === 'monthly' ? `${today.date.slice(0, 8)}01` : reportType === 'weekly' ? addDays(today.date, -6) : today.date;
    overviewState.to ||= today.date;
    panel.innerHTML = '<p class="wr-empty">Đang tải...</p>';
    const { from, to, rows } = await typedRequest(`/api/work-reports/overview?from=${overviewState.from}&to=${overviewState.to}`);
    Object.assign(overviewState, { from, to });
    const order = ['missing', 'overdue', 'upcoming', 'late', 'submitted'];
    const statusText = { submitted: 'Đã nộp', late: 'Nộp trễ', missing: 'Chưa nộp', overdue: 'Quá hạn – còn nộp trễ được', upcoming: 'Chưa đến hạn' };
    const countLabel = { missing: 'chưa nộp', overdue: 'quá hạn', late: 'nộp trễ', upcoming: 'chưa đến hạn' };
    const statusIcon = { submitted: '✓', late: '⏱', missing: '!', overdue: '⏰', upcoming: '…' };
    const count = (...statuses) => rows.filter((row) => statuses.includes(row.status)).length;
    const singleDay = from === to;
    const ranges = [['today', 'Hôm nay', today.date, today.date], ['week', '7 ngày', addDays(today.date, -6), today.date], ['month', 'Tháng này', `${today.date.slice(0, 8)}01`, today.date]];
    const activeRange = ranges.find(([, , rangeFrom, rangeTo]) => rangeFrom === from && rangeTo === to)?.[0];
    const departments = [...new Set(rows.map((row) => row.department))].sort((a, b) => a.localeCompare(b, 'vi'));
    if (overviewState.department && !departments.includes(overviewState.department)) overviewState.department = '';
    const done = (row) => ['submitted', 'late'].includes(row.status);
    const personRow = (row) => `<button type="button" class="wr-person" ${row.reportId ? `data-report="${escape(row.reportId)}"` : 'disabled'}>
          <span class="wr-avatar">${row.picture ? `<img src="${escape(row.picture)}" alt="" referrerpolicy="no-referrer" />` : escape((row.name || '?').charAt(0).toUpperCase())}</span>
          <span class="wr-person-info"><b>${escape(row.name)}${row.title ? ` · <span>${escape(row.title)}</span>` : ''}</b><small>${singleDay ? '' : `${escape(row.department)} · `}${escape(row.templateName)} · ${escape(row.periodLabel)} · <span class="wr-due">hạn ${escape(row.dueLabel)}</span></small></span>
          <span class="wr-pill is-${row.status}">${statusText[row.status]}${row.submittedAt ? ` · ${clock(row.submittedAt)}` : ''}</span>
          ${row.reportId ? '<span class="wr-view">Xem ›</span>' : ''}
        </button>`;

    const dueCount = rows.length - count('upcoming');
    const doneCount = count('submitted', 'late');
    const rate = dueCount ? Math.round((doneCount / dueCount) * 100) : null;
    const peopleCount = new Set(rows.map((row) => row.userId)).size;
    const shortDate = (key) => new Date(`${key}T00:00:00`).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const periodText = singleDay ? `${from === today.date ? 'Hôm nay · ' : ''}${shortDate(from)}` : `${shortDate(from)} – ${shortDate(to)}`;
    const share = (n) => (rows.length ? Math.round((n / rows.length) * 100) : 0);
    const tone = rate === null ? 'is-idle' : rate >= 90 ? 'is-good' : rate >= 60 ? 'is-warn' : 'is-bad';
    const headline = rate === null ? (rows.length ? 'Chưa có báo cáo nào đến hạn' : 'Không có báo cáo nào trong khoảng này') : rate === 100 ? 'Đã nộp đủ tất cả báo cáo 🎉' : `Còn ${count('missing', 'overdue')} báo cáo chưa nộp`;
    const kpiData = reportType === 'monthly' ? await request(`/api/work-reports/kpi?month=${to.slice(0, 7)}`).catch(() => null) : null;
    const kpiByUser = new Map((kpiData?.people || []).map((person) => {
      const values = person.templates.filter((entry) => !entry.frequency || entry.frequency === 'monthly').map((entry) => entry.kpiPercent).filter((value) => value !== null && value !== undefined);
      return [person.userId, values.length ? Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10 : null];
    }));
    const useKpi = reportType === 'monthly';
    const barPeople = [...rows.reduce((map, row) => {
      const person = map.get(row.userId) || { userId: row.userId, name: row.name, picture: row.picture, due: 0, done: 0, upcoming: 0 };
      if (row.status === 'upcoming') person.upcoming += 1; else person.due += 1;
      if (done(row)) person.done += 1;
      return map.set(row.userId, person);
    }, new Map()).values()].map((person) => ({ ...person, value: useKpi ? (kpiByUser.get(person.userId) ?? null) : person.due ? Math.round((person.done / person.due) * 100) : null }))
      .sort((a, b) => (b.value ?? -1) - (a.value ?? -1) || a.name.localeCompare(b.name, 'vi'));
    const barChart = () => {
      const title = useKpi ? `% KPI đạt được theo nhân viên · Tháng ${Number(to.slice(5, 7))}/${to.slice(0, 4)}` : '% báo cáo đã nộp theo nhân viên';
      if (!barPeople.length) return `<figure class="wr-bars is-empty"><figcaption><b>${title}</b></figcaption><p>Chưa có nhân viên nào được giao báo cáo trong khoảng này.</p></figure>`;
      const top = Math.max(100, ...barPeople.map((person) => person.value ?? 0));
      const scale = Math.ceil(top / 50) * 50;
      const ticks = [scale, scale / 2, 0];
      const tip = (person) => person.value === null
        ? (useKpi ? 'Chưa có số liệu KPI' : person.upcoming ? `${person.upcoming} báo cáo chưa đến hạn` : 'Chưa có báo cáo')
        : useKpi ? `% KPI tháng: ${person.value.toLocaleString('vi-VN')}%` : `Đã nộp ${person.done}/${person.due} báo cáo đến hạn`;
      return `<figure class="wr-bars" aria-label="${escape(title)}">
            <figcaption><b>${title}</b>${useKpi ? '<small>Vạch đứt = chỉ tiêu 100%</small>' : ''}</figcaption>
            <div class="wr-bars-plot">
              <div class="wr-bars-axis" aria-hidden="true">${ticks.map((tick) => `<span>${tick}%</span>`).join('')}</div>
              <div class="wr-bars-area">
                ${ticks.map((tick) => `<i class="wr-bars-grid${tick === 0 ? ' is-base' : ''}" style="bottom:${(tick / scale) * 100}%"></i>`).join('')}
                ${scale > 100 ? `<i class="wr-bars-target" style="bottom:${(100 / scale) * 100}%"></i>` : ''}
                <div class="wr-bars-cols">${barPeople.map((person) => `<div class="wr-bar${person.value === null ? ' is-none' : ''}" tabindex="0">
                  <span class="wr-bar-track"><span class="wr-bar-fill" style="height:${person.value === null ? 0 : Math.max(1.5, (person.value / scale) * 100)}%"><b>${person.value === null ? '—' : `${person.value.toLocaleString('vi-VN')}%`}</b></span></span>
                  <span class="wr-bar-tip" role="tooltip"><b>${escape(person.name)}</b>${escape(tip(person))}</span>
                </div>`).join('')}</div>
              </div>
            </div>
            <div class="wr-bars-names">${barPeople.map((person) => `<span title="${escape(person.name)}"><i class="wr-avatar">${person.picture ? `<img src="${escape(person.picture)}" alt="" referrerpolicy="no-referrer" />` : escape((person.name || '?').charAt(0).toUpperCase())}</i><small>${escape(person.name)}</small></span>`).join('')}</div>
          </figure>`;
    };

    panel.innerHTML = `<div class="wr-dash">
        <section class="wr-dash-summary ${tone}">
          <div class="wr-dash-summary-main">
            <span class="wr-dash-eyebrow">📅 ${escape(periodText)}</span>
            <h2>${rate === null ? '' : `<span class="wr-dash-rate">${rate}%</span> `}${headline}</h2>
            <p>Đã nhận <b>${doneCount}/${dueCount}</b> báo cáo đến hạn · <b>${peopleCount}</b> nhân viên${count('upcoming') ? ` · ${count('upcoming')} chưa đến hạn` : ''}</p>
            <div class="wr-mini-status">${[['submitted', 'Đã nộp', count('submitted')], ['late', 'Nộp trễ', count('late')], ['missing', 'Chưa nộp', count('missing', 'overdue')], ['upcoming', 'Chưa đến hạn', count('upcoming')]].map(([status, label, n]) => `<span class="is-${status}"><i aria-hidden="true">${statusIcon[status]}</i><small>${label}</small><b>${n}</b></span>`).join('')}</div>
          </div>
          ${barChart()}
        </section>
      </div>
      <button type="button" class="wr-archive-open" data-ov-archive><span class="wr-archive-open-icon" aria-hidden="true">🗂️</span><span><b>Kho báo cáo</b><small>Lưu trữ báo cáo theo từng tháng · bấm để mở 12 thư mục</small></span><i aria-hidden="true">›</i></button>
      <button type="button" class="wr-detail-toggle${overviewState.detail ? ' is-open' : ''}" aria-expanded="${overviewState.detail}" data-ov-detail><span>📋 Chi tiết báo cáo</span><small>${rows.length} báo cáo · ${peopleCount} nhân viên</small><i aria-hidden="true">▾</i></button>
      <div class="wr-ov-detail" data-ov-detail-body ${overviewState.detail ? '' : 'hidden'}>
      <div class="wr-dash-toolbar">
        <div class="wr-overview-bar">
          <div class="wr-range-chips" role="tablist" aria-label="Khoảng thời gian">${ranges.map(([key, label]) => `<button type="button" class="${activeRange === key ? 'is-active' : ''}" data-range="${key}">${label}</button>`).join('')}</div>
          <div class="wr-range-inputs"><span aria-hidden="true">📅</span><input type="date" value="${from}" max="${today.date}" aria-label="Từ ngày" data-range-from /><span aria-hidden="true">→</span><input type="date" value="${to}" max="${today.date}" aria-label="Đến ngày" data-range-to /></div>
        </div>
        <div class="wr-ov-tools">
          <input type="search" placeholder="Tìm nhân viên..." value="${escape(overviewState.search)}" data-ov-search />
          <select data-ov-department><option value="">Tất cả phòng ban</option>${departments.map((name) => `<option value="${escape(name)}" ${overviewState.department === name ? 'selected' : ''}>${escape(name)}</option>`).join('')}</select>
          <div class="wr-view-switch" role="tablist">${[['matrix', '👥 Theo nhân viên'], ['list', '☰ Danh sách']].map(([value, label]) => `<button type="button" class="${overviewState.view === value ? 'is-active' : ''}" data-ov-view="${value}">${label}</button>`).join('')}</div>
        </div>
        <div class="wr-status-seg" role="tablist" aria-label="Lọc theo trạng thái">${[['all', 'Tất cả', rows.length], ['submitted', 'Đã nộp', count('submitted')], ['late', 'Nộp trễ', count('late')], ['missing', 'Chưa nộp', count('missing')], ['overdue', 'Quá hạn', count('overdue')], ['upcoming', 'Chưa đến hạn', count('upcoming')]].map(([value, label, n]) => `<button type="button" class="is-${value}${overviewState.status === value ? ' is-active' : ''}" data-status-filter="${value}" title="${escape(statusText[value] || 'Tất cả báo cáo')}">${value === 'all' ? '' : `<i aria-hidden="true">${statusIcon[value]}</i>`}<span>${label}</span><em>${n}</em></button>`).join('')}</div>
      </div>
      <div data-ov-body></div>
      </div>`;
    const body = panel.querySelector('[data-ov-body]');

    // Rows left after the search box and the department picker.
    const filtered = () => {
      const query = overviewState.search.trim().toLowerCase();
      return rows.filter((row) => (!overviewState.department || row.department === overviewState.department) && (!query || `${row.name} ${row.title || ''}`.toLowerCase().includes(query)));
    };

    // By person: each person gets one line with their own reports only (people are given different templates).
    const drawMatrix = (list) => {
      const people = [...list.reduce((map, row) => {
        const person = map.get(row.userId) || { ...row, cells: new Map() };
        person.cells.set(row.templateName, [...(person.cells.get(row.templateName) || []), row]);
        return map.set(row.userId, person);
      }, new Map()).values()];
      // A status chip keeps the people who have at least one report in that status.
      const shown = people.filter((person) => overviewState.status === 'all' || [...person.cells.values()].flat().some((row) => row.status === overviewState.status));
      if (!shown.length) return '<div class="wr-empty"><span aria-hidden="true">🗂️</span><b>Không có nhân viên nào theo bộ lọc</b><small>Thử bỏ bớt bộ lọc.</small></div>';
      const worst = (cell) => order.find((status) => cell.some((row) => row.status === status));
      const byDepartment = [...shown.reduce((map, person) => map.set(person.department, [...(map.get(person.department) || []), person]), new Map())].sort((a, b) => a[0].localeCompare(b[0], 'vi'));
      const chip = (person, name) => {
        const cell = person.cells.get(name);
        const status = worst(cell);
        const finished = cell.filter(done).length;
        const detail = cell.length === 1 ? (cell[0].submittedAt ? clock(cell[0].submittedAt) : statusText[status]) : `${finished}/${cell.length} kỳ`;
        return `<button type="button" class="wr-report-chip is-${status}" data-cell="${escape(person.userId)}|${escape(name)}" title="${escape(`${name} · ${statusText[status]}`)}"><i aria-hidden="true">${statusIcon[status]}</i><span>${escape(name)}</span><small>${escape(detail)}</small></button>`;
      };
      return `${byDepartment.map(([department, members]) => {
          const all = members.flatMap((person) => [...person.cells.values()].flat());
          const percent = all.length ? Math.round((all.filter(done).length / all.length) * 100) : 0;
          return `<section class="wr-people-group">
            <header><div class="wr-group-name"><b>${escape(department)}</b><span>${members.length} người</span></div><div class="wr-group-progress"><span class="wr-matrix-progress"><i style="width:${percent}%"></i></span><small><b>${percent}%</b> · ${all.filter(done).length}/${all.length} báo cáo</small></div></header>
            <div class="wr-people-cols" aria-hidden="true"><span>Nhân viên</span><span>Tiến độ</span><span>Báo cáo</span></div>
            ${members.sort((a, b) => order.indexOf(worst([...a.cells.values()].flat())) - order.indexOf(worst([...b.cells.values()].flat())) || a.name.localeCompare(b.name, 'vi')).map((person) => {
              const mine = [...person.cells.values()].flat();
              const mineDone = mine.filter(done).length;
              const counts = ['missing', 'overdue', 'late', 'upcoming'].map((status) => [status, mine.filter((row) => row.status === status).length]).filter(([, n]) => n);
              return `<article class="wr-people-row">
                <div class="wr-people-who"><span class="wr-avatar">${person.picture ? `<img src="${escape(person.picture)}" alt="" referrerpolicy="no-referrer" />` : escape((person.name || '?').charAt(0).toUpperCase())}</span><span><b>${escape(person.name)}</b>${person.title ? `<small>${escape(person.title)}</small>` : ''}</span></div>
                <div class="wr-people-score"><b>${mineDone}/${mine.length}</b><span>đã nộp</span><span class="wr-matrix-progress"><i style="width:${mine.length ? Math.round((mineDone / mine.length) * 100) : 0}%"></i></span>${counts.map(([status, n]) => `<em class="is-${status}">${statusIcon[status]} ${n} ${countLabel[status]}</em>`).join('')}</div>
                <div class="wr-people-reports">${[...person.cells.keys()].sort((a, b) => order.indexOf(worst(person.cells.get(a))) - order.indexOf(worst(person.cells.get(b))) || a.localeCompare(b, 'vi')).map((name) => chip(person, name)).join('')}${reportType === 'monthly' ? `<button type="button" class="wr-kpi-open" data-kpi-user="${escape(person.userId)}" data-kpi-name="${escape(person.name)}">📈 Tiến độ KPI</button>` : ''}</div>
              </article>`;
            }).join('')}
          </section>`;
        }).join('')}`;
    };

    const drawList = (list) => {
      const visible = list.filter((row) => overviewState.status === 'all' || row.status === overviewState.status);
      const groupKey = (row) => (singleDay ? row.department : row.dueDate);
      const groups = [...visible.reduce((map, row) => map.set(groupKey(row), [...(map.get(groupKey(row)) || []), row]), new Map())];
      if (!singleDay) groups.sort((a, b) => b[0].localeCompare(a[0]));
      const groupTitle = (key) => (singleDay ? escape(key) : escape(new Date(`${key}T00:00:00`).toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' })));
      return groups.length ? groups.map(([key, people]) => `<section class="wr-group"><h3>${groupTitle(key)}<small>${people.filter(done).length}/${people.length} đã nộp</small></h3>
        ${people.sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || a.name.localeCompare(b.name, 'vi')).map(personRow).join('')}</section>`).join('')
        : `<div class="wr-empty"><span aria-hidden="true">🗂️</span><b>${rows.length ? 'Không có báo cáo nào theo bộ lọc' : 'Không có báo cáo nào cần nộp trong khoảng này'}</b><small>${rows.length ? 'Thử chọn trạng thái khác.' : 'Tạo mẫu ở tab "Mẫu báo cáo" và xếp nhân viên ở tab "Phòng ban & vị trí".'}</small></div>`;
    };

    const openReport = async (id) => openModal(reportDetail((await request(`/api/work-reports/${id}`)).report));
    const drawBody = () => {
      const list = filtered();
      body.innerHTML = !rows.length ? drawList(list) : overviewState.view === 'list' ? drawList(list) : drawMatrix(list);
      body.querySelectorAll('[data-report]').forEach((button) => { button.onclick = () => openReport(button.dataset.report); });
      body.querySelectorAll('[data-kpi-user]').forEach((button) => { button.onclick = () => openKpiPopup(button.dataset.kpiUser, button.dataset.kpiName); });
      body.querySelectorAll('[data-cell]').forEach((button) => {
        button.onclick = () => {
          const split = button.dataset.cell.indexOf('|');
          const userId = button.dataset.cell.slice(0, split);
          const name = button.dataset.cell.slice(split + 1);
          const cell = list.filter((row) => row.userId === userId && row.templateName === name);
          if (cell.length === 1 && cell[0].reportId) return openReport(cell[0].reportId);
          openModal(`<h2>${escape(cell[0].name)} · ${escape(name)}</h2><div class="wr-cell-list">${cell.sort((a, b) => b.dueDate.localeCompare(a.dueDate)).map(personRow).join('')}</div>`);
          modalBody.querySelectorAll('[data-report]').forEach((item) => { item.onclick = () => openReport(item.dataset.report); });
        };
      });
    };
    drawBody();

    panel.querySelectorAll('[data-range]').forEach((button) => {
      button.onclick = () => {
        const [, , rangeFrom, rangeTo] = ranges.find(([key]) => key === button.dataset.range);
        Object.assign(overviewState, { from: rangeFrom, to: rangeTo });
        renderOverview();
      };
    });
    const fromInput = panel.querySelector('[data-range-from]');
    const toInput = panel.querySelector('[data-range-to]');
    const applyRange = () => { if (fromInput.value && toInput.value) { Object.assign(overviewState, { from: fromInput.value, to: toInput.value }); renderOverview(); } };
    fromInput.onchange = applyRange;
    toInput.onchange = applyRange;
    panel.querySelectorAll('[data-status-filter]').forEach((button) => {
      button.onclick = () => {
        overviewState.status = button.dataset.statusFilter;
        panel.querySelectorAll('[data-status-filter]').forEach((chip) => chip.classList.toggle('is-active', chip === button));
        drawBody();
      };
    });
    panel.querySelectorAll('[data-ov-view]').forEach((button) => {
      button.onclick = () => {
        overviewState.view = button.dataset.ovView;
        try { localStorage.setItem('wr-overview-view', overviewState.view); } catch {}
        panel.querySelectorAll('[data-ov-view]').forEach((item) => item.classList.toggle('is-active', item === button));
        drawBody();
      };
    });
    panel.querySelector('[data-ov-archive]').onclick = () => { overviewState.archive = { year: Number(today.date.slice(0, 4)), month: null, search: '' }; renderOverview(); window.scrollTo({ top: 0, behavior: 'smooth' }); };
    panel.querySelector('[data-ov-detail]').onclick = (event) => {
      overviewState.detail = !overviewState.detail;
      event.currentTarget.classList.toggle('is-open', overviewState.detail);
      event.currentTarget.setAttribute('aria-expanded', overviewState.detail);
      panel.querySelector('[data-ov-detail-body]').hidden = !overviewState.detail;
    };
    panel.querySelector('[data-ov-search]').oninput = (event) => { overviewState.search = event.target.value; drawBody(); };
    panel.querySelector('[data-ov-department]').onchange = (event) => { overviewState.department = event.target.value; drawBody(); };
  }

  // ---------- Departments, positions and who sits where ----------
  let peopleFilter = 'all';
  async function renderStructure(data) {
    const panel = panels.structure;
    const structure = data || await request('/api/work-reports/structure');
    const { departments, positions, assignments, users } = structure;
    const save = async (url, body, method = 'POST') => renderStructure({ ...await request(url, { method, body: body && JSON.stringify(body) }), users });
    const placed = users.filter((person) => assignments[person.id]?.departmentId).length;
    setTabCount('structure', departments.length);
    const placeLabel = (place) => {
      const department = departments.find((item) => item.id === place?.departmentId);
      if (!department) return '';
      const position = positions.find((item) => item.id === place.positionId);
      return position ? `${department.name} › ${position.name}` : department.name;
    };
    panel.innerHTML = `<div class="wr-structure">
      <section class="wr-structure-col">
        <div class="wr-col-head"><span class="wr-col-icon" aria-hidden="true">🏢</span><div><h2>Phòng ban & vị trí</h2><p><span class="wr-mini-pill">${departments.length} phòng ban</span><span class="wr-mini-pill">${positions.length} vị trí</span></p></div></div>
        <form class="wr-add-row" data-add-department><input name="name" placeholder="Tên phòng ban mới, ví dụ: Kho vải Quận 4" maxlength="120" required /><button type="submit" class="wr-primary">+ Thêm</button></form>
        ${departments.length ? departments.map((department, departmentIndex) => {
          const departmentPositions = positions.filter((position) => position.departmentId === department.id);
          const members = users.filter((person) => assignments[person.id]?.departmentId === department.id).length;
          return `<article class="wr-dept is-tone-${departmentIndex % 6}" data-department="${escape(department.id)}">
            <div class="wr-dept-head">
              <span class="wr-dept-badge" aria-hidden="true">${escape((department.name || '?').trim().charAt(0).toUpperCase())}</span>
              <div class="wr-dept-title"><b>${escape(department.name)}</b><small><span>📌 ${departmentPositions.length} vị trí</span><span>👥 ${members} người</span></small></div>
              <div class="wr-icon-actions"><button type="button" data-rename-department title="Đổi tên" aria-label="Đổi tên phòng ban">✏️</button><button type="button" class="is-danger" data-delete-department title="Xóa" aria-label="Xóa phòng ban">🗑</button></div>
            </div>
            <div class="wr-position-list">${departmentPositions.map((position) => `<span class="wr-position" data-position="${escape(position.id)}">${escape(position.name)}<button type="button" data-delete-position aria-label="Xóa vị trí ${escape(position.name)}">×</button></span>`).join('') || '<small>Chưa có vị trí. Thêm vị trí ở ô bên dưới.</small>'}</div>
            <form class="wr-add-row is-small" data-add-position><input name="name" placeholder="Thêm vị trí, ví dụ: Thủ kho" maxlength="120" required /><button type="submit" aria-label="Thêm vị trí">+</button></form>
          </article>`;
        }).join('') : '<div class="wr-empty"><span aria-hidden="true">🏢</span><b>Chưa có phòng ban</b><small>Nhập tên phòng ban ở ô bên trên rồi bấm "+ Thêm".</small></div>'}
      </section>
      <section class="wr-structure-col">
        <div class="wr-col-head"><span class="wr-col-icon" aria-hidden="true">👥</span><div><h2>Xếp nhân viên</h2><p><span class="wr-mini-pill is-strong">${placed}/${users.length} đã xếp</span><span class="wr-col-hint">Mẫu báo cáo tự giao theo đây</span></p></div></div>
        <div class="wr-people-tools"><input type="search" class="wr-search" placeholder="Tìm theo tên hoặc email..." data-search-people />
          <div class="wr-filter-chips is-compact">${[['all', `Tất cả (${users.length})`], ['unplaced', `Chưa xếp (${users.length - placed})`], ['placed', `Đã xếp (${placed})`]].map(([value, label]) => `<button type="button" class="${peopleFilter === value ? 'is-active' : ''}" data-people-filter="${value}">${label}</button>`).join('')}</div></div>
        <div class="wr-people">${users.map((person) => {
          const place = assignments[person.id] || {};
          const label = placeLabel(place);
          return `<div class="wr-person-row${label ? ' is-placed' : ''}" data-person="${escape(person.id)}" data-placed="${label ? 'yes' : 'no'}" data-search="${escape(`${person.name} ${person.email}`.toLowerCase())}">
            <div class="wr-person-top">
              <span class="wr-avatar">${person.picture ? `<img src="${escape(person.picture)}" alt="" referrerpolicy="no-referrer" />` : escape((person.name || '?').charAt(0).toUpperCase())}</span>
              <span class="wr-person-info"><b>${escape(person.name)}</b><small>${escape(person.email || '')}</small></span>
              <span class="wr-place${label ? '' : ' is-empty'}">${label ? escape(label) : 'Chưa xếp'}</span>
            </div>
            <div class="wr-person-selects">
              <select data-pick-department aria-label="Phòng ban của ${escape(person.name)}"><option value="">Chọn phòng ban…</option>${departments.map((department) => `<option value="${escape(department.id)}" ${place.departmentId === department.id ? 'selected' : ''}>${escape(department.name)}</option>`).join('')}</select>
              <select data-pick-position aria-label="Vị trí của ${escape(person.name)}" ${place.departmentId ? '' : 'disabled'}><option value="">${place.departmentId ? 'Chọn vị trí…' : 'Chọn phòng ban trước'}</option>${positions.filter((position) => position.departmentId === place.departmentId).map((position) => `<option value="${escape(position.id)}" ${place.positionId === position.id ? 'selected' : ''}>${escape(position.name)}</option>`).join('')}</select>
            </div>
          </div>`;
        }).join('')}</div>
      </section></div>`;
    const run = (action) => action().catch((error) => alert(error.message));
    panel.querySelector('[data-add-department]').onsubmit = (event) => { event.preventDefault(); run(() => save('/api/work-reports/departments', { name: event.target.name.value })); };
    panel.querySelectorAll('[data-department]').forEach((card) => {
      const id = card.dataset.department;
      card.querySelector('[data-rename-department]').onclick = () => { const name = prompt('Tên mới của phòng ban:', departments.find((item) => item.id === id).name); if (name) run(() => save('/api/work-reports/departments', { id, name })); };
      card.querySelector('[data-delete-department]').onclick = () => { if (confirm('Xóa phòng ban này? Các vị trí trong phòng ban cũng bị xóa và nhân viên ở đây sẽ chưa được xếp.')) run(() => save(`/api/work-reports/departments/${id}`, null, 'DELETE')); };
      card.querySelector('[data-add-position]').onsubmit = (event) => { event.preventDefault(); run(() => save('/api/work-reports/positions', { name: event.target.name.value, departmentId: id })); };
      card.querySelectorAll('[data-delete-position]').forEach((button) => { button.onclick = () => { if (confirm('Xóa vị trí này?')) run(() => save(`/api/work-reports/positions/${button.closest('[data-position]').dataset.position}`, null, 'DELETE')); }; });
    });
    const filterPeople = () => {
      const query = panel.querySelector('[data-search-people]').value.trim().toLowerCase();
      panel.querySelectorAll('[data-person]').forEach((row) => {
        const matchesFilter = peopleFilter === 'all' || (peopleFilter === 'placed') === (row.dataset.placed === 'yes');
        row.hidden = !matchesFilter || !row.dataset.search.includes(query);
      });
    };
    panel.querySelector('[data-search-people]').oninput = filterPeople;
    panel.querySelectorAll('[data-people-filter]').forEach((button) => {
      button.onclick = () => {
        peopleFilter = button.dataset.peopleFilter;
        panel.querySelectorAll('[data-people-filter]').forEach((item) => item.classList.toggle('is-active', item === button));
        filterPeople();
      };
    });
    filterPeople();
    panel.querySelectorAll('[data-person]').forEach((row) => {
      const assign = (departmentId, positionId) => run(() => save('/api/work-reports/assignments', { userId: row.dataset.person, departmentId, positionId }));
      row.querySelector('[data-pick-department]').onchange = (event) => assign(event.target.value || null, null);
      row.querySelector('[data-pick-position]').onchange = (event) => assign(row.querySelector('[data-pick-department]').value, event.target.value || null);
    });
  }

  // ---------- Templates ----------
  let templateData = null;
  async function renderTemplates() {
    const panel = panels.templates;
    templateData = await typedRequest('/api/work-reports/templates');
    const { templates, departments, positions, users } = templateData;
    setTabCount('templates', templates.length);
    const departmentName = (id) => departments.find((item) => item.id === id)?.name || 'Phòng ban đã xóa';
    const positionName = (id) => { const position = positions.find((item) => item.id === id); return position ? `${departmentName(position.departmentId)} › ${position.name}` : 'Vị trí đã xóa'; };
    const userName = (id) => users.find((item) => item.id === id)?.name || id;
    // Friendly card grid: one soft card per template, coloured frequency tile, pill metadata, avatar stack of recipients.
    const frequencyInfo = { daily: ['Ngày', '☀️'], weekly: ['Tuần', '🗓️'], monthly: ['Tháng', '📆'] };
    const avatarTones = ['green', 'blue', 'violet', 'orange', 'pink', 'teal'];
    const initials = (name) => String(name || '?').trim().split(/\s+/).slice(-2).map((part) => part.charAt(0)).join('').toUpperCase();
    const toneOf = (name) => avatarTones[[...String(name)].reduce((sum, char) => sum + char.charCodeAt(0), 0) % avatarTones.length];
    const templateCard = (template) => {
      const frequency = frequencyInfo[template.schedule?.frequency] ? template.schedule.frequency : 'daily';
      const [frequencyName, frequencyIcon] = frequencyInfo[frequency];
      const targets = [
        ...template.targets.departmentIds.map((id) => ['dept', '🏢', departmentName(id)]),
        ...template.targets.positionIds.map((id) => ['position', '👤', positionName(id)]),
        ...template.targets.userIds.map((id) => ['user', '🙋', userName(id)]),
      ];
      const recipients = template.recipients;
      const faces = recipients.slice(0, 4).map((name) => `<span class="wr-face is-${toneOf(name)}" title="${escape(name)}">${escape(initials(name))}</span>`).join('');
      return `<article class="wr-tpl-card is-${frequency}">
        <header class="wr-tpl-top">
          <span class="wr-tpl-badge" aria-hidden="true"><span>${frequencyIcon}</span></span>
          <div class="wr-tpl-actions">
            <button type="button" class="wr-tpl-edit" data-edit-template="${escape(template.id)}" title="Sửa mẫu" aria-label="Sửa mẫu ${escape(template.name)}">✏️</button>
            <button type="button" class="is-danger" data-delete-template="${escape(template.id)}" aria-label="Xóa mẫu ${escape(template.name)}">Xóa</button>
          </div>
        </header>
        <div class="wr-tpl-heading">
          <span class="wr-tpl-freq">Báo cáo ${frequencyName.toLowerCase()}</span>
          <h3 title="${escape(template.name)}">${escape(template.name)}</h3>
        </div>
        <p class="wr-tpl-schedule" title="${escape(scheduleText(template.schedule))}">${escape(scheduleText(template.schedule))}</p>
        <div class="wr-tpl-pills">
          <span>⏰ Hạn ${escape(template.deadline)}</span>
          <span>📝 ${template.items.length} mục</span>
          ${template.kpi ? '<span class="is-kpi">📈 KPI</span>' : ''}
          ${template.requireBeforeCheckout ? '<span class="is-lock">🔒 Chặn check-out</span>' : ''}
        </div>
        ${targets.length ? `<div class="wr-tpl-targets"><span class="wr-tpl-label">Áp dụng cho</span>${targets.slice(0, 2).map(([kind, icon, label]) => `<span class="wr-tpl-target is-${kind}" title="${escape(label)}">${icon} ${escape(label)}</span>`).join('')}${targets.length > 2 ? `<span class="wr-tpl-target is-more" title="${escape(targets.slice(2).map(([, , label]) => label).join(', '))}">+${targets.length - 2}</span>` : ''}</div>` : ''}
        <footer class="wr-tpl-foot${recipients.length ? '' : ' is-empty'}">
          ${recipients.length
            ? `<span class="wr-faces">${faces}${recipients.length > 4 ? `<span class="wr-face is-more">+${recipients.length - 4}</span>` : ''}</span><span class="wr-tpl-people" title="${escape(recipients.join(', '))}"><b>${recipients.length} người nhận</b><small>${escape(recipients.join(', '))}</small></span>`
            : '<span class="wr-tpl-people"><b>⚠️ Chưa có ai nhận mẫu này</b><small>Xếp nhân viên vào phòng ban / vị trí đã chọn, hoặc chọn nhân viên cụ thể.</small></span>'}
        </footer>
      </article>`;
    };
    panel.innerHTML = `<div class="wr-templates-head"><div class="wr-tpl-intro"><h2>Danh sách mẫu ${templates.length ? `<span class="wr-tpl-count">${templates.length}</span>` : ''}</h2><p>Mỗi mẫu có lịch nộp riêng và áp dụng cho phòng ban, vị trí hoặc nhân viên được chọn.</p></div><button type="button" class="wr-primary wr-tpl-create" data-new-template><span aria-hidden="true">＋</span> Tạo mẫu mới</button></div>
      ${templates.length ? `<div class="wr-tpl-grid">${templates.map(templateCard).join('')}<button type="button" class="wr-tpl-add" data-new-template><span aria-hidden="true">＋</span><b>Tạo mẫu mới</b><small>Ngày, tuần hoặc tháng</small></button></div>` : '<div class="wr-empty"><span aria-hidden="true">📝</span><b>Chưa có mẫu báo cáo nào</b><small>Bấm "Tạo mẫu mới" để bắt đầu.</small></div>'}`;
    panel.querySelectorAll('[data-new-template]').forEach((button) => { button.onclick = () => editTemplate(null); });
    panel.querySelectorAll('[data-edit-template]').forEach((button) => { button.onclick = () => editTemplate(templates.find((item) => item.id === button.dataset.editTemplate)); });
    panel.querySelectorAll('[data-delete-template]').forEach((button) => {
      button.onclick = async () => {
        if (!confirm('Xóa mẫu báo cáo này? Các báo cáo đã nộp vẫn được giữ lại.')) return;
        await request(`/api/work-reports/templates/${button.dataset.deleteTemplate}`, { method: 'DELETE' });
        renderTemplates();
      };
    });
  }

  // options.plan: nhân viên tạo / sửa kế hoạch của mình (không có người nhận, KPI, chặn check-out; hạn một lần hoặc hằng ngày).
  function editTemplate(template, options = {}) {
    const isPlan = Boolean(options.plan);
    const { departments, positions, users } = isPlan ? { departments: [], positions: [], users: [] } : templateData;
    const state = template ? JSON.parse(JSON.stringify(template)) : isPlan
      ? { name: '', deadline: '17:00', required: true, targets: { departmentIds: [], positionIds: [], userIds: [] }, schedule: { frequency: 'once', dueDate: today.date, weekdays: [1, 2, 3, 4, 5, 6] }, items: [{ label: '', type: 'check', required: true }] }
      : { name: '', deadline: '21:00', requireBeforeCheckout: true, targets: { departmentIds: [], positionIds: [], userIds: [] }, schedule: { frequency: 'daily', weekdays: [1, 2, 3, 4, 5, 6] }, items: [{ label: '', type: 'check', required: true }] };
    state.schedule ||= { frequency: reportType || 'daily', weekdays: [1, 2, 3, 4, 5, 6, 7] };
    if (isPlan) {
      state.targets ||= { departmentIds: [], positionIds: [], userIds: [] };
      if (template) state.required = !template.optional;
      state.schedule.weekdays ||= [1, 2, 3, 4, 5, 6];
    }
    const planFields = () => {
      const schedule = state.schedule;
      return `<fieldset><legend>Thời hạn</legend>
        <div class="wr-frequency">${[['once', '🎯 Làm một lần'], ['daily', '🔁 Lặp lại hằng ngày']].map(([value, label]) => `<label class="${schedule.frequency === value ? 'is-active' : ''}"><input type="radio" name="frequency" value="${value}" ${schedule.frequency === value ? 'checked' : ''} /> ${label}</label>`).join('')}</div>
        ${schedule.frequency === 'daily'
          ? `<div class="wr-weekdays">${[1, 2, 3, 4, 5, 6, 7].map((day) => `<label class="${(schedule.weekdays || []).includes(day) ? 'is-active' : ''}"><input type="checkbox" name="weekdays" value="${day}" ${(schedule.weekdays || []).includes(day) ? 'checked' : ''} /> ${weekdayNames[day]}</label>`).join('')}</div><small>Chọn những ngày trong tuần cần làm.</small>
            <div class="wr-editor-row"><label>Hạn mỗi ngày lúc<input name="deadline" type="time" value="${escape(state.deadline)}" /></label><label>Từ ngày<input name="startDate" type="date" value="${escape(schedule.startDate || '')}" /></label><label>Đến ngày<input name="endDate" type="date" value="${escape(schedule.endDate || '')}" /></label></div>
            <small>Để trống "Từ ngày" là bắt đầu từ hôm nay; để trống "Đến ngày" nếu làm lâu dài.</small>`
          : `<div class="wr-editor-row"><label>Hạn ngày<input name="dueDate" type="date" min="${escape(today.date)}" value="${escape(schedule.dueDate || today.date)}" required /></label><label>Hạn lúc<input name="deadline" type="time" value="${escape(state.deadline)}" /></label></div>
            <small>Công việc hiện ở tab "Cần nộp" từ hôm nay tới ngày hạn. Nộp sau giờ hạn tính là trễ.</small>`}
        <label class="wr-kpi-toggle wr-plan-required"><input type="checkbox" name="planRequired" ${state.required !== false ? 'checked' : ''} /><span><b>Bắt buộc hoàn thành</b><small>Bật: được nhắc 1 tiếng trước hạn, quá hạn chưa nộp tính là "Không hoàn thành". Tắt: không nhắc, quá hạn chưa làm chỉ ghi "Không làm (không bắt buộc)".</small></span></label>
      </fieldset>`;
    };
    const checkList = (name, entries, selected) => `<div class="wr-checklist" data-list="${name}"><input type="search" placeholder="Tìm..." data-filter-list />${entries.map(([value, label]) => `<label><input type="checkbox" value="${escape(value)}" ${selected.includes(value) ? 'checked' : ''} /> <span>${escape(label)}</span></label>`).join('') || '<small>Chưa có. Tạo ở tab "Phòng ban & vị trí".</small>'}</div>`;
    const itemRow = (item, index) => `<div class="wr-edit-item is-${item.type}" data-index="${index}">
      <div class="wr-edit-item-top">
        <span class="wr-type-badge" title="${typeLabels[item.type]}">${typeIcons[item.type]}</span>
        <input class="wr-edit-label" value="${escape(item.label)}" placeholder="Mục ${index + 1}: ví dụ Ảnh kệ hàng cuối ngày" data-prop="label" />
        <span class="wr-edit-item-actions"><button type="button" data-move="-1" aria-label="Lên" ${index === 0 ? 'disabled' : ''}>↑</button><button type="button" data-move="1" aria-label="Xuống" ${index === state.items.length - 1 ? 'disabled' : ''}>↓</button><button type="button" class="is-danger" data-remove-item aria-label="Xóa mục">🗑</button></span>
      </div>
      <div class="wr-edit-item-bottom">
        <label class="wr-edit-type"><span>Kiểu</span><select data-prop="type">${Object.entries(typeLabels).map(([value, label]) => `<option value="${value}" ${item.type === value ? 'selected' : ''}>${typeIcons[value]}  ${label}</option>`).join('')}</select></label>
        <label class="wr-switch"><input type="checkbox" data-prop="required" ${item.required ? 'checked' : ''} /><span aria-hidden="true"></span>Bắt buộc</label>
        ${item.type === 'photo' ? `<label class="wr-edit-count">Số ảnh tối thiểu <input type="number" min="1" max="6" value="${item.minPhotos || 1}" data-prop="minPhotos" /></label>` : ''}
        ${item.type === 'number' && state.kpi ? `<div class="wr-kpi-item">
          <label>Kiểu chỉ số <select data-prop="kpiType"><option value="count" ${item.kpiType !== 'ratio' ? 'selected' : ''}>Số lượng</option><option value="ratio" ${item.kpiType === 'ratio' ? 'selected' : ''}>Tỷ lệ % (có ô Tổng)</option></select></label>
          <label>🎯 ${item.kpiType === 'ratio' ? 'Tỷ lệ cần đạt (%)' : 'Chỉ tiêu tháng'} <input type="number" min="0" step="any" value="${escape(item.target ?? '')}" placeholder="${item.kpiType === 'ratio' ? '100' : 'VD: 87000'}" data-prop="target" /></label>
          <label>Chiều đánh giá <select data-prop="kpiDirection"><option value="higher" ${item.kpiDirection !== 'lower' ? 'selected' : ''}>Càng cao càng tốt</option><option value="lower" ${item.kpiDirection === 'lower' ? 'selected' : ''}>Chỉ số ngược (càng thấp càng tốt)</option></select></label>
          ${item.kpiDirection === 'lower' ? `<label>📉 MAX (mức tối đa) <input type="number" min="0" step="any" value="${escape(item.kpiMax ?? '')}" placeholder="Trống = bằng chỉ tiêu" data-prop="kpiMax" /></label>` : ''}
          <label>⭐ Điểm chuẩn <input type="number" min="0" step="any" value="${escape(item.weight ?? '')}" placeholder="VD: 15" data-prop="weight" /></label>
          <label>🚀 Tính vượt tối đa (%) <input type="number" min="100" max="300" step="any" value="${escape(item.maxRate ?? '')}" placeholder="Trống = không vượt (100%)" data-prop="maxRate" /></label>
          ${item.kpiType === 'ratio' ? `<p class="wr-kpi-help">Mỗi lần nộp, nhân viên nhập <b>Đã làm được</b> / <b>Tổng số phải làm</b> của riêng họ (VD: được giao 3 việc, làm xong 3 → 3/3 = 100%). Ô "Tỷ lệ cần đạt" là mức % chung cho mọi người, để trống = 100%.${item.target && item.target < 50 ? ` <b class="is-warn">⚠ ${escape(item.target)}% là rất thấp — có phải bạn đang nhập số việc? Số việc để nhân viên nhập ở ô Tổng.</b>` : ''}</p>` : ''}
          ${item.kpiDirection === 'lower' ? `<p class="wr-kpi-help">Chỉ số ngược: tỉ lệ hoàn thành = MAX(0, 1 + (chỉ tiêu − giá trị) / MAX). Giá trị bằng chỉ tiêu → 100%; thấp hơn chỉ tiêu → trên 100% (tính vượt tới mức ở ô bên trên); cao hơn chỉ tiêu → giảm dần, không dưới 0%.${item.kpiType === 'ratio' ? ' Với tỷ lệ %, giá trị là Đã làm được / Tổng × 100.' : ''}</p>` : ''}
        </div>` : ''}
        ${item.type === 'file' ? `<label class="wr-edit-count">Số file tối thiểu <input type="number" min="1" max="3" value="${item.minFiles || 1}" data-prop="minFiles" /></label>` : ''}
      </div>
      <div class="wr-extras-row"><span>Kèm thêm:</span>${extraTypes.filter((type) => type !== item.type).map((type) => {
        const extra = (item.extras || []).find((entry) => entry.type === type);
        return `<span class="wr-extra-chip${extra ? ' is-on' : ''}"><button type="button" data-toggle-extra="${type}">${typeIcons[type]} ${typeShort[type] === 'Chữ' ? 'Ghi chú' : typeShort[type]}${extra ? ' ✓' : ''}</button>${extra ? `<label title="Bắt buộc"><input type="checkbox" data-extra-required="${type}" ${extra.required ? 'checked' : ''} /> bắt buộc</label>` : ''}</span>`;
      }).join('')}</div>
      ${item.type === 'select' ? `<input class="wr-edit-wide" value="${escape((item.options || []).join(', '))}" placeholder="Các lựa chọn, cách nhau bằng dấu phẩy. Ví dụ: Tốt, Bình thường, Có sự cố" data-prop="options" />` : ''}
      ${isPlan ? '' : `<input class="wr-edit-wide is-hint" value="${escape(item.hint || '')}" placeholder="💡 Hướng dẫn cho nhân viên (không bắt buộc)" data-prop="hint" />`}
    </div>`;
    const render = () => {
      const schedule = state.schedule;
      openModal(`<h2 class="wr-modal-title">${isPlan ? (template ? 'Sửa kế hoạch' : 'Tạo kế hoạch công việc') : template ? 'Sửa mẫu báo cáo' : 'Tạo mẫu báo cáo'}</h2>
        <form class="wr-editor" data-editor>
          <label>${isPlan ? 'Tên công việc' : 'Tên mẫu'}<input name="name" value="${escape(state.name)}" placeholder="${isPlan ? 'Ví dụ: Gọi lại 10 khách hàng cũ' : 'Ví dụ: Báo cáo cuối ngày - Kho vải'}" required /></label>
          ${isPlan ? planFields() : `<fieldset><legend>Lịch nộp</legend>
            <div class="wr-frequency">${[['daily', 'Hằng ngày'], ['weekly', 'Hằng tuần'], ['monthly', 'Hằng tháng']].map(([value, label]) => `<label class="${schedule.frequency === value ? 'is-active' : ''}"><input type="radio" name="frequency" value="${value}" ${schedule.frequency === value ? 'checked' : ''} /> ${label}</label>`).join('')}</div>
            ${schedule.frequency === 'daily' ? `<div class="wr-weekdays">${[1, 2, 3, 4, 5, 6, 7].map((day) => `<label class="${(schedule.weekdays || []).includes(day) ? 'is-active' : ''}"><input type="checkbox" name="weekdays" value="${day}" ${(schedule.weekdays || []).includes(day) ? 'checked' : ''} /> ${weekdayNames[day]}</label>`).join('')}</div><small>Chọn những ngày trong tuần cần nộp.</small>` : ''}
            ${schedule.frequency === 'weekly' ? `<label class="wr-inline">Nộp mỗi tuần, hạn vào <select name="weekday">${[1, 2, 3, 4, 5, 6, 7].map((day) => `<option value="${day}" ${(schedule.weekday || 6) === day ? 'selected' : ''}>${weekdayLong[day]}</option>`).join('')}</select></label><label class="wr-inline">Mở nhập từ <select name="openWeekday"><option value="">Cả tuần (từ Thứ 2)</option>${[1, 2, 3, 4, 5, 6, 7].map((day) => `<option value="${day}" ${schedule.openWeekday === day ? 'selected' : ''}>${weekdayLong[day]}</option>`).join('')}</select></label><small>${schedule.openWeekday ? `Nhân viên nhập được từ ${weekdayLong[schedule.openWeekday]} đến hạn; trước đó báo cáo hiện nhưng bị khoá.` : 'Nộp bất kỳ ngày nào trong tuần (Thứ 2 – Chủ nhật), trễ nếu qua hạn.'}</small>` : ''}
            ${schedule.frequency === 'monthly' ? `<label class="wr-inline">Nộp mỗi tháng, hạn vào ngày <input type="number" name="monthDay" min="1" max="31" value="${schedule.monthDay || 28}" /></label><label class="wr-inline">Mở nhập từ ngày <input type="number" name="openDay" min="1" max="31" placeholder="Cả tháng" value="${schedule.openDay || ''}" /></label><small>${schedule.openDay ? `Nhân viên nhập được từ ngày ${schedule.openDay} đến hạn; trước đó báo cáo hiện nhưng bị khoá.` : 'Để trống: mở nhập cả tháng.'} Tháng không có ngày đó thì lấy ngày cuối tháng.</small>` : ''}
            <div class="wr-editor-row"><label>Hạn nộp lúc<input name="deadline" type="time" value="${escape(state.deadline)}" /></label>
              <label>Áp dụng từ ngày<input name="startDate" type="date" value="${escape(schedule.startDate || '')}" /></label>
              <label>Đến ngày<input name="endDate" type="date" value="${escape(schedule.endDate || '')}" /></label></div>
            <small>Để trống "từ ngày / đến ngày" nếu mẫu áp dụng lâu dài.</small>
            <label class="wr-inline wr-toggle"><input type="checkbox" name="requireBeforeCheckout" ${state.requireBeforeCheckout ? 'checked' : ''} /> Chưa nộp thì không được check-out (vào ngày hạn nộp)</label>
            <label class="wr-kpi-toggle"><input type="checkbox" name="kpi" ${state.kpi ? 'checked' : ''} /><span><b>📈 Mẫu báo cáo KPI</b><small>Báo cáo của mẫu này hiện trong trang Lương &amp; KPI. Mỗi mục nhập số đặt kiểu chỉ số, chỉ tiêu tháng và điểm chuẩn: Tỉ lệ hoàn thành = Giá trị ÷ Chỉ tiêu, Điểm đạt = Điểm chuẩn × tỉ lệ (tối đa 100%, hoặc tới mức "Tính vượt tối đa" nếu có đặt), % KPI = tổng Điểm đạt.</small>${state.kpi ? (() => { const total = state.items.reduce((sum, item) => sum + (item.type === 'number' && item.weight > 0 ? item.weight : 0), 0); return `<em class="wr-weight-total${total !== 100 ? ' is-off' : ''}" data-weight-total>Tổng điểm chuẩn: ${total.toLocaleString('vi-VN')}/100</em>`; })() : ''}</span></label>
          </fieldset>
          <fieldset><legend>Người nhận mẫu này</legend>
            <div class="wr-target-grid">
              <div><b>Phòng ban</b>${checkList('departmentIds', departments.map((item) => [item.id, item.name]), state.targets.departmentIds)}</div>
              <div><b>Vị trí</b>${checkList('positionIds', positions.map((item) => [item.id, `${departments.find((department) => department.id === item.departmentId)?.name || ''} › ${item.name}`]), state.targets.positionIds)}</div>
              <div><b>Nhân viên cụ thể</b>${checkList('userIds', users.map((item) => [item.id, `${item.name} (${item.email})`]), state.targets.userIds)}</div>
            </div>
            <small>Chọn phòng ban để giao cho cả phòng; chọn vị trí để chỉ giao cho người ở vị trí đó; chọn nhân viên cụ thể để thêm từng người.</small>
          </fieldset>`}
          <fieldset><legend>${isPlan ? 'Cần nộp gì khi làm xong' : 'Các mục báo cáo'} (${state.items.length})</legend><div class="wr-edit-items" data-items>${state.items.map(itemRow).join('')}</div>
            <div class="wr-add-types"><span>+ Thêm mục:</span>${Object.keys(typeLabels).map((type) => `<button type="button" data-add-type="${type}"><b>${typeIcons[type]}</b>${typeShort[type]}</button>`).join('')}</div></fieldset>
          <p class="wr-error" data-editor-error hidden></p>
          <div class="wr-editor-actions"><button type="button" data-wr-close>Hủy</button><button type="submit" class="wr-primary">${isPlan ? 'Lưu kế hoạch' : 'Lưu mẫu'}</button></div>
        </form>`);
      const form = modalBody.querySelector('[data-editor]');
      const sync = () => {
        state.name = form.name.value;
        state.deadline = form.deadline.value || '21:00';
        if (form.requireBeforeCheckout) state.requireBeforeCheckout = form.requireBeforeCheckout.checked;
        state.kpi = Boolean(form.kpi?.checked);
        if (form.planRequired) state.required = form.planRequired.checked;
        const frequency = form.querySelector('[name="frequency"]:checked')?.value || 'daily';
        state.schedule = { ...state.schedule, frequency, startDate: form.startDate ? form.startDate.value : state.schedule.startDate || '', endDate: form.endDate ? form.endDate.value : state.schedule.endDate || '' };
        if (form.dueDate) state.schedule.dueDate = form.dueDate.value;
        if (form.querySelector('[name="weekdays"]')) state.schedule.weekdays = [...form.querySelectorAll('[name="weekdays"]:checked')].map((input) => Number(input.value));
        if (form.weekday) state.schedule.weekday = Number(form.weekday.value);
        if (form.monthDay) state.schedule.monthDay = Number(form.monthDay.value);
        if (form.openWeekday) state.schedule.openWeekday = Number(form.openWeekday.value) || undefined;
        if (form.openDay) state.schedule.openDay = Number(form.openDay.value) || undefined;
        form.querySelectorAll('[data-list]').forEach((list) => { state.targets[list.dataset.list] = [...list.querySelectorAll('input[type="checkbox"]:checked')].map((input) => input.value); });
        form.querySelectorAll('[data-index]').forEach((row) => {
          const item = state.items[Number(row.dataset.index)];
          item.extras = (item.extras || []).filter((extra) => extra.type !== item.type).map((extra) => ({ ...extra, required: Boolean(row.querySelector(`[data-extra-required="${extra.type}"]`)?.checked) }));
          row.querySelectorAll('[data-prop]').forEach((input) => {
            const prop = input.dataset.prop;
            item[prop] = input.type === 'checkbox' ? input.checked : prop === 'options' ? input.value.split(',').map((value) => value.trim()).filter(Boolean) : ['minPhotos', 'minFiles'].includes(prop) ? Number(input.value) : ['target', 'weight', 'maxRate', 'kpiMax'].includes(prop) ? (input.value === '' ? undefined : Number(input.value)) : input.value;
          });
        });
      };
      form.querySelectorAll('[name="frequency"], [name="weekdays"], [name="kpi"], [name="openWeekday"], [name="openDay"]').forEach((input) => { input.onchange = () => { sync(); render(); }; });
      form.querySelectorAll('[data-filter-list]').forEach((search) => {
        search.oninput = () => search.parentElement.querySelectorAll('label').forEach((label) => { label.hidden = !label.textContent.toLowerCase().includes(search.value.trim().toLowerCase()); });
      });
      form.querySelectorAll('[data-prop="type"], [data-prop="kpiType"], [data-prop="kpiDirection"]').forEach((select) => { select.onchange = () => { sync(); render(); }; });
      form.querySelectorAll('[data-prop="target"]').forEach((input) => { input.onchange = () => { sync(); render(); }; });
      form.querySelectorAll('[data-prop="weight"]').forEach((input) => { input.oninput = () => { sync(); const total = state.items.reduce((sum, item) => sum + (item.type === 'number' && item.weight > 0 ? item.weight : 0), 0); const note = form.querySelector('[data-weight-total]'); if (note) { note.textContent = `Tổng điểm chuẩn: ${total.toLocaleString('vi-VN')}/100`; note.classList.toggle('is-off', total !== 100); } }; });
      form.querySelectorAll('[data-toggle-extra]').forEach((button) => {
        button.onclick = () => {
          sync();
          const item = state.items[Number(button.closest('[data-index]').dataset.index)];
          const type = button.dataset.toggleExtra;
          item.extras = (item.extras || []).some((extra) => extra.type === type) ? item.extras.filter((extra) => extra.type !== type) : [...(item.extras || []), { type, required: false }];
          render();
        };
      });
      form.querySelectorAll('[data-add-type]').forEach((button) => {
        button.onclick = () => {
          sync();
          state.items.push({ label: '', type: button.dataset.addType, required: true });
          render();
          const inputs = modalBody.querySelectorAll('.wr-edit-label');
          inputs[inputs.length - 1]?.focus();
        };
      });
      form.querySelectorAll('[data-remove-item]').forEach((button) => { button.onclick = () => { sync(); state.items.splice(Number(button.closest('[data-index]').dataset.index), 1); render(); }; });
      form.querySelectorAll('[data-move]').forEach((button) => {
        button.onclick = () => {
          sync();
          const from = Number(button.closest('[data-index]').dataset.index);
          const to = from + Number(button.dataset.move);
          if (to < 0 || to >= state.items.length) return;
          [state.items[from], state.items[to]] = [state.items[to], state.items[from]];
          render();
        };
      });
      form.onsubmit = async (event) => {
        event.preventDefault();
        sync();
        const error = form.querySelector('[data-editor-error]');
        try {
          await request(isPlan ? '/api/work-reports/plans' : '/api/work-reports/templates', { method: 'POST', body: JSON.stringify({ ...state, id: template?.id }) });
          closeModal();
          if (isPlan) options.onSaved?.(); else renderTemplates();
        } catch (saveError) {
          error.textContent = saveError.message;
          error.hidden = false;
        }
      };
    };
    render();
  }

  // ---------- Start ----------
  let kpiView = null;
  // Popup Tiến độ KPI của một nhân viên (dùng lại khung KPI, lọc theo người).
  const kpiTitle = panels.kpi.querySelector('.wr-kpi-head h2');
  function openKpiPopup(userId, name) {
    openModal('');
    modal.classList.add('is-wide');
    panels.kpi.dataset.kpiUser = userId;
    kpiTitle.textContent = `📈 Tiến độ KPI · ${name}`;
    panels.kpi.hidden = false;
    modalBody.append(panels.kpi);
    const fail = (error) => { panels.kpi.querySelector('[data-kpi-list]').innerHTML = `<p class="kpi-empty">${escape(error.message)}</p>`; };
    if (kpiView) kpiView.load().catch(fail); else kpiView = window.GusaKpi.mount(panels.kpi);
  }
  const loaders = {
    history: () => renderHistory(),
    plan: () => renderPlan(),
    kpi: async () => { if (kpiView) await kpiView.load(); else kpiView = window.GusaKpi.mount(panels.kpi); },
    overview: () => renderOverview(),
    templates: () => renderTemplates(),
    structure: () => renderStructure(),
  };
  const show = (name) => {
    Object.entries(panels).forEach(([key, panel]) => { panel.hidden = key !== name; });
    tabs.querySelectorAll('[data-wr-tab]').forEach((button) => button.classList.toggle('is-active', button.dataset.wrTab === name));
    // Keep the open tab in the address so a reload (or a shared link) lands on the same tab.
    const url = new URL(location.href);
    if (name === 'mine') url.searchParams.delete('tab'); else url.searchParams.set('tab', name);
    history.replaceState(null, '', url);
    loaders[name]?.().catch((error) => { panels[name].innerHTML = `<p class="wr-empty">${escape(error.message)}</p>`; });
  };
  tabs.addEventListener('click', (event) => { const button = event.target.closest('[data-wr-tab]'); if (button) show(button.dataset.wrTab); });

  Promise.all([request('/api/me'), typedRequest('/api/work-reports/today')]).then(([{ user }, data]) => {
    me = user || me;
    today = data;
    dateLabel.textContent = `Báo cáo ${new Date(`${data.date}T00:00:00`).toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' })}`;
    tabs.querySelectorAll('[data-manager-only]').forEach((button) => { button.hidden = !data.canManage; });
    // Trong báo cáo ngày / tuần / tháng chỉ có Cần nộp và Lịch sử của tôi; phần quản lý nằm ở mục Quản lý báo cáo và Mẫu báo cáo.
    if (reportType) tabs.querySelectorAll('[data-manager-only]').forEach((button) => { button.hidden = true; });
    // Kế hoạch của tôi: chỉ có trong Báo cáo ngày.
    const planTab = tabs.querySelector('[data-wr-tab="plan"]');
    if (planTab) planTab.hidden = reportType !== 'daily' || Boolean(managerView);
    // Quản lý báo cáo / Mẫu báo cáo: chỉ các tab quản lý, không có Cần nộp và Lịch sử của tôi.
    // Quản lý báo cáo: Tiến độ KPI + Theo dõi. Mẫu báo cáo: Mẫu báo cáo + Phòng ban & vị trí.
    // Tiến độ KPI chỉ có ở báo cáo tháng.
    const managerTabs = managerViews[managerViewKey]?.tabs.filter((tab) => tab !== 'kpi' || !reportType || reportType === 'monthly');
    if (managerView && data.canManage && managerTabs) tabs.querySelectorAll('[data-wr-tab]').forEach((button) => { button.hidden = !managerTabs.includes(button.dataset.wrTab); });
    renderMine();
    const requested = new URLSearchParams(location.search).get('tab');
    if (managerView && data.canManage && managerViewKey === 'manage') {
      // Quản lý báo cáo: không có thanh tab; báo cáo tháng hiện Tiến độ KPI ngay dưới phần Theo dõi.
      tabs.hidden = true;
      document.body.classList.add('wr-is-manage');
      dateLabel.textContent = `Theo dõi tình hình nộp báo cáo của nhân viên · ${new Date(`${data.date}T00:00:00`).toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' })}`;
      show('overview');
    } else if (managerView && data.canManage && managerViewKey === 'plans') {
      // Kế hoạch tự lên của nhân viên: trang riêng, mở từ thẻ ở Quản lý báo cáo.
      tabs.hidden = true;
      document.body.classList.add('wr-is-manage');
      Object.values(panels).forEach((panel) => { panel.hidden = true; });
      dateLabel.textContent = `Tổng quan công việc nhân viên tự tạo trong Báo cáo ngày · ${new Date(`${data.date}T00:00:00`).toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' })}`;
      const box = document.createElement('section');
      box.className = 'wr-plan-admin';
      panels.overview.after(box);
      renderPlanAdmin(box).catch((error) => { box.innerHTML = `<p class="wr-empty">${escape(error.message)}</p>`; });
    } else if (managerView && data.canManage) show(managerTabs.includes(requested) ? requested : managerTabs[0]);
    else if (loaders[requested] && (requested === 'history' || (requested === 'plan' && reportType === 'daily') || (data.canManage && !reportType))) show(requested);
  }).catch((error) => { panels.mine.innerHTML = `<p class="wr-empty">${escape(error.message)}</p>`; });
})();
