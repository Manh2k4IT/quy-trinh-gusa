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

function proposalReportItems(proposals) {
  return proposals.map((proposal) => {
    const data = { ...proposal };
    for (const field of PROPOSAL_BOOKKEEPING_FIELDS) delete data[field];
    return reportItem(proposal.id, data);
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
      const data = { record, name: user.name || user.email, email: user.email };
      reports.overview.push(reportItem(id, data));
      if (record.workMode === "online" || record.onlineProof) reports.online.push(reportItem(id, data));
      if (record.late) reports.late.push(reportItem(id, { ...data, reviewStatus: lateReviews.get(id) || "" }));
    }
  }
  return reports;
}

module.exports = { proposalReportItems, attendanceReportItems };
