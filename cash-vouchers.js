// Phiếu thu chi (Dòng tiền): phiếu thu tiền vào, phiếu chi tiền ra.
// Mọi tài khoản đang hoạt động được lập phiếu; Admin/CEO xem tất cả, người khác chỉ xem phiếu mình lập.
const fs = require("fs");
const crypto = require("crypto");

const maxAmount = 100_000_000_000;
const paymentMethods = ["Tiền mặt", "Chuyển khoản"];
// Tài khoản nguồn của phiếu chi: chi tiền mặt (111x) và chi chuyển khoản (112x). Giá trị lưu là "số - tên".
// "Tiền Việt Nam - Chi nhánh 01" hiển thị tên "Chi nhánh 01", dòng phụ "Tiền Việt Nam".
const sourceAccounts = [
  { group: "Chi tiền mặt", icon: "cash", code: "1111.01", label: "Tiền Việt Nam - Chi nhánh 01", name: "Chi nhánh 01", note: "Tiền Việt Nam" },
  { group: "Chi tiền mặt", icon: "cash", code: "1111.02", label: "Tiền Việt Nam - Kho vải Quận 4", name: "Kho vải Quận 4", note: "Tiền Việt Nam" },
  { group: "Chi tiền mặt", icon: "cash", code: "1111.03", label: "Tiền Việt Nam - Thời Trang Q4", name: "Thời Trang Q4", note: "Tiền Việt Nam" },
  { group: "Chi tiền mặt", icon: "cash", code: "1111.04", label: "Tiền Việt Nam - Kho vải Bến Thành", name: "Kho vải Bến Thành", note: "Tiền Việt Nam" },
  { group: "Chi tiền mặt", icon: "cash", code: "1111.05", label: "Tiền quỹ két nhà", name: "Tiền quỹ két nhà", note: "" },
  { group: "Chi tiền mặt", icon: "cash", code: "1112", label: "Ngoại tệ", name: "Ngoại tệ", note: "" },
  { group: "Chi tiền mặt", icon: "cash", code: "1113", label: "Vàng tiền tệ", name: "Vàng tiền tệ", note: "" },
  { group: "Chi chuyển khoản", icon: "bank", code: "1121.01", label: "Công ty", name: "Công ty", note: "" },
  { group: "Chi chuyển khoản", icon: "bank", code: "1121.010", label: "Techcombank Minh Trang", name: "Techcombank Minh Trang", note: "" },
  { group: "Chi chuyển khoản", icon: "bank", code: "1121.02", label: "MB Kho vải Quận 4", name: "MB Kho vải Quận 4", note: "" },
  { group: "Chi chuyển khoản", icon: "bank", code: "1121.03", label: "ACB Xưởng May", name: "ACB Xưởng May", note: "" },
  { group: "Chi chuyển khoản", icon: "bank", code: "1121.04", label: "Vietcombank Bến Thành", name: "Vietcombank Bến Thành", note: "" },
  { group: "Chi chuyển khoản", icon: "bank", code: "1121.05", label: "ACB Hồng Điệp", name: "ACB Hồng Điệp", note: "" },
  { group: "Chi chuyển khoản", icon: "bank", code: "1121.06", label: "ACB Kim Yến", name: "ACB Kim Yến", note: "" },
  { group: "Chi chuyển khoản", icon: "bank", code: "1121.07", label: "ACB Kho vải Quận 4", name: "ACB Kho vải Quận 4", note: "" },
  { group: "Chi chuyển khoản", icon: "bank", code: "1121.08", label: "BIDV", name: "BIDV", note: "" },
  { group: "Chi chuyển khoản", icon: "bank", code: "1121.09", label: "VPBank", name: "VPBank", note: "" },
  { group: "Chi chuyển khoản", icon: "bank", code: "1122", label: "Ngoại tệ", name: "Ngoại tệ", note: "" },
  { group: "Chi chuyển khoản", icon: "bank", code: "1123", label: "Vàng tiền tệ", name: "Vàng tiền tệ", note: "" },
].map(({ label, ...account }) => ({ ...account, value: `${account.code} - ${label}` }));
// Tài khoản đích: tiền mặt (111x) và ngân hàng (112x).
const targetAccounts = [
  "1111.01 - Chi nhánh 01",
  "1111.02 - Kho vải Quận 4",
  "1111.03 - Thời Trang Q4",
  "1111.04 - Kho vải Bến Thành",
  "1111.05 - Tiền quỹ két nhà",
  "1112 - Ngoại tệ",
  "1113 - Vàng tiền tệ",
  "1121.01 - Công ty",
  "1121.010 - Techcombank Minh Trang",
  "1121.02 - MB Kho vải Quận 4",
  "1121.03 - ACB Xưởng May",
  "1121.04 - Vietcombank Bến Thành",
  "1121.05 - ACB Hồng Điệp",
  "1121.06 - ACB Kim Yến",
  "1121.07 - ACB Kho vải Quận 4",
  "1121.08 - BIDV",
  "1121.09 - VPBank",
  "1122 - Ngoại tệ",
  "1123 - Vàng tiền tệ",
];
// Tài khoản ngân hàng Công ty: số tài khoản, tên, đơn vị. Giá trị lưu là "số - tên".
const companyBankAccounts = [
  { code: "1121.01", name: "Công ty", unit: "Công ty" },
  { code: "1121.010", name: "Techcombank Minh Trang", unit: "Chưa rõ" },
  { code: "1121.02", name: "MB Kho vải Quận 4", unit: "CN02" },
  { code: "1121.03", name: "ACB Xưởng May", unit: "Xưởng May" },
  { code: "1121.04", name: "Vietcombank Bến Thành", unit: "CN04" },
  { code: "1121.05", name: "ACB Hồng Điệp", unit: "Chưa rõ" },
  { code: "1121.06", name: "ACB Kim Yến", unit: "Chưa rõ" },
  { code: "1121.07", name: "ACB Kho vải Quận 4", unit: "CN02" },
  { code: "1121.08", name: "BIDV", unit: "Chưa rõ" },
  { code: "1121.09", name: "VPBank", unit: "Chưa rõ" },
  { code: "1122", name: "Ngoại tệ", unit: "Chung" },
  { code: "1123", name: "Vàng tiền tệ", unit: "Chung" },
].map((account) => ({ ...account, value: `${account.code} - ${account.name}` }));
// Tài khoản nguồn của phiếu thu: khách hàng (phải thu) và nhà cung cấp hoàn tiền (phải trả).
// Giá trị lưu là "số - tên - chi nhánh"; phiếu chi vẫn dùng sourceAccounts (tiền mặt, ngân hàng).
const receiptSourceAccounts = [
  { group: "Khách hàng · phải thu", icon: "customer", code: "131.01", name: "Phải thu của khách hàng", note: "Chi nhánh 01" },
  { group: "Khách hàng · phải thu", icon: "customer", code: "131.02", name: "Phải thu của khách hàng", note: "Kho vải Quận 4" },
  { group: "Khách hàng · phải thu", icon: "customer", code: "131.03", name: "Phải thu của khách hàng", note: "Thời Trang Q4" },
  { group: "Khách hàng · phải thu", icon: "customer", code: "131.04", name: "Phải thu của khách hàng", note: "Kho vải Bến Thành" },
  { group: "Khách hàng · phải thu", icon: "customer", code: "1388.01", name: "Phải thu khác", note: "Chi nhánh 01" },
  { group: "Khách hàng · phải thu", icon: "customer", code: "1388.02", name: "Phải thu khác", note: "Kho vải Quận 4" },
  { group: "Khách hàng · phải thu", icon: "customer", code: "1388.03", name: "Phải thu khác", note: "Thời Trang Q4" },
  { group: "Khách hàng · phải thu", icon: "customer", code: "1388.04", name: "Phải thu khác", note: "Kho vải Bến Thành" },
  { group: "Khách hàng · phải thu", icon: "customer", code: "141.01", name: "Tạm ứng", note: "Chi nhánh 01" },
  { group: "Khách hàng · phải thu", icon: "customer", code: "141.02", name: "Tạm ứng", note: "Kho vải Quận 4" },
  { group: "Khách hàng · phải thu", icon: "customer", code: "141.03", name: "Tạm ứng", note: "Thời Trang Q4" },
  { group: "Khách hàng · phải thu", icon: "customer", code: "141.04", name: "Tạm ứng", note: "Kho vải Bến Thành" },
  { group: "Nhà cung cấp hoàn tiền · phải trả", icon: "supplier", code: "331.01", name: "Phải trả cho người bán", note: "Chi nhánh 01" },
  { group: "Nhà cung cấp hoàn tiền · phải trả", icon: "supplier", code: "331.02", name: "Phải trả cho người bán", note: "Kho vải Quận 4" },
  { group: "Nhà cung cấp hoàn tiền · phải trả", icon: "supplier", code: "331.03", name: "Phải trả cho người bán", note: "Thời Trang Q4" },
  { group: "Nhà cung cấp hoàn tiền · phải trả", icon: "supplier", code: "331.04", name: "Phải trả cho người bán", note: "Kho vải Bến Thành" },
  { group: "Nhà cung cấp hoàn tiền · phải trả", icon: "supplier", code: "1388.05", name: "Phải thu khác", note: "Nhà cung cấp" },
  { group: "Nhà cung cấp hoàn tiền · phải trả", icon: "supplier", code: "3341", name: "Phải trả công nhân viên", note: "" },
  { group: "Nhà cung cấp hoàn tiền · phải trả", icon: "supplier", code: "3388.01", name: "Phải trả, phải nộp khác", note: "Chi nhánh 01" },
  { group: "Nhà cung cấp hoàn tiền · phải trả", icon: "supplier", code: "3388.02", name: "Phải trả, phải nộp khác", note: "Kho vải Quận 4" },
  { group: "Nhà cung cấp hoàn tiền · phải trả", icon: "supplier", code: "3388.03", name: "Phải trả, phải nộp khác", note: "Thời Trang Q4" },
  { group: "Nhà cung cấp hoàn tiền · phải trả", icon: "supplier", code: "3388.04", name: "Phải trả, phải nộp khác", note: "Kho vải Bến Thành" },
].map((account) => ({ ...account, value: [account.code, account.name, account.note].filter(Boolean).join(" - ") }));
// Tài khoản đích của phiếu chi: trả nhà cung cấp, hoặc hoàn tiền cho khách hàng (cùng các tài khoản của phiếu thu).
const paymentTargetAccounts = [
  ...receiptSourceAccounts.filter((account) => account.icon === "supplier").map((account) => ({ ...account, group: "Nhà cung cấp" })),
  ...receiptSourceAccounts.filter((account) => account.icon === "customer").map((account) => ({ ...account, group: "Khách hàng · hoàn tiền cho khách" })),
];
const kinds = { thu: "PT", chi: "PC" };
const text = (value, max) => String(value ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);

