/* ==========================================================================
   PROFILE PAGE LOGIC (profile.js)
   Extracted from app.js to keep core runtime lean and modular.
   Handles Profile view/edit mode, field autocompletes, custom calendar
   date picker, photo viewer, Cropper.js + HEIC photo upload, and user deletion.
   ========================================================================== */

// Lookup lists: inherited from core app.js runtime, with fallback for standalone safety
if (typeof window.ARMS_SERVICES === 'undefined') {
  window.ARMS_SERVICES = (typeof ARMS_SERVICES !== 'undefined') ? ARMS_SERVICES : [
    "AC", "Arty", "AAD", "Engrs", "Sigs", "BIR", "EB", "ASC", "AMC", "ORD", "EME", "RVFC", "ADC", "AEC", "JAG", "AFNS", "Army Avn"
  ].sort((a, b) => a.localeCompare(b));
}
if (typeof window.BLOOD_GROUPS === 'undefined') {
  window.BLOOD_GROUPS = (typeof BLOOD_GROUPS !== 'undefined') ? BLOOD_GROUPS : ["O+", "O-", "A+", "A-", "B+", "B-", "AB+", "AB-"];
}
if (typeof window.MARITAL_STATUSES === 'undefined') {
  window.MARITAL_STATUSES = (typeof MARITAL_STATUSES !== 'undefined') ? MARITAL_STATUSES : ["Married", "Unmarried"];
}
if (typeof window.GENDERS === 'undefined') {
  window.GENDERS = (typeof GENDERS !== 'undefined') ? GENDERS : ["Male", "Female", "Other"];
}

// Dropdown visibility helpers to ensure list paints above later sections
function showList(list) {
  try { list.style.display = 'block'; } catch (_) {}
  try { const s = list.closest('.data-section'); if (s) s.classList.add('dropdown-open'); } catch (_) {}
}
function hideList(list) {
  try { list.style.display = 'none'; } catch (_) {}
  try { const s = list.closest('.data-section'); if (s) s.classList.remove('dropdown-open'); } catch (_) {}
}

// Clear prior autocomplete bindings that may be lost due to overlay cloning
function resetAutocompleteBindings() {
  try {
    ['Dist', 'House', 'Course', 'Cadre', 'Arms', 'Rank', 'Blood Gp', 'Marital Status', 'Gender'].forEach(key => {
      const box = document.querySelector(`.detail-box[data-key="${key}"]`);
      if (!box) return;
      const input = box.querySelector('.detail-input');
      if (input && input.dataset && input.dataset.acBound) {
        try { delete input.dataset.acBound; } catch (_) { input.dataset.acBound = '0'; }
      }
      box.querySelectorAll('.autocomplete-list').forEach(el => el.remove());
    });
  } catch (_) {}
}

function getUniqueCadres() {
  const seen = new Map();
  try {
    (data || []).forEach(row => {
      const raw = (row && row["Cadre"]) ? String(row["Cadre"]) : '';
      if (!raw) return;
      raw.split(',').forEach(tok => {
        const t = tok.trim();
        if (!t) return;
        const key = t.toLowerCase();
        if (!seen.has(key)) seen.set(key, t);
      });
    });
  } catch (_) {}
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
}
window.getUniqueCadres = getUniqueCadres;

function setupCadreAutocomplete() {
  try {
    const box = document.querySelector('.detail-box[data-key="Cadre"]');
    if (!box) return;
    const input = box.querySelector('.detail-input');
    if (!input) return;
    if (input.dataset.acBound === '1') return;

    let list = box.querySelector('.autocomplete-list');
    if (!list) {
      list = document.createElement('div');
      list.className = 'autocomplete-list';
      list.style.display = 'none';
      box.appendChild(list);
    }

    let activeIndex = -1;
    const tokenize = (v) => v.split(',').map(s => s.trim()).filter(Boolean);
    const render = (items) => {
      list.innerHTML = '';
      items.forEach(name => {
        const item = document.createElement('div');
        item.className = 'autocomplete-item';
        item.textContent = name;
        const commit = (e) => {
          e.preventDefault();
          const current = input.value || '';
          const parts = current.split(',');
          if (parts.length) {
            parts[parts.length - 1] = ' ' + name;
          }
          const nextVal = parts.map(p => p.trim()).filter(Boolean).join(', ');
          input.value = nextVal || name;
          hideList(list);
        };
        item.addEventListener('mousedown', commit);
        item.addEventListener('click', commit);
        let tMoved = false;
        item.addEventListener('touchstart', () => { tMoved = false; }, { passive: true });
        item.addEventListener('touchmove', () => { tMoved = true; }, { passive: true });
        item.addEventListener('touchend', (e) => { if (!tMoved) commit(e); }, { passive: false });
        list.appendChild(item);
      });
      activeIndex = -1;
      if (items.length) showList(list); else hideList(list);
    };

    const openWithFilter = () => {
      const all = getUniqueCadres();
      const tokens = tokenize(input.value || '');
      const usedSet = new Set(tokens.map(t => t.toLowerCase()));
      const raw = input.value || '';
      const lastFrag = raw.split(',').slice(-1)[0] || '';
      const q = lastFrag.trim().toLowerCase();
      const filtered = all
        .filter(c => !usedSet.has(c.toLowerCase()))
        .filter(c => q ? c.toLowerCase().includes(q) : true);
      render(filtered);
    };

    const moveActive = (delta) => {
      const items = Array.from(list.querySelectorAll('.autocomplete-item'));
      if (!items.length) return;
      activeIndex = (activeIndex + delta + items.length) % items.length;
      items.forEach((el, i) => el.classList.toggle('active', i === activeIndex));
      const el = items[activeIndex];
      if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
    };

    input.addEventListener('focus', openWithFilter);
    input.addEventListener('click', openWithFilter);
    input.addEventListener('input', (e) => {
      openWithFilter();
      if ((e.data === ',') || /,$/.test(input.value)) {
        openWithFilter();
      }
    });
    input.addEventListener('keydown', (e) => {
      if (list.style.display !== 'block') return;
      if (e.key === 'ArrowDown') { e.preventDefault(); moveActive(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); moveActive(-1); }
      else if (e.key === 'Enter') {
        const items = Array.from(list.querySelectorAll('.autocomplete-item'));
        if (activeIndex >= 0 && items[activeIndex]) {
          items[activeIndex].dispatchEvent(new MouseEvent('click', { bubbles: true }));
          e.preventDefault();
        }
      } else if (e.key === 'Escape') {
        hideList(list);
      }
    });
    input.addEventListener('blur', () => {
      setTimeout(() => { hideList(list); }, 120);
    });
    input.dataset.acBound = '1';
  } catch (_) {}
}
window.setupCadreAutocomplete = setupCadreAutocomplete;

function getUniqueRanks() {
  const unique = new Map();
  try {
    (data || []).forEach(row => {
      let raw = (row && row["Rank"]) ? String(row["Rank"]) : '';
      if (!raw) return;
      const t = raw.trim();
      if (!t) return;
      const key = t.toLowerCase();
      if (!unique.has(key)) unique.set(key, t);
    });
  } catch (_) {}
  return Array.from(unique.values()).sort((a, b) => a.localeCompare(b));
}

function getUniqueCourses() {
  const seen = new Map();
  try {
    (data || []).forEach(row => {
      const raw = (row && row["Course"]) ? String(row["Course"]) : '';
      if (!raw) return;
      raw.split(',').forEach(tok => {
        const t = tok.trim();
        if (!t) return;
        const key = t.toLowerCase();
        if (!seen.has(key)) seen.set(key, t);
      });
    });
  } catch (_) {}
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
}

function setupCourseAutocomplete() {
  try {
    const box = document.querySelector('.detail-box[data-key="Course"]');
    if (!box) return;
    const input = box.querySelector('.detail-input');
    if (!input) return;
    if (input.dataset.acBound === '1') return;

    let list = box.querySelector('.autocomplete-list');
    if (!list) {
      list = document.createElement('div');
      list.className = 'autocomplete-list';
      list.style.display = 'none';
      box.appendChild(list);
    }

    let activeIndex = -1;
    const tokenize = (v) => v.split(',').map(s => s.trim()).filter(Boolean);
    const render = (items) => {
      list.innerHTML = '';
      items.forEach(name => {
        const item = document.createElement('div');
        item.className = 'autocomplete-item';
        item.textContent = name;
        const commit = (e) => {
          e.preventDefault();
          const current = input.value || '';
          const parts = current.split(',');
          if (parts.length) {
            parts[parts.length - 1] = ' ' + name;
          }
          const nextVal = parts.map(p => p.trim()).filter(Boolean).join(', ');
          input.value = nextVal || name;
          hideList(list);
        };
        item.addEventListener('mousedown', commit);
        item.addEventListener('click', commit);
        let tMoved = false;
        item.addEventListener('touchstart', () => { tMoved = false; }, { passive: true });
        item.addEventListener('touchmove', () => { tMoved = true; }, { passive: true });
        item.addEventListener('touchend', (e) => { if (!tMoved) commit(e); }, { passive: false });
        list.appendChild(item);
      });
      activeIndex = -1;
      if (items.length) showList(list); else hideList(list);
    };

    const openWithFilter = () => {
      const all = getUniqueCourses();
      const tokens = tokenize(input.value || '');
      const usedSet = new Set(tokens.map(t => t.toLowerCase()));
      const raw = input.value || '';
      const lastFrag = raw.split(',').slice(-1)[0] || '';
      const q = lastFrag.trim().toLowerCase();
      const filtered = all
        .filter(c => !usedSet.has(c.toLowerCase()))
        .filter(c => q ? c.toLowerCase().includes(q) : true);
      render(filtered);
    };

    const moveActive = (delta) => {
      const items = Array.from(list.querySelectorAll('.autocomplete-item'));
      if (!items.length) return;
      activeIndex = (activeIndex + delta + items.length) % items.length;
      items.forEach((el, i) => el.classList.toggle('active', i === activeIndex));
      const el = items[activeIndex];
      if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
    };

    input.addEventListener('focus', openWithFilter);
    input.addEventListener('click', openWithFilter);
    input.addEventListener('input', (e) => {
      openWithFilter();
      if ((e.data === ',') || /,$/.test(input.value)) {
        openWithFilter();
      }
    });
    input.addEventListener('keydown', (e) => {
      if (list.style.display !== 'block') return;
      if (e.key === 'ArrowDown') { e.preventDefault(); moveActive(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); moveActive(-1); }
      else if (e.key === 'Enter') {
        const items = Array.from(list.querySelectorAll('.autocomplete-item'));
        if (activeIndex >= 0 && items[activeIndex]) {
          items[activeIndex].dispatchEvent(new MouseEvent('click', { bubbles: true }));
          e.preventDefault();
        }
      } else if (e.key === 'Escape') {
        hideList(list);
      }
    });
    input.addEventListener('blur', () => {
      setTimeout(() => { hideList(list); }, 120);
    });
    input.dataset.acBound = '1';
  } catch (_) {}
}

function setupDistrictAutocomplete() {
  try {
    const distBox = document.querySelector('.detail-box[data-key="Dist"]');
    if (!distBox) return;
    const input = distBox.querySelector('.detail-input');
    if (!input) return;
    if (input.dataset.acBound === '1') return;

    let list = distBox.querySelector('.autocomplete-list');
    if (!list) {
      list = document.createElement('div');
      list.className = 'autocomplete-list';
      list.style.display = 'none';
      distBox.appendChild(list);
    }

    let activeIndex = -1;
    const previouslySaved = (currentOverlayNode && (currentOverlayNode['Dist'] || '')) || '';
    const render = (items) => {
      list.innerHTML = '';
      items.forEach((name) => {
        const item = document.createElement('div');
        item.className = 'autocomplete-item';
        item.textContent = name;
        const commit = (e) => {
          e.preventDefault();
          input.value = name;
          list.style.display = 'none';
        };
        item.addEventListener('mousedown', commit);
        item.addEventListener('click', commit);
        let tMoved = false;
        item.addEventListener('touchstart', () => { tMoved = false; }, { passive: true });
        item.addEventListener('touchmove', () => { tMoved = true; }, { passive: true });
        item.addEventListener('touchend', (e) => { if (!tMoved) commit(e); }, { passive: false });
        list.appendChild(item);
      });
      activeIndex = -1;
      list.style.display = items.length ? 'block' : 'none';
    };

    const filter = (q) => {
      const s = (q || '').trim().toLowerCase();
      if (!s) return BANGLADESH_DISTRICTS;
      return BANGLADESH_DISTRICTS.filter(d => d.toLowerCase().includes(s));
    };

    const moveActive = (delta) => {
      const items = Array.from(list.querySelectorAll('.autocomplete-item'));
      if (!items.length) return;
      activeIndex = (activeIndex + delta + items.length) % items.length;
      items.forEach((el, i) => el.classList.toggle('active', i === activeIndex));
      const el = items[activeIndex];
      if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
    };

    const openList = () => { render(filter(input.value)); };
    input.addEventListener('input', openList);
    input.addEventListener('focus', openList);
    input.addEventListener('click', openList);
    input.addEventListener('blur', () => {
      setTimeout(() => {
        list.style.display = 'none';
        const val = (input.value || '').trim();
        if (val === '') {
          input.value = '';
        } else {
          const exact = BANGLADESH_DISTRICTS.find(d => d.toLowerCase() === val.toLowerCase());
          if (exact) {
            input.value = exact;
          } else {
            input.value = previouslySaved ? previouslySaved : '';
          }
        }
      }, 100);
    });
    input.addEventListener('keydown', (e) => {
      if (list.style.display !== 'block') return;
      if (e.key === 'ArrowDown') { e.preventDefault(); moveActive(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); moveActive(-1); }
      else if (e.key === 'Enter') {
        const items = Array.from(list.querySelectorAll('.autocomplete-item'));
        if (activeIndex >= 0 && items[activeIndex]) {
          input.value = items[activeIndex].textContent;
          list.style.display = 'none';
          e.preventDefault();
        }
      } else if (e.key === 'Escape') {
        list.style.display = 'none';
      }
    });
    input.dataset.acBound = '1';
  } catch (_) {}
}

function setupHouseAutocomplete() {
  try {
    const box = document.querySelector('.detail-box[data-key="House"]');
    if (!box) return;
    const input = box.querySelector('.detail-input');
    if (!input) return;
    if (input.dataset.acBound === '1') return;

    let list = box.querySelector('.autocomplete-list');
    if (!list) {
      list = document.createElement('div');
      list.className = 'autocomplete-list';
      list.style.display = 'none';
      box.appendChild(list);
    }

    let activeIndex = -1;
    const previouslySaved = (currentOverlayNode && (currentOverlayNode['House'] || '')) || '';
    const render = (items) => {
      list.innerHTML = '';
      items.forEach((name) => {
        const item = document.createElement('div');
        item.className = 'autocomplete-item';
        item.textContent = name;
        const commit = (e) => {
          e.preventDefault();
          input.value = name;
          list.style.display = 'none';
        };
        item.addEventListener('mousedown', commit);
        item.addEventListener('click', commit);
        let tMoved = false;
        item.addEventListener('touchstart', () => { tMoved = false; }, { passive: true });
        item.addEventListener('touchmove', () => { tMoved = true; }, { passive: true });
        item.addEventListener('touchend', (e) => { if (!tMoved) commit(e); }, { passive: false });
        list.appendChild(item);
      });
      activeIndex = -1;
      list.style.display = items.length ? 'block' : 'none';
    };

    const filter = (q) => {
      const s = (q || '').trim().toLowerCase();
      if (!s) return BANGLADESH_DISTRICTS;
      return BANGLADESH_DISTRICTS.filter(d => d.toLowerCase().includes(s));
    };

    const moveActive = (delta) => {
      const items = Array.from(list.querySelectorAll('.autocomplete-item'));
      if (!items.length) return;
      activeIndex = (activeIndex + delta + items.length) % items.length;
      items.forEach((el, i) => el.classList.toggle('active', i === activeIndex));
      const el = items[activeIndex];
      if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
    };

    const openList = () => { render(filter(input.value)); };
    input.addEventListener('input', openList);
    input.addEventListener('focus', openList);
    input.addEventListener('click', openList);
    input.addEventListener('blur', () => {
      setTimeout(() => {
        list.style.display = 'none';
        const val = (input.value || '').trim();
        if (val === '') {
          input.value = '';
        } else {
          const exact = BANGLADESH_DISTRICTS.find(d => d.toLowerCase() === val.toLowerCase());
          if (exact) {
            input.value = exact;
          } else {
            input.value = previouslySaved ? previouslySaved : '';
          }
        }
      }, 100);
    });
    input.addEventListener('keydown', (e) => {
      if (list.style.display !== 'block') return;
      if (e.key === 'ArrowDown') { e.preventDefault(); moveActive(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); moveActive(-1); }
      else if (e.key === 'Enter') {
        const items = Array.from(list.querySelectorAll('.autocomplete-item'));
        if (activeIndex >= 0 && items[activeIndex]) {
          input.value = items[activeIndex].textContent;
          list.style.display = 'none';
          e.preventDefault();
        }
      } else if (e.key === 'Escape') {
        list.style.display = 'none';
      }
    });
    input.dataset.acBound = '1';
  } catch (_) {}
}

