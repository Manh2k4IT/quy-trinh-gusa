// Software improvement suggestions: anyone sends one; Admin/CEO approve or reject, and only they read the reason.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { spawn } = require("node:child_process");

let server;
let directory;
let baseUrl;

test.before(async () => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "gusa-improvements-test-"));
  const users = {};
  const sessions = {};
  for (const role of ["admin", "ceo", "hr", "employee", "other"]) {
    users[role] = { id: role, name: role, email: `${role}@example.test`, role: role === "other" ? "employee" : role, status: "active" };
    sessions[`${role}-session`] = { userId: role, createdAt: Date.now() };
  }
  fs.writeFileSync(path.join(directory, "users.json"), JSON.stringify(users));
  fs.writeFileSync(path.join(directory, "sessions.json"), JSON.stringify(sessions));
  fs.writeFileSync(path.join(directory, "proposals.json"), "[]");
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
const list = async (role) => (await call("/api/improvements", role)).json();

// A 1×1 PNG.
const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const suggestion = (extra = {}) => ({
  title: "Xuất bảng công ra Excel",
  area: "Chấm công",
  kind: "feature",
  current: "Cuối tháng phải chép tay số ngày công của từng người.",
  example: "",
  desired: "Có nút Xuất Excel trong Tổng quan nhân sự.",
  benefit: "Tiết kiệm 3 giờ mỗi tháng.",
  reach: "team",
  frequency: "monthly",
  impact: "slow",
  minutesLost: "90",
  workaround: "",
  urgency: "normal",
  files: [{ name: "mau-bang-cong.csv", data: `data:text/csv;base64,${Buffer.from("Họ tên,Ngày công\n").toString("base64")}` }],
  ...extra,
});

test("a sketch or sample file of the wished-for result is required", async () => {
  for (const [files, message] of [
    [[], /bản phác thảo hoặc file mẫu/],
    [undefined, /bản phác thảo hoặc file mẫu/],
    [[{ name: "trang.html", data: "data:text/html;base64,PGI+" }], /phải là ảnh, PDF, Excel/],
    [[{ name: "rong.pdf", data: "data:application/pdf;base64," }], /Không đọc được/],
    [Array(4).fill({ name: "a.txt", data: "data:text/plain;base64,YQ==" }), /tối đa 3/],
  ]) {
    const response = await call("/api/improvements", "employee", suggestion({ files }));
    assert.equal(response.status, 400);
    assert.match(await response.text(), message);
  }
  const created = await call("/api/improvements", "employee", suggestion({ title: "Có file mẫu", files: [
    { name: "Mẫu bảng công.xlsx", data: "data:application/octet-stream;base64,UEsDBA==" },
    { name: "phac-thao.png", data: png },
  ] }));
  assert.equal(created.status, 201);
  const { item } = await created.json();
  assert.deepEqual(item.files.map((file) => [file.name, file.ext, file.size]), [["Mẫu bảng công.xlsx", "xlsx", 4], ["phac-thao.png", "png", Buffer.from(png.split(",")[1], "base64").length]]);
  const sheet = await call(item.files[0].url, "ceo");
  assert.equal(sheet.status, 200);
  assert.match(sheet.headers.get("content-type"), /spreadsheetml/);
  assert.match(sheet.headers.get("content-disposition"), /^attachment; .*filename\*=UTF-8''M%E1%BA%ABu/);
  assert.match((await call(item.files[1].url, "employee")).headers.get("content-disposition"), /^inline/);
  assert.equal((await call(item.files[0].url, "other")).status, 404);
  assert.equal((await call(item.files[0].url, "hr")).status, 404);
});

