const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { createJsonFileCache } = require("./json-file-cache");

// QT.SX.01 — từ lập đề xuất sản xuất đến tiếp nhận sản phẩm.
const stages = {
  "approval-1": { label: "Duyệt đề xuất", role: "approval-1", step: "Bước 1" },
  "approval-2": { label: "Chờ duyệt cấp 2", role: "approval-2", step: "Bước 2" },
  "fabric-prep-before-wash": { label: "Soạn vải", role: "fabric-prep", step: "Bước 3" },
  reconcile: { label: "Đối chiếu sau wash", role: "reconcile", step: "Bước 4" },
  "fabric-prep": { label: "Xác nhận bảng sau wash", role: "fabric-prep-after-wash", step: "Bước 5" },
  handover: { label: "BÀN GIAO ĐỀ XUẤT SẢN XUẤT", role: "handover", step: "Bước 6" },
  "workshop-receive": { label: "Xưởng nhận & báo giá", role: "workshop-receive", step: "Bước 7" },
  "selling-price": { label: "Tính giá bán", role: "selling-price", step: "Bước 8" },
  "price-approval-1": { label: "Duyệt cấp 1", role: "price-approval-1", step: "Bước 9" },
  "print-label": { label: "In tem", role: "print-label", step: "Bước 11" },
  "in-production": { label: "Đang sản xuất", role: "production-complete", step: "Bước 12" },
  "final-approval-2": { label: "Duyệt cấp 2", role: "final-approval-2", step: "Bước 10" },
  "product-receive": { label: "Tiếp nhận sản phẩm", role: "product-receive", step: "Bước 13" },
  completed: { label: "Hoàn tất", role: null, step: "Hoàn tất" },
  rejected: { label: "Bị từ chối", role: "create", step: "Sửa & gửi lại" },
};
const stageOrder = ["approval-1", "approval-2", "fabric-prep-before-wash", "reconcile", "fabric-prep", "handover", "workshop-receive", "selling-price", "price-approval-1", "final-approval-2", "print-label", "in-production", "product-receive"];
// Phân công theo từng bước của QT.SX.01.
const roles = {
  create: { label: "Lập & ký phiếu đề xuất sản xuất", hint: "Thống kê mã cần sản xuất, lập phiếu, ký tên; sửa & gửi lại khi bị từ chối." },
  "approval-1": { label: "Bước 1 · Duyệt cấp 1", hint: "Duyệt hoặc từ chối kế hoạch sản xuất." },
  "approval-2": { label: "Bước 2 · Duyệt cấp 2", hint: "Duyệt sau khi cấp 1 đã duyệt." },
  "fabric-prep": { label: "Bước 3 · Soạn vải", hint: "Nhập mã vải, số m trước wash và số lượng theo size." },
  "fabric-prep-after-wash": { label: "Bước 5 · Xác nhận bảng sau wash", hint: "Kiểm tra bảng số lượng theo size và số m sau wash đã đối chiếu ở bước 4." },
  reconcile: { label: "Bước 4 · Đối chiếu sau wash", hint: "Nhập số mét sau wash, kiểm hao hụt và xác nhận ERPNext." },
  handover: { label: "Bước 6 · Bàn giao đề xuất sản xuất", hint: "Ký phiếu, bàn giao bộ đề xuất và vải, chụp ảnh xác nhận." },
  "workshop-receive": { label: "Bước 7 · Xưởng nhận vải & báo giá", hint: "Xác nhận đã nhận, nhập đơn giá và ngày giao dự kiến." },
  "selling-price": { label: "Bước 8 · Tính giá bán", hint: "Kế toán nhập giá bán theo sản phẩm." },
  "price-approval-1": { label: "Bước 9 · Duyệt cấp 1 giá bán", hint: "Duyệt bằng chữ ký giá bán đã tính ở Bước 8; nếu chưa đúng thì trả lại Bước 8." },
  "final-approval-2": { label: "Bước 10 · Duyệt cấp 2", hint: "Duyệt cấp 2 bằng chữ ký sau khi cấp 1 đã duyệt giá bán." },
  "print-label": { label: "Bước 11 · In tem", hint: "In tem sản phẩm và chụp ảnh xác nhận tem đã in." },
  "production-complete": { label: "Bước 12 · Hoàn tất sản xuất", hint: "Báo hoàn tất khi xưởng đã sản xuất xong để chuyển sang tiếp nhận sản phẩm." },
  "product-receive": { label: "Bước 13 · Tiếp nhận sản phẩm", hint: "Nhập số lượng thực nhận và tải ảnh chứng từ đã xác nhận cùng ảnh sản phẩm." },
  "view-history": { label: "Quyền xem lại tiến độ quy trình", hint: "Xem hồ sơ, nhấn các bước 1, 2, 3… để xem người xử lý, thời gian, ghi chú và ảnh đã lưu." },
};
// Phân công cũ theo vai trò → bước tương ứng.
const legacyRoles = { create: "planner", "approval-1": "approver1", "approval-2": "approver2", "fabric-prep": "planner", "fabric-prep-after-wash": "fabric-prep", reconcile: "warehouse", handover: "planner", "workshop-receive": "workshop", "selling-price": "accountant", "print-label": "workshop", "production-complete": "workshop", "final-approval-2": "approver2", "product-receive": "accountant", "view-history": "accountant" };
const maxWashLoss = 0.05;
const maxFiles = 5;
const maxFileBytes = 8 * 1024 * 1024;

