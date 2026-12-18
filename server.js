const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const zlib = require("node:zlib");
const { cert, getApps, initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getMessaging } = require("firebase-admin/messaging");
const { proposalReportItems, attendanceReportItems } = require("./report-notification-data");
const { createJsonFileCache } = require("./json-file-cache");
const proposalDocument = require("./proposal-document");
const { createProposalPdf } = require("./proposal-document-pdf");
const { renderProposalPages } = require("./proposal-document-image");
const paymentDocumentData = require("./payment-document-data");
const { validateAllowedIps, getRequestIp, needsOfficeNetwork, getOfficeNetwork, isAllowedOfficeIp } = require("./attendance-network");
const { ATTENDANCE_SITES, normalizeAttendanceSite, getAttendanceShift, getCheckoutMinutes, formatShiftTime } = require("./attendance-schedule");
const { getApprovalConfirmation } = require("./approval-confirmation");
const { createZaloClient } = require("./zalo-oa");
const { renderProductionOrderPages } = require("./production-order-document-image");
const { createAttachmentStore } = require("./proposal-attachments");
const { createProductionOrders } = require("./production-orders");
const { createRecruitment } = require("./recruitment");
const { createWorkReports } = require("./work-reports");
const { createMvgsm } = require("./mvgsm");
const { createDocuments } = require("./documents");
const { createSalaries } = require("./salaries");
const { createCashVouchers } = require("./cash-vouchers");

function loadEnvFile() {
  const envPath = path.join(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;

  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, "");
  }
}

loadEnvFile();

process.on("uncaughtException", (error) => {
  console.error("UNCAUGHT EXCEPTION:", error);
  process.exit(1);
});

process.on("unhandledRejection", (reason, promise) => {
  console.error("UNHANDLED REJECTION at", promise, "reason:", reason);
  process.exit(1);
});

const port = Number(process.env.PORT || 5500);
const applicationTimeZone = "Asia/Ho_Chi_Minh";
const publicUrl = process.env.RENDER_EXTERNAL_URL;
const canonicalPublicUrl = "https://quytrinh.gusa.vn";
const redirectUri = process.env.GOOGLE_REDIRECT_URI || (publicUrl ? `${publicUrl}/auth/callback` : `http://localhost:${port}/auth/callback`);
const fixedAdminEmail = "manh98627@gmail.com";
const dataDirectory = process.env.DATA_DIR || (process.env.RENDER ? "/var/data" : process.cwd());
const zaloClient = createZaloClient({ env: process.env, dataDirectory });
const attachments = createAttachmentStore(dataDirectory);

if (!fs.existsSync(dataDirectory)) fs.mkdirSync(dataDirectory, { recursive: true });

function dataPath(fileName) {
  const targetPath = path.join(dataDirectory, fileName);
  const seedPath = path.join(process.cwd(), fileName);
  // Only seed plain files; data folders (e.g. uploaded photos) are created where they are used.
  if (!fs.existsSync(targetPath) && fs.existsSync(seedPath) && fs.statSync(seedPath).isFile() && path.resolve(targetPath) !== path.resolve(seedPath)) {
    fs.copyFileSync(seedPath, targetPath);
  }
  return targetPath;
}

const organizationChartPath = dataPath("organization-chart.json");
const organizationProfilesPath = dataPath("organization-profiles.json");
const organizationMembersPath = dataPath("organization-members.json");
const attendancePath = dataPath("attendance.json");
const announcementsPath = dataPath("announcements.json");
const proposalsPath = dataPath("proposals.json");
const paymentTemplatePath = dataPath("payment-template.json");
const usersPath = dataPath("users.json");
const pushDevicesPath = dataPath("push-devices.json");
const sessionsPath = dataPath("sessions.json");
const users = new Map();
const sessions = new Map();
const proposalEventClients = new Set();
const allowLocalDevAccess = process.env.ALLOW_LOCAL_DEV === "true";
const localDevRole = process.env.LOCAL_DEV_ROLE || "admin";
const sessionMaxAgeMilliseconds = 10 * 365 * 24 * 60 * 60 * 1000;
const attendanceNetworkPath = path.join(dataDirectory, "attendance-network.json");
const attendanceSitesPath = path.join(dataDirectory, "attendance-sites.json");
const defaultSiteRadiusMeters = 150;
const attendanceTrustedProxyHops = Number(process.env.ATTENDANCE_TRUST_PROXY_HOPS?.trim() || (process.env.RENDER === "true" ? 2 : 0));
if (!Number.isInteger(attendanceTrustedProxyHops) || attendanceTrustedProxyHops < 0 || attendanceTrustedProxyHops > 10) {
  throw new Error("ATTENDANCE_TRUST_PROXY_HOPS phải là số nguyên từ 0 đến 10.");
}

function getAttendanceNetwork() {
  try {
    const settings = JSON.parse(fs.readFileSync(attendanceNetworkPath, "utf8"));
    return { allowedIps: validateAllowedIps(settings.allowedIps) };
  } catch (error) {
    if (error.code === "ENOENT") return { allowedIps: [] };
    throw error;
  }
}

function serveAttendanceNetwork(req, res) {
  const user = getCurrentUser(req);
  if (!isManagementUser(user) || user.status !== "active") return sendJson(res, 403, { message: "Chỉ Admin/CEO đang hoạt động được xem cấu hình mạng chấm công." });
  const currentIp = getRequestIp(req, attendanceTrustedProxyHops);
  sendJson(res, 200, { ...getAttendanceNetwork(), currentIp, currentNetwork: getOfficeNetwork(currentIp) });
}

// Office attendance is verified by GPS distance to a point per office, saved by Admin/CEO.
const attendanceSiteIds = ["q4", "ben-thanh"];

function getAttendanceSites() {
  try {
    const settings = JSON.parse(fs.readFileSync(attendanceSitesPath, "utf8"));
    const saved = { ...(settings.benThanh ? { "ben-thanh": settings.benThanh } : {}), ...settings.sites };
    return { sites: Object.fromEntries(attendanceSiteIds.map((site) => [site, validateSitePoint(saved[site])])) };
  } catch (error) {
    if (error.code === "ENOENT") return { sites: Object.fromEntries(attendanceSiteIds.map((site) => [site, null])) };
    throw error;
  }
}

function validateSitePoint(point) {
  if (!point) return null;
  const latitude = Number(point.latitude);
  const longitude = Number(point.longitude);
  const radiusMeters = Math.round(Number(point.radiusMeters ?? defaultSiteRadiusMeters));
  if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 || !Number.isFinite(longitude) || Math.abs(longitude) > 180) throw new Error("Tọa độ điểm chấm công không hợp lệ.");
  if (!Number.isFinite(radiusMeters) || radiusMeters < 30 || radiusMeters > 1000) throw new Error("Bán kính chấm công phải từ 30 đến 1000 mét.");
  return { latitude, longitude, radiusMeters };
}

function distanceInMeters(from, to) {
  const toRadians = (degrees) => degrees * Math.PI / 180;
  const deltaLatitude = toRadians(to.latitude - from.latitude);
  const deltaLongitude = toRadians(to.longitude - from.longitude);
  const a = Math.sin(deltaLatitude / 2) ** 2 + Math.cos(toRadians(from.latitude)) * Math.cos(toRadians(to.latitude)) * Math.sin(deltaLongitude / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(a));
}

// Returns { message } when the reported position is not at the office point, otherwise { proof }.
function checkSiteLocation(point, label, location) {
  const latitude = Number(location?.latitude);
  const longitude = Number(location?.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return { message: `Vui lòng bật và cho phép truy cập vị trí để chấm công tại ${label}.` };
  const accuracy = Math.max(0, Number(location.accuracy) || 0);
  const distance = distanceInMeters(point, { latitude, longitude });
  // Indoor GPS drifts, so allow up to 100 m of the device's reported accuracy on top of the radius.
  if (distance > point.radiusMeters + Math.min(accuracy, 100)) {
    return { message: `Bạn đang cách điểm chấm công ${label} khoảng ${Math.round(distance)} m (cho phép ${point.radiusMeters} m). Hãy đến công ty rồi thử lại.` };
  }
  return { proof: { latitude, longitude, accuracy: Math.round(accuracy), distanceMeters: Math.round(distance) } };
}

function serveAttendanceSites(req, res) {
  const user = getCurrentUser(req);
  if (!isManagementUser(user) || user.status !== "active") return sendJson(res, 403, { message: "Chỉ Admin/CEO đang hoạt động được xem điểm chấm công." });
  sendJson(res, 200, getAttendanceSites());
}

async function updateAttendanceSites(req, res) {
  const user = getCurrentUser(req);
  if (!isManagementUser(user) || user.status !== "active") return sendJson(res, 403, { message: "Chỉ Admin/CEO đang hoạt động được sửa điểm chấm công." });
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (Buffer.byteLength(body, "utf8") > 4096) return sendJson(res, 413, { message: "Dữ liệu quá lớn." });
  }
  const { sites } = getAttendanceSites();
  try {
    const payload = JSON.parse(body);
    if (!attendanceSiteIds.includes(payload.site)) throw new Error("Khu vực chấm công không hợp lệ.");
    sites[payload.site] = validateSitePoint(payload.point);
  } catch (error) {
    return sendJson(res, 400, { message: error.message });
  }
  const settings = { sites, updatedAt: new Date().toISOString(), updatedBy: user.id };
  fs.writeFileSync(`${attendanceSitesPath}.tmp`, JSON.stringify(settings, null, 2));
  fs.renameSync(`${attendanceSitesPath}.tmp`, attendanceSitesPath);
  sendJson(res, 200, { sites });
}

async function updateAttendanceNetwork(req, res) {
  const user = getCurrentUser(req);
  if (!isManagementUser(user) || user.status !== "active") return sendJson(res, 403, { message: "Chỉ Admin/CEO đang hoạt động được sửa cấu hình mạng chấm công." });
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (Buffer.byteLength(body, "utf8") > 16384) return sendJson(res, 413, { message: "Danh sách IP quá lớn." });
  }
  let allowedIps;
  try {
    const payload = JSON.parse(body);
    allowedIps = validateAllowedIps(payload.allowedIps);
  } catch (error) {
    return sendJson(res, 400, { message: error.message });
  }
  const settings = { allowedIps, updatedAt: new Date().toISOString(), updatedBy: user.id };
  fs.writeFileSync(`${attendanceNetworkPath}.tmp`, JSON.stringify(settings, null, 2));
  fs.renameSync(`${attendanceNetworkPath}.tmp`, attendanceNetworkPath);
  const currentIp = getRequestIp(req, attendanceTrustedProxyHops);
  sendJson(res, 200, { allowedIps, currentIp, currentNetwork: getOfficeNetwork(currentIp) });
}

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function loadUsers() {
  try {
    const savedUsers = JSON.parse(fs.readFileSync(usersPath, "utf8"));
    Object.values(savedUsers).forEach((user) => users.set(user.id, user));
  } catch (error) {
    if (error.code !== "ENOENT") console.error(error);
  }
}

function loadSessions() {
  try {
    const savedSessions = JSON.parse(fs.readFileSync(sessionsPath, "utf8"));
    const now = Date.now();
    for (const [sessionId, session] of Object.entries(savedSessions)) {
      if (session?.userId && now - session.createdAt < sessionMaxAgeMilliseconds) sessions.set(sessionId, session);
    }
    if (sessions.size !== Object.keys(savedSessions).length) saveSessions();
  } catch (error) {
    if (error.code !== "ENOENT") console.error(error);
  }
}

loadUsers();
loadSessions();

const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".mp3": "audio/mpeg",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
};

// Only browser assets are served statically; server modules, configs, docs and dotfiles stay private.
const publicStaticDirectories = new Set(["", "app-icons", ".well-known", "mobile/www"]);
const publicStaticJsonFiles = new Set(["organization-chart.json", "assetlinks.json"]);
const serverOnlyScripts = new Set(["attendance-photos.js", 
  "server.js",
  "zalo-oa.js",
  "migrate-attachments.js",
  "approval-confirmation.js",
  "attendance-network.js",
  "payment-document-pdf.js",
  "production-orders.js",
  "proposal-attachments.js",
  "proposal-document-image.js",
  "proposal-document-pdf.js",
  "proposal-image-worker.js",
  "recruitment.js",
  "report-notification-data.js",
  "work-reports.js",
  "documents.js",
  "document-thumbnail-worker.js",
  "evidence-image-worker.js",
  "avatar-thumbnail-worker.js",
  "json-file-cache.js",
  "salaries.js",
  "cash-vouchers.js",
  "mvgsm.js",
]);

function isPublicStaticPath(relativePath) {
  const segments = relativePath.split(/[\\/]/).filter(Boolean);
  const fileName = (segments.pop() || "").toLowerCase();
  if (!fileName || fileName.startsWith(".") || !publicStaticDirectories.has(segments.join("/"))) return false;
  const extension = path.extname(fileName);
  if (extension === ".json") return publicStaticJsonFiles.has(fileName);
  if (extension === ".js") return segments.length > 0 || !serverOnlyScripts.has(fileName);
  return Object.hasOwn(mimeTypes, extension);
}

function saveSessions() {
  fs.writeFileSync(sessionsPath, JSON.stringify(Object.fromEntries(sessions), null, 2));
}

function saveUsers() {
  fs.writeFileSync(usersPath, JSON.stringify(Object.fromEntries(users), null, 2));
}

// Khu MVGSM (Bảng MVGSM tổng, Quản lý báo cáo, Mẫu báo cáo, Theo dõi tiến độ): chỉ Admin, CEO và Quản lý cấp 1.
function isMvgsmUser(user) {
  return ["admin", "ceo", "manager"].includes(user?.role);
}

function isManagementUser(user) {
  // HCNS (hr) manages the company alongside Admin and CEO.
  return user?.role === "admin" || user?.role === "ceo" || user?.role === "hr";
}

function getPaymentTemplate() {
  try {
    return JSON.parse(fs.readFileSync(paymentTemplatePath, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") console.error(error);
    return { fileName: "", fileType: "", fileData: "", updatedAt: "" };
  }
}

function servePaymentTemplate(req, res) {
  const currentUser = getCurrentUser(req);
  if (!currentUser || currentUser.status !== "active") return send(res, 403, "Forbidden");
  const template = getPaymentTemplate();
  sendJson(res, 200, { template });
}

function downloadPaymentTemplate(req, res) {
  const currentUser = getCurrentUser(req);
  if (!currentUser || currentUser.status !== "active") return send(res, 403, "Forbidden");
  const template = getPaymentTemplate();
  const dataUrl = String(template.fileData || "");
  const match = /^data:([^,]*),(.*)$/s.exec(dataUrl);
  if (!match) return send(res, 404, "Chưa có file mẫu thanh toán.");
  const metadata = match[1];
  const mimeType = metadata.split(";")[0] || template.fileType || "application/octet-stream";
  let fileData;
  try {
    fileData = /(?:^|;)base64(?:;|$)/i.test(metadata)
      ? Buffer.from(match[2], "base64")
      : Buffer.from(decodeURIComponent(match[2]));
  } catch {
    return send(res, 400, "File mẫu thanh toán không hợp lệ.");
  }
  if (!fileData.length || fileData.length > 8 * 1024 * 1024) return send(res, 400, "File mẫu vượt quá giới hạn tải xuống.");
  const fileName = String(template.fileName || "mau-de-xuat-thanh-toan").replace(/[\\/\r\n\0]/g, "_").slice(0, 180);
  const fallbackName = fileName.replace(/[^\x20-\x7e]|["\\;]/g, "_");
  res.writeHead(200, {
    "Content-Type": mimeType,
    "Content-Length": fileData.length,
    "Content-Disposition": `attachment; filename="${fallbackName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    "Cache-Control": "no-store",
  });
  res.end(fileData);
}

async function updatePaymentTemplate(req, res) {
  const currentUser = getCurrentUser(req);
  if (!isManagementUser(currentUser) || currentUser.status !== "active") return send(res, 403, "Forbidden");
  let body = "";
  for await (const chunk of req) body += chunk;
  const payload = JSON.parse(body || "{}");
  const fileName = String(payload.fileName || "").trim().slice(0, 180);
  const fileType = String(payload.fileType || "").trim().slice(0, 120);
  const fileData = typeof payload.fileData === "string" ? payload.fileData : "";
  if (!fileName || !fileData.startsWith("data:") || fileData.length > 9.5 * 1024 * 1024) return send(res, 400, "File mẫu không hợp lệ hoặc vượt quá 7 MB.");
  const template = { fileName, fileType, fileData, updatedAt: new Date().toISOString() };
  fs.writeFileSync(paymentTemplatePath, JSON.stringify(template, null, 2));
  sendJson(res, 200, { template });
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8", ...headers });
  res.end(body);
}

function redirect(res, location, cookies = []) {
  res.writeHead(302, { Location: location, "Set-Cookie": cookies });
  res.end();
}

function logout(req, res) {
  const sessionId = parseCookies(req).gusa_session;
  if (sessionId && sessions.delete(sessionId)) saveSessions();
  redirect(res, "/", [cookie("gusa_session", "", { maxAge: 0 })]);
}

function parseCookies(req) {
  return Object.fromEntries((req.headers.cookie || "").split("; ").filter(Boolean).map((part) => {
    const index = part.indexOf("=");
    return [part.slice(0, index), decodeURIComponent(part.slice(index + 1))];
  }));
}

function cookie(name, value, options = {}) {
  const attributes = ["Path=/", "HttpOnly", "SameSite=Lax"];
  if (options.maxAge !== undefined) attributes.push(`Max-Age=${options.maxAge}`);
  return `${name}=${encodeURIComponent(value)}; ${attributes.join("; ")}`;
}

function signOauthPayload(payload) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto.createHmac("sha256", process.env.SESSION_SECRET || "gusa-oauth-fallback").update(encoded).digest("base64url");
  return `${encoded}.${signature}`;
}

function verifyOauthPayload(value) {
  if (!value) return null;
  const [encoded, signature] = value.split(".");
  if (!encoded || !signature) return null;
  const expected = crypto.createHmac("sha256", process.env.SESSION_SECRET || "gusa-oauth-fallback").update(encoded).digest("base64url");
  if (signature.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
  try { return JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")); } catch { return null; }
}

function oauthIsConfigured() {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

function getCurrentUser(req) {
  const sessionId = parseCookies(req).gusa_session;
  const session = sessionId ? sessions.get(sessionId) : null;
  if (session && Date.now() - session.createdAt < sessionMaxAgeMilliseconds) return users.get(session.userId) || null;
  if (session) {
    sessions.delete(sessionId);
    saveSessions();
  }
  if (allowLocalDevAccess) {
    const localAdmin = [...users.values()].find((user) => user.email.toLowerCase() === fixedAdminEmail);
    if (localAdmin) return { ...localAdmin, role: localDevRole, status: "active" };
    return {
      id: "local-dev",
      name: localDevRole === "hr" ? "Local HCNS" : "Local Admin",
      email: "admin@gusa.local",
      picture: "",
      role: localDevRole,
      status: "active",
    };
  }
  return null;
}

function startGoogleAuth(req, res) {
  if (!oauthIsConfigured()) {
    return send(res, 503, "OAuth Google chua duoc cau hinh. Hay tao file .env tu .env.example.");
  }

  const requestUrl = new URL(req.url, `http://${req.headers.host}`);
  const nonce = crypto.randomBytes(24).toString("hex");
  const requestedReturnTo = requestUrl.searchParams.get("returnTo") || "/organization-chart.html";
  const returnTo = requestedReturnTo.startsWith("/") ? requestedReturnTo : "/organization-chart.html";
  const loginHint = requestUrl.searchParams.get("loginHint") || "";
  const mode = requestUrl.searchParams.get("mode") === "register" ? "register" : "login";
  const oauthData = signOauthPayload({ nonce, returnTo, mode, createdAt: Date.now() });
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    access_type: "offline",
    prompt: "select_account",
    state: oauthData,
  });
  if (loginHint) params.set("login_hint", loginHint);

  redirect(res, `https://accounts.google.com/o/oauth2/v2/auth?${params}`);
}

async function completeGoogleAuth(req, res) {
  const requestUrl = new URL(req.url, `http://${req.headers.host}`);
  const returnedState = requestUrl.searchParams.get("state");
  const stateData = verifyOauthPayload(returnedState);

  if (!stateData || Date.now() - stateData.createdAt > 10 * 60 * 1000) {
    return send(res, 400, "OAuth state khong hop le hoac da het han.");
  }
  if (requestUrl.searchParams.get("error")) return send(res, 400, "Google tu choi dang nhap.");

  const code = requestUrl.searchParams.get("code");
  if (!code) return send(res, 400, "Google khong tra ve authorization code.");

  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });
  const tokens = await tokenResponse.json();
  if (!tokenResponse.ok || !tokens.access_token) return send(res, 502, "Khong the doi ma Google lay access token.");

  const profileResponse = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  const profile = await profileResponse.json();
  if (!profileResponse.ok || !profile.email) return send(res, 502, "Khong lay duoc thong tin Gmail.");

  const normalizedProfileEmail = normalizeEmail(profile.email);
  const existingUser = users.get(profile.sub);
  const isFixedAdmin = normalizedProfileEmail === fixedAdminEmail;
  const invitedUser = existingUser || [...users.values()].find((user) => normalizeEmail(user.email) === normalizedProfileEmail);
  if (!existingUser && invitedUser) users.delete(invitedUser.id);
  const nextUser = {
    id: profile.sub,
    name: profile.name || profile.email,
    email: profile.email,
    picture: profile.picture || invitedUser?.picture || existingUser?.picture || "",
    role: isFixedAdmin ? "admin" : (invitedUser?.role || (users.size === 0 ? "admin" : "employee")),
    status: isFixedAdmin ? "active" : (invitedUser?.status || (users.size === 0 ? "active" : "pending")),
    createdAt: existingUser?.createdAt || invitedUser?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  if (!invitedUser && !isFixedAdmin && stateData.mode === "login") {
    const params = new URLSearchParams({
      email: profile.email,
      name: profile.name || "Tài khoản Google",
      picture: profile.picture || "",
    });
    return redirect(res, `/not-registered.html?${params}`);
  }

  users.set(profile.sub, nextUser);
  saveUsers();

  const sessionId = crypto.randomBytes(32).toString("hex");
  sessions.set(sessionId, { userId: profile.sub, createdAt: Date.now() });
  saveSessions();
  const destination = users.get(profile.sub).status === "pending" ? "/pending.html" : stateData.returnTo;
  const destinationUrl = new URL(destination, "http://localhost");
  if (destinationUrl.pathname === "/organization-chart.html") destinationUrl.searchParams.set("showWelcome", "1");
  redirect(res, `${destinationUrl.pathname}${destinationUrl.search}${destinationUrl.hash}`, [cookie("gusa_session", sessionId, { maxAge: 400 * 24 * 60 * 60 }), cookie("google_oauth_state", "", { maxAge: 0 })]);
}

async function completeMobileAuth(req, res) {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 16 * 1024) return send(res, 413, "Yêu cầu đăng nhập quá lớn.");
  }

  let payload;
  try {
    payload = JSON.parse(body || "{}");
  } catch {
    return sendJson(res, 400, { message: "Yêu cầu đăng nhập không hợp lệ." });
  }

  const idToken = String(payload.idToken || "").trim();
  const mode = payload.mode === "register" ? "register" : "login";
  if (!idToken || idToken.length > 12 * 1024) return sendJson(res, 400, { message: "Thiếu thông tin đăng nhập Google." });

  let profile;
  let verificationStage = "initialize Firebase Admin";
  try {
    const firebaseAuth = getFirebaseAuth();
    if (!firebaseAuth) return sendJson(res, 503, { message: "Đăng nhập mobile chưa được cấu hình trên máy chủ." });
    verificationStage = "verify Firebase ID token";
    const verifyStartedAt = Date.now();
    const decodedToken = await firebaseAuth.verifyIdToken(idToken);
    console.log(`Mobile auth: verifyIdToken took ${Date.now() - verifyStartedAt}ms.`);
    const tokenGoogleUid = decodedToken.firebase?.sign_in_provider === "google.com" ? decodedToken.firebase?.identities?.["google.com"]?.[0] : "";
    if (tokenGoogleUid && decodedToken.email && decodedToken.email_verified) {
      // ID token đã được xác minh chứa đủ thông tin, không cần gọi thêm Firebase.
      profile = {
        sub: tokenGoogleUid,
        email: decodedToken.email,
        name: decodedToken.name || decodedToken.email,
        picture: decodedToken.picture || "",
        email_verified: true,
      };
    } else {
      verificationStage = "load Firebase user";
      const firebaseUser = await firebaseAuth.getUser(decodedToken.uid);
      verificationStage = "check Google provider";
      const googleProvider = firebaseUser.providerData.find((provider) => provider.providerId === "google.com");
      if (!googleProvider || !firebaseUser.email || !firebaseUser.emailVerified) return sendJson(res, 401, { message: "Tài khoản Google chưa được xác minh." });
      profile = {
        sub: googleProvider.uid,
        email: firebaseUser.email,
        name: firebaseUser.displayName || firebaseUser.email,
        picture: firebaseUser.photoURL || "",
        email_verified: firebaseUser.emailVerified,
      };
    }
  } catch (error) {
    console.error("Mobile Firebase auth verification failed at", verificationStage + ":", error.code || error.name || "unknown");
    return sendJson(res, 401, { message: "Không xác minh được tài khoản Google trên thiết bị." });
  }

  const normalizedProfileEmail = normalizeEmail(profile.email);
  const existingUser = users.get(profile.sub);
  const isFixedAdmin = normalizedProfileEmail === fixedAdminEmail;
  const invitedUser = existingUser || [...users.values()].find((user) => normalizeEmail(user.email) === normalizedProfileEmail);
  if (!existingUser && invitedUser) users.delete(invitedUser.id);
  if (!invitedUser && !isFixedAdmin && mode === "login") return sendJson(res, 403, { message: "Tài khoản chưa được mời vào hệ thống." });

  const nextUser = {
    id: profile.sub,
    name: profile.name || invitedUser?.name || profile.email,
    email: profile.email,
    picture: profile.picture || invitedUser?.picture || existingUser?.picture || "",
    role: isFixedAdmin ? "admin" : (invitedUser?.role || (users.size === 0 ? "admin" : "employee")),
    status: isFixedAdmin ? "active" : (invitedUser?.status || (users.size === 0 ? "active" : "pending")),
    createdAt: existingUser?.createdAt || invitedUser?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  users.set(profile.sub, nextUser);
  saveUsers();

  const sessionId = crypto.randomBytes(32).toString("hex");
  sessions.set(sessionId, { userId: profile.sub, createdAt: Date.now() });
  const persistStartedAt = Date.now();
  saveSessions();
  console.log(`Mobile auth: saving sessions took ${Date.now() - persistStartedAt}ms.`);
  const redirectTo = nextUser.status === "pending" ? "/pending.html" : "/organization-chart.html?showWelcome=1";
  res.writeHead(200, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Set-Cookie": cookie("gusa_session", sessionId, { maxAge: 400 * 24 * 60 * 60 }),
  });
  res.end(JSON.stringify({ redirectTo }));
}

function serveStatic(req, res) {
  const requestPath = decodeURIComponent(new URL(req.url, `http://${req.headers.host}`).pathname);
  if (["/", "/index.html"].includes(requestPath) && parseCookies(req).gusa_session) {
    const currentUser = getCurrentUser(req);
    if (currentUser && ["active", "pending"].includes(currentUser.status)) {
      res.setHeader("Cache-Control", "no-store");
      const userAgent = String(req.headers["user-agent"] || "");
      const isNativeWebView = /; wv\)/.test(userAgent) || (/iPhone|iPad/.test(userAgent) && !/Safari\//.test(userAgent));
      const activeDestination = isNativeWebView ? "/organization-chart.html?showWelcome=1" : "/organization-chart.html";
      return redirect(res, currentUser.status === "active" ? activeDestination : "/pending.html");
    }
  }
  const relativePath = requestPath === "/" ? "index.html" : requestPath.slice(1);
  const filePath = path.resolve(process.cwd(), relativePath);
  if (!filePath.startsWith(path.resolve(process.cwd()))) return send(res, 403, "Forbidden");
  if (["attendance-network.json", "attendance-network.json.tmp", ...productionOrders.dataFiles, ...recruitment.dataFiles, ...documents.dataFiles, ...mvgsm.dataFiles].includes(path.basename(filePath).split(":")[0].toLowerCase())) return send(res, 403, "Forbidden");

  if (["production-files", "recruitment-files"].includes(path.relative(process.cwd(), filePath).split(path.sep)[0])) return send(res, 403, "Forbidden");
  if (!isPublicStaticPath(path.relative(process.cwd(), filePath))) return send(res, 404, "Not found");
  const streamedExtension = path.extname(filePath).toLowerCase();
  const needsRewrite = streamedExtension === ".html" || requestPath === "/.well-known/assetlinks.json" || requestPath === "/firebase-messaging-sw.js";
  if (!needsRewrite) {
    return fs.stat(filePath, (statError, stats) => {
      if (statError || !stats.isFile()) return send(res, 404, "Not found");
      // Bộ nhớ đệm trình duyệt: file có ?v=... (đổi số mỗi lần sửa) giữ 30 ngày, khỏi tải lại mỗi trang;
      // file không có số phiên bản thì hỏi lại máy chủ bằng ETag — chưa đổi thì chỉ trả 304, không gửi lại nội dung.
      const versioned = new URL(req.url, "http://localhost").searchParams.has("v");
      const etag = `W/"${stats.size.toString(36)}-${Math.floor(stats.mtimeMs).toString(36)}"`;
      const cacheControl = versioned
        ? "public, max-age=2592000, immutable"
        : longCacheMediaExtensions.has(streamedExtension) ? "public, max-age=86400, stale-while-revalidate=604800" : "no-cache";
      if (!versioned && req.headers["if-none-match"] === etag) {
        res.writeHead(304, { ETag: etag, "Cache-Control": cacheControl });
        return res.end();
      }
      res.writeHead(200, {
        "Content-Type": mimeTypes[streamedExtension] || "application/octet-stream",
        "Content-Length": stats.size,
        "Cache-Control": cacheControl,
        ETag: etag,
      });
      const stream = fs.createReadStream(filePath);
      stream.on("error", () => res.destroy());
      stream.pipe(res);
    });
  }

  fs.readFile(filePath, (error, data) => {
    if (error) return send(res, 404, "Not found");
    const extension = path.extname(filePath).toLowerCase();
    if (requestPath === "/.well-known/assetlinks.json") {
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=3600" });
      return res.end(data);
    }
    if (requestPath === "/firebase-messaging-sw.js") {
      res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-store" });
      return res.end(`self.GUSA_FIREBASE_WEB_CONFIG = ${JSON.stringify(getFirebaseWebConfig())};\n${data.toString("utf8")}`);
    }
    if (extension === ".html") {
      const html = data.toString("utf8");
      const additions = [
        '<link rel="manifest" href="/manifest.webmanifest">',
        '<meta name="apple-mobile-web-app-capable" content="yes">',
        '<meta name="apple-mobile-web-app-title" content="Gusa Quy Trinh">',
        '<link rel="icon" type="image/png" sizes="32x32" href="/app-icons/favicon.png?v=20261016">',
        '<link rel="apple-touch-icon" sizes="180x180" href="/app-icons/apple-touch-icon.png?v=20261016">',
        `<script src="/shared-fetch.js?v=${staticAssetVersion("shared-fetch.js")}"></script>`,
        `<script defer src="/pull-refresh.js?v=${staticAssetVersion("pull-refresh.js")}"></script>`,
        `<script defer src="/web-push.bundle.js?v=${staticAssetVersion("web-push.bundle.js")}"></script>`,
      ].join("");
      const withWebPush = html.includes("</head>")
        ? html.replace("</head>", `${additions}</head>`)
        : `${additions}${html}`;
      res.writeHead(200, {
        "Content-Type": mimeTypes[extension] || "application/octet-stream",
        "Cache-Control": "no-store, max-age=0",
      });
      return res.end(withWebPush);
    }
    res.writeHead(200, {
      "Content-Type": mimeTypes[extension] || "application/octet-stream",
      "Cache-Control": "no-store, max-age=0",
    });
    res.end(data);
  });
}

function serveCurrentUser(req, res) {
  const user = getCurrentUser(req);
  res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify({ user: user || null }));
}

