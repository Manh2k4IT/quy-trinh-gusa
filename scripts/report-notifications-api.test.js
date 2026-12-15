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
const proposal = { id: "personnel-1", userId: "employee", type: "leave", status: "pending", date: "2026-10-07" };
const reviewedAt = new Date().toISOString();
const approvedHalfDay = { id: "approved-half-day", userId: "employee", userName: "employee", type: "half-day", status: "approved", reviewedAt, date: "2026-11-18" };
const rejectedLeave = { id: "rejected-leave", userId: "employee-two", userName: "employee two", type: "leave", status: "rejected", reviewedAt, date: "2026-11-18", rejectionReason: "Test reason" };
// A plan still waiting for its members' choices is not on the personnel report page, so it must not be counted as new.
const collectingPlan = { id: "collecting-plan", userId: "employee", type: "schedule-change", status: "collecting", date: "2099-01-01", plan: { members: [{ id: "employee-two" }] } };
const payments = [
  { id: "management-payment", userId: "employee", type: "payment", status: "pending", paymentFlow: "ceo", paymentStage: "management" },
  { id: "accounting-payment", userId: "employee", type: "payment", status: "pending", paymentFlow: "ceo", paymentStage: "accounting" },
  { id: "direct-payment", userId: "employee", type: "payment", status: "pending", paymentFlow: "accountant", paymentStage: "accounting" },
];