function createProductionOrders({ dataPath, users, getCurrentUser, isManagementUser, getUserKey, sendJson, send, notify, notifyGroup = async () => false, publish = () => {}, getLocalDateKey }) {
  const ordersPath = dataPath("production-orders.json");
  const settingsPath = dataPath("production-settings.json");
  const filesDirectory = path.join(path.dirname(ordersPath), "production-files");

  function readJson(filePath, fallback) {
    try {
      return JSON.parse(fs.readFileSync(filePath, "utf8"));
    } catch (error) {
      if (error.code !== "ENOENT") console.error(error);
      return fallback;
    }
  }

  // Ảnh sản phẩm và chữ ký (data:...base64, mỗi ảnh vài trăm KB) được lưu thành file riêng trong production-files/images;
  // production-orders.json chỉ giữ dấu "stored-image:<tên file>" nên file nhỏ, đọc nhanh. Tên file có dấu vân tay nội dung.
  const imagesDirectory = path.join(filesDirectory, "images");
  const imageMarker = "stored-image:";
  const safeName = (value) => String(value).replace(/[^A-Za-z0-9_-]/g, "_");
  const imageFields = (order) => {
    const fields = [];
    if (order.proposal && typeof order.proposal === "object") fields.push([order.proposal, "productImage", "product"], [order.proposal, "signatureData", "signature"]);
    for (const [step, approval] of Object.entries(order.approvals || {})) {
      if (approval && typeof approval === "object") fields.push([approval, "signatureData", `approval-${step}`]);
    }
    return fields;
  };
  // Sửa trực tiếp các đơn được đưa vào: thay ảnh bằng dấu và ghi ảnh ra file.
  function externalizeImages(orders) {
    const referenced = new Set();
    let changed = false;
    for (const order of orders) {
      for (const [holder, key, label] of imageFields(order)) {
        const value = holder[key];
        if (typeof value !== "string") continue;
        if (value.startsWith(imageMarker)) {
          referenced.add(path.basename(value.slice(imageMarker.length)));
          continue;
        }
        if (!value.startsWith("data:")) continue;
        const name = `${safeName(order.id)}-${safeName(label)}-${crypto.createHash("sha256").update(value).digest("hex").slice(0, 16)}.txt`;
        const file = path.join(imagesDirectory, name);
        if (!fs.existsSync(file)) {
          fs.mkdirSync(imagesDirectory, { recursive: true });
          fs.writeFileSync(`${file}.tmp`, value);
          fs.renameSync(`${file}.tmp`, file);
        }
        holder[key] = imageMarker + name;
        referenced.add(name);
        changed = true;
      }
    }
    return { referenced, changed };
  }
  // Tên file ảnh có dấu vân tay nội dung nên nội dung không bao giờ đổi: giữ ảnh vừa đọc trong bộ nhớ (tối đa 64MB).
  const imageMemory = new Map();
  let imageMemoryBytes = 0;
  function readImage(name) {
    const remembered = imageMemory.get(name);
    if (remembered !== undefined) return remembered;
    const value = fs.readFileSync(path.join(imagesDirectory, name), "utf8");
    imageMemory.set(name, value);
    imageMemoryBytes += value.length;
    for (const [oldName, oldValue] of imageMemory) {
      if (imageMemoryBytes <= 64 * 1024 * 1024) break;
      imageMemory.delete(oldName);
      imageMemoryBytes -= oldValue.length;
    }
    return value;
  }
  // Điền ảnh trở lại cho các đơn (bản sao) trước khi trả về trang / tạo tài liệu / sửa đơn.
  function inlineImages(orders) {
    for (const order of orders) {
      for (const [holder, key] of imageFields(order)) {
        const value = holder[key];
        if (typeof value !== "string" || !value.startsWith(imageMarker)) continue;
        try {
          holder[key] = readImage(path.basename(value.slice(imageMarker.length)));
        } catch (error) {
          console.error("Production image missing:", value, error.code || error.message);
          holder[key] = "";
        }
      }
    }
    return orders;
  }
  const normalizeOrder = (order) => {
      const status = ["transfer-draft", "washing"].includes(order.status) ? "reconcile" : order.status;
      let fabrics = (order.fabrics || []).map((fabric) => ({ ...fabric, cutMeters: fabric.cutMeters ?? fabric.plannedMeters }));
      if (!fabrics.length && status === "reconcile") {
        fabrics = (order.proposal?.technicalRows || []).filter((row) => row.item).map((row) => ({
          fabricCode: row.item,
          plannedMeters: amount(row.requirement),
          cutMeters: amount(row.requirement),
        })).filter((fabric) => fabric.plannedMeters);
      }
      return { ...order, status, fabrics };
  };
  // Đọc file một lần, dùng lại tới khi file đổi; dữ liệu cũ còn ảnh bên trong được chuyển ra file ở lần đọc đầu.
  const ordersStore = createJsonFileCache(ordersPath, {
    missing: [],
    prepare: (orders) => {
      if (!Array.isArray(orders)) return [];
      if (externalizeImages(orders).changed) fs.writeFileSync(ordersPath, JSON.stringify(orders, null, 2));
      return orders.map(normalizeOrder);
    },
  });
  // Bản sao đầy đủ (có ảnh): được sửa rồi lưu bằng saveOrders.
  const getOrders = () => {
    try {
      return inlineImages(ordersStore.get());
    } catch (error) {
      console.error(error);
      return [];
    }
  };
  // Danh sách để xem: đọc bản dùng chung, chỉ sao chép phần chứa ảnh rồi điền ảnh (không sao chép cả dữ liệu).
  const ordersForDisplay = () => {
    try {
      return inlineImages(ordersStore.peek().map((order) => ({
        ...order,
        ...(order.proposal ? { proposal: { ...order.proposal } } : {}),
        ...(order.approvals ? { approvals: Object.fromEntries(Object.entries(order.approvals).map(([step, approval]) => [step, approval && typeof approval === "object" ? { ...approval } : approval])) } : {}),
      })));
    } catch (error) {
      console.error(error);
      return [];
    }
  };
  // Bản dùng chung, không có ảnh, CHỈ ĐỌC: cho đếm việc, chuông, cảnh báo.
  const viewOrders = () => {
    try {
      return ordersStore.peek();
    } catch (error) {
      console.error(error);
      return [];
    }
  };
  const saveOrders = (orders) => {
    // Chuyển ảnh ra file trên một bản sao: người gọi vẫn dùng tiếp đơn đầy đủ (vd. trả về trang) sau khi lưu.
    const light = structuredClone(orders);
    const { referenced } = externalizeImages(light);
    ordersStore.write(light);
    // Xoá file ảnh không còn đơn nào dùng (ảnh đã được thay).
    try {
      for (const name of fs.readdirSync(imagesDirectory)) {
        if (!name.endsWith(".txt") || referenced.has(name)) continue;
        fs.rmSync(path.join(imagesDirectory, name), { force: true });
        if (imageMemory.has(name)) {
          imageMemoryBytes -= imageMemory.get(name).length;
          imageMemory.delete(name);
        }
      }
    } catch (error) {
      if (error.code !== "ENOENT") console.error("Production image cleanup failed:", error.message);
    }
  };
  const getAssignees = () => {
    const saved = readJson(settingsPath, {}).assignees || {};
    const mapped = Object.fromEntries(Object.keys(roles).map((role) => {
      const ids = Array.isArray(saved[role]) ? saved[role] : saved[legacyRoles[role]];
      return [role, Array.isArray(ids) ? ids : []];
    }));
    mapped["view-history"] = [...new Set([...(mapped["view-history"] || []), ...(Array.isArray(saved.accountant) ? saved.accountant : [])])];
    return mapped;
  };
  const completedStepActions = {
    "approval-1": (action) => ["Đã duyệt cấp 1", "Duyệt"].includes(action),
    "approval-2": (action) => ["Đã duyệt cấp 2", "Duyệt"].includes(action),
    "fabric-prep-before-wash": (action) => action === "Đã xác nhận soạn vải trước wash",
    reconcile: (action) => action.startsWith("Đối chiếu khớp, xác nhận phiếu chuyển kho"),
    "fabric-prep": (action) => action === "Đã xác nhận bảng sau đối chiếu",
    handover: (action) => action === "Ký phiếu, bàn giao bộ đề xuất & vải cho xưởng",
    "workshop-receive": (action) => action === "Xưởng nhận đủ bộ đề xuất & vải; nhập đơn giá, ngày giao dự kiến",
    "selling-price": (action) => action.startsWith("Đã tính giá bán "),
    "price-approval-1": (action) => action.startsWith("Duyệt cấp 1 giá bán ") || action.startsWith("Từ chối giá Bước 8"),
    "final-approval-2": (action) => action.startsWith("Duyệt giá Bước 6") || action.startsWith("Từ chối giá Bước 6") || action.startsWith("Cấp 2 duyệt lại"),
    "print-label": (action) => action === "Đã in tem và lưu ảnh xác nhận",
    "in-production": (action) => action === "Xưởng báo hoàn tất sản xuất",
    "product-receive": (action) => action.startsWith("Đã tiếp nhận "),
  };

  function stageRole(order) {
    return stages[order.status]?.role || null;
  }

  function getUserRoles(user) {
    const key = getUserKey(user);
    return Object.entries(getAssignees()).filter(([, ids]) => ids.includes(key)).map(([role]) => role);
  }

  function canAct(user, order) {
    const role = stageRole(order);
    if (!role) return false;
    return getUserRoles(user).includes(role);
  }

  function actor(user) {
    return { id: getUserKey(user), name: user.name || user.email };
  }

  function addHistory(order, user, action, note = "") {
    const role = stageRole(order);
    const assignedTo = role ? getAssignees()[role] || [] : [];
    order.history.push({ at: new Date().toISOString(), stage: order.status, action, ...actor(user), ...(assignedTo.length ? { assignedTo } : {}), ...(note ? { note } : {}) });
    order.updatedAt = new Date().toISOString();
  }

  function completedStepEntry(order, step) {
    const matchesAction = completedStepActions[step];
    if (!matchesAction) return null;
    return [...(order.history || [])].reverse().find((entry) => entry.stage === step && matchesAction(String(entry.action || ""))) || null;
  }

  function canEditCompletedStep(user, order, step) {
    const entry = completedStepEntry(order, step);
    const role = stages[step]?.role;
    if (!entry || !role) return false;
    return (getAssignees()[role] || []).includes(getUserKey(user));
  }

  function canView(user) {
    if (isManagementUser(user) || user.role === "accountant" || getUserRoles(user).length > 0) return true;
    const userId = getUserKey(user);
    return viewOrders().some((order) => Object.keys(completedStepActions).some((step) => canEditCompletedStep(user, order, step)));
  }

  function editableStagesFor(user, order) {
    return Object.keys(completedStepActions).filter((step) => canEditCompletedStep(user, order, step));
  }

  function nextCode(orders) {
    const now = new Date();
    const prefix = `SX-${String(now.getFullYear()).slice(2)}${String(now.getMonth() + 1).padStart(2, "0")}-`;
    const used = orders.map((order) => order.code).filter((code) => code?.startsWith(prefix)).map((code) => Number(code.slice(prefix.length)) || 0);
    return `${prefix}${String(Math.max(0, ...used) + 1).padStart(3, "0")}`;
  }

  const text = (value, max = 200) => String(value ?? "").trim().slice(0, max);
  const todayKey = () => {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
    const value = (type) => parts.find((part) => part.type === type)?.value || "";
    return `${value("year")}-${value("month")}-${value("day")}`;
  };
  function amount(value, { integer = false } = {}) {
    const raw = String(value ?? "").trim().replace(",", ".");
    if (!(integer ? /^\d+$/ : /^\d+(\.\d{1,2})?$/).test(raw)) return null;
    const number = Number(raw);
    return number > 0 ? number : null;
  }
  const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ""));
  function proposalDocumentKey(order) {
    const proposal = order.proposal || {};
    return JSON.stringify({
      proposalEntry: ["approval-1", "approval-2"].includes(order.status),
      proposal: {
        date: proposal.date,
        productCode: proposal.productCode,
        productName: proposal.productName,
        reason: proposal.reason,
        deliveryDate: proposal.deliveryDate,
        sampleStatus: proposal.sampleStatus,
        patternStatus: proposal.patternStatus,
        imageStatus: proposal.imageStatus,
        fabricNorm: proposal.fabricNorm,
        sampleSize: proposal.sampleSize,
        productImage: proposal.productImage,
        changeNotes: proposal.changeNotes,
        signatureName: proposal.signatureName,
        signatureData: proposal.signatureData,
        sizeColumns: proposal.sizeColumns,
        technicalRows: (proposal.technicalRows || []).map((row) => ({
          color: row.color,
          item: row.item,
          requirement: row.requirement,
          actual: row.actual,
          note: row.note,
          sizes: row.sizes,
          s: row.s,
          m: row.m,
          l: row.l,
          xl: row.xl,
          xxl: row.xxl,
        })),
      },
      fabrics: (order.fabrics || []).map((fabric) => ({
        fabricCode: fabric.fabricCode,
        washedMeters: fabric.washedMeters,
      })),
    });
  }
  function daysUntilDate(targetDate, currentDate) {
    if (!isDate(targetDate) || !isDate(currentDate)) return null;
    const targetTime = Date.parse(`${targetDate}T00:00:00Z`);
    const currentTime = Date.parse(`${currentDate}T00:00:00Z`);
    if (!Number.isFinite(targetTime) || !Number.isFinite(currentTime)
      || new Date(targetTime).toISOString().slice(0, 10) !== targetDate
      || new Date(currentTime).toISOString().slice(0, 10) !== currentDate) return null;
    return (targetTime - currentTime) / 86400000;
  }

  const sizeNumber = (value) => {
    const number = Number(String(value ?? "").trim().replace(",", "."));
    return Number.isFinite(number) && number > 0 ? String(Math.round(number)) : "";
  };

  // Bảng số lượng theo size: tên cột size do người dùng đặt, cột tổng cộng luôn được tính lại ở máy chủ.
  function cleanSizeTable(payload) {
    const labels = (Array.isArray(payload.sizeColumns) ? payload.sizeColumns : []).slice(0, 10).map((label, index) => text(label, 12) || `Size ${index + 1}`);
    const sizeColumns = labels.length ? labels : ["S"];
    const rows = (Array.isArray(payload.technicalRows) ? payload.technicalRows : []).slice(0, 10).map((row) => {
      const sizes = sizeColumns.map((_, index) => sizeNumber(row?.sizes?.[index]));
      return {
        item: text(row?.item, 100),
        requirement: text(row?.requirement, 30),
        actual: text(row?.actual, 30),
        color: text(row?.color, 60),
        sizes,
        note: String(sizes.reduce((sum, value) => sum + Number(value || 0), 0)),
      };
    }).filter((row) => row.item || row.requirement || row.actual || row.color || row.sizes.some(Boolean));
    return { sizeColumns, rows };
  }

  function validateProposal(payload) {
    const proposal = {
      date: text(payload.date, 10),
      productCode: text(payload.productCode, 60),
      productName: text(payload.productName, 200),
      reason: text(payload.reason, 300),
      deliveryDate: text(payload.deliveryDate, 10),
      quantity: amount(payload.quantity, { integer: true }),
      fabricNorm: amount(payload.fabricNorm),
      sampleStatus: text(payload.sampleStatus, 60),
      patternStatus: text(payload.patternStatus, 60),
      imageStatus: text(payload.imageStatus, 60),
      sampleSize: text(payload.sampleSize, 30),
      fabric: text(payload.fabric, 200),
      color: text(payload.color, 200),
      note: text(payload.note, 1000),
      changeNotes: [],
      technicalRows: [],
      productImage: typeof payload.productImage === "string" ? payload.productImage : "",
      signatureName: text(payload.signatureName, 150),
      signatureData: typeof payload.signatureData === "string" ? payload.signatureData : "",
      variants: [],
    };
    if (!isDate(proposal.date)) throw new Error("Vui lòng chọn ngày đề xuất.");
    if (!proposal.productCode || !proposal.productName) throw new Error("Vui lòng nhập mã và tên sản phẩm.");
    if (!proposal.reason) throw new Error("Vui lòng nhập lý do sản xuất.");
    if (!proposal.quantity) throw new Error("Số lượng sản xuất phải là số nguyên lớn hơn 0.");
    if (!proposal.fabricNorm) throw new Error("Định mức vải (m/sản phẩm) phải lớn hơn 0.");
    if (!proposal.sampleStatus || !proposal.patternStatus || !proposal.imageStatus) throw new Error("Vui lòng xác nhận tình trạng mẫu, rập và hình ảnh sản phẩm.");
    if (!proposal.sampleSize) throw new Error("Vui lòng nhập size mẫu.");
    if (!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(proposal.productImage) || proposal.productImage.length > 11 * 1024 * 1024) {
      throw new Error("Vui lòng tải hình ảnh sản phẩm hợp lệ (tối đa 8MB).");
    }
    proposal.changeNotes = (Array.isArray(payload.changeNotes) ? payload.changeNotes : [])
      .slice(0, 30)
      .map((value) => typeof value === "string"
        ? { content: "", detail: text(value, 500) }
        : { content: text(value?.content, 200), detail: text(value?.detail, 500) })
      .filter((row) => row.content || row.detail);
    const sizeTable = cleanSizeTable(payload);
    proposal.sizeColumns = sizeTable.sizeColumns;
    proposal.technicalRows = sizeTable.rows;
    for (const variant of Array.isArray(payload.variants) ? payload.variants.slice(0, 60) : []) {
      const row = { color: text(variant.color, 60), size: text(variant.size, 30), quantity: amount(variant.quantity, { integer: true }) };
      if (!row.color && !row.size && !variant.quantity) continue;
      if (!row.quantity) throw new Error("Số lượng theo màu/size phải là số nguyên lớn hơn 0.");
      proposal.variants.push(row);
    }
    if (proposal.variants.length && proposal.variants.reduce((sum, row) => sum + row.quantity, 0) !== proposal.quantity) {
      throw new Error("Tổng số lượng theo màu/size phải bằng số lượng sản xuất.");
    }
    if (!proposal.signatureName) throw new Error("Vui lòng nhập họ và tên người đề xuất.");
    if (!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(proposal.signatureData) || proposal.signatureData.length > 256 * 1024) {
      throw new Error("Vui lòng ký tên trước khi gửi đề xuất.");
    }
    return proposal;
  }

  function validateFabrics(rows, field) {
    const list = Array.isArray(rows) ? rows.slice(0, 40) : [];
    if (!list.length) throw new Error("Vui lòng nhập ít nhất một mã vải.");
    return list.map((row) => {
      const fabricCode = text(row.fabricCode, 60);
      const meters = amount(row[field]);
      if (!fabricCode) throw new Error("Vui lòng nhập mã vải cho từng dòng.");
      if (!meters) throw new Error(`Số mét của vải ${fabricCode} phải lớn hơn 0.`);
      return { fabricCode, [field]: meters };
    });
  }

  // Lưu file đính kèm (base64 data URL) ra thư mục riêng, chỉ giữ thông tin file trong hồ sơ.
  function saveFiles(files, { imagesOnly = false } = {}) {
    const list = Array.isArray(files) ? files : [];
    if (list.length > maxFiles) throw new Error(`Chỉ đính kèm tối đa ${maxFiles} file.`);
    const parsed = list.map((file) => {
      const match = /^data:([\w.+-]+\/[\w.+-]+)?;base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(file?.data || ""));
      const name = text(file?.name, 150) || "file";
      if (!match) throw new Error(`File ${name} không hợp lệ.`);
      const body = Buffer.from(match[2], "base64");
      if (!body.length || body.length > maxFileBytes) throw new Error(`File ${name} vượt quá 8MB.`);
      if (imagesOnly && !/^image\//.test(match[1] || "")) throw new Error(`File ${name} không phải ảnh.`);
      return { id: crypto.randomUUID(), name, type: match[1] || "application/octet-stream", size: body.length, body };
    });
    fs.mkdirSync(filesDirectory, { recursive: true });
    return parsed.map(({ body, ...meta }) => {
      fs.writeFileSync(path.join(filesDirectory, meta.id), body);
      return meta;
    });
  }

  function serveFile(res, orderId, fileId) {
    const order = getOrders().find((item) => item.id === orderId);
    const file = [...(order?.transfer?.files || []), ...(order?.wash?.files || []), ...(order?.wash?.returnFiles || []), ...Object.values(order?.reconcile?.photos || {}).flat(), ...(order?.handover?.files || []), ...(order?.labelPrint?.files || []), ...(order?.receipt?.documentFiles || []), ...(order?.receipt?.productFiles || [])].find((item) => item.id === fileId);
    if (!file) return send(res, 404, "Không tìm thấy file.");
    let body;
    try {
      body = fs.readFileSync(path.join(filesDirectory, file.id));
    } catch {
      return send(res, 404, "Không tìm thấy file.");
    }
    const inline = /^image\/(jpeg|png|gif|webp)$/.test(file.type) || file.type === "application/pdf";
    res.writeHead(200, {
      "Content-Type": inline ? file.type : "application/octet-stream",
      "Content-Length": body.length,
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(body);
  }

  function washLoss(fabric) {
    if (!fabric.cutMeters || fabric.washedMeters == null) return null;
    return (fabric.cutMeters - fabric.washedMeters) / fabric.cutMeters;
  }

  // Mỗi hành động trả về trạng thái kế tiếp; ném Error để báo lỗi cho người dùng.
  const actions = {
    approve(order, user, payload) {
      if (!["approval-1", "approval-2", "price-approval-1", "final-approval-2"].includes(order.status)) throw new Error("Đề xuất không ở bước duyệt.");
      // Step 9: level 1 approves the step-8 price, or rejects it and sets a replacement price; level 2 reviews that price.
      const usesAdjustedLevel1Price = order.status === "price-approval-1" && Object.prototype.hasOwnProperty.call(payload, "finalSellingPrice");
      if (order.status === "price-approval-1") {
        const level1Price = amount(usesAdjustedLevel1Price ? payload.finalSellingPrice : order.sellingPrice?.value, { integer: true });
        if (!level1Price) throw new Error(usesAdjustedLevel1Price ? "Vui lòng nhập giá bán thay thế hợp lệ." : "Chưa có giá bán tính ở Bước 8.");
        order.level1SellingPrice = { value: level1Price, source: usesAdjustedLevel1Price ? "adjusted-at-level-1" : "step-8", at: new Date().toISOString(), ...actor(user) };
      }
      const approvalName = text(payload.approvalName, 150);
      const approvalSignature = typeof payload.approvalSignature === "string" ? payload.approvalSignature : "";
      if (!approvalName) throw new Error("Vui lòng nhập họ và tên người duyệt.");
      if (!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(approvalSignature) || approvalSignature.length > 256 * 1024) {
        throw new Error("Vui lòng ký xác nhận trước khi duyệt.");
      }
      if (["approval-1", "approval-2"].includes(order.status)) {
        const suggestedSellingPrice = amount(payload.suggestedSellingPrice, { integer: true });
        if (!suggestedSellingPrice) throw new Error("Vui lòng nhập giá bán đề xuất.");
        if (order.status === "approval-1") {
          order.proposal.approval1SuggestedSellingPrice = suggestedSellingPrice;
        } else {
          if (order.proposal.approval1SuggestedSellingPrice == null && order.proposal.suggestedSellingPrice != null) {
            order.proposal.approval1SuggestedSellingPrice = order.proposal.suggestedSellingPrice;
          }
          order.proposal.approval2SuggestedSellingPrice = suggestedSellingPrice;
        }
        order.proposal.suggestedSellingPrice = suggestedSellingPrice;
      }
      const usesAdjustedFinalPrice = order.status === "final-approval-2" && Object.prototype.hasOwnProperty.call(payload, "finalSellingPrice");
      if (order.status === "final-approval-2") {
        const finalSellingPrice = amount(usesAdjustedFinalPrice ? payload.finalSellingPrice : order.level1SellingPrice?.value ?? order.sellingPrice?.value, { integer: true });
        if (!finalSellingPrice) throw new Error(usesAdjustedFinalPrice ? "Vui lòng nhập giá bán cuối cùng hợp lệ." : "Chưa có giá bán tính ở Bước 6.");
        order.finalSellingPrice = {
          value: finalSellingPrice,
          source: usesAdjustedFinalPrice ? "adjusted-at-final-approval" : "step-6",
          at: new Date().toISOString(),
          ...actor(user),
        };
      }
      order.approvals = { ...order.approvals, [order.status]: { ...actor(user), name: approvalName, signatureData: approvalSignature, at: new Date().toISOString() } };
      const historyAction = order.status === "approval-1"
        ? "Đã duyệt cấp 1"
        : order.status === "price-approval-1"
          ? usesAdjustedLevel1Price
            ? `Từ chối giá Bước 8, cấp 1 chốt giá thay thế ${order.level1SellingPrice.value.toLocaleString("vi-VN")} đ/sản phẩm`
            : `Duyệt cấp 1 giá bán ${order.level1SellingPrice.value.toLocaleString("vi-VN")} đ/sản phẩm`
        : order.status === "final-approval-2"
          ? usesAdjustedFinalPrice
            ? `Từ chối giá Bước 6, chốt giá thay thế ${order.finalSellingPrice.value.toLocaleString("vi-VN")} đ/sản phẩm`
            : `Duyệt giá Bước 6, chốt ${order.finalSellingPrice.value.toLocaleString("vi-VN")} đ/sản phẩm`
          : "Đã duyệt cấp 2";
      addHistory(order, user, historyAction, text(payload.note, 500));
      if (order.status === "approval-1") return "approval-2";
      if (order.status === "approval-2") return "fabric-prep-before-wash";
      if (order.status === "price-approval-1") return "final-approval-2";
      return "print-label";
    },
    reject(order, user, payload) {
      if (!["approval-1", "approval-2"].includes(order.status)) throw new Error("Không thể từ chối toàn bộ đề xuất ở bước này.");
      const note = text(payload.note, 500);
      if (!note) throw new Error("Vui lòng nhập lý do từ chối.");
      addHistory(order, user, "Từ chối", note);
      order.approvals = {};
      return "rejected";
    },
    resubmit(order, user, payload) {
      if (order.status !== "rejected") throw new Error("Chỉ gửi lại được đề xuất bị từ chối.");
      order.proposal = validateProposal(payload);
      addHistory(order, user, "Sửa & gửi lại", text(payload.note, 500));
      return "approval-1";
    },
    "prepare-fabric-before-wash"(order, user, payload) {
      if (order.status !== "fabric-prep-before-wash") throw new Error("Đề xuất không ở bước soạn vải trước wash.");
      const table = cleanSizeTable(payload);
      const rows = table.rows.filter((row) => row.item).map((row) => ({ ...row, actual: "" }));
      if (!rows.length) throw new Error("Vui lòng nhập ít nhất một mã vải.");
      const meters = rows.map((row) => {
        const value = amount(row.requirement);
        if (!value) throw new Error(`Vui lòng nhập số m trước wash cho mã ${row.item}.`);
        return value;
      });
      order.proposal.sizeColumns = table.sizeColumns;
      order.proposal.technicalRows = rows;
      const productTotal = rows.reduce((sum, row) => sum + Number(row.note || 0), 0);
      if (productTotal > 0) order.proposal.quantity = productTotal;
      order.fabrics = rows.map((row, index) => ({
        fabricCode: row.item,
        plannedMeters: meters[index],
        cutMeters: meters[index],
      }));
      delete order.reconcile;
      addHistory(order, user, "Đã xác nhận soạn vải trước wash", text(payload.note, 500));
      return "reconcile";
    },
    "prepare-fabric"(order, user, payload) {
      if (order.status !== "fabric-prep") throw new Error("Đề xuất không ở bước xác nhận soạn vải.");
      const table = cleanSizeTable(payload);
      const previous = order.proposal.technicalRows || [];
      // Cột số m sau wash đã được nhập ở bước đối chiếu và được giữ lại khi xác nhận bảng.
      const rows = table.rows.filter((row) => row.item).map((row) => {
        const old = previous.find((item) => text(item.item, 100).toLowerCase() === text(row.item, 100).toLowerCase());
        const fabric = (order.fabrics || []).find((item) => text(item.fabricCode, 100).toLowerCase() === text(row.item, 100).toLowerCase());
        return { ...row, actual: String(fabric?.washedMeters ?? old?.actual ?? "") };
      });
      if (!rows.length) throw new Error("Vui lòng nhập ít nhất một dòng mã sản phẩm.");
      const meters = rows.map((row) => {
        const value = amount(row.requirement);
        if (!value) throw new Error(`Vui lòng nhập số m trước wash cho mã ${row.item}.`);
        return value;
      });
      order.proposal.sizeColumns = table.sizeColumns;
      order.proposal.technicalRows = rows;
      const productTotal = rows.reduce((sum, row) => sum + Number(row.note || 0), 0);
      if (productTotal > 0) order.proposal.quantity = productTotal;
      order.fabrics = rows.map((row, index) => {
        const existing = (order.fabrics || []).find((item) => text(item.fabricCode, 100).toLowerCase() === text(row.item, 100).toLowerCase());
        return {
          fabricCode: row.item,
          plannedMeters: meters[index],
          cutMeters: meters[index],
          washedMeters: existing?.washedMeters,
        };
      });
      addHistory(order, user, "Đã xác nhận bảng sau đối chiếu", text(payload.note, 500));
      return "handover";
    },
    reconcile(order, user, payload) {
      if (order.status !== "reconcile") throw new Error("Đề xuất không ở bước đối chiếu.");
      // Số m sau wash được nhập ở bước này (mặc định lấy giá trị đã lưu nếu không gửi lên).
      const entered = Array.isArray(payload.fabrics) ? payload.fabrics : [];
      const fabricKey = (value) => text(value, 100).toLowerCase();
      if (!order.fabrics?.length) {
        order.fabrics = (order.proposal?.technicalRows || []).filter((row) => row.item).map((row) => ({
          fabricCode: row.item,
          plannedMeters: amount(row.requirement),
          cutMeters: amount(row.requirement),
        })).filter((fabric) => fabric.cutMeters);
      }
      order.fabrics = order.fabrics.map((fabric) => {
        const key = fabricKey(fabric.fabricCode);
        const submitted = entered.find((row) => fabricKey(row.fabricCode) === key);
        const washedMeters = amount(submitted?.washedMeters) ?? amount(fabric.washedMeters);
        if (!washedMeters) throw new Error(`Vui lòng nhập số m sau wash của mã ${fabric.fabricCode}.`);
        if (washedMeters > fabric.cutMeters) throw new Error(`Số m sau wash của mã ${fabric.fabricCode} không được lớn hơn số m trước wash (${fabric.cutMeters}).`);
        return { ...fabric, washedMeters };
      });
      order.proposal.technicalRows = (order.proposal.technicalRows || []).map((row) => {
        const key = fabricKey(row.item);
        const fabric = order.fabrics.find((item) => fabricKey(item.fabricCode) === key);
        return fabric ? { ...row, actual: String(fabric.washedMeters) } : row;
      });
      const overLimit = order.fabrics.filter((fabric) => washLoss(fabric) > maxWashLoss);
      const lossNote = text(payload.lossNote, 500);
      if (overLimit.length && !lossNote) throw new Error(`Hao hụt vượt 5% (${overLimit.map((fabric) => fabric.fabricCode).join(", ")}). Vui lòng ghi lý do.`);
      if (payload.erpConfirmed !== true) throw new Error("Vui lòng xác nhận đã bấm xác nhận phiếu chuyển kho trên ERPNext.");
      if (payload.proposalPrinted !== true) throw new Error("Vui lòng xác nhận đã in 2 phiếu đề xuất sản xuất có chữ ký từ Vận hành kho thời trang.");
      const photoGroups = { erp: "ảnh phiếu chuyển kho đã xác nhận trên ERPNext", proposalPrint: "ảnh 2 phiếu đề xuất sản xuất đã in có chữ ký" };
      for (const [key, label] of Object.entries(photoGroups)) {
        if (!Array.isArray(payload.photos?.[key]) || !payload.photos[key].length) throw new Error(`Vui lòng chụp ${label}.`);
      }
      const photos = Object.fromEntries(Object.keys(photoGroups).map((key) => [key, saveFiles(payload.photos[key], { imagesOnly: true })]));
      order.reconcile = { lossNote, overLimit: overLimit.map((fabric) => fabric.fabricCode), photos, at: new Date().toISOString(), ...actor(user) };
      addHistory(order, user, "Đối chiếu khớp, xác nhận phiếu chuyển kho trên ERPNext, in 2 phiếu đề xuất sản xuất có chữ ký từ Vận hành kho thời trang", lossNote);
      if (overLimit.length) {
        const management = [...users.values()].filter((item) => item.status === "active" && isManagementUser(item));
        const detail = overLimit.map((fabric) => `${fabric.fabricCode} ${(washLoss(fabric) * 100).toFixed(1)}%`).join(", ");
        notify(management, {
          title: "Cảnh báo hao hụt vải vượt 5%",
          body: `${order.code} · ${order.proposal.productCode}: ${detail}.${lossNote ? ` Lý do: ${lossNote}` : ""}`,
          path: `/production.html?id=${order.id}`,
        }).catch((error) => console.error("Production wash-loss notification failed:", error.message));
      }
      return "fabric-prep";
    },
    handover(order, user, payload) {
      if (order.status !== "handover") throw new Error("Đề xuất không ở bước bàn giao.");
      if (payload.signed !== true) throw new Error("Vui lòng xác nhận đã ký bộ và bàn giao bộ đề xuất (phiếu chuyển kho + phiếu đề xuất).");
      if (!Array.isArray(payload.files) || !payload.files.length) throw new Error("Vui lòng chụp ảnh xác nhận đã bàn giao cho phòng sản xuất.");
      order.handover = { at: new Date().toISOString(), files: saveFiles(payload.files, { imagesOnly: true }), ...actor(user) };
      addHistory(order, user, "Ký phiếu, bàn giao bộ đề xuất & vải cho xưởng", text(payload.note, 500));
      return "workshop-receive";
    },
    "workshop-receive"(order, user, payload) {
      if (order.status !== "workshop-receive") throw new Error("Đề xuất không ở bước xưởng tiếp nhận.");
      const unitPrice = amount(payload.unitPrice, { integer: true });
      if (!unitPrice) throw new Error("Vui lòng nhập đơn giá sản xuất (đồng/sản phẩm).");
      if (!isDate(payload.expectedDate)) throw new Error("Vui lòng chọn ngày giao hàng dự kiến.");
      if (payload.expectedDate < todayKey()) throw new Error("Ngày giao hàng dự kiến không được trước ngày hôm nay.");
      order.workshop = { receivedAt: new Date().toISOString(), unitPrice, expectedDate: payload.expectedDate, ...actor(user) };
      order.proposal.deliveryDate = payload.expectedDate;
      addHistory(order, user, "Xưởng nhận đủ bộ đề xuất & vải; nhập đơn giá, ngày giao dự kiến", text(payload.note, 500));
      return "selling-price";
    },
    "selling-price"(order, user, payload) {
      if (order.status !== "selling-price") throw new Error("Đề xuất không ở bước tính giá bán.");
      const sellingPrice = amount(payload.sellingPrice, { integer: true });
      if (!sellingPrice) throw new Error("Vui lòng nhập giá bán (đồng/sản phẩm).");
      order.sellingPrice = { value: sellingPrice, at: new Date().toISOString(), ...actor(user) };
      addHistory(order, user, `Đã tính giá bán ${sellingPrice.toLocaleString("vi-VN")} đ/sản phẩm`, text(payload.note, 500));
      return "price-approval-1";
    },
    "confirm-label-print"(order, user, payload) {
      if (order.status !== "print-label") throw new Error("Đề xuất không ở bước in tem.");
      if (!Array.isArray(payload.files) || !payload.files.length) throw new Error("Vui lòng chụp hoặc tải lên ảnh tem đã in.");
      order.labelPrint = { files: saveFiles(payload.files, { imagesOnly: true }), at: new Date().toISOString(), ...actor(user) };
      addHistory(order, user, "Đã in tem và lưu ảnh xác nhận", text(payload.note, 500));
      return "in-production";
    },
    "complete-production"(order, user, payload) {
      if (order.status !== "in-production") throw new Error("Đề xuất không ở trạng thái đang sản xuất.");
      addHistory(order, user, "Xưởng báo hoàn tất sản xuất", text(payload.note, 500));
      return "product-receive";
    },
    "product-receive"(order, user, payload) {
      if (order.status !== "product-receive") throw new Error("Đề xuất không ở bước tiếp nhận sản phẩm.");
      const receivedQuantity = amount(payload.receivedQuantity, { integer: true });
      if (!receivedQuantity) throw new Error("Vui lòng nhập số lượng sản phẩm thực nhận là số nguyên lớn hơn 0.");
      if (!Array.isArray(payload.photos?.documents) || payload.photos.documents.length !== 1) throw new Error("Vui lòng tải lên 1 ảnh chứng từ đã xác nhận từ Vận hành và Kế toán.");
      if (!Array.isArray(payload.photos?.products) || payload.photos.products.length !== 1) throw new Error("Vui lòng tải lên 1 ảnh sản phẩm thực nhận.");
      const [documentFile, productFile] = saveFiles([...payload.photos.documents, ...payload.photos.products], { imagesOnly: true });
      order.receipt = {
        receivedQuantity,
        documentFiles: [documentFile],
        productFiles: [productFile],
        at: new Date().toISOString(),
        ...actor(user),
      };
      addHistory(order, user, `Đã tiếp nhận ${receivedQuantity} sản phẩm`);
      return "completed";
    },
    "send-back"(order, user, payload) {
      const index = stageOrder.indexOf(order.status);
      if (index < 2 || order.status === "in-production") throw new Error("Không thể trả lại ở bước này.");
      const note = text(payload.note, 500);
      if (!note) throw new Error("Vui lòng nhập lý do trả lại.");
      addHistory(order, user, `Trả lại bước "${stages[stageOrder[index - 1]].label}"`, note);
      if (order.status === "reconcile" && order.wash) {
        delete order.wash.returnedAt;
        order.fabrics = order.fabrics.filter((fabric) => !fabric.addedAfterWash);
      }
      return stageOrder[index - 1];
    },
  };

  function usersWithRole(role) {
    const ids = new Set(getAssignees()[role] || []);
    return [...users.values()].filter((user) => user.status === "active" && ids.has(getUserKey(user)));
  }

  function notifyStage(order, { includeProposalImage = order.status === "approval-1" } = {}) {
    const role = stageRole(order);
    const recipients = usersWithRole(role || "create");
    const assigneeNames = role ? recipients.map((person) => person.name || person.email).filter(Boolean) : [];
    const body = order.status === "in-production"
      ? `${order.code} · ${order.proposal.productCode}: ${order.labelPrint ? "đã in tem, có thể bắt đầu sản xuất" : "đã được duyệt giá cuối"}${order.workshop?.expectedDate ? `, giao dự kiến ${order.workshop.expectedDate.split("-").reverse().join("/")}` : ""}.`
      : order.status === "final-approval-2"
        ? `${order.code} · ${order.proposal.productCode}: xưởng đã hoàn tất, vui lòng duyệt cấp 2 bằng chữ ký.`
      : order.status === "product-receive"
        ? `${order.code} · ${order.proposal.productCode}: xưởng đã báo hoàn tất, vui lòng tiếp nhận sản phẩm.`
        : order.status === "completed"
          ? `${order.code} · ${order.proposal.productCode}: đã tiếp nhận đủ sản phẩm, quy trình hoàn tất.`
          : order.status === "rejected"
            ? `${order.code} · ${order.proposal.productCode} bị từ chối. Vui lòng xem lý do và gửi lại.`
            : `${order.code} · ${order.proposal.productCode} đang chờ bạn: ${roles[role].label}.`;
    notify(recipients, { title: "Quy trình sản xuất", body, path: `/production.html?id=${order.id}` })
      .catch((error) => console.error("Production notification failed:", error.message));
    const groupBody = body.includes("đang chờ bạn:")
          ? body.replace("đang chờ bạn:", `đang chờ xử lý bởi ${assigneeNames.join(", ") || "người chưa được phân công"}:`)
          : role && assigneeNames.length
            ? `${body}\nNgười được phân công: ${assigneeNames.join(", ")}.`
            : body;
    const previousHistory = order.history?.at(-1);
    const previousStepIndex = stageOrder.indexOf(previousHistory?.stage);
    const currentStepIndex = stageOrder.indexOf(order.status);
    const completedStep = stages[previousHistory?.stage]?.step;
    const advancedOneStep = previousStepIndex >= 0 && currentStepIndex === previousStepIndex + 1;
    const completedFinalStep = order.status === "completed" && previousHistory?.stage === "product-receive";
    const completionLine = (advancedOneStep || completedFinalStep) && completedStep && previousHistory?.name
      ? `Bước vừa hoàn thành: ${completedStep} — ${previousHistory.name}${previousHistory.action ? ` (${previousHistory.action})` : ""}.`
      : "";
    const washLosses = previousHistory?.stage === "reconcile" && order.reconcile?.at
      ? (order.fabrics || []).filter((fabric) => washLoss(fabric) > 0).map((fabric) => {
        const loss = Number((fabric.cutMeters - fabric.washedMeters).toFixed(2));
        const formatMeters = (value) => Number(value).toLocaleString("vi-VN", { maximumFractionDigits: 2 });
        const percent = (washLoss(fabric) * 100).toLocaleString("vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
        return `${fabric.fabricCode}: hụt ${formatMeters(loss)} m (${percent}%; ${formatMeters(fabric.cutMeters)} m → ${formatMeters(fabric.washedMeters)} m)`;
      })
      : [];
    const washLossLine = washLosses.length
      ? `Hao hụt sau wash: ${washLosses.join("; ")}.${order.reconcile.lossNote ? ` Lý do: ${order.reconcile.lossNote}` : ""}`
      : "";
    notifyGroup({
          title: "Quy trình sản xuất",
          body: [groupBody, completionLine, washLossLine].filter(Boolean).join("\n"),
          path: `/production.html?id=${order.id}`,
          order,
          includeProposalImage,
    })
      .catch((error) => console.error("Production group notification failed:", error.message));
  }

  let sendingDeliveryReminders = false;
  async function sendDeliveryDateReminders() {
    if (sendingDeliveryReminders) return;
    sendingDeliveryReminders = true;
    try {
      const currentDate = getLocalDateKey ? getLocalDateKey() : todayKey();
      for (const order of getOrders()) {
        const expectedDate = order.workshop?.expectedDate;
        if (!expectedDate || ["completed", "rejected"].includes(order.status)) continue;
        const daysRemaining = daysUntilDate(expectedDate, currentDate);
        if (![1, 2].includes(daysRemaining)) continue;
        const reminderKey = `${expectedDate}:${daysRemaining}`;
        const sentReminders = Array.isArray(order.workshop.deliveryRemindersSent)
          ? order.workshop.deliveryRemindersSent
          : [];
        if (sentReminders.includes(reminderKey)) continue;

        const role = stageRole(order);
        const assigneeNames = role
          ? usersWithRole(role).map((person) => person.name || person.email).filter(Boolean)
          : [];
        const dueDate = expectedDate.split("-").reverse().join("/");
        const body = `${order.code} · ${order.proposal.productCode}: còn ${daysRemaining} ngày đến ngày giao dự kiến ${dueDate}.${stages[order.status] ? ` Tiến độ hiện tại: ${stages[order.status].label}.` : ""}${assigneeNames.length ? ` Người được phân công: ${assigneeNames.join(", ")}.` : ""}`;
        const sent = await notifyGroup({
          title: "Nhắc ngày giao dự kiến",
          body,
          path: `/production.html?id=${order.id}`,
          order,
        });
        if (!sent) continue;

        const latestOrders = getOrders();
        const latestOrder = latestOrders.find((item) => item.id === order.id);
        if (!latestOrder || latestOrder.workshop?.expectedDate !== expectedDate
          || ["completed", "rejected"].includes(latestOrder.status)) continue;
        const latestSentReminders = Array.isArray(latestOrder.workshop.deliveryRemindersSent)
          ? latestOrder.workshop.deliveryRemindersSent
          : [];
        if (!latestSentReminders.includes(reminderKey)) {
          latestOrder.workshop.deliveryRemindersSent = [...latestSentReminders, reminderKey];
          saveOrders(latestOrders);
        }
      }
    } finally {
      sendingDeliveryReminders = false;
    }
  }

  function publicOrder(order, user) {
    const role = stageRole(order);
    const hasFinalApproval = Boolean(order.approvals?.["final-approval-2"]);
    const finalSellingPrice = order.priceReapproval || order.finalSellingPrice?.source === "adjusted-at-final-approval"
      ? order.finalSellingPrice
      : hasFinalApproval && (order.level1SellingPrice?.value ?? order.sellingPrice?.value) != null
        ? { ...order.finalSellingPrice, value: order.level1SellingPrice?.value ?? order.sellingPrice.value, source: "step-6" }
        : order.finalSellingPrice;
    const overLimitItems = (order.fabrics || []).filter((fabric) => washLoss(fabric) > maxWashLoss).map((fabric) => ({
      fabricCode: fabric.fabricCode,
      lossPercent: Number(((washLoss(fabric) || 0) * 100).toFixed(1)),
    }));
    const washLossAlert = {
      exceeded: overLimitItems.length > 0,
      items: overLimitItems,
      lossNote: order.reconcile?.lossNote || "",
    };
    return { ...order, finalSellingPrice, stageLabel: stages[order.status]?.label, stageStep: stages[order.status]?.step, stageRole: role, canAct: canAct(user, order), canReapprovePrice: canReapprovePrice(user, order), editableStages: editableStagesFor(user, order), washLossAlert };
  }

  async function readBody(req) {
    let body = "";
    for await (const chunk of req) {
      body += chunk;
      if (body.length > (maxFiles * maxFileBytes * 4) / 3 + 1024 * 1024) throw new Error("Dữ liệu gửi lên quá lớn.");
    }
    return JSON.parse(body || "{}");
  }

  function serveList(req, res, user) {
    const assignees = getAssignees();
    const names = Object.fromEntries([...users.values()].map((item) => [getUserKey(item), item.name || item.email]));
    const payload = {
      orders: ordersForDisplay().map((order) => publicOrder(order, user)),
      stages,
      stageOrder,
      roles,
      assignees: Object.fromEntries(Object.entries(assignees).map(([role, ids]) => [role, ids.map((id) => ({ id, name: names[id] || id }))])),
      me: { id: getUserKey(user), roles: getUserRoles(user), canManage: isManagementUser(user), canCreate: getUserRoles(user).includes("create") },
    };
    if (isManagementUser(user)) {
      payload.users = [...users.values()].filter((item) => item.status === "active").map((item) => ({ id: getUserKey(item), name: item.name || item.email, email: item.email }));
    }
    sendJson(res, 200, payload);
  }

  async function create(req, res, user) {
    if (!getUserRoles(user).includes("create")) return send(res, 403, "Bạn chưa được phân công lập đề xuất sản xuất.");
    const orders = getOrders();
    const order = { id: crypto.randomUUID(), code: nextCode(orders), status: "approval-1", createdAt: new Date().toISOString(), createdBy: actor(user), proposal: validateProposal(await readBody(req)), approvals: {}, fabrics: [], history: [] };
    addHistory(order, user, "Lập & ký đề xuất sản xuất");
    orders.unshift(order);
    saveOrders(orders);
    notifyStage(order, { includeProposalImage: true });
    publish();
    sendJson(res, 201, { order: publicOrder(order, user) });
  }

  async function act(req, res, user, orderId) {
    const payload = await readBody(req);
    if (payload.action === "edit-step") return editCompletedStep(req, res, user, orderId, payload);
    if (payload.action === "reapprove-price") {
      const orders = getOrders();
      const order = orders.find((item) => item.id === orderId);
      if (!order) return send(res, 404, "Không tìm thấy đề xuất sản xuất.");
      if (!canReapprovePrice(user, order)) return send(res, 403, "Bạn chưa được phân công duyệt cấp 2.");
      try {
        reapprovePrice(order, user, payload);
      } catch (error) {
        return send(res, 400, error.message);
      }
      saveOrders(orders);
      publish();
      return sendJson(res, 200, { order: publicOrder(order, user) });
    }
    const handler = Object.hasOwn(actions, payload.action) ? actions[payload.action] : null;
    if (!handler) return send(res, 400, "Thao tác không hợp lệ.");
    const orders = getOrders();
    const order = orders.find((item) => item.id === orderId);
    if (!order) return send(res, 404, "Không tìm thấy đề xuất sản xuất.");
    if (!canAct(user, order)) return send(res, 403, "Bước này không thuộc phân công của bạn.");
    const previousDocument = proposalDocumentKey(order);
    const previous = stageRole(order);
    order.status = handler(order, user, payload);
    const includeProposalImage = previousDocument !== proposalDocumentKey(order);
    saveOrders(orders);
    if (stageRole(order) !== previous || order.status === "in-production") notifyStage(order, { includeProposalImage });
    publish();
    sendJson(res, 200, { order: publicOrder(order, user) });
  }

  // Giá cấp 1 đổi sau khi cấp 2 đã duyệt: giữ giá cũ đến khi cấp 2 duyệt lại giá mới.
  function requestPriceReapproval(order, user, step, reason) {
    const finalStep = stageOrder.indexOf("final-approval-2");
    if (order.status === "completed" || !order.approvals?.["final-approval-2"] || stageOrder.indexOf(order.status) <= finalStep) {
      delete order.priceReapproval;
      return false;
    }
    const value = order.level1SellingPrice?.value ?? order.sellingPrice?.value;
    const approvedValue = order.priceReapproval?.previous ?? order.finalSellingPrice?.value;
    if (!value || value === approvedValue) {
      delete order.priceReapproval;
      return false;
    }
    order.priceReapproval = { value, previous: approvedValue, step, reason, at: new Date().toISOString(), ...actor(user) };
    return true;
  }

  function notifyPriceReapproval(order) {
    const request = order.priceReapproval;
    if (!request) return;
    const recipients = usersWithRole(stages["final-approval-2"].role);
    const body = `${order.code} · ${order.proposal.productCode}: ${request.name} đã sửa giá ở ${stages[request.step]?.step || "bước trước"} từ ${request.previous.toLocaleString("vi-VN")} thành ${request.value.toLocaleString("vi-VN")} đ/sản phẩm, vui lòng duyệt lại giá cấp 2.`;
    notify(recipients, { title: "Quy trình sản xuất", body, path: `/production.html?id=${order.id}` })
      .catch((error) => console.error("Production reapproval notification failed:", error.message));
    const names = recipients.map((person) => person.name || person.email).filter(Boolean);
    notifyGroup({
      title: "Cần duyệt lại giá bán",
      body: `${body}\nNgười được phân công: ${names.join(", ") || "chưa phân công"}.`,
      path: `/production.html?id=${order.id}`,
      order,
      includeProposalImage: false,
    }).catch((error) => console.error("Production reapproval group notification failed:", error.message));
  }

  function canReapprovePrice(user, order) {
    return Boolean(order.priceReapproval) && getUserRoles(user).includes(stages["final-approval-2"].role);
  }

  function reapprovePrice(order, user, payload) {
    if (!order.priceReapproval) throw new Error("Giá bán không có thay đổi cần duyệt lại.");
    const approvalName = text(payload.approvalName, 150);
    const approvalSignature = typeof payload.approvalSignature === "string" ? payload.approvalSignature : "";
    if (!approvalName) throw new Error("Vui lòng nhập họ và tên người duyệt.");
    if (!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(approvalSignature) || approvalSignature.length > 256 * 1024) {
      throw new Error("Vui lòng ký xác nhận trước khi duyệt.");
    }
    const adjusted = Object.prototype.hasOwnProperty.call(payload, "finalSellingPrice");
    const value = amount(adjusted ? payload.finalSellingPrice : order.priceReapproval.value, { integer: true });
    if (!value) throw new Error("Vui lòng nhập giá bán cuối cùng hợp lệ.");
    const now = new Date().toISOString();
    order.finalSellingPrice = { value, source: adjusted ? "adjusted-at-final-approval" : "step-6", at: now, ...actor(user) };
    order.approvals = { ...order.approvals, "final-approval-2": { ...actor(user), name: approvalName, signatureData: approvalSignature, at: now } };
    const previous = order.priceReapproval.previous;
    delete order.priceReapproval;
    const assignedTo = getAssignees()[stages["final-approval-2"].role] || [];
    order.history.push({
      at: now,
      stage: "final-approval-2",
      action: adjusted
        ? `Cấp 2 duyệt lại, chốt giá thay thế ${value.toLocaleString("vi-VN")} đ/sản phẩm`
        : `Cấp 2 duyệt lại giá mới, chốt ${value.toLocaleString("vi-VN")} đ/sản phẩm`,
      ...actor(user),
      ...(assignedTo.length ? { assignedTo } : {}),
      note: [`Giá đã duyệt trước: ${Number(previous || 0).toLocaleString("vi-VN")} đ/sản phẩm`, text(payload.note, 500)].filter(Boolean).join(". "),
    });
    order.updatedAt = now;
  }

  async function editCompletedStep(req, res, user, orderId, payload) {
    const orders = getOrders();
    const order = orders.find((item) => item.id === orderId);
    if (!order) return send(res, 404, "Không tìm thấy đề xuất sản xuất.");
    const step = text(payload.step, 40);
    if (!completedStepActions[step] || !canEditCompletedStep(user, order, step)) {
      return send(res, 403, "Bạn chưa được phân công chỉnh sửa bước đã hoàn tất này.");
    }
    const reason = text(payload.reason, 500);
    if (!reason) return send(res, 400, "Vui lòng nêu rõ lý do chỉnh sửa.");

    const replacedFiles = [];
    const replaceFiles = (previousFiles, incomingFiles) => {
      if (!Array.isArray(incomingFiles) || !incomingFiles.length) return previousFiles || [];
      const saved = saveFiles(incomingFiles, { imagesOnly: true });
      replacedFiles.push(...(previousFiles || []));
      return saved;
    };
    const unitPrice = (value, label) => {
      const parsed = amount(value, { integer: true });
      if (!parsed) throw new Error(`${label} phải là số nguyên lớn hơn 0.`);
      return parsed;
    };

    try {
      let proposalImageChanged = false;
      if (step === "approval-1" || step === "approval-2") {
        const price = unitPrice(payload.suggestedSellingPrice, "Giá bán đề xuất");
        order.proposal.suggestedSellingPrice = price;
        order.proposal[step === "approval-1" ? "approval1SuggestedSellingPrice" : "approval2SuggestedSellingPrice"] = price;
      } else if (step === "fabric-prep-before-wash" || step === "fabric-prep") {
        const table = cleanSizeTable(payload);
        const rows = table.rows.filter((row) => row.item);
        if (!rows.length) throw new Error("Vui lòng nhập ít nhất một mã vải.");
        const meters = rows.map((row) => {
          const value = amount(row.requirement);
          if (!value) throw new Error(`Vui lòng nhập số m trước wash cho mã ${row.item}.`);
          return value;
        });
        if (step === "fabric-prep-before-wash") {
          const previousFabrics = order.fabrics || [];
          const previousRows = order.proposal.technicalRows || [];
          order.proposal.sizeColumns = table.sizeColumns;
          order.proposal.technicalRows = rows.map((row, index) => {
            const key = text(row.item, 100).toLowerCase();
            const fabric = previousFabrics.find((item) => text(item.fabricCode, 100).toLowerCase() === key);
            const previousRow = previousRows.find((item) => text(item.item, 100).toLowerCase() === key);
            const washedMeters = fabric?.washedMeters ?? amount(previousRow?.actual);
            if (washedMeters != null && washedMeters > meters[index]) {
              throw new Error(`Số m sau wash của mã ${row.item} lớn hơn số m trước wash mới. Vui lòng chỉnh Bước 4 trước.`);
            }
            return { ...row, actual: washedMeters == null ? "" : String(washedMeters) };
          });
          order.fabrics = rows.map((row, index) => {
            const key = text(row.item, 100).toLowerCase();
            const fabric = previousFabrics.find((item) => text(item.fabricCode, 100).toLowerCase() === key);
            const previousRow = previousRows.find((item) => text(item.item, 100).toLowerCase() === key);
            const washedMeters = fabric?.washedMeters ?? amount(previousRow?.actual);
            return {
              fabricCode: row.item,
              plannedMeters: meters[index],
              cutMeters: meters[index],
              ...(washedMeters == null ? {} : { washedMeters }),
            };
          });
          if (order.reconcile?.at) {
            order.reconcile.overLimit = order.fabrics.filter((fabric) => washLoss(fabric) > maxWashLoss).map((fabric) => fabric.fabricCode);
          }
        } else {
          const previousFabrics = order.fabrics || [];
          order.proposal.sizeColumns = table.sizeColumns;
          order.proposal.technicalRows = rows.map((row) => {
            const previousRow = (order.proposal.technicalRows || []).find((item) => text(item.item, 100).toLowerCase() === row.item.toLowerCase());
            const fabric = previousFabrics.find((item) => text(item.fabricCode, 100).toLowerCase() === row.item.toLowerCase());
            return { ...row, actual: String(fabric?.washedMeters ?? previousRow?.actual ?? "") };
          });
          order.fabrics = rows.map((row, index) => {
            const existing = previousFabrics.find((item) => text(item.fabricCode, 100).toLowerCase() === row.item.toLowerCase());
            return { fabricCode: row.item, plannedMeters: meters[index], cutMeters: meters[index], washedMeters: existing?.washedMeters };
          });
        }
        const productTotal = rows.reduce((sum, row) => sum + Number(row.note || 0), 0);
        if (productTotal > 0) order.proposal.quantity = productTotal;
        proposalImageChanged = true;
      } else if (step === "reconcile") {
        const submitted = Array.isArray(payload.fabrics) ? payload.fabrics : [];
        if (!submitted.length) throw new Error("Vui lòng nhập số mét sau wash.");
        const fabrics = order.fabrics.map((fabric) => {
          const row = submitted.find((item) => text(item.fabricCode, 100).toLowerCase() === text(fabric.fabricCode, 100).toLowerCase());
          const washedMeters = amount(row?.washedMeters);
          if (!washedMeters) throw new Error(`Vui lòng nhập số m sau wash của mã ${fabric.fabricCode}.`);
          if (washedMeters > fabric.cutMeters) throw new Error(`Số m sau wash của mã ${fabric.fabricCode} không được lớn hơn số m trước wash (${fabric.cutMeters}).`);
          return { ...fabric, washedMeters };
        });
        const overLimit = fabrics.filter((fabric) => washLoss(fabric) > maxWashLoss);
        const lossNote = text(payload.lossNote, 500);
        if (overLimit.length && !lossNote) throw new Error(`Hao hụt vượt 5% (${overLimit.map((fabric) => fabric.fabricCode).join(", ")}). Vui lòng ghi lý do.`);
        order.fabrics = fabrics;
        order.reconcile = { ...order.reconcile, lossNote, overLimit: overLimit.map((fabric) => fabric.fabricCode) };
        order.proposal.technicalRows = (order.proposal.technicalRows || []).map((row) => {
          const fabric = fabrics.find((item) => text(item.fabricCode, 100).toLowerCase() === text(row.item, 100).toLowerCase());
          return fabric ? { ...row, actual: String(fabric.washedMeters) } : row;
        });
        for (const key of ["erp", "proposalPrint"]) {
          if (Array.isArray(payload.photos?.[key]) && payload.photos[key].length) {
            order.reconcile.photos[key] = replaceFiles(order.reconcile.photos[key], payload.photos[key]);
          }
        }
        proposalImageChanged = true;
      } else if (step === "handover") {
        if (Array.isArray(payload.files) && payload.files.length) {
          order.handover.files = replaceFiles(order.handover.files, payload.files);
        }
        order.handover.note = text(payload.stepNote, 500);
      } else if (step === "workshop-receive") {
        const expectedDate = text(payload.expectedDate, 10);
        if (!isDate(expectedDate) || daysUntilDate(expectedDate, expectedDate) !== 0) throw new Error("Ngày giao dự kiến không hợp lệ.");
        order.workshop.unitPrice = unitPrice(payload.unitPrice, "Giá sản xuất");
        order.workshop.expectedDate = expectedDate;
        order.proposal.deliveryDate = expectedDate;
        proposalImageChanged = true;
      } else if (step === "selling-price") {
        const value = unitPrice(payload.sellingPrice, "Giá bán kế toán");
        order.sellingPrice.value = value;
        // Cấp 1 đã duyệt nguyên giá Bước 8 (không đặt giá thay thế) thì giá đi tiếp là giá vừa sửa.
        // Đơn đã hoàn tất giữ nguyên giá đã chốt; chỉ áp dụng cho đơn đang chạy.
        if (order.status !== "completed" && order.level1SellingPrice && order.level1SellingPrice.source !== "adjusted-at-level-1") {
          order.level1SellingPrice = { ...order.level1SellingPrice, value };
        }
      } else if (step === "price-approval-1") {
        if (order.status === "completed") throw new Error("Đơn đã hoàn tất, không sửa giá cấp 1 được nữa.");
        const value = unitPrice(payload.level1SellingPrice, "Giá cấp 1 chốt");
        order.level1SellingPrice = {
          ...order.level1SellingPrice,
          value,
          source: value === order.sellingPrice?.value ? "step-8" : "adjusted-at-level-1",
          at: new Date().toISOString(),
          ...actor(user),
        };
      } else if (step === "final-approval-2") {
        const value = unitPrice(payload.finalSellingPrice, "Giá bán áp dụng");
        order.finalSellingPrice = { ...order.finalSellingPrice, value, source: "adjusted-at-final-approval", at: new Date().toISOString(), ...actor(user) };
        delete order.priceReapproval;
      } else if (step === "print-label") {
        if (Array.isArray(payload.files) && payload.files.length) {
          order.labelPrint.files = replaceFiles(order.labelPrint.files, payload.files);
        }
      } else if (step === "in-production") {
        const completion = [...order.history].reverse().find((entry) => entry.stage === step && completedStepActions[step](entry.action));
        if (completion) completion.note = text(payload.stepNote, 500);
      } else if (step === "product-receive") {
        order.receipt.receivedQuantity = unitPrice(payload.receivedQuantity, "Số lượng tiếp nhận");
        for (const key of ["documents", "products"]) {
          if (Array.isArray(payload.photos?.[key]) && payload.photos[key].length) {
            const currentFiles = key === "documents" ? order.receipt.documentFiles : order.receipt.productFiles;
            const updatedFiles = replaceFiles(currentFiles, payload.photos[key]);
            if (key === "documents") order.receipt.documentFiles = updatedFiles;
            else order.receipt.productFiles = updatedFiles;
          }
        }
      }

      const reapprovalRequested = ["selling-price", "price-approval-1"].includes(step) && requestPriceReapproval(order, user, step, reason);
      const completedEntry = completedStepEntry(order, step);
      order.history.push({
        at: new Date().toISOString(),
        stage: step,
        action: `Đã chỉnh sửa dữ liệu ${stages[step].step}`,
        ...actor(user),
        correction: true,
        note: reason,
      });
      order.updatedAt = new Date().toISOString();
      saveOrders(orders);
      for (const file of replacedFiles) {
        try {
          fs.rmSync(path.join(filesDirectory, file.id), { force: true });
        } catch (error) {
          console.error(`Production replaced file cleanup failed ${file.id}:`, error);
        }
      }
      const stepLabel = roles[stages[step].role]?.label || stages[step].label;
      notifyGroup({
        title: "Điều chỉnh bước quy trình sản xuất",
        body: `${order.code} · ${order.proposal.productCode}: ${actor(user).name} đã chỉnh sửa ${stages[step].step} (${stepLabel}). Lý do: ${reason}. Tiến độ hiện tại vẫn giữ ở "${stages[order.status]?.label || order.status}".`,
        path: `/production.html?id=${order.id}`,
        order,
        includeProposalImage: proposalImageChanged,
      }).catch((error) => console.error("Production correction group notification failed:", error.message));
      if (reapprovalRequested) notifyPriceReapproval(order);
      publish();
      sendJson(res, 200, { order: publicOrder(order, user), correctedBy: completedEntry?.name });
    } catch (error) {
      send(res, 400, error.message);
    }
  }

  function remove(req, res, user, orderId) {
    if (!isManagementUser(user)) return send(res, 403, "Chỉ CEO/Quản trị được xóa hồ sơ sản xuất.");
    const orders = getOrders();
    const order = orders.find((item) => item.id === orderId);
    if (!order) return send(res, 404, "Không tìm thấy đề xuất sản xuất.");
    const files = [...(order.transfer?.files || []), ...(order.wash?.files || []), ...(order.wash?.returnFiles || []), ...Object.values(order.reconcile?.photos || {}).flat(), ...(order.handover?.files || []), ...(order.labelPrint?.files || []), ...(order.receipt?.documentFiles || []), ...(order.receipt?.productFiles || [])];
    for (const file of files) {
      try {
        fs.rmSync(path.join(filesDirectory, file.id), { force: true });
      } catch (error) {
        console.error(`Production file delete failed ${file.id}:`, error);
      }
    }
    saveOrders(orders.filter((item) => item.id !== orderId));
    publish();
    sendJson(res, 200, { ok: true, id: orderId });
  }

  async function updateSettings(req, res, user) {
    if (!isManagementUser(user)) return send(res, 403, "Chỉ CEO/Quản trị được phân công.");
    const payload = await readBody(req);
    const validIds = new Set([...users.values()].map(getUserKey));
    const assignees = Object.fromEntries(Object.keys(roles).map((role) => [role, [...new Set(Array.isArray(payload.assignees?.[role]) ? payload.assignees[role] : [])].filter((id) => validIds.has(id))]));
    fs.writeFileSync(settingsPath, JSON.stringify({ assignees }, null, 2));
    publish();
    sendJson(res, 200, { ok: true });
  }

  // Trả về true khi request thuộc /api/production.
  async function handle(req, res) {
    const { pathname } = new URL(req.url, "http://localhost");
    if (!pathname.startsWith("/api/production")) return false;
    const user = getCurrentUser(req);
    if (!user || user.status !== "active") return send(res, 403, "Forbidden"), true;
    // Số hồ sơ đang chờ người dùng xử lý — dùng cho chấm đỏ trên menu.
    if (req.method === "GET" && pathname === "/api/production/count") return sendJson(res, 200, { count: viewOrders().filter((order) => canAct(user, order) || canReapprovePrice(user, order)).length }), true;
    if (!canView(user)) return send(res, 403, "Bạn chưa được phân công trong quy trình sản xuất."), true;
    try {
      if (req.method === "GET" && pathname === "/api/production") serveList(req, res, user);
      else if (req.method === "POST" && pathname === "/api/production") await create(req, res, user);
      else if (req.method === "POST" && pathname === "/api/production/settings") await updateSettings(req, res, user);
      else if (req.method === "GET" && /^\/api\/production\/[\w-]+\/files\/[\w-]+$/.test(pathname)) serveFile(res, pathname.split("/")[3], pathname.split("/")[5]);
      else if (req.method === "DELETE" && /^\/api\/production\/[\w-]+$/.test(pathname)) remove(req, res, user, pathname.split("/")[3]);
      else if (req.method === "POST" && /^\/api\/production\/[\w-]+\/action$/.test(pathname)) await act(req, res, user, pathname.split("/")[3]);
      else send(res, 404, "Not found");
    } catch (error) {
      send(res, 400, error instanceof SyntaxError ? "Invalid JSON" : error.message);
    }
    return true;
  }

  // Hồ sơ đang chờ người dùng xử lý — dùng cho chuông thông báo.
  function pendingFor(user) {
    return viewOrders().filter((order) => canAct(user, order) || canReapprovePrice(user, order)).map((order) => ({ id: order.id, code: order.code, productCode: order.proposal.productCode, updatedAt: order.updatedAt, step: roles[stageRole(order)].label }));
  }

  function washLossAlertsFor(user) {
    if (!isManagementUser(user)) return [];
    return viewOrders().filter((order) => order.reconcile?.at && (order.fabrics || []).some((fabric) => washLoss(fabric) > maxWashLoss))
      .map((order) => {
        const exceeded = order.fabrics.filter((fabric) => washLoss(fabric) > maxWashLoss);
        const details = exceeded.map((fabric) => `${fabric.fabricCode} (${(washLoss(fabric) * 100).toFixed(1)}%)`).join(", ");
        return {
          id: `production-wash-loss-${order.id}-${order.reconcile.at}`,
          kind: "action",
          title: "Cảnh báo hao hụt vải vượt 5%",
          text: `${order.code} · ${order.proposal.productCode}: ${details}.${order.reconcile.lossNote ? ` Lý do: ${order.reconcile.lossNote}` : ""}`,
          url: `/production.html?id=${encodeURIComponent(order.id)}`,
          time: order.reconcile.at,
        };
      });
  }

  return { handle, pendingFor, washLossAlertsFor, sendDeliveryDateReminders, dataFiles: ["production-orders.json", "production-settings.json"] };
}

module.exports = { createProductionOrders };