function setupRankAutocomplete() {
  try {
    const box = document.querySelector('.detail-box[data-key="Rank"]');
    if (!box) return;
    const input = box.querySelector('.detail-input');
    if (!input) return;
    if (input.dataset.acBound === '1') return;

    let list = box.querySelector('.autocomplete-list');
    if (!list) {
      list = document.createElement('div');
      list.className = 'autocomplete-list';
      list.style.display = 'none';
      box.appendChild(list);
    }

    let activeIndex = -1;
    const render = (items) => {
      list.innerHTML = '';
      items.forEach((name) => {
        const item = document.createElement('div');
        item.className = 'autocomplete-item';
        item.textContent = name;
        const commit = (e) => {
          e.preventDefault();
          input.value = name;
          list.style.display = 'none';
        };
        item.addEventListener('mousedown', commit);
        item.addEventListener('click', commit);
        let tMoved = false;
        item.addEventListener('touchstart', () => { tMoved = false; }, { passive: true });
        item.addEventListener('touchmove', () => { tMoved = true; }, { passive: true });
        item.addEventListener('touchend', (e) => { if (!tMoved) commit(e); }, { passive: false });
        list.appendChild(item);
      });
      activeIndex = -1;
      list.style.display = items.length ? 'block' : 'none';
    };

    const filter = (q) => {
      const s = (q || '').trim().toLowerCase();
      const allRanks = getUniqueRanks();
      if (!s) return allRanks;
      return allRanks.filter(d => d.toLowerCase().includes(s));
    };

    const moveActive = (delta) => {
      const items = Array.from(list.querySelectorAll('.autocomplete-item'));
      if (!items.length) return;
      activeIndex = (activeIndex + delta + items.length) % items.length;
      items.forEach((el, i) => el.classList.toggle('active', i === activeIndex));
      const el = items[activeIndex];
      if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
    };

    const openList = () => { render(filter(input.value)); };
    input.addEventListener('input', openList);
    input.addEventListener('focus', openList);
    input.addEventListener('click', openList);
    input.addEventListener('blur', () => {
      setTimeout(() => {
        list.style.display = 'none';
        const val = (input.value || '').trim();
        if (val === '') {
          input.value = '';
        } else {
          const allRanks = getUniqueRanks();
          const exact = allRanks.find(d => d.toLowerCase() === val.toLowerCase());
          input.value = exact ? exact : val;
        }
      }, 100);
    });
    input.addEventListener('keydown', (e) => {
      if (list.style.display !== 'block') return;
      if (e.key === 'ArrowDown') { e.preventDefault(); moveActive(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); moveActive(-1); }
      else if (e.key === 'Enter') {
        const items = Array.from(list.querySelectorAll('.autocomplete-item'));
        if (activeIndex >= 0 && items[activeIndex]) {
          input.value = items[activeIndex].textContent;
          list.style.display = 'none';
          e.preventDefault();
        }
      } else if (e.key === 'Escape') {
        list.style.display = 'none';
      }
    });
    input.dataset.acBound = '1';
  } catch (_) {}
}

function setupBloodGpAutocomplete() {
  try {
    const box = document.querySelector('.detail-box[data-key="Blood Gp"]');
    if (!box) return;
    const input = box.querySelector('.detail-input');
    if (!input) return;
    if (input.dataset.acBound === '1') return;

    let list = box.querySelector('.autocomplete-list');
    if (!list) {
      list = document.createElement('div');
      list.className = 'autocomplete-list';
      list.style.display = 'none';
      box.appendChild(list);
    }

    let activeIndex = -1;
    const previouslySaved = (currentOverlayNode && (currentOverlayNode['Blood Gp'] || '')) || '';
    const render = (items) => {
      list.innerHTML = '';
      items.forEach((name) => {
        const item = document.createElement('div');
        item.className = 'autocomplete-item';
        item.textContent = name;
        const commit = (e) => {
          e.preventDefault();
          input.value = name;
          list.style.display = 'none';
        };
        item.addEventListener('mousedown', commit);
        item.addEventListener('click', commit);
        let tMoved = false;
        item.addEventListener('touchstart', () => { tMoved = false; }, { passive: true });
        item.addEventListener('touchmove', () => { tMoved = true; }, { passive: true });
        item.addEventListener('touchend', (e) => { if (!tMoved) commit(e); }, { passive: false });
        list.appendChild(item);
      });
      activeIndex = -1;
      list.style.display = items.length ? 'block' : 'none';
    };

    const filter = (q) => {
      const s = (q || '').trim().toLowerCase();
      if (!s) return BLOOD_GROUPS;
      return BLOOD_GROUPS.filter(d => d.toLowerCase().includes(s));
    };

    const moveActive = (delta) => {
      const items = Array.from(list.querySelectorAll('.autocomplete-item'));
      if (!items.length) return;
      activeIndex = (activeIndex + delta + items.length) % items.length;
      items.forEach((el, i) => el.classList.toggle('active', i === activeIndex));
      const el = items[activeIndex];
      if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
    };

    const openList = () => { render(filter(input.value)); };
    input.addEventListener('input', openList);
    input.addEventListener('focus', openList);
    input.addEventListener('click', openList);
    input.addEventListener('blur', () => {
      setTimeout(() => {
        list.style.display = 'none';
        const val = (input.value || '').trim();
        if (val === '') {
          input.value = '';
        } else {
          const exact = BLOOD_GROUPS.find(d => d.toLowerCase() === val.toLowerCase());
          input.value = exact ? exact : (previouslySaved || '');
        }
      }, 100);
    });
    input.addEventListener('keydown', (e) => {
      if (list.style.display !== 'block') return;
      if (e.key === 'ArrowDown') { e.preventDefault(); moveActive(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); moveActive(-1); }
      else if (e.key === 'Enter') {
        const items = Array.from(list.querySelectorAll('.autocomplete-item'));
        if (activeIndex >= 0 && items[activeIndex]) {
          input.value = items[activeIndex].textContent;
          list.style.display = 'none';
          e.preventDefault();
        }
      } else if (e.key === 'Escape') {
        list.style.display = 'none';
      }
    });
    input.dataset.acBound = '1';
  } catch (_) {}
}

function setupMaritalStatusAutocomplete() {
  try {
    const box = document.querySelector('.detail-box[data-key="Marital Status"]');
    if (!box) return;
    const input = box.querySelector('.detail-input');
    if (!input) return;
    if (input.dataset.acBound === '1') return;

    let list = box.querySelector('.autocomplete-list');
    if (!list) {
      list = document.createElement('div');
      list.className = 'autocomplete-list';
      list.style.display = 'none';
      box.appendChild(list);
    }

    let activeIndex = -1;
    const previouslySaved = (currentOverlayNode && (currentOverlayNode['Marital Status'] || '')) || '';
    const render = (items) => {
      list.innerHTML = '';
      items.forEach((name) => {
        const item = document.createElement('div');
        item.className = 'autocomplete-item';
        item.textContent = name;
        const commit = (e) => {
          e.preventDefault();
          input.value = name;
          list.style.display = 'none';
        };
        item.addEventListener('mousedown', commit);
        item.addEventListener('click', commit);
        let tMoved = false;
        item.addEventListener('touchstart', () => { tMoved = false; }, { passive: true });
        item.addEventListener('touchmove', () => { tMoved = true; }, { passive: true });
        item.addEventListener('touchend', (e) => { if (!tMoved) commit(e); }, { passive: false });
        list.appendChild(item);
      });
      activeIndex = -1;
      list.style.display = items.length ? 'block' : 'none';
    };

    const filter = (q) => {
      const s = (q || '').trim().toLowerCase();
      if (!s) return MARITAL_STATUSES;
      return MARITAL_STATUSES.filter(d => d.toLowerCase().includes(s));
    };

    const moveActive = (delta) => {
      const items = Array.from(list.querySelectorAll('.autocomplete-item'));
      if (!items.length) return;
      activeIndex = (activeIndex + delta + items.length) % items.length;
      items.forEach((el, i) => el.classList.toggle('active', i === activeIndex));
      const el = items[activeIndex];
      if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
    };

    const openList = () => { render(filter(input.value)); };
    input.addEventListener('input', openList);
    input.addEventListener('focus', openList);
    input.addEventListener('click', openList);
    input.addEventListener('blur', () => {
      setTimeout(() => {
        list.style.display = 'none';
        const val = (input.value || '').trim();
        if (val === '') {
          input.value = '';
        } else {
          const exact = MARITAL_STATUSES.find(d => d.toLowerCase() === val.toLowerCase());
          input.value = exact ? exact : (previouslySaved || '');
        }
      }, 100);
    });
    input.addEventListener('keydown', (e) => {
      if (list.style.display !== 'block') return;
      if (e.key === 'ArrowDown') { e.preventDefault(); moveActive(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); moveActive(-1); }
      else if (e.key === 'Enter') {
        const items = Array.from(list.querySelectorAll('.autocomplete-item'));
        if (activeIndex >= 0 && items[activeIndex]) {
          input.value = items[activeIndex].textContent;
          list.style.display = 'none';
          e.preventDefault();
        }
      } else if (e.key === 'Escape') {
        list.style.display = 'none';
      }
    });
    input.dataset.acBound = '1';
  } catch (_) {}
}

function setupGenderAutocomplete() {
  try {
    const box = document.querySelector('.detail-box[data-key="Gender"]');
    if (!box) return;
    const input = box.querySelector('.detail-input');
    if (!input) return;
    if (input.dataset.acBound === '1') return;

    let list = box.querySelector('.autocomplete-list');
    if (!list) {
      list = document.createElement('div');
      list.className = 'autocomplete-list';
      list.style.display = 'none';
      box.appendChild(list);
    }

    let activeIndex = -1;
    const previouslySaved = (currentOverlayNode && (currentOverlayNode['Gender'] || '')) || '';
    const render = (items) => {
      list.innerHTML = '';
      items.forEach((name) => {
        const item = document.createElement('div');
        item.className = 'autocomplete-item';
        item.textContent = name;
        const commit = (e) => {
          e.preventDefault();
          input.value = name;
          list.style.display = 'none';
        };
        item.addEventListener('mousedown', commit);
        item.addEventListener('click', commit);
        let tMoved = false;
        item.addEventListener('touchstart', () => { tMoved = false; }, { passive: true });
        item.addEventListener('touchmove', () => { tMoved = true; }, { passive: true });
        item.addEventListener('touchend', (e) => { if (!tMoved) commit(e); }, { passive: false });
        list.appendChild(item);
      });
      activeIndex = -1;
      list.style.display = items.length ? 'block' : 'none';
    };

    const filter = (q) => {
      const s = (q || '').trim().toLowerCase();
      if (!s) return GENDERS;
      return GENDERS.filter(d => d.toLowerCase().includes(s));
    };

    const moveActive = (delta) => {
      const items = Array.from(list.querySelectorAll('.autocomplete-item'));
      if (!items.length) return;
      activeIndex = (activeIndex + delta + items.length) % items.length;
      items.forEach((el, i) => el.classList.toggle('active', i === activeIndex));
      const el = items[activeIndex];
      if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
    };

    const openList = () => { render(filter(input.value)); };
    input.addEventListener('input', openList);
    input.addEventListener('focus', openList);
    input.addEventListener('click', openList);
    input.addEventListener('blur', () => {
      setTimeout(() => {
        list.style.display = 'none';
        const val = (input.value || '').trim();
        if (val === '') {
          input.value = '';
        } else {
          const exact = GENDERS.find(d => d.toLowerCase() === val.toLowerCase());
          input.value = exact ? exact : (previouslySaved || '');
        }
      }, 100);
    });
    input.addEventListener('keydown', (e) => {
      if (list.style.display !== 'block') return;
      if (e.key === 'ArrowDown') { e.preventDefault(); moveActive(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); moveActive(-1); }
      else if (e.key === 'Enter') {
        const items = Array.from(list.querySelectorAll('.autocomplete-item'));
        if (activeIndex >= 0 && items[activeIndex]) {
          input.value = items[activeIndex].textContent;
          list.style.display = 'none';
          e.preventDefault();
        }
      } else if (e.key === 'Escape') {
        list.style.display = 'none';
      }
    });
    input.dataset.acBound = '1';
  } catch (_) {}
}

function setupArmsAutocomplete() {
  try {
    const box = document.querySelector('.detail-box[data-key="Arms"]');
    if (!box) return;
    const input = box.querySelector('.detail-input');
    if (!input) return;
    if (input.dataset.acBound === '1') return;

    let list = box.querySelector('.autocomplete-list');
    if (!list) {
      list = document.createElement('div');
      list.className = 'autocomplete-list';
      list.style.display = 'none';
      box.appendChild(list);
    }

    let activeIndex = -1;
    const previouslySaved = (currentOverlayNode && (currentOverlayNode['Arms'] || '')) || '';
    const render = (items) => {
      list.innerHTML = '';
      items.forEach((name) => {
        const item = document.createElement('div');
        item.className = 'autocomplete-item';
        item.textContent = name;
        const commit = (e) => {
          e.preventDefault();
          input.value = name;
          list.style.display = 'none';
        };
        item.addEventListener('mousedown', commit);
        item.addEventListener('click', commit);
        let tMoved = false;
        item.addEventListener('touchstart', () => { tMoved = false; }, { passive: true });
        item.addEventListener('touchmove', () => { tMoved = true; }, { passive: true });
        item.addEventListener('touchend', (e) => { if (!tMoved) commit(e); }, { passive: false });
        list.appendChild(item);
      });
      activeIndex = -1;
      list.style.display = items.length ? 'block' : 'none';
    };

    const filter = (q) => {
      const s = (q || '').trim().toLowerCase();
      if (!s) return ARMS_SERVICES;
      return ARMS_SERVICES.filter(d => d.toLowerCase().includes(s));
    };

    const moveActive = (delta) => {
      const items = Array.from(list.querySelectorAll('.autocomplete-item'));
      if (!items.length) return;
      activeIndex = (activeIndex + delta + items.length) % items.length;
      items.forEach((el, i) => el.classList.toggle('active', i === activeIndex));
      const el = items[activeIndex];
      if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
    };

    const openList = () => { render(filter(input.value)); };
    input.addEventListener('input', openList);
    input.addEventListener('focus', openList);
    input.addEventListener('click', openList);
    input.addEventListener('blur', () => {
      setTimeout(() => {
        list.style.display = 'none';
        const val = (input.value || '').trim();
        if (val === '') {
          input.value = '';
        } else {
          const exact = ARMS_SERVICES.find(d => d.toLowerCase() === val.toLowerCase());
          input.value = exact ? exact : (previouslySaved || '');
        }
      }, 100);
    });
    input.addEventListener('keydown', (e) => {
      if (list.style.display !== 'block') return;
      if (e.key === 'ArrowDown') { e.preventDefault(); moveActive(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); moveActive(-1); }
      else if (e.key === 'Enter') {
        const items = Array.from(list.querySelectorAll('.autocomplete-item'));
        if (activeIndex >= 0 && items[activeIndex]) {
          input.value = items[activeIndex].textContent;
          list.style.display = 'none';
          e.preventDefault();
        }
      } else if (e.key === 'Escape') {
        list.style.display = 'none';
      }
    });
    input.dataset.acBound = '1';
  } catch (_) {}
}

/* ---------------- Custom Date Input & Calendar Picker ---------------- */
const DATE_MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DATE_MONTHS_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function getMonthIndexFromStr(mStr) {
  if (!mStr) return -1;
  const s = String(mStr).trim().toLowerCase();
  const num = parseInt(s, 10);
  if (!isNaN(num) && num >= 1 && num <= 12) return num - 1;
  return DATE_MONTHS_EN.findIndex(m => m.toLowerCase() === s);
}

function getMaxDaysInMonth(mIdx, year) {
  const y = parseInt(year, 10) || new Date().getFullYear();
  const m = (mIdx >= 0 && mIdx <= 11) ? mIdx + 1 : 1;
  return new Date(y, m, 0).getDate();
}

function parseDdMmYyyy(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const parts = dateStr.trim().split('-');
  if (parts.length !== 3) return null;
  const d = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10) - 1;
  const y = parseInt(parts[2], 10);
  if (isNaN(d) || isNaN(m) || isNaN(y)) return null;
  const dt = new Date(y, m, d);
  if (dt.getFullYear() === y && dt.getMonth() === m && dt.getDate() === d) return dt;
  return null;
}

