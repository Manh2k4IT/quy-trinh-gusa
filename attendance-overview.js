const appShell = document.querySelector('.app-shell');
fetch('/api/me', { cache: 'no-store' }).then((response) => response.json()).then(({ user }) => {
	if (!['ceo', 'hr'].includes(user?.role)) return;
	document.querySelectorAll('a[href="attendance-overview.html"], a[href="attendance-overview.html?report=online"], a[href="attendance-overview.html?report=late"]').forEach((link) => { link.hidden = false; });
}).catch(() => {});
const mobileMenuToggle = document.querySelector('[data-mobile-menu-toggle]');
const mobileMenuBackdrop = document.querySelector('[data-mobile-menu-backdrop]');
const adminMenu = document.querySelector('[data-admin-menu]');
const adminMenuLabel = document.querySelector('[data-admin-menu-label]');
const list = document.querySelector('[data-attendance-overview]');
const legend = document.querySelector('.attendance-legend');
if (legend && !legend.querySelector('.is-unauthorized-leave')) legend.insertAdjacentHTML('beforeend', '<span><i class="legend-dot is-unauthorized-leave"></i>Nghỉ không phép</span>');
if (legend && !legend.querySelector('.is-upcoming-leave')) legend.insertAdjacentHTML('beforeend', '<span><i class="legend-dot is-upcoming-leave"></i>Sắp nghỉ (đã duyệt, chưa tính công)</span>');
if (legend && !legend.querySelector('.is-other')) legend.insertAdjacentHTML('beforeend', '<span><i class="legend-dot is-other"></i>Đề xuất khác (công tác…)</span>');
// Statuses an approved proposal (or an admin) sets for the whole day.
const dayStatuses = ['leave', 'online', 'unauthorized-leave', 'other'];
const monthSelect = document.querySelector('[data-attendance-month]');
const search = document.querySelector('[data-admin-search]');
const statusFilter = document.querySelector('[data-admin-status]');
let users = [];
let lateProposalReviewStatuses = new Map();
let lateReportStatusFilter = 'all';

function normalizeAttendanceMenu() {
	const attendanceLink = document.querySelector('a[href="attendance.html"]');
	const overviewLink = document.querySelector('a[href="attendance-overview.html"]');
	const settingsLabel = [...document.querySelectorAll('.menu-label')].find((label) => label.textContent.trim() === 'CÀI ĐẶT');
	if (!attendanceLink || !overviewLink || !settingsLabel) return;
	const label = document.createElement('p');
	label.className = 'menu-label';
	label.textContent = 'CHẤM CÔNG';
	const menu = document.createElement('nav');
	menu.className = 'menu';
	menu.setAttribute('aria-label', 'Menu chấm công');
	const group = attendanceLink.closest('.menu-parent');
	const workdayOverviewLink = document.createElement('a');
	workdayOverviewLink.className = 'menu-item';
	workdayOverviewLink.href = 'attendance.html?view=days';
	workdayOverviewLink.innerHTML = '<span class="menu-icon">▦</span><span>Tổng ngày công</span>';
	const onlineStaffLink = document.createElement('a');
	onlineStaffLink.className = 'menu-item';
	onlineStaffLink.href = 'attendance-overview.html?report=online';
	onlineStaffLink.innerHTML = '<span class="menu-icon">♙</span><span>Báo cáo nhân sự làm online</span>';
	const lateReportLink = document.createElement('a');
	lateReportLink.className = 'menu-item';
	lateReportLink.href = 'attendance-overview.html?report=late';
	lateReportLink.innerHTML = '<span class="menu-icon">◷</span><span>Báo cáo đi trễ</span>';
	group?.remove();
	attendanceLink.href = 'attendance-choice.html';
	attendanceLink.classList.remove('is-active');
	attendanceLink.querySelector('span:last-child').textContent = 'Chấm công';
	overviewLink.classList.add('is-active');
	overviewLink.setAttribute('aria-current', 'page');
	if (new URLSearchParams(window.location.search).get('report') === 'online') {
		overviewLink.classList.remove('is-active');
		overviewLink.removeAttribute('aria-current');
		onlineStaffLink.classList.add('is-active');
		onlineStaffLink.setAttribute('aria-current', 'page');
	}
	menu.append(attendanceLink, workdayOverviewLink, onlineStaffLink, lateReportLink, overviewLink);
	settingsLabel.before(label, menu);
}

normalizeAttendanceMenu();
document.querySelector('.attendance-admin-note')?.remove();
document.querySelector('.attendance-section-heading h2')?.replaceChildren(document.createTextNode('Chấm công theo tháng'));
const lateReport = document.createElement('div');
lateReport.className = 'attendance-late-report';
lateReport.hidden = true;
document.querySelector('.attendance-overview-table')?.before(lateReport);
statusFilter.innerHTML = '<option value="all">Tất cả trạng thái</option><option value="absent">Không chấm công</option><option value="present">Đã chấm công</option><option value="half-day">Làm 1/2 ngày</option><option value="leave">Xin nghỉ phép</option><option value="unauthorized-leave">Nghỉ không phép</option><option value="other">Đề xuất khác</option><option value="online">Xin làm online</option>';

const adminKpis = document.querySelector('.attendance-admin-kpis');
if (adminKpis) adminKpis.innerHTML = '<article class="is-warning overview-kpi-absent"><span class="overview-kpi-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M7.5 3.5v3M16.5 3.5v3M3.5 9h17M9 13l6 6m0-6-6 6"/></svg></span><span>Không chấm công</span><strong data-status-count="absent">0</strong><span class="overview-kpi-arrow" aria-hidden="true">›</span></article><article class="is-success overview-kpi-present"><span class="overview-kpi-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M7.5 3.5v3M16.5 3.5v3M3.5 9h17m1 6.5 2 2 4-4"/></svg></span><span>Đã chấm công</span><strong data-status-count="present">0</strong><span class="overview-kpi-arrow" aria-hidden="true">›</span></article><article class="is-half-day overview-kpi-half"><span class="overview-kpi-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2M8 2h8"/></svg></span><span>Làm 1/2 ngày</span><strong data-status-count="half-day">0</strong><span class="overview-kpi-arrow" aria-hidden="true">›</span></article><article class="is-leave overview-kpi-leave"><span class="overview-kpi-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m3 12 18-8-8 18-2-8-8-2zM11 14l4-4"/></svg></span><span>Xin nghỉ phép</span><strong data-status-count="leave">0</strong><span class="overview-kpi-arrow" aria-hidden="true">›</span></article><article class="is-unauthorized overview-kpi-unauthorized"><span class="overview-kpi-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/></svg></span><span>Nghỉ không phép</span><strong data-status-count="unauthorized-leave">0</strong><span class="overview-kpi-arrow" aria-hidden="true">›</span></article><article class="is-other overview-kpi-other"><span class="overview-kpi-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18"/></svg></span><span>Đề xuất khác</span><strong data-status-count="other">0</strong><span class="overview-kpi-arrow" aria-hidden="true">›</span></article><article class="is-online overview-kpi-online"><span class="overview-kpi-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="13" rx="1.5"/><path d="M2 21h20m-8-4 1 4m-6-4-1 4"/></svg></span><span>Xin làm online</span><strong data-status-count="online">0</strong><span class="overview-kpi-arrow" aria-hidden="true">›</span></article>';
['total', 'checked-in', 'completed', 'not-checked'].forEach((name) => { const legacy = document.createElement('span'); legacy.hidden = true; legacy.dataset.admin = name; document.body.append(legacy); });
document.querySelector('[data-admin="total"]').setAttribute('data-admin-total', '');
document.querySelector('[data-admin="checked-in"]').setAttribute('data-admin-checked-in', '');
document.querySelector('[data-admin="completed"]').setAttribute('data-admin-completed', '');
document.querySelector('[data-admin="not-checked"]').setAttribute('data-admin-not-checked', '');

