const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createWorkReports } = require('../work-reports');

test('history lists submitted, late, missed and open periods since each template was created', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'gusa-work-history-'));
  const user = { id: 'a', name: 'A', status: 'active' };
  const items = [{ id: 'x', label: 'X', type: 'text' }];
  fs.writeFileSync(path.join(directory, 'work-report-templates.json'), JSON.stringify([
    { id: 'daily', name: 'Ngày', deadline: '18:00', createdAt: '2026-10-30T02:00:00Z', targets: { userIds: ['a'] }, schedule: { frequency: 'daily', weekdays: [1, 2, 3, 4, 5, 6, 7] }, items },
    { id: 'legacy', name: 'Cũ', deadline: '18:00', updatedAt: '2026-11-02T08:00:00Z', targets: { userIds: ['a'] }, schedule: { frequency: 'daily', weekdays: [1, 2, 3, 4, 5, 6, 7] }, items },
    { id: 'weekly', name: 'Tuần', deadline: '18:00', createdAt: '2026-10-20T02:00:00Z', targets: { userIds: ['a'] }, schedule: { frequency: 'weekly', weekday: 6 }, items },
  ]));
  fs.writeFileSync(path.join(directory, 'work-reports.json'), JSON.stringify([
    { id: 'r1', userId: 'a', date: '2026-10-31', templateId: 'daily', templateName: 'Ngày', periodKey: 'D:2026-10-31', late: false, submittedAt: '2026-10-31T09:00:00Z', answers: [] },
    { id: 'r2', userId: 'a', date: '2026-11-01', templateId: 'daily', templateName: 'Ngày', periodKey: 'D:2026-11-01', late: true, submittedAt: '2026-11-01T13:00:00Z', answers: [] },
    { id: 'r3', userId: 'a', date: '2026-10-28', templateId: 'gone', templateName: 'Mẫu đã xóa', periodKey: 'D:2026-10-28', late: false, submittedAt: '2026-10-28T09:00:00Z', answers: [] },
  ]));
  let requestUrl = '/api/work-reports/history';
  let response;
  const reports = createWorkReports({
    dataPath: (name) => path.join(directory, name), users: new Map([['a', user]]), getCurrentUser: () => user, isManagementUser: () => false,
    sendJson: (res, status, body) => { response = { status, body }; }, send: (res, status, body) => { response = { status, body }; },
    getUserKey: (item) => item.id, getLocalDateKey: (date) => (date ? date.toISOString().slice(0, 10) : '2026-11-03'), getLocalMinutes: () => 10 * 60,
  });
  try {
    await reports.handle({ url: requestUrl, method: 'GET' }, {});
    assert.equal(response.status, 200);
    const byKey = Object.fromEntries(response.body.rows.map((row) => [`${row.templateId}|${row.periodKey}`, row.status]));
    assert.equal(byKey['daily|D:2026-11-03'], 'pending');
    assert.equal(byKey['daily|D:2026-11-02'], 'missing');
    assert.equal(byKey['daily|D:2026-11-01'], 'late');
    assert.equal(byKey['daily|D:2026-10-31'], 'submitted');
    assert.equal(byKey['daily|D:2026-10-30'], 'missing');
    assert.equal(byKey['daily|D:2026-10-29'], undefined);
    // One row per week: this week's report is not due until Saturday, last week's was missed.
    assert.equal(byKey['weekly|W:2026-11-02'], undefined);
    assert.equal(byKey['weekly|W:2026-10-26'], 'missing');
    assert.equal(byKey['weekly|W:2026-10-19'], 'missing');
    assert.equal(byKey['gone|D:2026-10-28'], 'submitted');
    // A template saved before createdAt existed counts from its last save, not 30 days back.
    assert.equal(byKey['legacy|D:2026-11-02'], 'missing');
    assert.equal(byKey['legacy|D:2026-11-01'], undefined);
    assert.equal(response.body.rows[0].dueDate, '2026-11-03');
  } finally {
    fs.rmSync(directory, { recursive: true });
  }
});

