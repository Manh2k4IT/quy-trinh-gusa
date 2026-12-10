// Phiếu thu chi: lập phiếu thu tiền và xem danh sách phiếu đã lập.
(() => {
  const list = document.querySelector("[data-cashflow-list]");
  const notice = document.querySelector("[data-cashflow-notice]");
  const dialog = document.querySelector("[data-receipt-dialog]");
  const form = dialog.querySelector("form");
  const error = dialog.querySelector("[data-receipt-error]");
  const amountInput = form.elements.amount;
  const orderOptions = document.querySelector("#cashflow-orders");
  const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  const money = (value) => `${Number(value || 0).toLocaleString("vi-VN")} đ`;
  const dateOf = (value) => new Date(value).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
  let vouchers = [];
  let canDelete = false;

  // Ô chọn tài khoản (nguồn / đích): tìm kiếm, chia nhóm tiền mặt / ngân hàng, dùng được bằng bàn phím.
  const createAccountPicker = (picker) => {
  const pickerInput = picker.querySelector("input[type=hidden]");
  const pickerTrigger = picker.querySelector(".cf-picker-trigger");
  const pickerValue = picker.querySelector(".cf-picker-value");
  const pickerPanel = picker.querySelector(".cf-picker-panel");
  const pickerSearch = picker.querySelector(".cf-picker-search");
  const pickerList = picker.querySelector(".cf-picker-list");
  const pickerPlaceholder = pickerValue.textContent;
  const cashIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 12h.01M18 12h.01"/></svg>';
  const bankIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10h18M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18M12 3l9 5H3Z"/></svg>';
  const customerIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>';
  const supplierIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h11v9H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="18" r="1.8"/><circle cx="17" cy="18" r="1.8"/></svg>';
  const iconOf = (account) => ({ customer: customerIcon, supplier: supplierIcon, bank: bankIcon }[account.icon || (account.bank ? "bank" : "cash")] || cashIcon);
  let accounts = [];
  let activeIndex = -1;
  const parseAccount = (value) => {
    const [code, ...rest] = value.split(" - ");
    const company = rest.length > 1 && /^[A-Z]{3,}$/.test(rest[rest.length - 1]) ? rest.pop() : "";
    // "Tiền Việt Nam - Chi nhánh 01" hiển thị gọn: tên chính "Chi nhánh 01", dòng phụ "Tiền Việt Nam · CTTGVN".
    const prefix = rest.length > 1 ? rest.shift() : "";
    return { value, code, name: rest.join(" - ") || code, note: [prefix, company].filter(Boolean).join(" · "), bank: code.startsWith("112") };
  };
  const normalize = (value) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
  const visibleOptions = () => [...pickerList.querySelectorAll(".cf-picker-option")];
  const setActive = (index) => {
    const options = visibleOptions();
    activeIndex = options.length ? (index + options.length) % options.length : -1;
    options.forEach((option, position) => option.classList.toggle("is-active", position === activeIndex));
    options[activeIndex]?.scrollIntoView({ block: "nearest" });
  };
  const renderPicker = () => {
    const query = normalize(pickerSearch.value.trim());
    const matches = accounts.filter((account) => !query || normalize(`${account.code} ${account.name} ${account.note || ""}`).includes(query));
    // Danh sách có nhóm riêng (vd. Khách hàng / Nhà cung cấp) thì chia theo nhóm đó, không thì theo tiền mặt / ngân hàng.
    const groups = accounts.some((account) => account.group)
      ? [...new Set(accounts.map((account) => account.group))].map((title) => [title, matches.filter((account) => account.group === title)])
      : [["Tiền mặt", matches.filter((account) => !account.bank)], ["Ngân hàng", matches.filter((account) => account.bank)]];
    pickerList.innerHTML = matches.length
      ? groups.filter(([, items]) => items.length).map(([title, items]) => `<p class="cf-picker-group">${title}</p>${items.map((account) => `<div class="cf-picker-option${account.value === pickerInput.value ? " is-selected" : ""}${account.icon ? ` is-${account.icon}` : account.bank ? " is-bank" : ""}" role="option" aria-selected="${account.value === pickerInput.value}" data-value="${escape(account.value)}"><span class="cf-picker-icon">${iconOf(account)}</span><span class="cf-picker-text"><b>${escape(account.name)}</b>${account.note ? `<small>${escape(account.note)}</small>` : ""}</span><span class="cf-picker-code">${escape(account.code)}</span><svg class="cf-picker-check" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg></div>`).join("")}`).join("")
      : '<p class="cf-picker-none">Không tìm thấy tài khoản phù hợp.</p>';
    setActive(Math.max(0, visibleOptions().findIndex((option) => option.dataset.value === pickerInput.value)));
  };
  const showValue = () => {
    const account = accounts.find((item) => item.value === pickerInput.value);
    pickerValue.innerHTML = account ? `<span class="cf-picker-code">${escape(account.code)}</span><b>${escape(account.name)}</b>` : escape(pickerPlaceholder);
    picker.classList.toggle("has-value", Boolean(account));
  };
  const openPicker = () => {
    // Mở lên trên khi phía dưới (trong form) không đủ chỗ.
    const bounds = (picker.closest("dialog") || document.documentElement).getBoundingClientRect();
    const trigger = pickerTrigger.getBoundingClientRect();
    const below = Math.min(bounds.bottom, window.innerHeight) - trigger.bottom;
    const above = trigger.top - Math.max(bounds.top, 0);
    picker.classList.toggle("is-up", below < 340 && above > below);
    pickerPanel.hidden = false;
    pickerTrigger.setAttribute("aria-expanded", "true");
    pickerSearch.value = "";
    renderPicker();
    pickerSearch.focus();
  };
  const closePicker = (focusTrigger) => {
    if (pickerPanel.hidden) return;
    pickerPanel.hidden = true;
    pickerTrigger.setAttribute("aria-expanded", "false");
    if (focusTrigger) pickerTrigger.focus();
  };
  const choose = (value) => {
    pickerInput.value = value;
    showValue();
    closePicker(true);
  };
  pickerTrigger.addEventListener("click", () => (pickerPanel.hidden ? openPicker() : closePicker(true)));
  pickerSearch.addEventListener("input", renderPicker);
  pickerList.addEventListener("mousedown", (event) => event.preventDefault());
  pickerList.addEventListener("click", (event) => {
    const option = event.target.closest(".cf-picker-option");
    if (option) choose(option.dataset.value);
  });
  pickerList.addEventListener("mousemove", (event) => {
    const option = event.target.closest(".cf-picker-option");
    if (option) setActive(visibleOptions().indexOf(option));
  });
  pickerSearch.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setActive(activeIndex + (event.key === "ArrowDown" ? 1 : -1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const option = visibleOptions()[activeIndex];
      if (option) choose(option.dataset.value);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closePicker(true);
    } else if (event.key === "Tab") closePicker(false);
  });
  // Esc đóng danh sách trước, chưa đóng cả form.
  dialog.addEventListener("cancel", (event) => {
    if (!pickerPanel.hidden) {
      event.preventDefault();
      closePicker(true);
    }
  });
  document.addEventListener("click", (event) => { if (!picker.contains(event.target)) closePicker(false); });
  form.addEventListener("reset", () => setTimeout(() => { pickerInput.value = ""; showValue(); closePicker(false); }));
  return (values) => {
    // Chuỗi "số - tên - công ty" hoặc { value, code, name, unit }.
    accounts = values.map((item) => (typeof item === "string" ? parseAccount(item) : { value: item.value, code: item.code, name: item.name, note: item.note ?? (item.unit ? `Đơn vị: ${item.unit}` : ""), group: item.group, icon: item.icon, bank: String(item.code).startsWith("112") }));
    showValue();
  };
  };
  const pickers = Object.fromEntries([...document.querySelectorAll("[data-account-picker]")].map((root) => [root.dataset.accountPicker, createAccountPicker(root)]));
  let accountLists = null;
  // Phiếu thu: nguồn là khách hàng / nhà cung cấp, đích là quỹ / ngân hàng.
  // Phiếu chi: nguồn là quỹ / ngân hàng, đích là nhà cung cấp / khách hàng được hoàn tiền.
  const useSourceAccounts = (kind) => {
    if (!accountLists) return;
    pickers.source?.((kind === "thu" ? accountLists.receiptSourceAccounts : accountLists.sourceAccounts) || []);
    pickers.target?.((kind === "thu" ? accountLists.targetAccounts : accountLists.paymentTargetAccounts) || []);
  };

  const showNotice = (message) => {
    notice.textContent = message;
    notice.hidden = false;
  };

  // Lọc theo khoảng ngày, mặc định 7 ngày gần nhất.
  const fromInput = document.querySelector("[data-cfr-from]");
  const toInput = document.querySelector("[data-cfr-to]");
  const presets = [...document.querySelectorAll("[data-cfr-range]")];
  const countLabel = document.querySelector("[data-cfr-count]");
  const dayKey = (date) => date.toLocaleDateString("en-CA");
  const rangeOf = (preset) => {
    const today = new Date();
    if (preset === "today") return [today, today];
    if (preset === "month") return [new Date(today.getFullYear(), today.getMonth(), 1), today];
    const from = new Date();
    from.setDate(from.getDate() - (Number(preset) - 1));
    return [from, today];
  };
  const applyPreset = (preset) => {
    const [from, to] = rangeOf(preset);
    fromInput.value = dayKey(from);
    toInput.value = dayKey(to);
    presets.forEach((button) => button.classList.toggle("is-active", button.dataset.cfrRange === preset));
  };
  const inRange = (voucher) => {
    const day = dayKey(new Date(voucher.createdAt));
    return (!fromInput.value || day >= fromInput.value) && (!toInput.value || day <= toInput.value);
  };

  const render = () => {
    const shown = vouchers.filter(inRange);
    countLabel.textContent = `${shown.length} phiếu`;
    if (vouchers.length && !shown.length) {
      list.innerHTML = '<div class="cashflow-empty"><strong>Không có phiếu nào trong khoảng ngày này</strong><span>Chọn khoảng ngày khác để xem.</span></div>';
      return;
    }
    if (!vouchers.length) {
      list.innerHTML = '<div class="cashflow-empty"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12v18l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5L6 21Z"/><path d="M9.5 8h5M9.5 12h5M9.5 16h3"/></svg><strong>Chưa có phiếu thu chi</strong><span>Bấm "Tạo phiếu thu tiền" hoặc "Tạo phiếu chi tiền" để lập phiếu đầu tiên.</span></div>';
      return;
    }
    list.innerHTML = `<div class="cashflow-table-wrap"><table class="cashflow-table"><thead><tr><th>Số phiếu</th><th>Ngày</th><th>Khách hàng</th><th>Đơn hàng</th><th>Phương thức</th><th>Diễn giải</th><th class="is-amount">Số tiền</th><th><span class=\"cf-sr\">Thao tác</span></th></tr></thead><tbody>${shown.map((item) => `<tr><td><b>${escape(item.code)}</b></td><td>${escape(dateOf(item.createdAt))}</td><td><b>${escape(item.customerName)}</b>${item.phone ? `<small>${escape(item.phone)}</small>` : ""}</td><td>${escape(item.orderCode || "—")}</td><td>${escape(item.paymentMethod)}</td><td class="is-note">${escape(item.description || "—")}</td><td class="is-amount ${item.kind === "chi" ? "is-out" : "is-in"}">${item.kind === "chi" ? "−" : "+"}${escape(money(item.amount))}</td><td class="cf-row-actions"><div class="cf-row-buttons"><button type="button" class="cf-detail-button" data-detail-voucher="${escape(item.id)}" aria-label="Xem chi tiết phiếu ${escape(item.code)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7Z"/><circle cx="12" cy="12" r="3"/></svg>Chi tiết</button>${canDelete ? `<button type="button" data-bin-button data-delete-voucher="${escape(item.id)}" aria-label="Xóa phiếu ${escape(item.code)}"></button>` : ""}</div></td></tr>`).join("")}</tbody></table></div>`;
  };

  const load = () => fetch("/api/cash-vouchers", { cache: "no-store" })
    .then((response) => (response.ok ? response.json() : Promise.reject(new Error("load"))))
    .then((data) => {
      vouchers = data.vouchers || [];
      canDelete = Boolean(data.canDelete);
      if (!accountLists) {
        accountLists = data;
        useSourceAccounts(dialog.dataset.kind || "thu");
        pickers.company?.(data.companyBankAccounts || []);
      }
      render();
    })
    .catch(() => { list.innerHTML = '<p class="cashflow-notice">Không tải được danh sách phiếu. Vui lòng tải lại trang.</p>'; });

  // Gợi ý mã đơn hàng từ các đơn sản xuất; vẫn có thể gõ mã khác.
  const loadOrders = () => fetch("/api/production", { cache: "no-store" })
    .then((response) => (response.ok ? response.json() : { orders: [] }))
    .then((data) => {
      orderOptions.innerHTML = (data.orders || []).filter((order) => order.code).map((order) => `<option value="${escape(order.code)}">${escape(order.proposal?.productCode || "")}</option>`).join("");
    })
    .catch(() => {});

  // Số tiền hiển thị 1.000.000 khi gõ.
  amountInput.addEventListener("input", () => {
    const digits = amountInput.value.replace(/\D/g, "").replace(/^0+/, "").slice(0, 12);
    amountInput.value = digits ? Number(digits).toLocaleString("vi-VN") : "";
  });

  document.querySelectorAll("[data-cashflow-create]").forEach((button) => button.addEventListener("click", () => {
    // Một form dùng cho cả phiếu thu và phiếu chi; chỉ đổi chữ, biểu tượng và màu.
    const kind = button.dataset.cashflowCreate === "chi" ? "chi" : "thu";
    dialog.dataset.kind = kind;
    useSourceAccounts(kind);
    dialog.querySelectorAll(`[data-text-${kind}]`).forEach((element) => { element.textContent = element.getAttribute(`data-text-${kind}`); });
    dialog.querySelectorAll(`[data-placeholder-${kind}]`).forEach((element) => { element.placeholder = element.getAttribute(`data-placeholder-${kind}`); });
    notice.hidden = true;
    form.reset();
    error.hidden = true;
    dialog.showModal();
    form.elements.customerName.focus();
  }));
  dialog.querySelectorAll("[data-receipt-close]").forEach((button) => button.addEventListener("click", () => dialog.close()));
  dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    error.hidden = true;
    const submit = form.querySelector("[type=submit]");
    submit.disabled = true;
    const payload = Object.fromEntries(new FormData(form));
    payload.kind = dialog.dataset.kind === "chi" ? "chi" : "thu";
    payload.amount = payload.amount.replace(/\D/g, "");
    const missing = [...form.querySelectorAll("input[required], textarea[required]")].find((field) => field.type !== "radio" && !field.value.trim());
    if (missing) {
      const label = missing.closest(".cashflow-field")?.querySelector("span")?.textContent.replace("*", "").trim() || "thông tin bắt buộc";
      error.textContent = `Vui lòng nhập ${label.toLowerCase()}.`;
      error.hidden = false;
      submit.disabled = false;
      missing.focus();
      return;
    }
    if (!payload.companyBankAccount) {
      error.textContent = "Vui lòng chọn tài khoản ngân hàng Công ty.";
      error.hidden = false;
      submit.disabled = false;
      form.querySelector("[data-account-picker=company] .cf-picker-trigger")?.focus();
      return;
    }
    try {
      const response = await fetch("/api/cash-vouchers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      if (!response.ok) throw new Error((await response.text()) || "Không lưu được phiếu.");
      const { voucher } = await response.json();
      vouchers = [voucher, ...vouchers];
      render();
      dialog.close();
      showNotice(`Đã lưu phiếu ${voucher.kind === "chi" ? "chi" : "thu"} ${voucher.code} · ${money(voucher.amount)}.`);
    } catch (problem) {
      error.textContent = problem.message;
      error.hidden = false;
    } finally {
      submit.disabled = false;
    }
  });

  // Xem chi tiết một phiếu.
  const detailDialog = document.createElement("dialog");
  detailDialog.className = "cf-detail-dialog";
  detailDialog.setAttribute("aria-labelledby", "cf-detail-title");
  document.body.append(detailDialog);
  detailDialog.addEventListener("click", (event) => {
    if (event.target === detailDialog || event.target.closest("[data-detail-close]")) detailDialog.close();
  });
  const showDetail = (voucher) => {
    const isOut = voucher.kind === "chi";
    const when = new Date(voucher.createdAt).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" });
    const row = (label, value, wide) => `<div class="cf-detail-item${wide ? " is-wide" : ""}"><dt>${label}</dt><dd>${escape(value || "—")}</dd></div>`;
    detailDialog.dataset.kind = voucher.kind;
    detailDialog.innerHTML = `<div class="cf-detail-body"><div class="cf-detail-head"><div><span class="cf-detail-kind">${isOut ? "Phiếu chi tiền" : "Phiếu thu tiền"}</span><h2 id="cf-detail-title">${escape(voucher.code)}</h2><p>${escape(when)}${voucher.createdBy ? ` · Người lập: ${escape(voucher.createdBy)}` : ""}</p></div><button type="button" class="cf-detail-close" data-detail-close aria-label="Đóng">×</button></div>
      <div class="cf-detail-amount"><span>${isOut ? "Số tiền chi" : "Số tiền thu"}</span><b>${isOut ? "−" : "+"}${escape(money(voucher.amount))}</b><em>${escape(voucher.paymentMethod)}</em></div>
      <dl class="cf-detail-grid">
        ${row("Tên khách hàng", voucher.customerName, true)}
        ${row("Địa chỉ", voucher.address, true)}
        ${row("Số điện thoại", voucher.phone)}
        ${row(isOut ? "Chi tiền theo đơn hàng" : "Thu tiền theo đơn hàng", voucher.orderCode)}
        ${row("Tài khoản nguồn", voucher.sourceAccount, true)}
        ${row("Tài khoản đích", voucher.targetAccount, true)}
        ${row("Tài khoản ngân hàng Công ty", voucher.companyBankAccount, true)}
        ${row("Diễn giải", voucher.description, true)}
      </dl>
      <div class="cf-detail-foot"><button type="button" data-detail-close>Đóng</button></div></div>`;
    detailDialog.showModal();
    const detailBody = detailDialog.querySelector(".cf-detail-body");
    detailDialog.querySelector(".cf-detail-close")?.focus({ preventScroll: true });
    detailBody.scrollTop = 0;
    requestAnimationFrame(() => { detailBody.scrollTop = 0; });
  };
  list.addEventListener("click", (event) => {
    const button = event.target.closest("[data-detail-voucher]");
    const voucher = button && vouchers.find((item) => item.id === button.dataset.detailVoucher);
    if (voucher) showDetail(voucher);
  });

  // Xóa phiếu (chỉ Admin/CEO thấy nút).
  list.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-delete-voucher]");
    if (!button) return;
    const voucher = vouchers.find((item) => item.id === button.dataset.deleteVoucher);
    if (!voucher || !window.confirm(`Xóa phiếu ${voucher.code} (${voucher.customerName})? Không thể hoàn tác.`)) return;
    button.disabled = true;
    const response = await fetch(`/api/cash-vouchers/${encodeURIComponent(voucher.id)}`, { method: "DELETE" }).catch(() => null);
    if (!response?.ok) {
      button.disabled = false;
      window.alert((response && await response.text()) || "Không xóa được phiếu.");
      return;
    }
    vouchers = vouchers.filter((item) => item.id !== voucher.id);
    render();
    showNotice(`Đã xóa phiếu ${voucher.code}.`);
  });
  presets.forEach((button) => button.addEventListener("click", () => { applyPreset(button.dataset.cfrRange); render(); }));
  [fromInput, toInput].forEach((input) => input.addEventListener("change", () => {
    if (fromInput.value && toInput.value && fromInput.value > toInput.value) (input === fromInput ? toInput : fromInput).value = input.value;
    presets.forEach((button) => button.classList.remove("is-active"));
    render();
  }));
  applyPreset("7");
  load();
  loadOrders();
})();
