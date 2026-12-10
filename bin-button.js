/*
From Uiverse.io by vinodjangid07 - https://uiverse.io/vinodjangid07/tame-cobra-18
MIT License, Copyright (c) vinodjangid07 (Vinod Jangid)

Turns every "Xóa" (delete) button in the app into the bin button (styles in bin-button.css).
The button itself is kept, with its click handler, data attributes and confirm dialog; only what it shows changes,
and its old text moves to aria-label/title so it is still read out and shown on hover.
Buttons that remove a row while typing, clear a signature or remove a photo are left as they are.
*/
(() => {
  const deleteButtons = [
    '.announcement-delete', '.library-delete', '.user-action-delete', '.production-delete-order', '.report-delete-button',
    '.member-delete-button', '[data-delete-job]', '[data-delete-category]', '[data-delete-application]',
    '[data-delete-department]', '[data-delete-template]', '[data-bin-button]',
  ].join(',');
  let count = 0;

  const drawing = (maskId) => `<svg class="gusa-bin-top" viewBox="0 0 39 7" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><line y1="5" x2="39" y2="5" stroke="white" stroke-width="4"></line><line x1="12" y1="1.5" x2="26.0357" y2="1.5" stroke="white" stroke-width="3"></line></svg>`
    + `<svg class="gusa-bin-bottom" viewBox="0 0 33 39" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><mask id="${maskId}" fill="white"><path d="M0 0H33V35C33 37.2091 31.2091 39 29 39H4C1.79086 39 0 37.2091 0 35V0Z"></path></mask><path d="M0 0H33H0ZM37 35C37 39.4183 33.4183 43 29 43H4C-0.418278 43 -4 39.4183 -4 35H4H29H37ZM4 43C-0.418278 43 -4 39.4183 -4 35V0H4V35V43ZM37 0V35C37 39.4183 33.4183 43 29 43V35V0H37Z" fill="white" mask="url(#${maskId})"></path><path d="M12 6L12 29" stroke="white" stroke-width="4"></path><path d="M21 6V29" stroke="white" stroke-width="4"></path></svg>`;

  function convert(button) {
    if (button.querySelector(':scope > .gusa-bin-top')) return;
    const label = button.getAttribute('aria-label') || button.textContent.replace(/\s+/g, ' ').trim() || 'Xóa';
    const name = /^(×|✕|🗑️?)$/.test(label) ? 'Xóa' : label;
    button.setAttribute('aria-label', name);
    if (!button.title || button.title === '×') button.title = name;
    button.classList.add('gusa-bin');
    count += 1;
    button.innerHTML = drawing(`gusa-bin-mask-${count}`);
  }

  let queued = false;
  const scan = () => {
    queued = false;
    document.querySelectorAll(deleteButtons).forEach((element) => { if (element.matches('button')) convert(element); });
  };
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(scan); } };
  const start = () => {
    scan();
    new MutationObserver(queue).observe(document.body, { childList: true, subtree: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