test('overview covers a date range: one row per person, template and period', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'gusa-work-range-'));
  const user = { id: 'a', name: 'A', status: 'active' };
  const items = [{ id: 'x', label: 'X', type: 'text' }];
  fs.writeFileSync(path.join(directory, 'work-report-templates.json'), JSON.stringify([
    { id: 'daily', name: 'Ngày', deadline: '18:00', createdAt: '2026-11-01T02:00:00Z', targets: { userIds: ['a'] }, schedule: { frequency: 'daily', weekdays: [1, 2, 3, 4, 5, 6, 7] }, items },
    { id: 'weekly', name: 'Tuần', deadline: '18:00', createdAt: '2026-10-01T02:00:00Z', targets: { userIds: ['a'] }, schedule: { frequency: 'weekly', weekday: 6 }, items },
  ]));
  fs.writeFileSync(path.join(directory, 'work-reports.json'), JSON.stringify([{ id: 'r1', userId: 'a', date: '2026-11-02', templateId: 'daily', templateName: 'Ngày', periodKey: 'D:2026-11-02', late: false, submittedAt: '2026-11-02T09:00:00Z', answers: [] }]));
  let response;
  const reports = createWorkReports({
    dataPath: (name) => path.join(directory, name), users: new Map([['a', user]]), getCurrentUser: () => user, isManagementUser: () => true,
    sendJson: (res, status, body) => { response = { status, body }; }, send: (res, status, body) => { response = { status, body }; },
    getUserKey: (item) => item.id, getLocalDateKey: (date) => (date ? date.toISOString().slice(0, 10) : '2026-11-03'), getLocalMinutes: () => 10 * 60,
  });
  try {
    await reports.handle({ url: '/api/work-reports/overview?from=2026-11-03&to=2026-10-30', method: 'GET' }, {});
    assert.equal(response.body.from, '2026-10-30');
    assert.equal(response.body.to, '2026-11-03');
    const rows = response.body.rows.map((row) => `${row.templateName}|${row.dueDate}|${row.status}`).sort();
    assert.deepEqual(rows, [
      'Ngày|2026-11-01|missing', 'Ngày|2026-11-02|submitted', 'Ngày|2026-11-03|upcoming',
      'Tuần|2026-10-31|missing', 'Tuần|2026-11-07|upcoming',
    ]);
  } finally {
    fs.rmSync(directory, { recursive: true });
  }
});

test('KPI summary: only KPI templates, submission rate and number items against their target', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'gusa-work-kpi-'));
  const people = new Map([['a', { id: 'a', name: 'A', status: 'active' }], ['b', { id: 'b', name: 'B', status: 'active' }]]);
  fs.writeFileSync(path.join(directory, 'work-report-templates.json'), JSON.stringify([
    { id: 'kpi', name: 'KPI bán hàng', kpi: true, deadline: '18:00', createdAt: '2026-11-01T02:00:00Z', targets: { userIds: ['a', 'b'] }, schedule: { frequency: 'daily', weekdays: [1, 2, 3, 4, 5, 6, 7] }, items: [{ id: 'sales', label: 'Doanh thu', type: 'number', target: 100 }, { id: 'note', label: 'Ghi chú', type: 'text' }] },
    { id: 'plain', name: 'Báo cáo thường', deadline: '18:00', createdAt: '2026-11-01T02:00:00Z', targets: { userIds: ['a'] }, schedule: { frequency: 'daily', weekdays: [1, 2, 3, 4, 5, 6, 7] }, items: [{ id: 'x', label: 'X', type: 'number' }] },
  ]));
  const report = (id, date, value, late) => ({ id, userId: 'a', date, templateId: 'kpi', templateName: 'KPI bán hàng', periodKey: `D:${date}`, late, submittedAt: `${date}T09:00:00Z`, answers: [{ itemId: 'sales', type: 'number', value }, { itemId: 'note', type: 'text', value: 'ok' }] });
  fs.writeFileSync(path.join(directory, 'work-reports.json'), JSON.stringify([report('r1', '2026-11-01', 80, false), report('r2', '2026-11-02', 120, true)]));
  let response;
  const build = (viewer, manager) => createWorkReports({
    dataPath: (name) => path.join(directory, name), users: people, getCurrentUser: () => viewer, isManagementUser: () => manager,
    sendJson: (res, status, body) => { response = { status, body }; }, send: (res, status, body) => { response = { status, body }; },
    getUserKey: (item) => item.id, getLocalDateKey: (date) => (date ? date.toISOString().slice(0, 10) : '2026-11-03'), getLocalMinutes: () => 10 * 60,
  });
  try {
    await build(people.get('a'), true).handle({ url: '/api/work-reports/kpi?month=2026-11', method: 'GET' }, {});
    assert.equal(response.body.people.length, 2);
    const a = response.body.people.find((person) => person.userId === 'a');
    assert.deepEqual(a.templates.map((template) => template.templateName), ['KPI bán hàng']);
    const [entry] = a.templates;
    assert.deepEqual([entry.due, entry.submitted, entry.late], [3, 2, 1]);
    // The month adds up its reports: 80 + 120 = 200 against a monthly target of 100.
    assert.deepEqual(entry.metrics, [{ itemId: 'sales', label: 'Doanh thu', kpiType: 'count', direction: 'higher', kpiMax: null, count: 2, total: 200, base: null, average: 100, target: 100, achieved: 200, weight: null, points: null, cap: 100 }]);
    assert.equal(entry.kpiPercent, 100);
    assert.deepEqual(entry.reports.map((item) => item.values.sales), [80, 120]);
    // The personal Lương & KPI page asks for scope=me: an Admin then sees only themself.
    await build(people.get('a'), true).handle({ url: '/api/work-reports/kpi?month=2026-11&scope=me', method: 'GET' }, {});
    assert.deepEqual(response.body.people.map((person) => person.userId), ['a']);
    assert.equal(response.body.canManage, false);
    // Employees only see their own KPI.
    await build(people.get('b'), false).handle({ url: '/api/work-reports/kpi?month=2026-11', method: 'GET' }, {});
    assert.deepEqual(response.body.people.map((person) => person.userId), ['b']);
    assert.equal(response.body.canManage, false);
  } finally {
    fs.rmSync(directory, { recursive: true });
  }
});