function serveProposalMembers(req, res) {
  const currentUser = getCurrentUser(req);
  if (!currentUser || currentUser.status !== "active") return send(res, 403, "Forbidden");
  const members = [...users.values()]
    .filter((user) => user.status === "active")
    .map((user) => ({ id: user.id, name: user.name || user.email }))
    .sort((a, b) => a.name.localeCompare(b.name, "vi"));
  sendJson(res, 200, { members });
}

function serveUsers(req, res) {
  const currentUser = getCurrentUser(req);
  if (!isManagementUser(currentUser)) return send(res, 403, "Forbidden");
  res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
  const list = [...users.values()].map((user) => ({
    ...user,
    roleLocked: user.id === currentUser.id || normalizeEmail(user.email) === fixedAdminEmail,
  }));
  res.end(JSON.stringify({ users: list, canAssignManagement: currentUser.role === "admin" }));
}

async function updateUserRole(req, res, userId) {
  const currentUser = getCurrentUser(req);
  if (!isManagementUser(currentUser)) return send(res, 403, "Forbidden");
  let body = "";
  for await (const chunk of req) body += chunk;
  let payload;
  try {
    payload = JSON.parse(body || "{}");
  } catch {
    return send(res, 400, "Invalid JSON");
  }
  const user = users.get(userId);
  if (!user) return send(res, 404, "Không tìm thấy tài khoản");
  if (!["employee", "accountant", "bookkeeper", "warehouse", "manager", "production", "sale", "hr", "ceo", "admin"].includes(payload.role)) return send(res, 400, "Vai trò không hợp lệ");
  if (user.id === currentUser.id || normalizeEmail(user.email) === fixedAdminEmail) {
    return send(res, 400, "Không thể đổi vai trò của tài khoản này.");
  }
  const touchesManagement = ["admin", "ceo", "hr"].includes(payload.role) || ["admin", "ceo", "hr"].includes(user.role);
  if (touchesManagement && currentUser.role !== "admin") return send(res, 403, "Chỉ Quản trị viên mới đổi được vai trò CEO/Quản trị/Hành chính nhân sự.");
  user.role = payload.role;
  user.updatedAt = new Date().toISOString();
  saveUsers();
  sendJson(res, 200, { user });
}

async function updateUserStatus(req, res, userId) {
  const currentUser = getCurrentUser(req);
  if (!isManagementUser(currentUser)) return send(res, 403, "Forbidden");
  let body = "";
  for await (const chunk of req) body += chunk;
  const payload = JSON.parse(body || "{}");
  const user = users.get(userId);
  if (!user || !["active", "blocked", "pending"].includes(payload.status)) return send(res, 400, "Invalid user status");
  user.status = payload.status;
  saveUsers();
  res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify({ user }));
}

async function deleteUser(req, res, userId) {
  const currentUser = getCurrentUser(req);
  if (!isManagementUser(currentUser)) return send(res, 403, "Forbidden");
  const user = users.get(userId);
  if (!user) return send(res, 404, "Không tìm thấy tài khoản");
  if (user.id === currentUser.id || normalizeEmail(user.email) === fixedAdminEmail || ["admin", "ceo", "hr"].includes(user.role)) {
    return send(res, 400, "Không thể xóa tài khoản quản trị hoặc tài khoản đang đăng nhập.");
  }
  users.delete(userId);
  saveUsers();
  sendJson(res, 200, { deleted: userId });
}

async function inviteUser(req, res) {
  const currentUser = getCurrentUser(req);
  if (!isManagementUser(currentUser)) return send(res, 403, "Forbidden");
  let body = "";
  for await (const chunk of req) body += chunk;
  const payload = JSON.parse(body || "{}");
  const email = String(payload.email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return send(res, 400, "Email không hợp lệ");
  if (["admin", "ceo", "hr"].includes(payload.role) && currentUser.role !== "admin") return send(res, 403, "Chỉ Quản trị viên mới mời được vai trò CEO/Quản trị/Hành chính nhân sự.");
  const existing = [...users.values()].find((user) => user.email.toLowerCase() === email);
  if (existing) {
    existing.status = "active";
    users.set(existing.id, existing);
    saveUsers();
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    return res.end(JSON.stringify({ user: existing }));
  }
  const user = {
    id: `invited:${crypto.randomUUID()}`,
    name: email.split("@")[0],
    email,
    picture: "",
    role: ["accountant", "bookkeeper", "warehouse", "manager", "production", "sale", "hr", "admin", "ceo"].includes(payload.role) ? payload.role : "employee",
    status: "active",
    invited: true,
    updatedAt: new Date().toISOString(),
  };
  users.set(user.id, user);
  saveUsers();
  res.writeHead(201, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify({ user }));
}

// JSON lớn được nén gzip mức nhanh (mức 1) trên luồng phụ, không chặn máy chủ; JSON nhỏ gửi thẳng.
const GZIP_MIN_BYTES = 8 * 1024;
const GZIP_MAX_BYTES = 4 * 1024 * 1024;
function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  const headers = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
  const acceptsGzip = /\bgzip\b/.test(String(res.req?.headers?.["accept-encoding"] || ""));
  if (!acceptsGzip || body.length < GZIP_MIN_BYTES || body.length > GZIP_MAX_BYTES) {
    res.writeHead(status, headers);
    return res.end(body);
  }
  zlib.gzip(body, { level: 1 }, (error, zipped) => {
    if (res.headersSent || res.destroyed) return;
    if (error) {
      res.writeHead(status, headers);
      return res.end(body);
    }
    res.writeHead(status, { ...headers, "Content-Encoding": "gzip", Vary: "Accept-Encoding", "Content-Length": zipped.length });
    res.end(zipped);
  });
}

// Mã phiên bản theo nội dung file, để trình duyệt giữ bản tải về lâu dài và chỉ tải lại khi file đổi.
const longCacheMediaExtensions = new Set([".mp3", ".wav", ".ogg", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg", ".ico", ".woff", ".woff2"]);
const staticAssetVersions = new Map();
function staticAssetVersion(name) {
  const filePath = path.join(__dirname, name);
  try {
    const stats = fs.statSync(filePath);
    const known = staticAssetVersions.get(name);
    if (known && known.mtimeMs === stats.mtimeMs && known.size === stats.size) return known.version;
    const version = crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex").slice(0, 10);
    staticAssetVersions.set(name, { mtimeMs: stats.mtimeMs, size: stats.size, version });
    return version;
  } catch {
    return "0";
  }
}

// Chấm công: đọc file một lần, dùng lại tới khi file đổi (json-file-cache.js).
const { createAttendancePhotos } = require("./attendance-photos");
const attendancePhotos = createAttendancePhotos(path.join(dataDirectory, "attendance-photos"));
const attendancePhotoThumbsDirectory = path.join(dataDirectory, "attendance-photos", "thumbs");
const ATTENDANCE_PHOTO_THUMB_EDGE = 480;
// Lần đầu đọc dữ liệu cũ: ảnh chấm công online base64 được chuyển ra file và file dữ liệu được ghi lại gọn.
function prepareAttendance(data) {
  const attendance = data && typeof data === "object" && !Array.isArray(data) ? data : {};
  if (attendancePhotos.externalize(attendance)) {
    fs.writeFileSync(attendancePath, JSON.stringify(attendance, null, 2));
    console.log("Attendance photos moved to files.");
  }
  return attendance;
}
const attendanceStore = createJsonFileCache(attendancePath, { prepare: prepareAttendance, missing: {} });

// Bản sao riêng: được sửa rồi lưu bằng saveAttendance.
function getAttendance() {
  try {
    return attendanceStore.get();
  } catch (error) {
    console.error(error);
    return {};
  }
}

// Bản dùng chung, CHỈ ĐỌC: cho đếm / lọc / tính số "Mới" mà không phải sao chép cả file.
function peekAttendance() {
  try {
    return attendanceStore.peek();
  } catch (error) {
    console.error(error);
    return {};
  }
}

function applyApprovedLeaveToAttendance(proposal) {
  if (!proposal.userId) return;
  if (proposal.type === "half-day") {
    const date = proposal.date;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) return;
    const attendanceType = ["half-day-morning", "half-day-afternoon"].includes(proposal.attendanceType)
      ? proposal.attendanceType
      : proposal.time >= "13:00" ? "half-day-afternoon" : "half-day-morning";
    proposal.attendanceType = attendanceType;
    const attendance = getAttendance();
    const records = attendance[proposal.userId] || {};
    const record = records[date] || { date };
    record.date = date;
    record.status = record.checkOut ? "completed" : "working";
    record.attendanceType = attendanceType;
    record.halfDayApproved = true;
    records[date] = record;
    attendance[proposal.userId] = records;
    saveAttendance(attendance);
    return;
  }
  if (!["leave", "unauthorized-leave", "other"].includes(proposal.type)) return;
  const startDate = proposal.dateFrom || proposal.date;
  const endDate = proposal.dateTo || proposal.date || startDate;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate || "") || !/^\d{4}-\d{2}-\d{2}$/.test(endDate || "") || endDate < startDate) return;

  const attendance = getAttendance();
  const records = attendance[proposal.userId] || {};
  const endTime = Date.parse(`${endDate}T00:00:00.000Z`);
  for (let time = Date.parse(`${startDate}T00:00:00.000Z`); time <= endTime; time += 86400000) {
    const date = new Date(time).toISOString().slice(0, 10);
    const record = records[date] || { date };
    record.date = date;
    record.status = proposal.type;
    if (proposal.type === "other" && proposal.subject) record.otherSubject = proposal.subject;
    else delete record.otherSubject;
    delete record.checkIn;
    delete record.checkOut;
    delete record.workMode;
    delete record.attendanceType;
    delete record.onlineProof;
    delete record.late;
    delete record.lateMinutes;
    delete record.halfDayApproved;
    records[date] = record;
  }
  attendance[proposal.userId] = records;
  saveAttendance(attendance);
}

function getLocalDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: applicationTimeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function getLocalMinutes(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: applicationTimeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return Number(values.hour) * 60 + Number(values.minute);
}

function getAttendanceUserKey(user) {
  return user.id || user.email;
}

function serveAttendance(req, res) {
  const currentUser = getCurrentUser(req);
  if (!currentUser) return send(res, 401, "Unauthorized");
  const requestUrl = new URL(req.url, `http://${req.headers.host}`);
  const month = /^\d{4}-\d{2}$/.test(requestUrl.searchParams.get("month") || "") ? requestUrl.searchParams.get("month") : getLocalDateKey().slice(0, 7);
  const records = getAttendance()[getAttendanceUserKey(currentUser)] || {};
  sendJson(res, 200, { month, records });
}

// Đề xuất: đọc file một lần, dùng lại tới khi file đổi (json-file-cache.js).
const proposalsStore = createJsonFileCache(proposalsPath, { prepare: prepareProposals, missing: [] });

// Bản sao riêng: được sửa rồi lưu bằng saveProposals.
function getProposals() {
  try {
    return proposalsStore.get();
  } catch (error) {
    console.error(error);
    return [];
  }
}

// Bản dùng chung, CHỈ ĐỌC: cho danh sách, chuông, số "Mới" — không sao chép cả file mỗi yêu cầu.
function peekProposals() {
  try {
    return proposalsStore.peek();
  } catch (error) {
    console.error(error);
    return [];
  }
}

// Chuẩn hoá khi file vừa được đọc: chuyển tệp đính kèm cũ ra ngoài, bổ sung vai trò người duyệt.
function prepareProposals(data) {
  {
    if (!Array.isArray(data)) return [];
    let migrated = false;
    const light = data.map((item) => {
      const result = attachments.externalize(item);
      migrated ||= result.changed;
      // Older decisions did not record the approver's role; the document stamp (HCNS or management) needs it.
      const approver = result.proposal.reviewedBy && !result.proposal.reviewedByRole ? users.get(String(result.proposal.reviewedBy)) : null;
      if (approver?.role) {
        result.proposal.reviewedByRole = approver.role;
        migrated = true;
      }
      return result.proposal;
    });
    if (migrated) fs.writeFileSync(proposalsPath, JSON.stringify(light, null, 2));
    return light;
  }
}

const signatureVersions = new WeakMap();
function proposalSignatureUrl(proposal) {
  let version = signatureVersions.get(proposal);
  if (!version) {
    version = crypto.createHash("sha256").update(proposal.signatureData).digest("hex").slice(0, 12);
    signatureVersions.set(proposal, version);
  }
  return `/api/proposals/${encodeURIComponent(proposal.id)}/signature?v=${version}`;
}

function canOpenProposalFiles(currentUser, proposal) {
  return proposal.userId === getAttendanceUserKey(currentUser) || isManagementUser(currentUser)
    || (currentUser.role === "accountant" && (canViewPaymentProposal(currentUser, proposal) || isAccountingTeamProposal(proposal)));
}

function serveProposalSignature(req, res) {
  const currentUser = getCurrentUser(req);
  if (!currentUser || currentUser.status !== "active") return send(res, 403, "Forbidden");
  const match = /^\/api\/proposals\/([^/]+)\/signature$/.exec(new URL(req.url, "http://localhost").pathname);
  const proposal = match && peekProposals().find((item) => item.id === decodeURIComponent(match[1]));
  if (!proposal) return send(res, 404, "Không tìm thấy đề xuất.");
  if (!canOpenProposalFiles(currentUser, proposal)) return send(res, 403, "Forbidden");
  const parsed = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(proposal.signatureData || "");
  if (!parsed) return send(res, 404, "Không có chữ ký.");
  const body = Buffer.from(parsed[1], "base64");
  // Đường dẫn có ?v= theo nội dung chữ ký nên trình duyệt được giữ lâu.
  res.writeHead(200, { "Content-Type": "image/png", "Content-Length": body.length, "Cache-Control": "private, max-age=2592000, immutable", "X-Content-Type-Options": "nosniff" });
  res.end(body);
}

async function serveProposalAttachment(req, res) {
  const currentUser = getCurrentUser(req);
  if (!currentUser || currentUser.status !== "active") return send(res, 403, "Forbidden");
  const match = /^\/api\/proposals\/([^/]+)\/attachment\/(payment|late|evidence)/.exec(new URL(req.url, "http://localhost").pathname);
  const proposal = match && peekProposals().find((item) => item.id === decodeURIComponent(match[1]));
  if (!proposal) return send(res, 404, "Không tìm thấy đề xuất.");
  if (proposal.userId !== getAttendanceUserKey(currentUser) && !isManagementUser(currentUser) && !(currentUser.role === "accountant" && (canViewPaymentProposal(currentUser, proposal) || isAccountingTeamProposal(proposal)))) return send(res, 403, "Forbidden");
  const dataUrl = attachments.read(proposal.id, match[2]);
  const parsed = /^data:([^;,]*)(?:;[^,]*)?;base64,(.*)$/s.exec(dataUrl);
  if (!parsed) return send(res, 404, "Không có tệp đính kèm.");
  const body = Buffer.from(parsed[2], "base64");
  const isImage = /^image\/(jpeg|png|gif|webp)$/.test(parsed[1]);
  const inline = isImage || parsed[1] === "application/pdf";
  const fileName = String((match[2] === "payment" ? proposal.paymentFileName : match[2] === "evidence" ? proposal.evidenceFileName : "") || "");
  const disposition = `${inline ? "inline" : "attachment"}${fileName ? `; filename="${fileName.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "")}"; filename*=UTF-8''${encodeURIComponent(fileName)}` : ""}`;
  res.writeHead(200, {
    "Content-Type": inline ? parsed[1] : "application/octet-stream",
    "Content-Length": body.length,
    "Content-Disposition": disposition,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(body);
}

function getPaymentFlow(proposal) {
  if (proposal.paymentFlow === "accountant" || proposal.paymentFlow === "ceo") return proposal.paymentFlow;
  const proposer = users.get(String(proposal.userId || ""));
  return proposer?.role === "accountant" ? "accountant" : "ceo";
}

function getPaymentStage(proposal) {
  return proposal.paymentStage || (getPaymentFlow(proposal) === "accountant" ? "accounting" : "management");
}

// Personnel proposals (leave, late, early leave…) sent by the accounting staff ("Kế toán", role bookkeeper).
function isAccountingTeamProposal(proposal) {
  return proposal.type !== "payment" && users.get(String(proposal.userId || ""))?.role === "bookkeeper";
}

const isChiefAccountant = (user) => user?.role === "accountant" && user.status === "active";

// The chief accountant reviews the accounting staff's personnel proposals; with no chief accountant they stay with Admin/CEO.
function needsChiefAccountantReview(proposal) {
  return proposal.status === "pending" && isAccountingTeamProposal(proposal) && [...users.values()].some(isChiefAccountant);
}

const isTopManagement = (user) => user?.role === "admin" || user?.role === "ceo";
const isActiveHr = (user) => user?.role === "hr" && user.status === "active";

// Personnel proposals (everything but payments) go to HCNS first; HCNS approves, rejects or forwards them to the CEO.
// Proposals HCNS sends themselves, and every proposal while there is no active HCNS account, go straight to Admin/CEO.
function needsHrReview(proposal) {
  if (proposal.status !== "pending" || proposal.type === "payment" || proposal.reviewStage === "ceo") return false;
  if (needsChiefAccountantReview(proposal)) return false;
  if (users.get(String(proposal.userId || ""))?.role === "hr") return false;
  return [...users.values()].some(isActiveHr);
}

function needsManagementReview(proposal) {
  if (proposal.status !== "pending") return false;
  if (needsChiefAccountantReview(proposal)) return false;
  if (needsHrReview(proposal)) return false;
  return proposal.type !== "payment" || (getPaymentFlow(proposal) === "ceo" && getPaymentStage(proposal) === "management");
}

function needsAccountingReview(proposal) {
  return proposal.type === "payment" && proposal.status === "pending" && getPaymentStage(proposal) === "accounting";
}

// Whose review queue (and notifications) a pending proposal belongs to right now.
function isProposalReviewer(user, proposal) {
  if (needsAccountingReview(proposal) || needsChiefAccountantReview(proposal)) return user?.role === "accountant";
  if (needsHrReview(proposal)) return user?.role === "hr";
  if (needsManagementReview(proposal)) return isTopManagement(user);
  return false;
}

// Who may approve or reject a pending proposal. Admin/CEO may decide any personnel proposal, even one still waiting for HCNS
// (they are only notified once HCNS forwards it); HCNS only the ones waiting for HCNS.
function canDecideProposal(user, proposal) {
  if (!user || user.status !== "active" || proposal.status !== "pending") return false;
  if (proposal.type === "payment") return isTopManagement(user) && getPaymentFlow(proposal) === "ceo" && getPaymentStage(proposal) === "management";
  if (isTopManagement(user)) return true;
  if (user.role === "accountant") return isAccountingTeamProposal(proposal);
  return user.role === "hr" && needsHrReview(proposal);
}

const canForwardProposalToCeo = (user, proposal) => user?.status === "active" && user.role === "hr" && needsHrReview(proposal);

function canViewPaymentProposal(user, proposal) {
  if (proposal.type !== "payment") return false;
  if (isManagementUser(user)) return getPaymentFlow(proposal) === "ceo";
  return user.role === "accountant" && (getPaymentStage(proposal) === "accounting" || getPaymentStage(proposal) === "completed" || getPaymentFlow(proposal) === "accountant");
}

// The payment and accounting-team reports belong to Admin/CEO and the chief accountant; HCNS does not see them.
function canViewAccountingReports(user) {
  return (isManagementUser(user) && user.role !== "hr") || user?.role === "accountant";
}

function getReportNotificationReports(currentUser, proposals = peekProposals(), attendance = peekAttendance()) {
  const reports = {};
  if (isManagementUser(currentUser)) {
    Object.assign(reports, attendanceReportItems([...users.values()].filter((user) => user.status === "active"), attendance, proposals));
    // Same list the personnel report page shows (plans still collecting member choices are not shown there).
    reports.personnel = proposalReportItems(proposals.filter((proposal) => proposal.type !== "payment" && proposal.status !== "collecting"));
  }
  if (canViewAccountingReports(currentUser)) {
    reports.payment = proposalReportItems(proposals.filter((proposal) => canViewPaymentProposal(currentUser, proposal)));
    reports["accounting-team"] = proposalReportItems(proposals.filter(isAccountingTeamProposal));
  }
  return reports;
}

function serveReportNotifications(req, res) {
  const currentUser = getCurrentUser(req);
  if (!currentUser || currentUser.status !== "active" || (!isManagementUser(currentUser) && currentUser.role !== "accountant")) return send(res, 403, "Forbidden");
  sendJson(res, 200, { accountId: getAttendanceUserKey(currentUser), reports: getReportNotificationReports(currentUser) });
}

async function serveProposalDocument(req, res) {
  const currentUser = getCurrentUser(req);
  if (!currentUser || currentUser.status !== "active") return send(res, 403, "Forbidden");
  const url = new URL(req.url, `http://${req.headers.host}`);
  const id = decodeURIComponent(url.pathname.slice("/api/proposals/".length, -"/document".length));
  const proposal = getProposals().find((item) => item.id === id);
  if (!proposal) return send(res, 404, "Không tìm thấy đề xuất.");
  if (proposal.userId !== getAttendanceUserKey(currentUser) && !isManagementUser(currentUser) && !(currentUser.role === "accountant" && (canViewPaymentProposal(currentUser, proposal) || isAccountingTeamProposal(proposal)))) return send(res, 403, "Forbidden");
  if (!["late", "early-leave", "half-day", "leave", "unauthorized-leave", "other", "schedule-change", "payment"].includes(proposal.type)) return send(res, 400, "Loại đề xuất này chưa hỗ trợ tải đơn.");
  const saved = { ...proposal, userName: proposal.userName || users.get(proposal.userId)?.name || "Nhân viên" };
  const format = url.searchParams.get("format");
  if (format === "html") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
    return res.end(proposalDocument.render(proposalDocument.fromProposal({ ...saved, approvalConfirmationData: getApprovalConfirmation(saved) }), { name: saved.userName }));
  }
  if (format !== "pdf") return send(res, 400, "Định dạng đơn không hợp lệ.");
  const pdf = await createProposalPdf(saved);
  const filename = `don-${proposal.type}-${proposal.date || "de-xuat"}-${String(proposal.id).replace(/[^a-zA-Z0-9-]/g, "").slice(0, 40)}.pdf`;
  res.writeHead(200, { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "no-store", "Content-Length": pdf.length });
  res.end(pdf);
}

// Admin/CEO/HCNS mark a working-time plan as seen (or unseen again); each viewer keeps their own mark.
async function markProposalSeen(req, res) {
  const currentUser = getCurrentUser(req);
  if (!currentUser || currentUser.status !== "active" || !isManagementUser(currentUser)) return send(res, 403, "Forbidden");
  let body = "";
  for await (const chunk of req) body += chunk;
  let payload;
  try { payload = JSON.parse(body || "{}"); } catch { return send(res, 400, "Dữ liệu không hợp lệ."); }
  const proposals = getProposals();
  const proposal = proposals.find((item) => item.id === String(payload.id || ""));
  if (!proposal) return send(res, 404, "Không tìm thấy kế hoạch.");
  if (proposal.type !== "schedule-change") return send(res, 400, "Chỉ đánh dấu đã xem cho kế hoạch thay đổi giờ làm.");
  const viewerKey = getAttendanceUserKey(currentUser);
  const seenBy = { ...(proposal.seenBy || {}) };
  if (payload.seen === false) delete seenBy[viewerKey];
  else seenBy[viewerKey] = { name: currentUser.name || currentUser.email, at: new Date().toISOString() };
  proposal.seenBy = seenBy;
  saveProposals(proposals);
  sendJson(res, 200, { proposal: { id: proposal.id, seenBy, viewerSeen: Boolean(seenBy[viewerKey]) } });
}

// A plan member picks the one day of the plan's week (the plan date and the 6 days after) they leave early
// or come in late, and the time. Picking is open from when the plan is sent until the end of the plan date
// (Vietnam time). The choice is final: it cannot be changed once saved.
const planWeekDays = 7;
function planWeekEnd(date) {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + planWeekDays - 1);
  return day.toISOString().slice(0, 10);
}

