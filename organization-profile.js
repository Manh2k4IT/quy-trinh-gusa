const query = new URLSearchParams(window.location.search);
const nodeId = query.get("node");
const departmentName = query.get("department");
const nodeName = document.querySelector("[data-node-name]");
const nodeRole = document.querySelector("[data-node-role]");
const breadcrumbCurrent = document.querySelector(".breadcrumbs strong");
const profileStatus = document.querySelector("[data-profile-status]");
const memberList = document.querySelector("[data-member-list]");
const memberAdd = document.querySelector("[data-member-add]");
const memberForm = document.querySelector("[data-member-form]");
const memberCancel = document.querySelector("[data-member-cancel]");
const memberStatus = document.querySelector("[data-member-status]");
const startDateField = memberForm?.elements.workYears;
if (startDateField) {
  startDateField.name = "startDate";
  startDateField.type = "date";
  startDateField.removeAttribute("min");
  startDateField.removeAttribute("max");
  startDateField.removeAttribute("step");
  startDateField.placeholder = "";
  startDateField.closest("label").firstChild.textContent = "Ngày bắt đầu";
}
const topSearch = document.querySelector(".search-box input");
const memberStatusFilter = document.querySelector("[data-member-status-filter]");
const appShell = document.querySelector(".app-shell");
const sidebarToggle = document.querySelector(".sidebar-toggle");
const mobileMenuToggle = document.querySelector("[data-mobile-menu-toggle]");
const mobileMenuBackdrop = document.querySelector("[data-mobile-menu-backdrop]");

document.querySelector(".breadcrumbs .navigation-arrow")?.remove();

function ensureTopbarActions() {
  const actions = document.querySelector(".top-actions");
  if (!actions || actions.querySelector("[data-notification-trigger]")) return;
  const roleSwitch = actions.querySelector(".role-switch");
  roleSwitch?.insertAdjacentHTML("afterend", '<button class="top-icon notification-icon" type="button" data-notification-trigger aria-label="Thông báo"><svg class="bell-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></svg><b data-notification-count hidden></b></button>');
  const theme = actions.querySelector("[data-theme-trigger]");
  theme?.insertAdjacentHTML("afterend", '<button class="top-icon" type="button" data-color-trigger aria-label="Đổi màu giao diện"><svg class="palette-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 0 0 0 18h1.2a1.8 1.8 0 0 0 0-3.6h-.7a1.8 1.8 0 0 1 0-3.6H15a6 6 0 0 0 0-12H12Z" /><circle cx="7.5" cy="10" r="1" /><circle cx="10" cy="6.8" r="1" /><circle cx="14" cy="6.8" r="1" /></svg></button>');
}

ensureTopbarActions();

function applySavedPalette() {
  const palette = JSON.parse(localStorage.getItem("gusa-palette") || "null");
  document.documentElement.style.setProperty("--navy", palette?.primary || "#174b8e");
  document.documentElement.style.setProperty("--blue-100", palette?.surface || "#eaf2fa");
}

applySavedPalette();

