/**
 * Reusable Single Source of Truth Date & Time Picker Component (date_time_picker.js)
 * Provides segmented DD MMM YYYY date inputs, custom SELECT DATE calendar popover,
 * and segmented HH:MM AM/PM time inputs with keyboard, mouse-wheel, and click support.
 * Exposes: window.AppDateTimePicker
 */
(function () {
  'use strict';

  const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTHS_FULL = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];
  const WEEKDAYS_SHORT = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

  function pad2(n) { return String(n).padStart(2, '0'); }

  function parseIsoDate(val) {
    if (!val || !String(val).trim()) return null;
    const parts = String(val).trim().split('-');
    if (parts.length === 3) {
      const y = parseInt(parts[0], 10);
      const m = parseInt(parts[1], 10) - 1;
      const d = parseInt(parts[2], 10);
      if (!isNaN(y) && !isNaN(m) && !isNaN(d)) {
        const dt = new Date(y, m, d);
        if (dt.getFullYear() === y && dt.getMonth() === m && dt.getDate() === d) return dt;
      }
    }
    return null;
  }

  function toIsoDate(d) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function getMonthNumber(mStr) {
    const clean = String(mStr || '').trim();
    const enIdx = MONTHS_SHORT.findIndex(m => m.toLowerCase() === clean.toLowerCase());
    if (enIdx !== -1) return enIdx + 1;
    const fullIdx = MONTHS_FULL.findIndex(m => m.toLowerCase() === clean.toLowerCase());
    if (fullIdx !== -1) return fullIdx + 1;
    const num = parseInt(clean, 10);
    if (!isNaN(num) && num >= 1 && num <= 12) return num;
    return 1;
  }

  function getMaxDays(mStr, yStr) {
    const mNum = getMonthNumber(mStr) || 1;
    let yNum = parseInt(yStr, 10);
    if (isNaN(yNum) || yNum < 1000) yNum = new Date().getFullYear();
    return new Date(yNum, mNum, 0).getDate();
  }

  function injectStyles() {
    if (document.getElementById('app-dt-picker-styles')) return;
    const style = document.createElement('style');
    style.id = 'app-dt-picker-styles';
    style.textContent = `
      .app-dt-box {
        display: flex;
        align-items: center;
        justify-content: space-between;
        height: 38px;
        padding: 0 10px;
        border-radius: 10px;
        border: 1px solid rgba(0, 247, 255, 0.22);
        background: rgba(10, 18, 32, 0.9);
        color: #e6f2ff;
        font-family: inherit;
        font-size: 13px;
        font-weight: 600;
        transition: border-color 0.16s ease, box-shadow 0.16s ease, background 0.16s ease;
        box-sizing: border-box;
        width: 100%;
      }
      .app-dt-box:focus-within {
        border-color: #00f7ff;
        box-shadow: 0 0 0 2px rgba(0, 247, 255, 0.14);
        background: rgba(14, 26, 46, 0.96);
      }
      .app-dt-box.is-disabled {
        opacity: 0.5;
        pointer-events: none;
      }
      .app-dt-left {
        display: flex;
        align-items: center;
        gap: 6px;
        flex: 1;
        min-width: 0;
      }
      .app-dt-icon-btn {
        background: transparent;
        border: none;
        padding: 3px;
        margin: 0;
        color: #00e5ff;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        border-radius: 6px;
        flex-shrink: 0;
        transition: background 0.14s ease, transform 0.12s ease;
      }
      .app-dt-icon-btn:hover {
        background: rgba(0, 247, 255, 0.14);
      }
      .app-dt-icon-btn:active {
        transform: scale(0.94);
      }
      .app-dt-segments {
        display: flex;
        align-items: center;
        gap: 3px;
        flex-shrink: 0;
      }
      .app-dt-seg {
        background: transparent;
        border: none;
        outline: none;
        color: #ffffff;
        font-family: inherit;
        font-size: 13px;
        font-weight: 600;
        text-align: center;
        padding: 2px 1px;
        border-radius: 4px;
        transition: background 0.12s ease;
      }
      .app-dt-seg:focus {
        background: rgba(0, 247, 255, 0.18);
        color: #ffffff;
      }
      .app-dt-seg::placeholder {
        color: rgba(165, 185, 210, 0.55);
        font-weight: 500;
      }
      .app-dt-seg.seg-day { width: 24px; }
      .app-dt-seg.seg-month { width: 34px; }
      .app-dt-seg.seg-year { width: 42px; }
      .app-dt-seg.seg-hour { width: 24px; }
      .app-dt-seg.seg-min { width: 24px; }
      .app-dt-sep {
        color: rgba(165, 185, 210, 0.7);
        font-weight: 700;
        user-select: none;
      }
      .app-dt-ampm {
        background: rgba(0, 247, 255, 0.1);
        border: 1px solid rgba(0, 247, 255, 0.22);
        color: #7ffcff;
        font-family: inherit;
        font-size: 11.5px;
        font-weight: 700;
        border-radius: 6px;
        padding: 2px 6px;
        cursor: pointer;
        margin-left: 4px;
        transition: background 0.14s ease;
      }
      .app-dt-ampm:hover {
        background: rgba(0, 247, 255, 0.22);
      }
      .app-dt-clear {
        background: transparent;
        border: none;
        color: rgba(165, 185, 210, 0.7);
        cursor: pointer;
        padding: 2px 4px;
        border-radius: 5px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      .app-dt-clear:hover {
        color: #ffffff;
        background: rgba(255, 255, 255, 0.1);
      }

      /* SELECT DATE Modal Popover */
      .app-dt-modal-backdrop {
        position: fixed;
        inset: 0;
        z-index: 99990;
        background: rgba(4, 8, 16, 0.55);
        backdrop-filter: blur(4px);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 16px;
      }
      .app-dt-modal {
        width: 310px;
        max-width: 100%;
        background: linear-gradient(160deg, rgba(16, 26, 44, 0.98), rgba(10, 16, 28, 0.99));
        border: 1px solid rgba(0, 247, 255, 0.26);
        border-radius: 18px;
        box-shadow: 0 22px 60px rgba(0, 0, 0, 0.65), 0 0 24px rgba(0, 247, 255, 0.12);
        color: #e6f2ff;
        overflow: hidden;
        font-family: inherit;
      }
      .app-dt-modal-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 14px 16px 12px;
        border-bottom: 1px solid rgba(255, 255, 255, 0.08);
      }
      .app-dt-today-pill {
        display: flex;
        flex-direction: column;
        align-items: center;
        background: transparent;
        border: none;
        cursor: pointer;
        padding: 0;
        color: #e6f2ff;
      }
      .app-dt-today-box {
        width: 26px;
        height: 24px;
        border-radius: 6px;
        border: 1.5px solid rgba(0, 247, 255, 0.65);
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 11px;
        font-weight: 700;
        color: #7ffcff;
      }
      .app-dt-today-mon {
        font-size: 9px;
        font-weight: 700;
        letter-spacing: 0.6px;
        color: #9cb4cf;
        margin-top: 2px;
      }
      .app-dt-modal-title {
        font-size: 13px;
        font-weight: 700;
        letter-spacing: 1px;
        color: #ffffff;
      }
      .app-dt-modal-close {
        background: transparent;
        border: none;
        color: #9cb4cf;
        font-size: 20px;
        line-height: 1;
        cursor: pointer;
        padding: 4px 6px;
        border-radius: 8px;
      }
      .app-dt-modal-close:hover {
        color: #ffffff;
        background: rgba(255, 255, 255, 0.08);
      }
      .app-dt-modal-body {
        padding: 14px 16px 16px;
      }
      .app-dt-nav-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 14px;
      }
      .app-dt-nav-btn {
        width: 30px;
        height: 30px;
        border-radius: 50%;
        border: none;
        background: rgba(255, 255, 255, 0.05);
        color: #cfe9ff;
        font-size: 18px;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
      .app-dt-nav-btn:hover {
        background: rgba(0, 247, 255, 0.16);
        color: #ffffff;
      }
      .app-dt-month-btn {
        background: transparent;
        border: none;
        color: #ffffff;
        font-size: 15px;
        font-weight: 700;
        cursor: pointer;
        padding: 4px 10px;
        border-radius: 8px;
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }
      .app-dt-month-btn:hover {
        background: rgba(0, 247, 255, 0.12);
      }
      .app-dt-weekdays {
        display: grid;
        grid-template-columns: repeat(7, 1fr);
        text-align: center;
        font-size: 11px;
        font-weight: 700;
        color: #7c93ad;
        margin-bottom: 8px;
      }
      .app-dt-days-grid {
        display: grid;
        grid-template-columns: repeat(7, 1fr);
        gap: 4px;
      }
      .app-dt-day-btn {
        height: 36px;
        border-radius: 10px;
        border: 1px solid transparent;
        background: transparent;
        color: #e6f2ff;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        transition: background 0.14s ease, color 0.14s ease;
      }
      .app-dt-day-btn:hover {
        background: rgba(0, 247, 255, 0.14);
      }
      .app-dt-day-btn.is-today {
        border-color: rgba(0, 247, 255, 0.5);
        color: #7ffcff;
      }
      .app-dt-day-btn.is-selected {
        background: #00b894;
        color: #ffffff;
        box-shadow: 0 0 14px rgba(0, 184, 148, 0.45);
      }
      .app-dt-jump-grid {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 6px;
      }
      .app-dt-jump-btn {
        padding: 10px 4px;
        border-radius: 10px;
        border: 1px solid transparent;
        background: rgba(255, 255, 255, 0.04);
        color: #e6f2ff;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
      }
      .app-dt-jump-btn:hover {
        background: rgba(0, 247, 255, 0.15);
      }
      .app-dt-jump-btn.is-selected {
        background: #00b894;
        color: #ffffff;
      }
      :root[data-theme="light"] .app-dt-modal-backdrop {
        background: rgba(15, 23, 42, 0.35);
      }
      :root[data-theme="light"] .app-dt-modal {
        background: #ffffff;
        border-color: rgba(2, 132, 199, 0.25);
        box-shadow: 0 20px 50px rgba(15, 23, 42, 0.18);
        color: #0f172a;
      }
      :root[data-theme="light"] .app-dt-modal-top {
        border-bottom-color: rgba(15, 23, 42, 0.08);
      }
      :root[data-theme="light"] .app-dt-modal-title {
        color: #0f172a;
      }
      :root[data-theme="light"] .app-dt-modal-close {
        color: #475569;
        background: rgba(15, 23, 42, 0.05);
      }
      :root[data-theme="light"] .app-dt-modal-close:hover {
        color: #0f172a;
        background: rgba(15, 23, 42, 0.1);
      }
      :root[data-theme="light"] .app-dt-today-box {
        border-color: rgba(2, 132, 199, 0.45);
        background: rgba(2, 132, 199, 0.08);
        color: #0284c7;
      }
      :root[data-theme="light"] .app-dt-today-mon {
        color: #475569;
      }
      :root[data-theme="light"] .app-dt-nav-btn {
        background: rgba(15, 23, 42, 0.05);
        border-color: rgba(15, 23, 42, 0.12);
        color: #0f172a;
      }
      :root[data-theme="light"] .app-dt-nav-btn:hover {
        background: rgba(2, 132, 199, 0.12);
        border-color: rgba(2, 132, 199, 0.35);
        color: #0284c7;
      }
      :root[data-theme="light"] .app-dt-month-btn {
        color: #0f172a;
      }
      :root[data-theme="light"] .app-dt-month-btn:hover {
        background: rgba(2, 132, 199, 0.1);
        color: #0284c7;
      }
      :root[data-theme="light"] .app-dt-weekdays {
        color: #64748b;
      }
      :root[data-theme="light"] .app-dt-day-btn {
        color: #0f172a;
      }
      :root[data-theme="light"] .app-dt-day-btn:hover {
        background: rgba(2, 132, 199, 0.12);
        color: #0284c7;
      }
      :root[data-theme="light"] .app-dt-day-btn.is-today {
        border-color: rgba(2, 132, 199, 0.45);
        color: #0284c7;
      }
      :root[data-theme="light"] .app-dt-day-btn.is-selected {
        background: #0284c7;
        color: #ffffff;
        box-shadow: 0 4px 12px rgba(2, 132, 199, 0.35);
      }
      :root[data-theme="light"] .app-dt-jump-btn {
        background: rgba(15, 23, 42, 0.04);
        color: #0f172a;
      }
      :root[data-theme="light"] .app-dt-jump-btn:hover {
        background: rgba(2, 132, 199, 0.12);
        color: #0284c7;
      }
      :root[data-theme="light"] .app-dt-jump-btn.is-selected {
        background: #0284c7;
        color: #ffffff;
      }
    `;
    document.head.appendChild(style);
  }

  /* ---------- Custom SELECT DATE Modal ---------- */
  function openDatePickerModal(currentIso, onSelect) {
    injectStyles();
    const today = new Date();
    const initial = parseIsoDate(currentIso) || today;
    let viewYear = initial.getFullYear();
    let viewMonth = initial.getMonth();
    let viewMode = 'days'; // 'days' | 'months' | 'years'
    let decadeStart = Math.floor(viewYear / 12) * 12;

    const backdrop = document.createElement('div');
    backdrop.className = 'app-dt-modal-backdrop';
    backdrop.innerHTML = `
      <div class="app-dt-modal" role="dialog" aria-modal="true" aria-label="Select Date">
        <div class="app-dt-modal-top">
          <button type="button" class="app-dt-today-pill" title="Jump to Today">
            <span class="app-dt-today-box">${today.getDate()}</span>
            <span class="app-dt-today-mon">${MONTHS_SHORT[today.getMonth()].toUpperCase()}</span>
          </button>
          <span class="app-dt-modal-title">SELECT DATE</span>
          <button type="button" class="app-dt-modal-close" aria-label="Close">&times;</button>
        </div>
        <div class="app-dt-modal-body">
          <div class="app-dt-nav-row">
            <button type="button" class="app-dt-nav-btn" data-dir="-1" aria-label="Previous">&#8249;</button>
            <button type="button" class="app-dt-month-btn"></button>
            <button type="button" class="app-dt-nav-btn" data-dir="1" aria-label="Next">&#8250;</button>
          </div>
          <div class="app-dt-weekdays">${WEEKDAYS_SHORT.map(w => `<span>${w}</span>`).join('')}</div>
          <div class="app-dt-grid-host"></div>
        </div>
      </div>
    `;

    const close = () => {
      document.removeEventListener('keydown', onKey);
      backdrop.remove();
    };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);

    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) close();
    });
    backdrop.querySelector('.app-dt-modal-close').addEventListener('click', close);
    backdrop.querySelector('.app-dt-today-pill').addEventListener('click', () => {
      viewYear = today.getFullYear();
      viewMonth = today.getMonth();
      viewMode = 'days';
      render();
    });

    const monthBtn = backdrop.querySelector('.app-dt-month-btn');
    const weekdaysEl = backdrop.querySelector('.app-dt-weekdays');
    const gridHost = backdrop.querySelector('.app-dt-grid-host');

    const render = () => {
      const selectedIso = currentIso || '';
      const todayIso = toIsoDate(today);

      if (viewMode === 'days') {
        weekdaysEl.style.display = 'grid';
        monthBtn.innerHTML = `${MONTHS_FULL[viewMonth]} ${viewYear} <span style="font-size:11px;opacity:0.7;">&#9662;</span>`;
        const firstDay = new Date(viewYear, viewMonth, 1).getDay();
        const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
        let html = '<div class="app-dt-days-grid">';
        for (let i = 0; i < firstDay; i++) html += '<span></span>';
        for (let d = 1; d <= daysInMonth; d++) {
          const iso = `${viewYear}-${pad2(viewMonth + 1)}-${pad2(d)}`;
          const isSel = iso === selectedIso;
          const isTod = iso === todayIso;
          html += `<button type="button" class="app-dt-day-btn${isSel ? ' is-selected' : ''}${isTod ? ' is-today' : ''}" data-iso="${iso}">${d}</button>`;
        }
        html += '</div>';
        gridHost.innerHTML = html;
      } else if (viewMode === 'months') {
        weekdaysEl.style.display = 'none';
        monthBtn.innerHTML = `${viewYear} <span style="font-size:11px;opacity:0.7;">&#9662;</span>`;
        gridHost.innerHTML = `<div class="app-dt-jump-grid">${MONTHS_SHORT.map((m, i) =>
          `<button type="button" class="app-dt-jump-btn${i === viewMonth ? ' is-selected' : ''}" data-month="${i}">${m}</button>`
        ).join('')}</div>`;
      } else {
        weekdaysEl.style.display = 'none';
        monthBtn.textContent = `${decadeStart} – ${decadeStart + 11}`;
        let html = '<div class="app-dt-jump-grid">';
        for (let y = decadeStart; y <= decadeStart + 11; y++) {
          html += `<button type="button" class="app-dt-jump-btn${y === viewYear ? ' is-selected' : ''}" data-year="${y}">${y}</button>`;
        }
        html += '</div>';
        gridHost.innerHTML = html;
      }
    };

    monthBtn.addEventListener('click', () => {
      if (viewMode === 'days') viewMode = 'months';
      else if (viewMode === 'months') { decadeStart = Math.floor(viewYear / 12) * 12; viewMode = 'years'; }
      else viewMode = 'days';
      render();
    });

    backdrop.querySelectorAll('.app-dt-nav-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const dir = Number(btn.getAttribute('data-dir'));
        if (viewMode === 'days') {
          const next = new Date(viewYear, viewMonth + dir, 1);
          viewYear = next.getFullYear();
          viewMonth = next.getMonth();
        } else if (viewMode === 'months') {
          viewYear += dir;
        } else {
          decadeStart += dir * 12;
        }
        render();
      });
    });

    gridHost.addEventListener('click', (e) => {
      const dBtn = e.target.closest('[data-iso]');
      if (dBtn) {
        onSelect(dBtn.getAttribute('data-iso'));
        close();
        return;
      }
      const mBtn = e.target.closest('[data-month]');
      if (mBtn) {
        viewMonth = Number(mBtn.getAttribute('data-month'));
        viewMode = 'days';
        render();
        return;
      }
      const yBtn = e.target.closest('[data-year]');
      if (yBtn) {
        viewYear = Number(yBtn.getAttribute('data-year'));
        viewMode = 'months';
        render();
      }
    });

    render();
    document.body.appendChild(backdrop);
  }

  /* ---------- Enhance Native <input type="date"> ---------- */
  function enhanceDateInput(nativeInput, options = {}) {
    if (!nativeInput || nativeInput._dtEnhanced) return;
    injectStyles();
    nativeInput._dtEnhanced = true;
    nativeInput.style.display = 'none';

    const box = document.createElement('div');
    box.className = 'app-dt-box';
    box.innerHTML = `
      <div class="app-dt-left">
        <button type="button" class="app-dt-icon-btn" title="Open Calendar Picker" aria-label="Open Calendar Picker">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
        </button>
        <div class="app-dt-segments">
          <input type="text" inputmode="numeric" class="app-dt-seg seg-day" placeholder="DD" maxlength="2" aria-label="Day" />
          <input type="text" class="app-dt-seg seg-month" placeholder="MMM" maxlength="3" aria-label="Month" />
          <input type="text" inputmode="numeric" class="app-dt-seg seg-year" placeholder="YYYY" maxlength="4" aria-label="Year" />
        </div>
      </div>
      ${options.clearable ? '<button type="button" class="app-dt-clear" title="Clear" aria-label="Clear">&times;</button>' : ''}
    `;

    nativeInput.parentNode.insertBefore(box, nativeInput.nextSibling);

    const dayInp = box.querySelector('.seg-day');
    const monInp = box.querySelector('.seg-month');
    const yrInp = box.querySelector('.seg-year');
    const iconBtn = box.querySelector('.app-dt-icon-btn');
    const clearBtn = box.querySelector('.app-dt-clear');

    const syncFromNative = () => {
      const dt = parseIsoDate(nativeInput.value);
      dayInp.value = dt ? pad2(dt.getDate()) : '';
      monInp.value = dt ? MONTHS_SHORT[dt.getMonth()] : '';
      yrInp.value = dt ? String(dt.getFullYear()) : '';
      const dis = !!nativeInput.disabled;
      box.classList.toggle('is-disabled', dis);
      dayInp.disabled = dis;
      monInp.disabled = dis;
      yrInp.disabled = dis;
      iconBtn.disabled = dis;
      if (clearBtn) clearBtn.style.display = (dt && !dis) ? 'inline-flex' : 'none';
    };

    const emitValue = (iso) => {
      if (nativeInput.value !== iso) {
        nativeInput.value = iso;
        nativeInput.dispatchEvent(new Event('change', { bubbles: true }));
      }
      if (clearBtn) clearBtn.style.display = (iso && !nativeInput.disabled) ? 'inline-flex' : 'none';
    };

    const trySubmit = () => {
      const dStr = dayInp.value.replace(/\D/g, '');
      const mStr = monInp.value.trim();
      const yStr = yrInp.value.replace(/\D/g, '');
      if (!dStr && !mStr && !yStr) { emitValue(''); return; }
      if (!dStr || !mStr || yStr.length < 4) return;
      const mNum = getMonthNumber(mStr);
      const yNum = parseInt(yStr, 10);
      const maxD = new Date(yNum, mNum, 0).getDate();
      const dNum = Math.max(1, Math.min(maxD, parseInt(dStr, 10)));
      emitValue(`${yNum}-${pad2(mNum)}-${pad2(dNum)}`);
    };

    const step = (field, dir) => {
      if (nativeInput.disabled) return;
      const now = new Date();
      let yNum = parseInt(yrInp.value.replace(/\D/g, ''), 10);
      if (isNaN(yNum) || yNum < 1000) yNum = now.getFullYear();
      let mIdx = monInp.value.trim() ? (getMonthNumber(monInp.value) - 1) : now.getMonth();
      let dNum = parseInt(dayInp.value.replace(/\D/g, ''), 10);
      if (isNaN(dNum)) dNum = now.getDate();

      if (field === 'day') {
        const maxD = new Date(yNum, mIdx + 1, 0).getDate();
        dNum += dir;
        if (dNum > maxD) dNum = 1;
        if (dNum < 1) dNum = maxD;
      } else if (field === 'month') {
        mIdx = (mIdx + dir + 12) % 12;
        const maxD = new Date(yNum, mIdx + 1, 0).getDate();
        if (dNum > maxD) dNum = maxD;
      } else if (field === 'year') {
        yNum = Math.max(1900, Math.min(2100, yNum + dir));
        const maxD = new Date(yNum, mIdx + 1, 0).getDate();
        if (dNum > maxD) dNum = maxD;
      }
      dayInp.value = pad2(dNum);
      monInp.value = MONTHS_SHORT[mIdx];
      yrInp.value = String(yNum);
      emitValue(`${yNum}-${pad2(mIdx + 1)}-${pad2(dNum)}`);
      const target = field === 'day' ? dayInp : (field === 'month' ? monInp : yrInp);
      setTimeout(() => target.select(), 0);
    };

    [dayInp, monInp, yrInp].forEach(inp => {
      inp.addEventListener('focus', () => inp.select());
    });

    dayInp.addEventListener('input', () => {
      let num = dayInp.value.replace(/\D/g, '').slice(0, 2);
      const maxD = getMaxDays(monInp.value || 'Jan', yrInp.value);
      if (parseInt(num, 10) > maxD) num = String(maxD);
      dayInp.value = num;
      if (num.length >= 2) {
        trySubmit();
        monInp.focus();
      }
    });
    dayInp.addEventListener('blur', () => {
      let num = dayInp.value.replace(/\D/g, '');
      if (!num) { trySubmit(); return; }
      if (parseInt(num, 10) === 0) num = '01';
      const maxD = getMaxDays(monInp.value || 'Jan', yrInp.value);
      if (parseInt(num, 10) > maxD) num = String(maxD);
      dayInp.value = pad2(parseInt(num, 10));
      trySubmit();
    });

    monInp.addEventListener('input', () => {
      const raw = monInp.value.trim();
      const numVal = parseInt(raw, 10);
      if (raw.length >= 3 || (!isNaN(numVal) && numVal >= 1 && numVal <= 12 && raw.length >= 2)) {
        const mNum = getMonthNumber(raw);
        monInp.value = MONTHS_SHORT[mNum - 1];
        trySubmit();
        yrInp.focus();
      }
    });
    monInp.addEventListener('blur', () => {
      const raw = monInp.value.trim();
      if (!raw) { trySubmit(); return; }
      const mNum = getMonthNumber(raw);
      monInp.value = MONTHS_SHORT[mNum - 1];
      const maxD = getMaxDays(monInp.value, yrInp.value);
      const dNum = parseInt(dayInp.value.replace(/\D/g, ''), 10);
      if (!isNaN(dNum) && dNum > maxD) dayInp.value = pad2(maxD);
      trySubmit();
    });

    yrInp.addEventListener('input', () => {
      let num = yrInp.value.replace(/\D/g, '').slice(0, 4);
      yrInp.value = num;
      if (num.length >= 4) trySubmit();
    });
    yrInp.addEventListener('blur', () => {
      let num = yrInp.value.replace(/\D/g, '');
      if (!num) { trySubmit(); return; }
      if (num.length === 2) num = '20' + num;
      else if (num.length < 4) num = num.padEnd(4, '0');
      yrInp.value = num;
      trySubmit();
    });

    const bindKeys = (inp, field, prevEl, nextEl) => {
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowUp') { e.preventDefault(); step(field, 1); return; }
        if (e.key === 'ArrowDown') { e.preventDefault(); step(field, -1); return; }
        if (e.key === 'ArrowRight' && inp.selectionEnd === inp.value.length && nextEl) {
          e.preventDefault(); nextEl.focus();
        }
        if (e.key === 'ArrowLeft' && inp.selectionStart === 0 && prevEl) {
          e.preventDefault(); prevEl.focus();
        }
        if (e.key === 'Backspace' && inp.value.length === 0 && prevEl) {
          e.preventDefault(); prevEl.focus();
        }
      });
      inp.addEventListener('wheel', (e) => {
        e.preventDefault();
        step(field, e.deltaY < 0 ? 1 : -1);
      }, { passive: false });
    };

    bindKeys(dayInp, 'day', null, monInp);
    bindKeys(monInp, 'month', dayInp, yrInp);
    bindKeys(yrInp, 'year', monInp, null);

    iconBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (nativeInput.disabled) return;
      openDatePickerModal(nativeInput.value, (iso) => {
        emitValue(iso);
        syncFromNative();
      });
    });

    if (clearBtn) {
      clearBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        emitValue('');
        syncFromNative();
      });
    }

    nativeInput._dtSync = syncFromNative;
    syncFromNative();
  }

  /* ---------- Enhance Native <input type="time"> ---------- */
  function enhanceTimeInput(nativeInput) {
    if (!nativeInput || nativeInput._dtEnhanced) return;
    injectStyles();
    nativeInput._dtEnhanced = true;
    nativeInput.style.display = 'none';

    const box = document.createElement('div');
    box.className = 'app-dt-box';
    box.innerHTML = `
      <div class="app-dt-left">
        <span class="app-dt-icon-btn" style="cursor:default;">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
        </span>
        <div class="app-dt-segments">
          <input type="text" inputmode="numeric" class="app-dt-seg seg-hour" placeholder="HH" maxlength="2" aria-label="Hour" />
          <span class="app-dt-sep">:</span>
          <input type="text" inputmode="numeric" class="app-dt-seg seg-min" placeholder="MM" maxlength="2" aria-label="Minute" />
          <button type="button" class="app-dt-ampm">AM</button>
        </div>
      </div>
    `;
    nativeInput.parentNode.insertBefore(box, nativeInput.nextSibling);

    const hrInp = box.querySelector('.seg-hour');
    const minInp = box.querySelector('.seg-min');
    const ampmBtn = box.querySelector('.app-dt-ampm');

    const syncFromNative = () => {
      const val = (nativeInput.value || '09:00').split(':');
      let h24 = parseInt(val[0], 10);
      let m = parseInt(val[1], 10);
      if (isNaN(h24)) h24 = 9;
      if (isNaN(m)) m = 0;
      const isPm = h24 >= 12;
      const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
      hrInp.value = pad2(h12);
      minInp.value = pad2(m);
      ampmBtn.textContent = isPm ? 'PM' : 'AM';
      const dis = !!nativeInput.disabled;
      box.classList.toggle('is-disabled', dis);
      hrInp.disabled = dis;
      minInp.disabled = dis;
      ampmBtn.disabled = dis;
    };

    const emitTime = () => {
      let h12 = parseInt(hrInp.value.replace(/\D/g, ''), 10);
      let m = parseInt(minInp.value.replace(/\D/g, ''), 10);
      if (isNaN(h12) || h12 < 1) h12 = 12;
      if (h12 > 12) h12 = 12;
      if (isNaN(m) || m < 0) m = 0;
      if (m > 59) m = 59;
      const isPm = ampmBtn.textContent === 'PM';
      let h24 = h12 % 12 + (isPm ? 12 : 0);
      const nextVal = `${pad2(h24)}:${pad2(m)}`;
      if (nativeInput.value !== nextVal) {
        nativeInput.value = nextVal;
        nativeInput.dispatchEvent(new Event('change', { bubbles: true }));
      }
    };

    const stepTime = (field, dir) => {
      if (nativeInput.disabled) return;
      if (field === 'hour') {
        let h = parseInt(hrInp.value, 10) || 12;
        h += dir;
        if (h > 12) h = 1;
        if (h < 1) h = 12;
        hrInp.value = pad2(h);
        emitTime();
        setTimeout(() => hrInp.select(), 0);
      } else {
        let m = parseInt(minInp.value, 10) || 0;
        m = (m + dir * 5 + 60) % 60;
        minInp.value = pad2(m);
        emitTime();
        setTimeout(() => minInp.select(), 0);
      }
    };

    [hrInp, minInp].forEach(inp => inp.addEventListener('focus', () => inp.select()));

    hrInp.addEventListener('input', () => {
      let num = hrInp.value.replace(/\D/g, '').slice(0, 2);
      if (parseInt(num, 10) > 12) num = '12';
      hrInp.value = num;
      if (num.length >= 2) { emitTime(); minInp.focus(); }
    });
    hrInp.addEventListener('blur', () => {
      let h = parseInt(hrInp.value.replace(/\D/g, ''), 10);
      if (isNaN(h) || h < 1) h = 12;
      if (h > 12) h = 12;
      hrInp.value = pad2(h);
      emitTime();
    });

    minInp.addEventListener('input', () => {
      let num = minInp.value.replace(/\D/g, '').slice(0, 2);
      if (parseInt(num, 10) > 59) num = '59';
      minInp.value = num;
      if (num.length >= 2) emitTime();
    });
    minInp.addEventListener('blur', () => {
      let m = parseInt(minInp.value.replace(/\D/g, ''), 10);
      if (isNaN(m) || m < 0) m = 0;
      if (m > 59) m = 59;
      minInp.value = pad2(m);
      emitTime();
    });

    ampmBtn.addEventListener('click', () => {
      ampmBtn.textContent = ampmBtn.textContent === 'AM' ? 'PM' : 'AM';
      emitTime();
    });

    const bindTimeKeys = (inp, field, prevEl, nextEl) => {
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowUp') { e.preventDefault(); stepTime(field, 1); return; }
        if (e.key === 'ArrowDown') { e.preventDefault(); stepTime(field, -1); return; }
        if (e.key === 'ArrowRight' && inp.selectionEnd === inp.value.length && nextEl) {
          e.preventDefault(); nextEl.focus();
        }
        if (e.key === 'ArrowLeft' && inp.selectionStart === 0 && prevEl) {
          e.preventDefault(); prevEl.focus();
        }
      });
      inp.addEventListener('wheel', (e) => {
        e.preventDefault();
        stepTime(field, e.deltaY < 0 ? 1 : -1);
      }, { passive: false });
    };

    bindTimeKeys(hrInp, 'hour', null, minInp);
    bindTimeKeys(minInp, 'min', hrInp, null);

    nativeInput._dtSync = syncFromNative;
    syncFromNative();
  }

  window.AppDateTimePicker = {
    enhanceDateInput,
    enhanceTimeInput,
    openDatePickerModal
  };
})();
