// Working-time plans (e.g. a weekly livestream): validated plan details and a document that follows the department template.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const zlib = require("node:zlib");
const { spawn } = require("node:child_process");

let server;
let directory;
let baseUrl;

function signaturePng() {
  function chunk(type, bytes) {
    const data = Buffer.concat([Buffer.from(type), bytes]);
    let crc = 0xffffffff;
    for (const byte of data) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    const result = Buffer.alloc(bytes.length + 12);
    result.writeUInt32BE(bytes.length);
    data.copy(result, 4);
    result.writeUInt32BE((crc ^ 0xffffffff) >>> 0, result.length - 4);
    return result;
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(600);
  header.writeUInt32BE(200, 4);
  header[8] = 8;
  header[9] = 6;
  const pixels = Buffer.alloc((600 * 4 + 1) * 200);
  for (let x = 20; x < 160; x++) {
    const offset = (600 * 4 + 1) * 80 + 1 + x * 4;
    pixels[offset + 2] = 120;
    pixels[offset + 3] = 255;
  }
  const png = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", header), chunk("IDAT", zlib.deflateSync(pixels)), chunk("IEND", Buffer.alloc(0))]);
  return `data:image/png;base64,${png.toString("base64")}`;
}

test.before(async () => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "gusa-schedule-plan-test-"));
  const users = {};
  const sessions = {};
  for (const role of ["admin", "employee"]) {
    users[role] = { id: role, name: role, email: `${role}@example.test`, role, status: "active" };
    sessions[`${role}-session`] = { userId: role, createdAt: Date.now() };
  }
  fs.writeFileSync(path.join(directory, "users.json"), JSON.stringify(users));
  fs.writeFileSync(path.join(directory, "sessions.json"), JSON.stringify(sessions));
  fs.writeFileSync(path.join(directory, "proposals.json"), "[]");
  fs.writeFileSync(path.join(directory, "attendance.json"), JSON.stringify({
    employee: { "2026-11-12": { date: "2026-11-12", status: "completed", workMode: "office", checkIn: "2026-11-12T01:30:00Z", checkOut: "2026-11-12T10:30:00Z" } },
  }));
  for (const file of ["organization-chart.json", "organization-profiles.json", "organization-members.json", "payment-template.json"]) {
    fs.writeFileSync(path.join(directory, file), "{}");
  }
  const port = await new Promise((resolve, reject) => {
    const listener = net.createServer();
    listener.on("error", reject);
    listener.listen(0, "127.0.0.1", () => {
      const assignedPort = listener.address().port;
      listener.close(() => resolve(assignedPort));
    });
  });
  baseUrl = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ["server.js"], {
    cwd: path.join(__dirname, ".."),
    env: { ...process.env, PORT: String(port), DATA_DIR: directory, ALLOW_LOCAL_DEV: "false", NODE_ENV: "production", GOOGLE_CLIENT_ID: "test-client-id", GOOGLE_CLIENT_SECRET: "test-client-secret" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Test server did not start.")), 20000);
    server.on("error", (error) => { clearTimeout(timeout); reject(error); });
    server.on("exit", (code) => { clearTimeout(timeout); reject(new Error(`Test server exited: ${code}`)); });
    server.stdout.on("data", (data) => {
      if (data.toString().includes("Gusa Quy Trinh:")) {
        clearTimeout(timeout);
        resolve();
      }
    });
  });
});

test.after(async () => {
  if (server && server.exitCode === null) {
    await new Promise((resolve) => {
      server.once("exit", resolve);
      server.kill();
    });
  }
  if (directory) fs.rmSync(directory, { recursive: true });
});

const call = (url, role, body) => fetch(`${baseUrl}${url}`, {
  method: body ? "POST" : "GET",
  headers: { Cookie: `gusa_session=${role}-session`, ...(body ? { "Content-Type": "application/json" } : {}) },
  ...(body ? { body: JSON.stringify(body) } : {}),
});


const planMembers = () => [{ id: "employee" }, { id: "admin" }];
const planPayload = (members = planMembers()) => ({
  type: "schedule-change",
  subject: "Livestream tuần",
  date: "2099-12-12",
  planDepartment: "Thời trang",
  planTimeFrom: "19:00",
  planTimeTo: "22:00",
  planLocation: "Phòng livestream tầng 2",
  planOtherStaff: "",
  planMembers: JSON.stringify(members),
  reason: "Phục vụ công tác chuẩn bị và thực hiện livestream.",
  signatureName: "Nguyễn Văn A",
  signatureData: signaturePng(),
});