test('history starts from "Áp dụng từ ngày" when Admin set one, otherwise from the day the template was created', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'gusa-work-start-'));
  const person = { id: 'a', name: 'A', status: 'active' };
  const monthly = (id, schedule) => ({ id, name: id, deadline: '21:00', createdAt: '2026-11-03T03:00:00Z', targets: { userIds: ['a'] }, schedule: { frequency: 'monthly', monthDay: 28, ...schedule }, items: [{ id: 'x', label: 'X', type: 'text' }] });
  fs.writeFileSync(path.join(directory, 'work-report-templates.json'), JSON.stringify([
    monthly('backdated', { startDate: '2026-10-01', endDate: '2026-10-30' }),
    monthly('new', {}),
  ]));
  fs.writeFileSync(path.join(directory, 'work-reports.json'), '[]');
  let response;
  const reports = createWorkReports({
    dataPath: (name) => path.join(directory, name), users: new Map([['a', person]]), getCurrentUser: () => person, isManagementUser: () => false,
    sendJson: (res, status, body) => { response = { status, body }; }, send: (res, status, body) => { response = { status, body }; },
    getUserKey: (item) => item.id, getLocalDateKey: (date) => (date ? date.toISOString().slice(0, 10) : '2026-11-03'), getLocalMinutes: () => 10 * 60,
  });
  try {
    await reports.handle({ url: '/api/work-reports/history', method: 'GET' }, {});
    assert.deepEqual(response.body.rows.map((row) => [row.templateId, row.periodKey, row.status]), [['backdated', 'M:2026-10', 'missing']]);
  } finally {
    fs.rmSync(directory, { recursive: true });
  }
});

test('a report past its deadline stays "overdue" while its period runs, then becomes "missing"', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'gusa-work-overdue-'));
  const person = { id: 'a', name: 'A', status: 'active' };
  fs.writeFileSync(path.join(directory, 'work-report-templates.json'), JSON.stringify([
    { id: 'kpi', name: 'KPI', deadline: '21:00', createdAt: '2026-11-01T00:00:00Z', targets: { userIds: ['a'] }, schedule: { frequency: 'monthly', monthDay: 28, openDay: 27 }, items: [{ id: 'x', label: 'X', type: 'text' }] },
  ]));
  fs.writeFileSync(path.join(directory, 'work-reports.json'), '[]');
  let today = '2026-11-29';
  let response;
  const reports = createWorkReports({
    dataPath: (name) => path.join(directory, name), users: new Map([['a', person]]), getCurrentUser: () => person, isManagementUser: () => true,
    sendJson: (res, status, body) => { response = { status, body }; }, send: (res, status, body) => { response = { status, body }; },
    getUserKey: (item) => item.id, getLocalDateKey: (date) => (date ? date.toISOString().slice(0, 10) : today), getLocalMinutes: () => 10 * 60,
  });
  const statuses = async (url) => { await reports.handle({ url, method: 'GET' }, {}); return response.body.rows.filter((row) => row.periodLabel === 'Tháng 11/2026').map((row) => row.status); };
  try {
    assert.deepEqual(await statuses('/api/work-reports/history'), ['overdue']);
    assert.deepEqual(await statuses('/api/work-reports/overview?from=2026-11-28&to=2026-11-29'), ['overdue']);
    today = '2026-12-01';
    assert.deepEqual(await statuses('/api/work-reports/history'), ['missing']);
    assert.deepEqual(await statuses('/api/work-reports/overview?from=2026-11-28&to=2026-11-30'), ['missing']);
  } finally {
    fs.rmSync(directory, { recursive: true });
  }
});