const profileMenu = document.createElement("div");
profileMenu.className = "profile-menu";
profileMenu.hidden = true;
profileMenu.innerHTML = '<div class="profile-header"><div class="profile-avatar" data-profile-avatar>B</div><div><strong data-profile-name>Tài khoản Google</strong><small data-profile-email></small></div></div><div class="profile-role" data-profile-role>Nhân viên</div><a class="profile-logout" href="/auth/logout">Đăng xuất</a>';
const notificationMenu = document.createElement("div");
notificationMenu.className = "notification-menu";
notificationMenu.hidden = true;
notificationMenu.innerHTML = '<strong>Thông báo</strong><div class="notification-list"><p class="notification-empty">Đang tải thông báo...</p></div>';
const colorMenu = document.createElement("div");
colorMenu.className = "color-menu";
colorMenu.hidden = true;
colorMenu.innerHTML = '<strong>Màu giao diện</strong><div class="color-swatches"><button type="button" class="color-swatch palette-blue" data-theme-primary="#174b8e" data-theme-surface="#eaf2fa" aria-label="Bảng màu xanh dương"></button><button type="button" class="color-swatch palette-green" data-theme-primary="#247a58" data-theme-surface="#e9f5ef" aria-label="Bảng màu xanh lá"></button><button type="button" class="color-swatch palette-brown" data-theme-primary="#75483f" data-theme-surface="#f5eeeb" aria-label="Bảng màu nâu"></button><button type="button" class="color-swatch palette-red" data-theme-primary="#a44848" data-theme-surface="#f9eded" aria-label="Bảng màu đỏ"></button><button type="button" class="color-swatch palette-indigo" data-theme-primary="#5b4aa8" data-theme-surface="#efedfb" aria-label="Bảng màu chàm"></button><button type="button" class="color-swatch palette-teal" data-theme-primary="#167b83" data-theme-surface="#e6f5f5" aria-label="Bảng màu xanh ngọc"></button></div>';
document.querySelector(".workspace").append(notificationMenu, colorMenu, profileMenu);

document.querySelector("[data-notification-trigger]")?.addEventListener("click", (event) => {
  event.stopPropagation();
  notificationMenu.hidden = !notificationMenu.hidden;
  colorMenu.hidden = true;
  profileMenu.hidden = true;
});
document.querySelector("[data-color-trigger]")?.addEventListener("click", (event) => {
  event.stopPropagation();
  colorMenu.hidden = !colorMenu.hidden;
  notificationMenu.hidden = true;
  profileMenu.hidden = true;
});
document.querySelector("[data-top-avatar]")?.addEventListener("click", (event) => {
  event.stopPropagation();
  profileMenu.hidden = !profileMenu.hidden;
  notificationMenu.hidden = true;
  colorMenu.hidden = true;
});
document.querySelectorAll("[data-theme-primary]").forEach((button) => {
  button.addEventListener("click", () => {
    document.documentElement.style.setProperty("--navy", button.dataset.themePrimary);
    document.documentElement.style.setProperty("--blue-100", button.dataset.themeSurface);
    localStorage.setItem("gusa-palette", JSON.stringify({ primary: button.dataset.themePrimary, surface: button.dataset.themeSurface }));
    colorMenu.hidden = true;
  });
});
document.addEventListener("click", (event) => {
  if (!profileMenu.contains(event.target) && !event.target.closest("[data-top-avatar]")) profileMenu.hidden = true;
  if (!notificationMenu.contains(event.target) && !event.target.closest("[data-notification-trigger]")) notificationMenu.hidden = true;
  if (!colorMenu.contains(event.target) && !event.target.closest("[data-color-trigger]")) colorMenu.hidden = true;
});

function ensureInterfaceSettingsMenu() {
  const sidebarScroll = document.querySelector(".sidebar-scroll");
  if (!sidebarScroll || sidebarScroll.querySelector('a[href="interface-settings.html"]')) return;
  const label = document.createElement("p");
  label.className = "menu-label";
  label.textContent = "CÀI ĐẶT";
  const menu = document.createElement("nav");
  menu.className = "menu";
  const link = document.createElement("a");
  link.className = "menu-item";
  link.href = "interface-settings.html";
  link.innerHTML = '<span class="menu-icon">⚙</span><span>Cài đặt giao diện</span>';
  menu.append(link);
  const adminLabel = sidebarScroll.querySelector(".menu-label:nth-of-type(2)");
  sidebarScroll.insertBefore(label, adminLabel);
  sidebarScroll.insertBefore(menu, adminLabel);
}