function updateStatusKpis() {
	const counts = { absent: 0, present: 0, 'half-day': 0, leave: 0, 'unauthorized-leave': 0, other: 0, online: 0 };
	const selectedDate = new Date(`${monthSelect.value}-01T00:00:00`);
	const year = selectedDate.getFullYear();
	const month = selectedDate.getMonth();
	const today = new Date();
	users.forEach((user) => Array.from({ length: new Date(year, month + 1, 0).getDate() }, (_, index) => {
		const date = new Date(year, month, index + 1);
		if (date > today || date.getDay() === 0 || date.getDay() === 6) return;
		const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(index + 1).padStart(2, '0')}`;
		const record = user.records?.[key];
		if (record?.workMode === 'online') counts.online += 1;
		else if (dayStatuses.includes(record?.status)) counts[record.status] += 1;
		else if (record?.attendanceType === 'half-day-morning' || record?.attendanceType === 'half-day-afternoon') counts['half-day'] += 1;
		else if (record?.checkIn) counts.present += 1;
		else counts.absent += 1;
	}));
	Object.entries(counts).forEach(([status, count]) => { const element = document.querySelector(`[data-status-count="${status}"]`); if (element) element.textContent = count; });
}

function getReportAvatar(user) {
	return user.picture ? `<img class="attendance-report-avatar" src="${user.picture}" referrerpolicy="no-referrer" alt="Ảnh đại diện Gmail của ${user.name}">` : `<span class="attendance-report-avatar attendance-report-avatar-fallback" aria-hidden="true">${(user.name || '?').charAt(0).toUpperCase()}</span>`;
}

function getLateMinutes(record) {
	if (record.lateMinutes !== undefined && Number.isFinite(Number(record.lateMinutes))) return Math.max(0, Math.trunc(Number(record.lateMinutes)));
	if (!record.checkIn) return 0;
	const checkIn = new Date(record.checkIn);
	if (Number.isNaN(checkIn.getTime())) return 0;
	const threshold = record.attendanceType === 'half-day-afternoon' ? 13 * 60 : 8 * 60 + 35;
	return Math.max(1, checkIn.getHours() * 60 + checkIn.getMinutes() - threshold);
}

function escapeReportText(value) {
	return String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
}

// Company-wide late totals for the month of the selected day, one row per employee.
let lateMonthSort = 'count';
function renderLateMonthSummary(selectedDate) {
	const month = selectedDate.slice(0, 7);
	const monthLabel = `tháng ${Number(month.slice(5, 7))}/${month.slice(0, 4)}`;
	const people = users.map((user) => {
		const lateRecords = Object.values(user.records || {}).filter((record) => record.date?.startsWith(month) && record.late);
		const minutes = lateRecords.map(getLateMinutes);
		return { user, count: lateRecords.length, total: minutes.reduce((sum, value) => sum + value, 0), worst: minutes.length ? Math.max(...minutes) : 0 };
	});
	const late = people.filter((person) => person.count > 0)
		.sort((a, b) => (lateMonthSort === 'minutes' ? b.total - a.total || b.count - a.count : b.count - a.count || b.total - a.total) || a.user.name.localeCompare(b.user.name, 'vi'));
	const totalCount = late.reduce((sum, person) => sum + person.count, 0);
	const totalMinutes = late.reduce((sum, person) => sum + person.total, 0);
	const peak = Math.max(1, ...late.map((person) => (lateMonthSort === 'minutes' ? person.total : person.count)));
	const rows = late.map((person, index) => {
		const share = Math.round(((lateMonthSort === 'minutes' ? person.total : person.count) / peak) * 100);
		return `<li class="lr-rank-row"><span class="lr-rank">${index + 1}</span><span class="lr-avatar">${getReportAvatar(person.user)}</span><div class="lr-rank-info"><b>${escapeReportText(person.user.name)}</b><span class="lr-bar"><i style="width:${share}%"></i></span></div><span class="lr-rank-cell"><b>${person.count}</b><small>lần</small></span><span class="lr-rank-cell"><b>${person.total}</b><small>phút</small></span><span class="lr-rank-cell"><b>${Math.round(person.total / person.count)}</b><small>phút/lần</small></span><span class="lr-rank-cell is-worst"><b>${person.worst}</b><small>lâu nhất</small></span></li>`;
	}).join('');
	const onTime = people.length - late.length;
	return `<section class="lr-month"><div class="lr-head"><div><span class="lr-eyebrow">Tổng hợp toàn công ty</span><h3>Đi trễ ${monthLabel}</h3></div><label class="lr-filter"><span>Sắp xếp</span><select data-late-month-sort><option value="count" ${lateMonthSort === 'count' ? 'selected' : ''}>Nhiều lần nhất</option><option value="minutes" ${lateMonthSort === 'minutes' ? 'selected' : ''}>Nhiều phút nhất</option></select></label></div>`
		+ `<div class="lr-stats"><div class="lr-stat"><span>Tổng lượt đi trễ</span><b>${totalCount}</b></div><div class="lr-stat"><span>Tổng phút trễ</span><b>${totalMinutes}</b></div><div class="lr-stat"><span>Nhân viên từng đi trễ</span><b>${late.length}<small class="lr-stat-of"> / ${people.length}</small></b></div></div>`
		+ (rows ? `<ol class="lr-rank-list">${rows}</ol>` : '<div class="lr-empty"><span aria-hidden="true">✓</span><b>Cả công ty không ai đi trễ</b><small>Tháng này chưa có lượt đi trễ nào.</small></div>')
		+ (rows && onTime ? `<p class="lr-month-note">${onTime} nhân viên không đi trễ lần nào trong ${monthLabel}.</p>` : '')
		+ '</section>';
}

function renderLateReport() {
	const selectedDate = monthSelect.value;
	const selectedDateLabel = monthSelect.selectedOptions[0]?.textContent || selectedDate;
	const lateEntries = users.flatMap((user) => Object.values(user.records || {}).filter((record) => record.date === selectedDate && record.late).map((record) => ({ user, record })));
	const filteredLateEntries = lateEntries.filter(({ user, record }) => {
		const reviewStatus = lateProposalReviewStatuses.get(`${user.id}:${record.date}`);
		if (lateReportStatusFilter === 'approved') return reviewStatus === 'approved';
		if (lateReportStatusFilter === 'rejected') return reviewStatus === 'rejected';
		if (lateReportStatusFilter === 'unreviewed') return !['approved', 'rejected'].includes(reviewStatus);
		return true;
	}).sort((a, b) => `${a.record.date}${a.record.checkIn}`.localeCompare(`${b.record.date}${b.record.checkIn}`));
	const minutesOf = filteredLateEntries.map(({ record }) => getLateMinutes(record));
	const totalMinutes = minutesOf.reduce((sum, minutes) => sum + minutes, 0);
	const worstIndex = minutesOf.indexOf(Math.max(...minutesOf));
	const worst = filteredLateEntries[worstIndex];
	const statusOptions = [['all', 'Tất cả trạng thái'], ['unreviewed', 'Đi trễ chưa duyệt'], ['approved', 'Đã duyệt đi trễ'], ['rejected', 'Từ chối đi trễ']]
		.map(([value, label]) => `<option value="${value}" ${lateReportStatusFilter === value ? 'selected' : ''}>${label}</option>`).join('');
	const rows = filteredLateEntries.map(({ user, record }, index) => {
		const lateMinutes = minutesOf[index];
		const place = record.workMode === 'online' || record.onlineProof ? 'Làm online' : `Khu vực ${record.site === 'ben-thanh' ? 'Bến Thành' : 'Quận 4'}`;
		const shift = { 'full-day': 'Cả ngày', 'half-day-morning': 'Nửa ngày sáng', 'half-day-afternoon': 'Nửa ngày chiều' }[record.attendanceType] || 'Cả ngày';
		const reviewStatus = lateProposalReviewStatuses.get(`${user.id}:${record.date}`);
		const reviewBadge = reviewStatus === 'approved' ? '<em class="lr-tag is-approved">Đã duyệt đơn đi trễ</em>' : reviewStatus === 'rejected' ? '<em class="lr-tag is-rejected">Từ chối đơn đi trễ</em>' : '';
		const level = lateMinutes > 60 ? 'is-high' : lateMinutes > 15 ? 'is-medium' : 'is-low';
		return `<article class="lr-row"><span class="lr-avatar">${getReportAvatar(user)}</span><div class="lr-info"><b>${escapeReportText(user.name)}</b><span class="lr-meta">Check-in ${formatTime(record.checkIn)} · ${place} · ${shift}</span>${reviewBadge ? `<span class="lr-tags">${reviewBadge}</span>` : ''}</div><span class="lr-minutes ${level}" aria-label="Trễ ${lateMinutes} phút"><b>${lateMinutes}</b><small>phút trễ</small></span><button class="lr-waive" type="button" data-late-waive data-user-id="${escapeReportText(user.id)}" data-date="${record.date}" data-user-name="${escapeReportText(user.name)}">Bỏ đi trễ</button></article>`;
	}).join('');
	lateReport.innerHTML = `<div class="lr"><div class="lr-head"><div><span class="lr-eyebrow">Báo cáo đi trễ</span><h3>${escapeReportText(selectedDateLabel)}</h3></div><label class="lr-filter"><span>Trạng thái</span><select data-late-report-status>${statusOptions}</select></label></div>`
		+ `<div class="lr-stats"><div class="lr-stat"><span>Số người đi trễ</span><b>${filteredLateEntries.length}</b></div><div class="lr-stat"><span>Tổng phút trễ</span><b>${totalMinutes}</b></div><div class="lr-stat is-worst"><span>Trễ nhiều nhất</span><b>${worst ? `${minutesOf[worstIndex]} phút` : '—'}</b>${worst ? `<small>${escapeReportText(worst.user.name)}</small>` : ''}</div></div>`
		+ (rows ? `<div class="lr-list">${rows}</div>` : '<div class="lr-empty"><span aria-hidden="true">✓</span><b>Không có ai đi trễ</b><small>Không có nhân sự đi trễ trong ngày này theo bộ lọc.</small></div>')
		+ '<p class="lr-feedback" data-late-feedback role="status" hidden></p></div>'
		+ renderLateMonthSummary(selectedDate);
}

// "Bỏ đi trễ" clears a wrongful late mark; the day still counts as worked.
lateReport.addEventListener('click', async (event) => {
	const button = event.target.closest('[data-late-waive]');
	if (!button) return;
	if (!confirm(`Bỏ đi trễ ngày ${button.dataset.date} cho ${button.dataset.userName}? Ngày công vẫn giữ nguyên.`)) return;
	button.disabled = true;
	button.textContent = 'Đang bỏ...';
	try {
		const response = await fetch('/api/attendance-overview/late-waive', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId: button.dataset.userId, date: button.dataset.date }) });
		if (!response.ok) throw new Error(await response.text() || 'Không bỏ được đi trễ.');
		await load();
		const feedback = lateReport.querySelector('[data-late-feedback]');
		if (feedback) {
			feedback.textContent = `Đã bỏ đi trễ ngày ${button.dataset.date} cho ${button.dataset.userName}.`;
			feedback.hidden = false;
		}
	} catch (error) {
		button.disabled = false;
		button.textContent = 'Bỏ đi trễ';
		alert(error.message);
	}
});

lateReport.addEventListener('change', (event) => {
	if (event.target.matches('[data-late-month-sort]')) {
		lateMonthSort = event.target.value;
		renderLateReport();
		return;
	}
	if (!event.target.matches('[data-late-report-status]')) return;
	lateReportStatusFilter = event.target.value;
	renderLateReport();
});

// Period shown by the online report; defaults to today.
const onlineFilter = { mode: 'today', from: todayKey(), to: todayKey() };
function getOnlinePeriodLabel() {
	const format = (value) => value.split('-').reverse().join('/');
	const { mode, from, to } = onlineFilter;
	if (mode === 'month') {
		const [year, month] = from.split('-');
		return { title: `Tháng ${Number(month)}/${year}`, empty: `trong tháng ${Number(month)}/${year}` };
	}
	if (from === to) {
		const isToday = from === todayKey();
		return { title: isToday ? `Hôm nay, ${format(from)}` : `Ngày ${format(from)}`, empty: isToday ? 'hôm nay' : `ngày ${format(from)}` };
	}
	return { title: `Từ ${format(from)} đến ${format(to)}`, empty: `từ ${format(from)} đến ${format(to)}` };
}
function setupOnlineFilter() {
	// The page-level month picker is replaced by this filter.
	const monthPicker = monthSelect.closest('.attendance-month');
	if (monthPicker) monthPicker.style.display = 'none';
	const today = todayKey();
	const bar = document.createElement('div');
	bar.className = 'online-filter';
	bar.innerHTML = `<div class="online-filter-modes" role="group" aria-label="Lọc theo thời gian">
		<button type="button" data-online-mode="today">Hôm nay</button><button type="button" data-online-mode="day">Theo ngày</button><button type="button" data-online-mode="range">Khoảng ngày</button><button type="button" data-online-mode="month">Theo tháng</button>
	</div>
	<div class="online-filter-inputs">
		<button type="button" class="online-filter-step" data-online-step="-1" aria-label="Kỳ trước">‹</button>
		<label data-online-for="day">Ngày<input type="date" data-online-day value="${today}" max="${today}"></label>
		<label data-online-for="range">Từ<input type="date" data-online-from value="${today.slice(0, 8)}01" max="${today}"></label>
		<label data-online-for="range">Đến<input type="date" data-online-to value="${today}" max="${today}"></label>
		<label data-online-for="month">Tháng<input type="month" data-online-month value="${today.slice(0, 7)}" max="${today.slice(0, 7)}"></label>
		<button type="button" class="online-filter-step" data-online-step="1" aria-label="Kỳ sau">›</button>
	</div>`;
	lateReport.before(bar);
	const dayInput = bar.querySelector('[data-online-day]');
	const fromInput = bar.querySelector('[data-online-from]');
	const toInput = bar.querySelector('[data-online-to]');
	const monthInput = bar.querySelector('[data-online-month]');
	const dateKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
	function apply() {
		const { mode } = onlineFilter;
		if (mode === 'today') {
			onlineFilter.from = onlineFilter.to = todayKey();
		} else if (mode === 'day') {
			onlineFilter.from = onlineFilter.to = dayInput.value || todayKey();
		} else if (mode === 'range') {
			let from = fromInput.value || todayKey();
			let to = toInput.value || from;
			if (to < from) [from, to] = [to, from];
			// The server returns at most a year at a time.
			const earliest = dateKey(new Date(new Date(`${to}T00:00:00`).getTime() - 366 * 86400000));
			if (from < earliest) from = earliest;
			fromInput.value = from;
			toInput.value = to;
			onlineFilter.from = from;
			onlineFilter.to = to;
		} else {
			const month = monthInput.value || todayKey().slice(0, 7);
			const [year, monthNumber] = month.split('-').map(Number);
			onlineFilter.from = `${month}-01`;
			onlineFilter.to = dateKey(new Date(year, monthNumber, 0));
		}
		bar.querySelectorAll('[data-online-mode]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.onlineMode === mode)));
		bar.querySelectorAll('[data-online-for]').forEach((label) => { label.hidden = label.dataset.onlineFor !== mode; });
		bar.querySelectorAll('[data-online-step]').forEach((button) => { button.hidden = mode === 'today' || mode === 'range'; });
		lateReport.innerHTML = '<div class="online-report-empty">Đang tải...</div>';
		load().catch((error) => { lateReport.innerHTML = `<div class="online-report-empty">${escapeReportText(error.message)}</div>`; });
	}
	bar.addEventListener('click', (event) => {
		const modeButton = event.target.closest('[data-online-mode]');
		if (modeButton) {
			onlineFilter.mode = modeButton.dataset.onlineMode;
			apply();
			return;
		}
		const step = event.target.closest('[data-online-step]');
		if (!step) return;
		const delta = Number(step.dataset.onlineStep);
		if (onlineFilter.mode === 'day') {
			const date = new Date(`${dayInput.value || todayKey()}T00:00:00`);
			date.setDate(date.getDate() + delta);
			dayInput.value = dateKey(date);
		} else if (onlineFilter.mode === 'month') {
			const [year, month] = (monthInput.value || todayKey().slice(0, 7)).split('-').map(Number);
			const date = new Date(year, month - 1 + delta, 1);
			monthInput.value = dateKey(date).slice(0, 7);
		}
		apply();
	});
	[dayInput, fromInput, toInput, monthInput].forEach((input) => input.addEventListener('change', apply));
	onlineFilter.mode = 'today';
	bar.querySelectorAll('[data-online-mode]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.onlineMode === 'today')));
	bar.querySelectorAll('[data-online-for], [data-online-step]').forEach((element) => { element.hidden = true; });
}
function renderOnlineReport() {
	const onlineEntries = users.flatMap((user) => Object.values(user.records || {}).filter((record) => record.date >= onlineFilter.from && record.date <= onlineFilter.to && (record.workMode === 'online' || record.onlineProof)).map((record) => ({ user, record })));
	const period = getOnlinePeriodLabel();
	if (!onlineEntries.length) {
		lateReport.innerHTML = `<div class="online-report-empty"><strong>Chưa có nhân sự làm online ${period.empty}.</strong></div>`;
		return;
	}
	// Newest day first; within a day, earliest check-in first.
	onlineEntries.sort((a, b) => b.record.date.localeCompare(a.record.date) || String(a.record.checkIn || '').localeCompare(String(b.record.checkIn || '')));
	const people = new Set(onlineEntries.map(({ user }) => user.id)).size;
	const withPhoto = onlineEntries.filter(({ record }) => record.onlineProof?.photoData).length;
	const formatDay = (value) => {
		const date = new Date(`${value}T00:00:00`);
		return `${date.toLocaleDateString('vi-VN', { weekday: 'short' })}, ${value.split('-').reverse().join('/')}`;
	};
	const cards = onlineEntries.map(({ user, record }) => {
		const proof = record.onlineProof;
		const name = escapeReportText(user.name);
		const latitude = Number(proof?.latitude);
		const longitude = Number(proof?.longitude);
		const mapLink = proof?.latitude != null && proof?.longitude != null && Number.isFinite(latitude) && Number.isFinite(longitude) ? `https://www.google.com/maps?q=${latitude},${longitude}` : '';
		const photo = proof?.photoData
			? `<button type="button" class="online-report-photo-button" data-photo-caption="${name} · ${formatDay(record.date)}" aria-label="Xem ảnh lớn của ${name}"><img class="online-report-photo" src="${escapeReportText(proof.photoData)}" alt="Ảnh nơi làm việc của ${name}" loading="lazy"><span class="online-report-zoom" aria-hidden="true">⤢</span></button>`
			: '<div class="online-report-photo is-empty"><span aria-hidden="true">▢</span>Chưa có ảnh nơi làm việc</div>';
		const location = mapLink
			? `<a class="online-report-location" href="${mapLink}" target="_blank" rel="noopener"><span aria-hidden="true">⌖</span>Xem vị trí</a>`
			: '<span class="online-report-location is-empty">Chưa có vị trí</span>';
		return `<article class="online-report-card">
			<header>${getReportAvatar(user)}<div><b>${name}</b><small>${formatDay(record.date)}</small></div></header>
			${photo}
			<footer><span class="online-report-times"><span>Vào <b>${formatTime(record.checkIn)}</b></span><span>Ra <b>${formatTime(record.checkOut)}</b></span></span>${location}</footer>
		</article>`;
	}).join('');
	lateReport.innerHTML = `<div class="online-report-head"><strong>${period.title}</strong><span class="online-report-stats"><span><b>${onlineEntries.length}</b> lượt online</span><span><b>${people}</b> nhân sự</span><span><b>${withPhoto}</b> có ảnh</span></span></div><div class="online-report-grid">${cards}</div>`;
}

