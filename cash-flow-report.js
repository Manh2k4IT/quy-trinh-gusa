// Báo cáo thu/chi: các phiếu theo thứ tự thời gian, số dư cộng dồn = thu − chi.
// Lọc theo khoảng ngày (mặc định 7 ngày gần nhất); số dư vẫn cộng dồn từ phiếu đầu tiên nên luôn đúng.
(() => {
  const body = document.querySelector("[data-cfr-body]");
  const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  const money = (value) => Number(value || 0).toLocaleString("vi-VN");
  const dateOf = (value) => new Date(value).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
  const fromInput = document.querySelector("[data-cfr-from]");
  const toInput = document.querySelector("[data-cfr-to]");
  const presets = [...document.querySelectorAll("[data-cfr-range]")];
  const countLabel = document.querySelector("[data-cfr-count]");
  const dayKey = (date) => date.toLocaleDateString("en-CA");
  const daysAgo = (count) => { const date = new Date(); date.setDate(date.getDate() - count); return date; };
  const rangeOf = (preset) => {
    const today = new Date();
    if (preset === "today") return [today, today];
    if (preset === "month") return [new Date(today.getFullYear(), today.getMonth(), 1), today];
    return [daysAgo(Number(preset) - 1), today];
  };
  const applyPreset = (preset) => {
    const [from, to] = rangeOf(preset);
    fromInput.value = dayKey(from);
    toInput.value = dayKey(to);
    presets.forEach((button) => button.classList.toggle("is-active", button.dataset.cfrRange === preset));
  };
  let vouchers = [];

  // Số tài khoản ngân hàng của phiếu: tài khoản ngân hàng Công ty, không có thì tài khoản 112x trong nguồn / đích.
  const bankAccountOf = (voucher) => {
    const account = voucher.companyBankAccount || [voucher.targetAccount, voucher.sourceAccount].find((value) => String(value || "").startsWith("112")) || "";
    if (!account) return "—";
    const [code, ...rest] = account.split(" - ");
    return `<span class="cfr-bank"><span class="cfr-code">${escape(code)}</span>${escape(rest.join(" - "))}</span>`;
  };

  const render = () => {
    let balance = 0;
    const from = fromInput.value || "0000-00-00";
    const to = toInput.value || "9999-99-99";
    const rows = vouchers.flatMap((voucher) => {
      const isOut = voucher.kind === "chi";
      balance += isOut ? -voucher.amount : voucher.amount;
      const day = dayKey(new Date(voucher.createdAt));
      if (day < from || day > to) return [];
      return `<tr><td><b>${escape(voucher.code)}</b></td><td>${escape(dateOf(voucher.createdAt))}</td><td class="cfr-note">${escape(voucher.description || voucher.customerName)}${voucher.description ? `<small>${escape(voucher.customerName)}</small>` : ""}</td><td class="cfr-money is-in">${isOut ? "" : money(voucher.amount)}</td><td class="cfr-money is-out">${isOut ? money(voucher.amount) : ""}</td><td class="cfr-money cfr-balance${balance < 0 ? " is-negative" : ""}">${money(balance)}</td><td>${bankAccountOf(voucher)}</td></tr>`;
    });
    body.innerHTML = rows.join("") || `<tr><td colspan="7" class="cfr-empty">${vouchers.length ? "Không có phiếu nào trong khoảng ngày này." : "Chưa có phiếu thu chi nào."}</td></tr>`;
    countLabel.textContent = `${rows.length} phiếu`;
  };

  presets.forEach((button) => button.addEventListener("click", () => { applyPreset(button.dataset.cfrRange); render(); }));
  [fromInput, toInput].forEach((input) => input.addEventListener("change", () => {
    // Chọn ngày bằng lịch thì bỏ chọn nút nhanh; ngày bắt đầu không được sau ngày kết thúc.
    if (fromInput.value && toInput.value && fromInput.value > toInput.value) (input === fromInput ? toInput : fromInput).value = input.value;
    presets.forEach((button) => button.classList.remove("is-active"));
    render();
  }));
  applyPreset("7");

  fetch("/api/cash-vouchers", { cache: "no-store" })
    .then((response) => (response.ok ? response.json() : Promise.reject(new Error("load"))))
    .then((data) => {
      vouchers = (data.vouchers || []).slice().sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.code.localeCompare(b.code));
      render();
    })
    .catch(() => { body.innerHTML = '<tr><td colspan="7" class="cfr-empty">Không tải được dữ liệu. Vui lòng tải lại trang.</td></tr>'; });
})();