function formatDdMmYyyy(date) {
  if (!date || isNaN(date.getTime())) return '';
  const d = String(date.getDate()).padStart(2, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const y = String(date.getFullYear());
  return `${d}-${m}-${y}`;
}

let activeDateContainer = null;
let activeDatePopup = null;

function closeDateCalendarPopup() {
  if (activeDatePopup) {
    activeDatePopup.remove();
    activeDatePopup = null;
  }
  if (activeDateContainer) {
    activeDateContainer.classList.remove('focused');
    activeDateContainer = null;
  }
}

document.addEventListener('mousedown', (e) => {
  if (activeDatePopup && !activeDatePopup.contains(e.target) && (!activeDateContainer || !activeDateContainer.contains(e.target))) {
    closeDateCalendarPopup();
  }
});
document.addEventListener('touchstart', (e) => {
  if (activeDatePopup && !activeDatePopup.contains(e.target) && (!activeDateContainer || !activeDateContainer.contains(e.target))) {
    closeDateCalendarPopup();
  }
}, { passive: true });

function openDateCalendarPopup(container, baseDate, onSelect) {
  closeDateCalendarPopup();
  activeDateContainer = container;
  container.classList.add('focused');

  let viewDate = baseDate && !isNaN(baseDate.getTime()) ? new Date(baseDate) : new Date();
  let selectedDate = baseDate && !isNaN(baseDate.getTime()) ? new Date(baseDate) : null;

  const popup = document.createElement('div');
  popup.className = 'custom-date-picker-popup';
  popup.addEventListener('mousedown', (e) => e.stopPropagation());
  popup.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
  popup.addEventListener('click', (e) => e.stopPropagation());

  function renderCalendar() {
    const curYear = viewDate.getFullYear();
    const curMonth = viewDate.getMonth();

    popup.innerHTML = `
      <div class="custom-cal-header">
        <button type="button" class="custom-cal-nav-btn prev-month" title="Previous Month">&lt;</button>
        <div class="custom-cal-selectors">
          <select class="custom-cal-select cal-month-select">
            ${DATE_MONTHS_EN.map((m, idx) => `<option value="${idx}" ${idx === curMonth ? 'selected' : ''}>${m}</option>`).join('')}
          </select>
          <select class="custom-cal-select cal-year-select">
            ${(function () {
              const startY = 1940;
              const endY = 2060;
              let opts = '';
              for (let y = startY; y <= endY; y++) {
                opts += `<option value="${y}" ${y === curYear ? 'selected' : ''}>${y}</option>`;
              }
              return opts;
            })()}
          </select>
        </div>
        <button type="button" class="custom-cal-nav-btn next-month" title="Next Month">&gt;</button>
      </div>
      <div class="custom-cal-weekdays">
        <span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span>
      </div>
      <div class="custom-cal-days"></div>
      <div class="custom-cal-footer">
        <button type="button" class="custom-cal-footer-btn cal-today-btn">Today</button>
        <button type="button" class="custom-cal-footer-btn cal-clear-btn">Clear</button>
      </div>
    `;

    popup.querySelector('.prev-month').onclick = (e) => {
      e.stopPropagation();
      viewDate.setMonth(viewDate.getMonth() - 1);
      renderCalendar();
    };
    popup.querySelector('.next-month').onclick = (e) => {
      e.stopPropagation();
      viewDate.setMonth(viewDate.getMonth() + 1);
      renderCalendar();
    };
    popup.querySelector('.cal-month-select').onchange = (e) => {
      viewDate.setMonth(parseInt(e.target.value, 10));
      renderCalendar();
    };
    popup.querySelector('.cal-year-select').onchange = (e) => {
      viewDate.setFullYear(parseInt(e.target.value, 10));
      renderCalendar();
    };

    const daysContainer = popup.querySelector('.custom-cal-days');
    const firstDayOfWeek = new Date(curYear, curMonth, 1).getDay();
    const daysInMonth = new Date(curYear, curMonth + 1, 0).getDate();
    const today = new Date();

    for (let i = 0; i < firstDayOfWeek; i++) {
      const emptyEl = document.createElement('div');
      emptyEl.className = 'custom-cal-day empty';
      daysContainer.appendChild(emptyEl);
    }

    for (let dayNum = 1; dayNum <= daysInMonth; dayNum++) {
      const dayEl = document.createElement('div');
      dayEl.className = 'custom-cal-day';
      dayEl.textContent = dayNum;

      const isToday = today.getFullYear() === curYear && today.getMonth() === curMonth && today.getDate() === dayNum;
      if (isToday) dayEl.classList.add('today');

      const isSelected = selectedDate && selectedDate.getFullYear() === curYear && selectedDate.getMonth() === curMonth && selectedDate.getDate() === dayNum;
      if (isSelected) dayEl.classList.add('selected');

      dayEl.onclick = (e) => {
        e.stopPropagation();
        const chosen = new Date(curYear, curMonth, dayNum);
        onSelect(chosen);
        closeDateCalendarPopup();
      };

      daysContainer.appendChild(dayEl);
    }

    popup.querySelector('.cal-today-btn').onclick = (e) => {
      e.stopPropagation();
      const now = new Date();
      onSelect(now);
      closeDateCalendarPopup();
    };

    popup.querySelector('.cal-clear-btn').onclick = (e) => {
      e.stopPropagation();
      onSelect(null);
      closeDateCalendarPopup();
    };
  }

  renderCalendar();
  container.appendChild(popup);
  activeDatePopup = popup;
}

function initDateInputField(box) {
  if (!box) return;
  const input = box.querySelector('.detail-input');
  if (!input) return;
  if (box.querySelector('.custom-date-container')) return;

  input.style.display = 'none';

  const container = document.createElement('div');
  container.className = 'custom-date-container';
  container.style.display = 'none';

  container.innerHTML = `
    <button type="button" class="custom-date-cal-btn" title="Open Calendar">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
        <line x1="16" y1="2" x2="16" y2="6"></line>
        <line x1="8" y1="2" x2="8" y2="6"></line>
        <line x1="3" y1="10" x2="21" y2="10"></line>
      </svg>
    </button>
    <div class="custom-date-segments">
      <input type="text" class="custom-date-seg custom-date-seg-day" placeholder="DD" maxlength="2" inputmode="numeric" />
      <input type="text" class="custom-date-seg custom-date-seg-month" placeholder="MMM" maxlength="3" />
      <input type="text" class="custom-date-seg custom-date-seg-year" placeholder="YYYY" maxlength="4" inputmode="numeric" />
    </div>
    <button type="button" class="custom-date-clear-btn" title="Clear Date" style="display:none;">&times;</button>
  `;

  box.appendChild(container);

  const calBtn = container.querySelector('.custom-date-cal-btn');
  const dayInp = container.querySelector('.custom-date-seg-day');
  const monthInp = container.querySelector('.custom-date-seg-month');
  const yearInp = container.querySelector('.custom-date-seg-year');
  const clearBtn = container.querySelector('.custom-date-clear-btn');

  function syncSegmentsFromRaw(rawVal) {
    const dt = parseDdMmYyyy(rawVal);
    if (dt) {
      dayInp.value = String(dt.getDate()).padStart(2, '0');
      monthInp.value = DATE_MONTHS_EN[dt.getMonth()];
      yearInp.value = String(dt.getFullYear());
      clearBtn.style.display = 'inline-block';
    } else {
      dayInp.value = '';
      monthInp.value = '';
      yearInp.value = '';
      clearBtn.style.display = 'none';
    }
  }

  function syncRawFromSegments() {
    let dStr = dayInp.value.replace(/\D/g, '').trim();
    let mStr = monthInp.value.trim();
    let yStr = yearInp.value.replace(/\D/g, '').trim();

    if (!dStr && !mStr && !yStr) {
      input.value = '';
      clearBtn.style.display = 'none';
      return;
    }

    clearBtn.style.display = 'inline-block';

    const mIdx = getMonthIndexFromStr(mStr);
    if (dStr && mIdx !== -1 && yStr.length === 4) {
      let dNum = parseInt(dStr, 10);
      const maxDays = getMaxDaysInMonth(mIdx, yStr);
      if (dNum > maxDays) {
        dNum = maxDays;
        dStr = String(dNum).padStart(2, '0');
        dayInp.value = dStr;
      }
      const formatted = `${dStr.padStart(2, '0')}-${String(mIdx + 1).padStart(2, '0')}-${yStr}`;
      input.value = formatted;
    }
  }

  dayInp.addEventListener('input', () => {
    let val = dayInp.value.replace(/\D/g, '').slice(0, 2);
    dayInp.value = val;
    if (val.length >= 2) {
      let num = parseInt(val, 10);
      if (num === 0) { num = 1; dayInp.value = '01'; }
      const mIdx = getMonthIndexFromStr(monthInp.value);
      const maxDays = getMaxDaysInMonth(mIdx, yearInp.value);
      if (num > maxDays) {
        dayInp.value = String(maxDays).padStart(2, '0');
      }
      monthInp.focus();
      monthInp.select();
    }
    syncRawFromSegments();
  });

  dayInp.addEventListener('blur', () => {
    let val = dayInp.value.replace(/\D/g, '').trim();
    if (val) {
      let num = parseInt(val, 10);
      if (num === 0) num = 1;
      const mIdx = getMonthIndexFromStr(monthInp.value);
      const maxDays = getMaxDaysInMonth(mIdx, yearInp.value);
      if (num > maxDays) num = maxDays;
      dayInp.value = String(num).padStart(2, '0');
    }
    syncRawFromSegments();
  });

  monthInp.addEventListener('input', () => {
    let val = monthInp.value.trim();
    const mIdx = getMonthIndexFromStr(val);
    if (mIdx !== -1 && (val.length >= 3 || (!isNaN(parseInt(val, 10)) && val.length >= 2))) {
      monthInp.value = DATE_MONTHS_EN[mIdx];
      yearInp.focus();
      yearInp.select();
    }
    syncRawFromSegments();
  });

  monthInp.addEventListener('blur', () => {
    let val = monthInp.value.trim();
    if (val) {
      const mIdx = getMonthIndexFromStr(val);
      if (mIdx !== -1) {
        monthInp.value = DATE_MONTHS_EN[mIdx];
      }
    }
    syncRawFromSegments();
  });

  yearInp.addEventListener('input', () => {
    let val = yearInp.value.replace(/\D/g, '').slice(0, 4);
    yearInp.value = val;
    syncRawFromSegments();
  });

  yearInp.addEventListener('blur', () => {
    let val = yearInp.value.replace(/\D/g, '').trim();
    if (val) {
      if (val.length === 2) {
        val = (parseInt(val, 10) >= 30 ? '19' : '20') + val;
        yearInp.value = val;
      }
    }
    syncRawFromSegments();
  });

  dayInp.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' && dayInp.selectionEnd === dayInp.value.length) {
      e.preventDefault();
      monthInp.focus();
      monthInp.select();
    }
  });

  monthInp.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' && monthInp.selectionEnd === monthInp.value.length) {
      e.preventDefault();
      yearInp.focus();
      yearInp.select();
    }
    if ((e.key === 'ArrowLeft' && monthInp.selectionStart === 0) || (e.key === 'Backspace' && monthInp.value.length === 0)) {
      e.preventDefault();
      dayInp.focus();
      dayInp.select();
    }
  });

  yearInp.addEventListener('keydown', (e) => {
    if ((e.key === 'ArrowLeft' && yearInp.selectionStart === 0) || (e.key === 'Backspace' && yearInp.value.length === 0)) {
      e.preventDefault();
      monthInp.focus();
      monthInp.select();
    }
  });

  calBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const currentParsed = parseDdMmYyyy(input.value);
    openDateCalendarPopup(container, currentParsed, (selectedDate) => {
      if (selectedDate) {
        const formatted = formatDdMmYyyy(selectedDate);
        input.value = formatted;
        syncSegmentsFromRaw(formatted);
      } else {
        input.value = '';
        syncSegmentsFromRaw('');
      }
    });
  });

  clearBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    input.value = '';
    syncSegmentsFromRaw('');
  });

  syncSegmentsFromRaw(input.value);
  container._syncFromRaw = syncSegmentsFromRaw;
}

function initAllCustomDateInputs() {
  ['Date of Birth', 'Joined Army', 'Retd Dt'].forEach(key => {
    const box = document.querySelector(`.detail-box[data-key="${key}"]`);
    if (box) initDateInputField(box);
  });
}

/* ---------------- Overlay & Edit ---------------- */
const overlay = document.getElementById('overlay');
const closeOverlayBtn = document.getElementById('closeOverlay');

function closeOverlay(force = false) {
  const savePersonBtnEl = document.getElementById('savePersonBtn');
  const cancelEditBtnEl = document.getElementById('cancelEditBtn');
  const inEditMode = (savePersonBtnEl && savePersonBtnEl.style.display === 'flex') ||
                     (cancelEditBtnEl && cancelEditBtnEl.style.display === 'flex');
  if (inEditMode && !force) {
    return;
  }

  if (window.location.pathname.endsWith('profile.html')) {
    const isSafeReturnUrl = (urlStr) => {
      if (!urlStr || typeof urlStr !== 'string') return false;
      try {
        const parsed = new URL(urlStr, window.location.href);
        if (parsed.origin !== window.location.origin) return false;
        if (parsed.pathname.endsWith('profile.html')) return false;
        return true;
      } catch (_) {
        return false;
      }
    };

    const urlParams = new URLSearchParams(window.location.search);
    const fromParam = urlParams.get('from') || urlParams.get('ref');
    if (isSafeReturnUrl(fromParam)) {
      window.location.href = fromParam;
      return;
    }

    let sessionUrl = null;
    try {
      sessionUrl = sessionStorage.getItem('profile_return_url');
    } catch (_) {}
    if (isSafeReturnUrl(sessionUrl)) {
      window.location.href = sessionUrl;
      return;
    }

    if (isSafeReturnUrl(document.referrer)) {
      window.location.href = document.referrer;
      return;
    }

    if (window.history.length > 1) {
      window.history.back();
      return;
    }

    window.location.href = 'orgchart.html';
    return;
  }

  if (overlay) overlay.classList.remove('active');
  document.body.style.overflow = '';
}
window.closeOverlay = closeOverlay;

if (closeOverlayBtn) {
  closeOverlayBtn.addEventListener('click', () => closeOverlay());
  closeOverlayBtn.addEventListener('touchend', (e) => {
    e.preventDefault();
    closeOverlay();
  });
}

// Prevent events inside cropper/progress/photo-view modals from bubbling
['cropperModal', 'uploadProgressModal', 'photoViewModal'].forEach(id => {
  const el = document.getElementById(id);
  if (el) {
    el.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
    el.addEventListener('click', (e) => e.stopPropagation());
  }
});

let currentOverlayNode = null;

function getRankBadgeSrc(rawRank) {
  try {
    if (!rawRank || typeof rawRank !== 'string') return '';
    const s = String(rawRank).toLowerCase();
    const base = s.replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

    const tests = [
      { re: /\b(lieutenant\s+general|lt\s*gen|ltg|lt-gen)\b/, file: 'images/Ranks/Lieutenant_General.png' },
      { re: /\b(major\s+general|maj\s*gen|maj-gen)\b/, file: 'images/Ranks/Major_General.png' },
      { re: /\b(brigadier\s+general|brig\s*gen|brig-gen|brigadier)\b/, file: 'images/Ranks/Brigadier_General.png' },
      { re: /\b(lieutenant\s*colonel|lt\s*col|ltcol|lieutenant\s*col)\b/, file: 'images/Ranks/Lieutenant_colonel.png' },
      { re: /\b(second\s+lieutenant|2\s*lt|2lt|second\s*lt)\b/, file: 'images/Ranks/Second_Lieutenant.png' },
      { re: /\b(honorary\s+captain|hon\s*capt|h\/capt|h-?capt)\b/, file: 'images/Ranks/Honorary_Captain.png' },
      { re: /\b(honorary\s+lieutenant|hon\s*lt|h\/lt|h-?lt)\b/, file: 'images/Ranks/Honorary_Lieutenant.png' },
      { re: /\b(general|gen)\b/, file: 'images/Ranks/General.png' },
      { re: /\b(colonel|col)\b/, file: 'images/Ranks/Colonel.png' },
      { re: /\b(captain|capt)\b/, file: 'images/Ranks/Captain.png' },
      { re: /\b(lieutenant|lt)\b/, file: 'images/Ranks/Lieutenant.png' },
      { re: /\b(major|maj)\b/, file: 'images/Ranks/Major.png' },
      { re: /\b(master\s*warrant\s*officer|mwo)\b/, file: 'images/Ranks/Master_Warrant_Officer.png' },
      { re: /\b(senior\s*warrant\s*officer|swo)\b/, file: 'images/Ranks/Senior_Warrant_Officer.png' },
      { re: /\b(warrant\s*officer|wo)\b/, file: 'images/Ranks/Warrant_Officer.png' },
      { re: /\b(sergeant|sgt)\b/, file: 'images/Ranks/Sergeant.png' },
      { re: /\b(corporal|cpl)\b/, file: 'images/Ranks/Corporal.png' },
      { re: /\b(lance\s*corporal|l\/?cpl|lance\s*cpl|lcpl)\b/, file: 'images/Ranks/lancecorporal.png' },
      { re: /\b(sainik|soldier|pvt|private|snk)\b/, file: 'images/Ranks/Sainik.png' },
    ];

    for (const t of tests) {
      if (t.re.test(base)) return t.file;
    }
  } catch (_) {}
  return '';
}

function openProfileOverlay(n) {
  if (!window.location.pathname.endsWith('profile.html')) {
    try { sessionStorage.setItem('profile_return_url', window.location.href); } catch (_) {}
    try { sessionStorage.setItem('profile_node_' + n.ID, JSON.stringify(n)); } catch (_) {}
    window.location.href = 'profile.html?id=' + encodeURIComponent(n.ID);
    return;
  }
  document.title = `Profile - ${n.Name || ''}`;
  currentOverlayNode = n;
  const photoEl = document.getElementById('ovPhoto');
  photoEl.onerror = () => { photoEl.src = 'images/default.png'; };

  const overlay = document.getElementById('overlay');
  if (overlay) overlay.classList.add('active');

  if (n.Photo) {
    const baseUrl = n.Photo.split('?')[0];
    const version = photoVersions.get(baseUrl);
    photoEl.src = version ? `${baseUrl}?v=${version}` : baseUrl;
    revalidatePhotoVersion(baseUrl, photoEl).catch(() => {});
  } else {
    photoEl.src = 'images/default.png';
  }

  document.getElementById('ovName').textContent = n["Name"] || '';
  document.getElementById('ovRank').textContent = n["Rank"] || '';
  document.getElementById('ovAppt').textContent = n["Appt"] || '';

  if (typeof window.fitMobileProfileHeaderWidth === 'function') {
    requestAnimationFrame(() => window.fitMobileProfileHeaderWidth());
    setTimeout(() => window.fitMobileProfileHeaderWidth(), 120);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => window.fitMobileProfileHeaderWidth()).catch(() => {});
    }
  }

  try {
    const badgeEl = document.getElementById('ovRankBadge');
    if (badgeEl) {
      const src = getRankBadgeSrc(n["Rank"] || '');
      if (src) {
        badgeEl.onload = () => {
          if (typeof window.fitMobileProfileHeaderWidth === 'function') {
            window.fitMobileProfileHeaderWidth();
          }
        };
        badgeEl.src = src;
        badgeEl.style.display = 'inline-block';
      } else {
        badgeEl.style.display = 'none';
        badgeEl.removeAttribute('src');
      }
    }
  } catch (_) {}

  const iconEl = document.getElementById('ovApptIcon');
  iconEl.innerHTML = '';

  const rankText = (n.Rank || '').toLowerCase();
  const appt = (n.Appt || '').toLowerCase();
  const qual = (n.Qual || '').toLowerCase();

  const hasText = (...searchTexts) => {
    const allFields = [rankText, appt, qual];
    return searchTexts.some(text => {
      const pattern = new RegExp(`(^|\\W)${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\W|$)`, 'i');
      return allFields.some(field => pattern.test(field));
    });
  };

  let iconPath = '';
  let iconSize = 40;
  if (hasText('apc dvr', 'apc driver')) {
    iconPath = 'images/apc.png';
  } else if (hasText('dvr', 'driver')) {
    iconPath = 'images/dvr.png';
  } else if (hasText('tbv', 'tav')) {
    iconPath = 'images/tbv icon.png';
  } else if (hasText('ck', 'cook')) {
    iconPath = 'images/ck.png';
  }

  if (iconPath) {
    const icon = document.createElement('img');
    icon.src = iconPath;
    icon.style.height = `${iconSize}px`;
    icon.style.marginLeft = '10px';
    icon.style.verticalAlign = 'middle';
    icon.style.filter = 'drop-shadow(0 0 4px rgba(0, 247, 255, 0.7))';
    iconEl.appendChild(icon);
  }

  const labelMap = {
    'Date of Birth': 'Age',
    'Joined Army': 'Svc Length',
    'Retd Dt': 'Svc Left'
  };

  document.querySelectorAll('.detail-box').forEach(box => {
    const key = box.dataset.key;
    const valueEl = box.querySelector('.detail-value');
    const inputEl = box.querySelector('.detail-input');
    const labelEl = box.querySelector('.detail-label');

    let displayValue = n[key] || '';
    if (key === 'Date of Birth') {
      displayValue = formatDateForView(displayValue, 'birth');
    } else if (key === 'Joined Army') {
      displayValue = formatDateForView(displayValue, 'joined');
    } else if (key === 'Retd Dt') {
      displayValue = formatDateForView(displayValue, 'retirement');
    }

    if (valueEl) valueEl.textContent = displayValue;
    if (inputEl) {
      if (key === "RelationType" && inputEl.tagName === 'SELECT') {
        inputEl.value = n[key] || 'undercommand';
      } else {
        inputEl.value = n[key] || '';
      }
    }
    if (labelEl && labelMap[key]) {
      labelEl.textContent = labelMap[key];
    }
  });

  try {
    initAllCustomDateInputs();
    ['Date of Birth', 'Joined Army', 'Retd Dt'].forEach(key => {
      const box = document.querySelector(`.detail-box[data-key="${key}"]`);
      if (box) {
        const dateContainer = box.querySelector('.custom-date-container');
        if (dateContainer) {
          dateContainer.style.display = 'none';
          if (typeof dateContainer._syncFromRaw === 'function') {
            dateContainer._syncFromRaw(n[key] || '');
          }
        }
      }
    });
  } catch (_) {}

  resetAutocompleteBindings();
  try { setupDistrictAutocomplete(); } catch (_) {}
  try { setupHouseAutocomplete(); } catch (_) {}
  try { setupCourseAutocomplete(); } catch (_) {}
  try { setupCadreAutocomplete(); } catch (_) {}
  try { setupArmsAutocomplete(); } catch (_) {}
  try { setupRankAutocomplete(); } catch (_) {}
  try { setupBloodGpAutocomplete(); } catch (_) {}
  try { setupMaritalStatusAutocomplete(); } catch (_) {}
  try { setupGenderAutocomplete(); } catch (_) {}

  if (overlay) {
    overlay.classList.remove('showing-leave-history', 'showing-trg-view');
    overlay.classList.add('active');
  }
  try { loadProfileLastLeave(n); } catch (_) {}
}
window.openOverlay = openProfileOverlay;