// Dòng tiền chỉ dành cho Admin/CEO, Kế toán trưởng, Kế toán và Sale.
const cashFlowRoles = ["admin", "ceo", "accountant", "bookkeeper", "sale"];
const canUseCashFlow = (user) => cashFlowRoles.includes(user?.role);
const canSeeAllVouchers = (user) => ["admin", "ceo", "accountant", "bookkeeper"].includes(user?.role);

function createCashVouchers({ dataPath, getCurrentUser, isManagementUser, sendJson, send, now = () => Date.now() }) {
  const vouchersPath = dataPath("cash-vouchers.json");
  const readVouchers = () => {
    try {
      const data = JSON.parse(fs.readFileSync(vouchersPath, "utf8"));
      return Array.isArray(data) ? data : [];
    } catch (error) {
      if (error.code === "ENOENT") return [];
      throw error;
    }
  };
  const writeVouchers = (value) => {
    fs.writeFileSync(`${vouchersPath}.tmp`, JSON.stringify(value, null, 2));
    fs.renameSync(`${vouchersPath}.tmp`, vouchersPath);
  };
  const userKey = (user) => user.id || user.email;
  // Chỉ Admin/CEO được xóa phiếu (HCNS thì không).
  const canDelete = (user) => ["admin", "ceo"].includes(user?.role);

  // PT-2612-001: kind prefix, year+month, running number within that month.
  const nextCode = (vouchers, kind, date) => {
    const prefix = `${kinds[kind]}-${date.slice(2, 4)}${date.slice(5, 7)}-`;
    const used = vouchers.filter((item) => String(item.code || "").startsWith(prefix)).map((item) => Number(item.code.slice(prefix.length)) || 0);
    return `${prefix}${String(Math.max(0, ...used) + 1).padStart(3, "0")}`;
  };

  function validate(payload) {
    const kind = payload.kind === "chi" ? "chi" : payload.kind === "thu" ? "thu" : null;
    if (!kind) throw Object.assign(new Error("Loại phiếu không hợp lệ."), { status: 400 });
    const customerName = text(payload.customerName, 150);
    if (!customerName) throw Object.assign(new Error("Vui lòng nhập tên khách hàng."), { status: 400 });
    const address = text(payload.address, 250);
    if (!address) throw Object.assign(new Error("Vui lòng nhập địa chỉ."), { status: 400 });
    const phone = text(payload.phone, 20);
    if (!phone) throw Object.assign(new Error("Vui lòng nhập số điện thoại."), { status: 400 });
    const orderCode = text(payload.orderCode, 60);
    if (!orderCode) throw Object.assign(new Error("Vui lòng nhập mã đơn hàng."), { status: 400 });
    const description = text(payload.description, 1000);
    if (!description) throw Object.assign(new Error("Vui lòng nhập diễn giải."), { status: 400 });
    if (phone && !/^[0-9+ ().-]{6,20}$/.test(phone)) throw Object.assign(new Error("Số điện thoại không hợp lệ."), { status: 400 });
    const amount = Number(String(payload.amount ?? "").replace(/[^\d]/g, ""));
    if (!Number.isFinite(amount) || amount <= 0 || amount > maxAmount) throw Object.assign(new Error("Số tiền phải lớn hơn 0."), { status: 400 });
    const paymentMethod = text(payload.paymentMethod, 40);
    if (!paymentMethods.includes(paymentMethod)) throw Object.assign(new Error("Vui lòng chọn phương thức thanh toán."), { status: 400 });
    const sourceAccount = text(payload.sourceAccount, 120);
    const allowedSources = (kind === "thu" ? receiptSourceAccounts : sourceAccounts).map((account) => account.value);
    if (sourceAccount && !allowedSources.includes(sourceAccount)) throw Object.assign(new Error("Tài khoản nguồn không có trong danh sách."), { status: 400 });
    const targetAccount = text(payload.targetAccount, 120);
    const allowedTargets = kind === "chi" ? paymentTargetAccounts.map((account) => account.value) : targetAccounts;
    if (targetAccount && !allowedTargets.includes(targetAccount)) throw Object.assign(new Error("Tài khoản đích không có trong danh sách."), { status: 400 });
    const companyBankAccount = text(payload.companyBankAccount, 150);
    if (!companyBankAccount) throw Object.assign(new Error("Vui lòng chọn tài khoản ngân hàng Công ty."), { status: 400 });
    if (!companyBankAccounts.some((account) => account.value === companyBankAccount)) throw Object.assign(new Error("Tài khoản ngân hàng Công ty không có trong danh sách."), { status: 400 });
    return {
      kind,
      customerName,
      address,
      phone,
      orderCode,
      amount,
      paymentMethod,
      description,
      sourceAccount,
      targetAccount,
      companyBankAccount,
    };
  }

  async function readBody(req) {
    let body = "";
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 16 * 1024) throw Object.assign(new Error("Dữ liệu quá lớn."), { status: 413 });
    }
    try { return JSON.parse(body || "{}"); } catch { throw Object.assign(new Error("Dữ liệu không hợp lệ."), { status: 400 }); }
  }

  async function handle(req, res) {
    const { pathname } = new URL(req.url, "http://localhost");
    const deleteId = pathname.startsWith("/api/cash-vouchers/") ? decodeURIComponent(pathname.slice("/api/cash-vouchers/".length)) : null;
    if (pathname !== "/api/cash-vouchers" && !deleteId) return false;
    const user = getCurrentUser(req);
    if (!user || user.status !== "active") return send(res, 403, "Forbidden"), true;
    if (!canUseCashFlow(user)) return send(res, 403, "Bạn không có quyền dùng mục Dòng tiền."), true;
    try {
      if (deleteId) {
        if (req.method !== "DELETE") return send(res, 405, "Method Not Allowed"), true;
        if (!canDelete(user)) return send(res, 403, "Chỉ Admin/CEO được xóa phiếu."), true;
        const vouchers = readVouchers();
        if (!vouchers.some((item) => item.id === deleteId)) return send(res, 404, "Không tìm thấy phiếu này."), true;
        writeVouchers(vouchers.filter((item) => item.id !== deleteId));
        return sendJson(res, 200, { deleted: deleteId }), true;
      }
      if (req.method === "GET") {
        const all = readVouchers();
        const vouchers = canSeeAllVouchers(user) ? all : all.filter((item) => item.createdById === userKey(user));
        return sendJson(res, 200, { vouchers, canDelete: canDelete(user), paymentMethods, sourceAccounts, receiptSourceAccounts, targetAccounts, paymentTargetAccounts, companyBankAccounts }), true;
      }
      if (req.method === "POST") {
        const fields = validate(await readBody(req));
        const createdAt = new Date(now()).toISOString();
        const vouchers = readVouchers();
        const voucher = { id: crypto.randomUUID(), code: nextCode(vouchers, fields.kind, createdAt), ...fields, createdAt, createdById: userKey(user), createdBy: user.name || user.email || "" };
        writeVouchers([voucher, ...vouchers]);
        return sendJson(res, 201, { voucher }), true;
      }
      return send(res, 405, "Method Not Allowed"), true;
    } catch (error) {
      return send(res, error.status || 500, error.message || "Không lưu được phiếu."), true;
    }
  }

  return { handle, cashFlowRoles, paymentMethods, sourceAccounts, receiptSourceAccounts, targetAccounts, paymentTargetAccounts, companyBankAccounts };
}

module.exports = { createCashVouchers };