test("a schedule plan rejects missing or invalid plan details", async () => {
  const [early] = planMembers();
  const cases = [
    [{ subject: "" }, /tên kế hoạch/],
    [{ planTimeTo: "18:00" }, /khung giờ/],
    [{ planLocation: " " }, /địa điểm/],
    [{ planMembers: "[]" }, /ít nhất một thành viên/],
    [{ planMembers: JSON.stringify([early, { ...early }]) }, /trùng/],
    [{ planMembers: JSON.stringify([{ ...early, id: "nobody" }]) }, /không hợp lệ/],
  ];
  for (const [change, message] of cases) {
    const response = await call("/api/proposals", "employee", { ...planPayload(), ...change });
    assert.equal(response.status, 400, JSON.stringify(change));
    assert.match(await response.text(), message);
  }
});

test("any active member can list the names to pick for a plan", async () => {
  const response = await call("/api/proposal-members", "employee");
  assert.equal(response.status, 200);
  const { members } = await response.json();
  assert.deepEqual(members.map((member) => Object.keys(member).sort()), [["id", "name"], ["id", "name"]]);
  assert.deepEqual(members.map((member) => member.id).sort(), ["admin", "employee"]);
});

test("a schedule plan is saved and rendered with the plan template", async () => {
  // Choices sent by the proposer are ignored: members pick their own day afterwards.
  const created = await call("/api/proposals", "employee", planPayload([{ id: "employee", adjustment: "late", date: "2099-12-12", time: "10:00" }, { id: "admin" }]));
  assert.equal(created.status, 201);
  const { proposal } = await created.json();
  assert.equal(proposal.subject, "Livestream tuần");
  assert.deepEqual(proposal.plan, {
    department: "Thời trang", timeFrom: "19:00", timeTo: "22:00", location: "Phòng livestream tầng 2", otherStaff: "",
    workStart: "08:30", workEnd: "17:30",
    members: [
      { id: "employee", name: "employee", adjustment: "", date: "", time: "" },
      { id: "admin", name: "admin", adjustment: "", date: "", time: "" },
    ],
  });
  const before = await (await call(`/api/proposals/${proposal.id}/document?format=html`, "employee")).text();
  assert.ok(before.includes("employee: chưa chọn ngày về sớm/đi trễ."));
  assert.ok(before.includes("chưa chọn: 2 người"));

  assert.equal((await call(`/api/proposals/${proposal.id}/plan-choice`, "employee", { adjustment: "early-leave", date: "2099-12-12", time: "16:00" })).status, 200);
  assert.equal((await call(`/api/proposals/${proposal.id}/plan-choice`, "admin", { adjustment: "late", date: "2099-12-13", time: "10:00" })).status, 200);

  const html = await (await call(`/api/proposals/${proposal.id}/document?format=html`, "employee")).text();
  for (const text of [
    "KẾ HOẠCH LIVESTREAM TUẦN",
    "Kính gửi: Giám đốc và Bộ phận Hành chính – Nhân sự",
    "Bộ phận Thời trang kính trình Giám đốc kế hoạch tổ chức livestream tuần như sau:",
    "Khung giờ dự kiến: Từ 19:00 đến 22:00",
    "Số nhân sự tham gia: 2 người.",
    "Giờ làm việc chuẩn: Từ 08:30 đến 17:30.",
    "Số lượng nhân sự đăng ký về sớm: 1 người; đi trễ: 1 người.",
    "employee: về sớm từ 16:00 ngày 12/12/2099 (làm từ 08:30 đến 16:00).",
    "admin: đi trễ, vào làm từ 10:00 ngày 13/12/2099 (làm từ 10:00 đến 17:30).",
    "BỘ PHẬN THỜI TRANG",
  ]) assert.ok(html.includes(text), text);

  const pdf = await call(`/api/proposals/${proposal.id}/document?format=pdf`, "employee");
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get("content-type"), "application/pdf");
});

