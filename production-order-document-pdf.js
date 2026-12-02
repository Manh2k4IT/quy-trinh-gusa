const PDFDocument = require("pdfkit");

const regularFont = require.resolve("dejavu-fonts-ttf/ttf/DejaVuSans.ttf");
const boldFont = require.resolve("dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf");
const mm = (value) => value * 72 / 25.4;

function display(value, fallback = "") {
  const result = String(value ?? "").trim();
  return result || fallback;
}

function formatDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || "")) ? value.split("-").reverse().join("/") : display(value);
}

function formatNumber(value) {
  return value == null ? "" : Number(value).toLocaleString("vi-VN", { maximumFractionDigits: 2 });
}

function imageBuffer(value, mimeType) {
  const prefix = `data:image/${mimeType};base64,`;
  if (typeof value !== "string" || !value.startsWith(prefix)) return null;
  const buffer = Buffer.from(value.slice(prefix.length), "base64");
  if (mimeType === "png" && buffer.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") return null;
  if (mimeType === "jpeg" && buffer.subarray(0, 2).toString("hex") !== "ffd8") return null;
  return buffer;
}

function sizeColumnsOf(proposal) {
  const saved = Array.isArray(proposal?.sizeColumns) ? proposal.sizeColumns.filter((label) => String(label ?? "").trim()) : [];
  if (saved.length) return saved;
  const legacyKeys = ["s", "m", "l", "xl", "xxl"];
  return (proposal?.technicalRows || []).some((row) => legacyKeys.some((key) => row[key]))
    ? ["S", "M", "L", "XL", "XXL"]
    : ["S"];
}

function sizeValuesOf(row, columns) {
  return columns.map((label, index) => Array.isArray(row.sizes) ? row.sizes[index] ?? "" : row[String(label).toLowerCase()] ?? "");
}

function drawLabelValue(doc, label, value, x, y, width, fontSize = 10.5) {
  doc.font("Bold").fontSize(fontSize);
  const labelText = `${label} `;
  const labelWidth = doc.widthOfString(labelText);
  doc.text(labelText, x, y);
  doc.font("Regular").fontSize(fontSize);
  const valueText = display(value);
  doc.text(valueText, x + labelWidth, y, { width: Math.max(0, width - labelWidth) });
  return Math.max(
    doc.heightOfString(labelText, { width }),
    doc.heightOfString(valueText, { width: Math.max(0, width - labelWidth) }),
  );
}

function drawTableRow(doc, values, widths, x, y, { header = false, minHeight = mm(8), fontSize = 7.5 } = {}) {
  const padding = 4;
  doc.font(header ? "Bold" : "Regular").fontSize(fontSize);
  const heights = values.map((value, index) => doc.heightOfString(display(value), { width: widths[index] - padding * 2, align: "center" }));
  const height = Math.max(minHeight, ...heights.map((item) => item + padding * 2));
  let cellX = x;
  values.forEach((value, index) => {
    doc.rect(cellX, y, widths[index], height).stroke();
    doc.text(display(value), cellX + padding, y + Math.max(padding, (height - heights[index]) / 2), {
      width: widths[index] - padding * 2,
      align: "center",
    });
    cellX += widths[index];
  });
  return y + height;
}

function drawProposalFront(doc, order) {
  const proposal = order.proposal;
  const contentX = mm(19);
  const contentWidth = doc.page.width - contentX * 2;
  const dateY = mm(10);
  const titleY = mm(11.5);
  const title = "PHIẾU ĐỀ XUẤT SẢN XUẤT";

  doc.font("Regular").fontSize(8.25);
  doc.font("Bold").text("NGÀY ĐỀ XUẤT:", contentX, dateY, { continued: true });
  doc.font("Regular").text(` ${formatDate(proposal.date)}`);
  doc.font("Bold").fontSize(12.75).text(title, contentX, titleY, { width: contentWidth, align: "center" });

  let y = titleY + mm(2.8) + 15;
  const rowHeight = drawLabelValue(doc, "MÃ SP:", proposal.productCode, contentX, y, contentWidth * 0.52, 10.5);
  drawLabelValue(doc, "TÊN SP:", proposal.productName, contentX + contentWidth * 0.52, y, contentWidth * 0.48, 10.5);
  y += Math.max(rowHeight, 14);
  y += drawLabelValue(doc, "LÝ DO SẢN XUẤT:", proposal.reason || "Đơn sản xuất bán tại shop", contentX, y, contentWidth, 10.5) + 1;
  if (proposal.deliveryDate) {
    y += drawLabelValue(doc, "NGÀY GIAO HÀNG DỰ KIẾN:", formatDate(proposal.deliveryDate), contentX, y, contentWidth, 10.5) + 1;
  }

  doc.font("Bold").fontSize(9.75).text("TÌNH TRẠNG", contentX, y);
  y += 13;
  const statuses = [
    `- Mẫu thực tế: ${display(proposal.sampleStatus, "Có")}`,
    `- Rập: ${display(proposal.patternStatus, "Có")}`,
    `- Hình ảnh SP: ${display(proposal.imageStatus, "Có")}`,
    `- Định mức: ${formatNumber(proposal.fabricNorm)} m`,
    `- Size mẫu: ${display(proposal.sampleSize)}`,
  ];
  doc.font("Regular").fontSize(9);
  for (const status of statuses) {
    doc.text(status, contentX + mm(11), y);
    y += 10.1;
  }

  const photoX = contentX;
  const photoY = y + mm(3);
  const photoWidth = mm(58);
  const photoHeight = mm(63);
  const photo = imageBuffer(proposal.productImage, "jpeg") || imageBuffer(proposal.productImage, "png");
  if (photo) {
    doc.image(photo, photoX, photoY, { fit: [photoWidth, photoHeight], align: "center", valign: "center" });
  } else {
    doc.rect(photoX, photoY, photoWidth, photoHeight).stroke();
    doc.font("Regular").fontSize(8).text("Ảnh sản phẩm / mẫu", photoX + 4, photoY + photoHeight / 2 - 5, {
      width: photoWidth - 8,
      align: "center",
    });
  }

  const changes = (proposal.changeNotes || [])
    .map((row) => typeof row === "string" ? { content: "", detail: row } : row)
    .filter((row) => row.content || row.detail);
  const changeRows = changes.length ? changes : [{}, {}];
  const tableX = contentX;
  const tableY = photoY + photoHeight + 7;
  const columnWidths = [contentWidth * 0.09, contentWidth * 0.35, contentWidth * 0.56];
  let tableBottom = drawTableRow(doc, ["STT", "Nội dung", "Chi tiết thay đổi so với mẫu"], columnWidths, tableX, tableY, {
    header: true,
    minHeight: mm(6),
    fontSize: 8.25,
  });
  for (const [index, row] of changeRows.entries()) {
    tableBottom = drawTableRow(doc, [
      String(index + 1),
      display(row.content),
      display(row.detail),
    ], columnWidths, tableX, tableBottom, { minHeight: mm(7), fontSize: 8.25 });
  }

  const signY = tableBottom + mm(3.5);
  const signWidth = contentWidth / 3;
  const headings = ["TP. KINH DOANH", "NGƯỜI ĐỀ XUẤT", "BP. SẢN XUẤT"];
  const signature = imageBuffer(proposal.signatureData, "png");
  headings.forEach((heading, index) => {
    const x = contentX + index * signWidth;
    doc.font("Bold").fontSize(9).text(heading, x, signY, { width: signWidth, align: "center" });
    if (index === 1 && signature) {
      doc.image(signature, x + 12, signY + 10, { fit: [signWidth - 24, mm(15)], align: "center", valign: "center" });
    }
    doc.font("Regular").fontSize(7.5).text(
      index === 1 ? `Họ và tên: ${display(proposal.signatureName)}` : "Họ và tên: ____________________",
      x,
      signY + mm(17),
      { width: signWidth, align: "center" },
    );
  });
}

function drawProposalBack(doc, order) {
  const proposal = order.proposal;
  const contentX = mm(19);
  const contentWidth = doc.page.width - contentX * 2;
  const proposalEntry = ["approval-1", "approval-2"].includes(order.status);
  doc.addPage({ size: "A4", margin: 0 });

  doc.font("Bold").fontSize(13.5).text("BẢNG SỐ LƯỢNG ĐỀ XUẤT THEO SIZE", contentX, mm(14), {
    width: contentWidth,
    align: "center",
  });
  drawLabelValue(doc, "MÃ SP:", proposal.productCode, contentX, mm(28), contentWidth, 9);

  const columns = sizeColumnsOf(proposal);
  const rows = (proposal.technicalRows || []).filter((row) => (proposalEntry
    ? row.color || sizeValuesOf(row, columns).some(Boolean)
    : row.item || row.requirement || row.actual || sizeValuesOf(row, columns).some(Boolean)));
  const tableRows = rows.length ? rows : [{}];
  const sizeWidth = Math.max(4, Math.floor((proposalEntry ? 70 : 40) / columns.length));
  const widths = proposalEntry
    ? [contentWidth * 0.18, ...columns.map(() => contentWidth * sizeWidth / 100), contentWidth * 0.12]
    : [
      contentWidth * 0.14,
      contentWidth * 0.1,
      contentWidth * 0.1,
      ...columns.map(() => contentWidth * sizeWidth / 100),
      contentWidth * 0.1,
      contentWidth * 0.16,
    ];
  const headers = proposalEntry
    ? ["Màu", ...columns, "Tổng cộng"]
    : ["Mẫu vải", "Số m trước wash", "Số m sau wash", ...columns, "Tổng cộng", "Số lượng vải"];
  let y = mm(40);
  y = drawTableRow(doc, headers, widths, contentX, y, { header: true, fontSize: 7.5 });
  for (const row of tableRows) {
    const sizes = sizeValuesOf(row, columns);
    const total = sizes.reduce((sum, value) => sum + (Number(value) || 0), 0);
    const fabricNorm = Number(proposal.fabricNorm);
    const fabricQuantity = Number.isFinite(fabricNorm) && fabricNorm > 0 ? formatNumber(total * fabricNorm) : "";
    const values = proposalEntry
      ? [display(row.color), ...sizes.map((value) => display(value, "0")), String(total)]
      : [
        display(row.item),
        display(row.requirement),
        display(row.actual || order.fabrics?.find((fabric) => String(fabric.fabricCode || "").trim().toLowerCase() === String(row.item || "").trim().toLowerCase())?.washedMeters),
        ...sizes.map((value) => display(value, "0")),
        String(total),
        fabricQuantity,
      ];
    y = drawTableRow(doc, values, widths, contentX, y, { fontSize: 7.5 });
  }

  doc.font("Regular").fontSize(7).text("Mặt 2/2", contentX, doc.page.height - mm(12), {
    width: contentWidth,
    align: "right",
  });
}

function createProductionOrderPdf(order) {
  if (!order?.proposal || !order.code) return Promise.reject(new Error("Hồ sơ đề xuất sản xuất không hợp lệ."));
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margin: 0,
      info: { Title: `${order.code} - Phiếu đề xuất sản xuất`, Author: "Gusa" },
    });
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    try {
      doc.registerFont("Regular", regularFont);
      doc.registerFont("Bold", boldFont);
      drawProposalFront(doc, order);
      drawProposalBack(doc, order);
      doc.end();
    } catch (error) {
      doc.destroy();
      reject(error);
    }
  });
}

module.exports = { createProductionOrderPdf };