const _lhState = {
  ownerId: '',
  personLabel: '',
  records: [],
  yearFilter: 'all',
  typeFilter: 'all',
  bound: false
};

const _LH_LEAVE_TYPE_COLORS = {
  'P Lve': '#1f7a4c',
  'C Lve': '#2e9b6b',
  'Weekend': '#65a30d',
  'R Lve': '#48b878',
  'Joining Lve': '#196e63'
};

function _lhEscape(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function _lhParseIso(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').trim());
  if (!m) return null;
  return new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10));
}

function _lhFormatIso(iso) {
  const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').trim());
  if (!m) return String(iso || '');
  const mo = parseInt(m[2], 10) - 1;
  const dy = parseInt(m[3], 10);
  if (mo < 0 || mo > 11 || isNaN(dy)) return String(iso || '');
  return `${dy} ${MONTHS_SHORT[mo]} ${m[1]}`;
}

function _lhGetTypeLabel(ev) {
  return String((ev && (ev.leave_type || ev.title)) || 'Leave').trim() || 'Leave';
}

function _lhDaysInclusive(startIso, endIso) {
  const s = _lhParseIso(startIso);
  const e = _lhParseIso(endIso || startIso);
  if (!s || !e) return 0;
  const ms = Date.UTC(e.getFullYear(), e.getMonth(), e.getDate()) - Date.UTC(s.getFullYear(), s.getMonth(), s.getDate());
  return ms >= 0 ? Math.floor(ms / 86400000) + 1 : 0;
}

function _lhSplitDaysByYear(startIso, endIso) {
  const s = _lhParseIso(startIso);
  const e = _lhParseIso(endIso || startIso);
  const map = {};
  if (!s || !e || e < s) return map;
  const sy = s.getFullYear();
  const ey = e.getFullYear();
  for (let y = sy; y <= ey; y++) {
    const segStart = y === sy ? s : new Date(y, 0, 1);
    const segEnd = y === ey ? e : new Date(y, 11, 31);
    const ms = Date.UTC(segEnd.getFullYear(), segEnd.getMonth(), segEnd.getDate()) - Date.UTC(segStart.getFullYear(), segStart.getMonth(), segStart.getDate());
    if (ms >= 0) map[String(y)] = Math.floor(ms / 86400000) + 1;
  }
  return map;
}

function _lhTodayIso() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function _lhDaysForFilter(ev, yearFilter) {
  if (!yearFilter || yearFilter === 'all') {
    return _lhDaysInclusive(ev.start_date, ev.end_date || ev.start_date);
  }
  const byYear = _lhSplitDaysByYear(ev.start_date, ev.end_date || ev.start_date);
  return byYear[String(yearFilter)] || 0;
}

function bindLeaveHistoryEvents() {
  if (_lhState.bound) return;
  _lhState.bound = true;

  const openTrigger = (e) => {
    if (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
    if (e.type === 'keydown') e.preventDefault();
    openLeaveHistoryView();
  };

  ['profileLeaveBox', 'profileLeaveDaysPassedBox'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('click', openTrigger);
    el.addEventListener('keydown', openTrigger);
  });

  const backBtn = document.getElementById('lhBackBtn');
  if (backBtn) backBtn.addEventListener('click', closeLeaveHistoryView);

  const yearSel = document.getElementById('lhYearFilter');
  if (yearSel) {
    yearSel.addEventListener('change', () => {
      _lhState.yearFilter = yearSel.value || 'all';
      renderLeaveHistoryView();
    });
  }

  const typeSel = document.getElementById('lhTypeFilter');
  if (typeSel) {
    typeSel.addEventListener('change', () => {
      _lhState.typeFilter = typeSel.value || 'all';
      renderLeaveHistoryView();
    });
  }

  const clearBtn = document.getElementById('lhClearFiltersBtn');
  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      _lhState.yearFilter = 'all';
      _lhState.typeFilter = 'all';
      renderLeaveHistoryView();
    });
  }

  const yearSummary = document.getElementById('lhYearSummary');
  if (yearSummary) {
    yearSummary.addEventListener('click', (e) => {
      const item = e.target.closest('[data-lh-year]');
      if (!item) return;
      const yr = item.getAttribute('data-lh-year');
      _lhState.yearFilter = (_lhState.yearFilter === yr) ? 'all' : yr;
      renderLeaveHistoryView();
    });
  }

  const catSummary = document.getElementById('lhCategorySummary');
  if (catSummary) {
    catSummary.addEventListener('click', (e) => {
      const item = e.target.closest('[data-lh-type]');
      if (!item) return;
      const tp = item.getAttribute('data-lh-type');
      _lhState.typeFilter = (_lhState.typeFilter === tp) ? 'all' : tp;
      renderLeaveHistoryView();
    });
  }

  const addBtn = document.getElementById('lhAddLeaveBtn');
  if (addBtn) addBtn.addEventListener('click', () => openLeaveEditModal(null));

  const onRecordClick = (e) => {
    const row = e.target.closest('[data-lh-rec-id]');
    if (!row) return;
    const id = row.getAttribute('data-lh-rec-id');
    const ev = _lhState.records.find(r => r && r.id === id);
    if (ev) openLeaveEditModal(ev);
  };
  const recList = document.getElementById('lhRecordsList');
  if (recList) recList.addEventListener('click', onRecordClick);
  const upList = document.getElementById('lhUpcomingList');
  if (upList) upList.addEventListener('click', onRecordClick);

  const editModal = document.getElementById('lhEditModal');
  if (editModal) {
    editModal.addEventListener('click', (e) => {
      if (e.target === editModal) closeLeaveEditModal();
    });
  }
  const closeBtn = document.getElementById('lhEditCloseBtn');
  if (closeBtn) closeBtn.addEventListener('click', closeLeaveEditModal);
  const cancelBtn = document.getElementById('lhEditCancelBtn');
  if (cancelBtn) cancelBtn.addEventListener('click', closeLeaveEditModal);
  const editForm = document.getElementById('lhEditForm');
  if (editForm) editForm.addEventListener('submit', saveLeaveFromModal);
  const delBtn = document.getElementById('lhEditDeleteBtn');
  if (delBtn) delBtn.addEventListener('click', deleteLeaveFromModal);
}

function openLeaveEditModal(record) {
  const modal = document.getElementById('lhEditModal');
  const titleEl = document.getElementById('lhEditModalTitle');
  const idEl = document.getElementById('lhEditId');
  const typeEl = document.getElementById('lhEditType');
  const nameEl = document.getElementById('lhEditTitle');
  const startEl = document.getElementById('lhEditStart');
  const endEl = document.getElementById('lhEditEnd');
  const notesEl = document.getElementById('lhEditNotes');
  const delBtn = document.getElementById('lhEditDeleteBtn');
  if (!modal) return;

  const isEdit = !!(record && record.id);
  const todayIso = _lhTodayIso();
  const isoToDmy = (iso) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').trim());
    return m ? `${m[3]}-${m[2]}-${m[1]}` : String(iso || '');
  };

  if (titleEl) titleEl.textContent = isEdit ? 'Edit Leave' : 'Add Leave';
  if (idEl) idEl.value = isEdit ? record.id : '';
  if (typeEl) typeEl.value = (isEdit && record.leave_type) ? record.leave_type : 'P Lve';
  if (nameEl) nameEl.value = isEdit ? (record.title || '') : '';
  const startRaw = isoToDmy(isEdit ? (record.start_date || todayIso) : todayIso);
  const endRaw = isoToDmy(isEdit ? (record.end_date || record.start_date || todayIso) : todayIso);
  if (startEl) startEl.value = startRaw;
  if (endEl) endEl.value = endRaw;
  if (notesEl) notesEl.value = isEdit ? (record.notes || '') : '';
  if (delBtn) delBtn.style.display = isEdit ? 'inline-flex' : 'none';

  [['lhStartDateBox', startRaw], ['lhEndDateBox', endRaw]].forEach(([boxId, raw]) => {
    const box = document.getElementById(boxId);
    if (!box) return;
    if (typeof initDateInputField === 'function') initDateInputField(box);
    const cont = box.querySelector('.custom-date-container');
    if (cont) {
      cont.style.display = 'flex';
      if (typeof cont._syncFromRaw === 'function') cont._syncFromRaw(raw);
    }
  });

  modal.style.display = 'flex';
  modal.setAttribute('aria-hidden', 'false');
  setTimeout(() => { if (nameEl) nameEl.focus(); }, 30);
}

function closeLeaveEditModal() {
  const modal = document.getElementById('lhEditModal');
  if (!modal) return;
  modal.style.display = 'none';
  modal.setAttribute('aria-hidden', 'true');
}

async function _lhRefreshAfterChange() {
  const node = (typeof currentOverlayNode !== 'undefined' && currentOverlayNode) ? currentOverlayNode : null;
  if (node) {
    await loadProfileLastLeave(node);
  }
  renderLeaveHistoryView();
}

