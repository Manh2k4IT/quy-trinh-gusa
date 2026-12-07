// HCNS (hr) manages the company like Admin/CEO, except the payment and accounting-team reports.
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
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "gusa-hr-role-test-"));
  const users = {};
  const sessions = {};
  for (const role of ["admin", "ceo", "hr", "employee"]) {
    users[role] = { id: role, name: role, email: `${role}@example.test`, role, status: "active" };
    sessions[`${role}-session`] = { userId: role, createdAt: Date.now() };
  }
  users.staff = { id: "staff", name: "staff", email: "staff@example.test", role: "employee", status: "active" };
  fs.writeFileSync(path.join(directory, "users.json"), JSON.stringify(users));
  fs.writeFileSync(path.join(directory, "sessions.json"), JSON.stringify(sessions));
  const pending = (id, userId, type, extra = {}) => ({ id, userId, userName: userId, type, date: "2026-12-10", reason: "Việc riêng", status: "pending", createdAt: "2026-12-07T01:00:00Z", ...extra });
  fs.writeFileSync(path.join(directory, "proposals.json"), JSON.stringify([
    pending("leave-1", "employee", "leave"),
    pending("leave-2", "employee", "leave", { date: "2026-12-11" }),
    pending("late-hr", "hr", "late", { time: "09:00" }),
    pending("pay-1", "employee", "payment", { paymentFlow: "ceo", paymentStage: "management", category: "Văn phòng phẩm", amount: "150000" }),
  ]));
  fs.writeFileSync(path.join(directory, "attendance.json"), "{}");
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

const call = (url, role, body, method) => fetch(`${baseUrl}${url}`, {
  method: method || (body ? "POST" : "GET"),
  headers: { Cookie: `gusa_session=${role}-session`, ...(body ? { "Content-Type": "application/json" } : {}) },
  ...(body ? { body: JSON.stringify(body) } : {}),
});

test("HCNS opens the management pages like Admin/CEO", async () => {
  assert.equal((await call("/api/attendance-overview?month=2026-12", "hr")).status, 200);
  assert.equal((await call("/api/proposals?scope=all", "hr")).status, 200);
  assert.equal((await call("/api/users", "hr")).status, 200);
  assert.equal((await call("/api/attendance-overview?month=2026-12", "employee")).status, 403);
});

test("HCNS does not see the payment and accounting-team reports", async () => {
  assert.equal((await call("/api/proposals?scope=payment-report", "hr")).status, 403);
  assert.equal((await call("/api/proposals?scope=accounting-team", "hr")).status, 403);
  assert.equal((await call("/api/proposals?scope=payment-report", "ceo")).status, 200);
  const { reports } = await (await call("/api/report-notifications", "hr")).json();
  assert.ok(reports.personnel);
  assert.equal(reports.payment, undefined);
  assert.equal(reports["accounting-team"], undefined);
});

test("only an Admin hands out or removes the HCNS role", async () => {
  assert.equal((await call("/api/users/staff/role", "ceo", { role: "hr" })).status, 403);
  assert.equal((await call("/api/users/staff/role", "hr", { role: "admin" })).status, 403);
  assert.equal((await call("/api/users/invite", "hr", { email: "new@example.test", role: "admin" })).status, 403);
  assert.equal((await call("/api/users/invite", "ceo", { email: "new2@example.test", role: "hr" })).status, 403);
  assert.equal((await call("/api/users/staff/role", "admin", { role: "hr" })).status, 200);
  assert.equal((await call("/api/users/staff/role", "ceo", { role: "employee" })).status, 403);
  assert.equal((await call("/api/users/staff", "ceo", null, "DELETE")).status, 400);
});

const queue = async (role) => (await (await call("/api/proposals?scope=review-queue", role)).json()).proposals.map((proposal) => proposal.id).sort();
const status = (role, body) => call("/api/proposals/status", role, body);

test("personnel proposals wait for HCNS first; payments and HCNS's own proposals go to the CEO", async () => {
  assert.deepEqual(await queue("hr"), ["leave-1", "leave-2"]);
  assert.deepEqual(await queue("ceo"), ["late-hr", "pay-1"]);
  const all = (await (await call("/api/proposals?scope=all", "hr")).json()).proposals;
  assert.equal(all.some((proposal) => proposal.type === "payment"), false);
  const leave = all.find((proposal) => proposal.id === "leave-1");
  assert.equal(leave.awaitingHr, true);
  assert.equal(leave.viewerCanDecide, true);
  assert.equal(leave.viewerCanForward, true);
  assert.equal(all.find((proposal) => proposal.id === "late-hr").viewerCanDecide, false);
});

test("HCNS cannot decide payments or their own proposals, and only HCNS forwards", async () => {
  assert.equal((await status("hr", { id: "pay-1", status: "approved" })).status, 403);
  assert.equal((await status("hr", { id: "late-hr", status: "approved" })).status, 403);
  assert.equal((await status("ceo", { id: "leave-1", action: "forward-ceo" })).status, 403);
  assert.equal((await status("employee", { id: "leave-1", status: "approved" })).status, 403);
});

test("HCNS forwards a proposal to the CEO, who then decides it", async () => {
  const forwarded = await status("hr", { id: "leave-1", action: "forward-ceo" });
  assert.equal(forwarded.status, 200);
  assert.equal((await forwarded.json()).forwardedToCeo, true);
  assert.deepEqual(await queue("hr"), ["leave-2"]);
  assert.deepEqual(await queue("ceo"), ["late-hr", "leave-1", "pay-1"]);
  assert.equal((await status("hr", { id: "leave-1", status: "approved" })).status, 403);
  assert.equal((await status("hr", { id: "leave-1", action: "forward-ceo" })).status, 403);
  assert.equal((await status("ceo", { id: "leave-1", status: "approved" })).status, 200);
});

test("HCNS approves or rejects the proposals waiting for HCNS", async () => {
  const rejected = await status("hr", { id: "leave-2", status: "rejected", rejectionReason: "Trùng lịch" });
  assert.equal(rejected.status, 200);
  assert.equal((await rejected.json()).proposal.status, "rejected");
  assert.deepEqual(await queue("hr"), []);
});
