const PDFDocument = require("pdfkit");

const regularFont = require.resolve("dejavu-fonts-ttf/ttf/DejaVuSans.ttf");
const boldFont = require.resolve("dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf");

function display(value, fallback = "—") {
  const result = String(value ?? "").trim();
  return result || fallback;
}

function formatDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || "")) ? value.split("-").reverse().join("/") : display(value);
}

function imageBuffer(value, mimeType) {
  const prefix = `data:image/${mimeType};base64,`;
  if (typeof value !== "string" || !value.startsWith(prefix)) return null;
  const buffer = Buffer.from(value.slice(prefix.length), "base64");
  if (mimeType === "png" && buffer.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") return null;
  if (mimeType === "jpeg" && buffer.subarray(0, 2).toString("hex") !== "ffd8") return null;
  return buffer;
}

function drawTableRow(doc, values, widths, y, isHeader, margin, contentWidth) {
  const font = isHeader ? "Bold" : "Regular";
  doc.font(font).fontSize(isHeader ? 8 : 9);
  const heights = values.map((value, index) => doc.heightOfString(display(value, ""), {
    width: widths[index] - 8,
    align: "center",
  }));
  const height = Math.max(26, ...heights.map((item) => item + 10));
  if (y + height > doc.page.height - margin) {
    doc.addPage();
    y = margin;
  }
  let x = margin;
  values.forEach((value, index) => {
    doc.rect(x, y, widths[index], height).stroke();
    const textHeight = heights[index];
    doc.text(display(value, ""), x + 4, y + Math.max(5, (height - textHeight) / 2), {
      width: widths[index] - 8,
      align: "center",
    });
    x += widths[index];
  });
  return y + height;
}

function createProductionOrderPdf(order) {
  if (!order?.proposal || !order.code) return Promise.reject(new Error("Hồ sơ đề xuất sản xuất không hợp lệ."));
  const proposal = order.proposal;
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margin: 40,
      info: { Title: `${order.code} - Phiếu đề xuất sản xuất`, Author: "Gusa" },
    });
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    try {
      doc.registerFont("Regular", regularFont);
      doc.registerFont("Bold", boldFont);
      const margin = 40;
      const contentWidth = doc.page.width - margin * 2;
      const field = (label, value) => {
        doc.font("Bold").fontSize(10).text(`${label}: `, { continued: true });
        doc.font("Regular").text(display(value));
        doc.moveDown(0.2);
      };

      doc.font("Bold").fontSize(16).text("PHIẾU ĐỀ XUẤT SẢN XUẤT", { align: "center" });
      doc.moveDown(0.4);
      doc.font("Regular").fontSize(10).text(`Mã phiếu: ${order.code}`, { continued: true });
      doc.text(`Ngày đề xuất: ${formatDate(proposal.date)}`, { align: "right" });
      doc.moveDown(0.5);
      field("Mã sản phẩm", proposal.productCode);
      field("Tên sản phẩm", proposal.productName);
      field("Lý do sản xuất", proposal.reason);
      field("Số lượng đề xuất", proposal.quantity);
      field("Ngày giao dự kiến", proposal.deliveryDate ? formatDate(proposal.deliveryDate) : "");
      field("Tình trạng mẫu / rập / hình ảnh", `${display(proposal.sampleStatus)} / ${display(proposal.patternStatus)} / ${display(proposal.imageStatus)}`);
      field("Định mức vải / size mẫu", `${display(proposal.fabricNorm)} m / ${display(proposal.sampleSize)}`);
      if (proposal.fabric || proposal.color) field("Vải / màu", [proposal.fabric, proposal.color].filter(Boolean).join(" / "));

      const photoY = doc.y + 4;
      const photoWidth = 160;
      const photoHeight = 112;
      doc.rect(margin, photoY, photoWidth, photoHeight).stroke();
      const photo = imageBuffer(proposal.productImage, "png") || imageBuffer(proposal.productImage, "jpeg");
      if (photo) doc.image(photo, margin + 4, photoY + 4, { fit: [photoWidth - 8, photoHeight - 8], align: "center", valign: "center" });
      else {
        doc.font("Regular").fontSize(9).text("Ảnh sản phẩm xem trong hồ sơ Gusa", margin + 8, photoY + 46, { width: photoWidth - 16, align: "center" });
      }
      doc.y = photoY + photoHeight + 8;

      doc.font("Bold").fontSize(10).text("Thay đổi so với mẫu");
      const changes = (proposal.changeNotes || [])
        .map((item) => typeof item === "string" ? { content: "", detail: item } : item)
        .filter((item) => item.content || item.detail);
      for (const [index, item] of (changes.length ? changes : [{ content: "", detail: "Không có thay đổi bổ sung." }]).entries()) {
        doc.font("Regular").fontSize(9).text(`${index + 1}. ${[item.content, item.detail].filter(Boolean).join(" — ")}`, {
          width: contentWidth,
          lineGap: 2,
        });
      }

      doc.moveDown(0.6);
      const signY = doc.y;
      const signature = imageBuffer(proposal.signatureData, "png");
      const signWidth = contentWidth / 3;
      for (const [index, title] of ["TP. Kinh doanh", "Người đề xuất", "BP. Sản xuất"].entries()) {
        const x = margin + index * signWidth;
        doc.font("Bold").fontSize(9).text(title, x, signY, { width: signWidth, align: "center" });
        if (index === 1 && signature) doc.image(signature, x + 22, signY + 16, { fit: [signWidth - 44, 44], align: "center", valign: "center" });
        doc.font("Regular").fontSize(8).text(index === 1 ? `Họ tên: ${display(proposal.signatureName)}` : "Họ tên: __________________", x + 3, signY + 66, { width: signWidth - 6, align: "center" });
      }

      doc.addPage();
      doc.font("Bold").fontSize(15).text("BẢNG SỐ LƯỢNG ĐỀ XUẤT THEO SIZE", { align: "center" });
      doc.moveDown(0.5);
      field("Mã phiếu", order.code);
      field("Mã sản phẩm", proposal.productCode);

      const columns = (Array.isArray(proposal.sizeColumns) ? proposal.sizeColumns : ["S"]).filter(Boolean).slice(0, 10);
      const sizes = columns.length ? columns : ["S"];
      const rows = (proposal.technicalRows || []).filter((row) => row.color || (row.sizes || []).some(Boolean));
      const widthTotal = 44;
      const colorWidth = 100;
      const sizeWidth = (contentWidth - widthTotal - colorWidth) / sizes.length;
      const widths = [colorWidth, ...sizes.map(() => sizeWidth), widthTotal];
      let y = doc.y + 4;
      y = drawTableRow(doc, ["Màu", ...sizes, "Tổng"], widths, y, true, margin, contentWidth);
      for (const row of (rows.length ? rows : [{}])) {
        const values = sizes.map((_, index) => display(row.sizes?.[index], "0"));
        const total = values.reduce((sum, value) => sum + (Number(value) || 0), 0);
        y = drawTableRow(doc, [display(row.color, ""), ...values, String(total)], widths, y, false, margin, contentWidth);
      }
      doc.y = y + 6;
      doc.moveDown(0.5);
      doc.font("Regular").fontSize(8).text("Phiếu được tạo từ hồ sơ quy trình sản xuất trên Gusa.", { align: "center" });
      doc.end();
    } catch (error) {
      doc.destroy();
      reject(error);
    }
  });
}

module.exports = { createProductionOrderPdf };