function planAssignmentOf(proposal, user) {
  const member = proposal.plan.members.find((item) => item.id === user.id);
  return {
    id: proposal.id,
    subject: proposal.subject || "",
    proposerName: proposal.userName || "",
    department: proposal.plan.department,
    date: proposal.date,
    weekEnd: planWeekEnd(proposal.date),
    choiceDeadline: proposal.date,
    choiceOpen: isPlanChoiceOpen(proposal),
    timeFrom: proposal.plan.timeFrom,
    timeTo: proposal.plan.timeTo,
    location: proposal.plan.location,
    workStart: proposal.plan.workStart || "08:30",
    workEnd: proposal.plan.workEnd || "17:30",
    choice: member.adjustment ? { adjustment: member.adjustment, date: member.date, time: member.time, chosenAt: member.chosenAt || null, swappedWith: member.swappedWith || "" } : null,
    // Everyone in the plan and what they picked, so members can see who leaves early / comes late on which day.
    // index names a member for a swap request; canSwap says whether the viewer may ask to trade days with them.
    members: proposal.plan.members.map((item, index) => ({
      index,
      name: item.name,
      self: item.id === user.id,
      adjustment: item.adjustment || "",
      date: item.date || "",
      time: item.time || "",
      canSwap: item.id !== user.id && planDayOpen(member) && planDayOpen(item) && !samePlanChoice(planChoiceOf(member), planChoiceOf(item)),
    })),
    swaps: planSwapsOf(proposal, user),
  };
}

// Two members of a plan may trade their saved picks when both agree: one asks, the other accepts or declines.
// The whole pick (về sớm/đi trễ, day and time) changes hands. Trading stays open while the plan is collecting
// or reported, and only while neither of the two days has passed.
const planChoiceOf = (member) => ({ adjustment: member.adjustment || "", date: member.date || "", time: member.time || "" });
const samePlanChoice = (first, second) => first.adjustment === second.adjustment && first.date === second.date && first.time === second.time;
const planDayOpen = (member) => Boolean(member?.adjustment) && member.date >= getLocalDateKey();
const planSwapDeclinedShownDays = 3;

function livePlanSwaps(proposal) {
  const today = getLocalDateKey();
  return (proposal.plan.swapRequests || []).filter((request) => request.status === "pending" && request.fromChoice.date >= today && request.toChoice.date >= today);
}

function planSwapsOf(proposal, user) {
  const members = proposal.plan.members;
  const nameOf = (id) => members.find((item) => item.id === id)?.name || "";
  const incoming = livePlanSwaps(proposal)
    .filter((request) => request.toId === user.id)
    .map((request) => ({ id: request.id, fromIndex: members.findIndex((item) => item.id === request.fromId), fromName: nameOf(request.fromId), give: request.toChoice, receive: request.fromChoice, createdAt: request.createdAt }));
  const latest = (proposal.plan.swapRequests || []).filter((request) => request.fromId === user.id).at(-1);
  let outgoing = null;
  if (latest && livePlanSwaps(proposal).includes(latest)) {
    outgoing = { id: latest.id, status: "pending", toIndex: members.findIndex((item) => item.id === latest.toId), toName: nameOf(latest.toId) };
  } else if (latest?.status === "declined" && Date.now() - Date.parse(latest.respondedAt) < planSwapDeclinedShownDays * 86400000) {
    outgoing = { id: latest.id, status: "declined", toIndex: members.findIndex((item) => item.id === latest.toId), toName: nameOf(latest.toId) };
  }
  return { incoming, outgoing };
}

const isPlanChoiceOpen = (proposal) => getLocalDateKey() <= proposal.date;
const isPlanMember = (proposal, user) => proposal.type === "schedule-change" && ["collecting", "submitted"].includes(proposal.status)
  && Array.isArray(proposal.plan?.members) && proposal.plan.members.some((member) => member.id === user.id);

// A new plan waits ("collecting") while its members pick their days. It goes to Admin/CEO/HCNS ("submitted")
// once every member has picked, or when the picking deadline (end of the plan date) has passed.
function submitPlanIfReady(proposal) {
  if (proposal.type !== "schedule-change" || proposal.status !== "collecting") return false;
  const everyonePicked = proposal.plan.members.every((member) => member.adjustment);
  if (!everyonePicked && isPlanChoiceOpen(proposal)) return false;
  proposal.status = "submitted";
  proposal.submittedAt = new Date().toISOString();
  proposal.updatedAt = proposal.submittedAt;
  return true;
}

function announceSubmittedPlan(proposal) {
  publishProposalEvent(proposal);
  sendProposalCreatedPush(proposal).catch((error) => console.error("Plan-submitted push failed:", error.code || "unknown"));
  sendZaloPlanToGroup(proposal).catch(() => {});
}

// Posts a submitted weekly work plan, with its document image, to the ZALO_PLAN_GROUP_ID group.
async function sendZaloPlanToGroup(proposal) {
  const plan = proposal.plan || {};
  const date = /^\d{4}-\d{2}-\d{2}$/.test(proposal.date || "") ? proposal.date.split("-").reverse().join("/") : proposal.date || "";
  const text = [
    `Kế hoạch làm việc theo tuần mới từ ${proposal.userName || "nhân viên"}${proposal.subject ? `: ${proposal.subject}` : ""}.`,
    date && `Ngày: ${date}${plan.timeFrom && plan.timeTo ? ` (${plan.timeFrom} - ${plan.timeTo})` : ""}`,
    plan.location && `Địa điểm: ${plan.location}`,
    Array.isArray(plan.members) && plan.members.length && `Nhân sự tham gia: ${plan.members.length} người`,
    `Xem trên Gusa: ${getProposalReviewUrl(proposal)}`,
  ].filter(Boolean).join("\n");
  try {
    if (await zaloClient.sendGroupMessage(text, { kind: "plan" })) await sendZaloProposalImages(proposal, { kind: "plan" });
  } catch (error) {
    console.error("Zalo weekly-plan group notification failed:", error.message);
  }
}

function submitExpiredPlans() {
  // Chạy kèm nhiều yêu cầu: chỉ sao chép dữ liệu khi thật sự có kế hoạch đang chờ thành viên chọn.
  if (!peekProposals().some((proposal) => proposal.type === "schedule-change" && proposal.status === "collecting")) return;
  const proposals = getProposals();
  const submitted = proposals.filter(submitPlanIfReady);
  if (!submitted.length) return;
  saveProposals(proposals);
  submitted.forEach(announceSubmittedPlan);
}

function servePlanAssignments(req, res) {
  const currentUser = getCurrentUser(req);
  if (!currentUser || currentUser.status !== "active") return send(res, 403, "Forbidden");
  const assignments = getProposals().filter((proposal) => isPlanMember(proposal, currentUser)).map((proposal) => planAssignmentOf(proposal, currentUser));
  sendJson(res, 200, { assignments });
}

async function choosePlanAdjustment(req, res, proposalId) {
  const currentUser = getCurrentUser(req);
  if (!currentUser || currentUser.status !== "active") return send(res, 403, "Forbidden");
  let body = "";
  for await (const chunk of req) body += chunk;
  let payload;
  try { payload = JSON.parse(body || "{}"); } catch { return send(res, 400, "Dữ liệu không hợp lệ."); }
  const proposals = getProposals();
  const proposal = proposals.find((item) => item.id === proposalId);
  if (!proposal || !isPlanMember(proposal, currentUser)) return send(res, 404, "Bạn không có trong kế hoạch này.");
  const member = proposal.plan.members.find((item) => item.id === currentUser.id);
  if (member.adjustment) return send(res, 409, "Bạn đã chọn ngày cho kế hoạch này, không thể đổi.");
  if (!isPlanChoiceOpen(proposal)) return send(res, 409, `Đã hết hạn chọn (hạn chót hết ngày ${proposal.date.split("-").reverse().join("/")}).`);
  const adjustment = String(payload.adjustment || "");
  const date = String(payload.date || "");
  const time = String(payload.time || "");
  const workStart = proposal.plan.workStart || "08:30";
  const workEnd = proposal.plan.workEnd || "17:30";
  const weekEnd = planWeekEnd(proposal.date);
  const dayText = (value) => value.split("-").reverse().join("/");
  if (!["early-leave", "late"].includes(adjustment)) return send(res, 400, "Vui lòng chọn về sớm hoặc đi trễ.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < proposal.date || date > weekEnd) return send(res, 400, `Vui lòng chọn ngày từ ${dayText(proposal.date)} đến ${dayText(weekEnd)}.`);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time) || time <= workStart || time >= workEnd) return send(res, 400, `Vui lòng chọn giờ trong khoảng ${workStart}–${workEnd}.`);
  Object.assign(member, { adjustment, date, time, chosenAt: new Date().toISOString() });
  proposal.updatedAt = member.chosenAt;
  const submitted = submitPlanIfReady(proposal);
  saveProposals(proposals);
  if (submitted) announceSubmittedPlan(proposal);
  else publishProposalEvent(proposal);
  sendJson(res, 200, { assignment: planAssignmentOf(proposal, currentUser) });
}

async function handlePlanSwap(req, res, proposalId) {
  const currentUser = getCurrentUser(req);
  if (!currentUser || currentUser.status !== "active") return send(res, 403, "Forbidden");
  let body = "";
  for await (const chunk of req) body += chunk;
  let payload;
  try { payload = JSON.parse(body || "{}"); } catch { return send(res, 400, "Dữ liệu không hợp lệ."); }
  const proposals = getProposals();
  const proposal = proposals.find((item) => item.id === proposalId);
  if (!proposal || !isPlanMember(proposal, currentUser)) return send(res, 404, "Bạn không có trong kế hoạch này.");
  const members = proposal.plan.members;
  const me = members.find((item) => item.id === currentUser.id);
  const requests = proposal.plan.swapRequests || (proposal.plan.swapRequests = []);
  const now = new Date().toISOString();
  const save = () => {
    proposal.updatedAt = now;
    saveProposals(proposals);
    publishProposalEvent(proposal);
  };
  const action = String(payload.action || "");
  if (action === "request") {
    const index = Number(payload.member);
    const other = Number.isInteger(index) ? members[index] : null;
    if (!other || other.id === me.id) return send(res, 400, "Vui lòng chọn người muốn đổi lịch.");
    if (!me.adjustment) return send(res, 409, "Bạn cần chọn ngày của mình trước khi đổi.");
    if (!other.adjustment) return send(res, 409, `${other.name} chưa chọn ngày.`);
    if (!planDayOpen(me) || !planDayOpen(other)) return send(res, 409, "Không thể đổi lịch của ngày đã qua.");
    if (samePlanChoice(planChoiceOf(me), planChoiceOf(other))) return send(res, 409, "Hai lịch giống nhau, không cần đổi.");
    const live = livePlanSwaps(proposal);
    if (live.some((request) => request.fromId === me.id)) return send(res, 409, "Bạn đang có một yêu cầu đổi lịch chờ trả lời. Hãy hủy yêu cầu đó trước.");
    if (live.some((request) => request.fromId === other.id && request.toId === me.id)) return send(res, 409, `${other.name} đã gửi yêu cầu đổi lịch với bạn, hãy trả lời yêu cầu đó.`);
    requests.push({ id: crypto.randomUUID(), fromId: me.id, toId: other.id, fromChoice: planChoiceOf(me), toChoice: planChoiceOf(other), status: "pending", createdAt: now });
    save();
    return sendJson(res, 200, { assignment: planAssignmentOf(proposal, currentUser) });
  }
  if (!["accept", "decline", "cancel"].includes(action)) return send(res, 400, "Thao tác không hợp lệ.");
  const request = requests.find((item) => item.id === String(payload.request || ""));
  if (!request || !livePlanSwaps(proposal).includes(request)) return send(res, 409, "Yêu cầu đổi lịch không còn hiệu lực.");
  if (action === "cancel") {
    if (request.fromId !== me.id) return send(res, 403, "Chỉ người gửi mới hủy được yêu cầu này.");
    Object.assign(request, { status: "canceled", respondedAt: now });
    save();
    return sendJson(res, 200, { assignment: planAssignmentOf(proposal, currentUser) });
  }
  if (request.toId !== me.id) return send(res, 403, "Yêu cầu này không gửi cho bạn.");
  if (action === "decline") {
    Object.assign(request, { status: "declined", respondedAt: now });
    save();
    return sendJson(res, 200, { assignment: planAssignmentOf(proposal, currentUser) });
  }
  const from = members.find((item) => item.id === request.fromId);
  if (!from || !samePlanChoice(planChoiceOf(from), request.fromChoice) || !samePlanChoice(planChoiceOf(me), request.toChoice)) {
    Object.assign(request, { status: "canceled", respondedAt: now });
    save();
    return send(res, 409, "Lịch của một trong hai người đã thay đổi nên yêu cầu đổi đã bị hủy.");
  }
  Object.assign(from, request.toChoice, { swappedWith: me.name, swappedAt: now });
  Object.assign(me, request.fromChoice, { swappedWith: from.name, swappedAt: now });
  Object.assign(request, { status: "accepted", respondedAt: now });
  // Other open requests that involve either of the two no longer match their days.
  livePlanSwaps(proposal)
    .filter((item) => [item.fromId, item.toId].some((id) => id === from.id || id === me.id))
    .forEach((item) => Object.assign(item, { status: "canceled", respondedAt: now }));
  save();
  sendJson(res, 200, { assignment: planAssignmentOf(proposal, currentUser) });
}

function serveProposals(req, res) {
  const currentUser = getCurrentUser(req);
  if (!currentUser || currentUser.status !== "active") return send(res, 403, "Forbidden");
  submitExpiredPlans();
  const requestUrl = new URL(req.url, `http://${req.headers.host}`);
  const scope = requestUrl.searchParams.get("scope");
  const canViewPaymentReport = canViewAccountingReports(currentUser);
  const proposals = scope === "all"
    ? isManagementUser(currentUser) ? peekProposals().filter((proposal) => proposal.status !== "collecting" && (currentUser.role !== "hr" || proposal.type !== "payment")) : null
    : scope === "accounting-team"
      ? canViewAccountingReports(currentUser) ? peekProposals().filter(isAccountingTeamProposal) : null
    : scope === "payment-report"
      ? canViewPaymentReport
        ? peekProposals().filter((proposal) => canViewPaymentProposal(currentUser, proposal))
        : null
      : scope === "review-queue"
        ? isManagementUser(currentUser) || currentUser.role === "accountant"
          ? peekProposals().filter((proposal) => isProposalReviewer(currentUser, proposal))
          : null
        : peekProposals().filter((proposal) => proposal.userId === getAttendanceUserKey(currentUser));
  if (!proposals) return send(res, 403, "Forbidden");
  const enrichedProposals = proposals.map((proposal) => {
    const proposer = users.get(proposal.userId);
    return {
      ...attachments.withUrls(proposal),
      // Chữ ký chiếm ~90% dung lượng một đề xuất: gửi đường dẫn, trình duyệt chỉ tải khi hiện ảnh.
      ...(proposal.signatureData ? { signatureData: undefined, signatureUrl: proposalSignatureUrl(proposal) } : {}),
      ...(proposal.type === "payment" ? { paymentFlow: getPaymentFlow(proposal), paymentStage: getPaymentStage(proposal) } : {}),
      userName: proposal.userName || proposer?.name || proposer?.email || "Nhân viên",
      userEmail: proposal.userEmail || proposer?.email || "",
      userPicture: proposal.userPicture || proposer?.picture || "",
      awaitingHr: needsHrReview(proposal),
      viewerCanDecide: canDecideProposal(currentUser, proposal),
      viewerCanForward: canForwardProposalToCeo(currentUser, proposal),
      viewerSeen: Boolean(proposal.seenBy?.[getAttendanceUserKey(currentUser)]),
    };
  });
  sendJson(res, 200, {
    proposals: enrichedProposals,
    canReview: isManagementUser(currentUser) || currentUser.role === "accountant",
    viewerRole: currentUser.role,
    ...(["all", "payment-report", "accounting-team"].includes(scope) ? {
      reportNotificationSnapshot: {
        accountId: getAttendanceUserKey(currentUser),
        reportKey: scope === "payment-report" ? "payment" : scope === "accounting-team" ? "accounting-team" : "personnel",
        items: proposalReportItems(proposals.filter((proposal) => scope !== "all" || proposal.type !== "payment")),
      },
    } : {}),
  });
}

function serveProposalEvents(req, res) {
  const currentUser = getCurrentUser(req);
  if (!currentUser || currentUser.status !== "active") return send(res, 401, "Unauthorized");
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
  res.write("event: connected\ndata: {}\n\n");
  const client = { response: res, userId: getAttendanceUserKey(currentUser), role: currentUser.role };
  proposalEventClients.add(client);
  req.on("close", () => proposalEventClients.delete(client));
}

// Mọi lần lưu đề xuất / chấm công đều báo cho các trang đang mở để chúng tự tải lại (thay vì hỏi server mỗi vài giây).
// Chỉ là tín hiệu, không kèm dữ liệu: trang tải lại qua API như thường nên vẫn được kiểm quyền.
const pendingDataChanges = new Set();
let dataChangeTimer = null;
function announceDataChange(kind) {
  pendingDataChanges.add(kind);
  if (dataChangeTimer) return;
  dataChangeTimer = setTimeout(() => {
    const kinds = [...pendingDataChanges];
    pendingDataChanges.clear();
    dataChangeTimer = null;
    proposalEventClients.forEach((client) => {
      // Chấm công chỉ có trang của Admin/CEO/HCNS cần theo dõi.
      const visible = kinds.filter((changed) => changed !== "attendance" || isManagementUser({ role: client.role }));
      if (visible.length) client.response.write(`event: data-changed\ndata: ${JSON.stringify({ kinds: visible })}\n\n`);
    });
  }, 300);
}

function saveProposals(proposals) {
  proposalsStore.write(proposals);
  announceDataChange("proposals");
}

function saveAttendance(attendance) {
  attendanceStore.write(attendance);
  announceDataChange("attendance");
}

// Giữ kết nối trực tiếp không bị proxy cắt vì im lặng quá lâu.
setInterval(() => proposalEventClients.forEach((client) => client.response.write(": ping\n\n")), 25000).unref();

function publishProposalEvent(proposal) {
  const payload = `event: proposal\ndata: ${JSON.stringify(proposal)}\n\n`;
  proposalEventClients.forEach((client) => {
    // Working-time plans are reports: Admin/CEO/HCNS hear about them without having to decide.
    if (isProposalReviewer({ role: client.role }, proposal) || (proposal.status === "submitted" && isManagementUser({ role: client.role }))) client.response.write(payload);
  });
}

function publishProposalStatusEvent(proposal, notificationKind = "proposal-status") {
  const isAccountingConfirmation = proposal.type === "payment" && getPaymentFlow(proposal) === "ceo" && getPaymentStage(proposal) === "completed";
  proposalEventClients.forEach((client) => {
    if (isAccountingConfirmation && isManagementUser({ role: client.role })) {
      client.response.write(`event: proposal-status\ndata: ${JSON.stringify({ id: proposal.id, status: proposal.status, type: proposal.type, paymentFlow: getPaymentFlow(proposal), paymentStage: getPaymentStage(proposal), notificationKind: "payment-accounting-confirmed" })}\n\n`);
    } else if (client.userId === proposal.userId) {
      client.response.write(`event: proposal-status\ndata: ${JSON.stringify({ id: proposal.id, status: proposal.status, type: proposal.type, paymentFlow: getPaymentFlow(proposal), paymentStage: getPaymentStage(proposal), notificationKind, rejectionReason: proposal.rejectionReason || "" })}\n\n`);
    }
  });
}

function getPushDevices() {
  try {
    const devices = JSON.parse(fs.readFileSync(pushDevicesPath, "utf8"));
    return Array.isArray(devices) ? devices : [];
  } catch (error) {
    if (error.code !== "ENOENT") console.error(error);
    return [];
  }
}

function savePushDevices(devices) {
  fs.writeFileSync(pushDevicesPath, JSON.stringify(devices, null, 2));
}

function getFirebaseWebConfig() {
  const firebase = {
    apiKey: process.env.FIREBASE_WEB_API_KEY || "",
    authDomain: process.env.FIREBASE_WEB_AUTH_DOMAIN || "",
    projectId: process.env.FIREBASE_PROJECT_ID || "",
    storageBucket: process.env.FIREBASE_STORAGE_BUCKET || "",
    messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID || "",
    appId: process.env.FIREBASE_WEB_APP_ID || "",
  };
  const enabled = Object.values(firebase).every(Boolean)
    && Boolean(process.env.FIREBASE_WEB_VAPID_KEY)
    && Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
  return { enabled, firebase, vapidKey: enabled ? process.env.FIREBASE_WEB_VAPID_KEY : "" };
}

function serveFirebaseWebConfig(req, res) {
  sendJson(res, 200, getFirebaseWebConfig());
}

async function registerPushDevice(req, res) {
  const currentUser = getCurrentUser(req);
  if (!currentUser || currentUser.status !== "active") {
    console.warn("Push device registration rejected: no active session.");
    return send(res, 401, "Unauthorized");
  }
  let body = "";
  for await (const chunk of req) body += chunk;
  const payload = JSON.parse(body || "{}");
  const token = String(payload.token || "").trim();
  const platform = String(payload.platform || "");
  if (!token || token.length > 4096 || !["android", "ios", "web"].includes(platform)) return send(res, 400, "Thông tin thiết bị không hợp lệ.");
  if (platform === "web" && !getFirebaseWebConfig().enabled) return send(res, 503, "Thông báo web chưa được cấu hình trên máy chủ.");
  const devices = getPushDevices().filter((device) => device.token !== token);
  devices.push({ token, platform, userId: getAttendanceUserKey(currentUser), updatedAt: new Date().toISOString() });
  savePushDevices(devices);
  console.log(`Push device registered for ${platform}; total devices: ${devices.length}.`);
  sendJson(res, 201, { registered: true });
}

async function unregisterPushDevice(req, res) {
  const currentUser = getCurrentUser(req);
  if (!currentUser || currentUser.status !== "active") return send(res, 401, "Unauthorized");
  let body = "";
  for await (const chunk of req) body += chunk;
  const token = String(JSON.parse(body || "{}").token || "").trim();
  if (!token) return send(res, 400, "Thiếu token thiết bị.");
  const userId = getAttendanceUserKey(currentUser);
  savePushDevices(getPushDevices().filter((device) => device.token !== token || device.userId !== userId));
  sendJson(res, 200, { removed: true });
}

function getFirebaseApp() {
  const serviceAccountValue = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!serviceAccountValue) return null;
  let serviceAccount;
  try {
    serviceAccount = JSON.parse(serviceAccountValue);
  } catch (error) {
    console.error("FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON:", error.message);
    return null;
  }
  const firebaseApp = getApps().find((app) => app.name === "gusa-push") || initializeApp({
    credential: cert(serviceAccount),
  }, "gusa-push");
  return firebaseApp;
}

