// "Kế hoạch của tôi" on the weekly plan page (proposals.html?type=schedule-change): each member of a plan
// picks, once, the day in the plan's week they leave early or come in late, and the time. The choice is final.
(() => {
  if (new URLSearchParams(location.search).get('type') !== 'schedule-change') return;
  const cards = document.querySelector('.proposal-cards');
  if (!cards) return;
  document.body.classList.add('is-plan-page');
  // The page's actions sit in the page heading instead of a half-width card above the list.
  const pageHeading = document.querySelector('.profile-page-heading');
  const planHero = cards.querySelector('.proposal-hero.is-schedule');
  if (pageHeading && planHero) {
    const actions = planHero.querySelector('.proposal-card-actions');
    const guidance = planHero.querySelector('.proposal-category-guidance');
    if (guidance) {
      guidance.classList.add('plan-page-guidance');
      pageHeading.firstElementChild?.append(guidance);
    }
    if (actions) {
      actions.classList.add('plan-page-actions');
      pageHeading.append(actions);
    }
    cards.hidden = true;
  }
  const section = document.createElement('section');
  section.className = 'plan-assignments';
  section.id = 'plan-assignments';
  section.innerHTML = '<header><h2>Kế hoạch của tôi</h2><p class="plan-assignments-hint">Chọn 1 ngày về sớm hoặc đi trễ trong 7 ngày kể từ ngày thực hiện, hạn đến hết ngày thực hiện. Kế hoạch được gửi duyệt khi mọi người chọn xong hoặc hết hạn. <strong>Đã chọn thì không tự sửa được</strong>; muốn đổi với người khác, bấm “Đổi lịch” để gửi yêu cầu và chờ người đó đồng ý.</p></header><div class="plan-assignments-toolbar" data-plan-toolbar hidden><div class="plan-assignment-tabs" role="group" aria-label="Lọc theo trạng thái"><button type="button" data-plan-tab="all" aria-pressed="true">Tất cả <span></span></button><button type="button" data-plan-tab="pending" aria-pressed="false">Chờ bạn chọn <span></span></button><button type="button" data-plan-tab="chosen" aria-pressed="false">Đã chọn <span></span></button><button type="button" data-plan-tab="expired" aria-pressed="false">Hết hạn <span></span></button></div><div class="plan-assignment-filter" role="search" aria-label="Lọc theo khoảng ngày"><svg class="plan-filter-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /></svg><label><span>Từ</span><input type="date" data-plan-filter="from" aria-label="Từ ngày" /></label><span class="plan-filter-arrow" aria-hidden="true">→</span><label><span>Đến</span><input type="date" data-plan-filter="to" aria-label="Đến ngày" /></label><button type="button" data-plan-filter-clear aria-label="Xóa lọc ngày" title="Xóa lọc" hidden>×</button></div></div><div class="plan-assignment-list" data-plan-assignment-list><p class="plan-assignment-empty">Đang tải...</p></div>';
  cards.after(section);
  const list = section.querySelector('[data-plan-assignment-list]');
  const filterFrom = section.querySelector('[data-plan-filter="from"]');
  const filterTo = section.querySelector('[data-plan-filter="to"]');
  const filterClear = section.querySelector('[data-plan-filter-clear]');
  const toolbar = section.querySelector('[data-plan-toolbar]');
  const tabButtons = [...section.querySelectorAll('[data-plan-tab]')];
  let allAssignments = [];
  let activeTab = 'all';
  const statusOf = (item) => (item.choice ? 'chosen' : item.choiceOpen ? 'pending' : 'expired');
  // A plan matches when its week (plan date to 6 days after) overlaps the chosen range.
  function inRange() {
    const from = filterFrom.value;
    const to = filterTo.value;
    return allAssignments.filter((item) => (!from || item.weekEnd >= from) && (!to || item.date <= to));
  }
  function refreshCounts(items) {
    const counts = { all: items.length, pending: 0, chosen: 0, expired: 0 };
    items.forEach((item) => { counts[statusOf(item)] += 1; });
    tabButtons.forEach((button) => {
      const count = button.querySelector('span');
      count.textContent = counts[button.dataset.planTab];
      count.classList.toggle('is-zero', !counts[button.dataset.planTab]);
    });
  }
  function showFiltered() {
    const ranged = filterFrom.value || filterTo.value;
    filterClear.hidden = !ranged;
    [filterFrom, filterTo].forEach((input) => input.classList.toggle('has-value', Boolean(input.value)));
    filterFrom.closest('.plan-assignment-filter').classList.toggle('is-active', Boolean(ranged));
    if (!allAssignments.length) return;
    const items = inRange();
    refreshCounts(items);
    const shown = activeTab === 'all' ? items : items.filter((item) => statusOf(item) === activeTab);
    if (!shown.length) {
      const message = activeTab !== 'all' ? 'Không có kế hoạch nào ở mục này.' : 'Không có kế hoạch nào trong khoảng ngày này.';
      list.innerHTML = `<p class="plan-assignment-empty">${message}</p>`;
      return;
    }
    list.replaceChildren(...shown.map(render));
  }
  tabButtons.forEach((button) => button.addEventListener('click', () => {
    activeTab = button.dataset.planTab;
    tabButtons.forEach((other) => other.setAttribute('aria-pressed', String(other === button)));
    showFiltered();
  }));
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

  const shortChoice = (choice) => (choice.adjustment === 'late'
    ? `Đi trễ – vào từ ${choice.time} ${weekday(choice.date)} ${day(choice.date)}`
    : `Về sớm – về từ ${choice.time} ${weekday(choice.date)} ${day(choice.date)}`);

  function membersHtml(assignment, open) {
    const members = [...(assignment.members || [])].sort((a, b) => Number(!a.adjustment) - Number(!b.adjustment) || (a.date || '').localeCompare(b.date || '') || a.name.localeCompare(b.name, 'vi'));
    if (!members.length) return '';
    const chosen = members.filter((member) => member.adjustment).length;
    const outgoing = assignment.swaps?.outgoing;
    const waiting = outgoing?.status === 'pending';
    const askedBy = new Set((assignment.swaps?.incoming || []).map((request) => request.fromIndex));
    const rows = members.map((member) => {
      const text = member.adjustment ? shortChoice(member) : 'Chưa chọn';
      const kind = !member.adjustment ? 'is-pending' : member.adjustment === 'late' ? 'is-late' : 'is-early';
      let swap = '';
      if (waiting && outgoing.toIndex === member.index) swap = '<span class="plan-swap-tag">Chờ đồng ý đổi</span>';
      else if (askedBy.has(member.index)) swap = '<span class="plan-swap-tag is-asking">Muốn đổi với bạn</span>';
      else if (member.canSwap && !waiting) swap = `<button type="button" class="plan-swap-button" data-swap-ask="${member.index}">Đổi lịch</button>`;
      const confirm = member.canSwap && !waiting && !askedBy.has(member.index) ? `<div class="plan-swap-confirm" data-swap-confirm="${member.index}" hidden><span>Gửi yêu cầu đổi: bạn nhận <b>${escapeText(shortChoice(member))}</b>, ${escapeText(member.name)} nhận lịch hiện tại của bạn?</span><span><button type="button" data-swap-send="${member.index}">Gửi yêu cầu</button><button type="button" data-swap-close="${member.index}">Thôi</button></span></div>` : '';
      return `<li class="${kind}"><span>${escapeText(member.name)}${member.self ? ' <em>(bạn)</em>' : ''}</span><span class="plan-member-choice"><span>${escapeText(text)}</span>${swap}</span>${confirm}</li>`;
    }).join('');
    return `<details class="plan-assignment-members"${open ? ' open' : ''}><summary>Lịch của các thành viên (${chosen}/${members.length} đã chọn)</summary><ul>${rows}</ul></details>`;
  }

  // Requests to trade days: ones sent to this member (accept / decline) and the one this member sent.
  function swapsHtml(assignment) {
    const { incoming = [], outgoing = null } = assignment.swaps || {};
    const asks = incoming.map((request) => `<div class="plan-swap-incoming" data-swap-request="${escapeText(request.id)}">
        <p><strong>${escapeText(request.fromName)}</strong> muốn đổi lịch với bạn</p>
        <ul><li>Bạn nhận: <b>${escapeText(shortChoice(request.receive))}</b></li><li>${escapeText(request.fromName)} nhận: <b>${escapeText(shortChoice(request.give))}</b></li></ul>
        <div><button type="button" data-swap-accept="${escapeText(request.id)}">Đồng ý đổi</button><button type="button" data-swap-decline="${escapeText(request.id)}">Từ chối</button></div>
      </div>`).join('');
    let sent = '';
    if (outgoing?.status === 'pending') sent = `<p class="plan-swap-outgoing"><span>Đã gửi yêu cầu đổi lịch cho <strong>${escapeText(outgoing.toName)}</strong>, đang chờ đồng ý.</span><button type="button" data-swap-cancel="${escapeText(outgoing.id)}">Hủy yêu cầu</button></p>`;
    else if (outgoing?.status === 'declined') sent = `<p class="plan-swap-outgoing is-declined"><span><strong>${escapeText(outgoing.toName)}</strong> đã từ chối đổi lịch với bạn.</span></p>`;
    return asks + sent;
  }

  async function sendSwap(assignment, card, body) {
    const status = card.querySelector('.plan-swap-status');
    card.querySelectorAll('button').forEach((button) => { button.disabled = true; });
    status.textContent = 'Đang gửi...';
    try {
      const response = await fetch(`/api/proposals/${encodeURIComponent(assignment.id)}/plan-swap`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error(await response.text() || 'Không gửi được yêu cầu.');
      const updated = (await response.json()).assignment;
      allAssignments = allAssignments.map((item) => (item.id === updated.id ? updated : item));
      const next = render(updated);
      card.replaceWith(next);
      refreshCounts(inRange());
      const done = { request: 'Đã gửi yêu cầu đổi lịch.', accept: 'Đã đổi lịch.', decline: 'Đã từ chối yêu cầu đổi lịch.', cancel: 'Đã hủy yêu cầu đổi lịch.' }[body.action];
      next.querySelector('.plan-swap-status').textContent = done || '';
    } catch (error) {
      status.textContent = error.message;
      card.querySelectorAll('button').forEach((button) => { button.disabled = false; });
    }
  }

  function bindSwaps(assignment, card) {
    card.addEventListener('click', (event) => {
      const target = event.target.closest('button');
      if (!target) return;
      const { swapAsk, swapClose, swapSend, swapAccept, swapDecline, swapCancel, swapOpen } = target.dataset;
      if (swapOpen !== undefined) {
        const details = card.querySelector('.plan-assignment-members');
        details.open = true;
        details.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } else if (swapAsk !== undefined || swapClose !== undefined) {
        const index = swapAsk ?? swapClose;
        card.querySelectorAll('[data-swap-confirm]').forEach((box) => { box.hidden = swapClose !== undefined || box.dataset.swapConfirm !== index; });
      } else if (swapSend !== undefined) sendSwap(assignment, card, { action: 'request', member: Number(swapSend) });
      else if (swapAccept) sendSwap(assignment, card, { action: 'accept', request: swapAccept });
      else if (swapDecline) sendSwap(assignment, card, { action: 'decline', request: swapDecline });
      else if (swapCancel) sendSwap(assignment, card, { action: 'cancel', request: swapCancel });
    });
  }

  function render(assignment) {
    const card = document.createElement('article');
    card.className = `plan-assignment is-${statusOf(assignment)}${assignment.swaps?.incoming?.length ? ' has-swap-request' : ''}`;
    card.dataset.planId = assignment.id;
    const info = `<div class="plan-assignment-head"><strong>${escapeText(assignment.subject || 'Kế hoạch')}</strong><span>${escapeText(assignment.department)} · ${escapeText(assignment.proposerName)}</span></div>
      <p class="plan-assignment-meta">Tuần ${day(assignment.date)} – ${day(assignment.weekEnd)} · ${escapeText(assignment.timeFrom)}–${escapeText(assignment.timeTo)} · ${escapeText(assignment.location)}</p>
      ${assignment.choice || !assignment.choiceOpen ? '' : `<p class="plan-assignment-deadline">Hạn chọn: đến hết ${escapeText(weekday(assignment.choiceDeadline))} ${day(assignment.choiceDeadline)}</p>`}`;
    if (assignment.choice) {
      const swappable = (assignment.members || []).some((member) => member.canSwap);
      const swapped = assignment.choice.swappedWith ? ` <small>(đã đổi với ${escapeText(assignment.choice.swappedWith)})</small>` : '';
      const openSwap = swappable && assignment.swaps?.outgoing?.status !== 'pending' ? '<button type="button" class="plan-swap-open" data-swap-open>Đổi lịch với người khác</button>' : '';
      const hasSwaps = Boolean(assignment.swaps?.incoming?.length || assignment.swaps?.outgoing);
      card.innerHTML = `${info}${swapsHtml(assignment)}<div class="plan-assignment-locked"><span><span aria-hidden="true">🔒</span> Đã chọn: ${escapeText(choiceText(assignment.choice, assignment))}${swapped}</span>${openSwap}</div><p class="plan-swap-status" role="status"></p>${membersHtml(assignment, hasSwaps)}`;
      bindSwaps(assignment, card);
      return card;
    }
    if (!assignment.choiceOpen) {
      card.innerHTML = `${info}<p class="plan-assignment-expired">Đã hết hạn chọn. Bạn không chọn ngày về sớm/đi trễ cho kế hoạch này.</p>${membersHtml(assignment, false)}`;
      return card;
    }
    card.innerHTML = `${info}<form class="plan-assignment-form">
        <label>Đề xuất<select name="adjustment"><option value="early-leave">Về sớm</option><option value="late">Đi trễ</option></select></label>
        <label>Ngày<select name="date" required>${dayOptions(assignment)}</select></label>
        <label><span data-time-label>Về từ lúc</span><input name="time" type="time" required value="${defaultTimes['early-leave']}" /></label>
        <button type="submit">Xác nhận</button>
      </form>
      <p class="plan-assignment-status" role="status">Kiểm tra kỹ trước khi xác nhận: sau khi xác nhận chỉ đổi được khi có người đồng ý đổi với bạn.</p>${membersHtml(assignment, true)}`;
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
        refreshCounts(inRange());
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
      const rank = (item) => (item.swaps?.incoming?.length ? -1 : item.choice ? 1 : item.choiceOpen ? 0 : 2);
      assignments.sort((a, b) => rank(a) - rank(b) || b.date.localeCompare(a.date));
      allAssignments = assignments;
      toolbar.hidden = false;
      showFiltered();
      if (location.hash === '#plan-assignments') section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch {
      list.innerHTML = '<p class="plan-assignment-empty">Không tải được danh sách kế hoạch.</p>';
    }
  }
  load();
})();