test("KPI score follows the KPI sheet: completion rate per item, points from điểm chuẩn capped at 100%, KPI % = Σ points", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "gusa-work-kpi-score-"));
  const person = { id: "a", name: "A", status: "active" };
  const items = [
    { id: "views", label: "Số lượt hiển thị website", type: "number", target: 87000, weight: 15 },
    { id: "seo", label: "Số từ khóa SEO đạt TOP 10", type: "number", target: 10, weight: 25 },
    { id: "posts", label: "Số bài đăng Web & Google Map", type: "number", target: 53, weight: 30 },
    { id: "projects", label: "Tỷ lệ hoàn thành dự án", type: "number", kpiType: "ratio", target: 96, weight: 20 },
    { id: "other", label: "Tỷ lệ hoàn thành việc khác", type: "number", kpiType: "ratio", target: 98, weight: 5 },
    { id: "ontime", label: "Tỷ lệ báo cáo đúng hạn", type: "number", kpiType: "ratio", target: 96, weight: 5 },
  ];
  fs.writeFileSync(path.join(directory, "work-report-templates.json"), JSON.stringify([{ id: "mkt", name: "KPI Marketing", kpi: true, deadline: "21:00", createdAt: "2026-11-01T00:00:00Z", targets: { userIds: ["a"] }, schedule: { frequency: "monthly", monthDay: 28 }, items }]));
  const answers = [["views", 73810], ["seo", 9], ["posts", 53], ["projects", 4, 4], ["other", 3, 3], ["ontime", 1, 1]].map(([itemId, value, total]) => ({ itemId, type: "number", value, ...(total ? { total } : {}) }));
  fs.writeFileSync(path.join(directory, "work-reports.json"), JSON.stringify([{ id: "r", userId: "a", date: "2026-11-28", templateId: "mkt", templateName: "KPI Marketing", periodKey: "M:2026-11", late: false, submittedAt: "2026-11-28T09:00:00Z", answers }]));
  let response;
  const reports = createWorkReports({
    dataPath: (name) => path.join(directory, name), users: new Map([["a", person]]), getCurrentUser: () => person, isManagementUser: () => true,
    sendJson: (res, status, body) => { response = { status, body }; }, send: (res, status, body) => { response = { status, body }; },
    getUserKey: (item) => item.id, getLocalDateKey: (date) => (date ? date.toISOString().slice(0, 10) : "2026-11-30"), getLocalMinutes: () => 22 * 60,
  });
  try {
    await reports.handle({ url: "/api/work-reports/kpi?month=2026-11", method: "GET" }, {});
    const [entry] = response.body.people[0].templates;
    assert.deepEqual(entry.metrics.map((metric) => [metric.itemId, metric.achieved, metric.points]), [["views", 85, 13], ["seo", 90, 23], ["posts", 100, 30], ["projects", 104, 20], ["other", 102, 5], ["ontime", 104, 5]]);
    assert.deepEqual([entry.score, entry.weightTotal, entry.kpiPercent], [96, 100, 96]);
  } finally {
    fs.rmSync(directory, { recursive: true });
  }
});

