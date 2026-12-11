// Bảng MVGSM tổng: quản lý điền khung mục tiêu theo tháng (mục tiêu, chiến lược, hành động, người phụ trách,
// mục tiêu tháng và từng tuần). Khi lưu, mỗi người phụ trách nhận một "Báo cáo tuần MVGSM" để tự nhập kết quả;
// kết quả họ nộp được cộng ngược về bảng theo từng tuần.
// Chỉ Admin, CEO và Quản lý cấp 1 được xem và chỉnh sửa (nhân viên xem việc của mình ở Bảng công việc).
const crypto = require("crypto");
const fs = require("fs");

const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;
const source = "mvgsm";
const text = (value, max = 600) => String(value ?? "").replace(/\r\n/g, "\n").trim().slice(0, max);
const number = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(String(value).replace(/[.\s]/g, "").replace(",", "."));
  return Number.isFinite(parsed) && Math.abs(parsed) < 1e15 ? parsed : null;
};
const newId = () => crypto.randomUUID();
// Số từ ô type="number" (dấu chấm là phần thập phân).
const plainNumber = (value) => (value === null || value === undefined || value === "" || !Number.isFinite(Number(value)) ? null : Number(value));
const parseDay = (key) => new Date(`${key}T00:00:00Z`);
const addDays = (key, days) => { const date = parseDay(key); date.setUTCDate(date.getUTCDate() + days); return date.toISOString().slice(0, 10); };
const isoWeekday = (key) => parseDay(key).getUTCDay() || 7;
const short = (key) => `${key.slice(8, 10)}/${key.slice(5, 7)}`;

// Tuần của tháng theo Báo cáo tuần (thứ Hai – Chủ nhật, hạn nộp Chủ nhật): tuần thuộc tháng có Chủ nhật của nó.
// Tuần đầu có ít hơn 4 ngày trong tháng thì gộp vào tuần sau.
function monthWeeks(month) {
  const first = `${month}-01`;
  let sunday = first;
  while (isoWeekday(sunday) !== 7) sunday = addDays(sunday, 1);
  const weeks = [];
  for (let day = sunday; day.slice(0, 7) === month; day = addDays(day, 7)) {
    const monday = addDays(day, -6);
    weeks.push({ from: monday < first ? first : monday, to: day, startDate: monday, periodKeys: [`W:${monday}`] });
  }
  if (weeks.length > 1 && Number(weeks[0].to.slice(8, 10)) < 4) {
    const [head, next] = weeks.splice(0, 2);
    weeks.unshift({ from: head.from, to: next.to, startDate: head.startDate, periodKeys: [...head.periodKeys, ...next.periodKeys] });
  }
  return weeks.map((week, index) => ({ ...week, label: `Tuần ${index + 1} (${short(week.from)} – ${short(week.to)})` }));
}

function cleanBoard(input, month, userIds) {
  if (!input || typeof input !== "object") throw Object.assign(new Error("Dữ liệu bảng không hợp lệ."), { status: 400 });
  const weekCount = monthWeeks(month).length;
  const keepId = (value) => (typeof value === "string" && /^[\w-]{6,40}$/.test(value) ? value : newId());
  const sections = (Array.isArray(input.sections) ? input.sections : []).slice(0, 20).map((section) => ({
    id: keepId(section?.id),
    name: text(section?.name, 120) || "Nhóm mục tiêu",
    goals: (Array.isArray(section?.goals) ? section.goals : []).slice(0, 80).map((goal) => ({
      id: keepId(goal?.id),
      code: text(goal?.code, 40),
      name: text(goal?.name, 400),
      target: number(goal?.target),
      // Kết quả quản lý tự nhập (để trống = tự cộng từ báo cáo tuần).
      result: number(goal?.result),
      weeks: Array.from({ length: weekCount }, (_, index) => ({ target: number(goal?.weeks?.[index]?.target), result: number(goal?.weeks?.[index]?.result) })),
      actions: (Array.isArray(goal?.actions) ? goal.actions : []).slice(0, 40).map((action) => ({
        id: keepId(action?.id),
        strategy: text(action?.strategy),
        action: text(action?.action),
        ownerId: userIds.has(action?.ownerId) ? action.ownerId : "",
        partner: text(action?.partner, 160),
        target: number(action?.target),
      })),
    })),
  }));
  return { title: text(input.title, 160), sections };
}

