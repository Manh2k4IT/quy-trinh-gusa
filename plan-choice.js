// "Kế hoạch của tôi" on the weekly plan page (proposals.html?type=schedule-change): each member of a plan
// picks, once, the day in the plan's week they leave early or come in late, and the time. The choice is final.
(() => {
  if (new URLSearchParams(location.search).get('type') !== 'schedule-change') return;
  const cards = document.querySelector('.proposal-cards');
  if (!cards) return;
  const section = document.createElement('section');
  section.className = 'plan-assignments';
  section.id = 'plan-assignments';
  section.innerHTML = '<header><h2>Kế hoạch của tôi</h2><p>Các kế hoạch có bạn tham gia. Chọn 1 ngày về sớm hoặc đi trễ trong 7 ngày kể từ ngày thực hiện. Hạn chọn: đến hết ngày thực hiện. Khi mọi người chọn xong (hoặc hết hạn), kế hoạch mới được gửi đi duyệt. <strong>Đã chọn thì không đổi được.</strong></p></header><div class="plan-assignment-filter" role="search"><label>Từ ngày<input type="date" data-plan-filter="from" /></label><label>Đến ngày<input type="date" data-plan-filter="to" /></label><button type="button" data-plan-filter-clear hidden>Xóa lọc</button><span data-plan-filter-count></span></div><div class="plan-assignment-list" data-plan-assignment-list><p class="plan-assignment-empty">Đang tải...</p></div>';
  cards.after(section);
  const list = section.querySelector('[data-plan-assignment-list]');
  const filterFrom = section.querySelector('[data-plan-filter="from"]');
  const filterTo = section.querySelector('[data-plan-filter="to"]');
  const filterClear = section.querySelector('[data-plan-filter-clear]');
  const filterCount = section.querySelector('[data-plan-filter-count]');
  let allAssignments = [];
  // A plan matches when its week (plan date to 6 days after) overlaps the chosen range.
  function showFiltered() {
    const from = filterFrom.value;
    const to = filterTo.value;
    filterClear.hidden = !from && !to;
    if (!allAssignments.length) return;
    const shown = allAssignments.filter((item) => (!from || item.weekEnd >= from) && (!to || item.date <= to));
    filterCount.textContent = from || to ? `${shown.length}/${allAssignments.length} kế hoạch` : '';
    if (!shown.length) {
      list.innerHTML = '<p class="plan-assignment-empty">Không có kế hoạch nào trong khoảng ngày này.</p>';
      return;
    }
    list.replaceChildren(...shown.map(render));
  }
  filterFrom.addEventListener('change', () => { filterTo.min = filterFrom.value; showFiltered(); });
  filterTo.addEventListener('change', () => { filterFrom.max = filterTo.value; showFiltered(); });
  filterClear.addEventListener('click', () => {
    filterFrom.value = '';
    filterTo.value = '';
    filterFrom.max = '';
    filterTo.min = '';
    showFiltered();
  });
  const escapeText = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const day = (value) => (/^\d{4}-\d{2}-\d{2}$/.test(value || '') ? value.split('-').reverse().join('/') : value || '');
  const weekday = (value) => new Date(`${value}T00:00:00`).toLocaleDateString('vi-VN', { weekday: 'long' });
  const defaultTimes = { 'early-leave': '16:00', late: '10:00' };

  function choiceText(choice, assignment) {
    return choice.adjustment === 'late'
      ? `Đi trễ – vào làm từ ${choice.time} ${weekday(choice.date)} ${day(choice.date)} (làm từ ${choice.time} đến ${assignment.workEnd})`
      : `Về sớm – về từ ${choice.time} ${weekday(choice.date)} ${day(choice.date)} (làm từ ${assignment.workStart} đến ${choice.time})`;
  }

  function dayOptions(assignment) {
    const options = [];
    const current = new Date(`${assignment.date}T00:00:00Z`);
    while (current.toISOString().slice(0, 10) <= assignment.weekEnd) {
      const value = current.toISOString().slice(0, 10);
      options.push(`<option value="${value}">${escapeText(weekday(value))} ${day(value)}</option>`);
      current.setUTCDate(current.getUTCDate() + 1);
    }
    return options.join('');
  }

  function membersHtml(assignment) {
    const members = [...(assignment.members || [])].sort((a, b) => Number(!a.adjustment) - Number(!b.adjustment) || (a.date || '').localeCompare(b.date || '') || a.name.localeCompare(b.name, 'vi'));
    if (!members.length) return '';
    const chosen = members.filter((member) => member.adjustment).length;
    const rows = members.map((member) => {
      const text = !member.adjustment ? 'Chưa chọn'
        : member.adjustment === 'late' ? `Đi trễ – vào từ ${member.time} ${weekday(member.date)} ${day(member.date)}`
        : `Về sớm – về từ ${member.time} ${weekday(member.date)} ${day(member.date)}`;
      const kind = !member.adjustment ? 'is-pending' : member.adjustment === 'late' ? 'is-late' : 'is-early';
      return `<li class="${kind}"><span>${escapeText(member.name)}${member.self ? ' <em>(bạn)</em>' : ''}</span><span>${escapeText(text)}</span></li>`;
    }).join('');
    return `<details class="plan-assignment-members" open><summary>Lịch của các thành viên (${chosen}/${members.length} đã chọn)</summary><ul>${rows}</ul></details>`;
  }

  function render(assignment) {
    const card = document.createElement('article');
    card.className = 'plan-assignment';
    card.dataset.planId = assignment.id;
    const info = `<div class="plan-assignment-head"><strong>${escapeText(assignment.subject || 'Kế hoạch')}</strong><span>${escapeText(assignment.department)} · ${escapeText(assignment.proposerName)}</span></div>
      <p class="plan-assignment-meta">Tuần ${day(assignment.date)} – ${day(assignment.weekEnd)} · ${escapeText(assignment.timeFrom)}–${escapeText(assignment.timeTo)} · ${escapeText(assignment.location)}</p>
      ${assignment.choice ? '' : `<p class="plan-assignment-deadline">Hạn chọn: đến hết ${escapeText(weekday(assignment.choiceDeadline))} ${day(assignment.choiceDeadline)}</p>`}`;
    if (assignment.choice) {
      card.innerHTML = `${info}<p class="plan-assignment-locked"><span aria-hidden="true">🔒</span> Đã chọn: ${escapeText(choiceText(assignment.choice, assignment))}</p>${membersHtml(assignment)}`;
      return card;
    }
    if (!assignment.choiceOpen) {
      card.innerHTML = `${info}<p class="plan-assignment-expired">Đã hết hạn chọn. Bạn không chọn ngày về sớm/đi trễ cho kế hoạch này.</p>${membersHtml(assignment)}`;
      return card;
    }
    card.innerHTML = `${info}<form class="plan-assignment-form">
        <label>Đề xuất<select name="adjustment"><option value="early-leave">Về sớm</option><option value="late">Đi trễ</option></select></label>
        <label>Ngày<select name="date" required>${dayOptions(assignment)}</select></label>
        <label><span data-time-label>Về từ lúc</span><input name="time" type="time" required value="${defaultTimes['early-leave']}" /></label>
        <button type="submit">Xác nhận</button>
      </form>
      <p class="plan-assignment-status" role="status">Kiểm tra kỹ trước khi xác nhận: sau khi xác nhận sẽ không đổi được.</p>${membersHtml(assignment)}`;
    const formElement = card.querySelector('form');
    const status = card.querySelector('.plan-assignment-status');
    formElement.elements.adjustment.addEventListener('change', () => {
      const value = formElement.elements.adjustment.value;
      const previous = value === 'late' ? 'early-leave' : 'late';
      if (formElement.elements.time.value === defaultTimes[previous]) formElement.elements.time.value = defaultTimes[value];
      card.querySelector('[data-time-label]').textContent = value === 'late' ? 'Vào làm từ lúc' : 'Về từ lúc';
    });
    formElement.addEventListener('submit', async (event) => {
      event.preventDefault();
      const button = formElement.querySelector('button');
      button.disabled = true;
      status.textContent = 'Đang lưu...';
      try {
        const response = await fetch(`/api/proposals/${encodeURIComponent(assignment.id)}/plan-choice`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(Object.fromEntries(new FormData(formElement))),
        });
        if (!response.ok) throw new Error(await response.text() || 'Không lưu được lựa chọn.');
        const updated = (await response.json()).assignment;
        allAssignments = allAssignments.map((item) => (item.id === updated.id ? updated : item));
        card.replaceWith(render(updated));
      } catch (error) {
        status.textContent = error.message;
        button.disabled = false;
      }
    });
    return card;
  }

  async function load() {
    try {
      const response = await fetch('/api/plan-assignments', { credentials: 'same-origin' });
      if (!response.ok) throw new Error();
      const { assignments } = await response.json();
      if (!assignments.length) {
        list.innerHTML = '<p class="plan-assignment-empty">Bạn chưa có trong kế hoạch nào.</p>';
        return;
      }
      // Plans still waiting for this member's choice come first.
      const rank = (item) => (item.choice ? 1 : item.choiceOpen ? 0 : 2);
      assignments.sort((a, b) => rank(a) - rank(b) || b.date.localeCompare(a.date));
      allAssignments = assignments;
      showFiltered();
      if (location.hash === '#plan-assignments') section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch {
      list.innerHTML = '<p class="plan-assignment-empty">Không tải được danh sách kế hoạch.</p>';
    }
  }
  load();
})();
