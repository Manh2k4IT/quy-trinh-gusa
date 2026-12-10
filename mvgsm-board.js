// Bảng MVGSM tổng: xem / chỉnh khung mục tiêu tháng; kết quả tuần lấy từ Báo cáo tuần MVGSM của người phụ trách.
(() => {
  const root = document.querySelector('[data-mvgsm]');
  if (!root) return;
  const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const roman = (n) => ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX'][n] || String(n + 1);
  const toNumber = (value) => {
    if (value === null || value === undefined || value === '') return null;
    if (typeof value === 'number') return value;
    const parsed = Number(String(value).replace(/[.\s]/g, '').replace(',', '.'));
    return Number.isFinite(parsed) ? parsed : null;
  };
  const fmt = (value) => (toNumber(value) === null ? '' : toNumber(value).toLocaleString('vi-VN', { maximumFractionDigits: 2 }));
  const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);
  const level = (rate) => (rate === null ? 'is-none' : rate >= 100 ? 'is-good' : rate >= 70 ? 'is-warn' : 'is-bad');
  const rateOf = (result, target) => (result === null || !target ? null : Math.round((result / target) * 1000) / 10);
  const request = async (url, options = {}) => {
    const response = await fetch(url, { cache: 'no-store', headers: { 'Content-Type': 'application/json' }, ...options });
    const body = await response.text();
    if (!response.ok) throw new Error(body || 'Có lỗi xảy ra, vui lòng thử lại.');
    return body ? JSON.parse(body) : {};
  };

  let data = null;
  let draft = null; // bảng đang chỉnh (null = đang xem)
  let saving = false;
  let sheet = ''; // trang đang mở ("" = Tổng)

  const usersById = () => new Map((data?.users || []).map((user) => [user.id, user]));
  const monthLabel = (month) => `Tháng ${Number(month.slice(5))}/${month.slice(0, 4)}`;
  const avatar = (user) => `<span class="mv-avatar">${user?.picture ? `<img src="${escape(user.picture)}" alt="" referrerpolicy="no-referrer" />` : escape((user?.name || '?').charAt(0).toUpperCase())}</span>`;
  const blankGoal = () => ({ id: newId(), code: '', name: '', target: null, weeks: data.weeks.map(() => ({ target: null })), actions: [blankAction()] });
  const blankAction = () => ({ id: newId(), strategy: '', action: '', ownerId: '', partner: '', target: null });
  const blankBoard = () => ({ title: '', sections: ['Tài chính', 'Sản phẩm', 'Khách hàng', 'Thương hiệu', 'Hệ thống', 'Đội ngũ'].map((name) => ({ id: newId(), name, goals: [] })) });

  // Kết quả tuần / tháng của một mục tiêu (từ báo cáo đã nộp).
  function goalResults(goal) {
    const saved = data.results?.[goal.id];
    // Ô kết quả quản lý tự nhập được ưu tiên; để trống thì lấy tự động từ báo cáo tuần.
    const weeks = data.weeks.map((_, index) => {
      const auto = saved?.weeks?.[index] || { result: null, by: [] };
      const manual = toNumber(goal.weeks?.[index]?.result);
      return { ...auto, auto: auto.result, manual: manual !== null, result: manual ?? auto.result };
    });
    const reported = weeks.filter((week) => week.result !== null);
    const auto = reported.length ? reported.reduce((sum, week) => sum + week.result, 0) : null;
    const manual = toNumber(goal.result);
    return { weeks, month: manual ?? auto, autoMonth: auto, manualMonth: manual !== null };
  }

  function render() {
    const editing = Boolean(draft);
    const board = draft || data.board;
    const canEdit = data.canEdit;
    root.innerHTML = `
      <div class="mv-head">
        <div>
          <span class="mv-eyebrow">${data.sheet ? 'BẢNG MVGSM · PHÒNG BAN' : 'MVGSM'}</span>
          <h1>${data.sheet ? escape((data.departments || []).find((item) => item.id === currentSheet().departmentId)?.name || 'Bảng MVGSM') : 'Bảng MVGSM tổng'}</h1>
          ${editing ? `<input class="mv-title-input" type="text" maxlength="160" placeholder="Tên bảng, VD: Mục tiêu chi nhánh Thời trang – ${monthLabel(data.month)}" value="${escape(draft.title)}" data-field="title" />` : `<p>${escape(board?.title || monthLabel(data.month))}</p>`}
        </div>
        <div class="mv-actions">
          <label class="mv-month">Tháng<input type="month" value="${data.month}" data-month ${editing ? 'disabled' : ''} /></label>
          ${canEdit && board ? (editing
            ? `<button type="button" class="mv-btn is-ghost" data-cancel>Hủy</button><button type="button" class="mv-btn is-primary" data-save ${saving ? 'disabled' : ''}>${saving ? 'Đang lưu…' : '💾 Lưu bảng'}</button>`
            : '<button type="button" class="mv-btn is-primary" data-edit>✎ Chỉnh sửa</button>') : ''}
        </div>
      </div>
      ${board ? `
        <div class="mv-sheet-wrap"><table class="mv-sheet${editing ? ' is-editing' : ''}">${head()}${board.sections.map((section, index) => sectionRows(section, index, editing)).join('')}</table></div>
        ${editing ? `<div class="mv-edit-foot"><button type="button" class="mv-btn is-soft" data-add-section>＋ Thêm nhóm mục tiêu</button>${data.board && !data.sheet ? '<button type="button" class="mv-btn is-danger" data-delete-board>Xóa bảng tháng này</button>' : ''}</div>` : ''}`
        : emptyState()}
      ${sheetTabs(editing)}`;
    bind();
    bindSheets(editing);
  }

  const currentSheet = () => data.sheets.find((item) => item.id === data.sheet) || { id: '', name: 'Tổng' };

  // Thanh trang dưới cùng (như Google Sheets): Tổng + một trang cho mỗi phòng ban.
  function sheetTabs(editing) {
    return `<nav class="mv-tabs" aria-label="Các trang Bảng MVGSM">
      ${data.canEdit && !editing ? '<button type="button" class="mv-tab-add" data-sheet-add title="Thêm trang theo phòng ban">＋</button>' : ''}
      <div class="mv-tab-list">${data.sheets.map((item) => `<button type="button" class="mv-tab${item.id === data.sheet ? ' is-active' : ''}" data-sheet="${escape(item.id)}" ${editing && item.id !== data.sheet ? 'disabled title="Lưu hoặc hủy chỉnh sửa trước khi đổi trang"' : ''}>${item.id ? '' : '<span aria-hidden="true">▦</span>'}${escape(item.name)}${item.id === data.sheet && item.id && data.canEdit && !editing ? '<span class="mv-tab-menu" data-sheet-menu title="Đổi tên / xóa trang" role="button" aria-label="Đổi tên hoặc xóa trang">▾</span>' : ''}</button>`).join('')}</div>
    </nav>`;
  }

  // Hộp thoại tạo / đổi tên trang: chọn phòng ban (tên trang tự điền) hoặc tự gõ tên.
  function sheetDialog({ title, name = '', departmentId = '', canDelete = false }) {
    return new Promise((resolve) => {
      const dialog = document.createElement('div');
      dialog.className = 'mv-modal';
      dialog.innerHTML = `<form class="mv-modal-card" role="dialog" aria-modal="true">
        <h2>${title}</h2>
        <label>Phòng ban<select name="departmentId"><option value="">— Không gắn phòng ban —</option>${(data.departments || []).map((item) => `<option value="${escape(item.id)}" ${item.id === departmentId ? 'selected' : ''}>${escape(item.name)}</option>`).join('')}</select></label>
        <label>Tên trang<input name="name" maxlength="60" required value="${escape(name)}" placeholder="VD: Phòng Kinh doanh" /></label>
        <div class="mv-modal-actions">${canDelete ? '<button type="button" class="mv-btn is-danger" data-remove>Xóa trang</button>' : '<span></span>'}<span><button type="button" class="mv-btn is-ghost" data-close>Hủy</button><button type="submit" class="mv-btn is-primary">Lưu</button></span></div>
      </form>`;
      document.body.append(dialog);
      const form = dialog.querySelector('form');
      const done = (value) => { dialog.remove(); resolve(value); };
      form.departmentId.addEventListener('change', () => {
        const picked = (data.departments || []).find((item) => item.id === form.departmentId.value);
        if (picked) form.name.value = picked.name;
      });
      dialog.addEventListener('click', (event) => { if (event.target === dialog || event.target.closest('[data-close]')) done(null); });
      form.querySelector('[data-remove]')?.addEventListener('click', () => done({ remove: true }));
      form.addEventListener('submit', (event) => { event.preventDefault(); done({ name: form.name.value.trim(), departmentId: form.departmentId.value }); });
      form.name.focus();
    });
  }

  function bindSheets(editing) {
    root.querySelectorAll('[data-sheet]').forEach((button) => button.addEventListener('click', (event) => {
      if (event.target.closest('[data-sheet-menu]') || editing || button.dataset.sheet === data.sheet) return;
      load(data.month, button.dataset.sheet);
    }));
    root.querySelector('[data-sheet-add]')?.addEventListener('click', async () => {
      const picked = await sheetDialog({ title: 'Thêm trang Bảng MVGSM' });
      if (!picked?.name) return;
      const id = newId().replace(/[^\w-]/g, '').slice(0, 12);
      try {
        await request(`/api/mvgsm?month=${data.month}&sheet=${id}`, { method: 'PUT', body: JSON.stringify({ board: { ...blankBoard(), title: picked.name }, sheetName: picked.name, departmentId: picked.departmentId }) });
        await load(data.month, id);
        draft = structuredClone(data.board);
        render();
      } catch (error) {
        alert(error.message);
      }
    });
    root.querySelector('[data-sheet-menu]')?.addEventListener('click', async () => {
      const current = currentSheet();
      const picked = await sheetDialog({ title: 'Trang Bảng MVGSM', name: current.name, departmentId: current.departmentId, canDelete: true });
      if (!picked) return;
      try {
        if (picked.remove) {
          if (!confirm(`Xóa trang "${current.name}" của ${monthLabel(data.month)}? Việc giao trong trang này sẽ ngừng giao cho nhân viên.`)) return;
          await request(`/api/mvgsm?month=${data.month}&sheet=${current.id}`, { method: 'DELETE' });
          await load(data.month, '');
        } else if (picked.name) {
          await request(`/api/mvgsm?month=${data.month}&sheet=${current.id}`, { method: 'PUT', body: JSON.stringify({ sheetName: picked.name, departmentId: picked.departmentId }) });
          await load(data.month, current.id);
        }
      } catch (error) {
        alert(error.message);
      }
    });
  }

  function emptyState() {
    const previous = [...data.months].reverse().find((month) => month < data.month);
    return `<div class="mv-empty"><span aria-hidden="true">🗂️</span><b>Chưa có Bảng MVGSM ${monthLabel(data.month)}</b>
      ${data.canEdit ? `<small>Tạo khung mục tiêu cho tháng này. Người phụ trách sẽ tự nhận báo cáo tuần để nhập kết quả.</small>
        <div class="mv-empty-actions"><button type="button" class="mv-btn is-primary" data-create>＋ Tạo bảng trống</button>${previous ? `<button type="button" class="mv-btn is-soft" data-copy="${previous}">⧉ Sao chép khung ${monthLabel(previous)}</button>` : ''}</div>`
        : '<small>Quản lý chưa lập bảng mục tiêu cho tháng này.</small>'}</div>`;
  }

  function head() {
    const weeks = data.weeks;
    return `<thead>
      <tr>
        <th rowspan="2" class="mv-col-code">Mục tiêu</th>
        <th rowspan="2" class="mv-col-goal">Nội dung mục tiêu</th>
        <th rowspan="2" class="mv-col-text">Chiến lược tháng</th>
        <th rowspan="2" class="mv-col-text">Hành động cụ thể<small>việc đếm được, đơn vị trong ngoặc</small></th>
        <th rowspan="2" class="mv-col-person">Người phụ trách</th>
        <th rowspan="2" class="mv-col-num is-action">Mục tiêu hành động</th>
        <th rowspan="2" class="mv-col-num is-action">Kết quả hành động</th>
        <th rowspan="2" class="mv-col-person">Người phối hợp</th>
        <th rowspan="2" class="mv-col-num is-month">Mục tiêu tháng</th>
        <th rowspan="2" class="mv-col-num is-month">Kết quả tháng</th>
        <th rowspan="2" class="mv-col-rate is-month">TLHT</th>
        ${weeks.map((week) => `<th colspan="2" class="mv-week-head">${escape(week.label)}</th>`).join('')}
      </tr>
      <tr>${weeks.map(() => '<th class="mv-col-num is-week">Mục tiêu</th><th class="mv-col-num is-week">Kết quả</th>').join('')}</tr>
    </thead>`;
  }

  function sectionRows(section, sIndex, editing) {
    const span = 11 + data.weeks.length * 2;
    const header = `<tbody><tr class="mv-section"><td colspan="${span}"><div class="mv-section-inner"><b>${roman(sIndex)}</b>${editing
      ? `<input type="text" maxlength="120" value="${escape(section.name)}" data-section-name="${sIndex}" aria-label="Tên nhóm mục tiêu" /><button type="button" class="mv-mini" data-add-goal="${sIndex}">＋ Mục tiêu</button><button type="button" class="mv-mini is-danger" data-remove-section="${sIndex}" title="Xóa nhóm">✕</button>`
      : `<span>${escape(section.name)}</span>`}</div></td></tr>`;
    if (!section.goals.length) return `${header}<tr class="mv-empty-row"><td colspan="${span}">${editing ? 'Chưa có mục tiêu — bấm “＋ Mục tiêu”.' : 'Chưa có mục tiêu.'}</td></tr></tbody>`;
    // Mã nhóm giống nhau liền kề (VD "Khách Ngôi Sao") gộp một ô khi xem.
    const codeSpans = section.goals.map(() => 0);
    if (!editing) {
      section.goals.forEach((goal, index) => {
        const rows = Math.max(1, goal.actions.length);
        const previous = section.goals[index - 1];
        const merge = previous && goal.code && !/^\d/.test(goal.code) && previous.code === goal.code;
        if (merge) {
          let head = index - 1;
          while (codeSpans[head] === -1) head -= 1;
          codeSpans[head] += rows;
          codeSpans[index] = -1;
        } else codeSpans[index] = rows;
      });
    }
    return `${header}${section.goals.map((goal, gIndex) => goalRows(goal, sIndex, gIndex, editing, editing ? Math.max(1, goal.actions.length) : codeSpans[gIndex])).join('')}</tbody>`;
  }

  function goalRows(goal, sIndex, gIndex, editing, codeSpan) {
    const rows = Math.max(1, goal.actions.length);
    const people = usersById();
    const { weeks, month, autoMonth } = goalResults(goal);
    const target = toNumber(goal.target);
    const rate = rateOf(month, target);
    const path = `${sIndex}.${gIndex}`;
    const numberInput = (value, field, label, auto = null) => `<input class="mv-num-input${field === 'result' || field.startsWith('wres-') ? ' is-result-input' : ''}" type="text" inputmode="decimal" value="${escape(fmt(value))}" data-goal-field="${field}" data-goal="${path}" aria-label="${label}"${auto === null ? '' : ` placeholder="${auto === '' ? 'Tự động' : `Tự động: ${escape(fmt(auto))}`}"`} />`;
    const weekCells = data.weeks.map((week, index) => {
      const weekTarget = toNumber(goal.weeks?.[index]?.target);
      const cell = weeks[index];
      const weekRate = rateOf(cell.result, weekTarget);
      const tip = cell.by.length ? cell.by.map((entry) => `${entry.name}: ${fmt(entry.value)}${entry.late ? ' (trễ)' : ''}${entry.note ? ` – ${entry.note}` : ''}`).join('\n') : 'Chưa có báo cáo';
      return `<td class="mv-num is-week" rowspan="${rows}">${editing ? numberInput(goal.weeks?.[index]?.target, `week-${index}`, `Mục tiêu ${week.label}`) : escape(fmt(weekTarget))}</td>
        <td class="mv-num is-week is-result ${editing || cell.result === null ? '' : level(weekRate)}" rowspan="${rows}" title="${escape(cell.manual ? `Quản lý tự nhập${cell.auto === null ? '' : ` (báo cáo: ${fmt(cell.auto)})`}` : tip)}">${editing ? numberInput(goal.weeks?.[index]?.result, `wres-${index}`, `Kết quả ${week.label}`, cell.auto ?? '') : cell.result === null ? '<span class="mv-dash">—</span>' : escape(fmt(cell.result))}</td>`;
    }).join('');
    const goalCells = `
      ${codeSpan > 0 ? `<td class="mv-code" rowspan="${codeSpan}">${editing ? `<input type="text" maxlength="40" value="${escape(goal.code)}" data-goal-field="code" data-goal="${path}" aria-label="Mã mục tiêu" placeholder="1.1" />` : escape(goal.code)}</td>` : ''}
      <td class="mv-goal" rowspan="${rows}">${editing
        ? `<textarea rows="2" maxlength="400" data-goal-field="name" data-goal="${path}" placeholder="Nội dung mục tiêu">${escape(goal.name)}</textarea><div class="mv-goal-tools"><button type="button" class="mv-mini" data-add-action="${path}">＋ Hành động</button><button type="button" class="mv-mini is-danger" data-remove-goal="${path}">Xóa mục tiêu</button></div>`
        : `<span class="mv-pre">${escape(goal.name)}</span>`}</td>`;
    const tailCells = `
      <td class="mv-num is-month is-strong" rowspan="${rows}">${editing ? numberInput(goal.target, 'target', 'Mục tiêu tháng') : escape(fmt(target))}</td>
      <td class="mv-num is-month is-result" rowspan="${rows}">${editing ? numberInput(goal.result, 'result', 'Kết quả tháng', autoMonth ?? '') : month === null ? '<span class="mv-dash">—</span>' : escape(fmt(month))}</td>
      <td class="mv-rate is-month" rowspan="${rows}">${rate === null ? '<span class="mv-dash">—</span>' : `<span class="mv-rate-badge ${level(rate)}">${rate.toLocaleString('vi-VN')}%</span>`}</td>
      ${weekCells}`;
    const actions = goal.actions.length ? goal.actions : [null];
    return actions.map((action, aIndex) => {
      const aPath = `${path}.${aIndex}`;
      const owner = action ? people.get(action.ownerId) : null;
      const actionCells = !action
        ? `<td colspan="6" class="mv-no-action">${editing ? `<button type="button" class="mv-mini" data-add-action="${path}">＋ Thêm hành động</button>` : '<span class="mv-dash">Chưa có hành động</span>'}</td>`
        : editing
          ? `<td class="mv-text"><textarea rows="2" maxlength="600" data-action-field="strategy" data-action="${aPath}" placeholder="Chiến lược">${escape(action.strategy)}</textarea></td>
             <td class="mv-text"><textarea rows="2" maxlength="600" data-action-field="action" data-action="${aPath}" placeholder="VD: Danh sách mã sản phẩm làm video (mã)">${escape(action.action)}</textarea></td>
             <td class="mv-person"><select data-action-field="ownerId" data-action="${aPath}" aria-label="Người phụ trách"><option value="">— Chọn —</option>${data.users.map((user) => `<option value="${escape(user.id)}" ${user.id === action.ownerId ? 'selected' : ''}>${escape(user.name)}</option>`).join('')}</select></td>
             <td class="mv-num is-action"><input class="mv-num-input" type="text" inputmode="decimal" value="${escape(fmt(action.target))}" data-action-field="target" data-action="${aPath}" aria-label="Mục tiêu hành động" /></td>
             ${actionResultCell(action)}
             <td class="mv-person"><div class="mv-partner"><input type="text" maxlength="160" list="mv-people" value="${escape(action.partner)}" data-action-field="partner" data-action="${aPath}" placeholder="Người phối hợp" /><button type="button" class="mv-mini is-danger" data-remove-action="${aPath}" title="Xóa hành động">✕</button></div></td>`
          : `<td class="mv-text"><span class="mv-pre">${escape(action.strategy)}</span></td>
             <td class="mv-text"><span class="mv-pre">${escape(action.action)}</span></td>
             <td class="mv-person">${owner ? `<span class="mv-who">${avatar(owner)}${escape(owner.name)}</span>` : '<span class="mv-dash">—</span>'}</td>
             <td class="mv-num is-action is-strong">${toNumber(action.target) === null ? '<span class="mv-dash">—</span>' : escape(fmt(action.target))}</td>
             ${actionResultCell(action)}
             <td class="mv-person">${escape(action.partner)}</td>`;
      return `<tr class="mv-row${aIndex === 0 ? ' is-goal-start' : ''}">${aIndex === 0 ? goalCells : ''}${actionCells}${aIndex === 0 ? tailCells : ''}</tr>`;
    }).join('');
  }

  // Kết quả hành động: số "Đã đạt" người phụ trách nhập trên Bảng công việc.
  function actionResultCell(action) {
    const result = data.actionResults?.[action.id];
    if (result === undefined || result === null) return '<td class="mv-num is-action is-result"><span class="mv-dash">—</span></td>';
    const target = toNumber(action.target);
    const rate = target ? Math.round((result / target) * 1000) / 10 : null;
    return `<td class="mv-num is-action is-result${rate === null ? '' : ` ${level(rate)}`}" title="${rate === null ? 'Số đã đạt trên Bảng công việc' : `Đạt ${rate.toLocaleString('vi-VN')}% mục tiêu`}">${escape(fmt(result))}</td>`;
  }

  const at = (path) => {
    const [s, g, a] = path.split('.').map(Number);
    const section = draft.sections[s];
    const goal = section?.goals[g];
    return { section, goal, action: a === undefined ? null : goal?.actions[a], s, g, a };
  };

  function bind() {
    root.querySelector('[data-month]')?.addEventListener('change', (event) => event.target.value && load(event.target.value));
    root.querySelector('[data-edit]')?.addEventListener('click', () => { draft = structuredClone(data.board); render(); });
    root.querySelector('[data-cancel]')?.addEventListener('click', () => { if (confirm('Bỏ các thay đổi chưa lưu?')) { draft = null; render(); } });
    root.querySelector('[data-save]')?.addEventListener('click', save);
    root.querySelector('[data-create]')?.addEventListener('click', () => { draft = blankBoard(); render(); });
    root.querySelector('[data-copy]')?.addEventListener('click', async (event) => {
      const previous = await request(`/api/mvgsm?month=${event.currentTarget.dataset.copy}`);
      const copy = structuredClone(previous.board);
      copy.title = '';
      copy.sections.forEach((section) => {
        section.id = newId();
        section.goals.forEach((goal) => {
          goal.id = newId();
          goal.weeks = data.weeks.map((_, index) => ({ target: goal.weeks?.[index]?.target ?? null }));
          goal.actions.forEach((action) => { action.id = newId(); });
        });
      });
      delete copy.updatedAt;
      delete copy.updatedBy;
      draft = copy;
      render();
    });
    root.querySelector('[data-delete-board]')?.addEventListener('click', async () => {
      if (!confirm(`Xóa Bảng MVGSM ${monthLabel(data.month)}? Báo cáo tuần MVGSM của tháng này cũng ngừng giao cho nhân viên (báo cáo đã nộp vẫn được giữ).`)) return;
      await request(`/api/mvgsm?month=${data.month}`, { method: 'DELETE' }).catch((error) => alert(error.message));
      draft = null;
      load(data.month);
    });
    if (!draft) return;
    root.querySelector('[data-field="title"]')?.addEventListener('input', (event) => { draft.title = event.target.value; });
    root.querySelectorAll('[data-section-name]').forEach((input) => input.addEventListener('input', () => { draft.sections[Number(input.dataset.sectionName)].name = input.value; }));
    root.querySelectorAll('[data-goal-field]').forEach((input) => input.addEventListener(input.tagName === 'SELECT' ? 'change' : 'input', () => {
      const { goal } = at(input.dataset.goal);
      const field = input.dataset.goalField;
      if (field.startsWith('week-')) goal.weeks[Number(field.slice(5))] = { ...goal.weeks[Number(field.slice(5))], target: input.value };
      else if (field.startsWith('wres-')) goal.weeks[Number(field.slice(5))] = { ...goal.weeks[Number(field.slice(5))], result: input.value };
      else goal[field] = input.value;
      // Điền mục tiêu tháng → tự chia đều cho các tuần (phần dư dồn vào tuần cuối để tổng khớp).
      if (field === 'target') {
        const total = toNumber(input.value);
        const count = data.weeks.length;
        const shares = total === null ? data.weeks.map(() => null) : (() => {
          const whole = Number.isInteger(total);
          const base = whole ? Math.floor(total / count) : Math.round((total / count) * 100) / 100;
          return data.weeks.map((_, index) => (index === count - 1 ? Math.round((total - base * (count - 1)) * 100) / 100 : base));
        })();
        shares.forEach((share, index) => {
          goal.weeks[index] = { ...goal.weeks[index], target: share };
          const cell = root.querySelector(`[data-goal="${input.dataset.goal}"][data-goal-field="week-${index}"]`);
          if (cell) cell.value = share === null ? '' : fmt(share);
        });
      }
    }));
    root.querySelectorAll('.mv-num-input').forEach((input) => input.addEventListener('blur', () => { if (toNumber(input.value) !== null) input.value = fmt(input.value); }));
    // Ô chữ tự cao theo nội dung để thấy hết, không phải cuộn trong ô.
    const grow = (area) => { area.style.height = 'auto'; area.style.height = `${area.scrollHeight + 2}px`; };
    root.querySelectorAll('.mv-sheet.is-editing textarea').forEach((area) => { grow(area); area.addEventListener('input', () => grow(area)); });
    root.querySelectorAll('[data-action-field]').forEach((input) => input.addEventListener(input.tagName === 'SELECT' ? 'change' : 'input', () => { at(input.dataset.action).action[input.dataset.actionField] = input.value; }));
    const redraw = (fn) => (event) => { fn(event.currentTarget); render(); };
    root.querySelector('[data-add-section]')?.addEventListener('click', redraw(() => draft.sections.push({ id: newId(), name: 'Nhóm mục tiêu mới', goals: [] })));
    root.querySelectorAll('[data-add-goal]').forEach((button) => button.addEventListener('click', redraw((el) => draft.sections[Number(el.dataset.addGoal)].goals.push(blankGoal()))));
    root.querySelectorAll('[data-remove-section]').forEach((button) => button.addEventListener('click', (event) => {
      const section = draft.sections[Number(event.currentTarget.dataset.removeSection)];
      if (section.goals.length && !confirm(`Xóa nhóm "${section.name}" và ${section.goals.length} mục tiêu bên trong?`)) return;
      draft.sections.splice(draft.sections.indexOf(section), 1);
      render();
    }));
    root.querySelectorAll('[data-add-action]').forEach((button) => button.addEventListener('click', redraw((el) => at(el.dataset.addAction).goal.actions.push(blankAction()))));
    root.querySelectorAll('[data-remove-goal]').forEach((button) => button.addEventListener('click', (event) => {
      const { section, g, goal } = at(event.currentTarget.dataset.removeGoal);
      if ((goal.name || goal.actions.some((action) => action.strategy || action.action)) && !confirm('Xóa mục tiêu này?')) return;
      section.goals.splice(g, 1);
      render();
    }));
    root.querySelectorAll('[data-remove-action]').forEach((button) => button.addEventListener('click', redraw((el) => { const { goal, a } = at(el.dataset.removeAction); goal.actions.splice(a, 1); })));
  }

  async function save() {
    const missingOwner = draft.sections.some((section) => section.goals.some((goal) => goal.actions.length && !goal.actions.some((action) => action.ownerId)));
    if (missingOwner && !confirm('Có mục tiêu chưa chọn Người phụ trách nên sẽ không ai nhận báo cáo tuần để nhập kết quả. Vẫn lưu?')) return;
    saving = true;
    render();
    try {
      const saved = await request(`/api/mvgsm?month=${data.month}${data.sheet ? `&sheet=${data.sheet}` : ''}`, { method: 'PUT', body: JSON.stringify({ board: draft }) });
      if (saved.sheets) data.sheets = saved.sheets;
      Object.assign(data, { board: saved.board, results: saved.results, submitted: saved.submitted, months: saved.months, sheets: saved.sheets });
      draft = null;
    } catch (error) {
      alert(error.message);
    }
    saving = false;
    render();
  }

  async function load(month, sheetId = sheet) {
    root.innerHTML = '<p class="mv-loading">Đang tải…</p>';
    try {
      const query = new URLSearchParams();
      if (month) query.set('month', month);
      if (sheetId) query.set('sheet', sheetId);
      data = await request(`/api/mvgsm?${query}`);
      draft = null;
      sheet = data.sheet || '';
      const url = new URL(location.href);
      url.searchParams.set('month', data.month);
      if (sheet) url.searchParams.set('sheet', sheet); else url.searchParams.delete('sheet');
      history.replaceState(null, '', url);
      render();
    } catch (error) {
      root.innerHTML = `<p class="mv-loading">${escape(error.message)}</p>`;
    }
  }

  window.addEventListener('beforeunload', (event) => { if (draft) { event.preventDefault(); event.returnValue = ''; } });
  document.body.insertAdjacentHTML('beforeend', '<datalist id="mv-people"></datalist>');
  const fillPeople = () => { document.getElementById('mv-people').innerHTML = (data?.users || []).map((user) => `<option value="${escape(user.name)}"></option>`).join(''); };
  const params = new URLSearchParams(location.search);
  sheet = params.get('sheet') || '';
  load(/^\d{4}-\d{2}$/.test(params.get('month') || '') ? params.get('month') : '', sheet).then(fillPeople);
})();