test("KPI approval: hidden from the person until approved; a revision reopens the report even after its month", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "gusa-work-kpi-approval-"));
  const staff = { id: "a", name: "A", status: "active" };
  const boss = { id: "boss", name: "Sếp", status: "active", role: "admin" };
  fs.writeFileSync(path.join(directory, "work-report-templates.json"), JSON.stringify([{ id: "mkt", name: "KPI Marketing", kpi: true, deadline: "21:00", createdAt: "2026-11-01T00:00:00Z", targets: { userIds: ["a"] }, schedule: { frequency: "monthly", monthDay: 28 }, items: [{ id: "views", label: "Lượt xem", type: "number", target: 100, weight: 100 }] }]));
  fs.writeFileSync(path.join(directory, "work-reports.json"), JSON.stringify([{ id: "r", userId: "a", date: "2026-11-27", templateId: "mkt", templateName: "KPI Marketing", periodKey: "M:2026-11", periodLabel: "Tháng 11/2026", late: false, submittedAt: "2026-11-27T09:00:00Z", updatedAt: "2026-11-27T09:00:00Z", answers: [{ itemId: "views", type: "number", value: 80 }] }]));
  let viewer = staff;
  let today = "2026-11-30";
  let tick = 0;
  let response;
  const sent = [];
  const reports = createWorkReports({
    dataPath: (name) => path.join(directory, name), users: new Map([["a", staff], ["boss", boss]]), getCurrentUser: () => viewer, isManagementUser: (user) => user?.role === "admin",
    sendJson: (res, status, body) => { response = { status, body }; }, send: (res, status, body) => { response = { status, body }; },
    getUserKey: (item) => item.id, getLocalDateKey: (date) => (date ? date.toISOString().slice(0, 10) : today), getLocalMinutes: () => 10 * 60,
    notify: async (people, message) => { sent.push([people.map((person) => person.id), message.title]); },
    now: () => Date.parse(`${today}T10:00:00Z`) + (tick += 1000),
  });
  const call = (url, method = "GET", payload) => reports.handle(Object.assign((async function* () { if (payload) yield JSON.stringify(payload); })(), { url, method }), {});
  const mine = async () => { viewer = staff; await call("/api/work-reports/kpi?month=2026-11&scope=me"); return response.body.people[0].templates[0]; };
  try {
    // Before approval the person sees what they submitted and its provisional scoring.
    assert.deepEqual(await mine().then((entry) => [entry.approval.status, entry.hidden, entry.metrics[0].total, entry.metrics[0].achieved, entry.metrics[0].points, entry.kpiPercent, entry.reports.length]), ["pending", true, 80, 80, 80, 80, 1]);
    viewer = boss;
    await call("/api/work-reports/kpi?month=2026-11");
    assert.deepEqual(response.body.people[0].templates[0].kpiPercent, 80);
    // Sent back after the month has ended.
    today = "2026-12-02";
    await call("/api/work-reports/kpi/approval", "POST", { userId: "a", templateId: "mkt", month: "2026-11", action: "revision" });
    assert.equal(response.status, 400);
    await call("/api/work-reports/kpi/approval", "POST", { userId: "a", templateId: "mkt", month: "2026-11", action: "revision", note: "Lượt xem sai, kiểm tra lại" });
    assert.equal(response.body.person.templates[0].approval.status, "revision");
    viewer = staff;
    await call("/api/work-reports/today");
    const reopened = response.body.items.find((item) => item.period.key === "M:2026-11");
    assert.equal(reopened.revision.note, "Lượt xem sai, kiểm tra lại");
    await call("/api/work-reports", "POST", { templateId: "mkt", periodKey: "M:2026-11", answers: [{ itemId: "views", value: 95 }] });
    assert.equal(response.status, 200);
    assert.equal(response.body.report.date, "2026-11-27");
    assert.deepEqual(await mine().then((entry) => [entry.approval.status, entry.hidden]), ["pending", true]);
    await call("/api/work-reports/today");
    assert.equal(response.body.items.some((item) => item.period.key === "M:2026-11"), false);
    viewer = boss;
    await call("/api/work-reports/kpi/approval", "POST", { userId: "a", templateId: "mkt", month: "2026-11", action: "approve" });
    assert.deepEqual(await mine().then((entry) => [entry.approval.status, entry.hidden, entry.kpiPercent]), ["approved", undefined, 95]);
    viewer = staff;
    await call("/api/work-reports/kpi/approval", "POST", { userId: "a", templateId: "mkt", month: "2026-11", action: "approve" });
    assert.equal(response.status, 403);
    assert.deepEqual(sent.map(([people, title]) => [people.join(), title]), [["a", "KPI cần chỉnh sửa"], ["a", "KPI đã được duyệt"]]);
  } finally {
    fs.rmSync(directory, { recursive: true });
  }
});

