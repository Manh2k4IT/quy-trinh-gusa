// Thêm chữ ký bằng ảnh: chọn ảnh chữ ký có sẵn (chụp/scan), ảnh được đặt vừa khung ký
// và bỏ nền sáng để giống chữ ký tay. Dùng chung cho mọi khung ký (canvas).
(function () {
  const maxDataUrlLength = 250 * 1024;

  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const image = new Image();
      image.onload = () => { URL.revokeObjectURL(url); resolve(image); };
      image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Không đọc được ảnh chữ ký.')); };
      image.src = url;
    });
  }

  // Nền sáng thành trong suốt, nét đậm giữ lại; mono = tô nét bằng một màu mực để ảnh nhẹ hơn.
  function removeBackground(context, width, height, mono) {
    const data = context.getImageData(0, 0, width, height);
    const pixels = data.data;
    let inked = 0;
    for (let index = 0; index < pixels.length; index += 4) {
      const alpha = pixels[index + 3] / 255;
      const light = (0.299 * pixels[index] + 0.587 * pixels[index + 1] + 0.114 * pixels[index + 2]) * alpha + 255 * (1 - alpha);
      const ink = light >= 200 ? 0 : light <= 120 ? 1 : (200 - light) / 80;
      if (ink > 0) inked += 1;
      if (mono) {
        pixels[index] = 23; pixels[index + 1] = 63; pixels[index + 2] = 120;
      }
      pixels[index + 3] = Math.round(ink * 255);
    }
    context.putImageData(data, 0, 0);
    return inked;
  }

  // Bỏ nền trên ảnh thu nhỏ, cắt sát nét chữ ký rồi đặt vừa giữa khung ký.
  function drawSignature(canvas, image, mono) {
    const limit = 1400;
    const ratio = Math.min(1, limit / Math.max(image.naturalWidth, image.naturalHeight));
    const work = document.createElement('canvas');
    work.width = Math.max(1, Math.round(image.naturalWidth * ratio));
    work.height = Math.max(1, Math.round(image.naturalHeight * ratio));
    const workContext = work.getContext('2d', { willReadFrequently: true });
    workContext.drawImage(image, 0, 0, work.width, work.height);
    const inked = removeBackground(workContext, work.width, work.height, mono);
    const context = canvas.getContext('2d');
    context.save();
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (inked) {
      const pixels = workContext.getImageData(0, 0, work.width, work.height).data;
      let left = work.width, top = work.height, right = -1, bottom = -1;
      for (let y = 0; y < work.height; y += 1) {
        for (let x = 0; x < work.width; x += 1) {
          if (pixels[(y * work.width + x) * 4 + 3] > 40) {
            if (x < left) left = x;
            if (x > right) right = x;
            if (y < top) top = y;
            if (y > bottom) bottom = y;
          }
        }
      }
      if (right < 0) { left = 0; top = 0; right = work.width - 1; bottom = work.height - 1; }
      const boxWidth = right - left + 1;
      const boxHeight = bottom - top + 1;
      const padding = Math.round(Math.min(canvas.width, canvas.height) * 0.08);
      const scale = Math.min((canvas.width - padding * 2) / boxWidth, (canvas.height - padding * 2) / boxHeight);
      const width = Math.max(1, Math.round(boxWidth * scale));
      const height = Math.max(1, Math.round(boxHeight * scale));
      context.drawImage(work, left, top, boxWidth, boxHeight, Math.round((canvas.width - width) / 2), Math.round((canvas.height - height) / 2), width, height);
    }
    context.restore();
    return inked;
  }
  window.attachSignatureUpload = function (canvas, { anchor, buttonClass = '', onLoad, onError } = {}) {
    if (!canvas || !anchor || canvas.dataset.signatureUpload) return;
    canvas.dataset.signatureUpload = 'true';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = buttonClass;
    button.textContent = 'Thêm chữ ký (ảnh)';
    button.title = 'Chọn ảnh chữ ký có sẵn để đưa vào khung ký';
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.hidden = true;
    anchor.before(button, input);
    button.addEventListener('click', () => input.click());
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      input.value = '';
      if (!file) return;
      try {
        if (!/^image\//.test(file.type)) throw new Error('Vui lòng chọn file ảnh chữ ký.');
        const image = await loadImage(file);
        let inked = drawSignature(canvas, image, false);
        if (canvas.toDataURL('image/png').length > maxDataUrlLength) inked = drawSignature(canvas, image, true);
        if (!inked) {
          canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
          throw new Error('Ảnh không có nét chữ ký rõ. Vui lòng chọn ảnh chữ ký trên nền sáng.');
        }
        if (canvas.toDataURL('image/png').length > maxDataUrlLength) {
          canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
          throw new Error('Ảnh chữ ký quá chi tiết. Vui lòng chọn ảnh chụp gọn chữ ký trên nền trắng.');
        }
        onLoad?.();
      } catch (error) {
        onError?.(error.message);
      }
    });
  };
})();
