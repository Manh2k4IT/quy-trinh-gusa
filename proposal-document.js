(function (root) {
  const paymentDocument = typeof module !== 'undefined' && module.exports ? require('./payment-document') : root.GusaPaymentDocument;
  const titles = {
    late: 'ĐƠN ĐỀ NGHỊ ĐI TRỄ',
    'early-leave': 'ĐƠN ĐỀ NGHỊ VỀ SỚM',
    'half-day': 'ĐƠN ĐỀ NGHỊ LÀM NỬA NGÀY',
    leave: 'ĐƠN XIN NGHỈ PHÉP',
    'unauthorized-leave': 'ĐƠN XIN NGHỈ KHÔNG HƯỞNG LƯƠNG',
    payment: 'GIẤY ĐỀ NGHỊ THANH TOÁN',
    other: 'ĐƠN ĐỀ XUẤT',
    'schedule-change': 'KẾ HOẠCH THAY ĐỔI GIỜ LÀM',
  };
  function titleFor(fields) {
    const subject = String(fields.subject || '').trim();
    if (fields.type === 'other' && subject) return `ĐƠN ĐỀ XUẤT ${subject.toLocaleUpperCase('vi-VN')}`;
    if (fields.type === 'schedule-change' && subject) return `KẾ HOẠCH ${subject.toLocaleUpperCase('vi-VN')}`;
    return titles[fields.type] || 'ĐƠN ĐỀ XUẤT';
  }
  function escape(value) {
    return String(value || '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
  }
  function date(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return 'Chưa chọn';
    const [year, month, day] = value.split('-');
    return `${day}/${month}/${year}`;
  }
  function fromProposal(proposal) {
    return {
      ...proposal,
      duration: proposal.dateFrom && proposal.dateTo ? 'multiple' : 'single',
      halfDayPeriod: proposal.attendanceType,
      ...(proposal.plan ? {
        planDepartment: proposal.plan.department,
        planTimeFrom: proposal.plan.timeFrom,
        planTimeTo: proposal.plan.timeTo,
        planLocation: proposal.plan.location,
        planOtherStaff: proposal.plan.otherStaff,
        planWorkStart: proposal.plan.workStart,
        planWorkEnd: proposal.plan.workEnd,
        planMembers: proposal.plan.members,
      } : {}),
      saved: true,
    };
  }
  function planData(fields) {
    const blank = (value, fallback = '...') => {
      const text = String(value ?? '').trim();
      return text || fallback;
    };
    const department = blank(fields.planDepartment);
    const activity = blank(fields.subject, '...');
    const activityText = activity.charAt(0).toLocaleLowerCase('vi-VN') + activity.slice(1);
    const workStart = blank(fields.planWorkStart, '08:30');
    const workEnd = blank(fields.planWorkEnd, '17:30');
    let members = fields.planMembers;
    if (typeof members === 'string') {
      try { members = JSON.parse(members || '[]'); } catch { members = []; }
    }
    members = Array.isArray(members) ? members.filter((member) => member && member.name) : [];
    const earlyMembers = members.filter((member) => member.adjustment === 'early-leave');
    const lateMembers = members.filter((member) => member.adjustment === 'late');
    const pendingMembers = members.filter((member) => !member.adjustment);
    const memberLine = (member) => !member.adjustment
      ? `${member.name}: chưa chọn ngày về sớm/đi trễ.`
      : member.adjustment === 'late'
      ? `${member.name}: đi trễ, vào làm từ ${blank(member.time)} ngày ${date(member.date)} (làm từ ${blank(member.time)} đến ${workEnd}).`
      : `${member.name}: về sớm từ ${blank(member.time)} ngày ${date(member.date)} (làm từ ${workStart} đến ${blank(member.time)}).`;
    return {
      addressee: 'Kính gửi: Giám đốc và Bộ phận Hành chính – Nhân sự',
      intro: `Bộ phận ${department} kính trình Giám đốc kế hoạch tổ chức ${activityText} như sau:`,
      sections: [
        { heading: '1. Thời gian thực hiện', lines: [
          `Ngày thực hiện: ${date(fields.date)}`,
          `Khung giờ dự kiến: Từ ${blank(fields.planTimeFrom)} đến ${blank(fields.planTimeTo)}`,
          `Địa điểm thực hiện: ${blank(fields.planLocation)}`,
        ] },
        { heading: '2. Nhân sự tham gia và hỗ trợ', lines: [
          `Số nhân sự tham gia: ${members.length || '...'} người.`,
          `Thành viên tham gia: ${members.length ? members.map((member) => member.name).join(', ') : '...'}.`,
          `Bộ phận khác (nếu có): ${blank(fields.planOtherStaff, 'Không')}`,
        ] },
        { heading: '3. Đề xuất thời gian làm việc', lines: [
          `Giờ làm việc chuẩn: Từ ${workStart} đến ${workEnd}.`,
          `Số lượng nhân sự đăng ký về sớm: ${earlyMembers.length} người; đi trễ: ${lateMembers.length} người${pendingMembers.length ? `; chưa chọn: ${pendingMembers.length} người` : ''}.`,
          ...members.map(memberLine),
          `Lý do: ${blank(fields.reason)}`,
        ] },
        { heading: '4. Đề nghị xem xét và phê duyệt', lines: [
          `Bộ phận ${department} kính trình Giám đốc xem xét, phê duyệt kế hoạch để bộ phận có cơ sở triển khai thực hiện và phối hợp với các bộ phận liên quan.`,
        ], plain: true },
      ],
      closing: ['Kính mong Giám đốc xem xét và phê duyệt.', 'Trân trọng cảm ơn!'],
      signerLabel: `BỘ PHẬN ${department.toLocaleUpperCase('vi-VN')}`,
    };
  }
  function getDocumentData(fields, employee) {
    if (fields.type === 'schedule-change') {
      return {
        title: titleFor(fields),
        name: employee.name || 'Đang tải thông tin tài khoản',
        dateText: date(fields.date),
        timeLabel: '',
        timeValue: '',
        reason: fields.reason || '',
        signatureName: (fields.signatureName || '').trim(),
        reasonLabel: '',
        commitment: '',
        evidenceRow: null,
        subjectRow: null,
        paymentRows: [],
        ...planData(fields),
      };
    }
    const isLeave = ['leave', 'unauthorized-leave', 'other'].includes(fields.type);
    const dateText = isLeave && fields.duration === 'multiple'
      ? `${date(fields.dateFrom)} đến ${date(fields.dateTo)}` : date(fields.date);
    const period = fields.halfDayPeriod === 'half-day-morning' ? 'Buổi sáng' : fields.halfDayPeriod === 'half-day-afternoon' ? 'Buổi chiều' : 'Chưa chọn';
    return {
      title: titleFor(fields),
      name: employee.name || 'Đang tải thông tin tài khoản',
      dateText,
      timeLabel: fields.type === 'half-day' ? 'Buổi làm việc' : isLeave || fields.type === 'payment' ? '' : fields.type === 'late' ? 'Giờ dự kiến đến' : 'Giờ dự kiến về',
      timeValue: fields.type === 'half-day' ? period : fields.time || 'Chưa chọn',
      reason: fields.reason || 'Nội dung lý do sẽ hiển thị tại đây khi bạn nhập.',
      signatureName: (fields.signatureName || '').trim(),
      addressee: fields.type === 'payment' ? fields.paymentFlow === 'accountant' ? 'Kính gửi: Bộ phận Kế toán' : 'Kính gửi: Ban Giám đốc và Bộ phận Kế toán' : 'Kính gửi: Ban Giám đốc và Bộ phận quản lý nhân sự',
      reasonLabel: fields.type === 'payment' ? 'Nội dung / Lý do thanh toán:' : 'Lý do đề xuất:',
      commitment: fields.type === 'payment' ? 'Kính đề nghị bộ phận phụ trách xem xét và thanh toán khoản chi nêu trên. Tôi cam kết thông tin đề xuất và chứng từ cung cấp là chính xác.' : 'Kính mong Ban Giám đốc và bộ phận phụ trách xem xét. Tôi cam kết thông tin trên là chính xác và thực hiện bàn giao công việc theo quy định.',
      evidenceRow: fields.type === 'half-day' && (fields.evidenceFileName || '').trim() ? ['Chứng từ đính kèm', fields.evidenceFileName.trim()] : null,
      subjectRow: fields.type === 'other' ? ['Nội dung đề xuất', String(fields.subject || '').trim() || 'Chưa nhập'] : null,
      paymentRows: fields.type === 'payment' ? [
        ['Luồng xử lý', fields.paymentFlow === 'accountant' ? 'Kế toán xác nhận trực tiếp' : 'CEO/Admin duyệt → Kế toán xác nhận'],
        ['Hạng mục thanh toán', fields.category || 'Chưa nhập'],
        ['Số tiền (VNĐ)', fields.amount && Number.isFinite(Number(fields.amount)) ? `${Number(fields.amount).toLocaleString('vi-VN')} VNĐ` : 'Chưa nhập'],
      ] : [],
    };
  }
  function render(fields, employee) {
    if (fields.type === 'payment') return paymentDocument.render(fields, employee);
    const data = getDocumentData(fields, employee);
    const signature = /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(fields.signatureData || '')
      ? `<img class="handwritten-signature" src="${escape(fields.signatureData)}" alt="Chữ ký người đề xuất">` : '';
    const confirmation = fields.saved && fields.status === 'approved' && /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(fields.approvalConfirmationData || '')
      ? `<img class="handwritten-signature" src="${escape(fields.approvalConfirmationData)}" alt="Xác nhận của người phê duyệt">` : '';
    if (data.sections) return renderPlan(fields, data, signature, confirmation);
    if (letterTypes.includes(fields.type)) return renderLetter(fields, data, signature, confirmation);
    const timeRow = data.timeLabel ? `<tr><th>${data.timeLabel}</th><td>${escape(data.timeValue)}</td></tr>` : '';
    return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${escape(data.title)}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#eef1f5;color:#202b3a;font:15px/1.7 "Times New Roman",serif}
article{max-width:794px;min-height:900px;margin:auto;padding:48px 44px;background:#fff}
header{text-align:center}header p{margin:0;font-weight:bold}.motto{display:inline-block;border-bottom:1px solid #202b3a;padding-bottom:5px}
h1{margin:38px 0 24px;text-align:center;font-size:22px;line-height:1.4}table{width:100%;border-collapse:collapse;margin:22px 0}
th,td{padding:9px 0;border-bottom:1px solid #e5e7eb;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{width:38%;font-weight:normal;color:#536174}
.reason{min-height:100px;white-space:pre-wrap;overflow-wrap:anywhere}.signatures{display:flex;justify-content:space-between;gap:24px;margin-top:35px;text-align:center}
.signatures{break-inside:avoid}.signatures>div{width:48%}.signatures p{margin:0}.signature-space{height:80px;display:flex;align-items:center;justify-content:center}.handwritten-signature{max-width:100%;height:80px;object-fit:contain}.signature-name{font-weight:bold}
.draft{margin-top:40px;color:#667085;font:12px/1.5 Arial,sans-serif;border-top:1px dashed #ccd3dd;padding-top:12px}
@page{size:A4;margin:18mm}@media print{body{background:#fff}article{padding:0;min-height:0;max-width:none}.draft{display:none}}
</style></head><body><article><header><p>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</p><p class="motto">Độc lập - Tự do - Hạnh phúc</p></header>
<h1>${escape(data.title)}</h1><p>${escape(data.addressee)}</p>
<table><tr><th>Người đề xuất</th><td>${escape(data.name)}</td></tr>${data.subjectRow ? `<tr><th>${data.subjectRow[0]}</th><td>${escape(data.subjectRow[1])}</td></tr>` : ''}
<tr><th>${fields.type === 'payment' ? 'Ngày đề xuất' : 'Ngày áp dụng'}</th><td>${data.dateText}</td></tr>${timeRow}${data.evidenceRow ? `<tr><th>${data.evidenceRow[0]}</th><td>${escape(data.evidenceRow[1])}</td></tr>` : ''}${data.paymentRows.map(([label, value]) => `<tr><th>${label}</th><td>${escape(value)}</td></tr>`).join('')}</table>
<p><strong>${escape(data.reasonLabel)}</strong></p><div class="reason">${escape(fields.reason) || 'Nội dung lý do sẽ hiển thị tại đây khi bạn nhập.'}</div>
<p>${escape(data.commitment)}</p>
<div class="signatures"><div><p><strong>Người đề xuất</strong></p><p>(Ký, ghi rõ họ tên)</p><div class="signature-space">${signature}</div><p class="signature-name">${escape((fields.signatureName || '').trim())}</p></div><div><p><strong>Người phê duyệt</strong></p><p>(Ký, ghi rõ họ tên)</p><div class="signature-space">${confirmation}</div></div></div>
${fields.saved ? '' : '<p class="draft">BẢN NHÁP — Bản in này không xác nhận đề xuất đã được gửi hoặc phê duyệt. Trạng thái chính thức được theo dõi trong ứng dụng.</p>'}
</article></body></html>`;
  }
  // Đơn cá nhân (đi trễ, về sớm, nửa ngày, nghỉ phép, khác, nghỉ không lương) theo mẫu giấy của công ty.
  const letterTypes = ['late', 'early-leave', 'half-day', 'leave', 'other', 'unauthorized-leave'];
  function renderLetter(fields, data, signature, confirmation) {
    const dots = '……………………';
    const text = (value) => String(value ?? '').trim();
    const value = (raw) => escape(text(raw)) || dots;
    const madeOn = /^\d{4}-\d{2}-\d{2}/.test(fields.createdAt || '') ? new Date(fields.createdAt) : new Date();
    const isDay = (raw) => /^\d{4}-\d{2}-\d{2}$/.test(raw || '');
    const multiple = ['leave', 'unauthorized-leave', 'other'].includes(fields.type) && fields.duration === 'multiple';
    const dayCount = multiple && isDay(fields.dateFrom) && isDay(fields.dateTo) && fields.dateTo >= fields.dateFrom
      ? Math.round((Date.parse(fields.dateTo) - Date.parse(fields.dateFrom)) / 86400000) + 1 : 0;
    const range = multiple
      ? `Từ ${date(fields.dateFrom)} đến ${date(fields.dateTo)}${dayCount ? ` (${dayCount} ngày)` : ''}`
      : `Ngày ${date(fields.date)}${['leave', 'unauthorized-leave'].includes(fields.type) && isDay(fields.date) ? ' (1 ngày)' : ''}`;
    const period = fields.halfDayPeriod === 'half-day-morning' ? 'Buổi sáng' : fields.halfDayPeriod === 'half-day-afternoon' ? 'Buổi chiều' : 'Chưa chọn';
    const evidence = text(fields.evidenceFileName);
    const specs = {
      late: { intro: 'Nay tôi làm đơn này để đề nghị Công ty cho tôi được đi trễ, như sau:', lines: [
        ['Ngày đi trễ', escape(date(fields.date))], ['Giờ dự kiến đến công ty', escape(text(fields.time) || 'Chưa chọn')], ['Lý do', value(fields.reason)]] },
      'early-leave': { intro: 'Nay tôi làm đơn này để đề nghị Công ty cho tôi được về sớm, như sau:', lines: [
        ['Ngày về sớm', escape(date(fields.date))], ['Giờ dự kiến về', escape(text(fields.time) || 'Chưa chọn')], ['Lý do', value(fields.reason)]] },
      'half-day': { intro: 'Nay tôi làm đơn này để đề nghị Công ty cho tôi được làm nửa ngày, như sau:', lines: [
        ['Ngày làm nửa ngày', escape(date(fields.date))], ['Buổi làm việc', escape(period)], ['Lý do', value(fields.reason)],
        ...(evidence ? [['Chứng từ đính kèm', escape(evidence)]] : [])] },
      leave: { intro: 'Nay tôi làm đơn này để xin Công ty cho tôi được nghỉ phép, như sau:', lines: [
        ['Thời gian xin nghỉ', escape(range)], ['Lý do xin nghỉ', value(fields.reason)]] },
      other: { intro: 'Nay tôi làm đơn này để đề xuất với Công ty nội dung sau:', lines: [
        ['Nội dung đề xuất', value(fields.subject)], ['Thời gian áp dụng', escape(range)], ['Lý do', value(fields.reason)]] },
      'unauthorized-leave': { intro: 'Nay tôi làm đơn này để xin Công ty cho tôi được nghỉ không lương, như sau:', lines: [
        ['Thời gian xin nghỉ dự kiến', escape(range)], ['Lý do xin nghỉ', value(fields.reason)],
        ['Các công việc còn dở dang/tồn đọng, đề xuất hướng giải quyết', value(fields.pendingWork)]],
        closing: 'Trong khi chờ đợi được Giám đốc công ty chấp thuận, tôi xin chân thành cám ơn!' },
    };
    const spec = specs[fields.type];
    return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${escape(data.title)}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#eef1f5;color:#111;font:15px/1.65 "Times New Roman",serif}
article{max-width:794px;min-height:900px;margin:auto;padding:44px 52px;background:#fff}
.company{display:block;width:fit-content;margin:0 0 0 30%;padding:2px 0 2px 12px;border-left:1.5px solid #1f4e79}.company p{margin:0}
.company .name{color:#1f6fb2;font-weight:bold;font-size:14px;letter-spacing:.02em}.company .addr{color:#c0392b;font-size:13px}.company .addr b{color:#1f4e79}
.rule{height:6px;margin:4px 0 18px;background:repeating-linear-gradient(135deg,#7fb0de 0 1.5px,transparent 1.5px 4px);border-bottom:1px solid #7fb0de}
header{text-align:center}header p{margin:0;font-weight:bold}
h1{margin:24px 0 14px;text-align:center;font-size:22px;line-height:1.35}
.to{display:flex;justify-content:center;gap:.5rem;margin-bottom:18px}.to em{font-weight:bold;text-decoration:underline}.to div p{margin:0;font-weight:bold}
.info{margin:0 0 6px}.info td{padding:3px 0;vertical-align:top}.info td:first-child{width:90px}
ul{margin:4px 0 8px;padding-left:22px;list-style:none}li{position:relative;margin:4px 0;overflow-wrap:anywhere;white-space:pre-wrap}li::before{content:"-";position:absolute;left:-16px}
p{overflow-wrap:anywhere}.place{text-align:right;font-style:italic;margin-top:14px}
.signatures{display:flex;justify-content:space-between;gap:24px;margin-top:10px;text-align:center;break-inside:avoid}.signatures>div{width:46%}.signatures p{margin:0}
.signature-space{height:80px;display:flex;align-items:center;justify-content:center}.handwritten-signature{max-width:100%;height:80px;object-fit:contain}.signature-name{font-weight:bold}
.draft{margin-top:40px;color:#667085;font:12px/1.5 Arial,sans-serif;border-top:1px dashed #ccd3dd;padding-top:12px}
@page{size:A4;margin:16mm}@media print{body{background:#fff}article{padding:0;min-height:0;max-width:none}.draft{display:none}}
</style></head><body><article>
<div class="company"><p class="name">CÔNG TY TNHH GUSA VIỆT NAM</p><p class="addr"><b>Địa chỉ:</b> ……………… TPHCM</p></div><div class="rule"></div>
<header><p>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</p><p>Độc lập – Tự do – Hạnh phúc</p></header>
<h1>${escape(data.title)}</h1>
<div class="to"><em>Kính gửi</em><span>:</span><div><p>- Giám đốc Công ty</p><p>- Bộ phận quản lý nhân sự</p></div></div>
<table class="info"><tr><td>Tôi tên</td><td>: ${value(data.name)}</td></tr><tr><td>Chức vụ</td><td>: ${value(fields.position)}</td></tr><tr><td>Bộ phận</td><td>: ${value(fields.department)}</td></tr></table>
<p>${spec.intro}</p>
<ul>${spec.lines.map(([label, content]) => `<li>${label}: ${content}</li>`).join('')}</ul>
<p>${spec.closing || 'Kính mong Giám đốc công ty xem xét, chấp thuận. Tôi xin chân thành cám ơn!'}</p>
<p class="place">TP.HCM, ngày ${madeOn.getDate()} tháng ${madeOn.getMonth() + 1} năm ${madeOn.getFullYear()}</p>
<div class="signatures"><div><p><strong>Người đề xuất</strong></p><p>(Ký, ghi rõ họ tên)</p><div class="signature-space">${signature}</div><p class="signature-name">${escape(text(fields.signatureName))}</p></div><div><p><strong>Người phê duyệt</strong></p><p>(Ký, ghi rõ họ tên)</p><div class="signature-space">${confirmation}</div></div></div>
${fields.saved ? '' : '<p class="draft">BẢN NHÁP — Bản in này không xác nhận đề xuất đã được gửi hoặc phê duyệt. Trạng thái chính thức được theo dõi trong ứng dụng.</p>'}
</article></body></html>`;
  }
  function renderPlan(fields, data, signature, confirmation) {
    const sections = data.sections.map((section) => `<h2>${escape(section.heading)}</h2>${section.plain
      ? section.lines.map((line) => `<p>${escape(line)}</p>`).join('')
      : `<ul>${section.lines.map((line) => `<li>${escape(line)}</li>`).join('')}</ul>`}`).join('');
    return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${escape(data.title)}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#eef1f5;color:#202b3a;font:15px/1.7 "Times New Roman",serif}
article{max-width:794px;min-height:900px;margin:auto;padding:48px 44px;background:#fff}
header{text-align:center}header p{margin:0;font-weight:bold}.motto{display:inline-block;border-bottom:1px solid #202b3a;padding-bottom:5px}
h1{margin:38px 0 24px;text-align:center;font-size:22px;line-height:1.4}h2{margin:18px 0 4px;font-size:16px}
ul{margin:0;padding-left:0;list-style:none}li::before{content:"- "}p,li{overflow-wrap:anywhere}
.signatures{display:flex;justify-content:space-between;gap:24px;margin-top:35px;text-align:center;break-inside:avoid}.signatures>div{width:48%}.signatures p{margin:0}
.signature-space{height:80px;display:flex;align-items:center;justify-content:center}.handwritten-signature{max-width:100%;height:80px;object-fit:contain}.signature-name{font-weight:bold}
.draft{margin-top:40px;color:#667085;font:12px/1.5 Arial,sans-serif;border-top:1px dashed #ccd3dd;padding-top:12px}
@page{size:A4;margin:18mm}@media print{body{background:#fff}article{padding:0;min-height:0;max-width:none}.draft{display:none}}
</style></head><body><article><header><p>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</p><p class="motto">Độc lập - Tự do - Hạnh phúc</p></header>
<h1>${escape(data.title)}</h1><p><strong>${escape(data.addressee)}</strong></p><p>${escape(data.intro)}</p>
${sections}
${data.closing.map((line) => `<p>${escape(line)}</p>`).join('')}
<div class="signatures"><div></div><div><p><strong>${escape(data.signerLabel)}</strong></p><p>(Ký, ghi rõ họ tên)</p><div class="signature-space">${signature}</div><p class="signature-name">${escape(data.signatureName)}</p></div></div>
${fields.saved ? '' : '<p class="draft">BẢN NHÁP — Bản in này không xác nhận đề xuất đã được gửi hoặc phê duyệt. Trạng thái chính thức được theo dõi trong ứng dụng.</p>'}
</article></body></html>`;
  }
  const api = { render, fromProposal, getDocumentData };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GusaProposalDocument = api;
})(typeof window !== 'undefined' ? window : globalThis);
