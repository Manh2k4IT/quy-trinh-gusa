const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { spawn } = require("node:child_process");
const { createAttendancePhotos } = require("../attendance-photos");

const PNG_BASE64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const PNG_DATA_URL = `data:image/png;base64,${PNG_BASE64}`;

test("attendance photos move to files and unused files are removed", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "gusa-attendance-photos-unit-"));
  const photos = createAttendancePhotos(directory);
  const attendance = {
    a: { "2026-12-01": { onlineProof: { photoData: PNG_DATA_URL } } },
    b: { "2026-12-01": { onlineProof: { photoData: "data:text/plain;base64,aGk=" } } },
  };
  assert.equal(photos.externalize(attendance), true);
  const url = attendance.a["2026-12-01"].onlineProof.photoData;
  assert.match(url, /^\/api\/attendance-photo\/[a-f0-9]{24}\.png$/);
  assert.equal(attendance.b["2026-12-01"].onlineProof.photoData, "data:text/plain;base64,aGk=");
  const name = photos.nameOf(url);
  assert.deepEqual(fs.readFileSync(photos.filePath(name)), Buffer.from(PNG_BASE64, "base64"));
  assert.equal(photos.ownerOf(attendance, name), "a");
  assert.equal(photos.externalize(attendance), false);
  assert.equal(photos.nameOf("/api/attendance-photo/../users.json"), "");
  fs.writeFileSync(path.join(directory, `${"0".repeat(24)}.jpg`), "old");
  assert.equal(photos.removeUnused(attendance), 1);
  assert.equal(fs.existsSync(photos.filePath(name)), true);
});

let server;
let directory;
let baseUrl;

test.before(async () => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "gusa-attendance-photos-api-"));
  const users = {};
  const sessions = {};
  for (const role of ["admin", "employee", "employee-two"]) {
    users[role] = { id: role, name: role, email: `${role}@example.test`, role, status: "active" };
    sessions[`${role}-session`] = { userId: role, createdAt: Date.now() };
  }
  fs.writeFileSync(path.join(directory, "users.json"), JSON.stringify(users));
  fs.writeFileSync(path.join(directory, "sessions.json"), JSON.stringify(sessions));
  fs.writeFileSync(path.join(directory, "proposals.json"), "[]");
  const month = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit" }).format(new Date());
  fs.writeFileSync(path.join(directory, "attendance.json"), JSON.stringify({
    employee: { [`${month}-01`]: { date: `${month}-01`, workMode: "online", checkIn: `${month}-01T02:00:00Z`, onlineProof: { photoCapturedAt: `${month}-01T02:00:00Z`, photoData: PNG_DATA_URL } } },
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
    server.stdout.on("data", (data) => { if (data.toString().includes("Gusa Quy Trinh:")) { clearTimeout(timeout); resolve(); } });
  });
});

test.after(() => {
  server?.removeAllListeners("exit");
  server?.kill();
});

const as = (role, url) => fetch(`${baseUrl}${url}`, { headers: { Cookie: `gusa_session=${role}-session` } });

test("overview sends a photo link, not the photo, and only allowed people can open it", async () => {
  const response = await as("admin", "/api/attendance-overview");
  assert.equal(response.status, 200);
  const data = await response.json();
  const record = Object.values(data.users.find((user) => user.id === "employee").records)[0];
  assert.match(record.onlineProof.photoData, /^\/api\/attendance-photo\/[a-f0-9]{24}\.png$/);
  assert.equal(fs.readFileSync(path.join(directory, "attendance.json"), "utf8").includes("data:image/"), false);

  const url = record.onlineProof.photoData;
  const byAdmin = await as("admin", url);
  assert.equal(byAdmin.status, 200);
  assert.equal(byAdmin.headers.get("content-type"), "image/png");
  assert.deepEqual(Buffer.from(await byAdmin.arrayBuffer()), Buffer.from(PNG_BASE64, "base64"));
  const thumb = await as("admin", `${url}?size=480`);
  assert.equal(thumb.status, 200);
  assert.equal(thumb.headers.get("content-type"), "image/jpeg");
  assert.ok((await thumb.arrayBuffer()).byteLength > 0);
  assert.equal((await as("employee", url)).status, 200);
  assert.equal((await as("employee-two", url)).status, 403);
  assert.equal((await fetch(`${baseUrl}${url}`)).status, 403);
  assert.equal((await as("admin", `/api/attendance-photo/${"a".repeat(24)}.png`)).status, 404);
});