ensureInterfaceSettingsMenu();
let isAdmin = false;
let members = [];
const statusLabels = { working: "Đang làm việc", leave: "Nghỉ phép", former: "Đã nghỉ việc" };
const adminMenu = document.querySelector(".sidebar-scroll nav:last-of-type");
if (adminMenu) adminMenu.hidden = true;
if (adminMenu?.previousElementSibling) adminMenu.previousElementSibling.hidden = true;

async function syncAccountRole() {
  const response = await fetch("/api/me", { cache: "no-store" });
  if (!response.ok) return;
  const user = (await response.json()).user;
  if (!user) return;
  const admin = user.role === "admin" || user.role === "ceo" || user.role === "hr";
  document.querySelectorAll("[data-user-name], .sidebar-account strong").forEach((element) => { element.textContent = user.name || user.email; });
  document.querySelectorAll("[data-user-avatar], .sidebar-account .avatar").forEach((element) => {
    if (!user.picture) return;
    const image = document.createElement("img");
    image.src = user.picture;
    image.alt = `Ảnh đại diện của ${user.name || user.email}`;
    element.replaceChildren(image);
  });
  document.querySelectorAll(".sidebar-account small, [data-user-role]").forEach((element) => {
    element.textContent = user.role === "ceo" ? "CEO" : user.role === "hr" ? "Hành chính nhân sự" : admin ? "Quản trị viên" : user.role === "accountant" ? "Kế toán trưởng" : user.role === "bookkeeper" ? "Kế toán" : user.role === "warehouse" ? "Vận hành kho" : user.role === "manager" ? "Quản lý cấp 1" : user.role === "production" ? "Sản xuất" : user.role === "sale" ? "Sale" : user.role === "hr" ? "Hành chính nhân sự" : "Nhân viên";
  });
  document.querySelectorAll(".role-chip").forEach((button) => {
    const originalRole = button.dataset.role || button.textContent.trim();
    button.dataset.role = originalRole;
    const currentLabel = user.role === "ceo" ? "CEO" : user.role === "hr" ? "Hành chính nhân sự" : admin ? "Quản trị" : user.role === "accountant" ? "Kế toán trưởng" : user.role === "bookkeeper" ? "Kế toán" : user.role === "warehouse" ? "Vận hành kho" : user.role === "manager" ? "Quản lý cấp 1" : user.role === "production" ? "Sản xuất" : user.role === "sale" ? "Sale" : user.role === "hr" ? "Hành chính nhân sự" : "Nhân viên";
    const isCurrentRole = user.role === "ceo"
      ? originalRole === "CEO"
      : admin
        ? originalRole === "Quản trị"
        : originalRole === "Nhân viên";
    button.textContent = isCurrentRole ? currentLabel : originalRole;
    button.hidden = !isCurrentRole;
    button.classList.toggle("is-selected", isCurrentRole);
  });
  if (user.picture) {
    const topAvatar = document.querySelector("[data-top-avatar]");
    const image = document.createElement("img");
    image.src = user.picture;
    image.referrerPolicy = "no-referrer";
    image.alt = `Ảnh đại diện của ${user.name || user.email}`;
    topAvatar.replaceChildren(image);
  }
  document.querySelector("[data-profile-name]").textContent = user.name || user.email || "Tài khoản Google";
  document.querySelector("[data-profile-email]").textContent = user.email || "";
  document.querySelector("[data-profile-role]").textContent = user.role === "ceo" ? "CEO" : user.role === "hr" ? "Hành chính nhân sự" : admin ? "Quản trị viên" : user.role === "accountant" ? "Kế toán trưởng" : user.role === "bookkeeper" ? "Kế toán" : user.role === "warehouse" ? "Vận hành kho" : user.role === "manager" ? "Quản lý cấp 1" : user.role === "production" ? "Sản xuất" : user.role === "sale" ? "Sale" : user.role === "hr" ? "Hành chính nhân sự" : "Nhân viên";
  if (user.picture) {
    const profileImage = document.createElement("img");
    profileImage.src = user.picture;
    profileImage.referrerPolicy = "no-referrer";
    profileImage.alt = `Ảnh đại diện của ${user.name || user.email}`;
    document.querySelector("[data-profile-avatar]").replaceChildren(profileImage);
  }
  if (adminMenu) adminMenu.hidden = !admin;
  if (adminMenu?.previousElementSibling) adminMenu.previousElementSibling.hidden = !admin;
}

