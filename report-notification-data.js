const crypto = require("node:crypto");

function canonicalValue(value) {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalValue(value[key])]));
  }
  return value;
}

function reportItem(id, data) {
  return { id, version: crypto.createHash("sha256").update(JSON.stringify(canonicalValue(data))).digest("hex") };
}

// Bookkeeping fields that change without the proposal itself changing: who pressed "Đã xem"
// and the Zalo retry marker. Leaving them in made a viewed proposal show up as "Mới" again.
const PROPOSAL_BOOKKEEPING_FIELDS = ["seenBy", "zaloFailedAt"];

// Máy chủ đưa vào đây dữ liệu dùng chung (chỉ đọc, giữ nguyên tới khi file đổi), nên kết quả băm của từng
// đề xuất / ngày chấm công được nhớ theo chính đối tượng đó: chỉ băm lại những mục vừa đổi.
const proposalItems = new WeakMap();
const attendanceItems = new WeakMap();

function proposalReportItems(proposals) {
  return proposals.map((proposal) => {
    const remembered = proposalItems.get(proposal);
    if (remembered) return remembered;
    const data = { ...proposal };
    for (const field of PROPOSAL_BOOKKEEPING_FIELDS) delete data[field];
    const item = reportItem(proposal.id, data);
    proposalItems.set(proposal, item);
    return item;
  });
}

function attendanceReportItems(activeUsers, attendance, proposals) {
  const reports = { online: [], late: [], overview: [] };
  const lateReviews = new Map();
  for (const proposal of proposals) {
    if (proposal.type !== "late" || !["approved", "rejected"].includes(proposal.status)) continue;
    const key = `${proposal.userId}:${proposal.date}`;
    lateReviews.set(key, proposal.status);
  }
  for (const user of activeUsers) {
    for (const [date, record] of Object.entries(attendance[user.id] || {})) {
      const id = `${user.id}:${date}`;
      const name = user.name || user.email;
      const reviewStatus = lateReviews.get(id) || "";
      const key = JSON.stringify([id, name, user.email, reviewStatus]);
      let items = attendanceItems.get(record);
      if (!items || items.key !== key) {
        const data = { record, name, email: user.email };
        items = { key, base: reportItem(id, data), late: record.late ? reportItem(id, { ...data, reviewStatus }) : null };
        attendanceItems.set(record, items);
      }
      reports.overview.push(items.base);
      if (record.workMode === "online" || record.onlineProof) reports.online.push(items.base);
      if (items.late) reports.late.push(items.late);
    }
  }
  return reports;
}

module.exports = { proposalReportItems, attendanceReportItems };