const photoViewer = document.createElement('div');
photoViewer.className = 'online-photo-viewer';
photoViewer.hidden = true;
photoViewer.setAttribute('role', 'dialog');
photoViewer.setAttribute('aria-modal', 'true');
photoViewer.setAttribute('aria-label', 'Ảnh nơi làm việc');
photoViewer.innerHTML = '<button type="button" class="online-photo-viewer-close" aria-label="Đóng">×</button><figure><img alt=""><figcaption></figcaption></figure>';
document.body.append(photoViewer);
let photoViewerOpener = null;
function closePhotoViewer() {
	if (photoViewer.hidden) return;
	photoViewer.hidden = true;
	photoViewer.querySelector('img').removeAttribute('src');
	document.body.classList.remove('has-photo-viewer');
	photoViewerOpener?.focus();
}
lateReport.addEventListener('click', (event) => {
	const button = event.target.closest('.online-report-photo-button');
	if (!button) return;
	const image = button.querySelector('img');
	photoViewer.querySelector('img').src = image.src;
	photoViewer.querySelector('img').alt = image.alt;
	photoViewer.querySelector('figcaption').textContent = button.dataset.photoCaption || '';
	photoViewerOpener = button;
	photoViewer.hidden = false;
	document.body.classList.add('has-photo-viewer');
	photoViewer.querySelector('.online-photo-viewer-close').focus();
});
// Clicking anywhere except the photo itself closes the viewer.
photoViewer.addEventListener('click', (event) => { if (event.target.tagName !== 'IMG') closePhotoViewer(); });
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closePhotoViewer(); });

