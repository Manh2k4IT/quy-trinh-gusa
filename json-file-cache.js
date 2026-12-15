const fs = require("node:fs");

// Bộ nhớ đệm cho file dữ liệu JSON lớn (đề xuất, chấm công, sản xuất).
// Trước đây mỗi yêu cầu đọc lại và phân tích lại cả file vài MB, làm CPU máy chủ luôn đầy.
// Giờ file chỉ được phân tích lại khi nó thật sự đổi: máy chủ vừa lưu (write) hoặc file bị sửa từ bên ngoài
// (khác thời gian sửa / kích thước).
//   get():  bản sao riêng — người gọi được sửa thoải mái rồi lưu lại; lỗi giữa chừng không làm hỏng bản dùng chung.
//   peek(): bản dùng chung — CHỈ ĐỌC, không được sửa (dành cho đếm, lọc, tính số "Mới").
// prepare(raw) chuẩn hoá dữ liệu vừa đọc (vd. chuyển tệp đính kèm ra ngoài) và trả về giá trị sẽ dùng.
function createJsonFileCache(filePath, { prepare = (raw) => raw, missing = undefined } = {}) {
  let entry = null;

  function current() {
    let stats;
    try {
      stats = fs.statSync(filePath);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      entry = null;
      return missing;
    }
    if (!entry || entry.mtimeMs !== stats.mtimeMs || entry.size !== stats.size) {
      const value = prepare(JSON.parse(fs.readFileSync(filePath, "utf8")));
      // prepare có thể đã ghi lại file (chuyển dữ liệu cũ): lấy lại thời gian sửa để lần sau không phân tích lại.
      const after = fs.statSync(filePath);
      entry = { mtimeMs: after.mtimeMs, size: after.size, value };
    }
    return entry.value;
  }

  return {
    peek: current,
    get() {
      const value = current();
      return value === undefined ? undefined : structuredClone(value);
    },
    write(value) {
      fs.writeFileSync(filePath, JSON.stringify(value, null, 2));
      entry = null;
    },
    invalidate() {
      entry = null;
    },
  };
}

module.exports = { createJsonFileCache };