test("each member picks one day in the plan's week, once, and cannot change it", async () => {
  const created = await call("/api/proposals", "admin", { ...planPayload([{ id: "employee" }]), subject: "Livestream tuần 3", date: "2099-12-14" });
  assert.equal(created.status, 201);
  const { proposal } = await created.json();
  const choose = (role, body) => call(`/api/proposals/${proposal.id}/plan-choice`, role, body);

  const mine = async (role) => (await (await call("/api/plan-assignments", role)).json()).assignments.find((item) => item.id === proposal.id);
  const assignment = await mine("employee");
  assert.equal(assignment.date, "2099-12-14");
  assert.equal(assignment.weekEnd, "2099-12-20");
  assert.equal(assignment.choice, null);
  assert.equal(await mine("admin"), undefined);

  const bell = async () => (await (await call("/api/notifications", "employee")).json()).items.find((item) => item.id === `plan-choice-${proposal.id}`);
  assert.match((await bell()).url, /type=schedule-change/);

  assert.equal((await choose("admin", { adjustment: "late", date: "2099-12-15", time: "10:00" })).status, 404);
  for (const [body, message] of [
    [{ adjustment: "", date: "2099-12-15", time: "10:00" }, /về sớm hoặc đi trễ/],
    [{ adjustment: "late", date: "2099-12-13", time: "10:00" }, /14.12.2099 đến 20.12.2099/],
    [{ adjustment: "late", date: "2099-12-21", time: "10:00" }, /14.12.2099 đến 20.12.2099/],
    [{ adjustment: "early-leave", date: "2099-12-15", time: "17:30" }, /08:30–17:30/],
  ]) {
    const response = await choose("employee", body);
    assert.equal(response.status, 400, JSON.stringify(body));
    assert.match(await response.text(), message);
  }

  const saved = await choose("employee", { adjustment: "early-leave", date: "2099-12-20", time: "15:00" });
  assert.equal(saved.status, 200);
  assert.deepEqual({ ...(await saved.json()).assignment.choice, chosenAt: null }, { adjustment: "early-leave", date: "2099-12-20", time: "15:00", chosenAt: null, swappedWith: "" });
  assert.equal(await bell(), undefined);

  const again = await choose("employee", { adjustment: "late", date: "2099-12-15", time: "10:00" });
  assert.equal(again.status, 409);
  assert.match(await again.text(), /không thể đổi/);
  assert.equal((await mine("employee")).choice.date, "2099-12-20");
  assert.deepEqual((await mine("employee")).members, [{ index: 0, name: "employee", self: true, adjustment: "early-leave", date: "2099-12-20", time: "15:00", canSwap: false }]);
});

