const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createCashVouchers } = require('../cash-vouchers');

test('cash vouchers: receipts are validated, numbered per month and listed by owner', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'gusa-cash-'));
  const admin = { id: 'admin', name: 'Admin', role: 'admin', status: 'active' };
  const staff = { id: 'staff', name: 'Bình', role: 'sale', status: 'active' };
  let viewer = null;
  let response;
  const vouchers = createCashVouchers({
    dataPath: (name) => path.join(directory, name), getCurrentUser: () => viewer, isManagementUser: (user) => user?.role === 'admin',
    sendJson: (res, status, body) => { response = { status, body }; }, send: (res, status, body) => { response = { status, body }; },
    now: () => Date.parse('2026-12-10T03:00:00Z'),
  });
  const call = (method, payload) => vouchers.handle(Object.assign((async function* () { if (payload) yield JSON.stringify(payload); })(), { url: '/api/cash-vouchers', method }), {});
  const receipt = { kind: 'thu', customerName: 'Chị Lan', address: '12 Lê Lợi', phone: '0901 234 567', orderCode: 'SX-2611-006', amount: '1.500.000', paymentMethod: 'Chuyển khoản', description: 'Cọc đơn', sourceAccount: '131.02 - Phải thu của khách hàng - Kho vải Quận 4', targetAccount: '1121.010 - Techcombank Minh Trang', companyBankAccount: '1121.03 - ACB Xưởng May' };
  try {
    assert.equal(await vouchers.handle({ url: '/api/other', method: 'GET' }, {}), false);
    await call('GET');
    assert.equal(response.status, 403);

    viewer = staff;
    await call('POST', { ...receipt, customerName: ' ' });
    assert.deepEqual([response.status, response.body], [400, 'Vui lòng nhập tên khách hàng.']);
    for (const field of ['address', 'phone', 'orderCode', 'description', 'companyBankAccount']) {
      await call('POST', { ...receipt, [field]: ' ' });
      assert.equal(response.status, 400, field);
    }
    await call('POST', { ...receipt, amount: '0' });
    assert.equal(response.status, 400);
    await call('POST', { ...receipt, paymentMethod: 'Vàng' });
    assert.equal(response.status, 400);

    await call('POST', { ...receipt, sourceAccount: 'VCB lạ' });
    assert.deepEqual([response.status, response.body], [400, 'Tài khoản nguồn không có trong danh sách.']);

    await call('POST', { ...receipt, targetAccount: 'TCB lạ' });
    assert.deepEqual([response.status, response.body], [400, 'Tài khoản đích không có trong danh sách.']);

    await call('POST', { ...receipt, companyBankAccount: 'ACB Công ty - ACB' });
    assert.deepEqual([response.status, response.body], [400, 'Tài khoản ngân hàng Công ty không có trong danh sách.']);

    await call('POST', { ...receipt, sourceAccount: '1121.04 - Vietcombank Bến Thành' });
    assert.equal(response.status, 400);
    await call('POST', { ...receipt, sourceAccount: '3341 - Phải trả công nhân viên' });
    assert.equal(response.status, 201);
    viewer = admin;
    await call('GET');
    fs.writeFileSync(path.join(directory, 'cash-vouchers.json'), '[]');
    viewer = staff;

    await call('POST', receipt);
    assert.equal(response.status, 201);
    assert.deepEqual([response.body.voucher.code, response.body.voucher.amount, response.body.voucher.createdBy, response.body.voucher.companyBankAccount], ['PT-2612-001', 1500000, 'Bình', '1121.03 - ACB Xưởng May']);
    viewer = admin;
    await call('POST', { ...receipt, customerName: 'Anh Minh', amount: 200000 });
    assert.equal(response.body.voucher.code, 'PT-2612-002');
    // Phiếu chi lấy tiền từ quỹ / ngân hàng, không phải tài khoản phải thu.
    await call('POST', { ...receipt, kind: 'chi', customerName: 'Xưởng may', amount: 300000 });
    assert.equal(response.status, 400);
    await call('POST', { ...receipt, kind: 'chi', customerName: 'Xưởng may', amount: 300000, sourceAccount: '1111.02 - Tiền Việt Nam - Kho vải Quận 4' });
    assert.equal(response.status, 400);
    await call('POST', { ...receipt, kind: 'chi', customerName: 'Xưởng may', amount: 300000, sourceAccount: '1111.02 - Tiền Việt Nam - Kho vải Quận 4', targetAccount: '331.03 - Phải trả cho người bán - Thời Trang Q4' });
    assert.deepEqual([response.status, response.body.voucher.code, response.body.voucher.kind], [201, 'PC-2612-001', 'chi']);

    await call('GET');
    assert.deepEqual(response.body.vouchers.map((item) => item.customerName), ['Xưởng may', 'Anh Minh', 'Chị Lan']);
    viewer = staff;
    await call('GET');
    assert.deepEqual(response.body.vouchers.map((item) => item.customerName), ['Chị Lan']);

    // Xóa phiếu: chỉ Admin/CEO.
    const target = response.body.vouchers[0].id;
    const remove = (id) => vouchers.handle({ url: `/api/cash-vouchers/${id}`, method: 'DELETE' }, {});
    assert.equal(response.body.canDelete, false);
    await remove(target);
    assert.equal(response.status, 403);
    viewer = { id: 'hr', name: 'HCNS', role: 'hr', status: 'active' };
    await remove(target);
    assert.equal(response.status, 403);
    for (const role of ['employee', 'hr', 'warehouse']) {
      viewer = { id: role, name: role, role, status: 'active' };
      await call('GET');
      assert.equal(response.status, 403, role);
    }
    viewer = { id: 'kt', name: 'Kế toán', role: 'bookkeeper', status: 'active' };
    await call('GET');
    assert.equal(response.status, 200);
    assert.ok(response.body.vouchers.length >= 1);
    viewer = admin;
    await call('GET');
    assert.equal(response.body.canDelete, true);
    await remove(target);
    assert.deepEqual([response.status, response.body.deleted], [200, target]);
    await remove(target);
    assert.equal(response.status, 404);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