async function saveLeaveFromModal(e) {
  e.preventDefault();
  if (!_lhState.ownerId) return;
  const idVal = (document.getElementById('lhEditId').value || '').trim();
  const leaveType = document.getElementById('lhEditType').value || 'P Lve';
  const toIso = (val) => {
    const s = String(val || '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(s);
    if (m) return `${m[3]}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
    return '';
  };
  const startDate = toIso(document.getElementById('lhEditStart').value);
  let endDate = toIso(document.getElementById('lhEditEnd').value) || startDate;
  if (!startDate) {
    alert('Please select a valid start date.');
    return;
  }
  if (endDate < startDate) endDate = startDate;
  const titleVal = (document.getElementById('lhEditTitle').value || '').trim() || leaveType;
  const notesVal = (document.getElementById('lhEditNotes').value || '').trim();

  const existing = idVal ? _lhState.records.find(r => r && r.id === idVal) : null;
  const commitment = {
    id: idVal,
    title: titleVal,
    category: 'leave',
    leave_type: leaveType,
    color: _LH_LEAVE_TYPE_COLORS[leaveType] || (existing && existing.color) || '#2e9b6b',
    all_day: true,
    start_date: startDate,
    end_date: endDate,
    start_time: '',
    end_time: '',
    location: (existing && existing.location) || '',
    notes: notesVal
  };

  const saveBtn = document.getElementById('lhEditSaveBtn');
  if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Saving...'; }
  try {
    const res = await fetch('save_data.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({
        action: 'save_commitment',
        scope: 'profile',
        owner_id: _lhState.ownerId,
        commitment
      })
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json || json.success !== true) {
      throw new Error((json && json.message) || 'Failed to save leave');
    }
    closeLeaveEditModal();
    await _lhRefreshAfterChange();
    if (typeof showNotification === 'function') showNotification(idVal ? 'Leave updated' : 'Leave added');
  } catch (err) {
    alert((err && err.message) || 'Failed to save leave record.');
  } finally {
    if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = 'Save'; }
  }
}

async function deleteLeaveFromModal() {
  const idVal = (document.getElementById('lhEditId').value || '').trim();
  if (!idVal || !_lhState.ownerId) return;
  if (!confirm('Delete this leave record? It will also be removed from the calendar.')) return;

  const delBtn = document.getElementById('lhEditDeleteBtn');
  if (delBtn) { delBtn.disabled = true; delBtn.textContent = 'Deleting...'; }
  try {
    const res = await fetch('save_data.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({
        action: 'delete_commitment',
        scope: 'profile',
        owner_id: _lhState.ownerId,
        id: idVal
      })
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json || json.success !== true) {
      throw new Error((json && json.message) || 'Failed to delete leave');
    }
    closeLeaveEditModal();
    await _lhRefreshAfterChange();
    if (typeof showNotification === 'function') showNotification('Leave deleted');
  } catch (err) {
    alert((err && err.message) || 'Failed to delete leave record.');
  } finally {
    if (delBtn) { delBtn.disabled = false; delBtn.textContent = 'Delete'; }
  }
}

function openLeaveHistoryView() {
  bindLeaveHistoryEvents();
  const overlay = document.getElementById('overlay');
  if (!overlay) return;
  _lhState.yearFilter = 'all';
  _lhState.typeFilter = 'all';

  const node = (typeof currentOverlayNode !== 'undefined' && currentOverlayNode) ? currentOverlayNode : null;
  if (node) {
    const label = [node.Rank, node.Name].filter(Boolean).join(' ').trim();
    const idTxt = String(node['Army No'] || node.ID || '').trim();
    _lhState.personLabel = [label, idTxt].filter(Boolean).join(' · ');
  }

  overlay.classList.add('showing-leave-history');
  try { overlay.scrollTop = 0; } catch (_) {}
  renderLeaveHistoryView();
}

function closeLeaveHistoryView() {
  const overlay = document.getElementById('overlay');
  if (overlay) {
    overlay.classList.remove('showing-leave-history', 'showing-trg-view');
    try { overlay.scrollTop = 0; } catch (_) {}
  }
}

/* ---------------- Course & Cadre Details Views (separate in-page views) ---------------- */
const _trgState = {
  ownerId: '',
  mode: 'course', // 'course' | 'cadre'
  personLabel: '',
  courses: [],
  cadres: [],
  bound: false
};

function bindTrgViewEvents() {
  if (_trgState.bound) return;
  _trgState.bound = true;

  const isEditing = () => {
    const saveBtn = document.getElementById('savePersonBtn');
    return saveBtn && saveBtn.style.display !== 'none';
  };

  const courseBox = document.getElementById('profileCourseBox');
  if (courseBox) {
    const openCourse = (e) => {
      if (isEditing()) return;
      if (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
      if (e.type === 'keydown') e.preventDefault();
      openTrgView('course');
    };
    courseBox.addEventListener('click', openCourse);
    courseBox.addEventListener('keydown', openCourse);
  }

  const cadreBox = document.getElementById('profileCadreBox');
  if (cadreBox) {
    const openCadre = (e) => {
      if (isEditing()) return;
      if (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
      if (e.type === 'keydown') e.preventDefault();
      openTrgView('cadre');
    };
    cadreBox.addEventListener('click', openCadre);
    cadreBox.addEventListener('keydown', openCadre);
  }

  const backBtn = document.getElementById('trgBackBtn');
  if (backBtn) backBtn.addEventListener('click', closeTrgView);

  const addBtn = document.getElementById('trgAddBtn');
  if (addBtn) addBtn.addEventListener('click', () => openTrgEditModal(null));

  const trgView = document.getElementById('profileTrgView');
  if (trgView) {
    trgView.addEventListener('click', (e) => {
      const row = e.target.closest('[data-trg-rec-id]');
      if (!row) return;
      const id = row.getAttribute('data-trg-rec-id');
      if (id) {
        const items = _trgState.mode === 'cadre' ? _trgState.cadres : _trgState.courses;
        const rec = items.find(r => r && r.id === id);
        if (rec) openTrgEditModal(rec);
        return;
      }
      const title = row.getAttribute('data-trg-title');
      if (title) openTrgEditModal({ title });
    });
  }

  const modal = document.getElementById('trgEditModal');
  if (modal) {
    if (modal.parentElement !== document.body) {
      document.body.appendChild(modal);
    }
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeTrgEditModal();
    });
  }
  const closeBtn = document.getElementById('trgEditCloseBtn');
  if (closeBtn) closeBtn.addEventListener('click', closeTrgEditModal);
  const cancelBtn = document.getElementById('trgEditCancelBtn');
  if (cancelBtn) cancelBtn.addEventListener('click', closeTrgEditModal);
  const form = document.getElementById('trgEditForm');
  if (form) form.addEventListener('submit', saveTrgFromModal);
  const delBtn = document.getElementById('trgEditDeleteBtn');
  if (delBtn) delBtn.addEventListener('click', deleteTrgFromModal);
}

function openTrgView(mode) {
  bindTrgViewEvents();
  const overlay = document.getElementById('overlay');
  if (!overlay) return;
  _trgState.mode = mode === 'cadre' ? 'cadre' : 'course';

  const node = (typeof currentOverlayNode !== 'undefined' && currentOverlayNode) ? currentOverlayNode : null;
  if (node) {
    const label = [node.Rank, node.Name].filter(Boolean).join(' ').trim();
    const idTxt = String(node['Army No'] || node.ID || '').trim();
    _trgState.personLabel = [label, idTxt].filter(Boolean).join(' · ');
    _trgState.ownerId = idTxt || _trgState.ownerId;
  }

  overlay.classList.remove('showing-leave-history');
  overlay.classList.add('showing-trg-view');
  try { overlay.scrollTop = 0; } catch (_) {}
  renderTrgView();
}

function closeTrgView() {
  const overlay = document.getElementById('overlay');
  if (overlay) {
    overlay.classList.remove('showing-trg-view');
    try { overlay.scrollTop = 0; } catch (_) {}
  }
}

function _parseTrgNames(raw) {
  return String(raw || '')
    .split(/[,;\n]+/)
    .map(s => s.trim())
    .filter(Boolean);
}

function _mergeTrgWithProfile(commitmentItems, profileRaw) {
  const real = Array.isArray(commitmentItems) ? commitmentItems.slice() : [];
  const seen = new Set(real.map(ev => String((ev && ev.title) || '').trim().toLowerCase()).filter(Boolean));
  const fromProfile = [];
  _parseTrgNames(profileRaw).forEach(name => {
    const key = name.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      fromProfile.push({
        id: '',
        title: name,
        isProfileOnly: true,
        start_date: '',
        end_date: '',
        result: '',
        position: '',
        notes: ''
      });
    }
  });
  return [...real, ...fromProfile];
}

function renderTrgView() {
  const isCadre = _trgState.mode === 'cadre';
  const labelCap = isCadre ? 'Cadre' : 'Course';
  const node = (typeof currentOverlayNode !== 'undefined' && currentOverlayNode) ? currentOverlayNode : null;
  const profileRaw = node ? (isCadre ? (node.Cadre || '') : (node.Course || '')) : '';
  const items = _mergeTrgWithProfile(isCadre ? _trgState.cadres : _trgState.courses, profileRaw);

  const titleEl = document.getElementById('trgViewTitle');
  const subEl = document.getElementById('trgPersonSubtitle');
  const countBadge = document.getElementById('trgCountBadge');
  const addLabel = document.getElementById('trgAddBtnLabel');
  const recTitle = document.getElementById('trgRecordsTitle');
  const recCount = document.getElementById('trgRecordsCount');
  const listEl = document.getElementById('trgRecordsList');
  const ongoingCard = document.getElementById('trgOngoingCard');
  const ongoingTitle = document.getElementById('trgOngoingTitle');
  const ongoingCount = document.getElementById('trgOngoingCount');
  const ongoingList = document.getElementById('trgOngoingList');
  const upcomingCard = document.getElementById('trgUpcomingCard');
  const upcomingTitle = document.getElementById('trgUpcomingTitle');
  const upcomingCount = document.getElementById('trgUpcomingCount');
  const upcomingList = document.getElementById('trgUpcomingList');

  const todayIso = _lhTodayIso();
  const ongoingItems = [];
  const upcomingItems = [];
  const recordItems = [];
  items.forEach(ev => {
    const endIso = ev.end_date || ev.start_date;
    if (ev.start_date && ev.start_date > todayIso) {
      upcomingItems.push(ev);
    } else if (ev.start_date && ev.start_date <= todayIso && endIso >= todayIso) {
      ongoingItems.push(ev);
    } else {
      recordItems.push(ev);
    }
  });

  if (titleEl) titleEl.textContent = `${labelCap} Details`;
  if (subEl) subEl.textContent = _trgState.personLabel || '';
  if (addLabel) addLabel.textContent = `+ Add ${labelCap}`;
  if (recTitle) recTitle.textContent = `${labelCap} Records`;
  if (ongoingTitle) ongoingTitle.textContent = `Ongoing ${labelCap}`;
  if (upcomingTitle) upcomingTitle.textContent = `Upcoming ${labelCap}`;

  const totalCountTxt = `${items.length} ${items.length === 1 ? 'record' : 'records'}`;
  const recCountTxt = `${recordItems.length} ${recordItems.length === 1 ? 'record' : 'records'}`;
  if (countBadge) countBadge.textContent = totalCountTxt;
  if (recCount) recCount.textContent = recCountTxt;

  const formatWeeks = (start, end) => {
    const days = _lhDaysInclusive(start, end);
    if (days < 7) return `${days} ${days === 1 ? 'day' : 'days'}`;
    const weeks = Math.round(days / 7);
    return `${weeks} ${weeks === 1 ? 'week' : 'weeks'}`;
  };

  const buildRow = (ev, statusCls, statusOverride) => {
    const endIso = ev.end_date || ev.start_date;
    const sFmt = ev.start_date ? _lhFormatIso(ev.start_date) : '';
    const eFmt = endIso ? _lhFormatIso(endIso) : '';
    const dateTxt = (sFmt && eFmt && endIso !== ev.start_date) ? `${sFmt} - ${eFmt}` : (sFmt || eFmt || '');
    const resTxt = String(ev.result || '').trim();
    const posTxt = String(ev.position || '').trim();
    const locTxt = String(ev.location || '').trim();
    const notesTxt = String(ev.notes || '').trim();
    const subParts = ev.isProfileOnly
      ? 'From profile · Click to add details'
      : [dateTxt, locTxt, notesTxt].filter(Boolean).join(' · ');
    const statusTxt = statusOverride || (ev.isProfileOnly
      ? 'Add details'
      : (ev.start_date && ev.end_date ? formatWeeks(ev.start_date, ev.end_date) : 'Edit'));
    const titleAttr = ev.isProfileOnly
      ? `Click to add dates/details for ${labelCap.toLowerCase()}`
      : `Click to edit ${labelCap.toLowerCase()}`;

    return `<div class="lh-record-row trg-record-row" data-trg-rec-id="${_lhEscape(ev.id || '')}" data-trg-title="${_lhEscape(ev.title || '')}" data-lh-rec-id="${_lhEscape(ev.id || '')}" title="${_lhEscape(titleAttr)}">
      <div>
        <div class="lh-rec-date">${_lhEscape(ev.title || labelCap)}</div>
        ${subParts ? `<div class="lh-rec-title">${_lhEscape(subParts)}</div>` : ''}
      </div>
      ${resTxt ? `<span class="trg-badge result">Result: ${_lhEscape(resTxt)}</span>` : '<span></span>'}
      ${posTxt ? `<span class="trg-badge position">Pos: ${_lhEscape(posTxt)}</span>` : '<span></span>'}
      <span class="lh-rec-status ${statusCls}">${statusTxt}</span>
    </div>`;
  };

  if (ongoingCard && ongoingList) {
    if (!ongoingItems.length) {
      ongoingCard.style.display = 'none';
      ongoingList.innerHTML = '';
    } else {
      ongoingCard.style.display = 'flex';
      if (ongoingCount) ongoingCount.textContent = `${ongoingItems.length} ${ongoingItems.length === 1 ? 'record' : 'records'}`;
      ongoingList.innerHTML = ongoingItems.map(ev => buildRow(ev, 'is-ongoing', 'Ongoing')).join('');
    }
  }

  if (upcomingCard && upcomingList) {
    if (!upcomingItems.length) {
      upcomingCard.style.display = 'none';
      upcomingList.innerHTML = '';
    } else {
      upcomingCard.style.display = 'flex';
      if (upcomingCount) upcomingCount.textContent = `${upcomingItems.length} ${upcomingItems.length === 1 ? 'record' : 'records'}`;
      upcomingList.innerHTML = upcomingItems.map(ev => buildRow(ev, 'is-planned', 'Upcoming')).join('');
    }
  }

  if (!listEl) return;
  if (!recordItems.length) {
    listEl.innerHTML = `<div class="lh-empty">No ${labelCap.toLowerCase()} records yet. Click "+ Add ${labelCap}" to add one.</div>`;
    return;
  }

  listEl.innerHTML = recordItems.map(ev => buildRow(ev, 'is-completed', '')).join('');
}

function setupTrgTitleAutocomplete() {
  try {
    const input = document.getElementById('trgEditTitle');
    if (!input) return;
    const box = input.parentElement;
    if (!box) return;
    if (!box.style.position) box.style.position = 'relative';

    let list = box.querySelector('.autocomplete-list');
    if (!list) {
      list = document.createElement('div');
      list.className = 'autocomplete-list';
      list.style.display = 'none';
      box.appendChild(list);
    }

    if (input.dataset.acBound === '1') return;

    let activeIndex = -1;
    const render = (items) => {
      list.innerHTML = '';
      items.forEach(name => {
        const item = document.createElement('div');
        item.className = 'autocomplete-item';
        item.textContent = name;
        const commit = (e) => {
          e.preventDefault();
          input.value = name;
          hideList(list);
        };
        item.addEventListener('mousedown', commit);
        item.addEventListener('click', commit);
        let tMoved = false;
        item.addEventListener('touchstart', () => { tMoved = false; }, { passive: true });
        item.addEventListener('touchmove', () => { tMoved = true; }, { passive: true });
        item.addEventListener('touchend', (e) => { if (!tMoved) commit(e); }, { passive: false });
        list.appendChild(item);
      });
      activeIndex = -1;
      if (items.length) showList(list); else hideList(list);
    };

    const openWithFilter = () => {
      const isCadre = _trgState.mode === 'cadre';
      const all = isCadre ? getUniqueCadres() : getUniqueCourses();
      const q = (input.value || '').trim().toLowerCase();
      const filtered = all.filter(c => q ? c.toLowerCase().includes(q) : true);
      render(filtered);
    };

    const moveActive = (delta) => {
      const items = Array.from(list.querySelectorAll('.autocomplete-item'));
      if (!items.length) return;
      activeIndex = (activeIndex + delta + items.length) % items.length;
      items.forEach((el, i) => el.classList.toggle('active', i === activeIndex));
      const el = items[activeIndex];
      if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
    };

    input.addEventListener('focus', openWithFilter);
    input.addEventListener('click', openWithFilter);
    input.addEventListener('input', openWithFilter);
    input.addEventListener('keydown', (e) => {
      if (list.style.display !== 'block') return;
      if (e.key === 'ArrowDown') { e.preventDefault(); moveActive(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); moveActive(-1); }
      else if (e.key === 'Enter') {
        const items = Array.from(list.querySelectorAll('.autocomplete-item'));
        if (activeIndex >= 0 && items[activeIndex]) {
          items[activeIndex].dispatchEvent(new MouseEvent('click', { bubbles: true }));
          e.preventDefault();
        }
      } else if (e.key === 'Escape') {
        hideList(list);
      }
    });
    input.addEventListener('blur', () => {
      setTimeout(() => { hideList(list); }, 120);
    });
    input.dataset.acBound = '1';
  } catch (_) {}
}

function openTrgEditModal(record) {
  const modal = document.getElementById('trgEditModal');
  if (!modal) return;
  const isCadre = _trgState.mode === 'cadre';
  const labelCap = isCadre ? 'Cadre' : 'Course';
  const isEdit = !!(record && record.id);
  const todayIso = _lhTodayIso();
  const isoToDmy = (iso) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').trim());
    return m ? `${m[3]}-${m[2]}-${m[1]}` : String(iso || '');
  };

  document.getElementById('trgEditModalTitle').textContent = isEdit ? `Edit ${labelCap}` : `Add ${labelCap}`;
  document.getElementById('trgEditTitleLabel').textContent = `${labelCap} Name`;
  const titleInp = document.getElementById('trgEditTitle');
  titleInp.placeholder = isCadre ? 'e.g. RL GF Cadre' : 'e.g. JCSC-70';
  document.getElementById('trgEditId').value = isEdit ? record.id : '';
  titleInp.value = record ? (record.title || '') : '';
  document.getElementById('trgEditResult').value = isEdit ? (record.result || '') : '';
  document.getElementById('trgEditPosition').value = isEdit ? (record.position || '') : '';
  const locInp = document.getElementById('trgEditLocation');
  if (locInp) locInp.value = isEdit ? (record.location || '') : '';
  document.getElementById('trgEditNotes').value = isEdit ? (record.notes || '') : '';
  document.getElementById('trgEditDeleteBtn').style.display = isEdit ? 'inline-flex' : 'none';

  const startRaw = isoToDmy(isEdit ? (record.start_date || todayIso) : todayIso);
  const endRaw = isoToDmy(isEdit ? (record.end_date || record.start_date || todayIso) : todayIso);
  document.getElementById('trgEditStart').value = startRaw;
  document.getElementById('trgEditEnd').value = endRaw;

  [['trgStartDateBox', startRaw], ['trgEndDateBox', endRaw]].forEach(([boxId, raw]) => {
    const box = document.getElementById(boxId);
    if (!box) return;
    if (typeof initDateInputField === 'function') initDateInputField(box);
    const cont = box.querySelector('.custom-date-container');
    if (cont) {
      cont.style.display = 'flex';
      if (typeof cont._syncFromRaw === 'function') cont._syncFromRaw(raw);
    }
  });

  setupTrgTitleAutocomplete();
  if (modal.parentElement !== document.body) {
    document.body.appendChild(modal);
  }
  modal.style.display = 'flex';
  modal.setAttribute('aria-hidden', 'false');
}

function closeTrgEditModal() {
  const modal = document.getElementById('trgEditModal');
  if (!modal) return;
  const list = modal.querySelector('.autocomplete-list');
  if (list) hideList(list);
  modal.style.display = 'none';
  modal.setAttribute('aria-hidden', 'true');
}

async function saveTrgFromModal(e) {
  e.preventDefault();
  if (!_trgState.ownerId) return;
  const isCadre = _trgState.mode === 'cadre';
  const cat = isCadre ? 'cadre' : 'course';
  const labelCap = isCadre ? 'Cadre' : 'Course';

  const toIso = (val) => {
    const s = String(val || '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(s);
    if (m) return `${m[3]}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
    return '';
  };

  const idVal = (document.getElementById('trgEditId').value || '').trim();
  const titleVal = (document.getElementById('trgEditTitle').value || '').trim();
  const startDate = toIso(document.getElementById('trgEditStart').value);
  let endDate = toIso(document.getElementById('trgEditEnd').value) || startDate;
  if (!titleVal) { alert(`Please enter a ${labelCap.toLowerCase()} name.`); return; }
  if (!startDate) { alert('Please select a valid start date.'); return; }
  if (endDate < startDate) endDate = startDate;

  const list = isCadre ? _trgState.cadres : _trgState.courses;
  const existing = idVal ? list.find(r => r && r.id === idVal) : null;
  const commitment = {
    id: idVal,
    title: titleVal,
    category: cat,
    leave_type: '',
    color: (existing && existing.color) || (isCadre ? '#b5563c' : '#2563eb'),
    all_day: true,
    start_date: startDate,
    end_date: endDate,
    start_time: '',
    end_time: '',
    location: (document.getElementById('trgEditLocation') ? document.getElementById('trgEditLocation').value : '').trim(),
    notes: (document.getElementById('trgEditNotes').value || '').trim(),
    result: (document.getElementById('trgEditResult').value || '').trim(),
    position: (document.getElementById('trgEditPosition').value || '').trim()
  };

  const saveBtn = document.getElementById('trgEditSaveBtn');
  if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Saving...'; }
  try {
    const res = await fetch('save_data.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({ action: 'save_commitment', scope: 'profile', owner_id: _trgState.ownerId, commitment })
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json || json.success !== true) throw new Error((json && json.message) || `Failed to save ${labelCap.toLowerCase()}`);
    closeTrgEditModal();
    const node = (typeof currentOverlayNode !== 'undefined' && currentOverlayNode) ? currentOverlayNode : null;
    if (node) await loadProfileLastLeave(node);
    renderTrgView();
    if (typeof showNotification === 'function') showNotification(idVal ? `${labelCap} updated` : `${labelCap} added`);
  } catch (err) {
    alert((err && err.message) || `Failed to save ${labelCap.toLowerCase()} record.`);
  } finally {
    if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = 'Save'; }
  }
}

async function deleteTrgFromModal() {
  const isCadre = _trgState.mode === 'cadre';
  const labelCap = isCadre ? 'Cadre' : 'Course';
  const idVal = (document.getElementById('trgEditId').value || '').trim();
  if (!idVal || !_trgState.ownerId) return;
  if (!confirm(`Delete this ${labelCap.toLowerCase()} record? It will also be removed from the calendar.`)) return;

  const delBtn = document.getElementById('trgEditDeleteBtn');
  if (delBtn) { delBtn.disabled = true; delBtn.textContent = 'Deleting...'; }
  try {
    const res = await fetch('save_data.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({ action: 'delete_commitment', scope: 'profile', owner_id: _trgState.ownerId, id: idVal })
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json || json.success !== true) throw new Error((json && json.message) || `Failed to delete ${labelCap.toLowerCase()}`);
    closeTrgEditModal();
    const node = (typeof currentOverlayNode !== 'undefined' && currentOverlayNode) ? currentOverlayNode : null;
    if (node) await loadProfileLastLeave(node);
    renderTrgView();
    if (typeof showNotification === 'function') showNotification(`${labelCap} deleted`);
  } catch (err) {
    alert((err && err.message) || `Failed to delete ${labelCap.toLowerCase()} record.`);
  } finally {
    if (delBtn) { delBtn.disabled = false; delBtn.textContent = 'Delete'; }
  }
}