test.before(async () => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "gusa-report-notifications-test-"));
  const users = {};
  const sessions = {};
  for (const role of ["admin", "ceo", "accountant", "employee", "employee-two"]) {
    users[role] = { id: role, name: role, email: `${role}@example.test`, role, status: "active" };
    sessions[`${role}-session`] = { userId: role, createdAt: Date.now() };
  }
  users.inactive = { id: "inactive", role: "admin", status: "pending" };
  sessions["inactive-session"] = { userId: "inactive", createdAt: Date.now() };
  fs.writeFileSync(path.join(directory, "users.json"), JSON.stringify(users));
  fs.writeFileSync(path.join(directory, "sessions.json"), JSON.stringify(sessions));
  fs.writeFileSync(path.join(directory, "proposals.json"), JSON.stringify([proposal, ...payments, approvedHalfDay, rejectedLeave, collectingPlan]));
  fs.writeFileSync(path.join(directory, "attendance.json"), JSON.stringify({
    employee: { "2026-10-07": { date: "2026-10-07", workMode: "online", late: true, checkIn: "2026-10-07T03:00:00Z" } },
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
    env: {
      ...process.env,
      PORT: String(port),
      DATA_DIR: directory,
      ALLOW_LOCAL_DEV: "false",
      NODE_ENV: "production",
      GOOGLE_CLIENT_ID: "test-client-id",
      GOOGLE_CLIENT_SECRET: "test-client-secret",
    },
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

async function request(url, role) {
  return fetch(`${baseUrl}${url}`, { headers: role ? { Cookie: `gusa_session=${role}-session` } : {} });
}

test("proposal notification links preserve their destination through sign-in", async () => {
  const response = await fetch(`${baseUrl}/proposal-report.html?type=payment&proposalId=accounting-payment`, { redirect: "manual" });
  assert.equal(response.status, 302);
  const location = new URL(response.headers.get("location"), baseUrl);
  assert.equal(location.pathname, "/auth/google");
  assert.equal(location.searchParams.get("returnTo"), "/proposal-report.html?type=payment&proposalId=accounting-payment");
  const authenticated = await request("/proposal-report.html?type=payment&proposalId=accounting-payment", "accountant");
  assert.equal(authenticated.status, 200);
});

test("production notification links preserve the order ID through sign-in", async () => {
  const target = "/production.html?id=order-123";
  const response = await fetch(`${baseUrl}${target}`, { redirect: "manual" });
  assert.equal(response.status, 302);
  const location = new URL(response.headers.get("location"), baseUrl);
  assert.equal(location.pathname, "/auth/google");
  assert.equal(location.searchParams.get("returnTo"), target);
  assert.equal((await request(target, "employee")).status, 200);
});

test("Admin and CEO bells include recent decisions for all employees", async () => {
  const decisions = async (role) => (await (await request("/api/notifications", role)).json()).items.filter((item) => item.id.startsWith("decision-"));
  for (const role of ["admin", "ceo"]) {
    const items = await decisions(role);
    const approved = items.find((item) => item.id === "decision-approved-half-day-approved");
    const rejected = items.find((item) => item.id === "decision-rejected-leave-rejected");
    assert.ok(approved);
    assert.ok(rejected);
    assert.match(approved.text, /^employee · /);
    assert.match(rejected.text, /^employee two · /);
    assert.equal(approved.url, "/proposal-report.html?proposalId=approved-half-day");
  }
  assert.equal((await decisions("accountant")).some((item) => item.id === "decision-approved-half-day-approved"), false);
  assert.equal((await decisions("employee")).some((item) => item.id === "decision-approved-half-day-approved"), true);
  assert.equal((await decisions("employee")).some((item) => item.id === "decision-rejected-leave-rejected"), false);
  assert.equal((await decisions("employee-two")).some((item) => item.id === "decision-rejected-leave-rejected"), true);
});

test("management approval adds confirmation to saved HTML/PDF, never to pending or direct-accounting documents", async () => {
  const file = path.join(directory, "proposals.json");
  const original = fs.readFileSync(file, "utf8");
  const records = [
    { id: "confirmation-leave", userId: "employee", userName: "Employee", type: "leave", status: "pending", date: "2026-10-15" },
    { id: "confirmation-payment", userId: "employee", userName: "Employee", type: "payment", paymentFlow: "ceo", paymentStage: "management", status: "pending", date: "2026-10-15" },
    { id: "confirmation-direct", userId: "employee", userName: "Employee", type: "payment", paymentFlow: "accountant", paymentStage: "accounting", status: "pending", date: "2026-10-15" },
  ];
  const update = (id, role, payload) => fetch(`${baseUrl}/api/proposals/status`, {
    method: "POST", headers: { Cookie: `gusa_session=${role}-session`, "Content-Type": "application/json" },
    body: JSON.stringify({ id, ...payload }),
  });
  const document = async (id, format, role = "employee") => {
    const response = await request(`/api/proposals/${id}/document?format=${format}`, role);
    assert.equal(response.status, 200);
    return format === "html" ? response.text() : Buffer.from(await response.arrayBuffer()).toString("latin1");
  };
  try {
    fs.writeFileSync(file, JSON.stringify(records));
    for (const item of records) assert.ok(!(await document(item.id, "html")).includes('alt="Xác nhận'));
    assert.equal((await update("confirmation-leave", "employee", { status: "approved" })).status, 403);
    assert.equal((await update("confirmation-leave", "admin", { status: "approved" })).status, 200);
    assert.ok((await document("confirmation-leave", "html")).includes('alt="Xác nhận của người phê duyệt"'));
    assert.ok((await document("confirmation-leave", "pdf")).includes("/Subtype /Image"));
    const saved = JSON.parse(fs.readFileSync(file, "utf8")).find((item) => item.id === "confirmation-leave");
    assert.equal(saved.reviewedBy, "admin");
    assert.equal((await update("confirmation-payment", "ceo", { status: "approved" })).status, 200);
    const queue = await (await request("/api/proposals?scope=review-queue", "accountant")).json();
    assert.ok(queue.proposals.some((item) => item.id === "confirmation-payment" && item.paymentStage === "accounting"));
    assert.ok((await document("confirmation-payment", "html", "accountant")).includes('alt="Xác nhận của Giám Đốc"'));
    assert.ok((await document("confirmation-payment", "pdf", "accountant")).includes("/Subtype /Image"));
    assert.ok((await document("confirmation-payment", "html")).includes('alt="Xác nhận của Giám Đốc"'));
    assert.ok((await document("confirmation-payment", "pdf")).includes("/Subtype /Image"));
    assert.equal((await update("confirmation-payment", "accountant", { action: "confirm" })).status, 200);
    assert.ok((await document("confirmation-payment", "html")).includes('alt="Xác nhận của Giám Đốc"'));
    assert.equal((await update("confirmation-direct", "accountant", { action: "confirm" })).status, 200);
    assert.ok(!(await document("confirmation-direct", "html")).includes('alt="Xác nhận'));
    assert.ok(!(await document("confirmation-direct", "pdf")).includes("/Subtype /Image"));
  } finally {
    fs.writeFileSync(file, original);
  }
});

test("summary API exposes only authorized reports and no report contents", async () => {
  for (const role of ["admin", "ceo"]) {
    const response = await request("/api/report-notifications", role);
    assert.equal(response.status, 200);
    const summary = await response.json();
    assert.equal(summary.accountId, role);
    assert.deepEqual(Object.keys(summary.reports), ["online", "late", "overview", "personnel", "payment", "accounting-team"]);
    assert.equal(summary.reports.payment.length, 2);
    assert.deepEqual(summary.reports.payment.map((item) => item.id), ["management-payment", "accounting-payment"]);
    assert.deepEqual(Object.keys(summary.reports.online[0]), ["id", "version"]);
  }
  const accountant = await (await request("/api/report-notifications", "accountant")).json();
  assert.deepEqual(Object.keys(accountant.reports), ["payment", "accounting-team"]);
  assert.deepEqual(accountant.reports.payment.map((item) => item.id), ["accounting-payment", "direct-payment"]);
  for (const role of ["employee", "inactive", null]) {
    assert.equal((await request("/api/report-notifications", role)).status, 403);
  }
});

test("report loads carry matching snapshots and updates change their versions", async () => {
  const summary = await (await request("/api/report-notifications", "admin")).json();
  for (const reportKey of ["online", "late", "overview"]) {
    const result = await (await request(`/api/attendance-overview?month=2026-10&report=${reportKey}`, "admin")).json();
    assert.deepEqual(result.reportNotificationSnapshot, { accountId: "admin", reportKey, items: summary.reports[reportKey] });
  }
  const personnel = await (await request("/api/proposals?scope=all", "admin")).json();
  assert.deepEqual(personnel.reportNotificationSnapshot.items, summary.reports.personnel);
  const payment = await (await request("/api/proposals?scope=payment-report", "accountant")).json();
  assert.deepEqual(payment.reportNotificationSnapshot.items.map((item) => item.id), ["accounting-payment", "direct-payment"]);
  fs.writeFileSync(path.join(directory, "proposals.json"), JSON.stringify([{ ...proposal, status: "approved" }, ...payments]));
  const updated = await (await request("/api/report-notifications", "admin")).json();
  assert.notEqual(updated.reports.personnel[0].version, summary.reports.personnel[0].version);
  assert.deepEqual(updated.reports.payment, summary.reports.payment);
});

test("payment report badges and review queues remain isolated by recipient", async () => {
  for (const role of ["admin", "ceo", "accountant"]) {
    const summary = await (await request("/api/report-notifications", role)).json();
    const report = await (await request("/api/proposals?scope=payment-report", role)).json();
    const expected = role === "accountant" ? ["accounting-payment", "direct-payment"] : ["management-payment", "accounting-payment"];
    assert.deepEqual(report.proposals.map((item) => item.id), expected);
    assert.deepEqual(report.reportNotificationSnapshot.items, summary.reports.payment);
    const queue = await (await request("/api/proposals?scope=review-queue", role)).json();
    assert.deepEqual(queue.proposals.filter((item) => item.type === "payment").map((item) => item.id), role === "accountant" ? ["accounting-payment", "direct-payment"] : ["management-payment"]);
  }
  const beforeAdmin = await (await request("/api/report-notifications", "admin")).json();
  const beforeAccountant = await (await request("/api/report-notifications", "accountant")).json();
  const file = path.join(directory, "proposals.json");
  const original = fs.readFileSync(file, "utf8");
  try {
    const records = JSON.parse(original);
    records.find((item) => item.id === "direct-payment").reason = "Updated direct accountant proposal";
    fs.writeFileSync(file, JSON.stringify(records));
    const afterAdmin = await (await request("/api/report-notifications", "admin")).json();
    const afterAccountant = await (await request("/api/report-notifications", "accountant")).json();
    assert.deepEqual(afterAdmin.reports.payment, beforeAdmin.reports.payment);
    assert.notDeepEqual(afterAccountant.reports.payment, beforeAccountant.reports.payment);
  } finally {
    fs.writeFileSync(file, original);
  }
});

test("signed proposals preserve documents and payment routing", async () => {
  const payload = { type: "leave", date: "2026-10-12", reason: "Test signature", signatureName: "Nguyễn Văn A" };
  const post = (data) => fetch(`${baseUrl}/api/proposals`, {
    method: "POST",
    headers: { Cookie: "gusa_session=employee-session", "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  for (const signatureData of ["", "data:image/svg+xml;base64,AAAA", `data:image/png;base64,${"A".repeat(270000)}`]) {
    const response = await post({ ...payload, signatureData });
    assert.equal(response.status, 400);
    assert.match(await response.text(), /ký/);
  }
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
  const png = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", header), chunk("IDAT", require("node:zlib").deflateSync(pixels)), chunk("IEND", Buffer.alloc(0))]);
  const signatureData = `data:image/png;base64,${png.toString("base64")}`;
  for (const signatureName of ["", "   ", "A".repeat(151)]) {
    assert.equal((await post({ ...payload, signatureData, signatureName })).status, 400);
  }
  const response = await post({ ...payload, signatureData });
  assert.equal(response.status, 201);
  const saved = (await response.json()).proposal;
  assert.equal(saved.signatureData, signatureData);
  assert.equal(saved.signatureName, payload.signatureName);
  const loaded = await (await request("/api/proposals", "employee")).json();
  // The list carries a link instead of the signature itself (it was ~90% of each proposal's size).
  const listed = loaded.proposals.find((item) => item.id === saved.id);
  assert.equal(listed.signatureData, undefined);
  assert.match(listed.signatureUrl, new RegExp(`^/api/proposals/${saved.id}/signature\\?v=[0-9a-f]{12}$`));
  const image = await request(listed.signatureUrl, "employee");
  assert.equal(image.status, 200);
  assert.equal(image.headers.get("content-type"), "image/png");
  assert.equal(Buffer.from(await image.arrayBuffer()).toString("base64"), signatureData.slice("data:image/png;base64,".length));
  assert.equal((await request(listed.signatureUrl, "employee-two")).status, 403);
  assert.equal(loaded.proposals.find((item) => item.id === saved.id).signatureName, payload.signatureName);
  const documentUrl = `/api/proposals/${saved.id}/document`;
  const preview = await request(`${documentUrl}?format=html`, "employee");
  assert.equal(preview.status, 200);
  const html = await preview.text();
  assert.ok(html.includes("Nguyễn Văn A"));
  assert.ok(html.includes(signatureData));
  assert.ok(!html.includes('<p class="draft">'));
  const pdf = await request(`${documentUrl}?format=pdf`, "employee");
  assert.equal(pdf.headers.get("content-type"), "application/pdf");
  assert.match(pdf.headers.get("content-disposition"), /attachment; filename=".*\.pdf"/);
  const pdfBytes = Buffer.from(await pdf.arrayBuffer());
  assert.equal(pdfBytes.subarray(0, 5).toString(), "%PDF-");
  assert.ok(pdfBytes.toString("latin1").includes("/Subtype /Image"));
  for (const role of ["admin", "ceo"]) assert.equal((await request(`${documentUrl}?format=pdf`, role)).status, 200);
  for (const role of ["accountant", "inactive", null]) assert.equal((await request(`${documentUrl}?format=pdf`, role)).status, 403);
  const originalProposals = JSON.parse(fs.readFileSync(path.join(directory, "proposals.json"), "utf8"));
  fs.writeFileSync(path.join(directory, "proposals.json"), JSON.stringify([...originalProposals, { ...saved, id: "someone-else", userId: "another-employee" }]));
  assert.equal((await request("/api/proposals/someone-else/document?format=pdf", "employee")).status, 403);
  assert.equal((await request("/api/proposals/missing/document?format=pdf", "employee")).status, 404);
  assert.equal((await request(`${documentUrl}?format=unknown`, "employee")).status, 400);
  async function decide(id, role, changes) {
    return fetch(`${baseUrl}/api/proposals/status`, { method: "POST", headers: { Cookie: `gusa_session=${role}-session`, "Content-Type": "application/json" }, body: JSON.stringify({ id, ...changes }) });
  }
  for (const paymentFlow of ["ceo", "accountant"]) {
    const payment = await post({ ...payload, type: "payment", category: "Không dùng tổng từ client", amount: "1", paymentFlow, signatureData, reason: "", paymentDepartment: "Marketing", paymentItems: [{ description: "Mua văn phòng phẩm", amount: 1000000, document: "Hóa đơn A" }, { description: "Vận chuyển", amount: 250000, document: "" }], paymentAccountName: "Nguyễn Văn A", paymentAccountNumber: "0012345678", paymentBankName: "Ngân hàng A" });
    assert.equal(payment.status, 201);
    const paymentProposal = (await payment.json()).proposal;
    assert.equal(paymentProposal.paymentFlow, paymentFlow);
    assert.equal(paymentProposal.paymentStage, paymentFlow === "ceo" ? "management" : "accounting");
    assert.equal(paymentProposal.signatureData, signatureData);
    assert.equal(paymentProposal.amount, "1250000");
    assert.equal(paymentProposal.paymentAccountNumber, "0012345678");
    assert.equal(paymentProposal.paymentItems.length, 2);
    for (const role of ["admin", "ceo"]) {
      const report = await (await request("/api/proposals?scope=payment-report", role)).json();
      const summary = await (await request("/api/report-notifications", role)).json();
      assert.equal(report.proposals.some((item) => item.id === paymentProposal.id), paymentFlow === "ceo");
      assert.equal(summary.reports.payment.some((item) => item.id === paymentProposal.id), paymentFlow === "ceo");
    }
    const htmlResponse = await request(`/api/proposals/${paymentProposal.id}/document?format=html`, "employee");
    const paymentHtml = await htmlResponse.text();
    assert.ok(paymentHtml.includes("Mẫu số: 05-TT"));
    assert.ok(paymentHtml.includes("Một triệu hai trăm năm mươi nghìn đồng"));
    assert.ok(paymentHtml.includes("0012345678"));
    const url = `/api/proposals/${paymentProposal.id}/document?format=pdf`;
    assert.equal((await request(url, "employee")).status, 200);
    if (paymentFlow === "ceo") {
      assert.equal((await request(url, "accountant")).status, 403);
      assert.equal((await decide(paymentProposal.id, "accountant", { action: "confirm" })).status, 403);
      const approved = await decide(paymentProposal.id, "ceo", { status: "approved" });
      assert.equal(approved.status, 200);
      assert.equal((await approved.json()).proposal.paymentStage, "accounting");
      const accountingSummary = await (await request("/api/report-notifications", "accountant")).json();
      assert.ok(accountingSummary.reports.payment.some((item) => item.id === paymentProposal.id));
    } else {
      assert.equal((await decide(paymentProposal.id, "ceo", { status: "approved" })).status, 409);
    }
    assert.equal((await request(url, "accountant")).status, 200);
    const confirmed = await decide(paymentProposal.id, "accountant", { action: "confirm" });
    assert.equal(confirmed.status, 200);
    const final = (await confirmed.json()).proposal;
    assert.equal(final.paymentStage, "completed");
    assert.equal(final.status, "approved");
  }
  assert.equal((await post({ ...payload, type: "payment", category: "Test", amount: "0", signatureData })).status, 400);
  assert.equal((await post({ ...payload, type: "payment", category: "Test", amount: "100", signatureData, paymentFileName: "bad.pdf", paymentFileData: "invalid" })).status, 400);
  const paymentPayload = { ...payload, type: "payment", category: "Test", amount: "100", signatureData };
  for (const invalid of [{ signatureData: "" }, { signatureName: " " }, { reason: "" }]) {
    assert.equal((await post({ ...paymentPayload, ...invalid })).status, 400);
  }
  for (const invalid of [
    { paymentItems: null },
    { paymentDepartment: "Marketing", paymentItems: [{ description: "A", amount: "1.5" }] },
    { paymentDepartment: "Marketing", paymentItems: [{ description: "A", amount: "10" }], paymentAccountNumber: "001234" },
  ]) assert.equal((await post({ ...paymentPayload, ...invalid })).status, 400);
  const attached = await post({ ...paymentPayload, paymentFlow: "accountant", paymentFileName: "test.txt", paymentFileData: "data:text/plain;base64,dGVzdA==" });
  assert.equal(attached.status, 201);
  const attachedId = (await attached.json()).proposal.id;
  const rejected = await decide(attachedId, "accountant", { action: "accounting-reject", rejectionReason: "Thiếu chứng từ hợp lệ" });
  assert.equal(rejected.status, 200);
  assert.equal((await rejected.json()).proposal.paymentStage, "rejected");
  const management = await post({ ...paymentPayload, paymentFlow: "ceo" });
  const managementId = (await management.json()).proposal.id;
  const managementRejected = await decide(managementId, "admin", { status: "rejected", rejectionReason: "Vượt ngân sách tháng" });
  assert.equal(managementRejected.status, 200);
  assert.equal((await managementRejected.json()).proposal.rejectionReason, "Vượt ngân sách tháng");
  const noReason = await post({ ...paymentPayload, paymentFlow: "ceo" });
  const noReasonRejected = await decide((await noReason.json()).proposal.id, "ceo", { status: "rejected" });
  assert.equal(noReasonRejected.status, 200);
  assert.equal((await noReasonRejected.json()).proposal.rejectionReason, undefined);
  assert.equal((await decide(managementId, "accountant", { action: "confirm" })).status, 409);
  const legacy = await request("/api/proposals/personnel-1/document?format=pdf", "employee");
  assert.equal(legacy.status, 200);
  assert.equal((await request("/api/proposals/management-payment/document?format=pdf", "admin")).status, 200);
});

test("only Admin and CEO can permanently delete proposals in any status and their attachments", async () => {
  const file = path.join(directory, "proposals.json");
  const original = fs.readFileSync(file, "utf8");
  const records = [
    { id: "delete-pending", userId: "employee", type: "leave", status: "pending" },
    { id: "delete-approved", userId: "employee", type: "leave", status: "approved" },
    { id: "delete-rejected", userId: "employee", type: "leave", status: "rejected" },
  ];
  const attachmentsDirectory = path.join(directory, "attachments");
  fs.mkdirSync(attachmentsDirectory, { recursive: true });
  const attachment = path.join(attachmentsDirectory, "delete-pending.evidence.txt");
  fs.writeFileSync(attachment, "data:text/plain;base64,dGVzdA==");
  const remove = (id, role) => fetch(`${baseUrl}/api/proposals/${id}`, {
    method: "DELETE",
    headers: role ? { Cookie: `gusa_session=${role}-session` } : {},
  });
  try {
    fs.writeFileSync(file, JSON.stringify(records));
    for (const role of ["accountant", "employee", "inactive", null]) {
      assert.equal((await remove("delete-pending", role)).status, 403);
    }
    assert.equal(fs.existsSync(attachment), true);
    for (const [id, role] of [["delete-pending", "admin"], ["delete-approved", "ceo"], ["delete-rejected", "admin"]]) {
      const response = await remove(id, role);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { deleted: true, proposalId: id });
    }
    assert.equal(fs.existsSync(attachment), false);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), []);
    assert.equal((await remove("missing", "admin")).status, 404);
  } finally {
    fs.writeFileSync(file, original);
  }
});

// Pages refresh from live signals instead of polling: every proposal save must reach the open pages.
async function openLiveEvents(role) {
  const controller = new AbortController();
  const response = await fetch(`${baseUrl}/api/proposals/events`, { headers: { Cookie: `gusa_session=${role}-session` }, signal: controller.signal });
  const decoder = new TextDecoder();
  let buffer = "";
  (async () => { try { for await (const chunk of response.body) buffer += decoder.decode(chunk, { stream: true }); } catch {} })();
  return {
    async next(eventName, timeoutMs = 3000) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const match = buffer.match(new RegExp(`event: ${eventName}\\ndata: (.*)\\n\\n`));
        if (match) { buffer = buffer.slice(match.index + match[0].length); return JSON.parse(match[1]); }
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      throw new Error(`no "${eventName}" event for ${role}`);
    },
    close() { controller.abort(); },
  };
}

test("saving proposals sends a data-free change signal to every open page", async () => {
  const admin = await openLiveEvents("admin");
  const employee = await openLiveEvents("employee");
  try {
    await admin.next("connected");
    await employee.next("connected");
    const plan = { id: "live-plan", userId: "employee", type: "schedule-change", status: "submitted", date: "2099-01-01", plan: { members: [] } };
    fs.writeFileSync(path.join(directory, "proposals.json"), JSON.stringify([plan]));
    const saved = await fetch(`${baseUrl}/api/proposals/seen`, { method: "POST", headers: { Cookie: "gusa_session=admin-session", "Content-Type": "application/json" }, body: JSON.stringify({ id: plan.id, seen: true }) });
    assert.equal(saved.status, 200);
    assert.deepEqual(await admin.next("data-changed"), { kinds: ["proposals"] });
    assert.deepEqual(await employee.next("data-changed"), { kinds: ["proposals"] });
  } finally {
    admin.close();
    employee.close();
  }
});