const reportMode = new URLSearchParams(window.location.search).get('report');
let exportButton;
let overviewLoadSequence = 0;
if (!reportMode) {
	document.body.classList.add('is-attendance-overview');
	exportButton = document.createElement('button');
	exportButton.type = 'button';
	exportButton.className = 'attendance-outline-button attendance-export-button';
	exportButton.textContent = 'Xuất Excel';
	exportButton.disabled = true;
	document.querySelector('.attendance-admin-toolbar').append(exportButton);
	exportButton.addEventListener('click', async () => {
		const sequence = overviewLoadSequence;
		exportButton.disabled = true;
		try {
			if (!window.GusaAttendanceExport) throw new Error('Không tải được chức năng xuất Excel. Vui lòng tải lại trang.');
			await window.GusaAttendanceExport.download(document.querySelector('.attendance-overview-table table'), monthSelect.value);
		} catch (error) {
			console.error('Không thể xuất bảng chấm công:', error);
			alert(error.message || 'Không thể xuất file Excel. Vui lòng thử lại.');
		} finally {
			if (sequence === overviewLoadSequence) exportButton.disabled = false;
		}
	});
	const heading = document.querySelector('.attendance-heading');
	const headingCopy = heading?.firstElementChild;
	headingCopy?.classList.add('attendance-overview-heading-copy');
	const monthLabel = document.querySelector('.attendance-month');
	monthLabel?.childNodes.forEach((node) => { if (node.nodeType === Node.TEXT_NODE) node.remove(); });
	monthLabel?.insertAdjacentHTML('afterbegin', '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M7.5 3.5v3M16.5 3.5v3M3.5 9h17M8 13h2m4 0h2"/></svg>');
	const sectionTitle = document.querySelector('.attendance-section-heading > div');
	if (sectionTitle) sectionTitle.innerHTML = '<span class="overview-section-icon" aria-hidden="true">▥</span><span><span class="eyebrow">BẢNG CÔNG</span><h2>Chấm công theo tháng</h2></span>';
	if (legend && !legend.querySelector('.is-half-day')) legend.insertAdjacentHTML('beforeend', '<span><i class="legend-dot is-half-day"></i>Làm 1/2 ngày</span>');
}
if (reportMode === 'late' || reportMode === 'online') {
	lateReport.hidden = false;
	if (reportMode === 'online') {
		document.body.classList.add('is-online-report');
		setupOnlineFilter();
		document.querySelector('.attendance-heading h1')?.replaceChildren(document.createTextNode('Báo cáo nhân sự làm online'));
		document.querySelector('.attendance-section-heading h2')?.replaceChildren(document.createTextNode('Báo cáo nhân sự làm online'));
		document.querySelector('.breadcrumbs strong')?.replaceChildren(document.createTextNode('Báo cáo nhân sự làm online'));
		document.querySelector('.attendance-admin-kpis')?.setAttribute('hidden', '');
		document.querySelector('.attendance-admin-toolbar')?.setAttribute('hidden', '');
	document.querySelector('.attendance-overview-table')?.setAttribute('hidden', '');
	} else {
		document.body.classList.add('is-late-report');
		document.querySelector('.attendance-heading h1')?.replaceChildren(document.createTextNode('Báo cáo đi trễ'));
		document.querySelector('.attendance-heading p')?.replaceChildren(document.createTextNode('Theo dõi tình trạng chấm công của toàn bộ nhân viên.'));
		document.querySelector('.attendance-section-heading h2')?.replaceChildren(document.createTextNode('Báo cáo đi trễ'));
		document.querySelector('.breadcrumbs strong')?.replaceChildren(document.createTextNode('Báo cáo đi trễ'));
		const reportHeader = document.querySelector('.attendance-section-heading > div');
		if (reportHeader) reportHeader.innerHTML = '<span class="late-report-title-icon" aria-hidden="true">◷</span><span><h2>Báo cáo đi trễ</h2></span>';
		const headingArt = document.createElement('div');
		headingArt.className = 'late-report-illustration';
		headingArt.setAttribute('aria-hidden', 'true');
		headingArt.innerHTML = '<span class="late-report-ground"></span><span class="late-report-plant"><i></i><i></i><i></i><b></b></span><span class="late-report-calendar"><i class="calendar-ring"></i><i class="calendar-ring"></i><i class="calendar-ring"></i><i class="calendar-ring"></i><i class="calendar-ring"></i><i class="calendar-ring"></i><span class="late-report-calendar-grid"><i></i><i></i><i></i><i></i><i></i><i></i></span><b>✓</b></span><span class="late-report-rays"><i></i><i></i><i></i></span>';
		document.querySelector('.attendance-heading')?.append(headingArt);
		document.querySelector('.attendance-admin-kpis')?.setAttribute('hidden', '');
		document.querySelector('.attendance-admin-toolbar')?.setAttribute('hidden', '');
		document.querySelector('.attendance-overview-table')?.setAttribute('hidden', '');
	renderLateReport();
	}
}