function getFirebaseMessaging() {
  const firebaseApp = getFirebaseApp();
  return firebaseApp ? getMessaging(firebaseApp) : null;
}

function getFirebaseAuth() {
  const firebaseApp = getFirebaseApp();
  return firebaseApp ? getAuth(firebaseApp) : null;
}

async function sendProposalStatusPush(proposal, { managementApproval = false } = {}) {
  const isAccountingConfirmation = proposal.type === "payment" && getPaymentFlow(proposal) === "ceo" && getPaymentStage(proposal) === "completed";
  const isManagementApproval = managementApproval && proposal.type === "payment" && getPaymentFlow(proposal) === "ceo" && getPaymentStage(proposal) === "accounting";
  const recipientIds = new Set([proposal.userId]);
  if (isAccountingConfirmation) {
    [...users.values()].filter((user) => user.status === "active" && isManagementUser(user)).forEach((user) => recipientIds.add(getAttendanceUserKey(user)));
  }
  const devices = getPushDevices().filter((device) => recipientIds.has(device.userId));
  if (!devices.length) return;
  const messaging = getFirebaseMessaging();
  if (!messaging) {
    console.warn("Push skipped: configure FIREBASE_SERVICE_ACCOUNT_JSON on the server.");
    return;
  }
  const approved = isManagementApproval || proposal.status === "approved";
  const soundName = isAccountingConfirmation ? "proposal_payment_accounting_confirmed" : approved ? "proposal_approved" : "proposal_rejected";
  const channelId = isAccountingConfirmation ? "proposal-payment-accounting-confirmed-v1" : `proposal-${approved ? "approved" : "rejected"}`;
  const title = isAccountingConfirmation ? "Kế toán đã xác nhận đề xuất" : isManagementApproval ? "Đề xuất thanh toán đã được CEO/Admin duyệt" : approved ? "Đề xuất đã được duyệt" : "Đề xuất bị từ chối";
  const rejectionReason = proposal.status === "rejected" ? String(proposal.rejectionReason || "").trim() : "";
  const body = isAccountingConfirmation ? "Đề xuất thanh toán đã được kế toán xác nhận." : isManagementApproval ? "Đề xuất của bạn đã được CEO/Admin duyệt và chuyển đến kế toán xác nhận." : approved ? "Đề xuất của bạn đã được duyệt." : `Đề xuất của bạn đã bị từ chối.${rejectionReason ? ` Lý do: ${rejectionReason}` : ""}`;
  const url = isAccountingConfirmation || isManagementApproval ? "https://quytrinh.gusa.vn/proposal-report.html?type=payment" : "https://quytrinh.gusa.vn/proposals.html";
  const expiredTokens = new Set();
  await Promise.all(devices.map(async (device) => {
    try {
      await messaging.send({
        token: device.token,
        notification: { title, body },
        data: { type: "proposal-status", proposalId: proposal.id, status: proposal.status, notificationKind: isAccountingConfirmation ? "payment-accounting-confirmed" : isManagementApproval ? "payment-management-approved" : "proposal-status", url: isAccountingConfirmation || isManagementApproval ? "https://quytrinh.gusa.vn/proposal-report.html?type=payment" : "https://quytrinh.gusa.vn/proposals.html" },
        android: {
          priority: "high",
          notification: { channelId, sound: soundName },
        },
        apns: { headers: { "apns-priority": "10" }, payload: { aps: { sound: `${soundName}.wav` } } },
        webpush: { notification: { icon: "https://quytrinh.gusa.vn/app-icons/icon-192.png" }, fcmOptions: { link: url } },
      });
    } catch (error) {
      if (["messaging/invalid-registration-token", "messaging/registration-token-not-registered"].includes(error.code)) expiredTokens.add(device.token);
      console.error(`FCM push failed for ${device.platform}:`, error.message);
    }
  }));
  if (expiredTokens.size) savePushDevices(getPushDevices().filter((device) => !expiredTokens.has(device.token)));
}

async function sendProposalCreatedPush(proposal) {
  const reviewerIds = new Set([...users.values()]
    .filter((user) => user.status === "active" && (isProposalReviewer(user, proposal) || (proposal.status === "submitted" && isManagementUser(user))))
    .map(getAttendanceUserKey));
  const devices = getPushDevices().filter((device) => reviewerIds.has(device.userId));
  if (!devices.length) {
    console.warn("Proposal-created push skipped: no registered reviewer devices.");
    return;
  }
  const messaging = getFirebaseMessaging();
  if (!messaging) return;

  const isAccountingHandoff = proposal.type === "payment" && getPaymentFlow(proposal) === "ceo" && getPaymentStage(proposal) === "accounting";
  const isDirectAccountantProposal = proposal.type === "payment" && getPaymentFlow(proposal) === "accountant" && getPaymentStage(proposal) === "accounting";
  const isLateProposal = proposal.type === "late";
  const isEarlyLeaveProposal = proposal.type === "early-leave";
  const isHalfDayProposal = proposal.type === "half-day";
  const isLeaveProposal = proposal.type === "leave";
  const isUnauthorizedLeaveProposal = proposal.type === "unauthorized-leave";
  const flowLabel = proposal.type === "payment" ? getPaymentFlow(proposal) === "accountant" ? "thanh toán (Kế toán)" : "thanh toán (CEO)" : "nhân sự";
  const body = proposal.reviewStage === "ceo" && proposal.forwardedToCeoAt
    ? `HCNS đã chuyển đề xuất của ${proposal.userName || "Nhân viên"} đến CEO.`
    : isAccountingHandoff
    ? "Đề xuất thanh toán đã được CEO/Admin duyệt. Vui lòng xác nhận."
    : isDirectAccountantProposal
      ? `${proposal.userName || "Nhân viên"} vừa gửi đề xuất thanh toán trực tiếp đến Kế toán.`
    : proposal.type === "schedule-change"
      ? `${proposal.userName || "Nhân viên"} vừa gửi kế hoạch thay đổi giờ làm${proposal.subject ? `: ${proposal.subject}` : ""}.`
    : isLeaveProposal
      ? `${proposal.userName || "Nhân viên"} vừa gửi đề xuất nghỉ phép.`
    : isUnauthorizedLeaveProposal
      ? `${proposal.userName || "Nhân viên"} vừa gửi đơn xin nghỉ phép không lương.`
    : `${proposal.userName || "Nhân viên"} vừa gửi đề xuất ${flowLabel}.`;
  const soundName = isAccountingHandoff ? "proposal_payment_ceo_approved" : isDirectAccountantProposal ? "proposal_payment_direct_accountant" : isLateProposal ? "proposal_late_submitted" : isEarlyLeaveProposal ? "proposal_early_leave_submitted" : isHalfDayProposal ? "proposal_half_day_submitted" : isLeaveProposal ? "proposal_leave_submitted" : isUnauthorizedLeaveProposal ? "proposal_unauthorized_leave_submitted" : proposal.type === "payment" ? "proposal_new_payment" : "proposal_new_general";
  const channelId = isAccountingHandoff ? "proposal-created-payment-accounting-v1" : isDirectAccountantProposal ? "proposal-created-payment-accountant-direct-v1" : isLateProposal ? "proposal-created-late-v1" : isEarlyLeaveProposal ? "proposal-created-early-leave-v1" : isHalfDayProposal ? "proposal-created-half-day-v1" : isLeaveProposal ? "proposal-created-leave-v1" : isUnauthorizedLeaveProposal ? "proposal-created-unauthorized-leave-v1" : proposal.type === "payment" ? "proposal-created-payment-v2" : "proposal-created-general-v2";
  const url = getProposalReviewUrl(proposal);
  const expiredTokens = new Set();
  await Promise.all(devices.map(async (device) => {
    try {
      await messaging.send({
        token: device.token,
        notification: { title: "Có đề xuất mới", body },
        data: { type: "proposal-created", proposalId: proposal.id, url },
        android: { priority: "high", notification: { channelId, sound: soundName } },
        apns: { headers: { "apns-priority": "10" }, payload: { aps: { sound: isAccountingHandoff || isLateProposal || isEarlyLeaveProposal || isHalfDayProposal || isLeaveProposal || isUnauthorizedLeaveProposal ? `${soundName}.wav` : "default" } } },
        webpush: { notification: { icon: "https://quytrinh.gusa.vn/app-icons/icon-192.png" }, fcmOptions: { link: url } },
      });
    } catch (error) {
      if (["messaging/invalid-registration-token", "messaging/registration-token-not-registered"].includes(error.code)) expiredTokens.add(device.token);
      console.error(`FCM proposal-created push failed for ${device.platform}:`, error.code || "unknown");
    }
  }));
  if (expiredTokens.size) savePushDevices(getPushDevices().filter((device) => !expiredTokens.has(device.token)));
  console.log(`Proposal-created push processed for ${devices.length} reviewer devices.`);
}

const proposalTypeLabels = { late: "đi trễ", "early-leave": "về sớm", "half-day": "nghỉ nửa ngày", leave: "nghỉ phép", "unauthorized-leave": "nghỉ phép không lương", other: "khác", "schedule-change": "kế hoạch thay đổi giờ làm", payment: "thanh toán" };
// "Other" proposals carry their own name (e.g. "Đi công tác"), which reads better than the generic label.
function proposalTypeName(proposal, labels) {
  return proposal.type === "other" && proposal.subject ? proposal.subject : labels[proposal.type] || proposal.type || "";
}

// Thông báo trên chuông: việc đang chờ chính người dùng và kết quả đề xuất của họ.
// Company-wide announcements: every active user reads them, Admin/CEO post and delete them.
function getAnnouncements() {
  try {
    const saved = JSON.parse(fs.readFileSync(announcementsPath, "utf8"));
    return Array.isArray(saved) ? saved : [];
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

function saveAnnouncements(announcements) {
  fs.writeFileSync(`${announcementsPath}.tmp`, JSON.stringify(announcements, null, 2));
  fs.renameSync(`${announcementsPath}.tmp`, announcementsPath);
}

// Rich announcement bodies arrive as HTML from the editor; keep only a small, harmless set of tags and styles.
const announcementImageDirectory = () => dataPath("announcement-files");
const announcementImageTypes = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };
const announcementTags = new Set(["p", "div", "br", "span", "b", "strong", "i", "em", "u", "s", "strike", "sub", "sup", "h2", "h3", "h4", "ul", "ol", "li", "blockquote", "a", "img", "hr", "table", "thead", "tbody", "tr", "th", "td"]);
const announcementVoidTags = new Set(["br", "img", "hr"]);
const announcementStyleRules = {
  color: /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|[a-z]+)$/i,
  "background-color": /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|[a-z]+)$/i,
  "text-align": /^(left|right|center|justify|start|end)$/i,
  "font-size": /^(x{0,3}-?small|medium|x{0,3}-?large|smaller|larger|\d{1,2}(\.\d+)?(px|pt|em|rem|%))$/i,
  "font-weight": /^(bold|normal|[1-9]00)$/i,
  "font-style": /^(italic|normal)$/i,
  "text-decoration": /^[a-z\s-]+$/i,
  "text-decoration-line": /^[a-z\s-]+$/i,
  width: /^\d{1,3}(\.\d+)?%$/,
  "margin-left": /^\d{1,3}px$/,
  "padding-left": /^\d{1,3}px$/,
};

function escapeHtmlAttribute(value) {
  return String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function decodeHtmlEntities(value) {
  return String(value).replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (match, code) => {
    const named = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " }[code.toLowerCase()];
    if (named) return named;
    const number = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    return Number.isFinite(number) && number > 0 && number < 0x110000 ? String.fromCodePoint(number) : "";
  });
}