test("an item may count beyond its target up to its own cap", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "gusa-work-kpi-exceed-"));
  const person = { id: "a", name: "A", status: "active" };
  fs.writeFileSync(path.join(directory, "work-report-templates.json"), JSON.stringify([{ id: "t", name: "KPI", kpi: true, deadline: "21:00", createdAt: "2026-11-01T00:00:00Z", targets: { userIds: ["a"] }, schedule: { frequency: "monthly", monthDay: 28 }, items: [
    { id: "web", label: "Web", type: "number", target: 80000, weight: 90, maxRate: 120 },
    { id: "seo", label: "SEO", type: "number", target: 10, weight: 10 },
  ] }]));
  fs.writeFileSync(path.join(directory, "work-reports.json"), JSON.stringify([{ id: "r", userId: "a", date: "2026-11-28", templateId: "t", templateName: "KPI", periodKey: "M:2026-11", late: false, submittedAt: "2026-11-28T09:00:00Z", answers: [{ itemId: "web", type: "number", value: 90000 }, { itemId: "seo", type: "number", value: 15 }] }]));
  let response;
  const reports = createWorkReports({
    dataPath: (name) => path.join(directory, name), users: new Map([["a", person]]), getCurrentUser: () => person, isManagementUser: () => true,
    sendJson: (res, status, body) => { response = { status, body }; }, send: (res, status, body) => { response = { status, body }; },
    getUserKey: (item) => item.id, getLocalDateKey: (date) => (date ? date.toISOString().slice(0, 10) : "2026-11-30"), getLocalMinutes: () => 22 * 60,
  });
  try {
    await reports.handle({ url: "/api/work-reports/kpi?month=2026-11", method: "GET" }, {});
    const [entry] = response.body.people[0].templates;
    // Web 113% counts in full (cap 120%) → 90 × 113% = 102; SEO 150% stays at 100% → 10.
    assert.deepEqual(entry.metrics.map((metric) => [metric.achieved, metric.cap, metric.points]), [[113, 120, 102], [150, 100, 10]]);
    assert.deepEqual([entry.score, entry.weightTotal, entry.kpiPercent], [112, 100, 112]);
  } finally {
    fs.rmSync(directory, { recursive: true });
  }
});

test("inverse KPI (lower is better): rate = MAX(0, 1 + (target - value) / MAX)", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "gusa-work-kpi-inverse-"));
  const person = { id: "a", name: "A", status: "active" };
  fs.writeFileSync(path.join(directory, "work-report-templates.json"), JSON.stringify([{ id: "t", name: "KPI", kpi: true, deadline: "21:00", createdAt: "2026-11-01T00:00:00Z", targets: { userIds: ["a"] }, schedule: { frequency: "monthly", monthDay: 28 }, items: [
    { id: "errors", label: "Số lỗi", type: "number", target: 5, kpiDirection: "lower", kpiMax: 20, weight: 50, maxRate: 150 },
    { id: "late", label: "Đi trễ", type: "number", target: 2, kpiDirection: "lower", weight: 30 },
    { id: "complaints", label: "Khiếu nại", type: "number", target: 0, kpiDirection: "lower", kpiMax: 4, weight: 20 },
  ] }]));
  fs.writeFileSync(path.join(directory, "work-reports.json"), JSON.stringify([{ id: "r", userId: "a", date: "2026-11-28", templateId: "t", templateName: "KPI", periodKey: "M:2026-11", late: false, submittedAt: "2026-11-28T09:00:00Z", answers: [{ itemId: "errors", type: "number", value: 1 }, { itemId: "late", type: "number", value: 5 }, { itemId: "complaints", type: "number", value: 1 }] }]));
  let response;
  const reports = createWorkReports({
    dataPath: (name) => path.join(directory, name), users: new Map([["a", person]]), getCurrentUser: () => person, isManagementUser: () => true,
    sendJson: (res, status, body) => { response = { status, body }; }, send: (res, status, body) => { response = { status, body }; },
    getUserKey: (item) => item.id, getLocalDateKey: (date) => (date ? date.toISOString().slice(0, 10) : "2026-11-30"), getLocalMinutes: () => 22 * 60,
  });
  try {
    await reports.handle({ url: "/api/work-reports/kpi?month=2026-11", method: "GET" }, {});
    const [entry] = response.body.people[0].templates;
    // Lỗi: 1 + (5 - 1) / 20 = 120%. Trễ: MAX trống = chỉ tiêu 2 → 1 + (2 - 5) / 2 < 0 → 0%. Khiếu nại: 1 + (0 - 1) / 4 = 75%.
    assert.deepEqual(entry.metrics.map((metric) => [metric.itemId, metric.direction, metric.kpiMax, metric.achieved, metric.points]), [["errors", "lower", 20, 120, 60], ["late", "lower", 2, 0, 0], ["complaints", "lower", 4, 75, 15]]);
  } finally {
    fs.rmSync(directory, { recursive: true });
  }
});