test("two members trade their picked days only when the other one agrees", async () => {
  const created = await call("/api/proposals", "admin", { ...planPayload(), subject: "Livestream đổi lịch", date: "2099-10-05" });
  const { proposal } = await created.json();
  const swap = (role, body) => call(`/api/proposals/${proposal.id}/plan-swap`, role, body);
  const mine = async (role) => (await (await call("/api/plan-assignments", role)).json()).assignments.find((item) => item.id === proposal.id);
  const bell = async () => (await (await call("/api/notifications", "admin")).json()).items.filter((item) => item.id.startsWith("plan-swap-"));

  await call(`/api/proposals/${proposal.id}/plan-choice`, "employee", { adjustment: "early-leave", date: "2099-10-06", time: "16:00" });
  const tooEarly = await swap("employee", { action: "request", member: 1 });
  assert.equal(tooEarly.status, 409);
  assert.match(await tooEarly.text(), /chưa chọn ngày/);
  await call(`/api/proposals/${proposal.id}/plan-choice`, "admin", { adjustment: "late", date: "2099-10-08", time: "10:00" });

  assert.equal((await mine("employee")).members.find((member) => member.index === 1).canSwap, true);
  assert.equal((await swap("employee", { action: "request", member: 0 })).status, 400);
  assert.equal((await swap("employee", { action: "request", member: 1 })).status, 200);
  const again = await swap("employee", { action: "request", member: 1 });
  assert.equal(again.status, 409);
  assert.match(await again.text(), /chờ trả lời/);

  const sent = (await mine("employee")).swaps.outgoing;
  assert.deepEqual({ status: sent.status, toIndex: sent.toIndex }, { status: "pending", toIndex: 1 });
  const [incoming] = (await mine("admin")).swaps.incoming;
  assert.equal(incoming.fromName, "employee");
  assert.equal(incoming.fromIndex, 0);
  assert.deepEqual(incoming.receive, { adjustment: "early-leave", date: "2099-10-06", time: "16:00" });
  assert.equal((await bell()).length, 1);

  // Only the asked member answers; the asker can only cancel.
  assert.equal((await swap("employee", { action: "accept", request: incoming.id })).status, 403);
  const declined = await swap("admin", { action: "decline", request: incoming.id });
  assert.equal(declined.status, 200);
  assert.equal((await mine("employee")).swaps.outgoing.status, "declined");
  assert.equal((await mine("employee")).choice.date, "2099-10-06");
  assert.equal((await bell()).length, 0);
  assert.equal((await swap("admin", { action: "accept", request: incoming.id })).status, 409);

  await swap("employee", { action: "request", member: 1 });
  const cancelId = (await mine("employee")).swaps.outgoing.id;
  assert.equal((await swap("admin", { action: "cancel", request: cancelId })).status, 403);
  assert.equal((await swap("employee", { action: "cancel", request: cancelId })).status, 200);
  assert.equal((await mine("employee")).swaps.outgoing, null);

  await swap("employee", { action: "request", member: 1 });
  const [request] = (await mine("admin")).swaps.incoming;
  const accepted = await swap("admin", { action: "accept", request: request.id });
  assert.equal(accepted.status, 200);
  const adminNow = (await accepted.json()).assignment.choice;
  assert.deepEqual({ adjustment: adminNow.adjustment, date: adminNow.date, time: adminNow.time, swappedWith: adminNow.swappedWith }, { adjustment: "early-leave", date: "2099-10-06", time: "16:00", swappedWith: "employee" });
  const employeeNow = (await mine("employee")).choice;
  assert.deepEqual({ adjustment: employeeNow.adjustment, date: employeeNow.date, time: employeeNow.time }, { adjustment: "late", date: "2099-10-08", time: "10:00" });
  assert.equal((await mine("employee")).swaps.outgoing, null);
});

test("a day that has passed cannot be traded", async () => {
  const created = await call("/api/proposals", "admin", { ...planPayload(), subject: "Livestream cũ", date: "2020-02-03" });
  const { proposal } = await created.json();
  const assignment = (await (await call("/api/plan-assignments", "employee")).json()).assignments.find((item) => item.id === proposal.id);
  assert.ok(assignment.members.every((member) => !member.canSwap));
  const response = await call(`/api/proposals/${proposal.id}/plan-swap`, "employee", { action: "request", member: 1 });
  assert.equal(response.status, 409);
});

test("a plan waits for its members and reaches managers only once everyone has picked", async () => {
  const created = await call("/api/proposals", "employee", { ...planPayload([{ id: "employee" }, { id: "admin" }]), subject: "Livestream chờ chọn", date: "2099-11-02" });
  const { proposal } = await created.json();
  assert.equal(proposal.status, "collecting");
  const inReport = async () => (await (await call("/api/proposals?scope=all", "admin")).json()).proposals.find((item) => item.id === proposal.id);
  const inBell = async () => (await (await call("/api/notifications", "admin")).json()).items.some((item) => item.id === `plan-${proposal.id}`);
  const own = async () => (await (await call("/api/proposals", "employee")).json()).proposals.find((item) => item.id === proposal.id);
  assert.equal(await inReport(), undefined);
  assert.equal(await inBell(), false);
  assert.equal((await own()).status, "collecting");

  await call(`/api/proposals/${proposal.id}/plan-choice`, "employee", { adjustment: "late", date: "2099-11-03", time: "10:00" });
  assert.equal(await inReport(), undefined);
  assert.equal((await own()).status, "collecting");

  await call(`/api/proposals/${proposal.id}/plan-choice`, "admin", { adjustment: "early-leave", date: "2099-11-04", time: "16:00" });
  assert.equal((await inReport()).status, "submitted");
  assert.equal(await inBell(), true);
});

