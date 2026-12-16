const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Readable } = require('node:stream');
const { createWorkReports } = require('../work-reports');

// Employees create their own plans (one-off or daily) with the template item types; Admin/CEO see everyone's.
test('self-made plans show up to submit, track status and stay out of the admin template list', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'gusa-work-plans-'));
  const people = new Map([
    ['a', { id: 'a', name: 'An', status: 'active' }],
    ['b', { id: 'b', name: 'Bình', status: 'active' }],
    ['boss', { id: 'boss', name: 'Sếp', status: 'active' }],
  ]);
  let current = people.get('a');
  let day = '2026-11-03';
  let minutes = 9 * 60;
  let response;
  const reports = createWorkReports({
    dataPath: (name) => path.join(directory, name), users: people, getCurrentUser: () => current, isManagementUser: (user) => user.id === 'boss',
    sendJson: (res, status, body) => { response = { status, body }; }, send: (res, status, body) => { response = { status, body }; },
    getUserKey: (item) => item.id, getLocalDateKey: (date) => (date ? date.toISOString().slice(0, 10) : day), getLocalMinutes: () => minutes, now: () => Date.parse(`${day}T02:00:00Z`),
  });
  const call = async (method, url, payload) => {
    const req = Readable.from(payload ? [JSON.stringify(payload)] : []);
    Object.assign(req, { method, url });
    response = undefined;
    await reports.handle(req, {});
    return response;
  };
  const items = [{ id: 'proof', label: 'Ảnh kết quả', type: 'photo', required: true }, { id: 'count', label: 'Số khách đã gọi', type: 'number', required: true }];
  try {
    // Validation: a one-off plan needs a due day that is not in the past.
    assert.equal((await call('POST', '/api/work-reports/plans', { name: 'X', items, schedule: { frequency: 'once', dueDate: '2026-11-01' } })).status, 400);
    assert.match((await call('POST', '/api/work-reports/plans', { name: '', items, schedule: { frequency: 'once', dueDate: '2026-11-05' } })).body, /tên công việc/);

    const once = (await call('POST', '/api/work-reports/plans', { name: 'Gọi lại khách cũ', deadline: '17:00', required: true, items, schedule: { frequency: 'once', dueDate: '2026-11-05' } })).body.plan;
    assert.equal(once.status, 'pending');
    assert.deepEqual(once.schedule, { frequency: 'once', startDate: '2026-11-03', dueDate: '2026-11-05' });
    const optional = (await call('POST', '/api/work-reports/plans', { name: 'Đọc tài liệu', deadline: '12:00', required: false, items: [{ id: 'ok', label: 'Đã đọc', type: 'check' }], schedule: { frequency: 'once', dueDate: '2026-11-03' } })).body.plan;
    assert.equal(optional.optional, true);
    const daily = (await call('POST', '/api/work-reports/plans', { name: 'Dọn kệ', deadline: '18:00', items: [{ id: 'ok', label: 'Xong', type: 'check', required: true }], schedule: { frequency: 'daily', weekdays: [1, 2, 3, 4, 5, 6, 7] } })).body.plan;
    assert.equal(daily.schedule.frequency, 'daily');

    // They are due in "Cần nộp" like any report, from today until the due day.
    const due = (await call('GET', '/api/work-reports/today')).body.items.map((item) => item.template.name).sort();
    assert.deepEqual(due, ['Dọn kệ', 'Gọi lại khách cũ', 'Đọc tài liệu'].sort());
    assert.equal((await call('POST', '/api/work-reports', { templateId: daily.id, answers: [{ itemId: 'ok', checked: true }] })).status, 201);

    // Someone else cannot edit or delete it; it never appears for them.
    current = people.get('b');
    assert.equal((await call('POST', '/api/work-reports/plans', { id: once.id, name: 'Đổi', items, schedule: { frequency: 'once', dueDate: '2026-11-05' } })).status, 404);
    assert.equal((await call('DELETE', `/api/work-reports/plans/${once.id}`)).status, 404);
    assert.equal((await call('GET', '/api/work-reports/today')).body.items.length, 0);
    assert.equal((await call('GET', '/api/work-reports/plans/all')).status, 403);

    // Next day after the optional plan's deadline: it is "skipped", not "missing"; the one-off is still open.
    current = people.get('a');
    day = '2026-11-04';
    const mine = Object.fromEntries((await call('GET', '/api/work-reports/plans')).body.plans.map((plan) => [plan.name, plan]));
    assert.equal(mine['Đọc tài liệu'].status, 'skipped');
    assert.equal(mine['Gọi lại khách cũ'].status, 'pending');
    assert.equal(mine['Dọn kệ'].status, 'pending');
    assert.equal(mine['Dọn kệ'].done, 1);
    const history = (await call('GET', '/api/work-reports/history')).body.rows;
    assert.equal(history.find((row) => row.templateName === 'Đọc tài liệu').status, 'skipped');
    assert.equal(history.find((row) => row.templateName === 'Đọc tài liệu').selfPlan, true);

    // After its due day a required one-off plan left undone is "missing".
    day = '2026-11-06';
    const later = Object.fromEntries((await call('GET', '/api/work-reports/plans')).body.plans.map((plan) => [plan.name, plan]));
    assert.equal(later['Gọi lại khách cũ'].status, 'missing');
    assert.equal(later['Dọn kệ'].due, 3);

    // Admin/CEO: every self plan with its owner; not in Mẫu báo cáo or Theo dõi; can delete it.
    current = people.get('boss');
    const all = (await call('GET', '/api/work-reports/plans/all')).body.plans;
    assert.equal(all.length, 3);
    assert.equal(all[0].owner.name, 'An');
    // Dashboard, mặc định tháng này (01/11 – 30/11): theo ngày, theo tuần (thứ 2 – CN) và theo người (chỉ kỳ đã đến hạn).
    const { stats } = (await call('GET', '/api/work-reports/plans/all')).body;
    const byDay = Object.fromEntries(stats.daily.map((item) => [item.date, [item.onTime, item.late, item.missing, item.pending]]));
    assert.deepEqual([stats.from, stats.to, stats.daily.length], ['2026-11-01', '2026-11-30', 30]);
    assert.deepEqual([byDay['2026-11-03'], byDay['2026-11-04'], byDay['2026-11-05'], byDay['2026-11-06']], [[1, 0, 0, 0], [0, 0, 1, 0], [0, 0, 2, 0], [0, 0, 0, 1]]);
    assert.deepEqual(stats.weeks.map((week) => week.start), ['2026-10-26', '2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30']);
    assert.deepEqual(stats.weeks[1], { start: '2026-11-02', end: '2026-11-08', onTime: 1, late: 0, missing: 3, pending: 3 });
    assert.deepEqual(stats.people, [{ id: 'a', onTime: 1, late: 0, missing: 3, skipped: 1 }]);
    // Một khoảng tùy chọn chỉ tính các kỳ trong khoảng đó.
    const picked = (await call('GET', '/api/work-reports/plans/all?from=2026-11-05&to=2026-11-04')).body.stats;
    assert.deepEqual([picked.from, picked.to, picked.daily.length], ['2026-11-04', '2026-11-05', 2]);
    assert.deepEqual(picked.people, [{ id: 'a', onTime: 0, late: 0, missing: 3, skipped: 0 }]);
    assert.equal((await call('GET', '/api/work-reports/templates')).body.templates.length, 0);
    assert.equal((await call('GET', '/api/work-reports/overview?from=2026-11-03&to=2026-11-06')).body.rows.length, 0);
    assert.equal((await call('POST', '/api/work-reports/templates', { id: once.id, name: 'Hack', targets: { userIds: ['boss'] }, items })).status, 400);
    assert.equal((await call('DELETE', `/api/work-reports/plans/${optional.id}`)).status, 200);
    assert.equal((await call('GET', '/api/work-reports/plans/all')).body.plans.length, 2);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
