const { fork } = require("node:child_process");
const path = require("node:path");

function renderProductionOrderPages(order, { timeoutMs = 60000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = fork(path.join(__dirname, "production-order-image-worker.js"), [], {
      execArgv: ["--max-old-space-size=192"],
      stdio: ["ignore", "inherit", "inherit", "ipc"],
    });
    let settled = false;
    const finish = (error, pages) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (!child.killed) child.kill();
      if (error) reject(error); else resolve(pages);
    };
    const timer = setTimeout(() => finish(new Error("Tạo ảnh phiếu đề xuất sản xuất quá thời gian cho phép.")), timeoutMs);
    child.once("message", (message) => message.error
      ? finish(new Error(message.error))
      : finish(null, message.pages.map((page) => Buffer.from(page, "base64"))));
    child.once("error", finish);
    child.once("exit", (code, signal) => finish(new Error(`Tiến trình tạo ảnh phiếu đề xuất sản xuất dừng đột ngột (mã ${code ?? signal}).`)));
    child.send(order);
  });
}

module.exports = { renderProductionOrderPages };