function renderLeaveHistoryView() {
  const subEl = document.getElementById('lhPersonSubtitle');
  const totalBadge = document.getElementById('lhTotalBadge');
  const yearSel = document.getElementById('lhYearFilter');
  const typeSel = document.getElementById('lhTypeFilter');
  const clearBtn = document.getElementById('lhClearFiltersBtn');
  const statusEl = document.getElementById('lhFilterStatus');
  const yearSumEl = document.getElementById('lhYearSummary');
  const catSumEl = document.getElementById('lhCategorySummary');
  const catScopeEl = document.getElementById('lhCatSummaryScope');
  const recCountEl = document.getElementById('lhRecordsCount');
  const recListEl = document.getElementById('lhRecordsList');

  if (subEl) subEl.textContent = _lhState.personLabel || '';

  const rawRecords = Array.isArray(_lhState.records) ? _lhState.records : [];
  const todayIso = _lhTodayIso();
  // Exclude future planned leaves from main history, filters & summaries
  const allRecords = rawRecords.filter(ev => ev.start_date <= todayIso);
  const upcomingRecords = rawRecords
    .filter(ev => ev.start_date > todayIso)
    .sort((a, b) => a.start_date.localeCompare(b.start_date));

  // Collect all unique years & leave types across all records
  const yearsSet = new Set();
  const typesMap = new Map(); // typeLabel -> color
  allRecords.forEach(ev => {
    const byY = _lhSplitDaysByYear(ev.start_date, ev.end_date || ev.start_date);
    Object.keys(byY).forEach(y => yearsSet.add(y));
    const t = _lhGetTypeLabel(ev);
    if (!typesMap.has(t)) typesMap.set(t, ev.color || '#2e9b6b');
  });

  const sortedYears = Array.from(yearsSet).sort((a, b) => b.localeCompare(a));
  const sortedTypes = Array.from(typesMap.keys()).sort((a, b) => a.localeCompare(b));

  if (yearSel) {
    yearSel.innerHTML = `<option value="all">All Years</option>` +
      sortedYears.map(y => `<option value="${_lhEscape(y)}">${_lhEscape(y)}</option>`).join('');
    yearSel.value = sortedYears.includes(_lhState.yearFilter) ? _lhState.yearFilter : 'all';
    _lhState.yearFilter = yearSel.value;
  }

  if (typeSel) {
    typeSel.innerHTML = `<option value="all">All Types</option>` +
      sortedTypes.map(t => `<option value="${_lhEscape(t)}">${_lhEscape(t)}</option>`).join('');
    typeSel.value = sortedTypes.includes(_lhState.typeFilter) ? _lhState.typeFilter : 'all';
    _lhState.typeFilter = typeSel.value;
  }

  const activeYear = _lhState.yearFilter;
  const activeType = _lhState.typeFilter;
  if (clearBtn) {
    clearBtn.style.display = (activeYear !== 'all' || activeType !== 'all') ? 'inline-flex' : 'none';
  }

  // Year-wise summary (respects active type filter so users can inspect one type across years)
  const yearTotals = {}; // year -> { total, cats: { type: days } }
  allRecords.forEach(ev => {
    const t = _lhGetTypeLabel(ev);
    if (activeType !== 'all' && t !== activeType) return;
    const byY = _lhSplitDaysByYear(ev.start_date, ev.end_date || ev.start_date);
    Object.keys(byY).forEach(y => {
      if (!yearTotals[y]) yearTotals[y] = { total: 0, cats: {} };
      yearTotals[y].total += byY[y];
      yearTotals[y].cats[t] = (yearTotals[y].cats[t] || 0) + byY[y];
    });
  });

  const summaryYears = Object.keys(yearTotals).sort((a, b) => b.localeCompare(a));
  const maxYearDays = Math.max(1, ...summaryYears.map(y => yearTotals[y].total));
  if (yearSumEl) {
    if (!summaryYears.length) {
      yearSumEl.innerHTML = `<div class="lh-empty">No leave data</div>`;
    } else {
      yearSumEl.innerHTML = summaryYears.map(y => {
        const info = yearTotals[y];
        const pct = Math.round((info.total / maxYearDays) * 100);
        const tags = Object.keys(info.cats)
          .sort((a, b) => info.cats[b] - info.cats[a])
          .map(c => `<span class="lh-breakdown-tag">${_lhEscape(c)}: ${info.cats[c]}d</span>`)
          .join('');
        const isActive = activeYear === y ? ' is-active' : '';
        return `<div class="lh-summary-item${isActive}" data-lh-year="${_lhEscape(y)}">
          <div class="lh-summary-top">
            <span class="lh-summary-name">${_lhEscape(y)}</span>
            <span class="lh-summary-days">${info.total} ${info.total === 1 ? 'day' : 'days'}</span>
          </div>
          <div class="lh-bar-track"><div class="lh-bar-fill" style="width:${pct}%; background: linear-gradient(90deg, #00f7ff, #2e9b6b);"></div></div>
          <div class="lh-breakdown-tags">${tags}</div>
        </div>`;
      }).join('');
    }
  }

  // Category-wise summary (respects active year filter)
  if (catScopeEl) catScopeEl.textContent = activeYear === 'all' ? 'All years' : activeYear;
  const catTotals = {}; // type -> { days, count, color }
  allRecords.forEach(ev => {
    const days = _lhDaysForFilter(ev, activeYear);
    if (days <= 0) return;
    const t = _lhGetTypeLabel(ev);
    if (!catTotals[t]) catTotals[t] = { days: 0, count: 0, color: ev.color || '#2e9b6b' };
    catTotals[t].days += days;
    catTotals[t].count += 1;
  });

  const summaryCats = Object.keys(catTotals).sort((a, b) => catTotals[b].days - catTotals[a].days);
  const maxCatDays = Math.max(1, ...summaryCats.map(c => catTotals[c].days));
  if (catSumEl) {
    if (!summaryCats.length) {
      catSumEl.innerHTML = `<div class="lh-empty">No leave data</div>`;
    } else {
      catSumEl.innerHTML = summaryCats.map(c => {
        const info = catTotals[c];
        const pct = Math.round((info.days / maxCatDays) * 100);
        const isActive = activeType === c ? ' is-active' : '';
        return `<div class="lh-summary-item${isActive}" data-lh-type="${_lhEscape(c)}">
          <div class="lh-summary-top">
            <span class="lh-summary-name"><span class="lh-type-dot" style="background:${_lhEscape(info.color)};"></span>${_lhEscape(c)}</span>
            <span class="lh-summary-days">${info.days} ${info.days === 1 ? 'day' : 'days'} · ${info.count}x</span>
          </div>
          <div class="lh-bar-track"><div class="lh-bar-fill" style="width:${pct}%; background:${_lhEscape(info.color)};"></div></div>
        </div>`;
      }).join('');
    }
  }

  // Filtered records list
  const filtered = allRecords.filter(ev => {
    if (activeType !== 'all' && _lhGetTypeLabel(ev) !== activeType) return false;
    if (activeYear !== 'all' && _lhDaysForFilter(ev, activeYear) <= 0) return false;
    return true;
  });

  const totalFilteredDays = filtered.reduce((sum, ev) => sum + _lhDaysForFilter(ev, activeYear), 0);
  if (totalBadge) totalBadge.textContent = `${totalFilteredDays} ${totalFilteredDays === 1 ? 'day' : 'days'}`;
  if (statusEl) statusEl.textContent = `Showing ${filtered.length} ${filtered.length === 1 ? 'record' : 'records'} · ${totalFilteredDays} ${totalFilteredDays === 1 ? 'day' : 'days'}`;
  if (recCountEl) recCountEl.textContent = `${filtered.length} ${filtered.length === 1 ? 'record' : 'records'}`;

  if (recListEl) {
    if (!filtered.length) {
      recListEl.innerHTML = `<div class="lh-empty">No leave records match the selected filters.</div>`;
    } else {
      recListEl.innerHTML = filtered.map(ev => {
        const endIso = ev.end_date || ev.start_date;
        const sFmt = _lhFormatIso(ev.start_date);
        const eFmt = _lhFormatIso(endIso);
        const dateTxt = (endIso && endIso !== ev.start_date) ? `${sFmt} - ${eFmt}` : sFmt;
        const tLabel = _lhGetTypeLabel(ev);
        const titleTxt = String(ev.title || '').trim();
        const showSub = titleTxt && titleTxt.toLowerCase() !== tLabel.toLowerCase();
        const notesTxt = String(ev.notes || '').trim();
        const subLine = [showSub ? titleTxt : '', notesTxt].filter(Boolean).join(' · ');
        const totalDays = _lhDaysInclusive(ev.start_date, endIso);
        const inYrDays = activeYear !== 'all' ? _lhDaysForFilter(ev, activeYear) : totalDays;
        const dayTxt = (activeYear !== 'all' && inYrDays !== totalDays)
          ? `${inYrDays}d in ${activeYear} (${totalDays}d total)`
          : `${totalDays} ${totalDays === 1 ? 'day' : 'days'}`;

        let statusCls = 'is-completed';
        let statusLbl = 'Completed';
        if (ev.start_date > todayIso) {
          statusCls = 'is-planned';
          statusLbl = 'Planned';
        } else if (endIso >= todayIso) {
          statusCls = 'is-ongoing';
          statusLbl = 'On Leave';
        }

        const pillColor = ev.color || '#2e9b6b';
        return `<div class="lh-record-row" data-lh-rec-id="${_lhEscape(ev.id || '')}" title="Click to edit leave">
          <div>
            <div class="lh-rec-date">${_lhEscape(dateTxt)}</div>
            ${subLine ? `<div class="lh-rec-title">${_lhEscape(subLine)}</div>` : ''}
          </div>
          <span class="lh-rec-type-pill" style="background:${_lhEscape(pillColor)};">${_lhEscape(tLabel)}</span>
          <span class="lh-rec-days">${_lhEscape(dayTxt)}</span>
          <span class="lh-rec-status ${statusCls}">${statusLbl}</span>
        </div>`;
      }).join('');
    }
  }
  // Separate Upcoming Leave section (future records only, excluded from history/summaries above)
  const upcomingCard = document.getElementById('lhUpcomingCard');
  const upcomingCountEl = document.getElementById('lhUpcomingCount');
  const upcomingListEl = document.getElementById('lhUpcomingList');
  if (upcomingCard && upcomingListEl) {
    if (!upcomingRecords.length) {
      upcomingCard.style.display = 'none';
      upcomingListEl.innerHTML = '';
    } else {
      upcomingCard.style.display = 'flex';
      if (upcomingCountEl) {
        upcomingCountEl.textContent = `${upcomingRecords.length} ${upcomingRecords.length === 1 ? 'record' : 'records'}`;
      }
      upcomingListEl.innerHTML = upcomingRecords.map(ev => {
        const endIso = ev.end_date || ev.start_date;
        const sFmt = _lhFormatIso(ev.start_date);
        const eFmt = _lhFormatIso(endIso);
        const dateTxt = (endIso && endIso !== ev.start_date) ? `${sFmt} - ${eFmt}` : sFmt;
        const tLabel = _lhGetTypeLabel(ev);
        const titleTxt = String(ev.title || '').trim();
        const showSub = titleTxt && titleTxt.toLowerCase() !== tLabel.toLowerCase();
        const notesTxt = String(ev.notes || '').trim();
        const subLine = [showSub ? titleTxt : '', notesTxt].filter(Boolean).join(' · ');
        const totalDays = _lhDaysInclusive(ev.start_date, endIso);
        const dayTxt = `${totalDays} ${totalDays === 1 ? 'day' : 'days'}`;
        const pillColor = ev.color || '#2e9b6b';
        return `<div class="lh-record-row" data-lh-rec-id="${_lhEscape(ev.id || '')}" title="Click to edit leave">
          <div>
            <div class="lh-rec-date">${_lhEscape(dateTxt)}</div>
            ${subLine ? `<div class="lh-rec-title">${_lhEscape(subLine)}</div>` : ''}
          </div>
          <span class="lh-rec-type-pill" style="background:${_lhEscape(pillColor)};">${_lhEscape(tLabel)}</span>
          <span class="lh-rec-days">${_lhEscape(dayTxt)}</span>
          <span class="lh-rec-status is-planned">Planned</span>
        </div>`;
      }).join('');
    }
  }
}

async function loadProfileLastLeave(node) {
  bindLeaveHistoryEvents();
  bindTrgViewEvents();
  const valEl = document.getElementById('profileLastLeaveValue');
  const daysEl = document.getElementById('profileLeaveDaysPassedValue');
  if (!valEl) return;
  const ownerId = String((node && (node['Army No'] || node.ID)) || '').trim();
  _lhState.ownerId = ownerId;
  _lhState.records = [];
  valEl.textContent = '';
  if (daysEl) {
    daysEl.textContent = '';
    daysEl.style.color = '';
    daysEl.style.fontWeight = '';
  }
  if (!ownerId) return;

  const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const fmtIso = (iso) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').trim());
    if (!m) return '';
    const yr = m[1];
    const mo = parseInt(m[2], 10) - 1;
    const dy = parseInt(m[3], 10);
    if (mo < 0 || mo > 11 || isNaN(dy)) return iso;
    return `${dy} ${MONTHS_SHORT[mo]} ${yr}`;
  };
  const fmtElapsedYMD = (fromIso, toDate) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(fromIso || '').trim());
    if (!m) return '';
    const start = new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10));
    let years = toDate.getFullYear() - start.getFullYear();
    let months = toDate.getMonth() - start.getMonth();
    let days = toDate.getDate() - start.getDate();
    if (days < 0) {
      months -= 1;
      const prevMonthDays = new Date(toDate.getFullYear(), toDate.getMonth(), 0).getDate();
      days += prevMonthDays;
    }
    if (months < 0) {
      years -= 1;
      months += 12;
    }
    const parts = [];
    if (years > 0) parts.push(`${years}y`);
    if (months > 0 || years > 0) parts.push(`${months}m`);
    parts.push(`${Math.max(0, days)}d`);
    return parts.join(', ');
  };

  try {
    const res = await fetch('save_data.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({ action: 'get_commitments', scope: 'profile', owner_id: ownerId })
    });
    if (!res.ok) return;
    const json = await res.json();
    const events = Array.isArray(json && json.commitments) ? json.commitments : (Array.isArray(json && json.events) ? json.events : []);
    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    const leaves = events
      .filter(ev => ev && String(ev.category || '').toLowerCase() === 'leave' && ev.start_date)
      .sort((a, b) => {
        const aEnd = a.end_date || a.start_date;
        const bEnd = b.end_date || b.start_date;
        if (bEnd !== aEnd) return bEnd.localeCompare(aEnd);
        return b.start_date.localeCompare(a.start_date);
      });

    const sortTrg = (a, b) => {
      const aEnd = a.end_date || a.start_date;
      const bEnd = b.end_date || b.start_date;
      if (bEnd !== aEnd) return bEnd.localeCompare(aEnd);
      return String(b.start_date || '').localeCompare(String(a.start_date || ''));
    };
    _trgState.ownerId = ownerId;
    _trgState.courses = events.filter(ev => ev && String(ev.category || '').toLowerCase() === 'course').sort(sortTrg);
    _trgState.cadres = events.filter(ev => ev && String(ev.category || '').toLowerCase() === 'cadre').sort(sortTrg);

    _lhState.records = leaves;
    const ov = document.getElementById('overlay');
    if (ov && ov.classList.contains('showing-leave-history')) {
      renderLeaveHistoryView();
    }
    if (ov && ov.classList.contains('showing-trg-view')) {
      renderTrgView();
    }

    // Only show leaves that have already started or been availed (start_date <= today); never future plans
    const pastOrOngoing = leaves.filter(ev => ev.start_date <= todayIso);
    const picked = pastOrOngoing.length ? pastOrOngoing[0] : null;
    if (!picked) {
      valEl.textContent = '';
      return;
    }

    const sFmt = fmtIso(picked.start_date);
    const eFmt = fmtIso(picked.end_date || picked.start_date);
    const rangeTxt = (picked.end_date && picked.end_date !== picked.start_date)
      ? `${sFmt} - ${eFmt}`
      : sFmt;
    const typeLabel = String(picked.leave_type || picked.title || '').trim();
    valEl.textContent = typeLabel ? `${rangeTxt} (${typeLabel})` : rangeTxt;

    if (daysEl) {
      const endIso = picked.end_date || picked.start_date;
      if (endIso >= todayIso) {
        daysEl.textContent = typeLabel || 'On Leave';
        daysEl.style.color = '#34d399';
        daysEl.style.fontWeight = '600';
      } else {
        daysEl.textContent = fmtElapsedYMD(endIso, now);
        daysEl.style.color = '';
        daysEl.style.fontWeight = '';
      }
    }
  } catch (_) {}
}

/* ---------------- Photo Viewer (large) ---------------- */
function openPhotoViewer(src) {
  const modal = document.getElementById('photoViewModal');
  const img = document.getElementById('photoViewImage');
  if (!modal || !img) return;
  const resolved = src || document.getElementById('ovPhoto').src;
  img.src = resolved;
  try {
    const up = document.getElementById('uploadProgressModal');
    if (up) up.style.display = 'none';
  } catch (_) {}
  try {
    const btn = document.getElementById('photoEditBtn');
    const delBtn = document.getElementById('photoDeleteBtn');
    if (btn || delBtn) {
      const noQuery = (resolved || '').split('?')[0] || '';
      const isDefault = /(^|\/)images\/(default\.png|NA\.png)$/i.test(noQuery);
      if (btn) btn.style.display = isDefault ? 'none' : 'inline-flex';
      if (delBtn) delBtn.style.display = isDefault ? 'none' : 'inline-flex';
    }
  } catch (_) {}
  modal.style.display = 'flex';
}
function closePhotoViewer() {
  const modal = document.getElementById('photoViewModal');
  const img = document.getElementById('photoViewImage');
  if (modal) modal.style.display = 'none';
  if (img) img.src = '';
  try {
    const up = document.getElementById('uploadProgressModal');
    if (up) up.style.display = 'none';
  } catch (_) {}
}

document.addEventListener('touchstart', (e) => {
  const modal = document.getElementById('photoViewModal');
  if (modal && modal.style.display !== 'none') {
    const inner = e.target.closest('#photoViewInner');
    if (!inner) {
      e.stopPropagation();
      e.preventDefault();
    }
  }
}, { passive: false });

const pvClose = document.getElementById('photoViewCloseBtn');
if (pvClose) {
  pvClose.addEventListener('click', closePhotoViewer);
  pvClose.addEventListener('touchend', (e) => { e.preventDefault(); closePhotoViewer(); });
  pvClose.addEventListener('touchstart', (e) => { e.stopPropagation(); }, { passive: true });
}

// Lazy-load Cropper.js and HEIC2Any only when user edits/uploads a photo
let _cropperLibPromise = null;
function ensureCropperLoaded() {
  if (typeof window.Cropper === 'function') return Promise.resolve();
  if (_cropperLibPromise) return _cropperLibPromise;
  _cropperLibPromise = new Promise((resolve, reject) => {
    if (!document.querySelector('link[href*="cropper"]')) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = 'https://unpkg.com/cropperjs@1.6.2/dist/cropper.min.css';
      document.head.appendChild(link);
    }
    const s = document.createElement('script');
    s.src = 'https://unpkg.com/cropperjs@1.6.2/dist/cropper.min.js';
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Failed to load Cropper.js'));
    document.body.appendChild(s);
  });
  return _cropperLibPromise;
}

let _heicLibPromise = null;
function ensureHeicLoaded() {
  if (typeof window.heic2any === 'function') return Promise.resolve();
  if (_heicLibPromise) return _heicLibPromise;
  _heicLibPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://unpkg.com/heic2any@0.0.4/dist/heic2any.min.js';
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Failed to load heic2any'));
    document.body.appendChild(s);
  });
  return _heicLibPromise;
}