function setMobileMenu(open) { appShell.classList.toggle('is-mobile-menu-open', open); mobileMenuBackdrop.hidden = !open; mobileMenuToggle.setAttribute('aria-expanded', String(open)); }
mobileMenuToggle.addEventListener('click', () => setMobileMenu(!appShell.classList.contains('is-mobile-menu-open')));
mobileMenuBackdrop.addEventListener('click', () => setMobileMenu(false));
if (localStorage.getItem('gusa-sidebar-collapsed') === 'true') appShell.classList.add('is-collapsed');
document.body.dataset.theme = localStorage.getItem('gusa-theme') || 'light';
const palette = JSON.parse(localStorage.getItem('gusa-palette') || 'null'); document.documentElement.style.setProperty('--navy', palette?.primary || '#174b8e'); document.documentElement.style.setProperty('--blue-100', palette?.surface || '#eaf2fa');

function decorateAttendanceDots() {
	document.querySelectorAll('.attendance-day-present, .attendance-day-no-checkout, .attendance-day-working, .attendance-day-absent, .attendance-day-leave, .attendance-day-online').forEach((cell) => {
		if (cell.querySelector('.attendance-status-dot')) return;
		const labels = { 'attendance-day-present': 'Đã chấm công', 'attendance-day-no-checkout': 'Chưa check-out – không tính công', 'attendance-day-working': 'Đang làm việc – tính công khi check-out', 'attendance-day-absent': 'Không chấm công', 'attendance-day-leave': 'Xin nghỉ phép', 'attendance-day-online': 'Xin làm online' };
		const label = Object.entries(labels).find(([className]) => cell.classList.contains(className))?.[1] || '';
		cell.replaceChildren(Object.assign(document.createElement('span'), { className: 'attendance-status-dot', title: label, ariaLabel: label }));
	});
}

