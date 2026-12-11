const fs = require('node:fs');
const path = require('node:path');

function hasManagementApproval(proposal) {
  if (proposal.type !== 'payment') return proposal.status === 'approved';
  if (proposal.paymentFlow === 'accountant' || ['rejected', 'cancelled'].includes(proposal.status)) return false;
  return Boolean(proposal.managementApprovedAt ||
    (proposal.managementReviewedAt && ['accounting', 'completed'].includes(proposal.paymentStage)));
}

// Personnel proposals approved by HCNS carry the "BP. HCNS - Đã xác nhận" stamp; everything else the general one.
function getApprovalConfirmation(proposal) {
  if (!hasManagementApproval(proposal)) return '';
  const file = proposal.type !== 'payment' && proposal.reviewedByRole === 'hr' ? 'hcns-da-xac-nhan.png' : 'Đã_xác_nhận-removebg-preview.png';
  const image = fs.readFileSync(path.join(__dirname, file));
  return `data:image/png;base64,${image.toString('base64')}`;
}

module.exports = { hasManagementApproval, getApprovalConfirmation };
