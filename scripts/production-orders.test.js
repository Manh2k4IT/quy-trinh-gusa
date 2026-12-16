const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { createProductionOrders } = require("../production-orders");

const user = { id: "receiver", name: "Người tiếp nhận", status: "active", role: "employee" };
const order = (status) => ({
  id: "order-1",
  code: "SX-TEST-001",
  status,
  createdBy: { id: "creator", name: "Người lập" },
  proposal: { productCode: "SP-001", productName: "Sản phẩm", quantity: 100 },
  fabrics: [],
  history: [],
});

function setup(initialOrder, role, { notifyGroup = async () => false, getLocalDateKey } = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "production-orders-test-"));
  const orderFile = path.join(directory, "production-orders.json");
  fs.writeFileSync(orderFile, JSON.stringify([initialOrder]));
  fs.writeFileSync(path.join(directory, "production-settings.json"), JSON.stringify({ assignees: { [role]: [user.id] } }));
  const api = createProductionOrders({
    dataPath: (name) => path.join(directory, name),
    users: new Map([[user.id, user]]),
    getCurrentUser: (req) => req.user,
    isManagementUser: (candidate) => candidate.role === "admin",
    getUserKey: (candidate) => candidate.id,
    sendJson: (res, status, body) => { res.status = status; res.body = body; },
    send: (res, status, body) => { res.status = status; res.body = body; },
    notify: async () => {},
    notifyGroup,
    getLocalDateKey,
  });
  return { api, orderFile, cleanup: () => fs.rmSync(directory, { recursive: true, force: true }) };
}

function setAssignments(fixture, assignments) {
  const settingsPath = path.join(path.dirname(fixture.orderFile), "production-settings.json");
  const settings = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
  settings.assignees = { ...settings.assignees, ...assignments };
  fs.writeFileSync(settingsPath, JSON.stringify(settings));
}

async function postAction(api, action, payload = {}, actingUser = user) {
  const req = {
    method: "POST",
    url: "/api/production/order-1/action",
    user: actingUser,
    async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify({ action, ...payload })); },
  };
  const res = {};
  await api.handle(req, res);
  return res;
}

async function postCreate(api, payload) {
  const req = {
    method: "POST",
    url: "/api/production",
    user,
    async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify(payload)); },
  };
  const res = {};
  await api.handle(req, res);
  return res;
}

async function getFile(api, fileId) {
  const req = {
    method: "GET",
    url: `/api/production/order-1/files/${fileId}`,
    user,
    async *[Symbol.asyncIterator]() {},
  };
  const res = {
    writeHead(status, headers) { this.status = status; this.headers = headers; },
    end(body) { this.body = body; },
  };
  await api.handle(req, res);
  return res;
}

test("proposal color is saved separately from fabric rows", async () => {
  const groupNotifications = [];
  const fixture = setup(order("approval-1"), "create", {
    notifyGroup: async (message) => { groupNotifications.push(message); return true; },
  });
  fs.writeFileSync(path.join(path.dirname(fixture.orderFile), "production-settings.json"), JSON.stringify({
    assignees: { create: [user.id], "approval-1": [user.id] },
  }));
  try {
    const response = await postCreate(fixture.api, {
      date: "2026-11-27",
      productCode: "SP-NEW-1",
      productName: "Sản phẩm mới",
      reason: "Đề xuất sản xuất",
      quantity: "5",
      fabricNorm: "1",
      sampleStatus: "Có",
      patternStatus: "Có",
      imageStatus: "Có",
      sampleSize: "S",
      productImage: "data:image/png;base64,aGVsbG8=",
      signatureName: "Người lập",
      signatureData: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB",
      sizeColumns: ["S"],
      technicalRows: [{ color: "Đỏ", sizes: ["5"] }],
    });

    assert.equal(response.status, 201);
    assert.equal(response.body.order.proposal.technicalRows[0].color, "Đỏ");
    assert.equal(response.body.order.proposal.technicalRows[0].item, "");
    assert.deepEqual(response.body.order.fabrics, []);
    assert.equal(groupNotifications.length, 1);
    assert.equal(groupNotifications[0].title, "Quy trình sản xuất");
    assert.match(groupNotifications[0].body, /đang chờ xử lý bởi Người tiếp nhận: Bước 1 · Duyệt cấp 1/);
    assert.equal(groupNotifications[0].path, `/production.html?id=${response.body.order.id}`);
    assert.equal(groupNotifications[0].includeProposalImage, true);
    assert.equal(groupNotifications[0].order.code, response.body.order.code);
  } finally {
    fixture.cleanup();
  }
});

test("delivery reminders are sent two days and one day before the expected date, once each", async () => {
  const reminders = [];
  let currentDate = "2027-12-29";
  const initial = order("in-production");
  initial.workshop = { expectedDate: "2027-12-31" };
  const fixture = setup(initial, "production-complete", {
    notifyGroup: async (reminder) => { reminders.push(reminder); return true; },
    getLocalDateKey: () => currentDate,
  });
  try {
    await fixture.api.sendDeliveryDateReminders();
    await fixture.api.sendDeliveryDateReminders();
    assert.equal(reminders.length, 1);
    assert.equal(reminders[0].title, "Nhắc ngày giao dự kiến");
    assert.match(reminders[0].body, /còn 2 ngày đến ngày giao dự kiến 31\/12\/2027/);
    assert.match(reminders[0].body, /Người được phân công: Người tiếp nhận/);

    currentDate = "2027-12-30";
    await fixture.api.sendDeliveryDateReminders();
    await fixture.api.sendDeliveryDateReminders();
    assert.equal(reminders.length, 2);
    assert.match(reminders[1].body, /còn 1 ngày đến ngày giao dự kiến 31\/12\/2027/);
    const savedOrder = JSON.parse(fs.readFileSync(fixture.orderFile, "utf8"))[0];
    assert.deepEqual(savedOrder.workshop.deliveryRemindersSent, ["2027-12-31:2", "2027-12-31:1"]);
  } finally {
    fixture.cleanup();
  }
});