test("a member can no longer pick once the plan date has passed", async () => {
  const created = await call("/api/proposals", "admin", { ...planPayload([{ id: "employee" }]), subject: "Livestream đã qua", date: "2020-01-06" });
  assert.equal(created.status, 201);
  const { proposal } = await created.json();
  const assignment = (await (await call("/api/plan-assignments", "employee")).json()).assignments.find((item) => item.id === proposal.id);
  assert.equal(assignment.choiceOpen, false);
  assert.equal(assignment.choiceDeadline, "2020-01-06");
  const response = await call(`/api/proposals/${proposal.id}/plan-choice`, "employee", { adjustment: "late", date: "2020-01-07", time: "10:00" });
  assert.equal(response.status, 409);
  assert.match(await response.text(), /hết hạn chọn/);
  const bell = (await (await call("/api/notifications", "employee")).json()).items;
  assert.ok(!bell.some((item) => item.id === `plan-choice-${proposal.id}`));
  // Past the deadline the plan goes to the managers even though not everyone picked.
  const listed = (await (await call("/api/proposals?scope=all", "admin")).json()).proposals.find((item) => item.id === proposal.id);
  assert.equal(listed.status, "submitted");
});

test("a schedule plan is only reported: it is never pending, approved or queued for review", async () => {
  const created = await call("/api/proposals", "employee", { ...planPayload(), date: "2099-12-19", planMembers: JSON.stringify([{ id: "employee" }]) });
  await call(`/api/proposals/${(await created.clone().json()).proposal.id}/plan-choice`, "employee", { adjustment: "late", date: "2099-12-19", time: "10:00" });
  assert.equal(created.status, 201);
  const { proposal } = await created.json();
  assert.equal(proposal.status, "collecting");

  const approve = await call("/api/proposals/status", "admin", { id: proposal.id, status: "approved" });
  assert.equal(approve.status, 409);

  const report = await (await call("/api/proposals?scope=all", "admin")).json();
  const listed = report.proposals.find((item) => item.id === proposal.id);
  assert.equal(listed.viewerCanDecide, false);
  assert.equal(listed.awaitingHr, false);
  const queue = await (await call("/api/proposals?scope=review-queue", "admin")).json();
  assert.ok(!queue.proposals.some((item) => item.id === proposal.id));
});

test("each manager marks a plan as seen for themselves and can unmark it", async () => {
  const created = await call("/api/proposals", "employee", { ...planPayload(), date: "2099-12-26", planMembers: JSON.stringify([{ id: "employee" }]) });
  await call(`/api/proposals/${(await created.clone().json()).proposal.id}/plan-choice`, "employee", { adjustment: "late", date: "2099-12-26", time: "10:00" });
  const { proposal } = await created.json();
  const seenOf = async () => (await (await call("/api/proposals?scope=all", "admin")).json()).proposals.find((item) => item.id === proposal.id).viewerSeen;
  assert.equal(await seenOf(), false);

  assert.equal((await call("/api/proposals/seen", "employee", { id: proposal.id })).status, 403);
  const marked = await call("/api/proposals/seen", "admin", { id: proposal.id });
  assert.equal(marked.status, 200);
  assert.equal((await marked.json()).proposal.viewerSeen, true);
  assert.equal(await seenOf(), true);

  assert.equal((await call("/api/proposals/seen", "admin", { id: proposal.id, seen: false })).status, 200);
  assert.equal(await seenOf(), false);
});

test("an unseen plan sits in the managers' notification bell until they mark it seen", async () => {
  const created = await call("/api/proposals", "employee", { ...planPayload(), subject: "Livestream cuối năm", date: "2099-12-28", planMembers: JSON.stringify([{ id: "employee" }]) });
  await call(`/api/proposals/${(await created.clone().json()).proposal.id}/plan-choice`, "employee", { adjustment: "late", date: "2099-12-28", time: "10:00" });
  const { proposal } = await created.json();
  const bell = async (role) => (await (await call("/api/notifications", role)).json()).items.find((item) => item.id === `plan-${proposal.id}`);
  const item = await bell("admin");
  assert.ok(item);
  assert.equal(item.text, "employee gửi kế hoạch: Livestream cuối năm.");
  assert.match(item.url, /type=schedule-change/);
  assert.equal(await bell("employee"), undefined);

  await call("/api/proposals/seen", "admin", { id: proposal.id });
  assert.equal(await bell("admin"), undefined);
});