test("a suggestion needs the problem, the wish and how much it matters", async () => {
  for (const [field, value, message] of [
    ["title", "", /tên ngắn gọn/],
    ["area", "Không có", /chức năng liên quan/],
    ["kind", "x", /loại đề xuất/],
    ["current", "ngắn", /hiện trạng/],
    ["desired", "", /mong muốn/],
    ["benefit", "", /lợi ích/],
    ["reach", "", /ai bị ảnh hưởng/],
    ["frequency", "", /bao lâu một lần/],
    ["impact", "", /mức ảnh hưởng/],
    ["minutesLost", "0", /số nguyên/],
  ]) {
    const response = await call("/api/improvements", "employee", suggestion({ [field]: value }));
    assert.equal(response.status, 400, field);
    assert.match(await response.text(), message);
  }
  const badImage = await call("/api/improvements", "employee", { ...suggestion(), images: [{ name: "x.svg", data: "data:image/svg+xml;base64,PHN2Zz4=" }] });
  assert.equal(badImage.status, 400);
});

test("employees see only their own suggestions; Admin/CEO see all with a priority", async () => {
  const created = await call("/api/improvements", "employee", { ...suggestion(), images: [{ name: "man-hinh.png", data: png }] });
  assert.equal(created.status, 201);
  const { item } = await created.json();
  assert.equal(item.status, "pending");
  assert.equal(item.priority, undefined);

  assert.equal((await list("other")).items.some((entry) => entry.id === item.id), false);
  assert.equal((await list("hr")).canApprove, false);
  assert.equal((await list("hr")).items.some((entry) => entry.id === item.id), false);
  const seen = (await list("ceo")).items.find((entry) => entry.id === item.id);
  assert.deepEqual(seen.priority, { score: 2 * 2 * 2, level: "medium", label: "Trung bình", hoursPerMonth: 1.5 });

  const image = await call(item.images[0].url, "admin");
  assert.equal(image.status, 200);
  assert.equal(image.headers.get("content-type"), "image/png");
  assert.equal((await call(item.images[0].url, "other")).status, 404);
  assert.equal((await call("/software-improvements.json", "admin")).status, 403);
  assert.equal((await call("/software-improvements.js", "admin")).status, 404);

  const bell = (await (await call("/api/notifications", "admin")).json()).items.find((entry) => entry.id === "improvements-pending");
  assert.match(bell.url, /improvement\.html\?view=review/);
});

test("Admin/CEO approve or reject, and the rejection reason stays with them", async () => {
  const { item } = await (await call("/api/improvements", "employee", suggestion({ title: "Đổi màu nút" }))).json();
  const decide = (role, body) => call(`/api/improvements/${item.id}/decide`, role, body);

  assert.equal((await decide("hr", { decision: "approve" })).status, 404);
  assert.equal((await decide("employee", { decision: "approve" })).status, 403);
  const noReason = await decide("admin", { decision: "reject", reason: "" });
  assert.equal(noReason.status, 400);
  assert.match(await noReason.text(), /lý do từ chối/);

  const rejected = await decide("ceo", { decision: "reject", reason: "Chi phí lớn so với lợi ích." });
  assert.equal(rejected.status, 200);
  const decided = (await rejected.json()).item;
  assert.equal(decided.status, "rejected");
  assert.equal(decided.rejectReason, "Chi phí lớn so với lợi ích.");
  assert.equal(decided.decidedBy, "ceo");

  const own = (await list("employee")).items.find((entry) => entry.id === item.id);
  assert.equal(own.status, "rejected");
  assert.equal(own.rejectReason, undefined);
  assert.equal(own.decidedBy, undefined);
  assert.equal(JSON.stringify(own).includes("Chi phí lớn"), false);

  const approved = await decide("admin", { decision: "approve" });
  assert.equal((await approved.json()).item.rejectReason, "");
  assert.equal((await call(`/api/improvements/${item.id}/withdraw`, "employee", {})).status, 409);
});

test("the sender can withdraw a suggestion that has not been decided", async () => {
  const { item } = await (await call("/api/improvements", "employee", suggestion({ title: "Rút lại" }))).json();
  assert.equal((await call(`/api/improvements/${item.id}/withdraw`, "other", {})).status, 404);
  assert.equal((await call(`/api/improvements/${item.id}/withdraw`, "employee", {})).status, 200);
  assert.equal((await list("admin")).items.some((entry) => entry.id === item.id), false);
});