test("delivery reminders retry failed sends and skip completed orders", async () => {
  let sent = false;
  const reminders = [];
  const initial = order("in-production");
  initial.workshop = { expectedDate: "2027-12-31" };
  const fixture = setup(initial, "production-complete", {
    notifyGroup: async (reminder) => {
      reminders.push(reminder);
      return sent;
    },
    getLocalDateKey: () => "2027-12-29",
  });
  try {
    await fixture.api.sendDeliveryDateReminders();
    sent = true;
    await fixture.api.sendDeliveryDateReminders();
    assert.equal(reminders.length, 2);
    assert.equal(JSON.parse(fs.readFileSync(fixture.orderFile, "utf8"))[0].workshop.deliveryRemindersSent.length, 1);

    const savedOrders = JSON.parse(fs.readFileSync(fixture.orderFile, "utf8"));
    savedOrders[0].status = "completed";
    fs.writeFileSync(fixture.orderFile, JSON.stringify(savedOrders));
    await fixture.api.sendDeliveryDateReminders();
    assert.equal(reminders.length, 2);

    savedOrders[0].status = "rejected";
    fs.writeFileSync(fixture.orderFile, JSON.stringify(savedOrders));
    await fixture.api.sendDeliveryDateReminders();
    assert.equal(reminders.length, 2);
  } finally {
    fixture.cleanup();
  }
});

test("completed steps can be corrected by a currently assigned user with a required reason", async () => {
  const groupNotifications = [];
  const initial = order("approval-2");
  initial.proposal.suggestedSellingPrice = 180000;
  initial.proposal.approval1SuggestedSellingPrice = 180000;
  initial.approvals = { "approval-1": { name: "Người tiếp nhận" } };
  initial.history.push({
    at: "2026-12-01T10:00:00.000Z",
    stage: "approval-1",
    action: "Đã duyệt cấp 1",
    id: user.id,
    name: user.name,
    assignedTo: [user.id],
  });
  const fixture = setup(initial, "approval-2", {
    notifyGroup: async (message) => { groupNotifications.push(message); return true; },
  });
  setAssignments(fixture, { "approval-1": [user.id] });
  try {
    const missingReason = await postAction(fixture.api, "edit-step", {
      step: "approval-1",
      suggestedSellingPrice: "190000",
    });
    assert.equal(missingReason.status, 400);
    assert.match(missingReason.body, /nêu rõ lý do/);

    const edited = await postAction(fixture.api, "edit-step", {
      step: "approval-1",
      suggestedSellingPrice: "190000",
      reason: "Đã nhập nhầm giá",
    });
    assert.equal(edited.status, 200);
    assert.equal(edited.body.order.status, "approval-2");
    assert.equal(edited.body.order.proposal.suggestedSellingPrice, 190000);
    assert.ok(edited.body.order.editableStages.includes("approval-1"));
    assert.equal(edited.body.order.history.at(-1).correction, true);
    assert.equal(edited.body.order.history.at(-1).note, "Đã nhập nhầm giá");
    assert.equal(groupNotifications.length, 1);
    assert.match(groupNotifications[0].body, /đã chỉnh sửa Bước 1 \(Bước 1 · Duyệt cấp 1\)/);
    assert.match(groupNotifications[0].body, /Lý do: Đã nhập nhầm giá/);
    assert.equal(groupNotifications[0].includeProposalImage, false);
  } finally {
    fixture.cleanup();
  }
});

test("completed-step corrections are limited to users assigned to that step", async () => {
  const initial = order("approval-2");
  initial.proposal.suggestedSellingPrice = 180000;
  initial.history.push({
    at: "2026-12-01T10:00:00.000Z",
    stage: "approval-1",
    action: "Đã duyệt cấp 1",
    id: "step-owner",
    name: "Người thực hiện",
    assignedTo: ["previous-assignee"],
  });
  const fixture = setup(initial, "approval-2");
  setAssignments(fixture, { "approval-1": [user.id] });
  try {
    const payload = {
      step: "approval-1",
      suggestedSellingPrice: "190000",
      reason: "Chỉnh thông tin",
    };
    const assignedCoworker = await postAction(fixture.api, "edit-step", payload);
    assert.equal(assignedCoworker.status, 200);

    const administrator = await postAction(fixture.api, "edit-step", payload, {
      id: "admin",
      name: "Quản trị",
      role: "admin",
      status: "active",
    });
    assert.equal(administrator.status, 403);

    const unassignedPerformer = await postAction(fixture.api, "edit-step", payload, {
      id: "step-owner",
      name: "Người thực hiện",
      role: "employee",
      status: "active",
    });
    assert.equal(unassignedPerformer.status, 403);
    assert.ok(assignedCoworker.body.order.editableStages.includes("approval-1"));
  } finally {
    fixture.cleanup();
  }
});

