const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

// Software improvement suggestions: anyone describes a problem with the software, how often it happens,
// who it affects and what they want instead. Admin/CEO see every suggestion with a priority estimate and
// approve or reject it; a rejection carries a reason that only Admin/CEO can read. The person who sent it
// sees only their own suggestions and whether they were approved.
const areas = ["Chấm công", "Đề xuất nghỉ phép & giờ làm", "Kế hoạch làm việc theo tuần", "Đề xuất thanh toán", "Báo cáo công việc", "Quy trình sản xuất", "Lương & KPI", "Tuyển dụng", "Kho tài liệu", "Sơ đồ tổ chức", "Thông báo", "Ứng dụng điện thoại", "Toàn bộ phần mềm", "Khác"];
const kinds = { bug: "Báo lỗi", improve: "Cải tiến chức năng có sẵn", feature: "Chức năng mới", usability: "Giao diện, dễ dùng hơn", speed: "Tốc độ, hiệu năng" };
const reaches = { me: { label: "Chỉ mình tôi", score: 1 }, team: { label: "Bộ phận của tôi", score: 2 }, departments: { label: "Nhiều bộ phận", score: 3 }, company: { label: "Toàn công ty", score: 4 } };
const frequencies = { rare: { label: "Thỉnh thoảng", score: 1, perMonth: 0.5 }, monthly: { label: "Hằng tháng", score: 2, perMonth: 1 }, weekly: { label: "Hằng tuần", score: 3, perMonth: 4 }, daily: { label: "Hằng ngày", score: 4, perMonth: 22 } };
const impacts = { minor: { label: "Bất tiện nhỏ", score: 1 }, slow: { label: "Làm chậm công việc", score: 2 }, blocked: { label: "Không làm được việc", score: 3 } };
const urgencies = { normal: "Bình thường", month: "Cần trong tháng này", urgent: "Rất gấp" };
const statuses = { pending: "Chờ duyệt", approved: "Đã duyệt", rejected: "Từ chối" };
const maxImages = 3;
const maxImageBytes = 3 * 1024 * 1024;
const imageTypes = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };
// Sketches and sample files for the wished-for result (a hand-drawn screen, the Excel layout wanted, a report
// template). At least one is required, so Admin/CEO can see what the person has in mind.
const minFiles = 1;
const maxFiles = 3;
const maxFileBytes = 5 * 1024 * 1024;
const fileTypes = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
  pdf: "application/pdf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", xls: "application/vnd.ms-excel", csv: "text/csv; charset=utf-8",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", doc: "application/msword",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation", ppt: "application/vnd.ms-powerpoint",
  txt: "text/plain; charset=utf-8",
};
// Images and PDFs open in the browser; everything else downloads.
const inlineFile = (ext) => ["jpg", "jpeg", "png", "webp", "gif", "pdf"].includes(ext);
const maxBodyBytes = 40 * 1024 * 1024;
const cleanName = (value, fallback) => String(value || "").replace(/[\u0000-\u001f"<>|*?:\\/]/g, "").trim().slice(0, 120) || fallback;

const isApprover = (user) => ["admin", "ceo"].includes(user?.role);

// Priority = reach × frequency × impact, from 1 to 48.
function priorityOf(item) {
  const score = reaches[item.reach].score * frequencies[item.frequency].score * impacts[item.impact].score;
  const level = score >= 24 ? "high" : score >= 8 ? "medium" : "low";
  // Time one person loses per month, from the minutes each occurrence costs.
  const hoursPerMonth = item.minutesLost ? Math.round((item.minutesLost * frequencies[item.frequency].perMonth) / 6) / 10 : null;
  return { score, level, label: { high: "Cao", medium: "Trung bình", low: "Thấp" }[level], hoursPerMonth };
}

function createSoftwareImprovements({ dataPath, users, getCurrentUser, sendJson, send, getUserKey, notify }) {
  const listPath = dataPath("software-improvements.json");
  const filesDirectory = dataPath("improvement-files");

  function load() {
    try {
      return JSON.parse(fs.readFileSync(listPath, "utf8"));
    } catch (error) {
      if (error.code !== "ENOENT") console.error(error);
      return [];
    }
  }

  function save(items) {
    fs.writeFileSync(`${listPath}.tmp`, JSON.stringify(items, null, 2));
    fs.renameSync(`${listPath}.tmp`, listPath);
  }

  async function readJson(req) {
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > maxBodyBytes) throw Object.assign(new Error("Ảnh hoặc file đính kèm quá lớn."), { status: 413 });
      chunks.push(chunk);
    }
    try {
      return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    } catch {
      throw Object.assign(new Error("Dữ liệu không hợp lệ."), { status: 400 });
    }
  }

  const canSee = (item, user) => isApprover(user) || item.userId === getUserKey(user);

  function view(item, user) {
    const result = {
      id: item.id,
      title: item.title,
      area: item.area,
      kind: item.kind,
      kindLabel: kinds[item.kind],
      current: item.current,
      example: item.example,
      desired: item.desired,
      benefit: item.benefit,
      reach: item.reach,
      reachLabel: reaches[item.reach].label,
      frequency: item.frequency,
      frequencyLabel: frequencies[item.frequency].label,
      minutesLost: item.minutesLost,
      impact: item.impact,
      impactLabel: impacts[item.impact].label,
      workaround: item.workaround,
      urgency: item.urgency,
      urgencyLabel: urgencies[item.urgency],
      images: item.images.map((image, index) => ({ name: image.name, url: `/api/improvements/${item.id}/images/${index}` })),
      files: (item.files || []).map((file, index) => ({ name: file.name, ext: file.ext, size: file.size, url: `/api/improvements/${item.id}/files/${index}` })),
      userName: item.userName,
      mine: item.userId === getUserKey(user),
      createdAt: item.createdAt,
      status: item.status,
      statusLabel: statuses[item.status],
      decidedAt: item.decidedAt || null,
    };
    // Who decided, the reason for a rejection and the priority estimate are for Admin/CEO only.
    if (isApprover(user)) Object.assign(result, { decidedBy: item.decidedBy || "", rejectReason: item.rejectReason || "", priority: priorityOf(item) });
    return result;
  }

  function validate(payload) {
    const text = (value, max) => String(value ?? "").trim().slice(0, max);
    const item = {
      title: text(payload.title, 120),
      area: text(payload.area, 60),
      kind: text(payload.kind, 20),
      current: text(payload.current, 2000),
      example: text(payload.example, 2000),
      desired: text(payload.desired, 2000),
      benefit: text(payload.benefit, 1000),
      reach: text(payload.reach, 20),
      frequency: text(payload.frequency, 20),
      impact: text(payload.impact, 20),
      workaround: text(payload.workaround, 1000),
      urgency: text(payload.urgency, 20) || "normal",
      minutesLost: null,
    };
    const minutes = String(payload.minutesLost ?? "").trim();
    if (minutes) {
      const value = Number(minutes);
      if (!Number.isInteger(value) || value < 1 || value > 600) return { error: "Số phút mất mỗi lần phải là số nguyên từ 1 đến 600." };
      item.minutesLost = value;
    }
    const error = !item.title ? "Vui lòng nhập tên ngắn gọn cho đề xuất."
      : !areas.includes(item.area) ? "Vui lòng chọn phần mềm/chức năng liên quan."
      : !Object.hasOwn(kinds, item.kind) ? "Vui lòng chọn loại đề xuất."
      : item.current.length < 10 ? "Vui lòng mô tả hiện trạng hoặc vấn đề đang gặp (ít nhất 10 ký tự)."
      : item.desired.length < 10 ? "Vui lòng mô tả mong muốn thay đổi (ít nhất 10 ký tự)."
      : item.benefit.length < 5 ? "Vui lòng cho biết lợi ích nếu được cải tiến."
      : !Object.hasOwn(reaches, item.reach) ? "Vui lòng chọn ai bị ảnh hưởng."
      : !Object.hasOwn(frequencies, item.frequency) ? "Vui lòng chọn bạn gặp việc này bao lâu một lần."
      : !Object.hasOwn(impacts, item.impact) ? "Vui lòng chọn mức ảnh hưởng."
      : !Object.hasOwn(urgencies, item.urgency) ? "Mức cần gấp không hợp lệ."
      : "";
    if (error) return { error };
    const images = Array.isArray(payload.images) ? payload.images : [];
    if (images.length > maxImages) return { error: `Chỉ đính kèm tối đa ${maxImages} ảnh.` };
    const decoded = [];
    for (const image of images) {
      const match = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(image?.data || ""));
      if (!match) return { error: "Ảnh đính kèm phải là JPG, PNG, WEBP hoặc GIF." };
      const bytes = Buffer.from(match[2], "base64");
      if (!bytes.length || bytes.length > maxImageBytes) return { error: "Mỗi ảnh tối đa 3MB." };
      decoded.push({ name: cleanName(image.name, "anh"), type: match[1], bytes });
    }
    const files = Array.isArray(payload.files) ? payload.files : [];
    if (files.length < minFiles) return { error: "Vui lòng đính kèm bản phác thảo hoặc file mẫu cho kết quả mong muốn." };
    if (files.length > maxFiles) return { error: `Chỉ đính kèm tối đa ${maxFiles} bản phác thảo/file mẫu.` };
    const sketches = [];
    for (const file of files) {
      const name = cleanName(file?.name, "");
      const ext = (/\.([a-z0-9]+)$/i.exec(name)?.[1] || "").toLowerCase();
      if (!Object.hasOwn(fileTypes, ext)) return { error: "Bản phác thảo/file mẫu phải là ảnh, PDF, Excel, CSV, Word, PowerPoint hoặc TXT." };
      const match = /^data:[^;,]*;base64,([A-Za-z0-9+/]*={0,2})$/.exec(String(file?.data || ""));
      const bytes = match ? Buffer.from(match[1], "base64") : Buffer.alloc(0);
      if (!bytes.length) return { error: `Không đọc được file ${name}.` };
      if (bytes.length > maxFileBytes) return { error: `File ${name} vượt quá 5MB.` };
      sketches.push({ name, ext, bytes });
    }
    return { item, images: decoded, files: sketches };
  }

  const approvers = () => [...users.values()].filter((member) => member.status === "active" && isApprover(member));

  async function create(req, res, user) {
    let payload;
    try { payload = await readJson(req); } catch (error) { return send(res, error.status || 400, error.message); }
    const { error, item, images, files } = validate(payload);
    if (error) return send(res, 400, error);
    const items = load();
    const id = crypto.randomUUID();
    fs.mkdirSync(filesDirectory, { recursive: true });
    const storedImages = images.map((image, index) => {
      const file = `${id}-${index}.${imageTypes[image.type]}`;
      fs.writeFileSync(path.join(filesDirectory, file), image.bytes);
      return { name: image.name, type: image.type, file };
    });
    const storedFiles = files.map((sketch, index) => {
      const file = `${id}-f${index}.${sketch.ext}`;
      fs.writeFileSync(path.join(filesDirectory, file), sketch.bytes);
      return { name: sketch.name, ext: sketch.ext, size: sketch.bytes.length, file };
    });
    const now = new Date().toISOString();
    const saved = { id, userId: getUserKey(user), userName: user.name || user.email, createdAt: now, updatedAt: now, ...item, images: storedImages, files: storedFiles, status: "pending" };
    items.unshift(saved);
    save(items);
    notify(approvers().filter((member) => getUserKey(member) !== saved.userId), { title: "Đề xuất cải tiến phần mềm mới", body: `${saved.userName}: ${saved.title}`, path: `/improvement.html?view=review#${id}` })
      .catch((failure) => console.error("Improvement notification failed:", failure.message));
    sendJson(res, 201, { item: view(saved, user) });
  }

  async function act(req, res, user, id, action) {
    let payload;
    try { payload = await readJson(req); } catch (error) { return send(res, error.status || 400, error.message); }
    const items = load();
    const item = items.find((entry) => entry.id === id);
    if (!item || !canSee(item, user)) return send(res, 404, "Không tìm thấy đề xuất cải tiến.");
    const now = new Date().toISOString();
    if (action === "withdraw") {
      if (item.userId !== getUserKey(user)) return send(res, 403, "Chỉ người gửi mới rút lại được đề xuất.");
      if (item.status !== "pending") return send(res, 409, "Đề xuất đã được duyệt hoặc từ chối nên không rút lại được.");
      items.splice(items.indexOf(item), 1);
      save(items);
      [...item.images, ...(item.files || [])].forEach((stored) => fs.rm(path.join(filesDirectory, stored.file), { force: true }, () => {}));
      return sendJson(res, 200, { removed: id });
    }
    // decide
    if (!isApprover(user)) return send(res, 403, "Chỉ Admin/CEO được duyệt đề xuất cải tiến.");
    const decision = String(payload.decision || "");
    const reason = String(payload.reason ?? "").trim().slice(0, 1000);
    if (!["approve", "reject"].includes(decision)) return send(res, 400, "Vui lòng chọn duyệt hoặc từ chối.");
    if (decision === "reject" && reason.length < 3) return send(res, 400, "Vui lòng ghi lý do từ chối.");
    const status = decision === "approve" ? "approved" : "rejected";
    const changed = status !== item.status;
    Object.assign(item, { status, rejectReason: status === "rejected" ? reason : "", decidedBy: user.name || user.email, decidedAt: now, updatedAt: now });
    save(items);
    if (changed) {
      const owner = [...users.values()].find((member) => getUserKey(member) === item.userId);
      if (owner && getUserKey(owner) !== getUserKey(user)) {
        notify([owner], { title: `Đề xuất cải tiến ${status === "approved" ? "đã được duyệt" : "chưa được duyệt"}`, body: item.title, path: `/improvement.html#${item.id}` })
          .catch((failure) => console.error("Improvement notification failed:", failure.message));
      }
    }
    sendJson(res, 200, { item: view(item, user) });
  }

  function serveImage(res, user, id, index) {
    const item = load().find((entry) => entry.id === id);
    const image = item && canSee(item, user) ? item.images[index] : null;
    if (!image) return send(res, 404, "Not found");
    fs.readFile(path.join(filesDirectory, image.file), (error, bytes) => {
      if (error) return send(res, 404, "Not found");
      res.writeHead(200, { "Content-Type": image.type, "Content-Length": bytes.length, "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" });
      res.end(bytes);
    });
  }

  function serveFile(res, user, id, index) {
    const item = load().find((entry) => entry.id === id);
    const stored = item && canSee(item, user) ? (item.files || [])[index] : null;
    if (!stored) return send(res, 404, "Not found");
    fs.readFile(path.join(filesDirectory, stored.file), (error, bytes) => {
      if (error) return send(res, 404, "Not found");
      const ascii = stored.name.normalize("NFD").replace(/[^\x20-\x7e]/g, "").replace(/["\\]/g, "") || `file.${stored.ext}`;
      res.writeHead(200, {
        "Content-Type": fileTypes[stored.ext],
        "Content-Length": bytes.length,
        "Content-Disposition": `${inlineFile(stored.ext) ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(stored.name)}`,
        "Cache-Control": "private, max-age=86400",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(bytes);
    });
  }

  function notificationsFor(user) {
    if (!isApprover(user)) return [];
    const waiting = load().filter((item) => item.status === "pending");
    if (!waiting.length) return [];
    return [{ id: "improvements-pending", kind: "action", count: waiting.length, time: waiting[0].createdAt, title: "Đề xuất cải tiến phần mềm", text: `${waiting.length} đề xuất cải tiến chờ duyệt.`, url: "/improvement.html?view=review" }];
  }

  async function handle(req, res) {
    const url = req.url.split("?")[0];
    if (!url.startsWith("/api/improvements")) return false;
    const user = getCurrentUser(req);
    if (!user || user.status !== "active") { send(res, 403, "Forbidden"); return true; }
    if (url === "/api/improvements" && req.method === "GET") {
      const labels = (table) => Object.fromEntries(Object.entries(table).map(([key, value]) => [key, value.label ?? value]));
      sendJson(res, 200, {
        items: load().filter((item) => canSee(item, user)).map((item) => view(item, user)),
        canApprove: isApprover(user),
        options: { areas, kinds, reaches: labels(reaches), frequencies: labels(frequencies), impacts: labels(impacts), urgencies, statuses },
      });
      return true;
    }
    if (url === "/api/improvements" && req.method === "POST") { await create(req, res, user); return true; }
    const image = /^\/api\/improvements\/([\w-]+)\/images\/(\d)$/.exec(url);
    if (image && req.method === "GET") { serveImage(res, user, image[1], Number(image[2])); return true; }
    const sketch = /^\/api\/improvements\/([\w-]+)\/files\/(\d)$/.exec(url);
    if (sketch && req.method === "GET") { serveFile(res, user, sketch[1], Number(sketch[2])); return true; }
    const action = /^\/api\/improvements\/([\w-]+)\/(withdraw|decide)$/.exec(url);
    if (action && req.method === "POST") { await act(req, res, user, action[1], action[2]); return true; }
    send(res, 404, "Not found");
    return true;
  }

  return { handle, notificationsFor, dataFiles: ["software-improvements.json", "software-improvements.json.tmp"] };
}

module.exports = { createSoftwareImprovements };