function applySpecialAttendanceStatuses(usersToRender = users) {
	const selectedDate = new Date(`${monthSelect.value}-01T00:00:00`);
	const year = selectedDate.getFullYear();
	const month = selectedDate.getMonth();
	const visibleUsers = usersToRender.filter((user) => !search.value.trim() || user.name.toLowerCase().includes(search.value.trim().toLowerCase()));
	const today = todayKey();
	[...document.querySelectorAll('[data-attendance-overview] tr')].filter((row) => row.querySelector('.attendance-day')).forEach((row, rowIndex) => {
		const user = visibleUsers[rowIndex];
		if (!user) return;
		for (const [date, record] of Object.entries(user.records || {})) {
			const dateObject = new Date(`${date}T00:00:00`);
			// An approved leave for an upcoming day is shown as a faded "Sắp nghỉ" cell; it is only counted once that day comes.
			if (date > today) {
				const halfDay = ['half-day-morning', 'half-day-afternoon'].includes(record.attendanceType);
				if (!date.startsWith(monthSelect.value) || (record.status !== 'leave' && !halfDay)) continue;
				const cell = row.children[2 + dateObject.getDate() - 1];
				if (!cell) continue;
				const label = escapeReportText(`Sắp nghỉ: ${halfDay ? (record.attendanceType === 'half-day-morning' ? 'nghỉ buổi sáng' : 'nghỉ buổi chiều') : 'nghỉ phép cả ngày'} (đã duyệt, chưa tính công)`);
				cell.className = `attendance-day attendance-day-future attendance-day-upcoming-leave${halfDay ? ' is-half' : ''}`;
				cell.title = label;
				cell.innerHTML = `<span class="attendance-upcoming-label" aria-label="${label}">P</span>`;
				continue;
			}
			if (!date.startsWith(monthSelect.value) || (!dayStatuses.includes(record.status) && record.workMode !== 'online' && !['half-day-morning', 'half-day-afternoon'].includes(record.attendanceType))) continue;
			if (record.checkIn && !record.checkOut && !record.halfDayApproved && !dayStatuses.includes(record.status)) continue;
			if (record.checkIn && record.checkOut && record.workMode === 'online' && !['leave', 'unauthorized-leave', 'other'].includes(record.status) && !['half-day-morning', 'half-day-afternoon'].includes(record.attendanceType)) continue;
			const cell = row.children[2 + dateObject.getDate() - 1];
			if (!cell) continue;
			cell.className = `attendance-day attendance-day-${record.status}`;
			const statusClass = record.workMode === 'online' ? 'online' : (['half-day-morning', 'half-day-afternoon'].includes(record.attendanceType) ? 'half-day' : record.status);
			const label = escapeReportText(statusClass === 'other' && record.otherSubject ? `Đề xuất khác: ${record.otherSubject}` : { leave: 'Xin nghỉ phép', online: 'Xin làm online', 'unauthorized-leave': 'Nghỉ không phép', other: 'Đề xuất khác', 'half-day': 'Làm 1/2 ngày' }[statusClass]);
			cell.className = `attendance-day attendance-day-${statusClass}`;
			cell.innerHTML = `<span class="attendance-status-dot" title="${label}" aria-label="${label}"></span>`;
		}
	});
}