if (localStorage.getItem("gusa-sidebar-collapsed") === "true") appShell.classList.add("is-collapsed");

function setMobileMenu(open) {
  appShell.classList.toggle("is-mobile-menu-open", open);
  mobileMenuBackdrop.hidden = !open;
  mobileMenuToggle.setAttribute("aria-expanded", String(open));
}

mobileMenuToggle.addEventListener("click", () => setMobileMenu(!appShell.classList.contains("is-mobile-menu-open")));
mobileMenuBackdrop.addEventListener("click", () => setMobileMenu(false));

sidebarToggle.addEventListener("click", () => {
  const collapsed = appShell.classList.toggle("is-collapsed");
  localStorage.setItem("gusa-sidebar-collapsed", String(collapsed));
});

function setTheme() {
  document.body.dataset.theme = localStorage.getItem("gusa-theme") || "light";
  document.querySelector("[data-theme-trigger]").addEventListener("click", () => {
    document.body.dataset.theme = document.body.dataset.theme === "dark" ? "light" : "dark";
    localStorage.setItem("gusa-theme", document.body.dataset.theme);
  });
}

function memberAvatar(member) {
  if (member.avatar) {
    const image = document.createElement("img");
    image.src = member.avatar;
    image.alt = `Ảnh đại diện của ${member.name}`;
    image.addEventListener("error", () => image.replaceWith(document.createTextNode(member.name.charAt(0).toUpperCase())));
    return image;
  }
  return document.createTextNode(member.name.charAt(0).toUpperCase());
}

function formatTenure(member) {
  if (!member.startDate) return member.workYears ? `${member.workYears} năm` : "Chưa cập nhật ngày bắt đầu";
  const startDate = new Date(`${member.startDate}T00:00:00`);
  const today = new Date();
  if (Number.isNaN(startDate.getTime()) || startDate > today) return "Ngày bắt đầu không hợp lệ";
  let years = today.getFullYear() - startDate.getFullYear();
  let months = today.getMonth() - startDate.getMonth();
  if (today.getDate() < startDate.getDate()) months -= 1;
  if (months < 0) { years -= 1; months += 12; }
  if (!years && !months) return "Dưới 1 tháng";
  return `${years ? `${years} năm` : ""}${years && months ? " " : ""}${months ? `${months} tháng` : ""}`;
}

const overviewStatuses = [
  { value: "all", label: "Tất cả" },
  { value: "working", label: "Đang làm việc" },
];

function memberCounts() {
  const counts = { all: members.length, working: 0, leave: 0, former: 0 };
  members.forEach((member) => { counts[member.status || "working"] = (counts[member.status || "working"] || 0) + 1; });
  return counts;
}

function initialsOf(text) {
  const words = String(text || "").replace(/[^\p{L}\p{N}\s&]/gu, " ").split(/\s+/).filter(Boolean);
  if (!words.length) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}

function renderOverview() {
  const heading = document.querySelector(".profile-page-heading");
  if (!heading) return;
  heading.classList.add("profile-hero");
  let badge = heading.querySelector(".profile-hero-badge");
  if (!badge) {
    badge = document.createElement("span");
    badge.className = "profile-hero-badge";
    badge.setAttribute("aria-hidden", "true");
    heading.prepend(badge);
  }
  if (!badge.querySelector("img")) badge.innerHTML = '<img src="logo1.png?v=2" alt="" />';
  let stats = heading.querySelector(".profile-hero-stats");
  if (!stats) {
    stats = document.createElement("div");
    stats.className = "profile-hero-stats";
    heading.append(stats);
  }
  const counts = memberCounts();
  stats.replaceChildren(...[
    ["Tổng nhân sự", counts.all, "total"],
    ["Đang làm việc", counts.working, "working"],
  ].map(([label, value, tone]) => {
    const tile = document.createElement("div");
    tile.className = `profile-stat profile-stat-${tone}`;
    const number = document.createElement("strong");
    number.textContent = value;
    const caption = document.createElement("span");
    caption.textContent = label;
    tile.append(number, caption);
    return tile;
  }));
  renderFilterChips(counts);
}

