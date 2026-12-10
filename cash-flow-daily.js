// Thống kê tiền theo ngày: mỗi tài khoản ngân hàng có
// đầu ngày (= tồn cuối ngày hôm trước), tổng thu, tổng chi và tồn cuối ngày = đầu + thu − chi.
// Phiếu thu cộng vào tài khoản đích; phiếu chi trừ ở tài khoản nguồn. Tài khoản đó không phải ngân hàng thì lấy
// "Tài khoản ngân hàng Công ty" của phiếu. Tài khoản khớp theo số tài khoản.
(() => {
  const body = document.querySelector("[data-cfd-body]");
  const dateInput = document.querySelector("[data-cfd-date]");
  const note = document.querySelector("[data-cfd-note]");
  const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  const money = (value) => Number(value || 0).toLocaleString("vi-VN");
  const dayKey = (date) => date.toLocaleDateString("en-CA");
  const codeOf = (account) => String(account || "").split(" - ")[0].trim();
  let accounts = [];
  let vouchers = [];

  const movementOf = (voucher, known) => {
    const own = codeOf(voucher.kind === "chi" ? voucher.sourceAccount : voucher.targetAccount);
    return { code: known.has(own) ? own : codeOf(voucher.companyBankAccount), amount: voucher.kind === "chi" ? -voucher.amount : voucher.amount };
  };

  const render = () => {
    const day = dateInput.value || dayKey(new Date());
    const stats = new Map(accounts.map((account) => [account.code, { opening: 0, income: 0, expense: 0 }]));
    let unassigned = 0;
    vouchers.forEach((voucher) => {
      const voucherDay = dayKey(new Date(voucher.createdAt));
      if (voucherDay > day) return;
      const { code, amount } = movementOf(voucher, stats);
      const row = stats.get(code);
      if (!row) {
        if (voucherDay === day) unassigned += 1;
        return;
      }
      if (voucherDay < day) row.opening += amount;
      else if (amount >= 0) row.income += amount;
      else row.expense -= amount;
    });
    body.innerHTML = accounts.map((account) => {
      const row = stats.get(account.code);
      const closing = row.opening + row.income - row.expense;
      const idle = !row.opening && !row.income && !row.expense;
      return `<tr class="${idle ? "is-idle" : ""}"><td><span class="cfd-account"><span class="cfd-code">${escape(account.code)}</span><span><b>${escape(account.name)}</b>${account.note ? `<small>${escape(account.note)}</small>` : ""}</span></span></td><td class="cfd-money${row.opening < 0 ? " is-negative" : ""}">${money(row.opening)}</td><td class="cfd-money is-in">${row.income ? money(row.income) : "—"}</td><td class="cfd-money is-out">${row.expense ? money(row.expense) : "—"}</td><td class="cfd-money cfd-closing${closing < 0 ? " is-negative" : ""}">${money(closing)}</td></tr>`;
    }).join("") || '<tr><td colspan="5" class="cfd-empty">Chưa có danh sách tài khoản.</td></tr>';
    note.hidden = !unassigned;
    note.textContent = unassigned ? `${unassigned} phiếu trong ngày không dùng tài khoản ngân hàng nên không có trong bảng.` : "";
  };

  const shiftDay = (step) => {
    const date = new Date(`${dateInput.value || dayKey(new Date())}T12:00:00`);
    date.setDate(date.getDate() + step);
    dateInput.value = dayKey(date);
    render();
  };
  document.querySelector("[data-cfd-prev]").addEventListener("click", () => shiftDay(-1));
  document.querySelector("[data-cfd-next]").addEventListener("click", () => shiftDay(1));
  document.querySelector("[data-cfd-today]").addEventListener("click", () => { dateInput.value = dayKey(new Date()); render(); });
  dateInput.addEventListener("change", render);
  dateInput.value = dayKey(new Date());

  fetch("/api/cash-vouchers", { cache: "no-store" })
    .then((response) => (response.ok ? response.json() : Promise.reject(new Error("load"))))
    .then((data) => {
      // Khoản mục: các tài khoản ngân hàng Công ty (số, tên, đơn vị).
      accounts = (data.companyBankAccounts || []).map((account) => ({ code: account.code, name: account.name, note: account.unit ? `Đơn vị: ${account.unit}` : "" }));
      vouchers = data.vouchers || [];
      render();
    })
    .catch(() => { body.innerHTML = '<tr><td colspan="5" class="cfd-empty">Không tải được dữ liệu. Vui lòng tải lại trang.</td></tr>'; });
})();