function safeAnnouncementUrl(value, { image = false } = {}) {
  const url = decodeHtmlEntities(value).replace(/[\u0000- ]+/g, "");
  if (image) return /^\/api\/announcements\/images\/[\w-]+\.(jpg|png|webp|gif)$/.test(url) || /^https:\/\/[^\s"'<>]+$/i.test(url) ? url : "";
  return /^(https?:\/\/|mailto:|tel:)[^\s"'<>]+$/i.test(url) || /^\/[^/\s"'<>][^\s"'<>]*$/.test(url) || /^#[\w-]+$/.test(url) ? url : "";
}

function sanitizeAnnouncementHtml(html) {
  const source = String(html || "").replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style|iframe|object|embed|noscript|template|svg|math|title|textarea)\b[\s\S]*?<\/\1\s*>/gi, "");
  const open = [];
  let output = "";
  for (const token of source.split(/(<[^>]*>)/)) {
    if (!token) continue;
    if (!token.startsWith("<") || !token.endsWith(">")) {
      output += token.replace(/</g, "&lt;").replace(/>/g, "&gt;");
      continue;
    }
    const match = /^<\s*(\/)?\s*([a-z][a-z0-9]*)\b([\s\S]*?)\/?\s*>$/i.exec(token);
    if (!match) continue;
    const closing = Boolean(match[1]);
    const tag = match[2].toLowerCase() === "strike" ? "s" : match[2].toLowerCase();
    if (!announcementTags.has(tag)) continue;
    if (closing) {
      const index = open.lastIndexOf(tag);
      if (index === -1) continue;
      while (open.length > index) output += `</${open.pop()}>`;
      continue;
    }
    const attributes = {};
    for (const attribute of match[3].matchAll(/([a-z-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) {
      attributes[attribute[1].toLowerCase()] = attribute[3] ?? attribute[4] ?? attribute[5] ?? "";
    }
    const kept = [];
    const styles = decodeHtmlEntities(attributes.style || "").split(";").map((rule) => {
      const [name, ...rest] = rule.split(":");
      const property = (name || "").trim().toLowerCase();
      const value = rest.join(":").trim().replace(/\s*!important$/i, "");
      return announcementStyleRules[property]?.test(value) ? `${property}: ${value}` : "";
    }).filter(Boolean);
    if (styles.length) kept.push(`style="${escapeHtmlAttribute(styles.join("; "))}"`);
    if (tag === "a") {
      const href = safeAnnouncementUrl(attributes.href || "");
      if (href) kept.push(`href="${escapeHtmlAttribute(href)}"`, 'target="_blank"', 'rel="noopener noreferrer"');
    }
    if (tag === "img") {
      const src = safeAnnouncementUrl(attributes.src || "", { image: true });
      if (!src) continue;
      kept.push(`src="${escapeHtmlAttribute(src)}"`, `alt="${escapeHtmlAttribute(decodeHtmlEntities(attributes.alt || "").slice(0, 200))}"`, 'loading="lazy"');
    }
    if ((tag === "td" || tag === "th") && /^\d{1,2}$/.test(attributes.colspan || "")) kept.push(`colspan="${attributes.colspan}"`);
    output += `<${tag}${kept.length ? ` ${kept.join(" ")}` : ""}>`;
    if (!announcementVoidTags.has(tag)) open.push(tag);
  }
  while (open.length) output += `</${open.pop()}>`;
  return output;
}

function announcementHtmlToText(html) {
  return decodeHtmlEntities(String(html)
    .replace(/<img\b[^>]*>/gi, " [Hình ảnh] ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[2-4]|li|blockquote|tr)>/gi, "\n")
    .replace(/<[^>]*>/g, ""))
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

async function uploadAnnouncementImage(req, res) {
  const currentUser = getCurrentUser(req);
  if (!isManagementUser(currentUser) || currentUser.status !== "active") return send(res, 403, "Chỉ Admin/CEO được chèn ảnh vào thông báo.");
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 12 * 1024 * 1024) return send(res, 413, "Ảnh quá lớn (tối đa 8MB).");
    chunks.push(chunk);
  }
  let payload;
  try { payload = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"); } catch { return send(res, 400, "Dữ liệu ảnh không hợp lệ."); }
  const match = /^data:(image\/(?:jpeg|png|webp|gif));base64,([a-z0-9+/=]+)$/i.exec(String(payload.data || ""));
  if (!match) return send(res, 400, "Chỉ hỗ trợ ảnh JPG, PNG, WEBP hoặc GIF.");
  const bytes = Buffer.from(match[2], "base64");
  if (!bytes.length || bytes.length > 8 * 1024 * 1024) return send(res, 413, "Ảnh quá lớn (tối đa 8MB).");
  const fileName = `${crypto.randomUUID()}.${announcementImageTypes[match[1].toLowerCase()]}`;
  fs.mkdirSync(announcementImageDirectory(), { recursive: true });
  fs.writeFileSync(path.join(announcementImageDirectory(), fileName), bytes);
  sendJson(res, 201, { url: `/api/announcements/images/${fileName}` });
}

function serveAnnouncementImage(req, res) {
  const currentUser = getCurrentUser(req);
  if (!currentUser || currentUser.status !== "active") return send(res, 403, "Forbidden");
  const match = /^\/api\/announcements\/images\/([\w-]+)\.(jpg|png|webp|gif)$/.exec(req.url.split("?")[0]);
  if (!match) return send(res, 404, "Not found");
  const file = path.join(announcementImageDirectory(), `${match[1]}.${match[2]}`);
  if (!fs.existsSync(file)) return send(res, 404, "Not found");
  res.writeHead(200, { "Content-Type": { jpg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif" }[match[2]], "Cache-Control": "private, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" });
  fs.createReadStream(file).pipe(res);
}

// Announcement attachments (documents, sheets, archives...): stored beside the images, downloaded under their original name.
const announcementFileTypes = { pdf: "application/pdf", doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ppt: "application/vnd.ms-powerpoint", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation", txt: "text/plain; charset=utf-8", csv: "text/csv; charset=utf-8", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", zip: "application/zip", rar: "application/vnd.rar", "7z": "application/x-7z-compressed", mp4: "video/mp4", mp3: "audio/mpeg" };
const announcementFileLimit = 25 * 1024 * 1024;
const announcementFilePattern = /^[\w-]+\.(pdf|docx?|xlsx?|pptx?|txt|csv|jpe?g|png|webp|gif|zip|rar|7z|mp4|mp3)$/;

async function uploadAnnouncementFile(req, res) {
  const currentUser = getCurrentUser(req);
  if (!isManagementUser(currentUser) || currentUser.status !== "active") return send(res, 403, "Chỉ Admin/CEO được đính kèm file vào thông báo.");
  let name = "";
  try { name = decodeURIComponent(String(req.headers["x-file-name"] || "")); } catch {}
  name = path.basename(name.replace(/\\/g, "/")).replace(/[\u0000-\u001f"<>|*?:]/g, "").trim().slice(0, 180);
  const extension = path.extname(name).slice(1).toLowerCase();
  if (!name || !Object.hasOwn(announcementFileTypes, extension)) return send(res, 400, "Định dạng file chưa được hỗ trợ (PDF, Word, Excel, PowerPoint, TXT, CSV, ảnh, ZIP, RAR, 7Z, MP4, MP3).");
  if (Number(req.headers["content-length"] || 0) > announcementFileLimit) return send(res, 413, "File quá lớn (tối đa 25MB).");
  const fileName = `${crypto.randomUUID()}.${extension}`;
  const target = path.join(announcementImageDirectory(), fileName);
  fs.mkdirSync(announcementImageDirectory(), { recursive: true });
  const output = fs.createWriteStream(target);
  let writeError = null;
  output.on("error", (error) => { writeError = error; });
  let size = 0;
  try {
    for await (const chunk of req) {
      size += chunk.length;
      if (size > announcementFileLimit) throw Object.assign(new Error("File quá lớn (tối đa 25MB)."), { status: 413 });
      if (writeError) throw writeError;
      if (!output.write(chunk)) await new Promise((resolve) => { output.once("drain", resolve); output.once("error", resolve); });
    }
    await new Promise((resolve, reject) => output.end((error) => (error ? reject(error) : resolve())));
  } catch (error) {
    output.destroy();
    fs.rm(target, { force: true }, () => {});
    return send(res, error.status || 500, error.status ? error.message : "Không lưu được file.");
  }
  if (!size) {
    fs.rm(target, { force: true }, () => {});
    return send(res, 400, "File rỗng.");
  }
  sendJson(res, 201, { file: fileName, name, size });
}

function serveAnnouncementFile(req, res) {
  const currentUser = getCurrentUser(req);
  if (!currentUser || currentUser.status !== "active") return send(res, 403, "Forbidden");
  const fileName = req.url.split("?")[0].slice("/api/announcements/files/".length);
  if (!announcementFilePattern.test(fileName)) return send(res, 404, "Not found");
  const file = path.join(announcementImageDirectory(), fileName);
  if (!fs.existsSync(file)) return send(res, 404, "Not found");
  const attachment = getAnnouncements().flatMap((item) => item.attachments || []).find((item) => item.file === fileName);
  const name = attachment?.name || fileName;
  const extension = path.extname(fileName).slice(1).toLowerCase();
  const inline = /^(pdf|jpe?g|png|webp|gif|mp4|mp3)$/.test(extension) && new URL(req.url, "http://localhost").searchParams.get("download") !== "1";
  res.writeHead(200, {
    "Content-Type": announcementFileTypes[extension] || "application/octet-stream",
    "Content-Length": fs.statSync(file).size,
    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${name.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
    "Cache-Control": "private, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
  });
  fs.createReadStream(file).pipe(res);
}

function serveAnnouncements(req, res) {
  const currentUser = getCurrentUser(req);
  if (!currentUser || currentUser.status !== "active") return send(res, 403, "Forbidden");
  const announcements = getAnnouncements().sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || Date.parse(b.createdAt) - Date.parse(a.createdAt));
  sendJson(res, 200, { announcements, canManage: isManagementUser(currentUser) });
}

// Admin/CEO can hide whole features from everyone else: the menu item disappears and its pages send people home.
const menuFeatures = {
  process: ["/process-choice.html", "/production.html"],
  kpi: ["/kpi.html"],
  recruitment: ["/recruitment.html"],
  documents: ["/documents.html"],
  attendance: ["/attendance-choice.html", "/attendance.html"],
  "attendance-days": [],
  announcements: ["/announcements.html"],
  proposals: ["/proposal-choice.html", "/proposals.html", "/payment-proposal.html"],
  "work-report": ["/work-report.html", "/work-report-choice.html", "/work-report-manage.html", "/work-progress.html"],
  reports: ["/report-choice.html", "/attendance-overview.html", "/proposal-report.html"],
};

function getHiddenFeatures() {
  try {
    const data = JSON.parse(fs.readFileSync(dataPath("menu-visibility.json"), "utf8"));
    return Array.isArray(data.hidden) ? data.hidden.filter((key) => Object.hasOwn(menuFeatures, key)) : [];
  } catch {
    return [];
  }
}

function hiddenFeatureForPage(url) {
  const { pathname, searchParams } = new URL(url, "http://localhost");
  const hidden = getHiddenFeatures();
  if (pathname === "/attendance.html" && searchParams.get("view") === "days") return hidden.includes("attendance-days") ? "attendance-days" : null;
  return hidden.find((key) => menuFeatures[key].includes(pathname)) || null;
}

function serveMenuVisibility(req, res) {
  const currentUser = getCurrentUser(req);
  if (!currentUser || currentUser.status !== "active") return send(res, 403, "Forbidden");
  sendJson(res, 200, { hidden: getHiddenFeatures(), canManage: isManagementUser(currentUser) });
}

async function saveMenuVisibility(req, res) {
  const currentUser = getCurrentUser(req);
  if (!isManagementUser(currentUser) || currentUser.status !== "active") return send(res, 403, "Chỉ Admin/CEO được ẩn/hiện chức năng.");
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (Buffer.byteLength(body, "utf8") > 4096) return send(res, 413, "Dữ liệu quá lớn.");
  }
  let payload;
  try { payload = JSON.parse(body || "{}"); } catch { return send(res, 400, "Dữ liệu không hợp lệ."); }
  const hidden = [...new Set((Array.isArray(payload.hidden) ? payload.hidden : []).filter((key) => Object.hasOwn(menuFeatures, key)))];
  fs.writeFileSync(dataPath("menu-visibility.json"), JSON.stringify({ hidden, updatedAt: new Date().toISOString(), updatedBy: currentUser.email || currentUser.name || "" }, null, 2));
  sendJson(res, 200, { hidden, canManage: true });
}

async function createAnnouncement(req, res) {
  const currentUser = getCurrentUser(req);
  if (!isManagementUser(currentUser) || currentUser.status !== "active") return send(res, 403, "Chỉ Admin/CEO được đăng thông báo chung.");
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (Buffer.byteLength(body, "utf8") > 400 * 1024) return send(res, 413, "Nội dung thông báo quá dài.");
  }
  let payload;
  try { payload = JSON.parse(body || "{}"); } catch { return send(res, 400, "Dữ liệu không hợp lệ."); }
  const title = String(payload.title || "").trim().slice(0, 150);
  const contentHtml = payload.contentHtml ? sanitizeAnnouncementHtml(payload.contentHtml) : "";
  if (contentHtml.length > 200000) return send(res, 413, "Nội dung thông báo quá dài.");
  const content = (contentHtml ? announcementHtmlToText(contentHtml) : String(payload.content || "").trim()).slice(0, 20000);
  // Only files that were really uploaded here may be attached.
  const attachments = (Array.isArray(payload.attachments) ? payload.attachments : []).slice(0, 20).flatMap((item) => {
    const stored = String(item?.file || "");
    if (!announcementFilePattern.test(stored)) return [];
    const location = path.join(announcementImageDirectory(), stored);
    if (!fs.existsSync(location)) return [];
    const name = String(item.name || stored).replace(/[\u0000-\u001f"<>|*?:\\/]/g, "").trim().slice(0, 180) || stored;
    return [{ file: stored, name, size: fs.statSync(location).size }];
  });
  if (!title || (!content.trim() && !attachments.length)) return send(res, 400, "Vui lòng nhập tiêu đề và nội dung thông báo.");
  const announcement = {
    id: crypto.randomUUID(),
    title,
    content,
    ...(contentHtml ? { contentHtml } : {}),
    ...(attachments.length ? { attachments } : {}),
    pinned: Boolean(payload.pinned),
    important: Boolean(payload.important),
    authorId: getAttendanceUserKey(currentUser),
    authorName: currentUser.name || currentUser.email,
    createdAt: new Date().toISOString(),
  };
  saveAnnouncements([announcement, ...getAnnouncements()]);
  const recipients = [...users.values()].filter((user) => user.status === "active" && getAttendanceUserKey(user) !== announcement.authorId);
  sendUserNotification(recipients, { title: `Thông báo chung: ${title}`, body: content.slice(0, 160), path: `/announcements.html#${announcement.id}` })
    .catch((error) => console.error("Announcement notification failed:", error.message));
  sendJson(res, 201, { announcement });
}

async function updateAnnouncement(req, res, id) {
  const currentUser = getCurrentUser(req);
  if (!isManagementUser(currentUser) || currentUser.status !== "active") return send(res, 403, "Chỉ Admin/CEO được sửa thông báo chung.");
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (Buffer.byteLength(body, "utf8") > 400 * 1024) return send(res, 413, "Nội dung thông báo quá dài.");
  }
  let payload;
  try { payload = JSON.parse(body || "{}"); } catch { return send(res, 400, "Dữ liệu không hợp lệ."); }
  const announcements = getAnnouncements();
  const index = announcements.findIndex((item) => item.id === id);
  if (index < 0) return send(res, 404, "Không tìm thấy thông báo.");
  const title = String(payload.title || "").trim().slice(0, 150);
  const contentHtml = payload.contentHtml ? sanitizeAnnouncementHtml(payload.contentHtml) : "";
  if (contentHtml.length > 200000) return send(res, 413, "Nội dung thông báo quá dài.");
  const content = (contentHtml ? announcementHtmlToText(contentHtml) : String(payload.content || "").trim()).slice(0, 20000);
  const attachments = (Array.isArray(payload.attachments) ? payload.attachments : []).slice(0, 20).flatMap((item) => {
    const stored = String(item?.file || "");
    if (!announcementFilePattern.test(stored)) return [];
    const location = path.join(announcementImageDirectory(), stored);
    if (!fs.existsSync(location)) return [];
    const name = String(item.name || stored).replace(/[\u0000-\u001f"<>|*?:\\/]/g, "").trim().slice(0, 180) || stored;
    return [{ file: stored, name, size: fs.statSync(location).size }];
  });
  if (!title || (!content.trim() && !attachments.length)) return send(res, 400, "Vui lòng nhập tiêu đề và nội dung thông báo.");
  const previous = announcements[index];
  const announcement = {
    ...previous,
    title,
    content,
    pinned: Boolean(payload.pinned),
    important: Boolean(payload.important),
    updatedAt: new Date().toISOString(),
  };
  if (contentHtml) announcement.contentHtml = contentHtml;
  else delete announcement.contentHtml;
  if (attachments.length) announcement.attachments = attachments;
  else delete announcement.attachments;
  announcements[index] = announcement;
  saveAnnouncements(announcements);
  sendJson(res, 200, { announcement });
}

function deleteAnnouncement(req, res, id) {
  const currentUser = getCurrentUser(req);
  if (!isManagementUser(currentUser) || currentUser.status !== "active") return send(res, 403, "Chỉ Admin/CEO được xóa thông báo chung.");
  const announcements = getAnnouncements();
  const remaining = announcements.filter((item) => item.id !== id);
  if (remaining.length === announcements.length) return send(res, 404, "Không tìm thấy thông báo.");
  saveAnnouncements(remaining);
  // Remove the photos and attachments that only the deleted announcement used.
  const imageFiles = (item) => [...String(item.contentHtml || "").matchAll(/\/api\/announcements\/images\/([\w-]+\.(?:jpg|png|webp|gif))/g)].map((match) => match[1])
    .concat((item.attachments || []).map((attachment) => attachment.file));
  const stillUsed = new Set(remaining.flatMap(imageFiles));
  announcements.filter((item) => item.id === id).flatMap(imageFiles)
    .filter((file) => !stillUsed.has(file))
    .forEach((file) => fs.rm(path.join(announcementImageDirectory(), file), { force: true }, () => {}));
  sendJson(res, 200, { deleted: true });
}

function serveNotifications(req, res) {
  submitExpiredPlans();
  const currentUser = getCurrentUser(req);
  if (!currentUser || currentUser.status !== "active") return sendJson(res, 200, { items: [] });
  const items = [];
  const proposals = peekProposals();
  if (isManagementUser(currentUser) && zaloClient.getStatus().needsReauth) {
    items.push({ id: "zalo-reauth", kind: "action", title: "Zalo OA mất kết nối", text: "Thông báo Zalo đang tạm dừng. Bấm để cấp quyền lại Zalo OA.", url: "/zalo/connect", time: new Date().toISOString() });
  }
  if (isManagementUser(currentUser)) {
    const pendingList = [...users.values()].filter((user) => user.status === "pending");
    const pendingUsers = pendingList.length;
    const latestPending = pendingList.map((user) => user.createdAt || user.updatedAt || "").sort().pop();
    if (pendingUsers) items.push({ id: "pending-users", kind: "action", count: pendingUsers, time: latestPending || null, title: "Tài khoản mới chờ duyệt", text: `${pendingUsers} tài khoản đang chờ phê duyệt.`, url: "/user-management.html" });
  }
  const reviewQueue = proposals.filter((proposal) => isProposalReviewer(currentUser, proposal));
  reviewQueue.slice(0, 10).forEach((proposal) => items.push({
    id: `review-${proposal.id}`,
    time: proposal.updatedAt || proposal.createdAt || null,
    kind: "action",
    title: proposal.type === "payment" ? "Đề xuất thanh toán chờ duyệt" : "Đề xuất chờ duyệt",
    text: `${proposal.userName || "Nhân viên"} gửi đề xuất ${proposalTypeName(proposal, proposalTypeLabels)}.`,
    url: getProposalReviewUrl(proposal).replace("https://quytrinh.gusa.vn", ""),
  }));
  // Plans this viewer has not marked as seen yet; each disappears once they press "Xác nhận".
  if (isManagementUser(currentUser)) {
    const viewerKey = getAttendanceUserKey(currentUser);
    proposals
      .filter((proposal) => proposal.type === "schedule-change" && proposal.status === "submitted" && !proposal.seenBy?.[viewerKey])
      .slice(0, 10)
      .forEach((proposal) => items.push({
        id: `plan-${proposal.id}`,
        time: proposal.createdAt || null,
        kind: "action",
        title: "Kế hoạch thay đổi giờ làm mới",
        text: `${proposal.userName || "Nhân viên"} gửi kế hoạch${proposal.subject ? `: ${proposal.subject}` : ""}.`,
        url: getProposalReviewUrl(proposal).replace("https://quytrinh.gusa.vn", ""),
      }));
  }
  // Requests from other plan members to trade their early-leave / late day with this viewer.
  proposals
    .filter((proposal) => isPlanMember(proposal, currentUser))
    .forEach((proposal) => livePlanSwaps(proposal)
      .filter((request) => request.toId === currentUser.id)
      .forEach((request) => items.push({
        id: `plan-swap-${request.id}`,
        time: request.createdAt || null,
        kind: "action",
        title: "Yêu cầu đổi lịch",
        text: `${proposal.plan.members.find((member) => member.id === request.fromId)?.name || "Một thành viên"} muốn đổi lịch về sớm/đi trễ với bạn${proposal.subject ? ` trong kế hoạch: ${proposal.subject}` : ""}.`,
        url: "/proposals.html?type=schedule-change#plan-assignments",
      })));
  // Plans this viewer takes part in but has not picked their early-leave / late day for yet.
  proposals
    .filter((proposal) => isPlanMember(proposal, currentUser) && isPlanChoiceOpen(proposal) && !proposal.plan.members.find((member) => member.id === currentUser.id).adjustment)
    .slice(0, 10)
    .forEach((proposal) => items.push({
      id: `plan-choice-${proposal.id}`,
      time: proposal.createdAt || null,
      kind: "action",
      title: "Chọn ngày về sớm/đi trễ",
      text: `${proposal.userName || "Nhân viên"} thêm bạn vào kế hoạch${proposal.subject ? `: ${proposal.subject}` : ""}. Hãy chọn ngày của bạn trước hết ngày ${proposal.date.split("-").reverse().join("/")}.`,
      url: "/proposals.html?type=schedule-change#plan-assignments",
    }));
  const newApplications = recruitment.newApplicationsFor(currentUser);
  if (newApplications) items.push({ id: "new-applications", kind: "action", count: newApplications, time: recruitment.latestNewApplicationAt(currentUser), title: "Ứng viên mới", text: `${newApplications} hồ sơ ứng tuyển chưa xử lý.`, url: "/recruitment.html?view=applications" });
  productionOrders.pendingFor(currentUser).forEach((order) => items.push({
    id: `production-${order.id}-${order.step}`,
    time: order.updatedAt || null,
    kind: "action",
    title: "Việc sản xuất chờ bạn",
    text: `${order.code} · ${order.productCode}: ${order.step}`,
    url: `/production.html?id=${order.id}`,
  }));
  items.push(...productionOrders.washLossAlertsFor(currentUser));
  const since = Date.now() - 14 * 24 * 60 * 60 * 1000;
  const currentUserId = getAttendanceUserKey(currentUser);
  const canSeeAllDecisions = isManagementUser(currentUser);
  proposals
    .filter((proposal) => (proposal.userId === currentUserId || canSeeAllDecisions) && ["approved", "rejected"].includes(proposal.status) && Date.parse(proposal.reviewedAt || proposal.accountingConfirmedAt || 0) > since)
    .sort((a, b) => Date.parse(b.reviewedAt || b.accountingConfirmedAt || 0) - Date.parse(a.reviewedAt || a.accountingConfirmedAt || 0))
    .slice(0, 10)
    .forEach((proposal) => {
      const isOtherUserDecision = canSeeAllDecisions && proposal.userId !== currentUserId;
      const proposerName = proposal.userName || users.get(proposal.userId)?.name || "Nh\u00e2n vi\u00ean";
      const query = new URLSearchParams({ proposalId: proposal.id });
      if (proposal.type === "payment") query.set("type", "payment");
      items.push({
        id: `decision-${proposal.id}-${proposal.status}`,
        time: proposal.reviewedAt || proposal.accountingConfirmedAt || null,
        kind: "update",
        title: proposal.status === "approved" ? "Đề xuất đã được duyệt" : "Đề xuất bị từ chối",
        text: `${isOtherUserDecision ? `${proposerName} · ` : ""}Đề xuất ${proposalTypeName(proposal, proposalTypeLabels)}${proposal.status === "rejected" && proposal.rejectionReason ? ` · Lý do: ${proposal.rejectionReason}` : "."}`,
        url: isOtherUserDecision ? `/proposal-report.html?${query}` : proposal.type === "payment" ? "/payment-proposal.html" : "/proposals.html",
      });
    });
  items.push(...workReports.notificationsFor(currentUser));
  getAnnouncements()
    .filter((announcement) => Date.parse(announcement.createdAt) > since && announcement.authorId !== getAttendanceUserKey(currentUser))
    .slice(0, 10)
    .forEach((announcement) => items.push({
      id: `announcement-${announcement.id}`,
      time: announcement.createdAt,
      kind: "update",
      title: announcement.important ? "Thông báo chung · Quan trọng" : "Thông báo chung",
      text: announcement.title,
      url: `/announcements.html#${announcement.id}`,
    }));
  items.sort((a, b) => Date.parse(b.time || 0) - Date.parse(a.time || 0));
  sendJson(res, 200, { items });
}

function getProposalReviewUrl(proposal) {
  const query = new URLSearchParams({ proposalId: proposal.id });
  if (proposal.type === "payment") {
    query.set("type", "payment");
  } else if (proposal.type === "schedule-change") {
    query.set("type", "schedule-change");
  } else if (isAccountingTeamProposal(proposal)) {
    query.set("type", "accounting-team");
  }
  return `https://quytrinh.gusa.vn/proposal-report.html?${query}`;
}

function getProposalZaloMessage(proposal, { outcome = false, managementApproval = false } = {}) {
  const url = getProposalReviewUrl(proposal);
  const subject = proposal.type === "payment" ? "đề xuất thanh toán" : "đề xuất nhân sự";
  if (outcome && managementApproval) {
    return `Đề xuất thanh toán của bạn đã được CEO/Admin duyệt và chuyển đến kế toán xác nhận. Xem trên Gusa: ${url}`;
  }
  if (managementApproval) {
    return `Đề xuất thanh toán của ${proposal.userName || "nhân viên"} đã được CEO/Admin duyệt và chuyển sang bước kế toán. Mở Gusa để xử lý: ${url}`;
  }
  if (outcome) {
    const approved = proposal.status === "approved";
    const decision = approved ? "đã được duyệt" : "bị từ chối";
    const reason = !approved && proposal.rejectionReason ? ` Lý do: ${String(proposal.rejectionReason).slice(0, 500)}` : "";
    return `Đề xuất ${subject} của bạn ${decision}.${reason} Xem trên Gusa: ${url}`;
  }
  const date = proposal.dateFrom && proposal.dateTo ? `${proposal.dateFrom} đến ${proposal.dateTo}` : proposal.date || "";
  const typeLabels = { late: "Đi trễ", "early-leave": "Về sớm", "half-day": "Nghỉ nửa ngày", leave: "Nghỉ phép", "unauthorized-leave": "Nghỉ phép không lương", other: "Khác", "schedule-change": "Kế hoạch thay đổi giờ làm", payment: "Thanh toán" };
  const periodLabels = { "half-day-morning": "buổi sáng", "half-day-afternoon": "buổi chiều" };
  const details = [
    `Loại: ${proposalTypeName(proposal, typeLabels)}`,
    date && `Ngày: ${date}`,
    proposal.time && `Giờ: ${proposal.time}`,
    periodLabels[proposal.attendanceType] && `Buổi: ${periodLabels[proposal.attendanceType]}`,
    proposal.type === "payment" && proposal.category && `Nội dung thanh toán: ${proposal.category}`,
    proposal.type === "payment" && `Số tiền: ${Number(proposal.amount).toLocaleString("vi-VN")} VNĐ`,
    proposal.reason && `Lý do: ${String(proposal.reason).slice(0, 500)}`,
  ].filter(Boolean).join("\n");
  const accountingStage = needsAccountingReview(proposal);
  const reviewer = accountingStage ? "Kế toán" : "Admin/CEO";
  return `Có ${subject} mới từ ${proposal.userName || "nhân viên"}.\n${details}\nNgười duyệt: ${reviewer}.\nMở Gusa để xem và xử lý: ${url}`;
}

async function sendZaloProposalImages(proposal, { approved = false, kind = "" } = {}) {
  const name = proposal.userName || "nhân viên";
  const groupOptions = { kind: kind || (approved ? "approved" : proposal.type === "payment" ? "payment" : "general") };
  try {
    const pages = await renderProposalPages(proposal);
    if (!pages.length) console.warn(`Zalo document image skipped for proposal ${proposal.id}: no page rendered within 1MB.`);
    for (const [index, page] of pages.entries()) {
      const suffix = pages.length > 1 ? ` (trang ${index + 1}/${pages.length})` : "";
      const sent = await zaloClient.sendGroupImage(page, "image/jpeg", `Đơn đề xuất của ${name}${suffix}`, groupOptions);
      console.log(`Zalo document image ${index + 1}/${pages.length} (${groupOptions.kind}, ${page.length} bytes): ${sent ? "sent" : "not sent"}.`);
    }
  } catch (error) {
    console.error("Zalo proposal document image failed:", error.stack || error.message);
  }
  const candidates = [
    { data: attachments.read(proposal.id, "late") || proposal.latePhotoData, caption: `Ảnh đi trễ của ${name}` },
    { data: attachments.read(proposal.id, "payment") || proposal.paymentFileData, caption: `Chứng từ thanh toán của ${name}` },
  ];
  for (const { data, caption } of candidates) {
    if (typeof data === "string" && data.length > 1.5 * 1024 * 1024) {
      console.warn(`Zalo image skipped: attachment larger than 1MB (${caption}).`);
      continue;
    }
    const match = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/]+={0,2})$/.exec(typeof data === "string" ? data : "");
    if (!match) {
      if (data) console.warn(`Zalo image skipped: unsupported format (${String(data).slice(0, 30)}).`);
      continue;
    }
    try {
      const sent = await zaloClient.sendGroupImage(Buffer.from(match[2], "base64"), match[1], caption, groupOptions);
      if (!sent) console.warn("Zalo image skipped: not configured or larger than 1MB.");
    } catch (error) {
      console.error("Zalo proposal image failed:", error.message);
    }
  }
  // Half-day supporting document, only with the "needs review" notification (not the approved one):
  // photos and PDFs become JPEG pages; office files are only linked from the message.
  const evidence = !approved && proposal.hasEvidenceFile ? attachments.read(proposal.id, "evidence") : "";
  const evidenceMatch = /^data:(image\/[\w.+-]+|application\/pdf);base64,(.+)$/s.exec(evidence);
  if (evidence && !evidenceMatch) console.warn(`Zalo evidence skipped for proposal ${proposal.id}: not an image or PDF.`);
  if (evidenceMatch) {
    try {
      const pages = await renderEvidenceImages(evidenceMatch[2], evidenceMatch[1]);
      for (const [index, page] of pages.entries()) {
        const suffix = pages.length > 1 ? ` (trang ${index + 1}/${pages.length})` : "";
        const sent = await zaloClient.sendGroupImage(page, "image/jpeg", `Chứng từ của ${name}${suffix}`, groupOptions);
        console.log(`Zalo evidence image ${index + 1}/${pages.length} (${groupOptions.kind}, ${page.length} bytes): ${sent ? "sent" : "not sent"}.`);
      }
    } catch (error) {
      console.error("Zalo evidence image failed:", error.message);
    }
  }
}

// Converts a supporting document to JPEG pages in a child process (see evidence-image-worker.js).
function renderEvidenceImages(base64, mime, { timeoutMs = 45000 } = {}) {
  const { fork } = require("node:child_process");
  return new Promise((resolve, reject) => {
    const child = fork(path.join(__dirname, "evidence-image-worker.js"), [], { execArgv: ["--max-old-space-size=192"], stdio: ["ignore", "inherit", "inherit", "ipc"] });
    let settled = false;
    const finish = (error, pages) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (!child.killed) child.kill();
      if (error) reject(error); else resolve(pages);
    };
    const timer = setTimeout(() => finish(new Error("Chuyển chứng từ sang ảnh quá thời gian cho phép.")), timeoutMs);
    child.once("message", (message) => (message.error ? finish(new Error(message.error)) : finish(null, message.pages.map((page) => Buffer.from(page, "base64")))));
    child.once("error", finish);
    child.once("exit", (code) => finish(new Error(`Tiến trình chuyển chứng từ dừng đột ngột (mã ${code}).`)));
    child.send({ base64, mime });
  });
}

async function sendZaloReviewNotification(proposal, { managementApproval = false } = {}) {
  const reviewers = [...users.values()].filter((user) => user.status === "active" && isProposalReviewer(user, proposal));
  const text = getProposalZaloMessage(proposal, { managementApproval });
  const notifications = [];
  notifications.push(zaloClient.sendGroupMessage(text, { kind: proposal.type === "payment" ? "payment" : "general" }).then(() => sendZaloProposalImages(proposal)));
  const mappedUserIds = reviewers.map((user) => zaloClient.getUserId(getAttendanceUserKey(user)));
  const recipientIds = new Set(mappedUserIds.filter(Boolean));
  const unmappedReviewers = mappedUserIds.filter((userId) => !userId).length;
  if (unmappedReviewers) {
    console.warn(`Zalo direct reviewer notifications skipped for ${unmappedReviewers} reviewer(s) without a Zalo user ID mapping.`);
  }
  for (const zaloUserId of recipientIds) notifications.push(zaloClient.sendDirectMessage(zaloUserId, text));
  const results = await Promise.allSettled(notifications);
  const failures = results.filter((result) => result.status === "rejected");
  failures.forEach((result) => {
    console.error("Zalo proposal-review notification failed:", result.reason.message);
  });
  markZaloDelivery(proposal.id, failures.length === 0);
  return failures.length === 0;
}

// Remembers failed Zalo deliveries so Admin/CEO can find and resend them from Settings.
function markZaloDelivery(proposalId, delivered) {
  const proposals = getProposals();
  const proposal = proposals.find((item) => item.id === proposalId);
  if (!proposal || Boolean(proposal.zaloFailedAt) === !delivered) return;
  if (delivered) delete proposal.zaloFailedAt;
  else proposal.zaloFailedAt = new Date().toISOString();
  saveProposals(proposals);
}

function serveZaloResendCandidates(req, res) {
  const currentUser = getCurrentUser(req);
  if (!isManagementUser(currentUser) || currentUser.status !== "active") return send(res, 403, "Forbidden");
  const since = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const candidates = getProposals()
    .filter((proposal) => ["pending", "approved", "rejected"].includes(proposal.status) && Date.parse(proposal.createdAt) >= since)
    .sort((a, b) => Boolean(b.zaloFailedAt) - Boolean(a.zaloFailedAt) || Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, 60)
    .map((proposal) => ({
      id: proposal.id,
      type: proposal.type,
      userName: proposal.userName,
      amount: proposal.amount,
      createdAt: proposal.createdAt,
      status: proposal.status,
      paymentStage: proposal.type === "payment" ? getPaymentStage(proposal) : undefined,
      zaloFailed: Boolean(proposal.zaloFailedAt),
    }));
  sendJson(res, 200, { candidates });
}

async function sendUserNotification(recipients, { title, body, path: targetPath }) {
  const url = `https://quytrinh.gusa.vn${targetPath}`;
  const recipientIds = new Set(recipients.map(getAttendanceUserKey));
  const tasks = recipients.map((user) => zaloClient.getUserId(getAttendanceUserKey(user))).filter(Boolean)
    .map((zaloUserId) => zaloClient.sendDirectMessage(zaloUserId, `${title}
${body}
Xem trên Gusa: ${url}`));
  const devices = getPushDevices().filter((device) => recipientIds.has(device.userId));
  const messaging = devices.length ? getFirebaseMessaging() : null;
  if (messaging) {
    tasks.push(...devices.map((device) => messaging.send({
      token: device.token,
      notification: { title, body },
      data: { type: "production-stage", url },
      android: { priority: "high", notification: { channelId: "proposal-created-general-v2", sound: "proposal_new_general" } },
      webpush: { notification: { icon: "https://quytrinh.gusa.vn/app-icons/icon-192.png" }, fcmOptions: { link: url } },
    })));
  }
  const results = await Promise.allSettled(tasks);
  results.filter((result) => result.status === "rejected").forEach((result) => console.error("User notification failed:", result.reason?.code || result.reason?.message));
}


const recruitment = createRecruitment({ dataPath, users, getCurrentUser, isManagementUser, sendJson, send, getClientIp: (req) => getRequestIp(req, attendanceTrustedProxyHops), notify: sendUserNotification, publish: () => proposalEventClients.forEach((client) => client.response.write("event: production\ndata: {}\n\n")) });
// A person's KPI result for a month: the KPI % of their KPI report templates (Σ điểm đạt ÷ Σ điểm chuẩn).
const kpiPercentFor = (userId, month) => {
  const user = users.get(userId);
  if (!user) return null;
  const templates = (workReports.kpiSummary([user], month)[0]?.templates || []).filter((template) => template.kpiPercent !== null);
  if (!templates.length) return null;
  const percent = Math.round((templates.reduce((sum, template) => sum + template.kpiPercent, 0) / templates.length) * 10) / 10;
  return { percent, approved: templates.every((template) => template.approval?.status === "approved") };
};
const cashVouchers = createCashVouchers({ dataPath, getCurrentUser, isManagementUser, sendJson, send });
const salaries = createSalaries({ dataPath, users, getCurrentUser, isManagementUser, sendJson, send, currentMonth: () => getLocalDateKey().slice(0, 7), kpiPercentFor });
const workReports = createWorkReports({ dataPath, users, getCurrentUser, isManagementUser: isMvgsmUser, sendJson, send, getUserKey: getAttendanceUserKey, getLocalDateKey, getLocalMinutes, notify: sendUserNotification });
const mvgsm = createMvgsm({ dataPath, users, getUserKey: getAttendanceUserKey, getCurrentUser, isManagementUser: isMvgsmUser, sendJson, send, workReports });
const documents = createDocuments({ dataPath, getCurrentUser, isManagementUser, sendJson, send, getUserKey: getAttendanceUserKey });
// Reminds people who have not submitted a work report due today, an hour before its deadline.
setInterval(() => { workReports.sendReminders().catch((error) => console.error("Work report reminders failed:", error.message)); }, 5 * 60 * 1000).unref();
const productionOrders = createProductionOrders({
  dataPath,
  users,
  getCurrentUser,
  isManagementUser,
  getUserKey: getAttendanceUserKey,
  sendJson,
  send,
  notify: sendUserNotification,
  getLocalDateKey,
  notifyGroup: async ({ title, body, path: targetPath, order, includeProposalImage }) => {
    const groupMessage = `${title}\n${body}\nXem trên Gusa: ${canonicalPublicUrl}${targetPath}`;
    const sent = await zaloClient.sendGroupMessage(groupMessage, { kind: "production" });
    if (!sent || !includeProposalImage) return sent;
    const pages = await renderProductionOrderPages(order);
    if (!pages.length) throw new Error("Không tạo được ảnh phiếu đề xuất sản xuất.");
    for (const [index, page] of pages.entries()) {
      const caption = `${order.code} · Phiếu đề xuất sản xuất · Trang ${index + 1}/${pages.length}`;
      if (!await zaloClient.sendGroupImage(page, "image/jpeg", caption, { kind: "production" })) {
        throw new Error(`Không gửi được ảnh phiếu đề xuất sản xuất trang ${index + 1}.`);
      }
    }
    return true;
  },
  publish: () => proposalEventClients.forEach((client) => client.response.write("event: production\ndata: {}\n\n")),
});
const sendProductionDeliveryReminders = () => {
  productionOrders.sendDeliveryDateReminders().catch((error) => console.error("Production delivery reminders failed:", error.message));
};
sendProductionDeliveryReminders();
setInterval(sendProductionDeliveryReminders, 5 * 60 * 1000).unref();
setInterval(() => { try { submitExpiredPlans(); } catch (error) { console.error("Plan auto-submit failed:", error.message); } }, 5 * 60 * 1000).unref();

// Posts a proposal HCNS forwarded to the CEO, with its document images, to the ZALO_CEO_GROUP_ID group.
async function sendZaloForwardedToCeo(proposal) {
  const typeLabels = { late: "Đi trễ", "early-leave": "Về sớm", "half-day": "Nghỉ nửa ngày", leave: "Nghỉ phép", "unauthorized-leave": "Nghỉ phép không lương", other: "Khác", "schedule-change": "Kế hoạch thay đổi giờ làm", payment: "Thanh toán" };
  const date = proposal.dateFrom && proposal.dateTo ? `${proposal.dateFrom} đến ${proposal.dateTo}` : proposal.date || "";
  const text = [
    `HCNS đã chuyển đề xuất ${proposalTypeName(proposal, typeLabels)} của ${proposal.userName || "nhân viên"} đến CEO.`,
    date && `Ngày: ${date}`,
    proposal.time && `Giờ: ${proposal.time}`,
    proposal.reason && `Lý do: ${String(proposal.reason).slice(0, 500)}`,
    "Người duyệt: Admin/CEO.",
    `Mở Gusa để xem và xử lý: ${getProposalReviewUrl(proposal)}`,
  ].filter(Boolean).join("\n");
  try {
    if (await zaloClient.sendGroupMessage(text, { kind: "ceo" })) await sendZaloProposalImages(proposal, { kind: "ceo" });
  } catch (error) {
    console.error("Zalo forwarded-to-CEO group notification failed:", error.message);
  }
}

async function sendZaloApprovedToGroup(proposal) {
  const typeLabels = { late: "Đi trễ", "early-leave": "Về sớm", "half-day": "Nghỉ nửa ngày", leave: "Nghỉ phép", "unauthorized-leave": "Nghỉ phép không lương", other: "Khác", "schedule-change": "Kế hoạch thay đổi giờ làm", payment: "Thanh toán" };
  const text = `Đề xuất ${proposalTypeName(proposal, typeLabels)} của ${proposal.userName || "nhân viên"} đã được duyệt.\nXem trên Gusa: ${getProposalReviewUrl(proposal)}`;
  try {
    console.log(`Zalo approved group: sending proposal ${proposal.id} (rss ${Math.round(process.memoryUsage().rss / 1048576)}MB).`);
    if (await zaloClient.sendGroupMessage(text, { kind: "approved" })) {
      if (proposal.type !== "payment") await sendZaloProposalImages(proposal, { approved: true });
    }
    else console.warn("Zalo approved group skipped: ZALO_APPROVED_GROUP_ID is not configured.");
    console.log(`Zalo approved group: done (rss ${Math.round(process.memoryUsage().rss / 1048576)}MB).`);
    markZaloDelivery(proposal.id, true);
    return true;
  } catch (error) {
    console.error("Zalo approved-proposal group notification failed:", error.message);
    markZaloDelivery(proposal.id, false);
    return false;
  }
}

// Lets Admin/CEO resend a proposal's Zalo group message after a failed delivery.
async function resendProposalZalo(req, res, proposalId) {
  const currentUser = getCurrentUser(req);
  if (!isManagementUser(currentUser) || currentUser.status !== "active") return send(res, 403, "Chỉ Admin/CEO được gửi lại thông báo Zalo.");
  const proposal = getProposals().find((item) => item.id === proposalId);
  if (!proposal) return send(res, 404, "Không tìm thấy đề xuất.");
  if (!zaloClient.isConfigured()) return send(res, 503, "Zalo OA chưa được cấu hình trên máy chủ.");
  let sent;
  if (proposal.status === "pending") {
    const managementApproval = proposal.type === "payment" && getPaymentFlow(proposal) === "ceo" && getPaymentStage(proposal) === "accounting";
    sent = await sendZaloReviewNotification(proposal, { managementApproval });
  } else if (proposal.status === "approved") {
    sent = await sendZaloApprovedToGroup(proposal);
  } else if (proposal.status === "rejected") {
    sent = await sendZaloRejectedToGroup(proposal);
  } else {
    return send(res, 409, "Chỉ gửi lại được đề xuất đang chờ duyệt, đã duyệt hoặc bị từ chối.");
  }
  if (!sent) return send(res, 502, `Gửi Zalo thất bại: ${zaloClient.getStatus().lastError?.message || "không rõ nguyên nhân"}`);
  console.log(`Zalo notification resent for proposal ${proposal.id} by ${currentUser.email}.`);
  sendJson(res, 200, { sent: true });
}

// Tells the group where the proposal was posted that it was rejected, with the reason; the "approved" group
// (where approved proposals are announced) gets the same notice, with the proposal image for personnel proposals.
async function sendZaloRejectedToGroup(proposal) {
  const typeLabels = { late: "Đi trễ", "early-leave": "Về sớm", "half-day": "Nghỉ nửa ngày", leave: "Nghỉ phép", "unauthorized-leave": "Nghỉ phép không lương", other: "Khác", "schedule-change": "Kế hoạch thay đổi giờ làm", payment: "Thanh toán" };
  const reason = String(proposal.rejectionReason || "").trim().slice(0, 500);
  const text = `Đề xuất ${proposalTypeName(proposal, typeLabels)} của ${proposal.userName || "nhân viên"} đã bị từ chối.${reason ? `\nLý do: ${reason}` : ""}\nXem trên Gusa: ${getProposalReviewUrl(proposal)}`;
  const originKind = proposal.type === "payment" ? "payment" : "general";
  let delivered = true;
  try {
    await zaloClient.sendGroupMessage(text, { kind: originKind });
  } catch (error) {
    delivered = false;
    console.error("Zalo rejected-proposal group notification failed:", error.message);
  }
  if (!zaloClient.isSameGroup?.("approved", originKind)) {
    try {
      if (await zaloClient.sendGroupMessage(text, { kind: "approved" })) {
        if (proposal.type !== "payment") await sendZaloProposalImages(proposal, { approved: true });
      }
    } catch (error) {
      delivered = false;
      console.error("Zalo rejected-proposal approved-group notification failed:", error.message);
    }
  }
  markZaloDelivery(proposal.id, delivered);
  return delivered;
}

async function sendZaloProposalOutcome(proposal, { managementApproval = false } = {}) {
  const zaloUserId = zaloClient.getUserId(proposal.userId);
  if (!zaloUserId) {
    console.warn(`Zalo proposal outcome skipped: no Zalo user mapping for proposer of proposal ${proposal.id}.`);
    return;
  }
  try {
    await zaloClient.sendDirectMessage(zaloUserId, getProposalZaloMessage(proposal, { outcome: true, managementApproval }));
  } catch (error) {
    console.error("Zalo proposal-outcome notification failed:", error.message);
  }
}

async function updateProposalStatus(req, res) {
  const currentUser = getCurrentUser(req);
  if (!currentUser || currentUser.status !== "active") return send(res, 403, "Forbidden");
  let body = "";
  for await (const chunk of req) body += chunk;
  const payload = JSON.parse(body || "{}");
  const proposals = getProposals();
  const proposal = proposals.find((item) => item.id === String(payload.id || ""));
  if (!proposal) return send(res, 404, "Không tìm thấy đề xuất.");
  const now = new Date().toISOString();
  let movedToAccounting = false;
  if (proposal.type === "payment") {
    const paymentFlow = getPaymentFlow(proposal);
    const paymentStage = getPaymentStage(proposal);
    if (proposal.status !== "pending") return send(res, 409, "Đề xuất này đã được xử lý.");
    if (payload.action === "confirm") {
      if (currentUser.role !== "accountant" || paymentStage !== "accounting") return send(res, 403, "Chỉ kế toán được xác nhận đề xuất đang chờ kế toán.");
      proposal.status = "approved";
      proposal.paymentStage = "completed";
      proposal.accountingConfirmedAt = now;
      proposal.accountingConfirmedBy = getAttendanceUserKey(currentUser);
      proposal.reviewedAt = now;
    } else if (payload.action === "accounting-reject") {
      if (currentUser.role !== "accountant" || paymentFlow !== "accountant" || paymentStage !== "accounting") return send(res, 403, "Chỉ kế toán được từ chối đề xuất trực tiếp đang chờ kế toán.");
      // The reason is optional; the page asks for confirmation before rejecting without one.
      const rejectionReason = String(payload.rejectionReason || "").trim().slice(0, 1000);
      proposal.status = "rejected";
      proposal.paymentStage = "rejected";
      if (rejectionReason) proposal.rejectionReason = rejectionReason;
      proposal.accountingRejectedAt = now;
      proposal.accountingRejectedBy = getAttendanceUserKey(currentUser);
      proposal.reviewedAt = now;
    } else {
      if (!isTopManagement(currentUser) || !["approved", "rejected"].includes(payload.status)) return send(res, 403, "Bạn không có quyền xử lý đề xuất này.");
      if (paymentFlow !== "ceo" || paymentStage !== "management") return send(res, 409, "Đề xuất này không còn ở bước duyệt của CEO/Admin.");
      const rejectionReason = String(payload.rejectionReason || "").trim().slice(0, 1000);
      proposal.managementReviewedAt = now;
      proposal.managementReviewedBy = getAttendanceUserKey(currentUser);
      if (payload.status === "rejected") {
        proposal.status = "rejected";
        proposal.paymentStage = "rejected";
        if (rejectionReason) proposal.rejectionReason = rejectionReason;
        proposal.reviewedAt = now;
      } else {
        proposal.managementApprovedAt = now;
        proposal.status = "pending";
        proposal.paymentStage = "accounting";
        movedToAccounting = true;
      }
    }
  } else if (payload.action === "forward-ceo") {
    if (proposal.status !== "pending") return send(res, 409, "Đề xuất này đã được xử lý.");
    if (!canForwardProposalToCeo(currentUser, proposal)) return send(res, 403, "Chỉ HCNS được chuyển đề xuất đang chờ HCNS đến CEO.");
    proposal.reviewStage = "ceo";
    proposal.forwardedToCeoAt = now;
    proposal.forwardedToCeoBy = getAttendanceUserKey(currentUser);
    saveProposals(proposals);
    publishProposalEvent(proposal);
    sendProposalCreatedPush(proposal).catch((error) => console.error("Proposal forward-to-CEO push failed:", error));
    sendZaloForwardedToCeo(proposal).catch(() => {});
    return sendJson(res, 200, { proposal: attachments.withUrls(proposal), forwardedToCeo: true });
  } else {
    if (proposal.status !== "pending") return send(res, 409, "Đề xuất này đã được xử lý.");
    if (!canDecideProposal(currentUser, proposal)) return send(res, 403, "Bạn không có quyền xử lý đề xuất này.");
    if (! ["approved", "rejected"].includes(payload.status)) return send(res, 400, "Trạng thái đề xuất không hợp lệ.");
    const rejectionReason = String(payload.rejectionReason || "").trim().slice(0, 1000);
    if (payload.status === "rejected" && rejectionReason) proposal.rejectionReason = rejectionReason;
    proposal.status = payload.status;
    proposal.reviewedAt = now;
    proposal.reviewedBy = getAttendanceUserKey(currentUser);
    proposal.reviewedByRole = currentUser.role;
    if (payload.status === "approved") applyApprovedLeaveToAttendance(proposal);
  }
  saveProposals(proposals);
  if (movedToAccounting) {
    publishProposalStatusEvent(proposal, "payment-management-approved");
    publishProposalEvent(proposal);
    sendProposalStatusPush(proposal, { managementApproval: true }).catch((error) => console.error("Proposal management-approval push failed:", error));
    sendProposalCreatedPush(proposal).catch((error) => console.error("Proposal accounting handoff push failed:", error));
    sendZaloReviewNotification(proposal, { managementApproval: true }).catch((error) => console.error("Zalo accounting-handoff notification failed:", error.message));
    sendZaloProposalOutcome(proposal, { managementApproval: true }).catch((error) => console.error("Zalo proposal status notification failed:", error.message));
  } else {
    publishProposalStatusEvent(proposal);
    sendProposalStatusPush(proposal).catch((error) => console.error("Proposal push failed:", error));
    if (["approved", "rejected"].includes(proposal.status)) sendZaloProposalOutcome(proposal).catch((error) => console.error("Zalo proposal status notification failed:", error.message));
    if (proposal.status === "approved") sendZaloApprovedToGroup(proposal);
    if (proposal.status === "rejected") sendZaloRejectedToGroup(proposal);
  }
  sendJson(res, 200, { proposal: attachments.withUrls(proposal), movedToAccounting });
}

async function cancelProposal(req, res, proposalId) {
  const currentUser = getCurrentUser(req);
  if (!currentUser || currentUser.status !== "active") return send(res, 403, "Forbidden");
  const proposals = getProposals();
  const proposal = proposals.find((item) => item.id === proposalId && item.userId === getAttendanceUserKey(currentUser));
  if (!proposal || proposal.type !== "payment") return send(res, 404, "Không tìm thấy đề xuất.");
  if (proposal.status !== "pending") return send(res, 400, "Chỉ có thể hủy đề xuất đang chờ duyệt.");
  proposal.status = "canceled";
  proposal.canceledAt = new Date().toISOString();
  saveProposals(proposals);
  sendJson(res, 200, { proposal: attachments.withUrls(proposal) });
}

function deleteProposal(req, res, proposalId) {
  const currentUser = getCurrentUser(req);
  // Admin/CEO/HCNS xóa được mọi đề xuất; Kế toán trưởng xóa được đề xuất thanh toán.
  const isAccountant = currentUser?.role === "accountant";
  if (!currentUser || currentUser.status !== "active" || !(isManagementUser(currentUser) || isAccountant)) return send(res, 403, "Chỉ Admin/CEO và Kế toán được xóa đề xuất.");
  const proposals = getProposals();
  const proposalIndex = proposals.findIndex((item) => item.id === proposalId);
  if (proposalIndex === -1) return send(res, 404, "Không tìm thấy đề xuất.");
  const proposal = proposals[proposalIndex];
  if (!isManagementUser(currentUser) && proposal.type !== "payment") return send(res, 403, "Kế toán chỉ xóa được đề xuất thanh toán.");
  const remainingProposals = proposals.filter((item) => item.id !== proposalId);
  saveProposals(remainingProposals);
  attachments.remove(proposal.id);
  sendJson(res, 200, { deleted: true, proposalId: proposal.id });
}

async function createProposal(req, res) {
  const currentUser = getCurrentUser(req);
  if (!currentUser || currentUser.status !== "active") return send(res, 403, "Forbidden");
  let body = "";
  for await (const chunk of req) body += chunk;
  const payload = JSON.parse(body || "{}");
  const allowedTypes = ["late", "early-leave", "half-day", "leave", "unauthorized-leave", "other", "schedule-change", "payment"];
  const type = String(payload.type || "");
  const signatureData = typeof payload.signatureData === "string" ? payload.signatureData : "";
  const signatureName = typeof payload.signatureName === "string" ? payload.signatureName.trim() : "";
  if (allowedTypes.includes(type)) {
    if (!signatureName || signatureName.length > 150) return send(res, 400, "Vui lòng nhập họ và tên đầy đủ của người ký (tối đa 150 ký tự).");
    const signatureBytes = /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(signatureData) && signatureData.length <= 256 * 1024
      ? Buffer.from(signatureData.slice("data:image/png;base64,".length), "base64") : null;
    if (!signatureBytes || signatureBytes.length < 57 || signatureBytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" || signatureBytes.toString("ascii", 12, 16) !== "IHDR" || signatureBytes.readUInt32BE(16) !== 600 || signatureBytes.readUInt32BE(20) !== 200 || !signatureBytes.includes(Buffer.from("IDAT")) || signatureBytes.subarray(-12).toString("hex") !== "0000000049454e44ae426082") {
      return send(res, 400, "Vui lòng ký tên hợp lệ trong bảng chữ ký trước khi gửi đề xuất.");
    }
  }
  const date = String(payload.date || "");
  const dateFrom = String(payload.dateFrom || "");
  const dateTo = String(payload.dateTo || "");
  const time = String(payload.time || "");
  const halfDayPeriod = String(payload.halfDayPeriod || "");
  const subject = ["other", "schedule-change"].includes(type) ? String(payload.subject || "").trim().slice(0, 150) : "";
  // A department's working-time plan (e.g. a weekly livestream): when and where, plus the members
  // taking part. Each member then picks, once, a day in the plan's week to leave early or come in late
  // versus the standard 08:30–17:30 (see choosePlanAdjustment).
  let plan = null;
  if (type === "schedule-change") {
    const textOf = (value, max) => String(value ?? "").trim().slice(0, max);
    const isTime = (value) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
    const workStart = "08:30";
    const workEnd = "17:30";
    let rawMembers = payload.planMembers;
    if (typeof rawMembers === "string") {
      try { rawMembers = JSON.parse(rawMembers || "[]"); } catch { rawMembers = null; }
    }
    const seenMembers = new Set();
    const members = Array.isArray(rawMembers) && rawMembers.length <= 100 ? rawMembers.map((item) => {
      const member = users.get(String(item?.id || ""));
      if (!member || member.status !== "active" || seenMembers.has(member.id)) return null;
      seenMembers.add(member.id);
      return { id: member.id, name: member.name || member.email, adjustment: "", date: "", time: "" };
    }) : null;
    plan = {
      department: textOf(payload.planDepartment, 100),
      timeFrom: textOf(payload.planTimeFrom, 5),
      timeTo: textOf(payload.planTimeTo, 5),
      location: textOf(payload.planLocation, 200),
      otherStaff: textOf(payload.planOtherStaff, 200),
      workStart,
      workEnd,
      members,
    };
    const planError = !subject ? "Vui lòng nhập tên kế hoạch (ví dụ: Livestream tuần)."
      : !/^\d{4}-\d{2}-\d{2}$/.test(date) ? "Vui lòng chọn ngày thực hiện."
      : !plan.department ? "Vui lòng nhập bộ phận đề xuất."
      : !isTime(plan.timeFrom) || !isTime(plan.timeTo) || plan.timeTo <= plan.timeFrom ? "Vui lòng nhập khung giờ dự kiến hợp lệ (giờ kết thúc sau giờ bắt đầu)."
      : !plan.location ? "Vui lòng nhập địa điểm thực hiện."
      : !members ? "Danh sách thành viên không hợp lệ."
      : !members.length ? "Vui lòng chọn ít nhất một thành viên tham gia."
      : members.includes(null) ? "Có thành viên không hợp lệ hoặc bị chọn trùng."
      : "";
    if (planError) return send(res, 400, planError);
  }
  let paymentTemplateFields = {};
  if (type === "payment" && (Object.hasOwn(payload, "paymentItems") || Object.hasOwn(payload, "paymentTemplateVersion"))) {
    try {
      paymentTemplateFields = paymentDocumentData.validate(payload);
    } catch (error) {
      return send(res, 400, error.message);
    }
  }
  const category = paymentTemplateFields.category ?? String(payload.category || "").trim().slice(0, 200);
  const amount = paymentTemplateFields.amount ?? String(payload.amount || "").trim();
  const reason = String(payload.reason || paymentTemplateFields.category || "").trim().slice(0, 1000);
  const paymentFileName = String(payload.paymentFileName || "").trim().slice(0, 180);
  const paymentFileType = String(payload.paymentFileType || "").trim().slice(0, 120);
  const paymentFileData = typeof payload.paymentFileData === "string" ? payload.paymentFileData : "";
  // Half-day proposals may carry one supporting document (image, PDF or office file).
  const evidenceFileName = type === "half-day" ? String(payload.evidenceFileName || "").replace(/[\u0000-\u001f"<>|*?:\\/]/g, "").trim().slice(0, 180) : "";
  const evidenceFileData = type === "half-day" && typeof payload.evidenceFileData === "string" ? payload.evidenceFileData : "";
  const evidenceMime = /^data:([^;,]*)[;,]/.exec(evidenceFileData)?.[1] || "";
  const validEvidence = (!evidenceFileName && !evidenceFileData) || (evidenceFileName && evidenceFileData.length <= 9.5 * 1024 * 1024 && /^(image\/(jpeg|png|gif|webp|heic|heif)|application\/(pdf|msword|vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet)|vnd\.ms-excel))$/.test(evidenceMime));
  const multipleLeave = ["leave", "unauthorized-leave", "other"].includes(type) && dateFrom && dateTo;
  const hasLateProof = type === "late" && typeof payload.latePhotoData === "string" && payload.latePhotoData.startsWith("data:image/") && payload.latePhotoData.length <= 7 * 1024 * 1024 && Number.isFinite(Number(payload.latitude)) && Number.isFinite(Number(payload.longitude));
  const validPayment = type === "payment" && category && /^\d+(\.\d{1,2})?$/.test(amount) && Number(amount) > 0;
  const validPaymentFile = type === "payment" && ((!paymentFileName && !paymentFileData) || (paymentFileName && paymentFileData.startsWith("data:") && paymentFileData.length <= 9.5 * 1024 * 1024));
  if (type === "other" && !subject) return send(res, 400, "Vui lòng nhập tên đề xuất (ví dụ: Đi công tác).");
  if (type === "half-day" && !["half-day-morning", "half-day-afternoon"].includes(halfDayPeriod)) return send(res, 400, "Vui lòng chọn buổi sáng hoặc buổi chiều.");
  if (!validEvidence) return send(res, 400, "Chứng từ phải là ảnh, PDF, Word hoặc Excel và không quá 7MB.");
  if (type === "late" && !/^\d{2}:\d{2}$/.test(time)) return send(res, 400, "Vui lòng nhập giờ dự kiến đến công ty.");
  if (!allowedTypes.includes(type) || (!/^\d{4}-\d{2}-\d{2}$/.test(date) && !multipleLeave) || (multipleLeave && (!/^\d{4}-\d{2}-\d{2}$/.test(dateFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(dateTo) || dateTo < dateFrom)) || (time && !/^\d{2}:\d{2}$/.test(time)) || !reason || (type === "late" && !hasLateProof) || (type === "payment" && (!validPayment || !validPaymentFile))) return send(res, 400, type === "late" ? "Đề xuất đi trễ cần có ảnh và vị trí xác nhận." : "Vui lòng nhập đầy đủ thông tin đề xuất.");
  const paymentFlow = payload.paymentFlow === "accountant" ? "accountant" : "ceo";
  // Đơn xin nghỉ phép không lương: chức vụ, bộ phận và công việc còn dở dang của người làm đơn.
  // Các đơn cá nhân còn ghi chức vụ, bộ phận (không bắt buộc) để in theo mẫu giấy của công ty.
  const letterInfo = ["late", "early-leave", "half-day", "leave", "other", "unauthorized-leave"].includes(type) ? Object.fromEntries([
    ["position", String(payload.position || "").trim().slice(0, 120)],
    ["department", String(payload.department || "").trim().slice(0, 120)],
  ].filter(([, value]) => value)) : null;
  const unpaidLeave = type === "unauthorized-leave" ? {
    ...letterInfo,
    pendingWork: String(payload.pendingWork || "").trim().slice(0, 1500),
  } : letterInfo;
  if (type === "unauthorized-leave" && (!unpaidLeave.position || !unpaidLeave.department)) return send(res, 400, "Vui lòng nhập chức vụ và bộ phận.");
  if (type === "unauthorized-leave" && !unpaidLeave.pendingWork) return send(res, 400, "Vui lòng nhập các công việc còn dở dang và hướng giải quyết.");
  const proposal = { id: crypto.randomUUID(), userId: getAttendanceUserKey(currentUser), userName: currentUser.name || currentUser.email, type, date, ...(multipleLeave ? { dateFrom, dateTo } : {}), ...(type === "half-day" ? { attendanceType: halfDayPeriod, ...(evidenceFileName ? { evidenceFileName, evidenceFileType: evidenceMime, evidenceFileData } : {}) } : {}), ...(["other", "schedule-change"].includes(type) ? { subject } : {}), ...(plan ? { plan } : {}), ...(unpaidLeave || {}), ...(type === "payment" ? { paymentFlow, paymentStage: paymentFlow === "accountant" ? "accounting" : "management", category, amount, paymentFileName, paymentFileType, paymentFileData, ...paymentTemplateFields } : {}), time, ...(type === "late" ? { latePhotoData: payload.latePhotoData, latitude: Number(payload.latitude), longitude: Number(payload.longitude) } : {}), reason, status: "pending", createdAt: new Date().toISOString() };
  // Working-time plans are reports for Admin/CEO/HCNS to note: no one approves them. They reach them only
  // after the members have picked their days (see submitPlanIfReady).
  if (type === "schedule-change") proposal.status = "collecting";
  const proposals = getProposals();
  // A double tap or a network retry must not create a second proposal (and a second Zalo message).
  const duplicate = proposals.find((item) => item.userId === proposal.userId && ["pending", "submitted", "collecting"].includes(item.status) && item.type === proposal.type
    && item.date === proposal.date && (item.dateTo || "") === (proposal.dateTo || "") && (item.time || "") === (proposal.time || "")
    && item.reason === proposal.reason && (item.subject || "") === (proposal.subject || "") && String(item.amount ?? "") === String(proposal.amount ?? "")
    && Date.now() - Date.parse(item.createdAt) < 2 * 60 * 1000);
  if (duplicate) {
    console.warn(`Duplicate proposal submission ignored for proposal ${duplicate.id}.`);
    return sendJson(res, 200, { proposal: attachments.withUrls(duplicate), duplicate: true });
  }
  if (allowedTypes.includes(type)) {
    proposal.signatureData = signatureData;
    proposal.signatureName = signatureName;
  }
  const { proposal: lightProposal } = attachments.externalize(proposal);
  proposals.unshift(lightProposal);
  saveProposals(proposals);
  publishProposalEvent(lightProposal);
  if (lightProposal.status !== "collecting") sendProposalCreatedPush(lightProposal).catch((error) => console.error("Proposal-created push failed:", error.code || "unknown"));
  if (lightProposal.status === "pending") sendZaloReviewNotification(lightProposal).catch((error) => console.error("Zalo proposal-created notification failed:", error.message));
  sendJson(res, 201, { proposal: attachments.withUrls(lightProposal) });
}

function serveAttendanceOverview(req, res) {
  const currentUser = getCurrentUser(req);
  if (!isManagementUser(currentUser)) return send(res, 403, "Forbidden");
  const requestUrl = new URL(req.url, `http://${req.headers.host}`);
  const month = /^\d{4}-\d{2}$/.test(requestUrl.searchParams.get("month") || "") ? requestUrl.searchParams.get("month") : getLocalDateKey().slice(0, 7);
  // The online report can ask for any day range (up to a year) instead of a whole month.
  const from = requestUrl.searchParams.get("from") || "";
  const to = requestUrl.searchParams.get("to") || "";
  const range = /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to && Date.parse(to) - Date.parse(from) <= 366 * 86400000 ? { from, to } : null;
  const attendance = peekAttendance();
  const overview = [...users.values()].filter((user) => user.status === "active").map((user) => ({
    id: user.id,
    name: user.name || user.email,
    email: user.email,
    picture: user.picture || "",
    records: Object.fromEntries(Object.entries(attendance[user.id] || {}).filter(([date]) => (range ? date >= range.from && date <= range.to : date.startsWith(month)))),
  }));
  const proposals = peekProposals();
  const lateProposalReviews = proposals
    .filter((proposal) => proposal.type === "late" && ["approved", "rejected"].includes(proposal.status) && proposal.date?.startsWith(month))
    .map(({ userId, date, status }) => ({ userId, date, status }));
  const reportKey = ["online", "late"].includes(requestUrl.searchParams.get("report")) ? requestUrl.searchParams.get("report") : "overview";
  sendJson(res, 200, {
    month, users: overview, lateProposalReviews,
    reportNotificationSnapshot: { accountId: getAttendanceUserKey(currentUser), reportKey, items: getReportNotificationReports(currentUser)[reportKey] },
  });
}

async function updateAttendance(req, res) {
  const currentUser = getCurrentUser(req);
  if (!currentUser) return send(res, 401, "Unauthorized");
  if (currentUser.status !== "active") return send(res, 403, "Tài khoản chưa được phép chấm công.");
  let body = "";
  for await (const chunk of req) body += chunk;
  const payload = JSON.parse(body || "{}");
  const action = payload.action;
  const mode = payload.mode === "online" ? "online" : "office";
  const attendanceType = ["full-day", "half-day-morning", "half-day-afternoon"].includes(payload.attendanceType) ? payload.attendanceType : "full-day";
  if (!['check-in', 'check-out'].includes(action)) return send(res, 400, "Hành động không hợp lệ");
  const userKey = getAttendanceUserKey(currentUser);
  const dateKey = getLocalDateKey();
  const attendance = getAttendance();
  const userRecords = attendance[userKey] || {};
  const record = userRecords[dateKey] || { date: dateKey, status: "working" };
  // Check-out follows the office chosen at check-in, whatever page it is sent from.
  const site = action === "check-in" ? (mode === "office" ? normalizeAttendanceSite(payload.site) : "q4") : normalizeAttendanceSite(record.site);
  let siteProof = null;
  if (needsOfficeNetwork(action, mode, record)) {
    // Quận 4 needs no check (neither GPS nor office network); other offices are checked by their GPS point.
    const point = site === "q4" ? null : getAttendanceSites().sites[site];
    const label = ATTENDANCE_SITES[site].label;
    if (point) {
      const result = checkSiteLocation(point, label, payload.location);
      if (result.message) return sendJson(res, 403, { message: result.message });
      siteProof = result.proof;
    } else if (site !== "q4") {
      return sendJson(res, 403, { message: `Admin/CEO chưa lưu vị trí chấm công ${label}.` });
    }
  }
  const now = new Date().toISOString();
  if (action === "check-in") {
    if (record.checkIn) return sendJson(res, 409, { message: "Bạn đã check-in hôm nay.", record });
    if (mode === "online" && (!payload.onlineProof?.photoCapturedAt || typeof payload.onlineProof.photoData !== "string" || !payload.onlineProof.photoData.startsWith("data:image/"))) return send(res, 400, "Vui lòng chụp ảnh trước khi check-in online.");
    if (mode === "online") {
      const { latitude, longitude } = payload.onlineProof;
      const hasLocation = latitude != null || longitude != null;
      if (hasLocation && (latitude == null || longitude == null || latitude === "" || longitude === "" || !Number.isFinite(Number(latitude)) || !Number.isFinite(Number(longitude)))) return send(res, 400, "Vị trí chia sẻ không hợp lệ.");
    }
    if (mode === "office") {
      const currentMinutes = getLocalMinutes();
      const shift = getAttendanceShift(site, attendanceType);
      if (currentMinutes < shift.checkInFrom || currentMinutes > shift.checkInTo) {
        return send(res, 400, `Khung giờ check-in cho ca này là ${formatShiftTime(shift.checkInFrom)}–${formatShiftTime(shift.checkInTo)}.`);
      }
    }
    record.checkIn = now;
    record.status = "working";
    record.workMode = mode;
    record.attendanceType = mode === "office" ? attendanceType : "full-day";
    if (site === "q4") delete record.site;
    else record.site = site;
    if (siteProof) record.siteCheckIn = siteProof;
    else delete record.siteCheckIn;
    const lateThreshold = getAttendanceShift(site, record.attendanceType).lateAfter;
    record.lateMinutes = Math.max(0, getLocalMinutes() - lateThreshold);
    record.late = record.lateMinutes > 0;
    if (!record.late) delete record.lateMinutes;
    if (mode === "online") {
      const { photoCapturedAt, photoData, latitude, longitude, accuracy } = payload.onlineProof;
      record.onlineProof = { photoCapturedAt, photoData: attendancePhotos.store(photoData) || photoData };
      if (latitude != null && longitude != null) Object.assign(record.onlineProof, { latitude: Number(latitude), longitude: Number(longitude), accuracy: Number(accuracy) || null });
    }
    else delete record.onlineProof;
  } else {
    if (!record.checkIn) return send(res, 400, "Bạn chưa check-in hôm nay");
    if (record.checkOut) return sendJson(res, 409, { message: "Bạn đã check-out hôm nay.", record });
    const workReportBlock = workReports.checkoutBlock(currentUser);
    if (workReportBlock) return sendJson(res, 409, { message: workReportBlock, needsWorkReport: true });
    const checkoutMinutes = getCheckoutMinutes(currentUser.role, site, record.attendanceType, record.workMode);
    if (getLocalMinutes() < checkoutMinutes) return send(res, 400, `Bạn chỉ có thể check-out từ ${formatShiftTime(checkoutMinutes)}.`);
    record.checkOut = now;
    if (siteProof) record.siteCheckOut = siteProof;
    record.status = "completed";
  }
  userRecords[dateKey] = record;
  attendance[userKey] = userRecords;
  saveAttendance(attendance);
  sendJson(res, 200, { record });
}

// Admin/CEO can clear a wrongful late mark; the day still counts as worked.
async function waiveAttendanceLate(req, res) {
  const currentUser = getCurrentUser(req);
  if (!isManagementUser(currentUser) || currentUser.status !== "active") return send(res, 403, "Chỉ Admin/CEO được bỏ đi trễ.");
  let body = "";
  for await (const chunk of req) body += chunk;
  const payload = JSON.parse(body || "{}");
  const userId = String(payload.userId || "");
  const date = String(payload.date || "");
  if (!users.has(userId) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return send(res, 400, "Dữ liệu không hợp lệ.");
  const attendance = getAttendance();
  const record = attendance[userId]?.[date];
  if (!record?.late) return send(res, 404, "Không tìm thấy lần đi trễ này.");
  record.lateWaived = { minutes: record.lateMinutes ?? null, by: getAttendanceUserKey(currentUser), at: new Date().toISOString() };
  record.late = false;
  delete record.lateMinutes;
  saveAttendance(attendance);
  sendJson(res, 200, { record });
}

async function updateAttendanceOverviewStatus(req, res) {
  const currentUser = getCurrentUser(req);
  if (!isManagementUser(currentUser)) return send(res, 403, "Forbidden");
  let body = "";
  for await (const chunk of req) body += chunk;
  const payload = JSON.parse(body || "{}");
  const userId = String(payload.userId || "");
  const date = String(payload.date || "");
  const status = String(payload.status || "");
  if (!users.has(userId) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !["absent", "present", "half-day", "working", "leave", "unauthorized-leave", "other", "online"].includes(status)) return send(res, 400, "Dữ liệu trạng thái không hợp lệ");
  const attendance = getAttendance();
  const records = attendance[userId] || {};
  const record = records[date] || { date };
  // The proposal name only belongs to a day an approved "other" proposal marked.
  if (status !== "other" || record.status !== "other") delete record.otherSubject;
  // A day marked as worked counts only once it has both times; missing ones take the shift's start and end (Vietnam time).
  const completeByAdmin = () => {
    const shift = getAttendanceShift(record.site, record.attendanceType);
    const at = (minutes) => new Date(`${date}T${formatShiftTime(minutes)}:00+07:00`).toISOString();
    if (!record.checkIn) { record.checkIn = at(shift.lateAfter); record.checkInByAdmin = true; }
    if (!record.checkOut) { record.checkOut = at(shift.checkOutFrom); record.checkOutByAdmin = true; }
    record.status = "completed";
  };
  if (status === "present") {
    record.workMode = "office";
    record.attendanceType = "full-day";
    delete record.onlineProof;
    completeByAdmin();
  } else if (status === "half-day") {
    record.workMode = "office";
    record.attendanceType = record.attendanceType === "half-day-afternoon" ? "half-day-afternoon" : "half-day-morning";
    delete record.onlineProof;
    completeByAdmin();
  } else if (status === "working") {
    // Checked in, no check-out yet: a missing check-in takes the shift start; any check-out is removed.
    if (!["office", "online"].includes(record.workMode)) record.workMode = "office";
    record.attendanceType ||= "full-day";
    if (!record.checkIn) {
      const shift = getAttendanceShift(record.site, record.attendanceType);
      record.checkIn = new Date(`${date}T${formatShiftTime(shift.lateAfter)}:00+07:00`).toISOString();
      record.checkInByAdmin = true;
    }
    delete record.checkOut;
    delete record.checkOutByAdmin;
    delete record.halfDayApproved;
    record.status = "working";
  } else if (status === "absent") {
    record.status = "absent";
    delete record.checkIn;
    delete record.checkOut;
    delete record.checkInByAdmin;
    delete record.checkOutByAdmin;
    delete record.workMode;
    delete record.attendanceType;
    delete record.onlineProof;
  } else {
    record.status = status;
    delete record.checkIn;
    delete record.checkOut;
    delete record.checkInByAdmin;
    delete record.checkOutByAdmin;
    delete record.attendanceType;
    if (status === "online") record.workMode = "online";
    else delete record.workMode;
    delete record.onlineProof;
  }
  records[date] = record;
  attendance[userId] = records;
  saveAttendance(attendance);
  sendJson(res, 200, { record });
}

function getOrganizationChart() {
  try {
    const chart = JSON.parse(fs.readFileSync(organizationChartPath, "utf8"));
    return Array.isArray(chart.nodes) ? chart.nodes : [];
  } catch (error) {
    if (error.code !== "ENOENT") console.error(error);
    return [];
  }
}

function getOrganizationProfiles() {
  try {
    return JSON.parse(fs.readFileSync(organizationProfilesPath, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") console.error(error);
    return {};
  }
}

// Thành viên sơ đồ tổ chức (có ảnh đại diện bên trong): đọc file một lần, dùng lại tới khi file đổi.
const organizationMembersStore = createJsonFileCache(organizationMembersPath, { missing: {}, prepare: (data) => (data && typeof data === "object" && !Array.isArray(data) ? data : {}) });

// Bản sao riêng: được sửa rồi lưu bằng organizationMembersStore.write.
function getOrganizationMembers() {
  try {
    return organizationMembersStore.get();
  } catch (error) {
    console.error(error);
    return {};
  }
}

// Bản dùng chung, CHỈ ĐỌC: cho danh sách, sơ đồ, ảnh đại diện.
function peekOrganizationMembers() {
  try {
    return organizationMembersStore.peek();
  } catch (error) {
    console.error(error);
    return {};
  }
}

// Ảnh thu nhỏ cho sơ đồ (mặt người hiện 19–31px): cạnh ngắn 96px, JPEG vài KB thay vì ảnh gốc hàng trăm KB.
// Lưu trên đĩa theo dấu vân tay nội dung ảnh gốc nên không bao giờ cần làm lại; làm trong tiến trình con (mupdf).
const AVATAR_THUMB_EDGE = 96;
const avatarThumbsDirectory = path.join(dataDirectory, "organization-avatar-thumbs");
const avatarHashes = new WeakMap();
const avatarThumbJobs = new Map();
function avatarHash(member) {
  let hash = avatarHashes.get(member);
  if (!hash) {
    hash = crypto.createHash("sha256").update(String(member.avatar || "")).digest("hex").slice(0, 16);
    avatarHashes.set(member, hash);
  }
  return hash;
}
function avatarThumbPath(hash) {
  return path.join(avatarThumbsDirectory, `${hash}-${AVATAR_THUMB_EDGE}.jpg`);
}
// Ảnh thu nhỏ dùng chung (ảnh chấm công online...): làm trong tiến trình phụ, mỗi file đích chỉ làm một lần cùng lúc.
const thumbnailJobs = new Map();
// Tối đa 2 tiến trình làm ảnh cùng lúc: mở danh sách nhiều ảnh lần đầu không được làm máy chủ hết bộ nhớ.
const THUMBNAIL_WORKERS = 2;
let thumbnailWorkersBusy = 0;
const thumbnailQueue = [];
function withThumbnailSlot(work) {
  return new Promise((resolve) => {
    const run = () => {
      thumbnailWorkersBusy++;
      work().then(resolve, () => resolve(false)).finally(() => {
        thumbnailWorkersBusy--;
        thumbnailQueue.shift()?.();
      });
    };
    if (thumbnailWorkersBusy < THUMBNAIL_WORKERS) run();
    else thumbnailQueue.push(run);
  });
}
function makeThumbnailFile(bytes, mime, target, edge) {
  if (fs.existsSync(target)) return Promise.resolve(true);
  if (thumbnailJobs.has(target)) return thumbnailJobs.get(target);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const job = withThumbnailSlot(() => new Promise((resolve) => {
    const child = require("node:child_process").fork(path.join(__dirname, "avatar-thumbnail-worker.js"), [], { execArgv: ["--max-old-space-size=192"], stdio: ["ignore", "inherit", "inherit", "ipc"] });
    let settled = false;
    const finish = (ok, reason) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (!child.killed) child.kill();
      if (!ok && reason) console.warn("Thumbnail skipped:", reason);
      thumbnailJobs.delete(target);
      resolve(ok && fs.existsSync(target));
    };
    const timer = setTimeout(() => finish(false, "timeout"), 20000);
    child.once("message", (message) => finish(Boolean(message?.ok), message?.error));
    child.once("error", (error) => finish(false, error.message));
    child.once("exit", (code) => finish(code === 0, code === 0 ? "" : `exit ${code}`));
    child.send({ base64: bytes.toString("base64"), mime, target, edge });
  }));
  thumbnailJobs.set(target, job);
  return job;
}

// Ảnh chấm công online: quản lý xem được mọi ảnh, nhân viên chỉ xem ảnh của mình. ?size=480 trả ảnh thu nhỏ cho danh sách.
async function serveAttendancePhoto(req, res) {
  const currentUser = getCurrentUser(req);
  if (!currentUser || currentUser.status !== "active") return send(res, 403, "Forbidden");
  const requestUrl = new URL(req.url, "http://localhost");
  const name = attendancePhotos.nameOf(decodeURIComponent(requestUrl.pathname));
  const owner = name ? attendancePhotos.ownerOf(peekAttendance(), name) : "";
  if (!owner) return send(res, 404, "Not found");
  if (!isManagementUser(currentUser) && owner !== getAttendanceUserKey(currentUser)) return send(res, 403, "Forbidden");
  const original = attendancePhotos.filePath(name);
  let filePath = original;
  let mime = attendancePhotos.mimeOf(name);
  if (requestUrl.searchParams.get("size") === String(ATTENDANCE_PHOTO_THUMB_EDGE)) {
    const thumb = path.join(attendancePhotoThumbsDirectory, `${path.parse(name).name}-${ATTENDANCE_PHOTO_THUMB_EDGE}.jpg`);
    try {
      if (await makeThumbnailFile(fs.readFileSync(original), mime, thumb, ATTENDANCE_PHOTO_THUMB_EDGE)) {
        filePath = thumb;
        mime = "image/jpeg";
      }
    } catch {}
  }
  fs.stat(filePath, (error, stats) => {
    if (error || !stats.isFile()) return send(res, 404, "Not found");
    // Tên file theo nội dung ảnh: không bao giờ đổi, trình duyệt giữ lâu dài.
    res.writeHead(200, { "Content-Type": mime, "Content-Length": stats.size, "Cache-Control": "private, max-age=31536000, immutable" });
    fs.createReadStream(filePath).on("error", () => res.destroy()).pipe(res);
  });
}

// Trả về đường dẫn file ảnh thu nhỏ (tạo nếu chưa có), hoặc "" nếu ảnh không đọc được.
function ensureAvatarThumbnail(avatar, hash) {
  const target = avatarThumbPath(hash);
  if (fs.existsSync(target)) return Promise.resolve(target);
  if (avatarThumbJobs.has(hash)) return avatarThumbJobs.get(hash);
  const match = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/s.exec(avatar);
  if (!match) return Promise.resolve("");
  fs.mkdirSync(avatarThumbsDirectory, { recursive: true });
  const job = new Promise((resolve) => {
    const child = require("node:child_process").fork(path.join(__dirname, "avatar-thumbnail-worker.js"), [], { execArgv: ["--max-old-space-size=192"], stdio: ["ignore", "inherit", "inherit", "ipc"] });
    let settled = false;
    const finish = (ok, reason) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (!child.killed) child.kill();
      if (!ok && reason) console.warn("Avatar thumbnail skipped:", reason);
      avatarThumbJobs.delete(hash);
      resolve(ok && fs.existsSync(target) ? target : "");
    };
    const timer = setTimeout(() => finish(false, "timeout"), 20000);
    child.once("message", (message) => finish(Boolean(message?.ok), message?.error));
    child.once("error", (error) => finish(false, error.message));
    child.once("exit", (code) => finish(code === 0, code === 0 ? "" : `exit ${code}`));
    child.send({ base64: match[2], mime: match[1], target, edge: AVATAR_THUMB_EDGE });
  });
  avatarThumbJobs.set(hash, job);
  return job;
}
// Sau khi khởi động: làm sẵn ảnh thu nhỏ cho mọi ảnh đại diện cũ (lần lượt, nền) và xoá ảnh thu nhỏ không còn dùng.
async function prepareAvatarThumbnails() {
  const wanted = new Map();
  for (const members of Object.values(peekOrganizationMembers())) {
    for (const member of Array.isArray(members) ? members : []) {
      if (String(member.avatar || "").startsWith("data:image/")) wanted.set(avatarHash(member), member.avatar);
    }
  }
  let made = 0;
  for (const [hash, avatar] of wanted) {
    if (fs.existsSync(avatarThumbPath(hash))) continue;
    if (await ensureAvatarThumbnail(avatar, hash)) made++;
  }
  try {
    for (const name of fs.readdirSync(avatarThumbsDirectory)) {
      if (!wanted.has(name.split("-")[0])) fs.rmSync(path.join(avatarThumbsDirectory, name), { force: true });
    }
  } catch (error) {
    if (error.code !== "ENOENT") console.error("Avatar thumbnail cleanup failed:", error.message);
  }
  if (made) console.log(`Avatar thumbnails prepared: ${made}`);
  // Dọn ảnh chấm công online không còn bản ghi nào dùng.
  const removedPhotos = attendancePhotos.removeUnused(peekAttendance());
  if (removedPhotos) console.log(`Unused attendance photos removed: ${removedPhotos}`);
}

function isValidOrganizationNodeId(nodeId) {
  const id = String(nodeId || "").trim();
  return id !== "" && id !== "null" && id !== "undefined";
}

function serveOrganizationMembers(req, res, nodeId) {
  const currentUser = getCurrentUser(req);
  if (!currentUser || currentUser.status !== "active") return send(res, 403, "Forbidden");
  if (!isValidOrganizationNodeId(nodeId)) return sendJson(res, 200, { members: [] });
  sendJson(res, 200, { members: peekOrganizationMembers()[nodeId] || [] });
}

// Org chart overview: head count plus up to five faces per node. Data-URL avatars are
// served separately so the chart never downloads megabytes of base64 in one response.
function organizationAvatarUrl(nodeId, member) {
  const avatar = String(member.avatar || "");
  if (/^https?:\/\//i.test(avatar)) return avatar;
  if (!avatar.startsWith("data:image/")) return "";
  return `/api/organization-member-avatar/${encodeURIComponent(nodeId)}/${encodeURIComponent(member.id)}?v=${avatarHash(member)}&size=${AVATAR_THUMB_EDGE}`;
}

function serveOrganizationMembersSummary(req, res) {
  const currentUser = getCurrentUser(req);
  if (!currentUser || currentUser.status !== "active") return send(res, 403, "Forbidden");
  const summary = {};
  Object.entries(peekOrganizationMembers()).forEach(([nodeId, members]) => {
    if (!Array.isArray(members) || !members.length) return;
    const active = members.filter((member) => (member.status || "working") !== "former");
    summary[nodeId] = {
      count: active.length,
      people: active.slice(0, 5).map((member) => ({ name: String(member.name || ""), title: String(member.title || ""), avatar: organizationAvatarUrl(nodeId, member) })),
    };
  });
  sendJson(res, 200, { summary });
}

async function serveOrganizationMemberAvatar(req, res, avatarPath) {
  const currentUser = getCurrentUser(req);
  if (!currentUser || currentUser.status !== "active") return send(res, 403, "Forbidden");
  const [pathPart, query = ""] = avatarPath.split("?");
  const [nodeId, memberId] = pathPart.split("/").map((part) => decodeURIComponent(part || ""));
  const member = (peekOrganizationMembers()[nodeId] || []).find((item) => item.id === memberId);
  const match = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/is.exec(String(member?.avatar || ""));
  if (!match) return send(res, 404, "Not found");
  const params = new URLSearchParams(query);
  // Đường dẫn có ?v=<dấu vân tay ảnh> nên trình duyệt được giữ lâu; đổi ảnh là đổi đường dẫn.
  const cacheControl = params.get("v") === avatarHash(member) ? "private, max-age=2592000, immutable" : "private, max-age=86400";
  if (params.get("size") === String(AVATAR_THUMB_EDGE)) {
    const thumbnail = await ensureAvatarThumbnail(member.avatar, avatarHash(member));
    if (thumbnail) {
      const data = fs.readFileSync(thumbnail);
      res.writeHead(200, { "Content-Type": "image/jpeg", "Content-Length": data.length, "Cache-Control": cacheControl });
      return res.end(data);
    }
  }
  const data = Buffer.from(match[2], "base64");
  res.writeHead(200, { "Content-Type": match[1], "Content-Length": data.length, "Cache-Control": cacheControl });
  res.end(data);
}

async function updateOrganizationMember(req, res, nodeId) {
  const currentUser = getCurrentUser(req);
  if (!isManagementUser(currentUser) || currentUser.status !== "active") return send(res, 403, "Forbidden");
  let body = "";
  for await (const chunk of req) body += chunk;
  const payload = JSON.parse(body || "{}");
  const member = payload.member || {};
  if (!String(member.name || "").trim()) return send(res, 400, "Thành viên cần có họ tên");
  const nodeName = String(payload.nodeName || "").trim().slice(0, 120);
  if (!isValidOrganizationNodeId(nodeId)) {
    if (!nodeName) return send(res, 400, "Thiếu tên vị trí cần lưu thành viên.");
    const chart = { nodes: getOrganizationChart(), freeLines: [] };
    try {
      const saved = JSON.parse(fs.readFileSync(organizationChartPath, "utf8"));
      if (Array.isArray(saved.freeLines)) chart.freeLines = saved.freeLines;
    } catch (error) {
      if (error.code !== "ENOENT") console.error(error);
    }
    const existingNode = chart.nodes.find((node) => node.name.trim().toLowerCase() === nodeName.toLowerCase());
    if (existingNode) {
      nodeId = existingNode.id;
    } else {
      nodeId = crypto.randomUUID();
      chart.nodes.push({ id: nodeId, parentId: null, name: nodeName, role: "", staff: 0, x: 120 + chart.nodes.length * 190, y: 120, width: 165, height: 100 });
      fs.writeFileSync(organizationChartPath, JSON.stringify(chart, null, 2));
    }
  }
  const avatar = String(member.avatar || "").trim();
  const startDate = String(member.startDate || "").trim();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: applicationTimeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  if (startDate && (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || startDate > today)) return send(res, 400, "Ngày bắt đầu không hợp lệ.");
  if (avatar && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(avatar) && !/^https?:\/\//.test(avatar)) return send(res, 400, "Ảnh đại diện không hợp lệ");
  if (Buffer.byteLength(avatar, "utf8") > 7 * 1024 * 1024) return send(res, 413, "Ảnh đại diện không được vượt quá 5 MB");
  const membersByNode = getOrganizationMembers();
  const members = membersByNode[nodeId] || [];
  const existingMember = members.find((item) => item.id === String(member.id || ""));
  const cleanMember = {
    id: String(member.id || crypto.randomUUID()),
    name: String(member.name).trim().slice(0, 120),
    title: String(member.title || "").trim().slice(0, 120),
    avatar: avatar.slice(0, 7 * 1024 * 1024),
    email: String(member.email || "").trim().slice(0, 160),
    phone: String(member.phone || "").trim().slice(0, 40),
    startDate,
    ...(startDate || !existingMember?.workYears ? {} : { workYears: Math.max(0, Math.min(80, Number(existingMember.workYears) || 0)) }),
    status: ["working", "leave", "former"].includes(member.status) ? member.status : "working",
    description: String(member.description || "").trim().slice(0, 1000),
  };
  const index = members.findIndex((item) => item.id === cleanMember.id);
  if (index === -1) members.push(cleanMember);
  else members[index] = cleanMember;
  membersByNode[nodeId] = members;
  organizationMembersStore.write(membersByNode);
  if (cleanMember.avatar.startsWith("data:image/")) ensureAvatarThumbnail(cleanMember.avatar, avatarHash(cleanMember)).catch(() => {});
  sendJson(res, 200, { member: cleanMember, members, nodeId });
}

function deleteOrganizationMember(req, res, nodeId, memberId) {
  const currentUser = getCurrentUser(req);
  if (!isManagementUser(currentUser) || currentUser.status !== "active") return send(res, 403, "Forbidden");
  const membersByNode = getOrganizationMembers();
  const members = membersByNode[nodeId] || [];
  const nextMembers = members.filter((member) => member.id !== memberId);
  if (nextMembers.length === members.length) return send(res, 404, "Không tìm thấy thành viên");
  membersByNode[nodeId] = nextMembers;
  organizationMembersStore.write(membersByNode);
  sendJson(res, 200, { members: nextMembers });
}

function serveOrganizationProfile(req, res, nodeId) {
  const currentUser = getCurrentUser(req);
  if (!currentUser || currentUser.status !== "active") return send(res, 403, "Forbidden");
  sendJson(res, 200, { profile: getOrganizationProfiles()[nodeId] || null });
}

async function updateOrganizationProfile(req, res, nodeId) {
  const currentUser = getCurrentUser(req);
  if (!isManagementUser(currentUser) || currentUser.status !== "active") return send(res, 403, "Forbidden");
  let body = "";
  for await (const chunk of req) body += chunk;
  const payload = JSON.parse(body || "{}");
  const profiles = getOrganizationProfiles();
  profiles[nodeId] = {
    title: String(payload.title || "").trim().slice(0, 120),
    email: String(payload.email || "").trim().slice(0, 160),
    phone: String(payload.phone || "").trim().slice(0, 40),
    location: String(payload.location || "").trim().slice(0, 160),
    description: String(payload.description || "").trim().slice(0, 1000),
    updatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(organizationProfilesPath, JSON.stringify(profiles, null, 2));
  sendJson(res, 200, { profile: profiles[nodeId] });
}

function serveOrganizationChart(req, res) {
  const currentUser = getCurrentUser(req);
  if (!currentUser || currentUser.status !== "active") return send(res, 403, "Forbidden");
  let chart = {};
  try { chart = JSON.parse(fs.readFileSync(organizationChartPath, "utf8")); } catch {}
  sendJson(res, 200, {
    nodes: Array.isArray(chart.nodes) ? chart.nodes : [],
    freeLines: Array.isArray(chart.freeLines) ? chart.freeLines : [],
  });
}

async function updateOrganizationChart(req, res) {
  const currentUser = getCurrentUser(req);
  if (!isManagementUser(currentUser) || currentUser.status !== "active") return send(res, 403, "Forbidden");
  let body = "";
  for await (const chunk of req) body += chunk;
  const payload = JSON.parse(body || "{}");
  const nodes = payload.nodes;
  const freeLines = Array.isArray(payload.freeLines) ? payload.freeLines : [];
  if (!Array.isArray(nodes) || nodes.length > 100) return send(res, 400, "Dữ liệu sơ đồ không hợp lệ");
  if (freeLines.length > 2000) return send(res, 400, "Số lượng đoạn nối quá lớn");
  const cleanNodes = nodes.map((node) => ({
    id: String(node.id || ""),
    parentId: node.parentId ? String(node.parentId) : null,
    name: String(node.name || "").trim().slice(0, 120),
    role: String(node.role || "").trim().slice(0, 120),
    staff: Math.max(0, Math.min(99999, Number(node.staff) || 0)),
    x: Math.max(0, Math.min(10000, Number(node.x) || 0)),
    y: Math.max(0, Math.min(10000, Number(node.y) || 0)),
    width: Math.max(140, Math.min(360, Number(node.width) || 165)),
    height: Math.max(58, Math.min(260, Number(node.height) || 100)),
    ...(typeof node.color === "string" && /^#[0-9a-f]{6}$/i.test(node.color) ? { color: node.color } : {}),
    ...(["above", "left", "right"].includes(node.placement) ? { placement: node.placement === "above" ? "right" : node.placement } : {}),
    ...(Array.isArray(node.connections) ? { connections: node.connections.map((id) => String(id)).slice(0, 100) } : {}),
  }));
  const cleanFreeLines = freeLines.map((line) => ({
    x1: Math.max(0, Math.min(10000, Number(line.x1) || 0)),
    y1: Math.max(0, Math.min(10000, Number(line.y1) || 0)),
    x2: Math.max(0, Math.min(10000, Number(line.x2) || 0)),
    y2: Math.max(0, Math.min(10000, Number(line.y2) || 0)),
  }));
  if (cleanNodes.some((node) => !node.id || !node.name)) return send(res, 400, "Mỗi vị trí cần có tên");
  const ids = new Set(cleanNodes.map((node) => node.id));
  if (cleanNodes.some((node) => node.parentId === node.id || (node.parentId && !ids.has(node.parentId)))) return send(res, 400, "Cấp trên không hợp lệ");
  const parents = new Map(cleanNodes.map((node) => [node.id, node.parentId]));
  for (const node of cleanNodes) {
    const visited = new Set([node.id]);
    let parentId = node.parentId;
    while (parentId) {
      if (visited.has(parentId)) return send(res, 400, "Sơ đồ không được có vòng lặp");
      visited.add(parentId);
      parentId = parents.get(parentId) || null;
    }
  }
  fs.writeFileSync(organizationChartPath, JSON.stringify({ nodes: cleanNodes, freeLines: cleanFreeLines }, null, 2));
  sendJson(res, 200, { nodes: cleanNodes, freeLines: cleanFreeLines });
}

// Mở trang cấp quyền Zalo OA (Admin/CEO) — dùng khi refresh token hết hạn (mã -14014).
function startZaloAuth(req, res) {
  const user = getCurrentUser(req);
  if (!user) return redirect(res, `/auth/google?returnTo=${encodeURIComponent("/zalo/connect")}`);
  if (!isManagementUser(user) || user.status !== "active") return send(res, 403, "Chỉ Admin/CEO được kết nối lại Zalo OA.");
  const proto = String(req.headers["x-forwarded-proto"] || "").split(",")[0] || "http";
  const callback = process.env.ZALO_REDIRECT_URI || `${proto}://${req.headers.host}/zalo/oauth/callback`;
  const url = zaloClient.getAuthorizationUrl(callback);
  if (!url) return send(res, 400, "Chưa cấu hình ZALO_APP_ID trên server.");
  return redirect(res, url);
}

async function completeZaloAuth(req, res) {
  const user = getCurrentUser(req);
  if (!isManagementUser(user) || user.status !== "active") {
    return sendJson(res, 403, { message: "Đăng nhập Gusa bằng tài khoản Admin/CEO rồi mở lại liên kết này." });
  }
  const code = new URL(req.url, "http://localhost").searchParams.get("code");
  if (!code) return sendJson(res, 400, { message: "Thiếu mã cấp quyền Zalo." });
  try {
    await zaloClient.exchangeAuthorizationCode(code);
  } catch (error) {
    console.warn(error.message);
    return sendJson(res, 502, { message: error.message });
  }
  return redirect(res, "/interface-settings.html?zalo=connected#zalo-oa");
}

// Keeps the Zalo OA token renewed in the background so Settings always shows the real expiry.
setInterval(() => {
  zaloClient.refreshIfExpiring(60 * 60 * 1000).then((renewed) => {
    if (renewed) console.log("Zalo OA: token renewed in the background.");
  }, (error) => console.error("Zalo scheduled token refresh failed:", error.message));
}, 15 * 60 * 1000).unref();

const server = http.createServer(async (req, res) => {
  try {
    if (req.url.startsWith("/auth/google")) return startGoogleAuth(req, res);
    if (req.url.startsWith("/auth/callback")) return await completeGoogleAuth(req, res);
    if (req.method === "GET" && req.url.startsWith("/zalo/oauth/callback")) return await completeZaloAuth(req, res);
    if (req.method === "GET" && req.url.split("?")[0] === "/zalo/connect") return startZaloAuth(req, res);
    if (req.method === "GET" && req.url === "/api/zalo/status") {
      const currentUser = getCurrentUser(req);
      if (!isManagementUser(currentUser) || currentUser.status !== "active") return send(res, 403, "Forbidden");
      return sendJson(res, 200, zaloClient.getStatus());
    }
    if (req.method === "GET" && req.url === "/api/zalo/resend-candidates") return serveZaloResendCandidates(req, res);
    if (req.method === "POST" && req.url === "/api/zalo/check") {
      const currentUser = getCurrentUser(req);
      if (!isManagementUser(currentUser) || currentUser.status !== "active") return send(res, 403, "Forbidden");
      try {
        await zaloClient.checkConnection();
      } catch (error) {
        console.error("Zalo connection check failed:", error.message);
      }
      return sendJson(res, 200, zaloClient.getStatus());
    }
    if (req.url === "/auth/mobile" && req.method === "POST") return await completeMobileAuth(req, res);
    if (req.url === "/auth/logout") return logout(req, res);
    if (req.url === "/api/me") return serveCurrentUser(req, res);
    if (await productionOrders.handle(req, res)) return;
    if (await recruitment.handle(req, res)) return;
    if (await workReports.handle(req, res)) return;
    if (await mvgsm.handle(req, res)) return;
    if (await documents.handle(req, res)) return;
    if (await salaries.handle(req, res)) return;
    if (await cashVouchers.handle(req, res)) return;
    if (await recruitment.handlePublic(req, res)) return;
    if (req.method === "GET" && req.url === "/api/push/web-config") return serveFirebaseWebConfig(req, res);
    if (req.method === "GET" && req.url === "/api/notifications") return serveNotifications(req, res);
    if (req.method === "GET" && req.url === "/api/menu-visibility") return serveMenuVisibility(req, res);
    if (req.method === "POST" && req.url === "/api/menu-visibility") return await saveMenuVisibility(req, res);
    if (req.method === "GET" && req.url === "/api/announcements") return serveAnnouncements(req, res);
    if (req.method === "POST" && req.url === "/api/announcements") return await createAnnouncement(req, res);
    if (req.method === "PUT" && req.url.startsWith("/api/announcements/")) return await updateAnnouncement(req, res, decodeURIComponent(req.url.slice("/api/announcements/".length)));
    if (req.method === "POST" && req.url === "/api/announcements/images") return await uploadAnnouncementImage(req, res);
    if (req.method === "GET" && req.url.startsWith("/api/announcements/images/")) return serveAnnouncementImage(req, res);
    if (req.method === "POST" && req.url === "/api/announcements/files") return await uploadAnnouncementFile(req, res);
    if (req.method === "GET" && req.url.startsWith("/api/announcements/files/")) return serveAnnouncementFile(req, res);
    if (req.method === "DELETE" && req.url.startsWith("/api/announcements/")) return deleteAnnouncement(req, res, decodeURIComponent(req.url.slice("/api/announcements/".length)));
    if (req.method === "GET" && req.url === "/api/report-notifications") return serveReportNotifications(req, res);
    if (req.url === "/api/push/devices" && req.method === "POST") return await registerPushDevice(req, res);
    if (req.url === "/api/push/devices" && req.method === "DELETE") return await unregisterPushDevice(req, res);
    // Trước "/api/attendance" vì cùng tiền tố.
    if (req.method === "GET" && req.url.startsWith(attendancePhotos.URL_PREFIX)) return await serveAttendancePhoto(req, res);
    if (req.method === "GET" && req.url.startsWith("/api/attendance-overview")) return serveAttendanceOverview(req, res);
    if (req.method === "POST" && req.url === "/api/attendance-overview/status") return await updateAttendanceOverviewStatus(req, res);
    if (req.method === "POST" && req.url === "/api/attendance-overview/late-waive") return await waiveAttendanceLate(req, res);
    if (req.method === "GET" && req.url === "/api/attendance-network") return serveAttendanceNetwork(req, res);
    if (req.method === "POST" && req.url === "/api/attendance-network") return await updateAttendanceNetwork(req, res);
    if (req.method === "GET" && req.url === "/api/attendance-sites") return serveAttendanceSites(req, res);
    if (req.method === "POST" && req.url === "/api/attendance-sites") return await updateAttendanceSites(req, res);
    if (req.method === "GET" && req.url.startsWith("/api/attendance")) return serveAttendance(req, res);
    if (req.method === "POST" && req.url === "/api/attendance") return await updateAttendance(req, res);
    if (req.method === "GET" && req.url === "/api/proposals/events") return serveProposalEvents(req, res);
    if (req.method === "GET" && req.url === "/api/proposals") return serveProposals(req, res);
    if (req.method === "GET" && req.url.startsWith("/api/proposals?")) return serveProposals(req, res);
    if (req.method === "GET" && /^\/api\/proposals\/[^/]+\/document(?:\?|$)/.test(req.url)) return await serveProposalDocument(req, res);
    if (req.method === "GET" && /^\/api\/proposals\/[^/]+\/attachment\/(?:payment|late|evidence)(?:\?|$)/.test(req.url)) return await serveProposalAttachment(req, res);
    if (req.method === "GET" && /^\/api\/proposals\/[^/]+\/signature(?:\?|$)/.test(req.url)) return serveProposalSignature(req, res);
    if (req.method === "POST" && req.url === "/api/proposals") return await createProposal(req, res);
    if (req.method === "POST" && req.url === "/api/proposals/status") return await updateProposalStatus(req, res);
    if (req.method === "POST" && req.url === "/api/proposals/seen") return await markProposalSeen(req, res);
    if (req.method === "GET" && req.url === "/api/plan-assignments") return servePlanAssignments(req, res);
    if (req.method === "POST" && req.url.startsWith("/api/proposals/") && req.url.endsWith("/plan-choice")) {
      return await choosePlanAdjustment(req, res, decodeURIComponent(req.url.slice("/api/proposals/".length, -"/plan-choice".length)));
    }
    if (req.method === "POST" && req.url.startsWith("/api/proposals/") && req.url.endsWith("/plan-swap")) {
      return await handlePlanSwap(req, res, decodeURIComponent(req.url.slice("/api/proposals/".length, -"/plan-swap".length)));
    }
    if (req.method === "POST" && req.url.startsWith("/api/proposals/") && req.url.endsWith("/zalo-resend")) {
      return await resendProposalZalo(req, res, decodeURIComponent(req.url.slice("/api/proposals/".length, -"/zalo-resend".length)));
    }
    if (req.method === "POST" && req.url.startsWith("/api/proposals/") && req.url.endsWith("/cancel")) {
      const proposalId = decodeURIComponent(req.url.slice("/api/proposals/".length, -"/cancel".length));
      return await cancelProposal(req, res, proposalId);
    }
    if (req.method === "DELETE" && req.url.startsWith("/api/proposals/")) {
      const proposalId = decodeURIComponent(req.url.slice("/api/proposals/".length));
      return deleteProposal(req, res, proposalId);
    }
    if (req.method === "GET" && req.url === "/api/payment-template/download") return downloadPaymentTemplate(req, res);
    if (req.method === "GET" && req.url === "/api/payment-template") return servePaymentTemplate(req, res);
    if (req.method === "POST" && req.url === "/api/payment-template") return await updatePaymentTemplate(req, res);
    if (req.method === "GET" && req.url === "/api/proposal-members") return serveProposalMembers(req, res);
    if (req.url === "/api/users") return serveUsers(req, res);
    if (req.method === "DELETE" && req.url.startsWith("/api/users/")) {
      return await deleteUser(req, res, decodeURIComponent(req.url.slice("/api/users/".length)));
    }
    if (req.method === "GET" && req.url === "/api/organization-chart") return serveOrganizationChart(req, res);
    if (req.method === "POST" && req.url === "/api/organization-chart") return await updateOrganizationChart(req, res);
    if (req.method === "GET" && req.url.startsWith("/api/organization-profiles/")) {
      return serveOrganizationProfile(req, res, decodeURIComponent(req.url.slice("/api/organization-profiles/".length)));
    }
    if (req.method === "POST" && req.url.startsWith("/api/organization-profiles/")) {
      return await updateOrganizationProfile(req, res, decodeURIComponent(req.url.slice("/api/organization-profiles/".length)));
    }
    if (req.method === "GET" && req.url === "/api/organization-members-summary") return serveOrganizationMembersSummary(req, res);
    if (req.method === "GET" && req.url.startsWith("/api/organization-member-avatar/")) {
      return await serveOrganizationMemberAvatar(req, res, req.url.slice("/api/organization-member-avatar/".length));
    }
    if (req.method === "GET" && req.url.startsWith("/api/organization-members/")) {
      return serveOrganizationMembers(req, res, decodeURIComponent(req.url.slice("/api/organization-members/".length)));
    }
    if (req.method === "POST" && req.url.startsWith("/api/organization-members/")) {
      return await updateOrganizationMember(req, res, decodeURIComponent(req.url.slice("/api/organization-members/".length)));
    }
    if (req.method === "DELETE" && req.url.startsWith("/api/organization-members/")) {
      const parts = req.url.slice("/api/organization-members/".length).split("/");
      return deleteOrganizationMember(req, res, decodeURIComponent(parts[0]), decodeURIComponent(parts[1] || ""));
    }
    if (req.method === "POST" && req.url === "/api/users/invite") return await inviteUser(req, res);
    if (req.method === "POST" && req.url.startsWith("/api/users/") && req.url.endsWith("/role")) {
      const userId = decodeURIComponent(req.url.slice("/api/users/".length, -"/role".length));
      return await updateUserRole(req, res, userId);
    }
    if (req.method === "POST" && req.url.startsWith("/api/users/") && req.url.endsWith("/status")) {
      const userId = req.url.slice("/api/users/".length, -"/status".length);
      return await updateUserStatus(req, res, userId);
    }
    if (req.url === "/user-management.html") {
      const currentUser = getCurrentUser(req);
      if (!allowLocalDevAccess && (!currentUser || currentUser.status !== "active")) return redirect(res, "/");
    }
    if (req.url === "/organization-chart.html") {
      const currentUser = getCurrentUser(req);
      if (!allowLocalDevAccess && (!currentUser || currentUser.status !== "active")) return redirect(res, "/");
    }
    if (req.url === "/organization-profile.html") {
      const currentUser = getCurrentUser(req);
      if (!allowLocalDevAccess && (!currentUser || currentUser.status !== "active")) return redirect(res, "/");
    }
    if (req.url === "/organization-member-profile.html") {
      const currentUser = getCurrentUser(req);
      if (!allowLocalDevAccess && (!currentUser || currentUser.status !== "active")) return redirect(res, "/");
    }
    if (req.url.split("?")[0] === "/proposal-report.html") {
      const currentUser = getCurrentUser(req);
      if (!allowLocalDevAccess && (!currentUser || currentUser.status !== "active")) {
        const requestUrl = new URL(req.url, `http://${req.headers.host}`);
        return redirect(res, `/auth/google?returnTo=${encodeURIComponent(`${requestUrl.pathname}${requestUrl.search}`)}`);
      }
    }
    if (req.url === "/attendance.html") {
      const currentUser = getCurrentUser(req);
      if (!allowLocalDevAccess && (!currentUser || currentUser.status !== "active")) return redirect(res, "/");
    }
    if (req.url.split("?")[0] === "/production.html") {
      const currentUser = getCurrentUser(req);
      if (!allowLocalDevAccess && (!currentUser || currentUser.status !== "active")) {
        const requestUrl = new URL(req.url, `http://${req.headers.host}`);
        return redirect(res, `/auth/google?returnTo=${encodeURIComponent(`${requestUrl.pathname}${requestUrl.search}`)}`);
      }
    }
    if (req.url === "/attendance-choice.html" || ["/report-choice.html", "/proposal-choice.html", "/process-choice.html", "/recruitment.html", "/documents.html", "/announcements.html", "/work-report.html", "/work-report-choice.html", "/work-report-manage.html", "/kpi.html", "/cash-flow.html", "/cash-flow-report.html", "/cash-flow-daily.html", "/mvgsm.html", "/work-board.html", "/work-progress.html"].includes(req.url.split("?")[0])) {
      const currentUser = getCurrentUser(req);
      if (!allowLocalDevAccess && (!currentUser || currentUser.status !== "active")) return redirect(res, "/");
    }
    if (req.method === "GET" && hiddenFeatureForPage(req.url) && !isManagementUser(getCurrentUser(req))) return redirect(res, "/organization-chart.html");
    if (["/cash-flow.html", "/cash-flow-report.html", "/cash-flow-daily.html"].includes(req.url.split("?")[0]) && !allowLocalDevAccess && !cashVouchers.cashFlowRoles.includes(getCurrentUser(req)?.role)) return redirect(res, getCurrentUser(req) ? "/organization-chart.html" : "/");
    if (["/mvgsm.html", "/work-report-manage.html", "/work-progress.html"].includes(req.url.split("?")[0]) && !allowLocalDevAccess && !isMvgsmUser(getCurrentUser(req))) return redirect(res, getCurrentUser(req) ? "/organization-chart.html" : "/");
    if (req.url.split("?")[0] === "/salary.html" && !isManagementUser(getCurrentUser(req))) return redirect(res, getCurrentUser(req) ? "/organization-chart.html" : "/");
    serveStatic(req, res);
  } catch (error) {
    console.error(error);
    send(res, 500, "Loi may chu.");
  }
});

// Tắt an toàn: Render gửi SIGTERM khi deploy/khởi động lại. Token Zalo chỉ dùng một lần,
// nên phải chờ lượt làm mới token đang chạy lưu xong token mới rồi mới thoát (tối đa 10 giây).
let shuttingDown = false;
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => {
    if (shuttingDown) return;
    shuttingDown = true;
    server.close();
    const timeout = new Promise((resolve) => setTimeout(resolve, 10000).unref());
    Promise.race([zaloClient.waitForPendingRefresh(), timeout]).finally(() => process.exit(0));
  });
}

server.on("error", (error) => {
  console.error(`Server error on port ${port}:`, error.message);
  if (error.code === "EADDRINUSE") {
    console.error(`Port ${port} is already in use. Please use a different PORT.`);
  }
  process.exit(1);
});

server.listen(port, "0.0.0.0", () => {
  console.log(`Gusa Quy Trinh: http://localhost:${port}`);
  // Làm sẵn ảnh thu nhỏ cho ảnh đại diện cũ, chạy nền sau khi máy chủ đã nhận yêu cầu.
  setTimeout(() => prepareAvatarThumbnails().catch((error) => console.error("Avatar thumbnails failed:", error.message)), 5000).unref();
  if (process.env.ZALO_LIST_GROUPS === "1") {
    zaloClient.listGroups()
      .then((groups) => console.log("Zalo GMF groups:", JSON.stringify(groups)))
      .catch((error) => console.warn(error.message));
  }
});

