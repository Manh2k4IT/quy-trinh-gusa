// "Đề xuất cải tiến phần mềm": anyone sends a suggestion and follows its status; Admin/CEO open
// improvement.html?view=review to see every suggestion with a priority estimate and approve or reject it.
(() => {
  const params = new URLSearchParams(location.search);
  const root = document.querySelector('[data-improvement-root]');
  const list = document.querySelector('[data-improvement-list]');
  const tabs = document.querySelector('[data-improvement-tabs]');
  const sortSelect = document.querySelector('[data-improvement-sort]');
  const pageStatus = document.querySelector('[data-improvement-status]');
  const dialog = document.querySelector('[data-improvement-dialog]');
  const form = dialog.querySelector('form');
  const formStatus = dialog.querySelector('[data-form-status]');
  let items = [];
  let options = null;
  let reviewing = false;
  let activeTab = 'pending';

  const escapeText = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const multiline = (value) => escapeText(value).replace(/\n/g, '<br />');
  const dateText = (value) => (value ? new Date(value).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

  // ---------------------------------------------------------------- form
  const kindCopy = {
    bug: { current: 'Lỗi xảy ra thế nào?', currentHint: 'VD: Bấm “Gửi đề xuất” thì hiện “Không thể tải đề xuất”, đơn không được gửi.', example: 'Các bước để thấy lỗi', exampleHint: 'VD: 1. Vào Đề xuất → Thanh toán  2. Đính kèm file PDF 8MB  3. Bấm Gửi' },
    default: { current: 'Hiện tại bạn đang làm thế nào, vướng ở đâu?', currentHint: 'VD: Cuối tháng phải mở từng nhân viên để chép số ngày công sang Excel, mất cả buổi chiều.', example: 'Ví dụ cụ thể', exampleHint: 'Một tình huống thật bạn đã gặp gần đây (không bắt buộc).' },
  };

  function chips(name, table, required = true, checked = '') {
    return Object.entries(table).map(([value, label]) => `<label class="improvement-chip"><input type="radio" name="${name}" value="${value}"${required ? ' required' : ''}${value === checked ? ' checked' : ''} /><span>${escapeText(label)}</span></label>`).join('');
  }

  function buildForm() {
    form.querySelector('[name="area"]').innerHTML = `<option value="">— Chọn chức năng —</option>${options.areas.map((area) => `<option>${escapeText(area)}</option>`).join('')}`;
    form.querySelector('[data-chips="kind"]').innerHTML = chips('kind', options.kinds);
    form.querySelector('[data-chips="reach"]').innerHTML = chips('reach', options.reaches);
    form.querySelector('[data-chips="frequency"]').innerHTML = chips('frequency', options.frequencies);
    form.querySelector('[data-chips="impact"]').innerHTML = chips('impact', options.impacts);
    form.querySelector('[data-chips="urgency"]').innerHTML = chips('urgency', options.urgencies, false, 'normal');
    applyKindCopy();
  }

  function applyKindCopy() {
    const copy = kindCopy[form.elements.kind?.value] || kindCopy.default;
    form.querySelector('[data-label="current"]').textContent = copy.current;
    form.elements.current.placeholder = copy.currentHint;
    form.querySelector('[data-label="example"]').textContent = copy.example;
    form.elements.example.placeholder = copy.exampleHint;
  }
  form.addEventListener('change', (event) => { if (event.target.name === 'kind') applyKindCopy(); });

  // Screenshots: up to 3, shrunk in the browser so they upload quickly.
  let images = [];
  const imageInput = form.querySelector('[data-image-input]');
  const imageList = form.querySelector('[data-image-list]');
  function shrink(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Không đọc được ảnh.'));
      reader.onload = () => {
        if (file.type === 'image/gif') return resolve(reader.result);
        const image = new Image();
        image.onerror = () => reject(new Error('Ảnh không hợp lệ.'));
        image.onload = () => {
          const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(image.width * scale);
          canvas.height = Math.round(image.height * scale);
          canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', 0.85));
        };
        image.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }
  function renderImages() {
    imageList.innerHTML = images.map((image, index) => `<figure><img src="${image.data}" alt="" /><button type="button" data-image-remove="${index}" aria-label="Bỏ ảnh">×</button></figure>`).join('');
    form.querySelector('[data-image-pick]').hidden = images.length >= 3;
  }
  imageInput.addEventListener('change', async () => {
    const files = [...imageInput.files].slice(0, 3 - images.length);
    imageInput.value = '';
    for (const file of files) {
      if (!file.type.startsWith('image/')) continue;
      try { images.push({ name: file.name, data: await shrink(file) }); } catch (error) { formStatus.textContent = error.message; }
    }
    renderImages();
  });
  imageList.addEventListener('click', (event) => {
    const button = event.target.closest('[data-image-remove]');
    if (!button) return;
    images.splice(Number(button.dataset.imageRemove), 1);
    renderImages();
  });

  // Sketches / sample files for the wished-for result: required, up to 3, 5MB each, sent as they are.
  const fileExts = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'pdf', 'xlsx', 'xls', 'csv', 'docx', 'doc', 'pptx', 'ppt', 'txt'];
  const fileKind = (ext) => (['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext) ? 'image' : ['xlsx', 'xls', 'csv'].includes(ext) ? 'sheet' : ['docx', 'doc', 'txt'].includes(ext) ? 'doc' : ['pptx', 'ppt'].includes(ext) ? 'slide' : 'pdf');
  const sizeText = (bytes) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
  const extOf = (name) => (/\.([a-z0-9]+)$/i.exec(name)?.[1] || '').toLowerCase();
  let sketches = [];
  const fileInput = form.querySelector('[data-file-input]');
  const fileList = form.querySelector('[data-file-list]');
  const filePick = form.querySelector('[data-file-pick]');
  const readFile = (file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Không đọc được file ${file.name}.`));
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(file);
  });
  function renderFiles() {
    fileList.innerHTML = sketches.map((file, index) => {
      const kind = fileKind(file.ext);
      const thumb = kind === 'image' ? `<img src="${file.data}" alt="" />` : `<span class="improvement-file-icon is-${kind}">${escapeText(file.ext.toUpperCase())}</span>`;
      return `<div class="improvement-file">${thumb}<span><b title="${escapeText(file.name)}">${escapeText(file.name)}</b><small>${sizeText(file.size)}</small></span><button type="button" data-file-remove="${index}" aria-label="Bỏ file">×</button></div>`;
    }).join('');
    filePick.hidden = sketches.length >= 3;
  }
  async function addFiles(list) {
    for (const file of [...list]) {
      if (sketches.length >= 3) { formStatus.textContent = 'Chỉ đính kèm tối đa 3 bản phác thảo/file mẫu.'; break; }
      const ext = extOf(file.name);
      if (!fileExts.includes(ext)) { formStatus.textContent = `${file.name}: chỉ nhận ảnh, PDF, Excel, CSV, Word, PowerPoint hoặc TXT.`; continue; }
      if (file.size > 5 * 1024 * 1024) { formStatus.textContent = `${file.name} vượt quá 5MB.`; continue; }
      try { sketches.push({ name: file.name, ext, size: file.size, data: await readFile(file) }); formStatus.textContent = ''; } catch (error) { formStatus.textContent = error.message; }
    }
    renderFiles();
  }
  fileInput.addEventListener('change', async () => { const chosen = [...fileInput.files]; fileInput.value = ''; await addFiles(chosen); });
  ['dragenter', 'dragover'].forEach((type) => filePick.addEventListener(type, (event) => { event.preventDefault(); filePick.classList.add('is-dragging'); }));
  ['dragleave', 'drop'].forEach((type) => filePick.addEventListener(type, () => filePick.classList.remove('is-dragging')));
  filePick.addEventListener('drop', (event) => { event.preventDefault(); addFiles(event.dataTransfer.files); });
  fileList.addEventListener('click', (event) => {
    const button = event.target.closest('[data-file-remove]');
    if (!button) return;
    sketches.splice(Number(button.dataset.fileRemove), 1);
    renderFiles();
  });

  function openForm() {
    form.reset();
    images = [];
    renderImages();
    sketches = [];
    renderFiles();
    applyKindCopy();
    formStatus.textContent = '';
    dialog.showModal();
    form.elements.title.focus();
  }
  document.querySelectorAll('[data-open-improvement]').forEach((button) => button.addEventListener('click', openForm));
  dialog.querySelectorAll('[data-close-improvement]').forEach((button) => button.addEventListener('click', () => dialog.close()));

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!sketches.length) { formStatus.textContent = 'Vui lòng đính kèm bản phác thảo hoặc file mẫu ở mục 3.'; filePick.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    formStatus.textContent = 'Đang gửi...';
    try {
      const response = await fetch('/api/improvements', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...Object.fromEntries(new FormData(form)), images, files: sketches.map(({ name, data }) => ({ name, data })) }),
      });
      if (!response.ok) throw new Error(await response.text() || 'Không gửi được đề xuất.');
      const { item } = await response.json();
      items.unshift(item);
      dialog.close();
      activeTab = 'all';
      show();
      pageStatus.textContent = 'Đã gửi đề xuất cải tiến. Admin/CEO sẽ xem và phản hồi.';
    } catch (error) {
      formStatus.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  });

  // ---------------------------------------------------------------- list
  function detailsHtml(item) {
    const rows = [
      [item.kind === 'bug' ? 'Lỗi xảy ra' : 'Hiện trạng', item.current],
      [item.kind === 'bug' ? 'Các bước để thấy lỗi' : 'Ví dụ cụ thể', item.example],
      ['Mong muốn', item.desired],
      ['Lợi ích nếu cải tiến', item.benefit],
      ['Đang xử lý tạm bằng cách', item.workaround],
    ].filter(([, value]) => value);
    const images = item.images.length ? `<div class="improvement-images">${item.images.map((image) => `<a href="${image.url}" target="_blank" rel="noopener"><img src="${image.url}" alt="${escapeText(image.name)}" loading="lazy" /></a>`).join('')}</div>` : '';
    const files = (item.files || []).length ? `<div class="improvement-detail-files"><span>Bản phác thảo / file mẫu</span><div class="improvement-file-list">${item.files.map((file) => {
      const kind = fileKind(file.ext);
      const thumb = kind === 'image' ? `<img src="${file.url}" alt="" loading="lazy" />` : `<span class="improvement-file-icon is-${kind}">${escapeText(file.ext.toUpperCase())}</span>`;
      return `<a class="improvement-file" href="${file.url}" target="_blank" rel="noopener">${thumb}<span><b title="${escapeText(file.name)}">${escapeText(file.name)}</b><small>${sizeText(file.size)} · ${['image', 'pdf'].includes(kind) ? 'Xem' : 'Tải về'}</small></span></a>`;
    }).join('')}</div></div>` : '';
    return `<dl class="improvement-detail">${rows.map(([label, value]) => `<div><dt>${label}</dt><dd>${multiline(value)}</dd></div>`).join('')}</dl>${files}${images}`;
  }

  function factsHtml(item) {
    const facts = [
      ['Ảnh hưởng', item.reachLabel],
      ['Tần suất', item.frequencyLabel],
      ['Mức độ', item.impactLabel],
      item.minutesLost ? ['Mỗi lần mất', `${item.minutesLost} phút`] : null,
      item.priority?.hoursPerMonth ? ['Ước tính', `≈ ${item.priority.hoursPerMonth} giờ/tháng/người`] : null,
      item.urgency !== 'normal' ? ['Cần gấp', item.urgencyLabel] : null,
    ].filter(Boolean);
    return `<ul class="improvement-facts">${facts.map(([label, value]) => `<li><span>${label}</span><b>${escapeText(value)}</b></li>`).join('')}</ul>`;
  }

  function decisionHtml(item) {
    if (!reviewing) {
      if (item.status === 'pending') return `<div class="improvement-actions"><button type="button" class="is-quiet" data-withdraw="${item.id}">Rút lại đề xuất</button></div>`;
      return '';
    }
    const result = item.status === 'pending' ? ''
      : `<p class="improvement-result is-${item.status}">${item.status === 'approved' ? 'Đã duyệt' : 'Đã từ chối'} bởi ${escapeText(item.decidedBy)} · ${dateText(item.decidedAt)}${item.rejectReason ? `<span class="improvement-reason"><b>Lý do từ chối</b> <small>(chỉ Admin/CEO thấy)</small>${multiline(item.rejectReason)}</span>` : ''}</p>`;
    const buttons = item.status === 'pending'
      ? `<button type="button" class="is-approve" data-decide="approve">Duyệt</button><button type="button" class="is-reject" data-reject-open>Từ chối</button>`
      : `<button type="button" class="is-quiet" data-${item.status === 'approved' ? 'reject-open' : 'decide="approve"'}>${item.status === 'approved' ? 'Đổi thành từ chối' : 'Đổi thành duyệt'}</button>`;
    return `${result}<div class="improvement-actions">${buttons}</div>
      <div class="improvement-reject" data-reject-box hidden>
        <label>Lý do từ chối <small>Chỉ Admin/CEO thấy lý do này, người gửi chỉ thấy trạng thái “Từ chối”.</small><textarea rows="3" maxlength="1000" data-reject-reason placeholder="VD: Đã có chức năng tương tự ở mục Báo cáo; chi phí làm lớn so với lợi ích."></textarea></label>
        <div><button type="button" class="is-reject" data-decide="reject">Xác nhận từ chối</button><button type="button" class="is-quiet" data-reject-close>Thôi</button></div>
      </div>`;
  }

  function render(item) {
    const card = document.createElement('article');
    card.className = `improvement-card is-${item.status}`;
    card.id = item.id;
    const priority = reviewing && item.priority ? `<span class="improvement-priority is-${item.priority.level}" title="Ảnh hưởng × tần suất × mức độ = ${item.priority.score}/48">Ưu tiên ${item.priority.label} · ${item.priority.score}</span>` : '';
    card.innerHTML = `<header>
        <div><h3>${escapeText(item.title)}</h3><p>${escapeText(item.area)} · ${escapeText(item.kindLabel)} · ${reviewing ? `${escapeText(item.userName)} · ` : ''}${dateText(item.createdAt)}</p></div>
        <div class="improvement-badges">${priority}<span class="improvement-status is-${item.status}">${escapeText(item.statusLabel)}</span></div>
      </header>
      ${factsHtml(item)}
      <details${location.hash === `#${item.id}` ? ' open' : ''}><summary>Xem chi tiết</summary>${detailsHtml(item)}</details>
      ${decisionHtml(item)}
      <p class="improvement-card-status" role="status"></p>`;
    card.addEventListener('click', (event) => onCardClick(event, item, card));
    return card;
  }

  async function post(url, body, card) {
    const status = card.querySelector('.improvement-card-status');
    card.querySelectorAll('button').forEach((button) => { button.disabled = true; });
    status.textContent = 'Đang lưu...';
    try {
      const response = await fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (!response.ok) throw new Error(await response.text() || 'Không lưu được.');
      return await response.json();
    } catch (error) {
      status.textContent = error.message;
      card.querySelectorAll('button').forEach((button) => { button.disabled = false; });
      return null;
    }
  }

  async function onCardClick(event, item, card) {
    const button = event.target.closest('button');
    if (!button) return;
    const box = card.querySelector('[data-reject-box]');
    if (button.hasAttribute('data-reject-open')) {
      box.hidden = false;
      box.querySelector('textarea').focus();
    } else if (button.hasAttribute('data-reject-close')) {
      box.hidden = true;
    } else if (button.dataset.decide) {
      const result = await post(`/api/improvements/${item.id}/decide`, { decision: button.dataset.decide, reason: card.querySelector('[data-reject-reason]')?.value || '' }, card);
      if (!result) return;
      items = items.map((entry) => (entry.id === item.id ? result.item : entry));
      card.replaceWith(render(result.item));
      updateCounts();
    } else if (button.dataset.withdraw) {
      if (!button.classList.contains('is-confirming')) {
        button.classList.add('is-confirming');
        button.textContent = 'Bấm lần nữa để rút lại';
        return;
      }
      const result = await post(`/api/improvements/${item.id}/withdraw`, {}, card);
      if (!result) return;
      items = items.filter((entry) => entry.id !== item.id);
      show();
    }
  }

  function updateCounts() {
    const counts = { all: items.length, pending: 0, approved: 0, rejected: 0 };
    items.forEach((item) => { counts[item.status] += 1; });
    tabs.querySelectorAll('[data-tab]').forEach((button) => { button.querySelector('span').textContent = counts[button.dataset.tab]; });
  }

  function show() {
    updateCounts();
    tabs.querySelectorAll('[data-tab]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.tab === activeTab)));
    let shown = activeTab === 'all' ? [...items] : items.filter((item) => item.status === activeTab);
    if (reviewing && sortSelect.value === 'priority') shown.sort((a, b) => b.priority.score - a.priority.score || b.createdAt.localeCompare(a.createdAt));
    if (!shown.length) {
      list.innerHTML = `<p class="improvement-empty">${items.length ? 'Không có đề xuất nào ở mục này.' : reviewing ? 'Chưa có đề xuất cải tiến nào.' : 'Bạn chưa gửi đề xuất cải tiến nào. Gặp chỗ nào bất tiện, bấm “Gửi đề xuất cải tiến”.'}</p>`;
      return;
    }
    list.replaceChildren(...shown.map(render));
  }
  tabs.addEventListener('click', (event) => {
    const button = event.target.closest('[data-tab]');
    if (!button) return;
    activeTab = button.dataset.tab;
    show();
  });
  sortSelect.addEventListener('change', show);

  async function load() {
    try {
      const response = await fetch('/api/improvements', { credentials: 'same-origin', cache: 'no-store' });
      if (!response.ok) throw new Error();
      const data = await response.json();
      options = data.options;
      reviewing = data.canApprove && params.get('view') === 'review';
      buildForm();
      root.classList.toggle('is-reviewing', reviewing);
      if (reviewing) {
        document.title = 'Duyệt đề xuất cải tiến phần mềm - Quy Trình';
        document.querySelector('[data-improvement-title]').textContent = 'Duyệt đề xuất cải tiến phần mềm';
        document.querySelector('[data-improvement-eyebrow]').textContent = 'BÁO CÁO';
        document.querySelector('[data-improvement-intro]').textContent = 'Xem mức độ ảnh hưởng, tần suất và lợi ích của từng đề xuất để quyết định có nên cải tiến. Từ chối cần ghi lý do; lý do chỉ Admin/CEO thấy.';
        document.querySelector('[data-improvement-list-title]').textContent = 'Đề xuất của nhân viên';
        const crumb = document.querySelector('.breadcrumbs strong');
        if (crumb) crumb.textContent = 'Duyệt đề xuất cải tiến';
      } else {
        activeTab = 'all';
      }
      sortSelect.closest('label').hidden = !reviewing;
      items = data.items;
      if (location.hash) {
        const target = items.find((item) => `#${item.id}` === location.hash);
        if (target && activeTab !== 'all' && target.status !== activeTab) activeTab = target.status;
      }
      show();
      if (location.hash) document.querySelector(location.hash.replace(/[^#\w-]/g, ''))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      if (params.get('new') === '1' && !reviewing) openForm();
    } catch {
      list.innerHTML = '<p class="improvement-empty">Không tải được danh sách đề xuất cải tiến.</p>';
    }
  }
  load();
})();