function renderFilterChips(counts) {
  const filters = memberStatusFilter.closest(".member-filters");
  if (!filters) return;
  memberStatusFilter.hidden = true;
  let chips = filters.querySelector(".member-filter-chips");
  if (!chips) {
    chips = document.createElement("div");
    chips.className = "member-filter-chips";
    chips.setAttribute("role", "tablist");
    chips.setAttribute("aria-label", "Lọc theo trạng thái");
    filters.append(chips);
  }
  chips.replaceChildren(...overviewStatuses.map((status) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "member-filter-chip";
    chip.setAttribute("role", "tab");
    const selected = memberStatusFilter.value === status.value;
    chip.classList.toggle("is-active", selected);
    chip.setAttribute("aria-selected", String(selected));
    chip.innerHTML = `<span></span><em>${counts[status.value] || 0}</em>`;
    chip.querySelector("span").textContent = status.label;
    chip.addEventListener("click", () => {
      memberStatusFilter.value = status.value;
      memberStatusFilter.dispatchEvent(new Event("change"));
    });
    return chip;
  }));
}

function renderEmptyState(title, text) {
  const empty = document.createElement("div");
  empty.className = "member-empty member-empty-state";
  empty.innerHTML = '<span class="member-empty-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M19 8v6M16 11h6"/></svg></span><strong></strong><p></p>';
  empty.querySelector("strong").textContent = title;
  empty.querySelector("p").textContent = text;
  if (isAdmin && !members.length) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "member-empty-action";
    button.textContent = "+ Thêm thành viên đầu tiên";
    button.addEventListener("click", () => openMemberForm());
    empty.append(button);
  }
  memberList.replaceChildren(empty);
}