function addStatusCountColumns() {
	const table = document.querySelector('.attendance-overview-table table');
	const header = table?.querySelector('thead tr') || table?.querySelector('tr');
	if (!table || !header || header.querySelector('.attendance-count-header')) return;
	const labels = [
		['attendance-count-absent', 'Không công', 'absent'],
		['attendance-count-present', 'Đã công', 'present'],
		['attendance-count-half-day', '1/2 ngày', 'half-day'],
		['attendance-count-leave', 'Nghỉ phép', 'leave'],
		['attendance-count-unauthorized', 'Nghỉ KP', 'unauthorized'],
		['attendance-count-other', 'Đề xuất khác', 'other'],
		['attendance-count-online', 'Online', 'online'],
	];
	const totalHeader = header.querySelector('.attendance-total');
	labels.forEach(([className, label]) => {
		const cell = document.createElement('th');
		cell.className = `attendance-count-header ${className}`;
		cell.textContent = label;
		header.insertBefore(cell, totalHeader);
	});
	table.querySelectorAll('tr').forEach((row) => {
		if (!row.querySelector('.attendance-day') || row.querySelector('.attendance-count-cell')) return;
		const dayCells = [...row.querySelectorAll('.attendance-day')];
		const counts = {
			absent: dayCells.filter((cell) => cell.classList.contains('attendance-day-absent')).length,
			present: dayCells.filter((cell) => cell.classList.contains('attendance-day-present')).length,
			'half-day': dayCells.filter((cell) => cell.classList.contains('attendance-day-half-day')).length,
			leave: dayCells.filter((cell) => cell.classList.contains('attendance-day-leave')).length,
			unauthorized: dayCells.filter((cell) => cell.classList.contains('attendance-day-unauthorized-leave')).length,
			other: dayCells.filter((cell) => cell.classList.contains('attendance-day-other')).length,
			online: dayCells.filter((cell) => cell.classList.contains('attendance-day-online')).length,
		};
		const totalCell = row.querySelector('.attendance-total');
		const totalWorkdays = counts.present + counts['half-day'] * 0.5 + counts.leave + counts.unauthorized + counts.other + counts.online;
		if (totalCell) totalCell.textContent = totalWorkdays.toLocaleString('vi-VN', { maximumFractionDigits: 1 });
		labels.forEach(([className, key, countKey]) => {
			const cell = document.createElement('td');
			cell.className = `attendance-count-cell ${className}`;
			cell.textContent = counts[countKey];
			row.insertBefore(cell, totalCell);
		});
	});
}

let activeStatusPicker;
document.addEventListener('click', (event) => {
	if (activeStatusPicker && !activeStatusPicker.contains(event.target) && !event.target.closest('.attendance-status-editable')) {
		activeStatusPicker.remove();
		activeStatusPicker = null;
	}
});
document.addEventListener('keydown', (event) => {
	if (event.key === 'Escape' && activeStatusPicker) {
		activeStatusPicker.remove();
		activeStatusPicker = null;
	}
});

function openStatusPicker(cell, user, date, current) {
	activeStatusPicker?.remove();
	const picker = document.createElement('div');
	picker.className = 'attendance-status-picker';
	const options = [['absent', 'Không công'], ['present', 'Đã công'], ['working', 'Đang làm việc (chưa check-out)'], ['half-day', 'Làm 1/2 ngày'], ['leave', 'Nghỉ phép'], ['unauthorized-leave', 'Nghỉ KP'], ['other', 'Đề xuất khác'], ['online', 'Online']];
	picker.innerHTML = options.map(([value, label]) => `<button type="button" data-status-value="${value}"><i class="legend-dot is-pick-${value}" aria-hidden="true"></i>${label}</button>`).join('');
	document.body.append(picker);
	const box = cell.getBoundingClientRect();
	picker.style.left = `${Math.min(box.left, window.innerWidth - picker.offsetWidth - 8)}px`;
	picker.style.top = `${Math.min(box.bottom + 4, window.innerHeight - picker.offsetHeight - 8)}px`;
	activeStatusPicker = picker;
	picker.querySelectorAll('button').forEach((button) => button.addEventListener('click', async () => {
		const response = await fetch('/api/attendance-overview/status', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId: user.id, date, status: button.dataset.statusValue }) });
		if (!response.ok) return;
		user.records[date] = (await response.json()).record;
		picker.remove();
		activeStatusPicker = null;
		rerenderOverview();
	}));
}

function bindStatusEditing(usersToRender = users) {
	const selectedDate = new Date(`${monthSelect.value}-01T00:00:00`);
	const year = selectedDate.getFullYear();
	const month = selectedDate.getMonth();
	const visibleUsers = usersToRender.filter((user) => !search.value.trim() || user.name.toLowerCase().includes(search.value.trim().toLowerCase()));
	[...document.querySelectorAll('[data-attendance-overview] tr')].filter((row) => row.querySelector('.attendance-day')).forEach((row, rowIndex) => {
		const user = visibleUsers[rowIndex];
		if (!user) return;
		row.querySelectorAll('.attendance-day').forEach((cell, dayIndex) => {
			const date = `${year}-${String(month + 1).padStart(2, '0')}-${String(dayIndex + 1).padStart(2, '0')}`;
			const record = user.records?.[date];
			const current = record?.workMode === 'online' ? 'online' : ['half-day-morning', 'half-day-afternoon'].includes(record?.attendanceType) ? 'half-day' : dayStatuses.includes(record?.status) ? record.status : record?.checkIn ? 'present' : 'absent';
			cell.classList.add('attendance-status-editable');
			cell.setAttribute('title', 'Bấm để đổi trạng thái');
			cell.addEventListener('click', () => openStatusPicker(cell, user, date, current), { once: true });
		});
	});
}

