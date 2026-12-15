// Ảnh chấm công online: lưu thành file riêng thay vì nhét base64 vào attendance.json.
// Mỗi ảnh ~3 MB base64; để trong dữ liệu thì bảng công phải tải cả trăm MB mỗi lần mở.
// Bản ghi chỉ giữ đường dẫn /api/attendance-photo/<tên>, máy chủ kiểm quyền khi trả ảnh.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const URL_PREFIX = "/api/attendance-photo/";
const EXTENSIONS = { "image/jpeg": "jpg", "image/jpg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };
const MIME_TYPES = { jpg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif" };
const NAME_PATTERN = /^[a-f0-9]{24}\.(jpg|png|webp|gif)$/;

function createAttendancePhotos(directory) {
  // Ghi ảnh ra file (trùng nội dung thì dùng lại file cũ) và trả về đường dẫn; ảnh không hợp lệ thì trả "".
  function store(dataUrl) {
    const match = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/is.exec(String(dataUrl || ""));
    const extension = match && EXTENSIONS[match[1].toLowerCase()];
    if (!extension) return "";
    const bytes = Buffer.from(match[2], "base64");
    if (!bytes.length) return "";
    const name = `${crypto.createHash("sha256").update(bytes).digest("hex").slice(0, 24)}.${extension}`;
    const target = path.join(directory, name);
    if (!fs.existsSync(target)) {
      fs.mkdirSync(directory, { recursive: true });
      fs.writeFileSync(`${target}.tmp`, bytes);
      fs.renameSync(`${target}.tmp`, target);
    }
    return `${URL_PREFIX}${name}`;
  }

  // Chuyển mọi ảnh base64 còn trong dữ liệu chấm công ra file. Trả về true nếu có thay đổi.
  function externalize(attendance) {
    let changed = false;
    for (const days of Object.values(attendance || {})) {
      for (const record of Object.values(days || {})) {
        const proof = record?.onlineProof;
        if (!proof || !String(proof.photoData || "").startsWith("data:image/")) continue;
        const url = store(proof.photoData);
        if (!url) continue;
        proof.photoData = url;
        changed = true;
      }
    }
    return changed;
  }

  const nameOf = (url) => {
    const name = String(url || "").startsWith(URL_PREFIX) ? String(url).slice(URL_PREFIX.length) : "";
    return NAME_PATTERN.test(name) ? name : "";
  };

  // Tên ảnh -> người chấm công (để nhân viên chỉ xem được ảnh của chính mình). Tính lại khi dữ liệu đổi.
  const ownerIndexes = new WeakMap();
  function ownerOf(attendance, name) {
    let index = ownerIndexes.get(attendance);
    if (!index) {
      index = new Map();
      for (const [userId, days] of Object.entries(attendance || {})) {
        for (const record of Object.values(days || {})) {
          const photo = nameOf(record?.onlineProof?.photoData);
          if (photo) index.set(photo, userId);
        }
      }
      ownerIndexes.set(attendance, index);
    }
    return index.get(name) || "";
  }

  // Xoá file ảnh không còn bản ghi nào dùng (ví dụ admin sửa lại chấm công thành làm tại văn phòng).
  function removeUnused(attendance) {
    let files = [];
    try { files = fs.readdirSync(directory); } catch { return 0; }
    const used = new Set();
    for (const days of Object.values(attendance || {})) {
      for (const record of Object.values(days || {})) {
        const photo = nameOf(record?.onlineProof?.photoData);
        if (photo) used.add(photo);
      }
    }
    let removed = 0;
    for (const file of files) {
      if (!NAME_PATTERN.test(file) || used.has(file)) continue;
      try { fs.unlinkSync(path.join(directory, file)); removed++; } catch {}
    }
    return removed;
  }

  return {
    URL_PREFIX,
    store,
    externalize,
    nameOf,
    ownerOf,
    removeUnused,
    filePath: (name) => path.join(directory, name),
    mimeOf: (name) => MIME_TYPES[path.extname(name).slice(1)] || "application/octet-stream",
  };
}

module.exports = { createAttendancePhotos, ATTENDANCE_PHOTO_URL_PREFIX: URL_PREFIX };