test("fabric preparation corrections preserve matching post-wash data and current progress", async () => {
  const groupNotifications = [];
  const initial = order("reconcile");
  initial.proposal.sizeColumns = ["S"];
  initial.proposal.technicalRows = [{ item: "VAI-01", requirement: "10", actual: "9.9", sizes: ["10"] }];
  initial.fabrics = [{ fabricCode: "VAI-01", plannedMeters: 10, cutMeters: 10, washedMeters: 9.9 }];
  initial.reconcile = { at: "2026-12-01T10:00:00.000Z", overLimit: [] };
  initial.history.push({
    at: "2026-12-01T10:00:00.000Z",
    stage: "fabric-prep-before-wash",
    action: "Đã xác nhận soạn vải trước wash",
    id: user.id,
    name: user.name,
    assignedTo: [user.id],
  });
  const fixture = setup(initial, "reconcile", {
    notifyGroup: async (message) => { groupNotifications.push(message); return true; },
  });
  setAssignments(fixture, { "fabric-prep": [user.id] });
  try {
    const response = await postAction(fixture.api, "edit-step", {
      step: "fabric-prep-before-wash",
      reason: "Số lượng theo size nhập thiếu",
      sizeColumns: ["S", "M"],
      technicalRows: [{ item: "VAI-01", requirement: "10.2", sizes: ["8", "4"] }],
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.order.status, "reconcile");
    assert.equal(response.body.order.proposal.quantity, 12);
    assert.deepEqual(response.body.order.proposal.sizeColumns, ["S", "M"]);
    assert.equal(response.body.order.fabrics[0].cutMeters, 10.2);
    assert.equal(response.body.order.fabrics[0].washedMeters, 9.9);
    assert.equal(response.body.order.proposal.technicalRows[0].actual, "9.9");
    const reopened = {};
    await fixture.api.handle({ method: "GET", url: "/api/production", user }, reopened);
    assert.equal(reopened.body.orders[0].fabrics[0].washedMeters, 9.9);
    assert.equal(reopened.body.orders[0].proposal.technicalRows[0].actual, "9.9");
    const invalidCut = await postAction(fixture.api, "edit-step", {
      step: "fabric-prep-before-wash",
      reason: "Thử giảm số mét trước wash",
      sizeColumns: ["S"],
      technicalRows: [{ item: "VAI-01", requirement: "8", sizes: ["8"] }],
    });
    assert.equal(invalidCut.status, 400);
    const afterRejectedEdit = {};
    await fixture.api.handle({ method: "GET", url: "/api/production", user }, afterRejectedEdit);
    assert.equal(afterRejectedEdit.body.orders[0].fabrics[0].cutMeters, 10.2);
    assert.equal(afterRejectedEdit.body.orders[0].fabrics[0].washedMeters, 9.9);
    assert.equal(groupNotifications.length, 1);
    assert.equal(groupNotifications[0].includeProposalImage, true);
    assert.match(groupNotifications[0].body, /đã chỉnh sửa Bước 3/);
    assert.match(groupNotifications[0].body, /Lý do: Số lượng theo size nhập thiếu/);
  } finally {
    fixture.cleanup();
  }
});

test("production completion moves the order to product receiving", async () => {
  const fixture = setup(order("in-production"), "production-complete");
  try {
    const response = await postAction(fixture.api, "complete-production");
    assert.equal(response.status, 200);
    assert.equal(response.body.order.status, "product-receive");
  } finally {
    fixture.cleanup();
  }
});

test("final level 2 approval uses the step 6 price as the final price", async () => {
  const missingPriceFixture = setup(order("final-approval-2"), "final-approval-2");
  try {
    const missingPrice = await postAction(missingPriceFixture.api, "approve", {
      approvalName: "Người duyệt",
      approvalSignature: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB",
    });
    assert.equal(missingPrice.status, 400);
    assert.match(missingPrice.body, /giá bán tính ở Bước 6/);
  } finally {
    missingPriceFixture.cleanup();
  }

  const initial = order("final-approval-2");
  initial.sellingPrice = { value: 250000 };
  initial.proposal.approval2SuggestedSellingPrice = 120000;
  initial.approvals = { "approval-2": { name: "Duyệt cấp 2" } };
  const fixture = setup(initial, "final-approval-2");
  try {
    const response = await postAction(fixture.api, "approve", {
      approvalName: "Người duyệt",
      approvalSignature: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB",
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.order.status, "print-label");
    assert.equal(response.body.order.finalSellingPrice.value, 250000);
    assert.equal(response.body.order.finalSellingPrice.source, "step-6");
    assert.match(response.body.order.history[response.body.order.history.length - 1].action, /Duyệt giá Bước 6/);
  } finally {
    fixture.cleanup();
  }
});

test("final level 2 can reject the step 6 price and approve an alternate final price", async () => {
  const initial = order("final-approval-2");
  initial.sellingPrice = { value: 250000 };
  initial.proposal.approval2SuggestedSellingPrice = 120000;
  initial.approvals = { "approval-2": { name: "Duyệt cấp 2" } };
  const fixture = setup(initial, "final-approval-2");
  try {
    const rejectOrder = await postAction(fixture.api, "reject", { note: "Giá Bước 6 cần điều chỉnh." });
    assert.equal(rejectOrder.status, 400);

    const response = await postAction(fixture.api, "approve", {
      approvalName: "Người duyệt",
      approvalSignature: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB",
      finalSellingPrice: "300000",
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.order.status, "print-label");
    assert.equal(response.body.order.sellingPrice.value, 250000);
    assert.equal(response.body.order.finalSellingPrice.value, 300000);
    assert.equal(response.body.order.finalSellingPrice.source, "adjusted-at-final-approval");
    assert.match(response.body.order.history[response.body.order.history.length - 1].action, /Từ chối giá Bước 6, chốt giá thay thế/);
  } finally {
    fixture.cleanup();
  }
});

test("legacy final approvals use the step 6 price as the final price", async () => {
  const initial = order("in-production");
  initial.sellingPrice = { value: 250000 };
  initial.proposal.suggestedSellingPrice = 120000;
  initial.approvals = { "approval-2": { name: "Duyệt cấp 2" }, "final-approval-2": { name: "Người duyệt" } };
  initial.finalSellingPrice = { value: 120000, source: "approval-2" };
  const fixture = setup(initial, "production-complete");
  try {
    const response = {};
    await fixture.api.handle({ method: "GET", url: "/api/production", user }, response);
    assert.equal(response.body.orders[0].finalSellingPrice.value, 250000);
    assert.equal(response.body.orders[0].finalSellingPrice.source, "step-6");
  } finally {
    fixture.cleanup();
  }
});

test("label printing requires a photo and advances to production", async () => {
  const fixture = setup(order("print-label"), "print-label");
  try {
    const missingPhoto = await postAction(fixture.api, "confirm-label-print");
    assert.equal(missingPhoto.status, 400);
    assert.match(missingPhoto.body, /ảnh tem đã in/);

    const confirmed = await postAction(fixture.api, "confirm-label-print", {
      files: [{ name: "tem.png", data: "data:image/png;base64,aGVsbG8=" }],
    });
    assert.equal(confirmed.status, 200);
    assert.equal(confirmed.body.order.status, "in-production");
    assert.equal(confirmed.body.order.labelPrint.files.length, 1);
    const photo = await getFile(fixture.api, confirmed.body.order.labelPrint.files[0].id);
    assert.equal(photo.status, 200);
    assert.equal(photo.headers["Content-Type"], "image/png");
  } finally {
    fixture.cleanup();
  }
});

test("approval level 1 requires and saves suggested selling price", async () => {
  const groupNotifications = [];
  const fixture = setup(order("approval-1"), "approval-1", {
    notifyGroup: async (message) => { groupNotifications.push(message); return true; },
  });
  try {
    const missing = await postAction(fixture.api, "approve", {
      approvalName: "Người duyệt",
      approvalSignature: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB",
    });
    assert.equal(missing.status, 400);
    assert.match(missing.body, /giá bán đề xuất/);

    const accepted = await postAction(fixture.api, "approve", {
      approvalName: "Người duyệt",
      approvalSignature: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB",
      suggestedSellingPrice: "180000",
    });
    assert.equal(accepted.status, 200);
    assert.equal(accepted.body.order.status, "approval-2");
    assert.equal(accepted.body.order.proposal.suggestedSellingPrice, 180000);
    assert.equal(accepted.body.order.proposal.approval1SuggestedSellingPrice, 180000);
    assert.equal(groupNotifications.at(-1).includeProposalImage, false);
    assert.match(groupNotifications.at(-1).body, /Bước vừa hoàn thành: Bước 1 — Người tiếp nhận \(Đã duyệt cấp 1\)/);
  } finally {
    fixture.cleanup();
  }
});

test("approval level 2 preserves the level 1 price and saves its own price", async () => {
  const initialOrder = order("approval-2");
  initialOrder.proposal.suggestedSellingPrice = 180000;
  const groupNotifications = [];
  const fixture = setup(initialOrder, "approval-2", {
    notifyGroup: async (message) => { groupNotifications.push(message); return true; },
  });
  try {
    const missing = await postAction(fixture.api, "approve", {
      approvalName: "Người duyệt",
      approvalSignature: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB",
    });
    assert.equal(missing.status, 400);
    assert.match(missing.body, /giá bán đề xuất/);

    const response = await postAction(fixture.api, "approve", {
      approvalName: "Người duyệt",
      approvalSignature: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB",
      suggestedSellingPrice: "999999",
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.order.status, "fabric-prep-before-wash");
    assert.equal(response.body.order.proposal.suggestedSellingPrice, 999999);
    assert.equal(response.body.order.proposal.approval1SuggestedSellingPrice, 180000);
    assert.equal(response.body.order.proposal.approval2SuggestedSellingPrice, 999999);
    assert.equal(groupNotifications.at(-1).includeProposalImage, true);
    assert.match(groupNotifications.at(-1).body, /Bước vừa hoàn thành: Bước 2 — Người tiếp nhận \(Đã duyệt cấp 2\)/);
  } finally {
    fixture.cleanup();
  }
});

test("fabric prep is the third workflow stage and precedes post-wash reconciliation", async () => {
  const fixture = setup(order("approval-2"), "approval-2");
  try {
    const response = {};
    await fixture.api.handle({ method: "GET", url: "/api/production", user }, response);
    assert.deepEqual(response.body.stageOrder.slice(0, 4), [
      "approval-1",
      "approval-2",
      "fabric-prep-before-wash",
      "reconcile",
    ]);
    assert.deepEqual(Object.keys(response.body.roles), [
      "create",
      "approval-1",
      "approval-2",
      "fabric-prep",
      "fabric-prep-after-wash",
      "reconcile",
      "handover",
      "workshop-receive",
      "selling-price",
      "price-approval-1",
      "final-approval-2",
      "print-label",
      "production-complete",
      "product-receive",
      "view-history",
    ]);
    assert.deepEqual(
      ["approval-1", "approval-2", "fabric-prep-before-wash", "reconcile", "fabric-prep", "handover", "workshop-receive", "selling-price", "price-approval-1", "final-approval-2", "print-label", "in-production", "product-receive"]
        .map((stage) => response.body.stages[stage].step),
      ["Bước 1", "Bước 2", "Bước 3", "Bước 4", "Bước 5", "Bước 6", "Bước 7", "Bước 8", "Bước 9", "Bước 10", "Bước 11", "Bước 12", "Bước 13"],
    );
    assert.equal(response.body.roles["fabric-prep"].label, "Bước 3 · Soạn vải");
    assert.equal(response.body.roles["fabric-prep-after-wash"].label, "Bước 5 · Xác nhận bảng sau wash");
    assert.equal(response.body.stages["fabric-prep"].role, "fabric-prep-after-wash");
    assert.equal(response.body.roles.reconcile.label, "Bước 4 · Đối chiếu sau wash");
    assert.equal(response.body.roles["price-approval-1"].label, "Bước 9 · Duyệt cấp 1 giá bán");
    assert.equal(response.body.roles["final-approval-2"].label, "Bước 10 · Duyệt cấp 2");
    assert.equal(response.body.roles["product-receive"].label, "Bước 13 · Tiếp nhận sản phẩm");
    assert.deepEqual(response.body.stageOrder.slice(7, 10), ["selling-price", "price-approval-1", "final-approval-2"]);
    assert.deepEqual(response.body.stageOrder.slice(-3), ["print-label", "in-production", "product-receive"]);
    assert.equal(response.body.stages.handover.label, "BÀN GIAO ĐỀ XUẤT SẢN XUẤT");
  } finally {
    fixture.cleanup();
  }
});

test("legacy step 3 assignees are kept for step 5 until it is assigned separately", async () => {
  const fixture = setup(order("fabric-prep"), "fabric-prep");
  try {
    const response = {};
    await fixture.api.handle({ method: "GET", url: "/api/production", user }, response);
    assert.equal(response.body.orders[0].canAct, true);
    assert.deepEqual(response.body.assignees["fabric-prep-after-wash"].map((item) => item.id), [user.id]);
  } finally {
    fixture.cleanup();
  }
});

test("pre-wash fabric prep saves editable fields, ignores after-wash input, then reconciles", async () => {
  const groupNotifications = [];
  const fixture = setup(order("fabric-prep-before-wash"), "fabric-prep", {
    notifyGroup: async (message) => { groupNotifications.push(message); return true; },
  });
  try {
    fs.writeFileSync(fixture.orderFile.replace("production-orders.json", "production-settings.json"), JSON.stringify({
      assignees: { "fabric-prep": [user.id], reconcile: [user.id] },
    }));

    const prepared = await postAction(fixture.api, "prepare-fabric-before-wash", {
      sizeColumns: ["S"],
      technicalRows: [{ item: "VAI-01", requirement: "10", actual: "9", color: "Đỏ", sizes: ["12"] }],
    });
    assert.equal(prepared.status, 200);
    assert.equal(prepared.body.order.status, "reconcile");
    assert.equal(prepared.body.order.proposal.technicalRows[0].item, "VAI-01");
    assert.equal(prepared.body.order.proposal.technicalRows[0].requirement, "10");
    assert.equal(prepared.body.order.proposal.technicalRows[0].actual, "");
    assert.equal(prepared.body.order.proposal.technicalRows[0].color, "Đỏ");
    assert.equal(prepared.body.order.fabrics[0].cutMeters, 10);
    assert.equal(prepared.body.order.fabrics[0].washedMeters, undefined);
    assert.equal(groupNotifications[0].includeProposalImage, true);
    assert.match(groupNotifications[0].body, /Bước vừa hoàn thành: Bước 3 — Người tiếp nhận/);

    const photo = { name: "proof.png", data: "data:image/png;base64,aGVsbG8=" };
    const reconciled = await postAction(fixture.api, "reconcile", {
      fabrics: [{ fabricCode: "VAI-01", washedMeters: "9.9" }],
      erpConfirmed: true,
      proposalPrinted: true,
      photos: { erp: [photo], proposalPrint: [photo] },
    });
    assert.equal(reconciled.status, 200);
    assert.equal(reconciled.body.order.status, "fabric-prep");
    assert.equal(reconciled.body.order.proposal.technicalRows[0].actual, "9.9");
    assert.equal(reconciled.body.order.reconcile.photos.erp.length, 1);
    assert.equal(reconciled.body.order.reconcile.photos.proposalPrint.length, 1);
    assert.equal(groupNotifications[1].includeProposalImage, true);
    assert.match(groupNotifications[1].body, /Bước vừa hoàn thành: Bước 4 — Người tiếp nhận/);
    assert.match(groupNotifications[1].body, /Hao hụt sau wash: VAI-01: hụt 0,1 m \(1,0%; 10 m → 9,9 m\)/);
  } finally {
    fixture.cleanup();
  }
});

test("workshop receive moves to selling price calculation", async () => {
  const groupNotifications = [];
  const fixture = setup(order("workshop-receive"), "workshop-receive", {
    notifyGroup: async (message) => { groupNotifications.push(message); return true; },
  });
  try {
    const response = await postAction(fixture.api, "workshop-receive", {
      unitPrice: "90000",
      expectedDate: "2027-12-31",
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.order.status, "selling-price");
    assert.equal(response.body.order.proposal.deliveryDate, "2027-12-31");
    assert.equal(groupNotifications[0].includeProposalImage, true);
    assert.match(groupNotifications[0].body, /Bước vừa hoàn thành: Bước 7 — Người tiếp nhận/);
  } finally {
    fixture.cleanup();
  }
});

test("accountant selling price moves the order to level-1 price approval", async () => {
  const initial = order("selling-price");
  initial.workshop = { expectedDate: "2027-12-31" };
  const fixture = setup(initial, "selling-price");
  try {
    const response = await postAction(fixture.api, "selling-price", { sellingPrice: "250000" });
    assert.equal(response.status, 200);
    assert.equal(response.body.order.status, "price-approval-1");
    assert.equal(response.body.order.sellingPrice.value, 250000);
  } finally {
    fixture.cleanup();
  }
});

test("level-1 approves the step-8 selling price with a signature, then level 2 reviews it", async () => {
  const initial = order("price-approval-1");
  initial.workshop = { expectedDate: "2027-12-31" };
  initial.sellingPrice = { value: 250000, at: "2026-12-07T01:00:00.000Z", id: "accountant", name: "Kế toán" };
  initial.history.push({ at: "2026-12-07T01:00:00.000Z", stage: "selling-price", action: "Đã tính giá bán 250.000 đ/sản phẩm", id: user.id, name: user.name, assignedTo: [user.id] });
  const fixture = setup(initial, "price-approval-1");
  try {
    const unsigned = await postAction(fixture.api, "approve", { approvalName: "Duyệt cấp 1" });
    assert.equal(unsigned.status, 400);
    assert.match(unsigned.body, /ký/);

    const approved = await postAction(fixture.api, "approve", {
      approvalName: "Duyệt cấp 1",
      approvalSignature: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB",
    });
    assert.equal(approved.status, 200);
    assert.equal(approved.body.order.status, "final-approval-2");
    assert.equal(approved.body.order.approvals["price-approval-1"].name, "Duyệt cấp 1");
    assert.match(approved.body.order.history.at(-1).action, /^Duyệt cấp 1 giá bán 250\.000 đ/);
    assert.deepEqual([approved.body.order.level1SellingPrice.value, approved.body.order.level1SellingPrice.source], [250000, "step-8"]);
    // Sửa giá Bước 8 sau khi cấp 1 đã duyệt: giá đi tiếp phải là giá mới.
    setAssignments(fixture, { "selling-price": [user.id], "final-approval-2": [user.id] });
    const edited = await postAction(fixture.api, "edit-step", { step: "selling-price", sellingPrice: "265000", reason: "Sửa giá" });
    assert.equal(edited.status, 200, edited.body);
    assert.equal(edited.body.order.sellingPrice.value, 265000);
    assert.equal(edited.body.order.level1SellingPrice.value, 265000);
    assert.equal(edited.body.order.priceReapproval, undefined);
    const finalApproved = await postAction(fixture.api, "approve", { approvalName: "Duyệt cấp 2", approvalSignature: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB" });
    assert.equal(finalApproved.status, 200, finalApproved.body);
    assert.match(finalApproved.body.order.history.at(-1).action, /chốt 265\.000 đ/);
  } finally {
    fixture.cleanup();
  }
});

test("level 1 can reject the step-8 price with a replacement price that level 2 then approves", async () => {
  const initial = order("price-approval-1");
  initial.workshop = { expectedDate: "2027-12-31" };
  initial.sellingPrice = { value: 250000, at: "2026-12-07T01:00:00.000Z", id: "accountant", name: "Kế toán" };
  const fixture = setup(initial, "price-approval-1");
  const signature = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB";
  try {
    const invalid = await postAction(fixture.api, "approve", { approvalName: "Cấp 1", approvalSignature: signature, finalSellingPrice: "0" });
    assert.equal(invalid.status, 400);
    const adjusted = await postAction(fixture.api, "approve", { approvalName: "Cấp 1", approvalSignature: signature, finalSellingPrice: "280000" });
    assert.equal(adjusted.status, 200);
    assert.equal(adjusted.body.order.status, "final-approval-2");
    assert.deepEqual([adjusted.body.order.level1SellingPrice.value, adjusted.body.order.level1SellingPrice.source], [280000, "adjusted-at-level-1"]);
    assert.equal(adjusted.body.order.sellingPrice.value, 250000);
    assert.match(adjusted.body.order.history.at(-1).action, /^Từ chối giá Bước 8, cấp 1 chốt giá thay thế 280\.000 đ/);

    const orders = JSON.parse(fs.readFileSync(fixture.orderFile, "utf8"));
    fs.writeFileSync(path.join(path.dirname(fixture.orderFile), "production-settings.json"), JSON.stringify({ assignees: { "final-approval-2": ["receiver"] } }));
    assert.equal(orders[0].status, "final-approval-2");
    const final = await postAction(fixture.api, "approve", { approvalName: "Cấp 2", approvalSignature: signature });
    assert.equal(final.status, 200);
    assert.equal(final.body.order.finalSellingPrice.value, 280000);
  } finally {
    fixture.cleanup();
  }
});

test("level-1 price approval can send the order back to the selling-price step", async () => {
  const initial = order("price-approval-1");
  initial.workshop = { expectedDate: "2027-12-31" };
  initial.sellingPrice = { value: 250000, at: "2026-12-07T01:00:00.000Z", id: "accountant", name: "Kế toán" };
  const fixture = setup(initial, "price-approval-1");
  try {
    const response = await postAction(fixture.api, "send-back", { note: "Giá bán thấp hơn giá xưởng" });
    assert.equal(response.status, 200);
    assert.equal(response.body.order.status, "selling-price");
  } finally {
    fixture.cleanup();
  }
});

test("product receiving requires quantity and both evidence photos", async () => {
  const fixture = setup(order("product-receive"), "product-receive");
  try {
    const invalidQuantity = await postAction(fixture.api, "product-receive", { receivedQuantity: "98.5", photos: { documents: [], products: [] } });
    assert.equal(invalidQuantity.status, 400);
    assert.match(invalidQuantity.body, /số nguyên/);

    const missingPhoto = await postAction(fixture.api, "product-receive", { receivedQuantity: "98", photos: { documents: [], products: [] } });
    assert.equal(missingPhoto.status, 400);
    assert.match(missingPhoto.body, /chứng từ/);

    const photo = { name: "evidence.png", data: "data:image/png;base64,aGVsbG8=" };
    const accepted = await postAction(fixture.api, "product-receive", {
      receivedQuantity: "98",
      photos: { documents: [photo], products: [photo] },
    });
    assert.equal(accepted.status, 200);
    assert.equal(accepted.body.order.status, "completed");
    assert.equal(accepted.body.order.receipt.receivedQuantity, 98);
    assert.equal(accepted.body.order.receipt.documentFiles.length, 1);
    assert.equal(accepted.body.order.receipt.productFiles.length, 1);
    assert.equal(JSON.parse(fs.readFileSync(fixture.orderFile, "utf8"))[0].receipt.receivedQuantity, 98);

    const savedPhoto = accepted.body.order.receipt.productFiles[0];
    const servedPhoto = await getFile(fixture.api, savedPhoto.id);
    assert.equal(servedPhoto.status, 200);
    assert.equal(servedPhoto.headers["Content-Type"], "image/png");
    assert.deepEqual(servedPhoto.body, Buffer.from("hello"));
  } finally {
    fixture.cleanup();
  }
});

// Images (product photo, signatures) live in production-files/images; production-orders.json keeps only markers.
async function getOrderList(api) {
  const req = { method: "GET", url: "/api/production", user, async *[Symbol.asyncIterator]() {} };
  const res = {};
  await api.handle(req, res);
  return res;
}

test("order images are stored as files but still returned in full", async () => {
  const photo = "data:image/png;base64,UHJvZHVjdFBob3Rv";
  const signature = "data:image/png;base64,U2lnbmF0dXJl";
  const approvalSignature = "data:image/png;base64,QXBwcm92YWw=";
  const legacy = { ...order("approval-1"), proposal: { productCode: "SP-001", productName: "Sản phẩm", quantity: 100, productImage: photo, signatureData: signature }, approvals: { "approval-1": { name: "Duyệt", signatureData: approvalSignature } } };
  const fixture = setup(legacy, "approval-1");
  const imagesDirectory = path.join(path.dirname(fixture.orderFile), "production-files", "images");
  try {
    const list = await getOrderList(fixture.api);
    assert.equal(list.status, 200);
    const listed = list.body.orders.find((item) => item.id === "order-1");
    assert.equal(listed.proposal.productImage, photo);
    assert.equal(listed.proposal.signatureData, signature);
    // Legacy data was moved out of the JSON on first read.
    const stored = fs.readFileSync(fixture.orderFile, "utf8");
    assert.ok(!stored.includes("data:image"), "no inline images left in production-orders.json");
    assert.match(JSON.parse(stored)[0].proposal.productImage, /^stored-image:order-1-product-[0-9a-f]{16}\.txt$/);
    assert.equal(fs.readdirSync(imagesDirectory).length, 3);

    // A stray image file that no order references is removed on the next save.
    fs.writeFileSync(path.join(imagesDirectory, "orphan.txt"), "data:image/png;base64,AA==");
    setAssignments(fixture, { create: [user.id] });
    const created = await postCreate(fixture.api, {
      date: "2026-11-27", productCode: "SP-NEW-2", productName: "Sản phẩm mới", reason: "Đề xuất", quantity: "5", fabricNorm: "1",
      sampleStatus: "Có", patternStatus: "Có", imageStatus: "Có", sampleSize: "S", productImage: "data:image/png;base64,TmV3UGhvdG8=",
      signatureName: "Người lập", signatureData: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB", sizeColumns: ["S"], technicalRows: [{ color: "Đỏ", sizes: ["5"] }],
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.order.proposal.productImage, "data:image/png;base64,TmV3UGhvdG8=");
    assert.ok(!fs.readFileSync(fixture.orderFile, "utf8").includes("data:image"));
    const files = fs.readdirSync(imagesDirectory);
    assert.ok(!files.includes("orphan.txt"));
    assert.equal(files.length, 5);
    const relisted = (await getOrderList(fixture.api)).body.orders.find((item) => item.id === created.body.order.id);
    assert.equal(relisted.proposal.productImage, "data:image/png;base64,TmV3UGhvdG8=");
  } finally {
    fixture.cleanup();
  }
});

test("a price changed after level-2 approval must be approved again by level 2", async () => {
  const signature = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB";
  const initial = order("print-label");
  initial.sellingPrice = { value: 560000, at: "2026-12-14T10:00:00.000Z", id: user.id, name: user.name };
  initial.level1SellingPrice = { value: 560000, source: "step-8", at: "2026-12-15T07:10:00.000Z", id: user.id, name: user.name };
  initial.finalSellingPrice = { value: 560000, source: "step-6", at: "2026-12-16T07:12:00.000Z", id: user.id, name: user.name };
  initial.approvals = { "final-approval-2": { id: user.id, name: "Cấp 2", at: "2026-12-16T07:12:00.000Z" } };
  initial.history.push(
    { at: "2026-12-14T10:00:00.000Z", stage: "selling-price", action: "Đã tính giá bán 560.000 đ/sản phẩm", id: user.id, name: user.name, assignedTo: [user.id] },
    { at: "2026-12-15T07:10:00.000Z", stage: "price-approval-1", action: "Duyệt cấp 1 giá bán 560.000 đ/sản phẩm", id: user.id, name: user.name, assignedTo: [user.id] },
  );
  const notifications = [];
  const fixture = setup(initial, "print-label", { notifyGroup: async (message) => { notifications.push(message); return true; } });
  setAssignments(fixture, { "selling-price": [user.id], "price-approval-1": [user.id], "final-approval-2": [user.id] });
  try {
    const edited = await postAction(fixture.api, "edit-step", { step: "selling-price", sellingPrice: "565000", reason: "Giá niêm yết mới" });
    assert.equal(edited.status, 200, edited.body);
    assert.equal(edited.body.order.status, "print-label");
    assert.equal(edited.body.order.level1SellingPrice.value, 565000);
    assert.deepEqual([edited.body.order.priceReapproval.previous, edited.body.order.priceReapproval.value], [560000, 565000]);
    assert.equal(edited.body.order.finalSellingPrice.value, 560000);
    assert.equal(edited.body.order.canReapprovePrice, true);
    assert.ok(notifications.some((message) => /duyệt lại giá cấp 2/.test(message.body)));

    // Cấp 1 sửa giá của mình thành giá khác: yêu cầu vẫn so với giá cấp 2 đã duyệt.
    const level1 = await postAction(fixture.api, "edit-step", { step: "price-approval-1", level1SellingPrice: "570000", reason: "Cấp 1 chỉnh giá" });
    assert.equal(level1.status, 200, level1.body);
    assert.deepEqual([level1.body.order.level1SellingPrice.value, level1.body.order.level1SellingPrice.source], [570000, "adjusted-at-level-1"]);
    assert.deepEqual([level1.body.order.priceReapproval.previous, level1.body.order.priceReapproval.value], [560000, 570000]);

    const unsigned = await postAction(fixture.api, "reapprove-price", { approvalName: "Cấp 2" });
    assert.equal(unsigned.status, 400);

    const approved = await postAction(fixture.api, "reapprove-price", { approvalName: "Cấp 2", approvalSignature: signature });
    assert.equal(approved.status, 200, approved.body);
    assert.equal(approved.body.order.status, "print-label");
    assert.equal(approved.body.order.priceReapproval, undefined);
    assert.equal(approved.body.order.finalSellingPrice.value, 570000);
    assert.match(approved.body.order.history.at(-1).action, /^Cấp 2 duyệt lại giá mới, chốt 570\.000 đ/);
    assert.match(approved.body.order.history.at(-1).note, /560\.000/);

    const again = await postAction(fixture.api, "reapprove-price", { approvalName: "Cấp 2", approvalSignature: signature });
    assert.equal(again.status, 403);
  } finally {
    fixture.cleanup();
  }
});

test("completed orders keep their approved price when step 8 is corrected", async () => {
  const initial = order("completed");
  initial.sellingPrice = { value: 560000, at: "2026-12-14T10:00:00.000Z", id: user.id, name: user.name };
  initial.level1SellingPrice = { value: 560000, source: "step-8", at: "2026-12-15T07:10:00.000Z", id: user.id, name: user.name };
  initial.finalSellingPrice = { value: 560000, source: "step-6", at: "2026-12-16T07:12:00.000Z", id: user.id, name: user.name };
  initial.approvals = { "final-approval-2": { id: user.id, name: "Cấp 2", at: "2026-12-16T07:12:00.000Z" } };
  initial.history.push(
    { at: "2026-12-14T10:00:00.000Z", stage: "selling-price", action: "Đã tính giá bán 560.000 đ/sản phẩm", id: user.id, name: user.name, assignedTo: [user.id] },
    { at: "2026-12-15T07:10:00.000Z", stage: "price-approval-1", action: "Duyệt cấp 1 giá bán 560.000 đ/sản phẩm", id: user.id, name: user.name, assignedTo: [user.id] },
  );
  const fixture = setup(initial, "product-receive");
  setAssignments(fixture, { "selling-price": [user.id], "price-approval-1": [user.id], "final-approval-2": [user.id] });
  try {
    const edited = await postAction(fixture.api, "edit-step", { step: "selling-price", sellingPrice: "565000", reason: "Sửa giá" });
    assert.equal(edited.status, 200, edited.body);
    assert.equal(edited.body.order.sellingPrice.value, 565000);
    assert.equal(edited.body.order.level1SellingPrice.value, 560000);
    assert.equal(edited.body.order.finalSellingPrice.value, 560000);
    assert.equal(edited.body.order.priceReapproval, undefined);
    const level1 = await postAction(fixture.api, "edit-step", { step: "price-approval-1", level1SellingPrice: "565000", reason: "Sửa giá" });
    assert.equal(level1.status, 400);
  } finally {
    fixture.cleanup();
  }
});
