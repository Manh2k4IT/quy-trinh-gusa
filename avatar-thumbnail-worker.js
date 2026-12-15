// Makes a small JPEG thumbnail of a member avatar (shorter edge THUMB_EDGE px) for the org chart, where faces are
// shown at 19–31px. Runs in a child process so a large or malformed photo cannot exhaust the web server's memory.
const fs = require("node:fs");

process.once("message", async ({ base64, mime, target, edge }) => {
  try {
    const mupdf = await import("mupdf");
    const document = mupdf.Document.openDocument(Buffer.from(base64, "base64"), mime);
    const page = document.loadPage(0);
    const [x0, y0, x1, y1] = page.getBounds();
    const scale = Math.min(1, edge / Math.max(1, Math.min(x1 - x0, y1 - y0)));
    const pixmap = page.toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceRGB, false, true);
    fs.writeFileSync(`${target}.tmp`, Buffer.from(pixmap.asJPEG(82, false)));
    fs.renameSync(`${target}.tmp`, target);
    process.send({ ok: true }, () => process.exit(0));
  } catch (error) {
    process.send({ error: error.message }, () => process.exit(1));
  }
});