const pvEditBtn = document.getElementById('photoEditBtn');
if (pvEditBtn) {
  pvEditBtn.addEventListener('click', async () => {
    try {
      const imgEl = document.getElementById('photoViewImage');
      if (!imgEl) return;
      const src = imgEl.src;
      closePhotoViewer();
      await ensureCropperLoaded();
      openCropperWithSrc(src);

      const cancelBtn = document.getElementById('cropperCancelBtn');
      const confirmBtn = document.getElementById('cropperConfirmBtn');
      if (!cancelBtn || !confirmBtn) return;

      const cleanup = () => {};

      const onCancel = () => {
        cancelBtn.removeEventListener('click', onCancel);
        confirmBtn.removeEventListener('click', onConfirm);
        cleanup();
        closeCropper();
        openPhotoViewer(src);
      };

      const onConfirm = async () => {
        try {
          const cropData = cropper.getData(true);
          const baseSize = Math.min(Math.max(600, Math.min(cropData.width, cropData.height)), 1200);
          const canvas = cropper.getCroppedCanvas({ width: baseSize, height: baseSize, imageSmoothingQuality: 'high' });
          const blob = await compressCanvasToJpeg(canvas, 100 * 1024);
          if (!blob) throw new Error('Compression failed');

          const finalFile = new File([blob], 'profile.jpg', { type: 'image/jpeg' });
          const armyNo = (currentOverlayNode && currentOverlayNode['Army No']) ? currentOverlayNode['Army No'] : 'unknown';
          const newFileName = `${armyNo}.jpg`;
          await uploadCroppedPhotoWithProgress(currentOverlayNode, finalFile, newFileName);

          const photoPath = `images/Profile_Photo/${newFileName}`;
          const timestamp = Date.now();
          photoVersions.set(photoPath, timestamp);
          persistPhotoVersions();
          if (currentOverlayNode) currentOverlayNode.Photo = photoPath;
          const idx = data.findIndex(item => item['Army No'] === armyNo);
          if (idx !== -1) data[idx].Photo = photoPath;

          try {
            const ovImg = document.getElementById('ovPhoto');
            if (ovImg) ovImg.src = `${photoPath}?v=${timestamp}`;
          } catch (_) {}

          try { finishUploadProgressUI(); } catch (_) {}
          cleanup();
          closeCropper();
          openPhotoViewer(`${photoPath}?v=${timestamp}`);
        } catch (err) {
          console.error('Edit save failed:', err);
          alert('Unable to save edited photo.');
        } finally {
          cancelBtn.removeEventListener('click', onCancel);
          confirmBtn.removeEventListener('click', onConfirm);
        }
      };

      cancelBtn.addEventListener('click', onCancel, { once: true });
      confirmBtn.addEventListener('click', onConfirm, { once: true });
    } catch (e) {
      console.error('Edit Photo flow error:', e);
    }
  });
}

const ovPhotoEl = document.getElementById('ovPhoto');
if (ovPhotoEl) {
  ovPhotoEl.addEventListener('click', () => {
    const saveBtn = document.getElementById('savePersonBtn');
    const inEdit = saveBtn && saveBtn.style.display === 'flex';
    if (!inEdit) {
      const raw = ovPhotoEl.getAttribute('src') || ovPhotoEl.src || '';
      const srcNoQuery = raw.split('?')[0] || '';
      const isDefault = /(^|\/)images\/(default\.png|NA\.png)$/i.test(srcNoQuery);
      if (!isDefault && srcNoQuery) {
        openPhotoViewer();
      }
    }
  });
}

const pvDeleteBtn = document.getElementById('photoDeleteBtn');
if (pvDeleteBtn) {
  pvDeleteBtn.addEventListener('click', async () => {
    try {
      const imgEl = document.getElementById('photoViewImage');
      if (!imgEl) return;
      const armyNo = (currentOverlayNode && currentOverlayNode['Army No']) ? currentOverlayNode['Army No'] : '';
      if (!armyNo) return;

      const confirmed = await showCustomConfirm({
        title: 'Delete Photo',
        message: 'Delete this profile photo? This action cannot be undone.',
        confirmText: 'Delete',
        cancelText: 'Cancel',
        isDestructive: true,
        successMessage: 'Photo Deleted',
        async onConfirm() {
          const res = await fetch('save_data.php', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'delete_photo', army_no: armyNo })
          });
          const json = await res.json().catch(() => ({}));
          if (!res.ok || !json || json.success !== true) {
            throw new Error((json && json.message) || 'Failed to delete photo');
          }
          const defaultSrc = 'images/default.png';
          if (currentOverlayNode) currentOverlayNode.Photo = '';
          try {
            const idx = data.findIndex(item => item['Army No'] === armyNo);
            if (idx !== -1) data[idx].Photo = '';
          } catch (_) {}
          try {
            const ovImg = document.getElementById('ovPhoto');
            if (ovImg) ovImg.src = defaultSrc;
          } catch (_) {}
          return true;
        }
      });

      if (confirmed) {
        closePhotoViewer();
      }
    } catch (e) {
      console.error('Delete photo error:', e);
      alert('Unable to delete photo.');
    }
  });
}

/* ---------- Photo Upload Functions ---------- */
let selectedPhotoFile = null;
let cropper = null;
let IS_UPLOADING_PHOTO = false;

function isRawFileName(name = '') {
  const ext = name.toLowerCase().split('.').pop();
  return ['dng', 'cr2', 'nef', 'arw', 'raf', 'rw2', 'orf', 'srw', 'pef'].includes(ext);
}

let cropperKeyDownHandler = null;

function openCropperWithSrc(objectUrl) {
  const modal = document.getElementById('cropperModal');
  const img = document.getElementById('cropperImage');
  if (cropper) { try { cropper.destroy(); } catch (_) {} cropper = null; }
  img.src = objectUrl;
  modal.style.display = 'flex';

  const rotLeft = document.getElementById('cropperRotateLeftBtn');
  const rotRight = document.getElementById('cropperRotateRightBtn');
  if (rotLeft) {
    rotLeft.onclick = () => { try { if (cropper) cropper.rotate(-90); } catch (_) {} };
  }
  if (rotRight) {
    rotRight.onclick = () => { try { if (cropper) cropper.rotate(90); } catch (_) {} };
  }

  if (cropperKeyDownHandler) {
    window.removeEventListener('keydown', cropperKeyDownHandler, true);
  }
  cropperKeyDownHandler = function (e) {
    if (!cropper || modal.style.display === 'none') return;
    const arrowKeys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
    if (!arrowKeys.includes(e.key)) return;

    const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

    e.preventDefault();
    e.stopPropagation();

    const cropBox = cropper.getCropBoxData();
    const step = e.shiftKey ? 10 : 2;
    switch (e.key) {
      case 'ArrowUp': cropBox.top -= step; break;
      case 'ArrowDown': cropBox.top += step; break;
      case 'ArrowLeft': cropBox.left -= step; break;
      case 'ArrowRight': cropBox.left += step; break;
    }
    cropper.setCropBoxData(cropBox);
  };
  window.addEventListener('keydown', cropperKeyDownHandler, true);

  let isDraggingBox = false;
  let dragStartBox = null;
  let dragLockedAxis = null;

  img.onload = function () {
    cropper = new Cropper(img, {
      aspectRatio: 1,
      viewMode: 1,
      dragMode: 'move',
      autoCropArea: 1,
      background: false,
      movable: true,
      zoomable: true,
      responsive: true,
      cropstart: function () {
        dragStartBox = cropper.getCropBoxData();
        isDraggingBox = true;
        dragLockedAxis = null;
      },
      cropmove: function (event) {
        if (!isDraggingBox || !event.detail.originalEvent) return;
        const orig = event.detail.originalEvent;
        if (orig.shiftKey && dragStartBox) {
          const currentBox = cropper.getCropBoxData();
          const dx = Math.abs(currentBox.left - dragStartBox.left);
          const dy = Math.abs(currentBox.top - dragStartBox.top);
          if (!dragLockedAxis && (dx > 3 || dy > 3)) {
            dragLockedAxis = dx >= dy ? 'x' : 'y';
          }
          if (dragLockedAxis === 'x') {
            currentBox.top = dragStartBox.top;
            cropper.setCropBoxData(currentBox);
          } else if (dragLockedAxis === 'y') {
            currentBox.left = dragStartBox.left;
            cropper.setCropBoxData(currentBox);
          }
        } else {
          dragLockedAxis = null;
        }
      },
      cropend: function () {
        isDraggingBox = false;
        dragStartBox = null;
        dragLockedAxis = null;
      }
    });
  };
}

function closeCropper() {
  const modal = document.getElementById('cropperModal');
  modal.style.display = 'none';
  if (cropperKeyDownHandler) {
    window.removeEventListener('keydown', cropperKeyDownHandler, true);
    cropperKeyDownHandler = null;
  }
  if (cropper) { try { cropper.destroy(); } catch (_) {} cropper = null; }
  const img = document.getElementById('cropperImage');
  img.src = '';
}

function showUploadProgressUI(percent) {
  const modal = document.getElementById('uploadProgressModal');
  const bar = document.getElementById('uploadProgressBar');
  const txt = document.getElementById('uploadProgressText');
  if (!modal || !bar || !txt) return;
  modal.style.display = 'flex';
  const p = Math.max(0, Math.min(100, Math.floor(percent)));
  bar.style.width = p + '%';
  txt.textContent = p + '%';
}
function finishUploadProgressUI() {
  const title = document.getElementById('uploadProgressTitle');
  const bar = document.getElementById('uploadProgressBar');
  const txt = document.getElementById('uploadProgressText');
  const modal = document.getElementById('uploadProgressModal');
  if (!title || !bar || !txt || !modal) return;
  bar.style.width = '100%';
  txt.textContent = '100%';
  title.textContent = 'Photo Uploaded !';
  setTimeout(() => { modal.style.display = 'none'; title.textContent = 'Uploading Photo…'; bar.style.width = '0%'; txt.textContent = '0%'; }, 2000);
}

function uploadCroppedPhotoWithProgress(nodeData, photoFile, newFileName) {
  return new Promise((resolve, reject) => {
    try {
      const formData = new FormData();
      formData.append('photo', photoFile, newFileName);
      formData.append('profileData', JSON.stringify(nodeData));
      formData.append('allData', JSON.stringify(serializeForSave(data)));

      const xhr = new XMLHttpRequest();
      xhr.open('POST', 'save_data.php', true);
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) {
          const percent = (e.loaded / e.total) * 100;
          showUploadProgressUI(percent);
        }
      };
      xhr.onreadystatechange = function () {
        if (xhr.readyState === 4) {
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve(JSON.parse(xhr.responseText || '{}'));
          } else {
            reject(new Error('Upload failed: ' + xhr.status));
          }
        }
      };
      xhr.onerror = () => reject(new Error('Network error during upload'));
      showUploadProgressUI(0);
      xhr.send(formData);
    } catch (err) {
      reject(err);
    }
  });
}

async function compressCanvasToJpeg(canvas, targetBytes = 100 * 1024) {
  let quality = 0.92;
  let attempt = 0;
  const minQuality = 0.5;
  let curCanvas = canvas;

  while (attempt < 10) {
    let q = quality;
    while (q >= minQuality) {
      const blob = await new Promise(resolve => curCanvas.toBlob(resolve, 'image/jpeg', q));
      if (blob && blob.size <= targetBytes) return blob;
      q -= 0.1;
    }
    const w = Math.round(curCanvas.width * 0.9);
    const h = Math.round(curCanvas.height * 0.9);
    const resized = document.createElement('canvas');
    resized.width = Math.max(200, w);
    resized.height = Math.max(200, h);
    const ctx = resized.getContext('2d');
    ctx.drawImage(curCanvas, 0, 0, resized.width, resized.height);
    curCanvas = resized;
    attempt++;
  }
  return new Promise(resolve => curCanvas.toBlob(resolve, 'image/jpeg', 0.5));
}

async function handlePhotoUpload(event) {
  const file = event.target.files[0];
  const previewDiv = document.getElementById('photoUploadPreview');
  const fileNameSpan = document.getElementById('photoFileName');

  if (!file) {
    selectedPhotoFile = null;
    previewDiv.style.display = 'none';
    return;
  }

  const maxSize = 100 * 1024 * 1024;
  if (file.size > maxSize) {
    alert('File size must be 100MB or less.');
    event.target.value = '';
    selectedPhotoFile = null;
    previewDiv.style.display = 'none';
    return;
  }

  const mime = (file.type || '').toLowerCase();
  const isHeic = mime === 'image/heic' || mime === 'image/heif' || /\.heic$|\.heif$/i.test(file.name);

  try {
    await ensureCropperLoaded();
    let processableBlob = file;
    if (isHeic) {
      await ensureHeicLoaded();
      if (typeof heic2any === 'function') {
        processableBlob = await heic2any({ blob: file, toType: 'image/jpeg', quality: 0.95 });
      }
    }

    const objectUrl = URL.createObjectURL(processableBlob);
    openCropperWithSrc(objectUrl);

    const cancelBtn = document.getElementById('cropperCancelBtn');
    const confirmBtn = document.getElementById('cropperConfirmBtn');

    const onCancel = () => {
      cancelBtn.removeEventListener('click', onCancel);
      confirmBtn.removeEventListener('click', onConfirm);
      closeCropper();
      event.target.value = '';
      selectedPhotoFile = null;
      previewDiv.style.display = 'none';
      URL.revokeObjectURL(objectUrl);
    };

    const onConfirm = async () => {
      try {
        const cropData = cropper.getData(true);
        const baseSize = Math.min(Math.max(600, Math.min(cropData.width, cropData.height)), 1200);
        const canvas = cropper.getCroppedCanvas({ width: baseSize, height: baseSize, imageSmoothingQuality: 'high' });
        const blob = await compressCanvasToJpeg(canvas, 100 * 1024);
        if (!blob) throw new Error('Compression failed');

        const finalFile = new File([blob], 'profile.jpg', { type: 'image/jpeg' });
        selectedPhotoFile = finalFile;
        fileNameSpan.textContent = file.name;
        previewDiv.style.display = 'flex';
        IS_UPLOADING_PHOTO = true;

        const reader = new FileReader();
        reader.onload = function (e) { const el = document.getElementById('ovPhoto'); if (el) el.src = e.target.result; };
        reader.readAsDataURL(blob);

        closeCropper();

        const armyNo = (currentOverlayNode && currentOverlayNode["Army No"]) ? currentOverlayNode["Army No"] : 'unknown';
        const newFileName = `${armyNo}.jpg`;
        await uploadCroppedPhotoWithProgress(currentOverlayNode, finalFile, newFileName);

        const photoPath = `images/Profile_Photo/${newFileName}`;
        const timestamp = Date.now();
        photoVersions.set(photoPath, timestamp);
        persistPhotoVersions();
        if (currentOverlayNode) currentOverlayNode.Photo = photoPath;
        const idx = data.findIndex(item => item["Army No"] === armyNo);
        if (idx !== -1) data[idx].Photo = photoPath;

        buildTree();
        calculatePostings();
        if (typeof layoutAndRender === 'function') layoutAndRender();
        if (typeof renderParadeState === 'function') renderParadeState('list-box-content');

        finishUploadProgressUI();
      } catch (err) {
        console.error('Cropping/compression error:', err);
        alert('Unable to process this image. If this is a RAW format, please convert to JPG/PNG and try again.');
        selectedPhotoFile = null;
        previewDiv.style.display = 'none';
      } finally {
        cancelBtn.removeEventListener('click', onCancel);
        confirmBtn.removeEventListener('click', onConfirm);
        URL.revokeObjectURL(objectUrl);
        IS_UPLOADING_PHOTO = false;
      }
    };

    cancelBtn.addEventListener('click', onCancel, { once: true });
    confirmBtn.addEventListener('click', onConfirm, { once: true });
  } catch (err) {
    console.error('Failed to prepare image for cropping:', err);
    alert('This file type is not supported by your browser. Please use JPG/PNG/HEIC.');
    event.target.value = '';
    selectedPhotoFile = null;
    previewDiv.style.display = 'none';
  }
}

document.addEventListener('click', function (event) {
  if (event.target && event.target.id === 'removePhotoBtn') {
    const photoInput = document.getElementById('ovPhotoInput');
    const previewDiv = document.getElementById('photoUploadPreview');
    photoInput.value = '';
    selectedPhotoFile = null;
    previewDiv.style.display = 'none';
    if (currentOverlayNode && currentOverlayNode.Photo) {
      document.getElementById('ovPhoto').src = currentOverlayNode.Photo;
    } else {
      document.getElementById('ovPhoto').src = 'images/default.png';
    }
  }
});

const editPersonBtn = document.getElementById('editPersonBtn');
if (editPersonBtn) {
  editPersonBtn.addEventListener('click', () => {
    document.querySelectorAll('.detail-box').forEach(box => {
      if (box.dataset.key === 'Posting' || box.dataset.key === 'Course' || box.dataset.key === 'Cadre') return;
      const valueEl = box.querySelector('.detail-value');
      const inputEl = box.querySelector('.detail-input');
      const isAdmin = (CURRENT_USER_ROLE && CURRENT_USER_ROLE.toLowerCase() === 'admin');
      if (box.dataset.key === 'ManagerID' && !isAdmin) {
        if (valueEl) valueEl.style.display = 'block';
        if (inputEl) { inputEl.style.display = 'none'; inputEl.readOnly = true; }
      } else {
        if (valueEl) valueEl.style.display = 'none';
        const dateContainer = box.querySelector('.custom-date-container');
        if (dateContainer) {
          if (inputEl) inputEl.style.display = 'none';
          dateContainer.style.display = 'flex';
          if (typeof dateContainer._syncFromRaw === 'function') {
            dateContainer._syncFromRaw(inputEl ? inputEl.value : '');
          }
        } else {
          if (inputEl) inputEl.style.display = 'block';
        }
        if (box.dataset.key === 'ManagerID' && isAdmin && inputEl) {
          inputEl.style.border = '2px solid red';
        }
      }
    });

    const armyNoBox = document.querySelector('.detail-box[data-key="Army No"]');
    if (armyNoBox) {
      const armyNoInput = armyNoBox.querySelector('.detail-input');
      if (armyNoInput) {
        armyNoInput.style.border = '';
        if (!armyNoInput.dataset.valBound) {
          armyNoInput.dataset.valBound = '1';
          armyNoInput.addEventListener('input', () => {
            const val = armyNoInput.value.trim();
            if (val === '' || isValidArmyNo(val)) {
              armyNoInput.style.border = '';
            } else {
              armyNoInput.style.border = '2px solid #ff4d4f';
            }
          });
          armyNoInput.addEventListener('blur', () => {
            const val = armyNoInput.value.trim();
            if (val === '') {
              armyNoInput.style.border = '2px solid #ff4d4f';
              showSaveNotification('Army Number cannot be empty.', 'error');
            } else if (!isValidArmyNo(val)) {
              armyNoInput.style.border = '2px solid #ff4d4f';
              showSaveNotification('Invalid Army Number.', 'error');
            } else {
              armyNoInput.style.border = '';
            }
          });
        }
      }
    }

    const nameEl = document.getElementById('ovName');
    if (nameEl) {
      const nameInput = document.createElement('input');
      nameInput.className = 'detail-input profile-name-input';
      nameInput.id = 'ovNameInput';
      nameInput.value = nameEl.textContent;
      nameEl.style.display = 'none';
      nameEl.parentElement.insertBefore(nameInput, nameEl.nextSibling);
    }

    const photoInput = document.getElementById('ovPhotoInput');
    if (photoInput) {
      photoInput.style.display = 'block';
      photoInput.value = '';
      photoInput.addEventListener('change', handlePhotoUpload);
    }

    const editBtn = document.getElementById('editPersonBtn');
    if (editBtn) editBtn.style.display = 'none';
    const saveBtn = document.getElementById('savePersonBtn');
    if (saveBtn) saveBtn.style.display = 'flex';
    const cancelBtn = document.getElementById('cancelEditBtn');
    if (cancelBtn) cancelBtn.style.display = 'flex';
    const deleteBtn = document.getElementById('deleteUserBtn');
    if (deleteBtn) deleteBtn.style.display = 'inline-block';
    const closeOverlayBtnEl = document.getElementById('closeOverlay');
    if (closeOverlayBtnEl) closeOverlayBtnEl.style.display = 'none';

    const editLabelMap = {
      'Date of Birth': 'Date of Birth',
      'Joined Army': 'Joined Army',
      'Retd Dt': 'Retirement Date'
    };

    document.querySelectorAll('.detail-box').forEach(box => {
      const key = box.dataset.key;
      const labelEl = box.querySelector('.detail-label');
      if (labelEl && editLabelMap[key]) {
        labelEl.textContent = editLabelMap[key];
      }
    });

    resetAutocompleteBindings();
    setupDistrictAutocomplete();
    setupHouseAutocomplete();
    setupCourseAutocomplete();
    setupCadreAutocomplete();
    setupArmsAutocomplete();
    setupRankAutocomplete();
    setupBloodGpAutocomplete();
    setupMaritalStatusAutocomplete();
    setupGenderAutocomplete();
  });
}

