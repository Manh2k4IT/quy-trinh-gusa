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


const planMembers = () => [
  { id: "employee", adjustment: "early-leave", date: "2026-12-12", time: "16:00" },
  { id: "admin", adjustment: "late", date: "2026-12-13", time: "10:00" },
];
const planPayload = (members = planMembers()) => ({
  type: "schedule-change",
  subject: "Livestream tuần",
  date: "2026-12-12",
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
  const [early, late] = planMembers();
  const cases = [
    [{ subject: "" }, /tên kế hoạch/],
    [{ planTimeTo: "18:00" }, /khung giờ/],
    [{ planLocation: " " }, /địa điểm/],
    [{ planMembers: "[]" }, /ít nhất một thành viên/],
    [{ planMembers: JSON.stringify([early, { ...early }]) }, /trùng/],
    [{ planMembers: JSON.stringify([{ ...early, id: "nobody" }]) }, /không hợp lệ/],
    [{ planMembers: JSON.stringify([{ ...early, time: "18:00" }]) }, /08:30–17:30/],
    [{ planMembers: JSON.stringify([{ ...late, date: "2026-12-11" }]) }, /ngày áp dụng/],
    [{ planMembers: JSON.stringify([{ ...late, adjustment: "" }]) }, /về sớm\/đi trễ/],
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
  const created = await call("/api/proposals", "employee", planPayload());
  assert.equal(created.status, 201);
  const { proposal } = await created.json();
  assert.equal(proposal.subject, "Livestream tuần");
  assert.deepEqual(proposal.plan, {
    department: "Thời trang", timeFrom: "19:00", timeTo: "22:00", location: "Phòng livestream tầng 2", otherStaff: "",
    workStart: "08:30", workEnd: "17:30",
    members: [
      { id: "employee", name: "employee", adjustment: "early-leave", date: "2026-12-12", time: "16:00" },
      { id: "admin", name: "admin", adjustment: "late", date: "2026-12-13", time: "10:00" },
    ],
  });

  const html = await (await call(`/api/proposals/${proposal.id}/document?format=html`, "employee")).text();
  for (const text of [
    "KẾ HOẠCH LIVESTREAM TUẦN",
    "Kính gửi: Giám đốc và Bộ phận Hành chính – Nhân sự",
    "Bộ phận Thời trang kính trình Giám đốc kế hoạch tổ chức livestream tuần như sau:",
    "Khung giờ dự kiến: Từ 19:00 đến 22:00",
    "Số nhân sự tham gia: 2 người.",
    "Giờ làm việc chuẩn: Từ 08:30 đến 17:30.",
    "Số lượng nhân sự đăng ký về sớm: 1 người; đi trễ: 1 người.",
    "employee: về sớm từ 16:00 ngày 12/12/2026 (làm từ 08:30 đến 16:00).",
    "admin: đi trễ, vào làm từ 10:00 ngày 13/12/2026 (làm từ 10:00 đến 17:30).",
    "BỘ PHẬN THỜI TRANG",
  ]) assert.ok(html.includes(text), text);

  const pdf = await call(`/api/proposals/${proposal.id}/document?format=pdf`, "employee");
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get("content-type"), "application/pdf");
});

test("a schedule plan is only reported: it is never pending, approved or queued for review", async () => {
  const created = await call("/api/proposals", "employee", { ...planPayload(), date: "2026-12-19", planMembers: JSON.stringify([{ id: "employee", adjustment: "late", date: "2026-12-20", time: "09:30" }]) });
  assert.equal(created.status, 201);
  const { proposal } = await created.json();
  assert.equal(proposal.status, "submitted");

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
  const created = await call("/api/proposals", "employee", { ...planPayload(), date: "2026-12-26", planMembers: JSON.stringify([{ id: "employee", adjustment: "early-leave", date: "2026-12-26", time: "15:00" }]) });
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
  const created = await call("/api/proposals", "employee", { ...planPayload(), subject: "Livestream cuối năm", date: "2026-12-28", planMembers: JSON.stringify([{ id: "employee", adjustment: "early-leave", date: "2026-12-28", time: "16:00" }]) });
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
