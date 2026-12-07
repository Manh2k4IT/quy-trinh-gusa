// "Other" proposals (business trips…): a named, multi-day proposal that marks attendance once approved.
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
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "gusa-other-proposal-test-"));
  const users = {};
  const sessions = {};
  for (const role of ["admin", "employee"]) {
    users[role] = { id: role, name: role, email: `${role}@example.test`, role, status: "active" };
    sessions[`${role}-session`] = { userId: role, createdAt: Date.now() };
  }
  fs.writeFileSync(path.join(directory, "users.json"), JSON.stringify(users));
  fs.writeFileSync(path.join(directory, "sessions.json"), JSON.stringify(sessions));
  // An old approved leave (Fri 2 Oct – Mon 5 Oct) that was applied before weekends were skipped.
  fs.writeFileSync(path.join(directory, "proposals.json"), JSON.stringify([
    { id: "old-leave", userId: "employee", userName: "employee", type: "leave", date: "2026-10-02", dateFrom: "2026-10-02", dateTo: "2026-10-05", reason: "Về quê", status: "approved", createdAt: "2026-09-30T00:00:00Z" },
  ]));
  fs.writeFileSync(path.join(directory, "attendance.json"), JSON.stringify({
    employee: {
      "2026-11-12": { date: "2026-11-12", status: "completed", workMode: "office", checkIn: "2026-11-12T01:30:00Z", checkOut: "2026-11-12T10:30:00Z" },
      ...Object.fromEntries(["2026-10-02", "2026-10-03", "2026-10-04", "2026-10-05"].map((date) => [date, { date, status: "leave" }])),
    },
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

test("startup removes weekend days that old approved proposals marked", () => {
  const attendance = JSON.parse(fs.readFileSync(path.join(directory, "attendance.json"), "utf8")).employee;
  assert.equal(attendance["2026-10-02"].status, "leave");
  assert.equal(attendance["2026-10-03"], undefined);
  assert.equal(attendance["2026-10-04"], undefined);
  assert.equal(attendance["2026-10-05"].status, "leave");
});

test("an approved other proposal marks the weekdays of its range in attendance", async () => {
  // Thu 12 Nov – Mon 16 Nov 2026: Saturday 14 and Sunday 15 are days off.
  const payload = { type: "other", dateFrom: "2026-11-12", dateTo: "2026-11-16", date: "2026-11-12", reason: "Gặp đối tác", signatureName: "Nguyễn Văn A", signatureData: signaturePng() };
  const missingSubject = await call("/api/proposals", "employee", payload);
  assert.equal(missingSubject.status, 400);
  assert.match(await missingSubject.text(), /tên đề xuất/);

  const created = await call("/api/proposals", "employee", { ...payload, subject: "  Đi công tác Hà Nội  " });
  assert.equal(created.status, 201);
  const { proposal } = await created.json();
  assert.equal(proposal.subject, "Đi công tác Hà Nội");
  assert.equal(proposal.dateFrom, "2026-11-12");
  assert.equal(proposal.dateTo, "2026-11-16");

  const html = await (await call(`/api/proposals/${proposal.id}/document?format=html`, "employee")).text();
  assert.ok(html.includes("ĐƠN ĐỀ XUẤT ĐI CÔNG TÁC HÀ NỘI"));

  assert.equal((await call("/api/proposals/status", "admin", { id: proposal.id, status: "approved" })).status, 200);
  const attendance = JSON.parse(fs.readFileSync(path.join(directory, "attendance.json"), "utf8")).employee;
  for (const date of ["2026-11-12", "2026-11-13", "2026-11-16"]) {
    assert.equal(attendance[date].status, "other", date);
    assert.equal(attendance[date].otherSubject, "Đi công tác Hà Nội", date);
    assert.equal(attendance[date].checkIn, undefined, date);
  }
  assert.equal(attendance["2026-11-14"], undefined);
  assert.equal(attendance["2026-11-15"], undefined);
});

test("half-day proposals can attach a supporting document", async () => {
  const base = { type: "half-day", date: "2026-11-20", halfDayPeriod: "half-day-morning", reason: "Lên phường khai báo", signatureName: "Nguyễn Văn A", signatureData: signaturePng() };
  const pdf = `data:application/pdf;base64,${Buffer.from("%PDF-1.4 chung tu").toString("base64")}`;
  assert.equal((await call("/api/proposals", "employee", { ...base, evidenceFileName: "virus.exe", evidenceFileData: "data:application/x-msdownload;base64,TVo=" })).status, 400);

  const created = await call("/api/proposals", "employee", { ...base, evidenceFileName: "Giấy hẹn phường.pdf", evidenceFileData: pdf });
  assert.equal(created.status, 201);
  const { proposal } = await created.json();
  assert.equal(proposal.evidenceFileName, "Giấy hẹn phường.pdf");
  assert.equal(proposal.evidenceFileData, `/api/proposals/${proposal.id}/attachment/evidence`);
  const stored = JSON.parse(fs.readFileSync(path.join(directory, "proposals.json"), "utf8")).find((item) => item.id === proposal.id);
  assert.equal(stored.hasEvidenceFile, true);
  assert.equal(stored.evidenceFileData, undefined);

  const file = await call(proposal.evidenceFileData, "admin");
  assert.equal(file.status, 200);
  assert.equal(file.headers.get("content-type"), "application/pdf");
  assert.match(file.headers.get("content-disposition"), /^inline; .*filename\*=UTF-8''Gi%E1%BA%A5y/);
  assert.equal(await file.text(), "%PDF-1.4 chung tu");

  const html = await (await call(`/api/proposals/${proposal.id}/document?format=html`, "employee")).text();
  assert.ok(html.includes("Chứng từ đính kèm"));

  // The document stays optional.
  assert.equal((await call("/api/proposals", "employee", { ...base, date: "2026-11-21" })).status, 201);
});

test("the attendance overview can return a day range instead of a month", async () => {
  const days = async (query) => Object.keys((await (await call(`/api/attendance-overview?${query}`, "admin")).json()).users.find((user) => user.id === "employee").records).sort();
  assert.deepEqual(await days("from=2026-11-13&to=2026-11-16&report=online"), ["2026-11-13", "2026-11-16"]);
  assert.deepEqual(await days("from=2026-11-12&to=2026-11-12&report=online"), ["2026-11-12"]);
  // An invalid or reversed range falls back to the month.
  assert.deepEqual(await days("month=2026-11&from=2026-11-14&to=2026-11-12"), ["2026-11-12", "2026-11-13", "2026-11-16"]);
});

test("admins can set or clear the other status on a day", async () => {
  const set = await call("/api/attendance-overview/status", "admin", { userId: "employee", date: "2026-11-14", status: "present" });
  assert.equal(set.status, 200);
  assert.equal((await set.json()).record.otherSubject, undefined);
  const manual = await call("/api/attendance-overview/status", "admin", { userId: "employee", date: "2026-11-20", status: "other" });
  assert.equal(manual.status, 200);
  assert.equal((await manual.json()).record.status, "other");
});