function refreshOverlayFromNode(node) {
  try {
    const nameEl = document.getElementById('ovName');
    if (nameEl) nameEl.textContent = node["Name"] || '';
    const rankEl = document.getElementById('ovRank');
    if (rankEl) rankEl.textContent = node["Rank"] || '';
    const apptEl = document.getElementById('ovAppt');
    if (apptEl) apptEl.textContent = node["Appt"] || '';

    document.querySelectorAll('.detail-box').forEach(box => {
      const key = box.dataset.key;
      const valEl = box.querySelector('.detail-value');
      if (!valEl) return;
      let v = node[key] || '';
      if (key === 'RelationType') {
        const map = { undercommand: 'Under Command', staff: 'Staff', personal: 'Personal', personalstaff: 'Personal Staff' };
        v = map[(v || '').toLowerCase()] || v;
      }
      valEl.textContent = v;
    });

    const photoEl = document.getElementById('ovPhoto');
    if (photoEl && node.Photo) {
      photoEl.src = node.Photo;
    }
  } catch (e) {
    console.warn('refreshOverlayFromNode failed:', e);
  }
}

function exitEditMode() {
  const nameElement = document.getElementById('ovName');
  if (nameElement) nameElement.style.display = 'block';
  const nameInputEl = document.getElementById('ovNameInput');
  if (nameInputEl && nameInputEl.parentElement) nameInputEl.remove();

  const photoInputEl = document.getElementById('ovPhotoInput');
  if (photoInputEl) {
    photoInputEl.style.display = 'none';
    photoInputEl.removeEventListener('change', handlePhotoUpload);
    photoInputEl.value = '';
  }
  const previewDiv = document.getElementById('photoUploadPreview');
  if (previewDiv) previewDiv.style.display = 'none';
  selectedPhotoFile = null;

  document.querySelectorAll('.detail-box').forEach(box => {
    const valueEl = box.querySelector('.detail-value');
    const inputEl = box.querySelector('.detail-input');

    let displayValue = (currentOverlayNode && currentOverlayNode[box.dataset.key]) || '';
    if (inputEl) {
      if (box.dataset.key === "RelationType" && inputEl.tagName === 'SELECT') {
        inputEl.value = displayValue || 'undercommand';
      } else {
        inputEl.value = displayValue || '';
      }
    }

    if (box.dataset.key === 'Date of Birth') {
      displayValue = formatDateForView(displayValue, 'birth');
    } else if (box.dataset.key === 'Joined Army') {
      displayValue = formatDateForView(displayValue, 'joined');
    } else if (box.dataset.key === 'Retd Dt') {
      displayValue = formatDateForView(displayValue, 'retirement');
    }

    if (valueEl) {
      valueEl.style.display = 'block';
      valueEl.textContent = displayValue;
    }
    if (inputEl) {
      inputEl.style.display = 'none';
      inputEl.style.border = '';
    }
    const dateContainer = box.querySelector('.custom-date-container');
    if (dateContainer) {
      dateContainer.style.display = 'none';
      if (typeof dateContainer._syncFromRaw === 'function') {
        dateContainer._syncFromRaw((currentOverlayNode && currentOverlayNode[box.dataset.key]) || '');
      }
    }
  });

  const editBtn = document.getElementById('editPersonBtn');
  if (editBtn) editBtn.style.display = 'flex';
  const saveBtn = document.getElementById('savePersonBtn');
  if (saveBtn) saveBtn.style.display = 'none';
  const cancelBtn = document.getElementById('cancelEditBtn');
  if (cancelBtn) cancelBtn.style.display = 'none';
  const closeOverlayBtnEl = document.getElementById('closeOverlay');
  if (closeOverlayBtnEl) closeOverlayBtnEl.style.display = 'flex';

  const deleteBtn = document.getElementById('deleteUserBtn');
  if (deleteBtn) deleteBtn.style.display = 'none';

  const viewLabelMap = {
    'Date of Birth': 'Age',
    'Joined Army': 'Svc Length',
    'Retd Dt': 'Svc Left'
  };

  document.querySelectorAll('.detail-box').forEach(box => {
    const key = box.dataset.key;
    const labelEl = box.querySelector('.detail-label');
    if (labelEl && viewLabelMap[key]) {
      labelEl.textContent = viewLabelMap[key];
    }
  });
}

const cancelEditBtn = document.getElementById('cancelEditBtn');
if (cancelEditBtn) {
  cancelEditBtn.addEventListener('click', () => {
    exitEditMode();
  });
}

const savePersonBtn = document.getElementById('savePersonBtn');
if (savePersonBtn) {
  savePersonBtn.addEventListener('click', () => {
    if (!currentOverlayNode) return;
    if (typeof IS_UPLOADING_PHOTO !== 'undefined' && IS_UPLOADING_PHOTO) {
      showSaveNotification('Please wait for the photo upload to finish.', 'info');
      return;
    }

    const armyNoBox = document.querySelector('.detail-box[data-key="Army No"]');
    const armyNoInput = armyNoBox ? armyNoBox.querySelector('.detail-input') : null;
    const armyNoVal = armyNoInput ? armyNoInput.value.trim() : '';

    if (armyNoVal === '') {
      if (armyNoInput) {
        armyNoInput.style.border = '2px solid #ff4d4f';
        armyNoInput.focus();
      }
      showSaveNotification('Army Number cannot be empty.', 'error');
      return;
    } else if (!isValidArmyNo(armyNoVal)) {
      if (armyNoInput) {
        armyNoInput.style.border = '2px solid #ff4d4f';
        armyNoInput.focus();
      }
      showSaveNotification('Invalid Army Number.', 'error');
      return;
    } else if (armyNoInput) {
      armyNoInput.style.border = '';
    }

    let hasChanges = false;
    const preSaveState = JSON.stringify(data);

    const nameInputEl = document.getElementById('ovNameInput');
    const newName = nameInputEl ? nameInputEl.value.trim() : currentOverlayNode["Name"];
    if (currentOverlayNode["Name"] !== newName) {
      currentOverlayNode["Name"] = newName;
      hasChanges = true;
    }

    if (selectedPhotoFile) {
      hasChanges = true;
    }

    document.querySelectorAll('.detail-box').forEach(box => {
      const key = box.dataset.key;
      let newValue;

      if (key === "RelationType") {
        const select = box.querySelector('select.detail-input');
        if (!select) return;
        newValue = select.value.trim();
      } else {
        const input = box.querySelector('.detail-input');
        if (!input) return;
        newValue = input.value.trim();
      }

      if (key === 'Dist' || key === 'House') {
        if (!newValue) {
          newValue = '';
        } else {
          const exact = BANGLADESH_DISTRICTS.find(d => d.toLowerCase() === newValue.toLowerCase());
          if (exact) {
            newValue = exact;
          } else {
            const inputEl = box.querySelector('.detail-input');
            const prev = currentOverlayNode[key] || '';
            if (inputEl) inputEl.value = prev;
            newValue = prev;
          }
        }
      }

      const isAdmin = (CURRENT_USER_ROLE && CURRENT_USER_ROLE.toLowerCase() === 'admin');
      if (key === 'ManagerID' && !isAdmin) {
        newValue = currentOverlayNode[key];
      }

      if (key === "Army No" && newValue !== currentOverlayNode[key]) {
        newValue = generateUniqueArmyNo(newValue, currentOverlayNode.ID);
        const input = box.querySelector('.detail-input');
        input.value = newValue;
      }

      const oldValue = currentOverlayNode[key];

      if (key === "ManagerID" || key === "Manager Army No") {
        if (currentOverlayNode.ManagerID !== newValue) {
          currentOverlayNode.ManagerID = newValue;
          hasChanges = true;
        }
        if (!newValue && (currentOverlayNode._manualX !== undefined || currentOverlayNode._manualY !== undefined)) {
          currentOverlayNode._manualX = undefined;
          currentOverlayNode._manualY = undefined;
          hasChanges = true;
        }
      } else if (key === "Army No") {
        if (oldValue !== newValue) {
          const oldArmyNo = oldValue;
          currentOverlayNode["Army No"] = newValue;
          hasChanges = true;
          currentOverlayNode.ID = newValue;
          if (window.location.pathname.endsWith('profile.html')) {
            const newUrl = window.location.pathname + '?id=' + encodeURIComponent(newValue);
            window.history.replaceState({ id: newValue }, '', newUrl);
          }
          try {
            const oldPhoto = currentOverlayNode.Photo || '';
            const expectedOld = `images/Profile_Photo/${oldArmyNo}.jpg`;
            if (oldPhoto && (oldPhoto.toLowerCase() === expectedOld.toLowerCase() || oldPhoto.toLowerCase().includes(oldArmyNo.toLowerCase()))) {
              const ext = oldPhoto.split('.').pop() || 'jpg';
              const newPhoto = `images/Profile_Photo/${newValue}.${ext}`;
              currentOverlayNode.Photo = newPhoto;
              const photoEl = document.getElementById('ovPhoto');
              if (photoEl) {
                photoEl.src = newPhoto;
              }
            }
          } catch (_) {}
          data.forEach(n => {
            if (n && (n.ManagerID === oldArmyNo || n.ManagerID === currentOverlayNode.ID)) {
              n.ManagerID = newValue;
            }
          });
        }
      } else if (key !== 'Posting' && key !== 'Course' && key !== 'Cadre') {
        if (oldValue !== newValue) {
          currentOverlayNode[key] = newValue;
          hasChanges = true;
          if (key === 'Rmk' && typeof recordRemarkEdit === 'function') {
            recordRemarkEdit(currentOverlayNode['Army No'] || currentOverlayNode.ID);
          }
        }
      }
    });

    if (hasChanges) {
      historyStack.push(preSaveState);
      if (historyStack.length > 80) historyStack.shift();
      redoStack = [];
      updateUndoRedoButtons();

      buildTree();
      calculatePostings();
      if (typeof layoutAndRender === 'function') layoutAndRender();
      if (typeof renderParadeState === 'function') renderParadeState('list-box-content');
      saveDataToServer(data);
      if (typeof renderRemarksCard === 'function') renderRemarksCard();
      if (selectedPhotoFile) {
        refreshOverlayFromNode(currentOverlayNode);
      } else {
        showSaveNotification('Profile Saved Successfully!', 'success');
        refreshOverlayFromNode(currentOverlayNode);
      }
    } else {
      showSaveNotification('No Changes', 'info');
    }

    exitEditMode();
  });
}

const deleteUserBtn = document.getElementById('deleteUserBtn');
if (deleteUserBtn) {
  deleteUserBtn.addEventListener('click', async () => {
    if (!currentOverlayNode) return;

    const confirmed = await showCustomConfirm({
      title: 'Delete User',
      message: `Are you sure you want to delete ${currentOverlayNode["Name"] || 'this user'}? This action cannot be undone.`,
      confirmText: 'Delete',
      cancelText: 'Cancel',
      isDestructive: true,
      successMessage: 'User Deleted',
      async onConfirm() {
        const deletedId = currentOverlayNode.ID;
        const index = data.findIndex(n => n.ID === deletedId);
        if (index !== -1) {
          data.splice(index, 1);

          try {
            sessionStorage.removeItem('profile_node_' + deletedId);
            localStorage.removeItem('profile_node_' + deletedId);
          } catch (_) {}

          data.forEach((n, i) => n.Ser = i + 1);

          pushHistory();
          buildTree();
          calculatePostings();
          if (typeof layoutAndRender === 'function') layoutAndRender();
          if (typeof renderParadeState === 'function') renderParadeState('list-box-content');

          if (typeof renderDataTable === 'function') {
            const container = document.getElementById('dataTableContainer');
            if (container) {
              const scrollTop = container.scrollTop;
              renderDataTable();
              container.scrollTop = scrollTop;
            }
          }

          try {
            const success = await saveDataToServer(data);
            return success;
          } catch (err) {
            console.error('Delete failed:', err);
            return false;
          }
        }
        return false;
      }
    });

    if (confirmed) {
      closeOverlay(true);
    }
  });
}

let _profilePageInitialized = false;
function initProfilePage() {
  if (_profilePageInitialized) return;
  if (!window.location.pathname.endsWith('profile.html')) return;
  if (!Array.isArray(window.data) || (!window.data.length && !window.APP_DATA_READY)) return;

  _profilePageInitialized = true;
  const urlParams = new URLSearchParams(window.location.search);
  const fromParam = urlParams.get('from') || urlParams.get('ref');
  const ref = document.referrer;
  const isSafeReturn = (u) => {
    if (!u) return false;
    try {
      const p = new URL(u, window.location.href);
      return p.origin === window.location.origin && !p.pathname.endsWith('profile.html');
    } catch (_) { return false; }
  };
  try {
    if (isSafeReturn(fromParam)) {
      sessionStorage.setItem('profile_return_url', fromParam);
    } else if (isSafeReturn(ref)) {
      sessionStorage.setItem('profile_return_url', ref);
    }
  } catch (_) {}

  const nodeId = urlParams.get('id');
  if (!nodeId) {
    alert('No profile ID specified.');
    window.location.href = 'orgchart.html';
    return;
  }

  let node = nodesById.get(nodeId);
  if (!node) {
    node = data.find(n =>
      (n.ID && n.ID.toLowerCase() === nodeId.toLowerCase()) ||
      (n["Army No"] && n["Army No"].toLowerCase() === nodeId.toLowerCase()) ||
      (n["Ser"] && n["Ser"].toLowerCase() === nodeId.toLowerCase())
    );
  }
  if (!node) {
    try {
      const stored = sessionStorage.getItem('profile_node_' + nodeId) || localStorage.getItem('profile_node_' + nodeId);
      if (stored) {
        node = JSON.parse(stored);
        if (node && !data.find(n => n.ID === node.ID)) {
          data.push(node);
        }
      }
    } catch (_) {}
  }
  if (!node) {
    alert('Profile not found.');
    window.location.href = 'orgchart.html';
    return;
  }

  openProfileOverlay(node);
}
window.initProfilePage = initProfilePage;

document.addEventListener('appDataReady', initProfilePage);
if (window.APP_DATA_READY) {
  initProfilePage();
}

// Shrink-wrap mobile profile header text column to its actual rendered line width
// so multi-line wrapped names center optically with the rank badge in the viewport.
function fitMobileProfileHeaderWidth() {
  const nameSection = document.querySelector('.profile-name-section');
  const nameEl = document.getElementById('ovName');
  const rankEl = document.getElementById('ovRank');
  const apptEl = document.getElementById('ovAppt');
  if (!nameSection || !nameEl) return;

  nameSection.style.width = '';
  if (window.innerWidth > 768 || document.getElementById('ovNameInput')) return;

  const measureTextEl = (el) => {
    if (!el || el.style.display === 'none' || !el.textContent.trim()) return 0;
    try {
      const range = document.createRange();
      range.selectNodeContents(el);
      const rects = range.getClientRects();
      let maxW = 0;
      for (let i = 0; i < rects.length; i++) {
        if (rects[i].width > maxW) maxW = rects[i].width;
      }
      return maxW;
    } catch (_) {
      return el.getBoundingClientRect().width || 0;
    }
  };

  const calBtn = document.getElementById('commitmentCalendarBtn');
  const maxLineW = Math.max(
    measureTextEl(nameEl),
    measureTextEl(rankEl),
    measureTextEl(apptEl),
    calBtn ? (calBtn.getBoundingClientRect().width || 0) : 0
  );
  if (maxLineW > 0) {
    nameSection.style.width = Math.ceil(maxLineW + 2) + 'px';
  }
}
window.fitMobileProfileHeaderWidth = fitMobileProfileHeaderWidth;

let _mobileProfileResizeTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(_mobileProfileResizeTimer);
  _mobileProfileResizeTimer = setTimeout(fitMobileProfileHeaderWidth, 120);
}, { passive: true });

// Open reusable Commitment Calendar for the currently viewed profile
(function bindCommitmentCalendarButton() {
  const btn = document.getElementById('commitmentCalendarBtn');
  if (!btn) return;
  btn.addEventListener('click', () => {
    if (!currentOverlayNode) return;
    const ownerId = (currentOverlayNode['Army No'] || currentOverlayNode.ID || '').trim();
    if (!ownerId) return;
    try {
      sessionStorage.setItem('calendar_profile_ctx_' + ownerId, JSON.stringify({
        ID: currentOverlayNode.ID || ownerId,
        'Army No': currentOverlayNode['Army No'] || ownerId,
        Rank: currentOverlayNode.Rank || '',
        Name: currentOverlayNode.Name || '',
        Appt: currentOverlayNode.Appt || '',
        Posting: currentOverlayNode.Posting || '',
        Photo: currentOverlayNode.Photo || '',
        'Date of Birth': currentOverlayNode['Date of Birth'] || '',
        'Joined Army': currentOverlayNode['Joined Army'] || '',
        'Retd Dt': currentOverlayNode['Retd Dt'] || ''
      }));
    } catch (_) {}
    const fromUrl = window.location.pathname + window.location.search;
    const params = new URLSearchParams({
      mode: 'profile',
      id: ownerId,
      from: fromUrl
    });
    window.location.href = 'calendar.html?' + params.toString();
  });
})();