function renderMembers() {
  renderOverview();
  memberList.replaceChildren();
  if (!members.length) {
    renderEmptyState("Chưa có thành viên", isAdmin ? "Thêm nhân sự để hiển thị trên hồ sơ và sơ đồ tổ chức." : "Phòng ban này chưa được cập nhật nhân sự.");
    return;
  }
    const queryText = topSearch?.value.trim().toLowerCase() || "";
    const selectedStatus = memberStatusFilter.value;
  const filteredMembers = members.filter((member) => {
      const matchesText = `${member.name} ${member.title} ${member.email}`.toLowerCase().includes(queryText);
    const matchesStatus = selectedStatus === "all" || (member.status || "working") === selectedStatus;
      return matchesText && matchesStatus;
  });
  if (!filteredMembers.length) {
    renderEmptyState("Không có thành viên phù hợp", "Thử chọn trạng thái khác hoặc xoá từ khoá tìm kiếm.");
    return;
  }
  filteredMembers.forEach((member) => {
    const link = document.createElement("a");
    link.className = "member-card";
    link.href = `organization-member-profile.html?node=${encodeURIComponent(nodeId)}&member=${encodeURIComponent(member.id)}`;
    const avatar = document.createElement("span");
    avatar.className = "member-avatar";
    avatar.append(memberAvatar(member));
    const body = document.createElement("span");
    body.className = "member-card-body";
    const identity = document.createElement("span");
    identity.className = "member-card-identity";
    const nameRow = document.createElement("span");
    nameRow.className = "member-card-name-row";
    const name = document.createElement("strong");
    name.textContent = member.name;
    const status = document.createElement("span");
    status.className = `member-status member-status-${member.status || "working"}`;
    status.textContent = statusLabels[member.status || "working"];
    nameRow.append(name, status);
    const title = document.createElement("small");
    title.className = "member-card-title";
    title.textContent = member.title || "Chưa cập nhật chức danh";
    const meta = document.createElement("span");
    meta.className = "member-card-meta";
    const metaItem = (iconPath, text, muted) => {
      const item = document.createElement("span");
      item.className = `member-card-meta-item${muted ? " is-muted" : ""}`;
      item.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPath}</svg><span></span>`;
      item.querySelector("span").textContent = text;
      return item;
    };
    const contactText = member.email || member.phone || "";
    meta.append(metaItem(member.email ? '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>' : '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>', contactText || "Chưa có liên hệ", !contactText));
    const tenure = member.startDate || member.workYears ? formatTenure(member) : "";
    meta.append(metaItem('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', tenure ? `Thâm niên ${tenure}` : "Chưa có ngày bắt đầu", !tenure));
    identity.append(nameRow, title, meta);
    const description = document.createElement("span");
    description.className = "member-card-description";
    const descriptionLabel = document.createElement("em");
    descriptionLabel.textContent = "Mô tả công việc";
    const descriptionText = document.createElement("span");
    descriptionText.className = `member-card-description-text${member.description ? "" : " is-muted"}`;
    descriptionText.textContent = member.description || "Chưa có mô tả công việc";
    description.append(descriptionLabel, descriptionText);
    body.append(identity, description);
    link.append(avatar, body);
    if (isAdmin) {
      const edit = document.createElement("span");
      edit.className = "member-card-edit";
      edit.textContent = "›";
      link.append(edit);
    }
    memberList.append(link);
  });
}

function openMemberForm(member = null) {
  ["id", "name", "title", "email", "phone", "startDate", "status", "description"].forEach((key) => {
    memberForm.elements[key].value = member?.[key] || "";
  });
  memberForm.elements.avatar.value = "";
  memberForm.dataset.currentAvatar = member?.avatar || "";
  memberForm.elements.status.value = member?.status || "working";
  memberForm.hidden = false;
  memberList.hidden = true;
  memberAdd.hidden = true;
  memberForm.elements.name.focus();
}

async function loadPage() {
  let effectiveNodeId = nodeId;
  console.log("[DEBUG] loadPage - nodeId:", nodeId, "department:", departmentName);
  if (!effectiveNodeId && departmentName) {
    const meResponse = await fetch("/api/me", { cache: "no-store" });
    if (!meResponse.ok) throw new Error("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
    const me = await meResponse.json();
    isAdmin = me.user?.role === "admin" || me.user?.role === "ceo" || me.user?.role === "hr";
    members = [];
    nodeName.textContent = departmentName;
    nodeRole.textContent = "Phòng ban trong sơ đồ tổ chức Gusa";
    breadcrumbCurrent.textContent = `Sơ đồ tổ chức / ${departmentName}`;
    memberAdd.hidden = !isAdmin;
    renderMembers();
    return;
  }
  if (!effectiveNodeId) throw new Error("Thiếu vị trí cần xem");
  const [chartResponse, membersResponse, meResponse] = await Promise.all([
    fetch("/api/organization-chart", { cache: "no-store" }),
    fetch(`/api/organization-members/${encodeURIComponent(effectiveNodeId)}`, { cache: "no-store" }),
    fetch("/api/me", { cache: "no-store" }),
  ]);
  if ([chartResponse, membersResponse, meResponse].some((response) => response.status === 403)) {
    throw new Error("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
  }
  if (![chartResponse, membersResponse, meResponse].every((response) => response.ok)) throw new Error("Không thể tải dữ liệu thành viên.");
  const chart = await chartResponse.json();
  const membersData = await membersResponse.json();
  const me = await meResponse.json();
  const node = (chart.nodes || []).find((item) => item.id === effectiveNodeId);
  if (!node) {
    members = [];
    renderMembers();
    throw new Error("Vị trí này không còn tồn tại trong sơ đồ. Vui lòng chọn lại từ sơ đồ tổ chức.");
  }
  isAdmin = me.user?.role === "admin" || me.user?.role === "ceo" || me.user?.role === "hr";
  members = membersData.members || [];
  nodeName.textContent = node.name;
  nodeRole.textContent = node.role || "Phòng ban trong sơ đồ tổ chức Gusa";
  breadcrumbCurrent.textContent = `Sơ đồ tổ chức / ${node.name}`;
  memberAdd.hidden = !isAdmin;
  renderMembers();
}

window.addEventListener("pageshow", (event) => {
  if (event.persisted) loadPage().catch((error) => {
    profileStatus.textContent = error.message || "Không thể tải dữ liệu thành viên.";
  });
});

memberAdd.addEventListener("click", () => openMemberForm());
memberStatusFilter.addEventListener("change", renderMembers);
topSearch?.addEventListener("input", renderMembers);
memberCancel.addEventListener("click", () => {
  memberForm.hidden = true;
  memberList.hidden = false;
  memberAdd.hidden = !isAdmin;
});
memberForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  memberStatus.textContent = "Đang lưu thành viên...";
  const member = Object.fromEntries(new FormData(memberForm));
  const avatarFile = memberForm.elements.avatar.files[0];
  if (avatarFile) {
    if (avatarFile.size > 5 * 1024 * 1024) {
      memberStatus.textContent = "Ảnh đại diện không được vượt quá 5 MB.";
      return;
    }
    member.avatar = await readFileAsDataUrl(avatarFile);
  } else {
    member.avatar = memberForm.dataset.currentAvatar || "";
  }
  let targetNodeId = nodeId;
  if (!targetNodeId && departmentName) {
    try {
      const chartResponse = await fetch("/api/organization-chart", { cache: "no-store" });
      if (chartResponse.ok) {
        const chart = await chartResponse.json();
        const matchingNode = (chart.nodes || []).find((node) => node.name.trim().toLowerCase() === departmentName.trim().toLowerCase());
        if (matchingNode) targetNodeId = matchingNode.id;
      }
    } catch {
      // bỏ qua — server sẽ tự tạo node theo tên vị trí khi lưu
    }
  }
  let response;
  try {
    response = await fetch(`/api/organization-members/${encodeURIComponent(targetNodeId || "")}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ member, nodeName: departmentName || nodeName.textContent || "" }),
    });
  } catch {
    memberStatus.textContent = "Không thể kết nối máy chủ. Vui lòng thử lại.";
    return;
  }
  if (response.status === 403) {
    memberStatus.textContent = "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
    return;
  }
  if (!response.ok) {
    const serverMessage = (await response.text()).trim();
    memberStatus.textContent = serverMessage || "Không thể lưu thành viên.";
    return;
  }
  const savedData = await response.json();
  members = savedData.members;
  if (!nodeId && savedData.nodeId) {
    const url = new URL(window.location.href);
    url.searchParams.delete("department");
    url.searchParams.set("node", savedData.nodeId);
    window.history.replaceState(history.state, "", url);
    window.location.reload();
    return;
  }
  memberForm.hidden = true;
  memberList.hidden = false;
  memberAdd.hidden = !isAdmin;
  memberStatus.textContent = "Đã lưu hồ sơ thành viên.";
  renderMembers();
});

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(reader.result));
    reader.addEventListener("error", reject);
    reader.readAsDataURL(file);
  });
}

document.querySelector("[data-history-back]")?.addEventListener("click", () => history.back());
setTheme();
syncAccountRole();
loadPage().catch((error) => {
  profileStatus.textContent = error.message || "Không thể tải hồ sơ.";
});