function formatTime(value) { return value ? new Date(value).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : '--:--'; }
function todayKey() { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`; }
function render(usersToRender = users) { const selectedDate = new Date(`${monthSelect.value}-01T00:00:00`); const year = selectedDate.getFullYear(); const month = selectedDate.getMonth(); const days = new Date(year, month + 1, 0).getDate(); const dateKey = todayKey(); const filtered = usersToRender.filter((user) => { const query = search.value.trim().toLowerCase(); const record = user.records?.[dateKey]; const state = record?.checkOut ? 'completed' : record?.checkIn ? 'working' : 'not-checked'; return (!query || user.name.toLowerCase().includes(query)) && (statusFilter.value === 'all' || statusFilter.value === state); }); const states = users.map((user) => user.records?.[dateKey]?.checkOut ? 'completed' : user.records?.[dateKey]?.checkIn ? 'working' : 'not-checked'); document.querySelector('[data-admin-total]').textContent = users.length; document.querySelector('[data-admin-checked-in]').textContent = states.filter((s) => s !== 'not-checked').length; document.querySelector('[data-admin-completed]').textContent = states.filter((s) => s === 'completed').length; document.querySelector('[data-admin-not-checked]').textContent = states.filter((s) => s === 'not-checked').length; const headers = Array.from({ length: days }, (_, i) => { const date = new Date(year, month, i + 1); const weekday = date.toLocaleDateString('vi-VN', { weekday: 'short' }).replace('.', '').toUpperCase(); return `<th><span>${i + 1}</span><small>${weekday}</small></th>`; }).join(''); const rows = filtered.map((user, i) => { const cells = Array.from({ length: days }, (_, day) => { const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(day + 1).padStart(2, '0')}`; const date = new Date(year, month, day + 1); const record = user.records?.[key]; const counted = record?.checkIn && (record.checkOut || record.halfDayApproved); const isToday = key === new Date().toLocaleDateString('sv-SE'); const pendingOut = record?.checkIn && !counted; const mark = counted ? 'X' : pendingOut ? (isToday ? '…' : '!') : date > new Date() ? '' : 'K'; const type = counted ? 'present' : pendingOut ? (isToday ? 'working' : 'no-checkout') : mark ? 'absent' : 'future'; return `<td class="attendance-day attendance-day-${type}">${mark}</td>`; }).join(''); const total = Object.values(user.records || {}).filter((record) => record.checkIn && (record.checkOut || record.halfDayApproved) && record.date?.startsWith(monthSelect.value)).length; return `<tr><td class="attendance-index">${i + 1}</td><td class="attendance-person"><strong>${user.name}</strong></td>${cells}<td class="attendance-total">${total}</td></tr>`; }).join(''); list.innerHTML = `<thead><tr><th class="attendance-index">STT</th><th class="attendance-person">Nhân viên</th>${headers}<th class="attendance-total">Tổng ngày</th></tr></thead><tbody>${rows || '<tr><td colspan="100">Không tìm thấy nhân viên phù hợp.</td></tr>'}</tbody>`; }
async function load() {
	const sequence = ++overviewLoadSequence;
	if (exportButton) exportButton.disabled = true;
	const requestedMonth = reportMode === 'late' ? monthSelect.value.slice(0, 7) : monthSelect.value;
	const period = reportMode === 'online' ? `from=${onlineFilter.from}&to=${onlineFilter.to}` : `month=${requestedMonth}`;
	const response = await fetch(`/api/attendance-overview?${period}&report=${reportMode || 'overview'}`, { cache: 'no-store' });
	if (!response.ok) throw new Error('Bạn không có quyền xem tổng quan nhân sự.');
	const overviewData = await response.json();
	if (sequence !== overviewLoadSequence) return;
	users = overviewData.users || [];
	lateProposalReviewStatuses = new Map((overviewData.lateProposalReviews || []).map(({ userId, date, status }) => [`${userId}:${date}`, status]));
	if (reportMode === 'late') {
		renderLateReport();
	} else {
		rerenderOverview();
		if (!lateReport.hidden) {
			if (reportMode === 'online') renderOnlineReport();
			else renderLateReport();
		}
		if (exportButton) exportButton.disabled = false;
	}
	window.GusaReportNotifications?.markSeen(overviewData.reportNotificationSnapshot);
}
const now = new Date();
if (reportMode === 'late') {
	monthSelect.closest('.attendance-month')?.childNodes.forEach((node) => {
		if (node.nodeType === Node.TEXT_NODE && node.textContent.trim()) node.textContent = 'Ngày';
	});
	monthSelect.setAttribute('aria-label', 'Chọn ngày báo cáo đi trễ');
	for (let daysAgo = 0; daysAgo <= 30; daysAgo += 1) {
		const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo);
		const value = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
		const label = daysAgo === 0 ? 'Hôm nay' : `${daysAgo} ngày trước`;
		monthSelect.append(new Option(`${label} · ${date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })}`, value));
	}
	monthSelect.value = todayKey();
} else {
	for (let i = 0; i < 12; i += 1) {
		const date = new Date(now.getFullYear(), now.getMonth() - i, 1);
		monthSelect.append(new Option(date.toLocaleDateString('vi-VN', { month: 'long', year: 'numeric' }), `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`));
	}
	monthSelect.value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}
function rerenderOverview() { const selected = statusFilter.value; const selectedDate = new Date(`${monthSelect.value}-01T00:00:00`); const year = selectedDate.getFullYear(); const month = selectedDate.getMonth(); const days = new Date(year, month + 1, 0).getDate(); const filteredUsers = selected === 'all' ? users : users.filter((user) => Array.from({ length: days }, (_, index) => { const date = new Date(year, month, index + 1); if (date > new Date() || date.getDay() === 0 || date.getDay() === 6) return false; const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(index + 1).padStart(2, '0')}`; const record = user.records?.[key]; const state = record?.workMode === 'online' ? 'online' : dayStatuses.includes(record?.status) ? record.status : ['half-day-morning', 'half-day-afternoon'].includes(record?.attendanceType) ? 'half-day' : record?.checkIn ? 'present' : 'absent'; return state === selected; }).some(Boolean)); statusFilter.value = 'all'; updateStatusKpis(); render(filteredUsers); statusFilter.value = selected; decorateAttendanceDots(); applySpecialAttendanceStatuses(filteredUsers); addStatusCountColumns(); bindStatusEditing(filteredUsers); }
monthSelect.addEventListener('change', async () => { try { await load(); if (!lateReport.hidden) { if (reportMode === 'online') renderOnlineReport(); else renderLateReport(); } } catch (error) { console.error('Không thể tải bảng chấm công:', error); alert(error.message || 'Không thể tải dữ liệu chấm công.'); } }); search.addEventListener('input', rerenderOverview); statusFilter.addEventListener('change', rerenderOverview);
if (reportMode === 'online') window.gusaAutoRefresh(() => load(), ['attendance']);
fetch('/api/me', { cache: 'no-store' }).then((r) => r.json()).then(({ user }) => { const isAdmin = user?.role === 'admin' || user?.role === 'ceo' || user?.role === 'hr'; document.querySelectorAll('a[href="attendance-overview.html?report=online"], a[href="attendance-overview.html?report=late"], a[href="attendance-overview.html"]').forEach((link) => { link.hidden = !isAdmin; }); if (!user || !isAdmin) throw new Error('Bạn không có quyền xem tổng quan nhân sự.'); document.querySelectorAll('[data-user-name]').forEach((e) => { e.textContent = user.name || user.email; }); document.querySelectorAll('[data-user-role]').forEach((e) => { e.textContent = user.role === 'ceo' ? 'CEO' : 'Quản trị viên'; }); return load(); }).catch((error) => { list.innerHTML = `<tbody><tr><td>${error.message}</td></tr></tbody>`; });