function createMvgsm({ dataPath, users, getUserKey, getCurrentUser, isManagementUser, sendJson, send, workReports, now = () => Date.now() }) {
  const boardsPath = dataPath("mvgsm.json");
  const readBoards = () => {
    try {
      const data = JSON.parse(fs.readFileSync(boardsPath, "utf8"));
      return data && typeof data === "object" && !Array.isArray(data) ? data : {};
    } catch (error) {
      if (error.code === "ENOENT") return {};
      throw error;
    }
  };
  const writeBoards = (value) => {
    fs.writeFileSync(`${boardsPath}.tmp`, JSON.stringify(value, null, 2));
    fs.renameSync(`${boardsPath}.tmp`, boardsPath);
  };
  const canEdit = (user) => isManagementUser(user);
  const people = () => [...users.values()].filter((user) => user.status === "active").map((user) => ({ id: getUserKey(user), name: user.name || user.email, picture: user.picture || "" })).sort((a, b) => a.name.localeCompare(b.name, "vi"));
  const monthLabel = (month) => `Tháng ${Number(month.slice(5))}/${month.slice(0, 4)}`;
  // Mỗi tháng có trang "Tổng" (khóa = tháng) và các trang riêng theo phòng ban (khóa = tháng@id), như các sheet.
  const sheetPattern = /^[\w-]{1,40}$/;
  const sheetKey = (month, sheet) => (sheet ? `${month}@${sheet}` : month);
  const sheetsOf = (boards, month) => [
    { id: "", name: boards[month]?.title || "Tổng", departmentId: "" },
    ...Object.keys(boards).filter((key) => key.startsWith(`${month}@`)).map((key) => ({ id: key.slice(month.length + 1), name: boards[key].title || boards[key].sheetName || "Bảng", departmentId: boards[key].departmentId || "", createdAt: boards[key].createdAt || "" })).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
  ];
  // Gộp mọi trang của tháng: báo cáo tuần, Bảng công việc và kết quả dùng chung mục tiêu của tất cả trang.
  const combinedBoard = (month, boards = readBoards()) => {
    const sheets = sheetsOf(boards, month).filter((sheet) => boards[sheetKey(month, sheet.id)]);
    if (!sheets.length) return null;
    return { sections: sheets.flatMap((sheet) => boards[sheetKey(month, sheet.id)].sections.map((section) => (sheet.id ? { ...section, name: `${sheet.name} · ${section.name}` } : section))) };
  };
  const firstLine = (value) => String(value || "").split("\n")[0];

  // Mỗi người phụ trách: một mẫu Báo cáo tuần MVGSM, mỗi mục tiêu họ phụ trách là một ô nhập số.
  function syncTemplates(month, board) {
    const weeks = monthWeeks(month);
    const byOwner = new Map();
    for (const section of board?.sections || []) {
      for (const goal of section.goals) {
        const owners = [...new Set(goal.actions.map((action) => action.ownerId).filter(Boolean))];
        for (const ownerId of owners) {
          const actions = goal.actions.filter((action) => action.ownerId === ownerId).map((action) => action.action || action.strategy).filter(Boolean);
          const hint = [`Kết quả của riêng tuần này${goal.target !== null ? ` · mục tiêu tháng ${goal.target.toLocaleString("vi-VN")}` : ""}`, ...actions].join(" · ").slice(0, 200);
          const item = { id: goal.id, label: `${section.name}: ${goal.code ? `${goal.code}. ` : ""}${firstLine(goal.name) || "Mục tiêu"}`.slice(0, 200), type: "number", required: true, extras: [{ type: "text", required: false }], hint };
          byOwner.set(ownerId, [...(byOwner.get(ownerId) || []), item]);
        }
      }
    }
    const list = [...byOwner].map(([ownerId, items]) => ({
      id: `mvgsm-${month}-${crypto.createHash("sha1").update(ownerId).digest("hex").slice(0, 10)}`,
      name: `MVGSM · ${monthLabel(month)}`,
      targets: { departmentIds: [], positionIds: [], userIds: [ownerId] },
      schedule: { frequency: "weekly", weekday: 7, startDate: weeks[0].startDate, endDate: weeks[weeks.length - 1].to },
      items,
    }));
    workReports.syncSystemTemplates(source, month, list);
  }

  // Kết quả từng tuần của mỗi mục tiêu: cộng số người phụ trách đã nộp trong các báo cáo tuần thuộc tuần đó.
  function resultsFor(month) {
    const weeks = monthWeeks(month);
    const weekOf = new Map(weeks.flatMap((week, index) => week.periodKeys.map((key) => [key, index])));
    const templates = workReports.systemTemplates(source, month);
    const results = {};
    for (const report of workReports.reportsOfTemplates(templates.map((template) => template.id))) {
      const index = weekOf.get(report.periodKey);
      if (index === undefined) continue;
      for (const answer of report.answers || []) {
        if (typeof answer.value !== "number") continue;
        const goal = (results[answer.itemId] ||= { weeks: weeks.map(() => ({ result: null, by: [] })) });
        const cell = goal.weeks[index];
        cell.result = (cell.result || 0) + answer.value;
        cell.by.push({ userId: report.userId, name: report.userName, value: answer.value, note: answer.note || "", late: Boolean(report.late) });
      }
    }
    // Ai đã nộp / chưa nộp tuần nào: theo mẫu của từng người.
    const submitted = new Set(workReports.reportsOfTemplates(templates.map((template) => template.id)).map((report) => `${report.userId}|${weekOf.get(report.periodKey)}`));
    return { results, submitted: [...submitted] };
  }

  // ---- Bảng công việc cá nhân: việc MVGSM giao xuống + việc tự thêm, tự sắp xếp ----
  const workBoardPath = dataPath("work-board.json");
  const readWorkBoards = () => {
    try {
      const data = JSON.parse(fs.readFileSync(workBoardPath, "utf8"));
      return data && typeof data === "object" && !Array.isArray(data) ? data : {};
    } catch (error) {
      if (error.code === "ENOENT") return {};
      throw error;
    }
  };
  const writeWorkBoards = (value) => {
    fs.writeFileSync(`${workBoardPath}.tmp`, JSON.stringify(value, null, 2));
    fs.renameSync(`${workBoardPath}.tmp`, workBoardPath);
  };
  const statuses = ["todo", "doing", "done"];
  // Việc có mục tiêu số: cột tự theo số đã đạt (chưa có → Cần làm, đang có → Đang làm, đủ mục tiêu → Hoàn thành).
  const statusFor = (card) => {
    if (card.target > 0) return card.done >= card.target ? "done" : card.done > 0 ? "doing" : "todo";
    return statuses.includes(card.status) ? card.status : "todo";
  };
  // Ngày làm tự ghi theo ngày cập nhật việc (giờ máy chủ, theo múi giờ địa phương).
  const localDay = () => { const date = new Date(now()); return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const dayPattern = /^\d{4}-\d{2}-\d{2}$/;

  // Mục tiêu MVGSM giao cho một người trong tháng, kèm kết quả tuần (cả nhóm và phần của người đó).
  function assignedFor(userKey, month) {
    const board = combinedBoard(month);
    if (!board) return [];
    const weeks = monthWeeks(month);
    const { results } = resultsFor(month);
    return board.sections.flatMap((section) => section.goals.filter((goal) => goal.actions.some((action) => action.ownerId === userKey)).map((goal) => {
      const cells = weeks.map((week, index) => {
        const cell = results[goal.id]?.weeks?.[index] || { result: null, by: [] };
        const mine = cell.by.filter((entry) => entry.userId === userKey);
        return { label: week.label, target: goal.weeks?.[index]?.target ?? null, result: goal.weeks?.[index]?.result ?? cell.result, mine: mine.length ? mine.reduce((sum, entry) => sum + entry.value, 0) : null };
      });
      const reported = cells.filter((cell) => cell.result !== null);
      return {
        goalId: goal.id,
        section: section.name,
        code: goal.code,
        name: goal.name,
        target: goal.target,
        result: goal.result ?? (reported.length ? reported.reduce((sum, cell) => sum + cell.result, 0) : null),
        weeks: cells,
        actions: goal.actions.filter((action) => action.ownerId === userKey).map((action) => ({ id: action.id, strategy: action.strategy, action: action.action, partner: action.partner, target: action.target ?? null })),
      };
    }));
  }

  function workBoardFor(userKey, month) {
    const store = readWorkBoards()[userKey]?.[month] || { cards: [] };
    const assigned = assignedFor(userKey, month);
    const saved = new Map(store.cards.map((card) => [card.id, card]));
    const mvgsmCards = assigned.flatMap((goal) => goal.actions.map((action) => {
      const saved_ = saved.get(`mv:${action.id}`) || {};
      // Mục tiêu do quản lý đặt trong Bảng MVGSM được ưu tiên; nhân viên chỉ nhập số đã đạt.
      const state = action.target !== null ? { ...saved_, target: action.target } : saved_;
      return { targetLocked: action.target !== null, id: `mv:${action.id}`, origin: "mvgsm", title: action.action || action.strategy || "Hành động", detail: action.action && action.strategy ? action.strategy : "", goalId: goal.goalId, status: statusFor(state), date: state.date || "", note: state.note || "", target: state.target ?? null, done: state.done ?? null, order: state.order ?? 0 };
    }));
    const ownCards = store.cards.filter((card) => card.origin === "own").map((card) => ({ ...card, status: statusFor(card), goalId: assigned.some((goal) => goal.goalId === card.goalId) ? card.goalId : "" }));
    return { assigned, cards: [...mvgsmCards, ...ownCards], weeks: monthWeeks(month) };
  }

  async function handleWorkBoard(req, res, url, user) {
    const userKey = getUserKey(user);
    const month = url.searchParams.get("month") || new Date(now()).toISOString().slice(0, 7);
    if (!monthPattern.test(month)) return send(res, 400, "Tháng không hợp lệ."), true;
    if (req.method === "GET" && url.pathname === "/api/work-board") {
      const requested = url.searchParams.get("user");
      const viewing = requested && canEdit(user) ? requested : userKey;
      const person = people().find((item) => item.id === viewing);
      if (!person) return send(res, 404, "Không tìm thấy nhân viên."), true;
      return sendJson(res, 200, { month, user: person, own: viewing === userKey, canManage: canEdit(user), users: canEdit(user) ? people() : [], ...workBoardFor(viewing, month) }), true;
    }
    // Theo dõi tiến độ (quản lý): việc của từng nhân viên trên Bảng công việc trong tháng.
    if (req.method === "GET" && url.pathname === "/api/work-board/progress") {
      if (!canEdit(user)) return send(res, 403, "Chỉ quản lý mới xem được tiến độ."), true;
      const list = people().map((person) => {
        const { assigned, cards } = workBoardFor(person.id, month);
        const goals = new Map(assigned.map((goal) => [goal.goalId, goal]));
        const items = cards.map((card) => {
          const goal = goals.get(card.goalId);
          return { id: card.id, origin: card.origin, title: card.title, detail: card.detail || "", goal: goal ? firstLine(goal.name) : "", section: goal?.section || "", status: card.status, date: card.date || "", target: card.target ?? null, done: card.done ?? null, note: card.note || "" };
        });
        const measured = items.filter((item) => item.target > 0);
        const rate = measured.length ? Math.round((measured.reduce((sum, item) => sum + Math.min(1, (item.done || 0) / item.target), 0) / measured.length) * 1000) / 10 : null;
        const count = (status) => items.filter((item) => item.status === status).length;
        const lastUpdate = items.map((item) => item.date).filter(Boolean).sort().pop() || "";
        return { user: person, assignedCount: items.filter((item) => item.origin === "mvgsm").length, items, rate, counts: { todo: count("todo"), doing: count("doing"), done: count("done") }, lastUpdate };
      }).filter((entry) => entry.items.length > 0);
      return sendJson(res, 200, { month, people: list }), true;
    }
    const all = readWorkBoards();
    const store = ((all[userKey] ||= {})[month] ||= { cards: [] });
    if (req.method === "POST" && url.pathname === "/api/work-board/cards") {
      const body = await readBody(req);
      const input = body.card || {};
      const fields = { status: statuses.includes(input.status) ? input.status : "todo", date: localDay(), note: text(input.note, 2000), target: plainNumber(input.target), done: plainNumber(input.done), order: Number.isFinite(Number(input.order)) ? Number(input.order) : 0 };
      fields.status = statusFor(fields);
      const id = typeof input.id === "string" ? input.id : "";
      if (id.startsWith("mv:")) {
        // Việc MVGSM giao: chỉ lưu trạng thái, ngày làm, ghi chú; nội dung do quản lý đặt.
        if (!assignedFor(userKey, month).some((goal) => goal.actions.some((action) => `mv:${action.id}` === id))) return send(res, 404, "Việc này không còn được giao cho bạn."), true;
        const assignedAction = assignedFor(userKey, month).flatMap((goal) => goal.actions).find((action) => `mv:${action.id}` === id);
        if (assignedAction.target !== null) { fields.target = assignedAction.target; fields.status = statusFor(fields); }
        store.cards = [...store.cards.filter((card) => card.id !== id), { id, origin: "mvgsm", ...fields }];
      } else {
        const title = text(input.title, 200);
        if (!title) return send(res, 400, "Vui lòng nhập tên công việc."), true;
        const existing = store.cards.find((card) => card.id === id && card.origin === "own");
        const card = { id: existing?.id || newId(), origin: "own", title, goalId: text(input.goalId, 40), ...fields, createdAt: existing?.createdAt || new Date(now()).toISOString() };
        store.cards = existing ? store.cards.map((item) => (item.id === card.id ? card : item)) : [...store.cards, card];
      }
      writeWorkBoards(all);
      return sendJson(res, 200, workBoardFor(userKey, month)), true;
    }
    const match = /^\/api\/work-board\/cards\/([\w-]+)$/.exec(url.pathname);
    if (req.method === "DELETE" && match) {
      if (!store.cards.some((card) => card.id === match[1] && card.origin === "own")) return send(res, 404, "Không tìm thấy công việc."), true;
      store.cards = store.cards.filter((card) => card.id !== match[1]);
      writeWorkBoards(all);
      return sendJson(res, 200, workBoardFor(userKey, month)), true;
    }
    return send(res, 405, "Method Not Allowed"), true;
  }

  async function readBody(req) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 2_000_000) throw Object.assign(new Error("Dữ liệu quá lớn."), { status: 413 });
      chunks.push(chunk);
    }
    try {
      return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    } catch {
      throw Object.assign(new Error("Dữ liệu không hợp lệ."), { status: 400 });
    }
  }

  async function handle(req, res) {
    const url = new URL(req.url, "http://localhost");
    const isWorkBoard = url.pathname === "/api/work-board" || url.pathname.startsWith("/api/work-board/");
    if (url.pathname !== "/api/mvgsm" && !isWorkBoard) return false;
    const user = getCurrentUser(req);
    if (!user) return send(res, 401, "Vui lòng đăng nhập."), true;
    if (isWorkBoard) {
      try {
        return await handleWorkBoard(req, res, url, user);
      } catch (error) {
        if (!error.status) console.error("Work board:", error);
        return send(res, error.status || 500, error.status ? error.message : "Không xử lý được Bảng công việc."), true;
      }
    }
    try {
      const boards = readBoards();
      const months = [...new Set(Object.keys(boards).map((key) => key.slice(0, 7)).filter((key) => monthPattern.test(key)))].sort();
      const sheet = url.searchParams.get("sheet") || "";
      if (sheet && !sheetPattern.test(sheet)) return send(res, 400, "Trang không hợp lệ."), true;
      const month = url.searchParams.get("month");
      if (month !== null && !monthPattern.test(month)) return send(res, 400, "Tháng không hợp lệ."), true;
      if (!canEdit(user)) return send(res, 403, "Chỉ Admin, CEO và Quản lý cấp 1 được xem Bảng MVGSM."), true;
      if (req.method === "GET") {
        const shown = month || months[months.length - 1] || new Date(now()).toISOString().slice(0, 7);
        const sheets = sheetsOf(boards, shown);
        const shownSheet = sheets.some((item) => item.id === sheet) ? sheet : "";
        const combined = combinedBoard(shown, boards);
        const { results, submitted } = combined ? resultsFor(shown) : { results: {}, submitted: [] };
        // Kết quả từng hành động = số "Đã đạt" người phụ trách nhập trên Bảng công việc.
        const workBoards = readWorkBoards();
        const actionResults = {};
        for (const section of combined?.sections || []) for (const goal of section.goals) for (const action of goal.actions) {
          const card = action.ownerId ? workBoards[action.ownerId]?.[shown]?.cards?.find((item) => item.id === `mv:${action.id}`) : null;
          if (card && card.done !== null && card.done !== undefined) actionResults[action.id] = card.done;
        }
        return sendJson(res, 200, { month: shown, sheet: shownSheet, sheets: sheets.map(({ id, name, departmentId }) => ({ id, name, departmentId })), departments: workReports.departmentList ? workReports.departmentList() : [], board: boards[sheetKey(shown, shownSheet)] || null, weeks: monthWeeks(shown), results, actionResults, submitted, months, users: people(), canEdit: canEdit(user) }), true;
      }
      if (!canEdit(user)) return send(res, 403, "Chỉ Admin, CEO và Quản lý cấp 1 được chỉnh sửa Bảng MVGSM."), true;
      if (!month) return send(res, 400, "Thiếu tháng."), true;
      if (req.method === "PUT") {
        const body = await readBody(req);
        const key = sheetKey(month, sheet);
        const previous = boards[key];
        const sheetInfo = sheet ? { sheetName: String(body.sheetName ?? previous?.sheetName ?? "").trim().slice(0, 60) || "Bảng", departmentId: String(body.departmentId ?? previous?.departmentId ?? "").slice(0, 80), createdAt: previous?.createdAt || new Date(now()).toISOString() } : {};
        const cleaned = cleanBoard(body.board ?? previous ?? { sections: [] }, month, new Set(people().map((person) => person.id)));
        // Đổi tên trang cũng đổi tên bảng (và ngược lại) để thanh trang luôn khớp dòng dưới tiêu đề.
        if (sheet && body.sheetName !== undefined) cleaned.title = sheetInfo.sheetName;
        if (sheet && cleaned.title) sheetInfo.sheetName = cleaned.title;
        const board = { ...cleaned, ...sheetInfo, updatedAt: new Date(now()).toISOString(), updatedBy: user.name || user.email || "" };
        boards[key] = board;
        writeBoards(boards);
        syncTemplates(month, combinedBoard(month, boards));
        return sendJson(res, 200, { month, sheet, sheets: sheetsOf(boards, month).map(({ id, name, departmentId }) => ({ id, name, departmentId })), board, ...resultsFor(month), months: [...new Set(Object.keys(boards).map((item) => item.slice(0, 7)))].sort() }), true;
      }
      if (req.method === "DELETE") {
        if (!boards[sheetKey(month, sheet)]) return send(res, 404, "Không có bảng này."), true;
        delete boards[sheetKey(month, sheet)];
        writeBoards(boards);
        syncTemplates(month, combinedBoard(month, boards));
        return sendJson(res, 200, { deleted: month }), true;
      }
      return send(res, 405, "Method Not Allowed"), true;
    } catch (error) {
      if (!error.status) console.error("MVGSM:", error);
      return send(res, error.status || 500, error.status ? error.message : "Không xử lý được Bảng MVGSM."), true;
    }
  }

  return { handle, dataFiles: ["mvgsm.json", "work-board.json"] };
}

module.exports = { createMvgsm, monthWeeks, cleanBoard };
