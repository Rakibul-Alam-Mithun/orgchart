/* ==========================================================================
   REUSABLE GOOGLE CALENDAR-STYLE ENGINE (calendar.js)
   Supports pluggable modes (?mode=profile&id=... | ?mode=unit&id=... | custom)
   ========================================================================== */
(function () {
  'use strict';

  const DEFAULT_CATEGORIES = [
    { id: 'course', label: 'Course', color: '#2563eb' },
    { id: 'cadre', label: 'Cadre', color: '#38bdf8' },
    { id: 'training', label: 'Training', color: '#dc2626' },
    { id: 'leave', label: 'Leave', color: '#2e9b6b' },
    { id: 'personal', label: 'Personal', color: '#d69029' },
    { id: 'others', label: 'Others', color: '#5a7a9a' }
  ];

  const LEAVE_TYPE_COLORS = {
    'P Lve': '#1f7a4c',
    'C Lve': '#2e9b6b',
    'Weekend': '#65a30d',
    'R Lve': '#48b878',
    'Joining Lve': '#196e63'
  };

  function resolveEventColor(catId, leaveType) {
    if (catId === 'leave' && leaveType && LEAVE_TYPE_COLORS[leaveType]) {
      return LEAVE_TYPE_COLORS[leaveType];
    }
    const catObj = DEFAULT_CATEGORIES.find(c => c.id === catId) || DEFAULT_CATEGORIES[0];
    return catObj.color;
  }

  const MONTHS = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];
  const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DAYS_SHORT = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

  /* ---------- Reusable Data Source Registry ---------- */
  const CalendarModes = {
    profile: {
      resolveHeader(ctx) {
        const person = ctx.person;
        return {
          title: (person && person.Name) ? person.Name : (ctx.ownerId || 'Commitment Calendar'),
          subtitle: (person && person.Rank) ? person.Rank : '',
          photo: (person && person.Photo && person.Photo.trim()) ? person.Photo.trim() : 'images/default.png'
        };
      },
      async loadEvents(ctx) {
        const res = await fetch('save_data.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'get_commitments', scope: 'profile', owner_id: ctx.ownerId })
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json || json.success !== true) {
          throw new Error((json && json.message) || 'Unable to load commitments');
        }
        if (json.profile && typeof json.profile === 'object') {
          ctx.person = Object.assign({}, ctx.person || {}, json.profile);
          try {
            sessionStorage.setItem('calendar_profile_ctx_' + ctx.ownerId, JSON.stringify(ctx.person));
          } catch (_) {}
          const hInfo = CalendarModes.profile.resolveHeader(ctx);
          const titleEl = document.getElementById('calHeaderTitle');
          const subEl = document.getElementById('calHeaderSubtitle');
          if (titleEl) titleEl.textContent = hInfo.title;
          if (subEl) subEl.textContent = hInfo.subtitle;
          renderOwnerCard();
        }
        if (Array.isArray(json.enabled_categories)) {
          applySavedCategories(json.enabled_categories);
        }
        if (json.view_settings && typeof json.view_settings === 'object') {
          applySavedViewSettings(json.view_settings);
        }
        return Array.isArray(json.commitments) ? json.commitments : [];
      },
      async saveEvent(ctx, commitment) {
        const res = await fetch('save_data.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'save_commitment', scope: 'profile', owner_id: ctx.ownerId, commitment })
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json || json.success !== true) {
          throw new Error((json && json.message) || 'Failed to save commitment');
        }
        return json.commitments || [];
      },
      async deleteEvent(ctx, id) {
        const res = await fetch('save_data.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'delete_commitment', scope: 'profile', owner_id: ctx.ownerId, id })
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json || json.success !== true) {
          throw new Error((json && json.message) || 'Failed to delete commitment');
        }
        return json.commitments || [];
      }
    },
    org: {
      resolveHeader(ctx) {
        return {
          title: ctx.customTitle || 'Calendar',
          subtitle: ''
        };
      },
      async loadEvents(ctx) {
        return CalendarModes.shared.loadEvents({ ...ctx, mode: 'org', ownerId: ctx.ownerId || 'organization' });
      },
      async saveEvent(ctx, commitment) {
        return CalendarModes.shared.saveEvent({ ...ctx, mode: 'org', ownerId: ctx.ownerId || 'organization' }, commitment);
      },
      async deleteEvent(ctx, id) {
        return CalendarModes.shared.deleteEvent({ ...ctx, mode: 'org', ownerId: ctx.ownerId || 'organization' }, id);
      }
    },
    shared: {
      resolveHeader(ctx) {
        return {
          title: ctx.customTitle || 'Calendar',
          subtitle: ctx.ownerId || 'Shared Schedule'
        };
      },
      async loadEvents(ctx) {
        const res = await fetch('save_data.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'get_commitments', scope: ctx.mode, owner_id: ctx.ownerId || ctx.mode })
        });
        const json = await res.json().catch(() => ({}));
        if (json && Array.isArray(json.enabled_categories)) {
          applySavedCategories(json.enabled_categories);
        }
        if (json && json.view_settings && typeof json.view_settings === 'object') {
          applySavedViewSettings(json.view_settings);
        }
        return (res.ok && json && json.success && Array.isArray(json.commitments)) ? json.commitments : [];
      },
      async saveEvent(ctx, commitment) {
        const res = await fetch('save_data.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'save_commitment', scope: ctx.mode, owner_id: ctx.ownerId || ctx.mode, commitment })
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json || json.success !== true) throw new Error((json && json.message) || 'Failed to save');
        return json.commitments || [];
      },
      async deleteEvent(ctx, id) {
        const res = await fetch('save_data.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'delete_commitment', scope: ctx.mode, owner_id: ctx.ownerId || ctx.mode, id })
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json || json.success !== true) throw new Error((json && json.message) || 'Failed to delete');
        return json.commitments || [];
      }
    }
  };

  /* ---------- Date Helpers ---------- */
  function pad2(n) { return String(n).padStart(2, '0'); }
  function toIsoDate(d) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }
  function parseIsoDate(str) {
    if (!str) return null;
    const m = String(str).trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }
  function parseProfileDate(raw) {
    if (!raw) return null;
    const s = String(raw).trim();
    if (!s) return null;
    let m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
    if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
    m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    const monthNames = {
      jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2,
      apr: 3, april: 3, may: 4, jun: 5, june: 5, jul: 6, july: 6,
      aug: 7, august: 7, sep: 8, sept: 8, september: 8,
      oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11
    };
    m = s.match(/^(\d{1,2})[\s,-]+([A-Za-z]+)[\s,-]+(\d{4})$/);
    if (m && monthNames[m[2].toLowerCase()] !== undefined) {
      return new Date(Number(m[3]), monthNames[m[2].toLowerCase()], Number(m[1]));
    }
    m = s.match(/^([A-Za-z]+)[\s,-]+(\d{1,2})[\s,-]+(\d{4})$/);
    if (m && monthNames[m[1].toLowerCase()] !== undefined) {
      return new Date(Number(m[3]), monthNames[m[1].toLowerCase()], Number(m[2]));
    }
    return null;
  }
  function addDays(d, n) { const r = new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); return r; }
  function startOfWeek(d) { return addDays(d, -d.getDay()); }
  function formatTime12(hhmm) {
    if (!hhmm) return '';
    const [hStr, mStr] = hhmm.split(':');
    const h = Number(hStr);
    const m = Number(mStr || 0);
    const ampm = h >= 12 ? 'pm' : 'am';
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return m === 0 ? `${h12}${ampm}` : `${h12}:${pad2(m)}${ampm}`;
  }
  function timeToMinutes(hhmm) {
    if (!hhmm) return 540;
    const [h, m] = hhmm.split(':').map(Number);
    return (isNaN(h) ? 9 : h) * 60 + (isNaN(m) ? 0 : m);
  }
  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* ---------- App State ---------- */
  const today = new Date();
  const todayIso = toIsoDate(today);

  const state = {
    mode: 'profile',
    ownerId: '',
    customTitle: '',
    returnUrl: '',
    person: null,
    view: 'month', // 'month' | 'week' | 'day' | 'schedule'
    cursorDate: new Date(today.getFullYear(), today.getMonth(), today.getDate()),
    miniDate: new Date(today.getFullYear(), today.getMonth(), 1),
    searchQuery: '',
    enabledCategories: new Set(DEFAULT_CATEGORIES.map(c => c.id)),
    viewSettings: null,
    settingsOpen: false,
    events: [],
    derivedMilestones: [],
    draftEvent: null,
    draggingEventId: null
  };

  const RANK_GROUPS = [
    { id: 'officers', label: 'Officers' },
    { id: 'jco', label: 'JCO' },
    { id: 'or', label: 'Other Ranks' }
  ];

  const MILESTONE_SETTINGS_META = [
    { key: 'birthday', label: 'Birthdays' },
    { key: 'joined', label: 'Joined Army' },
    { key: 'retirement', label: 'Retirement Date' }
  ];

  const LEAVE_TYPE_LIST = Object.keys(LEAVE_TYPE_COLORS);

  function getDefaultViewSettings() {
    const allRanks = ['officers', 'jco', 'or'];
    const categories = {};
    DEFAULT_CATEGORIES.forEach(c => { categories[c.id] = allRanks.slice(); });
    return {
      categories,
      leaveTypes: LEAVE_TYPE_LIST.slice(),
      milestones: {
        birthday: { enabled: true, ranks: allRanks.slice() },
        joined: { enabled: true, ranks: allRanks.slice() },
        retirement: { enabled: true, ranks: allRanks.slice() }
      },
      defaultView: 'month'
    };
  }

  function normalizeViewSettings(raw) {
    const def = getDefaultViewSettings();
    if (!raw || typeof raw !== 'object') return def;
    const validRanks = ['officers', 'jco', 'or'];

    const categories = {};
    DEFAULT_CATEGORIES.forEach(c => {
      const arr = raw.categories && Array.isArray(raw.categories[c.id]) ? raw.categories[c.id] : null;
      categories[c.id] = arr ? arr.filter(r => validRanks.includes(r)) : def.categories[c.id].slice();
    });

    const leaveTypes = Array.isArray(raw.leaveTypes)
      ? raw.leaveTypes.filter(lt => LEAVE_TYPE_LIST.includes(lt))
      : def.leaveTypes.slice();

    const milestonesSrc = (raw.milestones && typeof raw.milestones === 'object') ? raw.milestones : raw;
    const milestones = {};
    MILESTONE_SETTINGS_META.forEach(({ key }) => {
      const item = milestonesSrc[key];
      if (item && typeof item === 'object') {
        const ranks = Array.isArray(item.ranks)
          ? item.ranks.filter(r => validRanks.includes(r))
          : def.milestones[key].ranks.slice();
        milestones[key] = { enabled: item.enabled !== false, ranks };
      } else {
        milestones[key] = def.milestones[key];
      }
    });

    const validViews = ['month', 'week', 'day', 'schedule'];
    const defaultView = validViews.includes(raw.defaultView) ? raw.defaultView : 'month';

    return { categories, leaveTypes, milestones, defaultView };
  }

  function classifyRankGroup(rankStr) {
    const cleaned = String(rankStr || '')
      .replace(/\([^)]*\)/g, ' ')
      .toLowerCase()
      .replace(/[._-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned) return 'or';

    // Check JCO first so Honorary Lieutenant / Honorary Captain are never matched as Officers
    const jcoRanks = new Set([
      'jco', 'junior commissioned officer',
      'wo', 'warrant officer',
      'swo', 'senior warrant officer',
      'mwo', 'master warrant officer',
      'hon lt', 'hony lt', 'honorary lt', 'honorary lieutenant',
      'hon capt', 'hony capt', 'hon cpt', 'hony cpt', 'honorary capt', 'honorary captain'
    ]);
    if (jcoRanks.has(cleaned)) return 'jco';

    const officerRanks = new Set([
      '2lt', '2 lt', '2nd lt', '2nd lieutenant', 'second lieutenant',
      'lt', 'lieut', 'lieutenant',
      'capt', 'cpt', 'captain',
      'maj', 'major',
      'lt col', 'ltcol', 'lieut col', 'lieutenant colonel',
      'col', 'colonel',
      'brig', 'brig gen', 'bgen', 'brigadier', 'brigadier general',
      'maj gen', 'mgen', 'major general',
      'lt gen', 'lgen', 'lieut gen', 'lieutenant general',
      'gen', 'general'
    ]);
    if (officerRanks.has(cleaned)) return 'officers';

    return 'or';
  }

  function getViewSettingsStorageKey() {
    let userKey = 'anon';
    try { userKey = sessionStorage.getItem('auth_username') || 'anon'; } catch (_) {}
    return `cal_view_settings_${userKey}_${state.mode}`;
  }

  function applySavedViewSettings(raw) {
    state.viewSettings = normalizeViewSettings(raw);
    try {
      localStorage.setItem(getViewSettingsStorageKey(), JSON.stringify(state.viewSettings));
    } catch (_) {}
    if (state.viewSettings.defaultView && !state._userChangedView) {
      state.view = state.viewSettings.defaultView;
      const sel = document.getElementById('calViewSelect');
      if (sel) sel.value = state.view;
    }
  }

  function loadLocalViewSettings() {
    state.viewSettings = getDefaultViewSettings();
    try {
      const raw = localStorage.getItem(getViewSettingsStorageKey());
      if (raw) state.viewSettings = normalizeViewSettings(JSON.parse(raw));
    } catch (_) {}
    if (state.viewSettings.defaultView) {
      state.view = state.viewSettings.defaultView;
      const sel = document.getElementById('calViewSelect');
      if (sel) sel.value = state.view;
    }
  }

  function persistViewSettings() {
    try {
      localStorage.setItem(getViewSettingsStorageKey(), JSON.stringify(state.viewSettings));
    } catch (_) {}
    fetch('save_data.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'save_calendar_prefs', scope: state.mode, view_settings: state.viewSettings })
    }).catch(() => {});
  }

  function isMilestoneAllowed(key, person) {
    const ms = state.viewSettings && state.viewSettings.milestones;
    const cfg = (ms && ms[key]) || { enabled: true, ranks: ['officers', 'jco', 'or'] };
    if (!cfg.enabled) return false;
    if (state.mode === 'profile') return true;
    const grp = classifyRankGroup(person && person.Rank);
    return Array.isArray(cfg.ranks) && cfg.ranks.includes(grp);
  }

  function isEventAllowedBySettings(evt, cat) {
    const vs = state.viewSettings || getDefaultViewSettings();
    if (cat === 'leave' && evt.leave_type && Array.isArray(vs.leaveTypes)) {
      if (!vs.leaveTypes.includes(evt.leave_type)) return false;
    }
    if (state.mode === 'profile') return true;
    const allowedRanks = vs.categories && Array.isArray(vs.categories[cat]) ? vs.categories[cat] : ['officers', 'jco', 'or'];
    if (allowedRanks.length === 0) return false;
    const rankStr = evt.owner_rank || '';
    if (rankStr) {
      const grp = classifyRankGroup(rankStr);
      if (!allowedRanks.includes(grp)) return false;
    }
    return true;
  }

  function getCategoryPrefStorageKey() {
    let userKey = 'anon';
    try {
      userKey = sessionStorage.getItem('auth_username') || 'anon';
    } catch (_) {}
    return `cal_enabled_cats_${userKey}_${state.mode}`;
  }

  function applySavedCategories(list) {
    if (!Array.isArray(list)) return;
    const validIds = new Set(DEFAULT_CATEGORIES.map(c => c.id));
    state.enabledCategories = new Set(list.filter(id => validIds.has(id)));
    try {
      localStorage.setItem(getCategoryPrefStorageKey(), JSON.stringify(Array.from(state.enabledCategories)));
    } catch (_) {}
    renderCategories();
  }

  function loadLocalCategoryPrefs() {
    try {
      const raw = localStorage.getItem(getCategoryPrefStorageKey());
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const validIds = new Set(DEFAULT_CATEGORIES.map(c => c.id));
          state.enabledCategories = new Set(parsed.filter(id => validIds.has(id)));
        }
      }
    } catch (_) {}
  }

  function persistCategoryPrefs() {
    const arr = Array.from(state.enabledCategories);
    try {
      localStorage.setItem(getCategoryPrefStorageKey(), JSON.stringify(arr));
    } catch (_) {}
    fetch('save_data.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'save_calendar_prefs', scope: state.mode, enabled_categories: arr })
    }).catch(() => {});
  }

  function syncHeaderBrandVisibility() {
    const brand = document.querySelector('.gcal-brand');
    const workspace = document.getElementById('calWorkspace');
    if (!brand || !workspace) return;
    if (state.mode === 'profile') {
      const isSidebarOpen = !workspace.classList.contains('sidebar-collapsed');
      brand.style.display = isSidebarOpen ? 'none' : '';
    } else {
      brand.style.display = '';
    }
  }

  function getAdapter() {
    return CalendarModes[state.mode] || CalendarModes.shared;
  }

  function showToast(msg, isError = false) {
    const el = document.getElementById('calToast');
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle('is-error', !!isError);
    el.classList.add('show');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.remove('show'), isError ? 3400 : 2200);
  }

  /* ---------- Auto-Derived Profile Personal Events (DOB, Joined Army, Retirement) ---------- */
  function buildProfileMilestones(person, year) {
    if (!person) return [];
    const list = [];
    const personalCat = DEFAULT_CATEGORIES.find(c => c.id === 'personal') || { id: 'personal', color: '#d69029' };
    const nameSuffix = person.Name ? ` — ${person.Name}` : '';

    const dob = parseProfileDate(person['Date of Birth']);
    if (dob && isMilestoneAllowed('birthday', person)) {
      [year - 1, year, year + 1].forEach(y => {
        const bday = new Date(y, dob.getMonth(), dob.getDate());
        const iso = toIsoDate(bday);
        list.push({
          id: `milestone_dob_${y}`,
          title: person.Name ? `Birthday: ${person.Name}` : 'Birthday',
          category: 'personal',
          color: personalCat.color,
          all_day: true,
          start_date: iso,
          end_date: iso,
          start_time: '',
          end_time: '',
          location: '',
          notes: `Date of Birth: ${person['Date of Birth']}`,
          readonly: true
        });
      });
    }

    const joined = parseProfileDate(person['Joined Army']);
    if (joined && isMilestoneAllowed('joined', person)) {
      const iso = toIsoDate(joined);
      list.push({
        id: 'milestone_joined',
        title: `Joined Army${nameSuffix}`,
        category: 'personal',
        color: personalCat.color,
        all_day: true,
        start_date: iso,
        end_date: iso,
        start_time: '',
        end_time: '',
        location: '',
        notes: `Joined Army: ${person['Joined Army']}`,
        readonly: true
      });
    }

    const retd = parseProfileDate(person['Retd Dt']);
    if (retd && isMilestoneAllowed('retirement', person)) {
      const iso = toIsoDate(retd);
      list.push({
        id: 'milestone_retd',
        title: `Retirement Date${nameSuffix}`,
        category: 'personal',
        color: personalCat.color,
        all_day: true,
        start_date: iso,
        end_date: iso,
        start_time: '',
        end_time: '',
        location: '',
        notes: `Scheduled Retirement Date: ${person['Retd Dt']}`,
        readonly: true
      });
    }
    return list;
  }

  function getVisibleEvents() {
    const viewYear = state.cursorDate.getFullYear();
    const milestones = state.mode === 'profile' ? buildProfileMilestones(state.person, viewYear) : [];
    const all = state.events.concat(milestones);
    const q = state.searchQuery.trim().toLowerCase();

    const filtered = all.filter(evt => {
      if (state.draggingEventId && state.draftEvent && evt.id === state.draggingEventId) return false;
      const rawCat = evt.category || 'others';
      const cat = DEFAULT_CATEGORIES.some(c => c.id === rawCat) ? rawCat : 'others';
      if (!state.enabledCategories.has(cat)) return false;
      if (!isEventAllowedBySettings(evt, cat)) return false;
      return true;
    }).map(evt => {
      if (!q) return evt;
      const rawCat = evt.category || 'others';
      const cat = DEFAULT_CATEGORIES.some(c => c.id === rawCat) ? rawCat : 'others';
      const catObj = DEFAULT_CATEGORIES.find(c => c.id === cat);
      const hay = `${evt.title || ''} ${evt.location || ''} ${evt.notes || ''} ${cat} ${catObj ? catObj.label : ''} ${evt.leave_type || ''} ${evt.start_date || ''}`.toLowerCase();
      return hay.includes(q) ? evt : Object.assign({}, evt, { _searchDimmed: true });
    });

    if (state.draftEvent) {
      filtered.push(state.draftEvent);
    }
    return filtered;
  }

  function eventsForDate(iso, allEvents) {
    return allEvents.filter(e => e.start_date <= iso && (e.end_date || e.start_date) >= iso)
      .sort((a, b) => {
        if (a.all_day !== b.all_day) return a.all_day ? -1 : 1;
        return (a.start_time || '').localeCompare(b.start_time || '');
      });
  }

  /* ---------- Sidebar: Owner Card, Mini Calendar, Categories ---------- */
  function renderOwnerCard() {
    const card = document.getElementById('calOwnerCard');
    if (!card) return;
    if (state.mode !== 'profile' || !state.person) {
      card.style.display = 'none';
      return;
    }
    const p = state.person;
    const photo = (p.Photo && p.Photo.trim()) ? p.Photo.trim() : 'images/default.png';
    const fullName = `${p.Rank ? p.Rank + ' ' : ''}${p.Name || ''}`.trim() || state.ownerId;
    const sub = [p['Army No'] || p.ID, p.Appt].filter(Boolean).join(' · ');
    card.innerHTML = `
      <img class="gcal-owner-avatar" src="${escapeHtml(photo)}" alt="${escapeHtml(fullName)}" onerror="this.onerror=null;this.src='images/default.png';" />
      <div class="gcal-owner-info">
        <div class="gcal-owner-name" title="${escapeHtml(fullName)}">${escapeHtml(fullName)}</div>
        <div class="gcal-owner-sub" title="${escapeHtml(sub)}">${escapeHtml(sub)}</div>
      </div>`;
    card.style.display = 'flex';
  }

  function renderCategories() {
    const list = document.getElementById('calCategoryList');
    const select = document.getElementById('evtCategory');
    if (list) {
      const visibleCategories = DEFAULT_CATEGORIES.filter(c => state.mode === 'profile' || !c.readonly);
      list.innerHTML = visibleCategories.map(c => {
        const checked = state.enabledCategories.has(c.id) ? 'checked' : '';
        return `<label class="gcal-cat-item" style="--cat-color:${c.color};">
          <input type="checkbox" data-cat-id="${c.id}" ${checked} />
          <span>${escapeHtml(c.label)}</span>
        </label>`;
      }).join('');
    }
    if (select && select.options.length === 0) {
      DEFAULT_CATEGORIES.filter(c => !c.readonly).forEach(c => {
        const opt = document.createElement('option');
        opt.value = c.id;
        opt.textContent = c.label;
        select.appendChild(opt);
      });
    }
  }

  function renderMiniCalendar() {
    const titleEl = document.getElementById('calMiniTitle');
    const gridEl = document.getElementById('calMiniGrid');
    if (!titleEl || !gridEl) return;

    const year = state.miniDate.getFullYear();
    const month = state.miniDate.getMonth();
    titleEl.textContent = `${MONTHS[month]} ${year}`;

    const firstDay = new Date(year, month, 1);
    const start = startOfWeek(firstDay);
    const visibleEvts = getVisibleEvents();
    const selectedIso = toIsoDate(state.cursorDate);

    let html = '';
    for (let i = 0; i < 42; i++) {
      const d = addDays(start, i);
      const iso = toIsoDate(d);
      const isOther = d.getMonth() !== month;
      const isToday = iso === todayIso;
      const isSel = iso === selectedIso;
      const hasEv = visibleEvts.some(e => e.start_date <= iso && (e.end_date || e.start_date) >= iso);
      html += `<button type="button" class="gcal-mini-day${isOther ? ' is-other' : ''}${isToday ? ' is-today' : ''}${isSel ? ' is-selected' : ''}${hasEv ? ' has-events' : ''}" data-mini-iso="${iso}">${d.getDate()}</button>`;
    }
    gridEl.innerHTML = html;
  }

  /* ---------- Main Views: Month / Week / Day / Schedule ---------- */
  function updatePeriodTitle() {
    const el = document.getElementById('calPeriodTitle');
    if (!el) return;
    const d = state.cursorDate;
    if (state.view === 'month') {
      el.textContent = `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
    } else if (state.view === 'week') {
      const s = startOfWeek(d);
      const e = addDays(s, 6);
      el.textContent = s.getMonth() === e.getMonth()
        ? `${MONTHS[s.getMonth()]} ${s.getFullYear()}`
        : `${MONTHS_SHORT[s.getMonth()]} – ${MONTHS_SHORT[e.getMonth()]} ${e.getFullYear()}`;
    } else if (state.view === 'day') {
      el.textContent = `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
    } else {
      el.textContent = `Schedule · ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
    }
  }

  function renderMonthView(container, allEvents) {
    const year = state.cursorDate.getFullYear();
    const month = state.cursorDate.getMonth();
    const first = new Date(year, month, 1);
    const start = startOfWeek(first);
    const maxLanes = window.innerWidth <= 768 ? 2 : 3;

    let html = '<div class="gcal-month-header">';
    DAYS_SHORT.forEach(dow => { html += `<div class="gcal-month-weekday">${dow}</div>`; });
    html += '</div><div class="gcal-month-weeks">';

    for (let w = 0; w < 6; w++) {
      const weekDays = [];
      let bgHtml = '';
      for (let col = 0; col < 7; col++) {
        const d = addDays(start, w * 7 + col);
        const iso = toIsoDate(d);
        weekDays.push(iso);
        const isOther = d.getMonth() !== month;
        const isToday = iso === todayIso;
        const dayNumLabel = (d.getDate() === 1) ? `${MONTHS_SHORT[d.getMonth()]} 1` : String(d.getDate());
        bgHtml += `<div class="gcal-day-cell${isOther ? ' is-other-month' : ''}${isToday ? ' is-today' : ''}" data-day-iso="${iso}">
          <div class="gcal-day-num-row"><span class="gcal-day-num">${dayNumLabel}</span></div>
        </div>`;
      }

      const weekStartIso = weekDays[0];
      const weekEndIso = weekDays[6];

      // Gather events overlapping this week; sort longer spanning bars first so they pack cleanly
      const weekEvts = allEvents
        .filter(e => e.start_date <= weekEndIso && (e.end_date || e.start_date) >= weekStartIso)
        .sort((a, b) => {
          if (a.isDraft !== b.isDraft) return a.isDraft ? 1 : -1;
          const aSpan = (a.end_date || a.start_date) > a.start_date ? 1 : 0;
          const bSpan = (b.end_date || b.start_date) > b.start_date ? 1 : 0;
          if (aSpan !== bSpan) return bSpan - aSpan;
          if (a.start_date !== b.start_date) return a.start_date.localeCompare(b.start_date);
          return (b.end_date || b.start_date).localeCompare(a.end_date || a.start_date);
        });

      const lanes = []; // lanes[laneIdx] = array of 7 booleans
      const overflowByCol = [0, 0, 0, 0, 0, 0, 0];
      let barsHtml = '';

      weekEvts.forEach(ev => {
        const evEnd = ev.end_date || ev.start_date;
        const clampedStart = ev.start_date < weekStartIso ? weekStartIso : ev.start_date;
        const clampedEnd = evEnd > weekEndIso ? weekEndIso : evEnd;
        const startCol = weekDays.indexOf(clampedStart);
        const endCol = weekDays.indexOf(clampedEnd);
        if (startCol === -1 || endCol === -1) return;

        // Find first free lane across [startCol .. endCol]
        let placedLane = -1;
        for (let l = 0; l < lanes.length; l++) {
          let free = true;
          for (let c = startCol; c <= endCol; c++) {
            if (lanes[l][c]) { free = false; break; }
          }
          if (free) { placedLane = l; break; }
        }
        if (placedLane === -1) {
          placedLane = lanes.length;
          lanes.push([false, false, false, false, false, false, false]);
        }

        // Always show live draft/drag shadow even if lanes are full; otherwise respect maxLanes
        if (placedLane >= maxLanes && !ev.isDraft) {
          for (let c = startCol; c <= endCol; c++) overflowByCol[c]++;
          return;
        }
        for (let c = startCol; c <= endCol; c++) lanes[placedLane][c] = true;

        const isMulti = evEnd > ev.start_date;
        const contLeft = isMulti && ev.start_date < weekStartIso;
        const contRight = isMulti && evEnd > weekEndIso;
        const isTimed = !ev.all_day && !isMulti;
        const isDragSrc = state.draggingEventId && ev.id === state.draggingEventId;
        const cls = `gcal-evt-pill gcal-month-span-bar${ev.isDraft ? ' is-draft-event' : ''}${ev._searchDimmed ? ' is-search-dimmed' : ''}${isDragSrc ? ' gcal-is-dragging-source' : ''}${isTimed ? ' is-timed' : ''}${contLeft ? ' span-cont-left' : ''}${contRight ? ' span-cont-right' : ''}`;
        const gridPos = `grid-column:${startCol + 1} / span ${endCol - startCol + 1}; grid-row:${placedLane + 1};`;

        if (isTimed) {
          barsHtml += `<button type="button" class="${cls}" style="${gridPos} --evt-color:${escapeHtml(ev.color || '#4c8bf5')};" data-evt-id="${escapeHtml(ev.id)}">
            <span class="gcal-evt-dot"></span>
            <span class="gcal-evt-time">${escapeHtml(formatTime12(ev.start_time))}</span>
            <span class="gcal-evt-title-txt">${escapeHtml(ev.title)}</span>
          </button>`;
        } else {
          const leftHandle = (!ev.readonly && !ev.isDraft && !contLeft) ? `<span class="gcal-resize-h left" data-resize-evt="${escapeHtml(ev.id)}" data-resize-edge="start" title="Drag to change start date"></span>` : '';
          const rightHandle = (!ev.readonly && !ev.isDraft && !contRight) ? `<span class="gcal-resize-h right" data-resize-evt="${escapeHtml(ev.id)}" data-resize-edge="end" title="Drag to change end date"></span>` : '';
          barsHtml += `<button type="button" class="${cls}" style="${gridPos} --evt-color:${escapeHtml(ev.color || '#4c8bf5')};" data-evt-id="${escapeHtml(ev.id)}">
            ${leftHandle}<span class="gcal-evt-title-txt">${escapeHtml(ev.title)}</span>${rightHandle}
          </button>`;
        }
      });

      for (let c = 0; c < 7; c++) {
        if (overflowByCol[c] > 0) {
          barsHtml += `<button type="button" class="gcal-more-link" style="grid-column:${c + 1}; grid-row:${maxLanes + 1};" data-more-iso="${weekDays[c]}">${overflowByCol[c]} more</button>`;
        }
      }

      html += `<div class="gcal-week-row">
        <div class="gcal-week-bg">${bgHtml}</div>
        <div class="gcal-week-events-grid">${barsHtml}</div>
      </div>`;
    }
    html += '</div>';
    container.innerHTML = html;
  }

  function renderTimeGridView(container, allEvents, numDays) {
    const start = numDays === 7 ? startOfWeek(state.cursorDate) : new Date(state.cursorDate);
    const days = [];
    for (let i = 0; i < numDays; i++) days.push(addDays(start, i));

    const tzOffsetMin = -today.getTimezoneOffset();
    const tzSign = tzOffsetMin >= 0 ? '+' : '-';
    const tzHrs = Math.floor(Math.abs(tzOffsetMin) / 60);
    const tzLabel = `GMT${tzSign}${tzHrs}`;

    const firstIso = toIsoDate(days[0]);
    const lastIso = toIsoDate(days[days.length - 1]);

    let headHtml = `<div class="gcal-timegrid-header" style="--day-cols:${numDays};"><div class="gcal-tz-cell">${tzLabel}</div>`;
    let allDayBgCols = '';

    days.forEach(d => {
      const iso = toIsoDate(d);
      const isToday = iso === todayIso;
      headHtml += `<div class="gcal-tg-day-head${isToday ? ' is-today' : ''}">
        <div class="gcal-tg-dow">${DAYS_SHORT[d.getDay()]}</div>
        <div class="gcal-tg-date">${d.getDate()}</div>
      </div>`;
      allDayBgCols += `<div class="gcal-allday-bg-cell" data-day-iso="${iso}"></div>`;
    });
    headHtml += '</div>';

    // Collect unique all-day / multi-day events overlapping this visible range and pack into continuous spanning lanes
    const spanEvents = allEvents
      .filter(e => (e.all_day || (e.end_date && e.end_date > e.start_date)) && e.start_date <= lastIso && (e.end_date || e.start_date) >= firstIso)
      .sort((a, b) => {
        if (a.start_date !== b.start_date) return a.start_date.localeCompare(b.start_date);
        return (b.end_date || b.start_date).localeCompare(a.end_date || a.start_date);
      });

    const lanes = []; // Each lane stores the last occupied column index (0-based)
    let spanBarsHtml = '';
    spanEvents.forEach(ev => {
      const evEnd = ev.end_date || ev.start_date;
      const clampedStart = ev.start_date < firstIso ? firstIso : ev.start_date;
      const clampedEnd = evEnd > lastIso ? lastIso : evEnd;
      const startIdx = days.findIndex(d => toIsoDate(d) === clampedStart);
      const endIdx = days.findIndex(d => toIsoDate(d) === clampedEnd);
      if (startIdx === -1 || endIdx === -1) return;

      let laneIdx = lanes.findIndex(lastCol => lastCol < startIdx);
      if (laneIdx === -1) {
        laneIdx = lanes.length;
        lanes.push(endIdx);
      } else {
        lanes[laneIdx] = endIdx;
      }

      const contLeft = ev.start_date < firstIso;
      const contRight = evEnd > lastIso;
      const leftHandle = (!ev.readonly && !ev.isDraft && !contLeft) ? `<span class="gcal-resize-h left" data-resize-evt="${escapeHtml(ev.id)}" data-resize-edge="start" title="Drag to change start date"></span>` : '';
      const rightHandle = (!ev.readonly && !ev.isDraft && !contRight) ? `<span class="gcal-resize-h right" data-resize-evt="${escapeHtml(ev.id)}" data-resize-edge="end" title="Drag to change end date"></span>` : '';
      const isDragSrc = state.draggingEventId && ev.id === state.draggingEventId;
      const cls = `gcal-evt-pill gcal-allday-span-bar${ev.isDraft ? ' is-draft-event' : ''}${ev._searchDimmed ? ' is-search-dimmed' : ''}${isDragSrc ? ' gcal-is-dragging-source' : ''}${contLeft ? ' span-cont-left' : ''}${contRight ? ' span-cont-right' : ''}`;

      spanBarsHtml += `<button type="button" class="${cls}" style="grid-column:${startIdx + 1} / span ${endIdx - startIdx + 1}; grid-row:${laneIdx + 1}; --evt-color:${escapeHtml(ev.color || '#4c8bf5')};" data-evt-id="${escapeHtml(ev.id)}">
        ${leftHandle}<span class="gcal-evt-title-txt">${escapeHtml(ev.title)}</span>${rightHandle}
      </button>`;
    });

    const allDayMinH = Math.max(30, lanes.length * 24 + 8);
    const allDayHtml = `<div class="gcal-allday-row" style="--day-cols:${numDays}; min-height:${allDayMinH}px;">
      <div class="gcal-tz-cell"></div>
      <div class="gcal-allday-track" style="--day-cols:${numDays};">
        <div class="gcal-allday-bg" style="--day-cols:${numDays};">${allDayBgCols}</div>
        <div class="gcal-allday-lanes" style="--day-cols:${numDays};">${spanBarsHtml}</div>
      </div>
    </div>`;

    let hoursHtml = '<div class="gcal-hours-col">';
    for (let h = 0; h < 24; h++) {
      const lbl = h === 0 ? '' : (h < 12 ? `${h} AM` : (h === 12 ? '12 PM' : `${h - 12} PM`));
      hoursHtml += `<div class="gcal-hour-label">${lbl}</div>`;
    }
    hoursHtml += '</div>';

    const nowMins = today.getHours() * 60 + today.getMinutes();
    const nowTopPx = (nowMins / 60) * 48;

    let colsHtml = '';
    days.forEach(d => {
      const iso = toIsoDate(d);
      const timedEvts = eventsForDate(iso, allEvents).filter(e => !e.all_day && (!e.end_date || e.end_date === e.start_date));
      let blocks = '';
      timedEvts.forEach(ev => {
        const sMin = timeToMinutes(ev.start_time || '09:00');
        const eMin = Math.max(sMin + 30, timeToMinutes(ev.end_time || '10:00'));
        const top = (sMin / 60) * 48;
        const height = Math.max(22, ((eMin - sMin) / 60) * 48);
        const topH = (!ev.readonly && !ev.isDraft) ? `<span class="gcal-resize-v top" data-resize-time-evt="${escapeHtml(ev.id)}" data-resize-edge="top" title="Drag to adjust start time"></span>` : '';
        const botH = (!ev.readonly && !ev.isDraft) ? `<span class="gcal-resize-v bottom" data-resize-time-evt="${escapeHtml(ev.id)}" data-resize-edge="bottom" title="Drag to adjust end time"></span>` : '';
        blocks += `<div class="gcal-timed-block${ev.isDraft ? ' is-draft-event' : ''}${ev._searchDimmed ? ' is-search-dimmed' : ''}" style="top:${top}px; height:${height}px; --evt-color:${escapeHtml(ev.color || '#4c8bf5')};" data-evt-id="${escapeHtml(ev.id)}">
          ${topH}
          <div style="font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(ev.title)}</div>
          <div class="gcal-timed-block-range" style="font-size:10.5px; opacity:0.9;">${escapeHtml(formatTime12(ev.start_time))} – ${escapeHtml(formatTime12(ev.end_time))}</div>
          ${botH}
        </div>`;
      });
      const nowLine = iso === todayIso ? `<div class="gcal-now-line" style="top:${nowTopPx}px;"></div>` : '';
      colsHtml += `<div class="gcal-tg-col" data-tg-iso="${iso}">${blocks}${nowLine}</div>`;
    });

    container.innerHTML = `<div class="gcal-timegrid-wrap">
      ${headHtml}
      ${allDayHtml}
      <div class="gcal-timegrid-scroll" id="calTimeGridScroll">
        <div class="gcal-timegrid-body" style="--day-cols:${numDays};">${hoursHtml}${colsHtml}</div>
      </div>
    </div>`;

    const scrollEl = document.getElementById('calTimeGridScroll');
    if (scrollEl) scrollEl.scrollTop = Math.max(0, 7 * 48); // Scroll to 7 AM
  }

  function renderScheduleView(container, allEvents) {
    const sorted = allEvents.slice().sort((a, b) => {
      if (a.start_date !== b.start_date) return a.start_date.localeCompare(b.start_date);
      return (a.start_time || '').localeCompare(b.start_time || '');
    });

    if (sorted.length === 0) {
      container.innerHTML = '<div class="gcal-schedule-wrap"><div class="gcal-schedule-empty">No commitments scheduled. Click <strong>+ Create</strong> to add one.</div></div>';
      return;
    }

    const grouped = new Map();
    sorted.forEach(ev => {
      if (!grouped.has(ev.start_date)) grouped.set(ev.start_date, []);
      grouped.get(ev.start_date).push(ev);
    });

    let html = '<div class="gcal-schedule-wrap">';
    grouped.forEach((list, iso) => {
      const d = parseIsoDate(iso);
      const isToday = iso === todayIso;
      const itemsHtml = list.map(ev => {
        const timeTxt = ev.all_day
          ? (ev.end_date && ev.end_date > ev.start_date ? `Until ${ev.end_date}` : 'All day')
          : `${formatTime12(ev.start_time)} – ${formatTime12(ev.end_time)}`;
        return `<div class="gcal-schedule-item" data-evt-id="${escapeHtml(ev.id)}">
          <span class="gcal-evt-dot" style="--evt-color:${escapeHtml(ev.color || '#4c8bf5')}; width:10px; height:10px;"></span>
          <span class="gcal-schedule-time">${escapeHtml(timeTxt)}</span>
          <div style="min-width:0; flex:1;">
            <div style="font-weight:600; font-size:13.5px; color:#fff;">${escapeHtml(ev.title)}</div>
            ${ev.location ? `<div style="font-size:11.5px; color:var(--gcal-muted);">${escapeHtml(ev.location)}</div>` : ''}
          </div>
        </div>`;
      }).join('');

      html += `<div class="gcal-schedule-day${isToday ? ' is-today' : ''}">
        <div class="gcal-schedule-date">
          <span class="gcal-schedule-daynum">${d ? d.getDate() : ''}</span>
          <span class="gcal-schedule-meta">${d ? `${MONTHS_SHORT[d.getMonth()]}, ${DAYS_SHORT[d.getDay()]}` : iso}</span>
        </div>
        <div class="gcal-schedule-events">${itemsHtml}</div>
      </div>`;
    });
    html += '</div>';
    container.innerHTML = html;
  }

  function renderAll() {
    updatePeriodTitle();
    renderMiniCalendar();
    const container = document.getElementById('calGridContainer');
    if (!container) return;
    const visibleEvts = getVisibleEvents();

    if (state.view === 'month') renderMonthView(container, visibleEvts);
    else if (state.view === 'week') renderTimeGridView(container, visibleEvts, 7);
    else if (state.view === 'day') renderTimeGridView(container, visibleEvts, 1);
    else renderScheduleView(container, visibleEvts);
  }

  /* ---------- Floating Draggable Event Popover (Create / Edit / Delete) ---------- */
  function formatLongDate(iso) {
    const d = parseIsoDate(iso);
    if (!d) return iso || '';
    const daysFull = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return `${daysFull[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`;
  }

  function syncModalDateDisplays() {
    ['evtStartDate', 'evtEndDate', 'evtStartTime', 'evtEndTime'].forEach(id => {
      const el = document.getElementById(id);
      if (el && typeof el._dtSync === 'function') el._dtSync();
    });
  }

  function updateModalDateSummary() {
    syncModalDateDisplays();
    const sDate = document.getElementById('evtStartDate');
    const eDate = document.getElementById('evtEndDate');
    const allDay = document.getElementById('evtAllDay');
    const sTime = document.getElementById('evtStartTime');
    const eTime = document.getElementById('evtEndTime');
    const summaryBtn = document.getElementById('evtDateSummaryBtn');
    const timeToggleBtn = document.getElementById('evtToggleTimeBtn');
    if (!summaryBtn || !sDate) return;

    const sStr = formatLongDate(sDate.value);
    const eStr = formatLongDate(eDate.value || sDate.value);
    if (allDay && !allDay.checked) {
      const tRange = `${formatTime12(sTime.value)} – ${formatTime12(eTime.value)}`;
      summaryBtn.textContent = (eDate.value && eDate.value !== sDate.value)
        ? `${sStr} – ${eStr} · ${tRange}`
        : `${sStr} · ${tRange}`;
      if (timeToggleBtn) {
        timeToggleBtn.textContent = 'All day';
        timeToggleBtn.classList.add('is-active');
      }
    } else {
      summaryBtn.textContent = (eDate.value && eDate.value !== sDate.value)
        ? `${sStr} – ${eStr}`
        : sStr;
      if (timeToggleBtn) {
        timeToggleBtn.textContent = 'Add time';
        timeToggleBtn.classList.remove('is-active');
      }
    }
  }

  function updateModalCategoryDot() {
    const catSel = document.getElementById('evtCategory');
    const dot = document.getElementById('evtCategoryDot');
    const leaveRow = document.getElementById('evtLeaveTypeRow');
    const leaveTypeSel = document.getElementById('evtLeaveType');
    if (catSel && dot) {
      const leaveType = (catSel.value === 'leave' && leaveTypeSel) ? leaveTypeSel.value : '';
      dot.style.background = resolveEventColor(catSel.value, leaveType);
    }
    if (catSel && leaveRow) {
      leaveRow.style.display = (catSel.value === 'leave') ? 'flex' : 'none';
    }
  }

  function getSelectionAvoidRect(startIso, endIso, fallbackRect) {
    const grid = document.getElementById('calGridContainer');
    const rects = [];
    if (grid) {
      // 1. Prefer the actual live draft bar(s) if present
      const drafts = grid.querySelectorAll('.is-draft-event');
      if (drafts.length) {
        drafts.forEach(el => {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) rects.push(r);
        });
      }
      // 2. Otherwise, union matching day cells in Month view
      if (!rects.length && startIso) {
        const s = startIso;
        const e = endIso || startIso;
        grid.querySelectorAll('.gcal-day-cell[data-day-iso]').forEach(el => {
          const iso = el.getAttribute('data-day-iso');
          if (iso >= s && iso <= e) {
            const r = el.getBoundingClientRect();
            if (r.width > 0 && r.height > 0) rects.push(r);
          }
        });
      }
    }
    if (rects.length) {
      let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
      rects.forEach(r => {
        if (r.left < left) left = r.left;
        if (r.top < top) top = r.top;
        if (r.right > right) right = r.right;
        if (r.bottom > bottom) bottom = r.bottom;
      });
      return { left, top, right, bottom, width: right - left, height: bottom - top };
    }
    return fallbackRect || null;
  }

  function positionPopoverPanel(panel, anchorRect) {
    if (!panel) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pw = panel.offsetWidth || 448;
    const ph = panel.offsetHeight || 380;
    const margin = 14;
    const minX = margin;
    const maxX = Math.max(minX, vw - pw - margin);
    const minY = 66;
    const maxY = Math.max(minY, vh - ph - margin);

    const clampX = (x) => Math.round(Math.max(minX, Math.min(maxX, x)));
    const clampY = (y) => Math.round(Math.max(minY, Math.min(maxY, y)));

    // Mobile or very tight viewports: center cleanly on screen
    if (!anchorRect || vw <= 768 || (vw - pw < 120 && vh - ph < 120)) {
      panel.style.left = `${clampX((vw - pw) / 2)}px`;
      panel.style.top = `${clampY((vh - ph) / 2)}px`;
      return;
    }

    const gap = 14;
    const overlapArea = (l, t) => {
      const ox = Math.max(0, Math.min(l + pw, anchorRect.right) - Math.max(l, anchorRect.left));
      const oy = Math.max(0, Math.min(t + ph, anchorRect.bottom) - Math.max(t, anchorRect.top));
      return ox * oy;
    };

    // Candidate placements: Right, Left, Below, Above
    const centerAlignedX = anchorRect.left + (anchorRect.width - pw) / 2;
    const rawCandidates = [
      { left: anchorRect.right + gap, top: anchorRect.top - 16 },
      { left: anchorRect.left - pw - gap, top: anchorRect.top - 16 },
      { left: centerAlignedX, top: anchorRect.bottom + gap },
      { left: centerAlignedX, top: anchorRect.top - ph - gap }
    ];

    let best = null;
    for (const c of rawCandidates) {
      const l = clampX(c.left);
      const t = clampY(c.top);
      const area = overlapArea(l, t);
      if (area === 0) {
        best = { left: l, top: t, area: 0 };
        break;
      }
      if (!best || area < best.area) {
        best = { left: l, top: t, area };
      }
    }

    panel.style.left = `${best.left}px`;
    panel.style.top = `${best.top}px`;
  }

  function openEventModal(opts = {}) {
    const modal = document.getElementById('calEventModal');
    const panel = document.getElementById('calEventPanel');
    const titleH = document.getElementById('calModalTitle');
    const idInp = document.getElementById('evtId');
    const titleInp = document.getElementById('evtTitle');
    const allDayInp = document.getElementById('evtAllDay');
    const catSel = document.getElementById('evtCategory');
    const sDate = document.getElementById('evtStartDate');
    const eDate = document.getElementById('evtEndDate');
    const pickersWrap = document.getElementById('evtDatePickersWrap');
    const timeRow = document.getElementById('evtTimeRow');
    const sTime = document.getElementById('evtStartTime');
    const eTime = document.getElementById('evtEndTime');
    const locInp = document.getElementById('evtLocation');
    const notesInp = document.getElementById('evtNotes');
    const ownerLbl = document.getElementById('evtOwnerLabel');
    const delBtn = document.getElementById('evtDeleteBtn');
    const saveBtn = document.getElementById('evtSaveBtn');
    const roNotice = document.getElementById('evtReadonlyNotice');

    const ev = opts.event || null;
    const isReadonly = !!(ev && ev.readonly);
    const defaultDate = opts.date || toIsoDate(state.cursorDate);
    const defaultEndDate = opts.endDate || defaultDate;

    titleH.textContent = ev ? (isReadonly ? 'Profile Milestone' : 'Edit Commitment') : '';
    idInp.value = ev ? ev.id : '';
    titleInp.value = ev ? (ev.title || '') : '';
    allDayInp.checked = ev ? !!ev.all_day : (opts.startTime ? false : true);
    catSel.value = (ev && !isReadonly && ev.category && DEFAULT_CATEGORIES.some(c => c.id === ev.category)) ? ev.category : DEFAULT_CATEGORIES[0].id;
    const leaveTypeSel = document.getElementById('evtLeaveType');
    if (leaveTypeSel) {
      leaveTypeSel.value = (ev && ev.leave_type) ? ev.leave_type : 'P Lve';
      leaveTypeSel.disabled = isReadonly;
    }
    sDate.value = ev ? ev.start_date : defaultDate;
    eDate.value = ev ? (ev.end_date || ev.start_date) : defaultEndDate;
    sTime.value = ev ? (ev.start_time || '09:00') : (opts.startTime || '09:00');
    eTime.value = ev ? (ev.end_time || '10:00') : (opts.endTime || '10:00');
    locInp.value = ev ? (ev.location || '') : '';
    notesInp.value = ev ? (ev.notes || '') : '';

    if (ownerLbl) {
      ownerLbl.textContent = (state.person && state.person.Name)
        ? state.person.Name
        : (state.ownerId || 'Calendar');
    }

    const showTime = !allDayInp.checked;
    if (pickersWrap) pickersWrap.style.display = showTime ? 'block' : 'none';
    timeRow.style.display = showTime ? 'grid' : 'none';
    delBtn.style.display = (ev && !isReadonly) ? 'inline-flex' : 'none';
    saveBtn.style.display = isReadonly ? 'none' : 'inline-flex';
    roNotice.style.display = isReadonly ? 'block' : 'none';

    [titleInp, allDayInp, catSel, sDate, eDate, sTime, eTime, locInp, notesInp].forEach(el => {
      el.disabled = isReadonly;
    });

    updateModalDateSummary();
    updateModalCategoryDot();

    // Show live draft shadow bar on the calendar for new entries
    if (!ev) {
      syncDraftPreview();
    } else if (state.draftEvent) {
      state.draftEvent = null;
      renderAll();
    }

    modal.style.display = 'block';
    modal.setAttribute('aria-hidden', 'false');
    const avoidRect = getSelectionAvoidRect(sDate.value, eDate.value, opts.anchorRect || null);
    positionPopoverPanel(panel, avoidRect);
    if (!isReadonly) setTimeout(() => titleInp.focus(), 30);
  }

  function syncDraftPreview() {
    const idVal = document.getElementById('evtId').value.trim();
    if (idVal) return; // Only show draft shadow for new events
    const catId = document.getElementById('evtCategory').value || DEFAULT_CATEGORIES[0].id;
    const leaveTypeSel = document.getElementById('evtLeaveType');
    const leaveType = (catId === 'leave' && leaveTypeSel) ? leaveTypeSel.value : '';
    const startDate = document.getElementById('evtStartDate').value;
    const endDate = document.getElementById('evtEndDate').value || startDate;
    if (!startDate) return;
    state.draftEvent = {
      id: '__draft__',
      title: document.getElementById('evtTitle').value.trim() || '(No title)',
      category: catId,
      color: resolveEventColor(catId, leaveType),
      all_day: document.getElementById('evtAllDay').checked,
      start_date: startDate,
      end_date: endDate < startDate ? startDate : endDate,
      start_time: document.getElementById('evtStartTime').value || '09:00',
      end_time: document.getElementById('evtEndTime').value || '10:00',
      isDraft: true
    };
    renderAll();
  }

  function closeEventModal() {
    const modal = document.getElementById('calEventModal');
    if (modal) {
      modal.style.display = 'none';
      modal.setAttribute('aria-hidden', 'true');
    }
    if (state.draftEvent) {
      state.draftEvent = null;
      renderAll();
    }
  }

  function openMorePopover(iso, anchorEl) {
    const pop = document.getElementById('calMorePopover');
    const lbl = document.getElementById('calMoreDateLabel');
    const list = document.getElementById('calMoreList');
    if (!pop || !list) return;
    const d = parseIsoDate(iso);
    lbl.textContent = d ? `${DAYS_SHORT[d.getDay()]}, ${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}` : iso;
    const evts = eventsForDate(iso, getVisibleEvents());
    list.innerHTML = evts.map(ev => `<button type="button" class="gcal-evt-pill" style="--evt-color:${escapeHtml(ev.color || '#4c8bf5')};" data-evt-id="${escapeHtml(ev.id)}"><span class="gcal-evt-title-txt">${escapeHtml(ev.title)}</span></button>`).join('');
    const rect = anchorEl.getBoundingClientRect();
    pop.style.display = 'flex';
    const left = Math.min(window.innerWidth - 264, Math.max(12, rect.left));
    const top = Math.min(window.innerHeight - 280, Math.max(66, rect.top));
    pop.style.left = left + 'px';
    pop.style.top = top + 'px';
  }

  function closeMorePopover() {
    const pop = document.getElementById('calMorePopover');
    if (pop) pop.style.display = 'none';
  }

  function findEventById(id) {
    const all = getVisibleEvents();
    return all.find(e => e.id === id) || state.events.find(e => e.id === id) || null;
  }

  /* ---------- Event Bindings ---------- */
  function bindEvents() {
    const workspace = document.getElementById('calWorkspace');
    const backdrop = document.getElementById('calSidebarBackdrop');

    const toggleSidebar = (forceClose = false) => {
      const isMobile = window.innerWidth <= 768;
      if (forceClose) workspace.classList.add('sidebar-collapsed');
      else workspace.classList.toggle('sidebar-collapsed');
      if (isMobile && backdrop) {
        backdrop.style.display = workspace.classList.contains('sidebar-collapsed') ? 'none' : 'block';
      }
      syncHeaderBrandVisibility();
    };

    document.getElementById('calSidebarToggle').addEventListener('click', () => toggleSidebar(false));
    if (backdrop) backdrop.addEventListener('click', () => toggleSidebar(true));

    document.getElementById('calBackBtn').addEventListener('click', () => {
      if (state.returnUrl) {
        window.location.href = state.returnUrl;
      } else if (window.history.length > 1) {
        window.history.back();
      } else {
        window.location.href = 'orgchart.html';
      }
    });

    document.getElementById('calTodayBtn').addEventListener('click', () => {
      state.cursorDate = new Date(today.getFullYear(), today.getMonth(), today.getDate());
      state.miniDate = new Date(today.getFullYear(), today.getMonth(), 1);
      renderAll();
    });

    const triggerPeriodMotion = (animClass) => {
      const animClasses = ['gcal-anim-next', 'gcal-anim-prev'];
      const targets = [
        document.getElementById('calGridContainer'),
        document.getElementById('calPeriodTitle')
      ];
      targets.forEach(el => {
        if (!el) return;
        el.classList.remove(...animClasses);
        void el.offsetWidth;
        el.classList.add(animClass);
      });
    };

    const stepPeriod = (dir, motion = null) => {
      const d = state.cursorDate;
      if (state.view === 'month') state.cursorDate = new Date(d.getFullYear(), d.getMonth() + dir, 1);
      else if (state.view === 'week') state.cursorDate = addDays(d, dir * 7);
      else if (state.view === 'day') state.cursorDate = addDays(d, dir);
      else state.cursorDate = new Date(d.getFullYear(), d.getMonth() + dir, 1);
      state.miniDate = new Date(state.cursorDate.getFullYear(), state.cursorDate.getMonth(), 1);
      renderAll();
      const animClass = motion || (dir > 0 ? 'gcal-anim-next' : 'gcal-anim-prev');
      triggerPeriodMotion(animClass);
    };
    document.getElementById('calPrevBtn').addEventListener('click', () => stepPeriod(-1, 'gcal-anim-prev'));
    document.getElementById('calNextBtn').addEventListener('click', () => stepPeriod(1, 'gcal-anim-next'));

    // Desktop Month/Year Quick-Jump Popover on clicking #calPeriodTitle
    const periodTitleEl = document.getElementById('calPeriodTitle');
    const jumpPopover = document.getElementById('calJumpPopover');
    const jumpModeBtn = document.getElementById('calJumpModeBtn');
    const jumpGrid = document.getElementById('calJumpGrid');
    const jumpPrev = document.getElementById('calJumpPrev');
    const jumpNext = document.getElementById('calJumpNext');

    let jumpView = 'months'; // 'months' | 'years'
    let jumpYear = state.cursorDate.getFullYear();
    let jumpDecadeStart = Math.floor(jumpYear / 12) * 12;

    const closeJumpPopover = () => {
      if (jumpPopover) jumpPopover.style.display = 'none';
    };

    const renderJumpPopover = () => {
      if (!jumpPopover || !jumpGrid || !jumpModeBtn) return;
      const activeYear = state.cursorDate.getFullYear();
      const activeMonth = state.cursorDate.getMonth();

      if (jumpView === 'months') {
        jumpModeBtn.textContent = String(jumpYear);
        jumpGrid.innerHTML = MONTHS_SHORT.map((mName, idx) => {
          const isActive = (jumpYear === activeYear && idx === activeMonth);
          const isCurrent = (jumpYear === today.getFullYear() && idx === today.getMonth());
          return `<button type="button" class="gcal-jump-cell${isActive ? ' is-active' : ''}${isCurrent ? ' is-current' : ''}" data-jump-month="${idx}">${mName}</button>`;
        }).join('');
      } else {
        const endYear = jumpDecadeStart + 11;
        jumpModeBtn.textContent = `${jumpDecadeStart} – ${endYear}`;
        let html = '';
        for (let y = jumpDecadeStart; y <= endYear; y++) {
          const isActive = (y === activeYear);
          const isCurrent = (y === today.getFullYear());
          html += `<button type="button" class="gcal-jump-cell${isActive ? ' is-active' : ''}${isCurrent ? ' is-current' : ''}" data-jump-year="${y}">${y}</button>`;
        }
        jumpGrid.innerHTML = html;
      }
    };

    const toggleJumpPopover = () => {
      if (!jumpPopover || window.innerWidth <= 768) return;
      const isOpen = jumpPopover.style.display !== 'none';
      if (isOpen) {
        closeJumpPopover();
      } else {
        jumpYear = state.cursorDate.getFullYear();
        jumpDecadeStart = Math.floor(jumpYear / 12) * 12;
        jumpView = 'months';
        renderJumpPopover();
        jumpPopover.style.display = 'block';
      }
    };

    if (periodTitleEl && jumpPopover) {
      periodTitleEl.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleJumpPopover();
      });
      periodTitleEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          toggleJumpPopover();
        }
      });
      jumpModeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (jumpView === 'months') {
          jumpDecadeStart = Math.floor(jumpYear / 12) * 12;
          jumpView = 'years';
        } else {
          jumpView = 'months';
        }
        renderJumpPopover();
      });
      jumpPrev.addEventListener('click', (e) => {
        e.stopPropagation();
        if (jumpView === 'months') jumpYear -= 1;
        else jumpDecadeStart -= 12;
        renderJumpPopover();
      });
      jumpNext.addEventListener('click', (e) => {
        e.stopPropagation();
        if (jumpView === 'months') jumpYear += 1;
        else jumpDecadeStart += 12;
        renderJumpPopover();
      });
      jumpGrid.addEventListener('click', (e) => {
        e.stopPropagation();
        const mBtn = e.target.closest('[data-jump-month]');
        if (mBtn) {
          const targetMonth = Number(mBtn.getAttribute('data-jump-month'));
          const prevTs = state.cursorDate.getTime();
          state.cursorDate = new Date(jumpYear, targetMonth, 1);
          state.miniDate = new Date(jumpYear, targetMonth, 1);
          closeJumpPopover();
          renderAll();
          if (state.cursorDate.getTime() !== prevTs) {
            triggerPeriodMotion(state.cursorDate.getTime() > prevTs ? 'gcal-anim-next' : 'gcal-anim-prev');
          }
          return;
        }
        const yBtn = e.target.closest('[data-jump-year]');
        if (yBtn) {
          jumpYear = Number(yBtn.getAttribute('data-jump-year'));
          jumpView = 'months';
          renderJumpPopover();
        }
      });
      document.addEventListener('click', (e) => {
        if (jumpPopover.style.display !== 'none' && !jumpPopover.contains(e.target) && e.target !== periodTitleEl) {
          closeJumpPopover();
        }
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeJumpPopover();
      });
    }

    // Mouse wheel navigates months (vertical/horizontal) and weeks (horizontal) with directional animation
    let lastWheelStepMs = 0;
    const calGridEl = document.getElementById('calGridContainer');
    calGridEl.addEventListener('wheel', (e) => {
      const modal = document.getElementById('calEventModal');
      if (modal && modal.style.display !== 'none') return;

      const absX = Math.abs(e.deltaX);
      const absY = Math.abs(e.deltaY);

      if (state.view === 'month') {
        if (absY < 4 && absX < 4) return;
        e.preventDefault();
        const now = Date.now();
        if (now - lastWheelStepMs < 260) return;
        lastWheelStepMs = now;
        closeMorePopover();
        if (absX > absY) {
          stepPeriod(e.deltaX > 0 ? 1 : -1, e.deltaX > 0 ? 'gcal-anim-next' : 'gcal-anim-prev');
        } else {
          stepPeriod(e.deltaY > 0 ? 1 : -1, e.deltaY > 0 ? 'gcal-anim-next' : 'gcal-anim-prev');
        }
      } else if (state.view === 'week' || state.view === 'day') {
        if (absX < 8 || absX <= absY * 1.2) return;
        e.preventDefault();
        const now = Date.now();
        if (now - lastWheelStepMs < 280) return;
        lastWheelStepMs = now;
        closeMorePopover();
        stepPeriod(e.deltaX > 0 ? 1 : -1, e.deltaX > 0 ? 'gcal-anim-next' : 'gcal-anim-prev');
      }
    }, { passive: false });

    // Touch swipe left/right navigates month/week/day with smooth directional slide
    let touchStartX = 0;
    let touchStartY = 0;
    let touchTracking = false;
    calGridEl.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) { touchTracking = false; return; }
      const modal = document.getElementById('calEventModal');
      if ((modal && modal.style.display !== 'none') || state.draggingEventId) {
        touchTracking = false;
        return;
      }
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
      touchTracking = true;
    }, { passive: true });

    calGridEl.addEventListener('touchend', (e) => {
      if (!touchTracking || !e.changedTouches || e.changedTouches.length === 0) return;
      touchTracking = false;
      const dx = e.changedTouches[0].clientX - touchStartX;
      const dy = e.changedTouches[0].clientY - touchStartY;
      if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.35) return;
      closeMorePopover();
      if (dx < 0) {
        stepPeriod(1, 'gcal-anim-next');
      } else {
        stepPeriod(-1, 'gcal-anim-prev');
      }
    }, { passive: true });

    document.getElementById('calMiniPrev').addEventListener('click', () => {
      state.miniDate = new Date(state.miniDate.getFullYear(), state.miniDate.getMonth() - 1, 1);
      renderMiniCalendar();
    });
    document.getElementById('calMiniNext').addEventListener('click', () => {
      state.miniDate = new Date(state.miniDate.getFullYear(), state.miniDate.getMonth() + 1, 1);
      renderMiniCalendar();
    });

    document.getElementById('calMiniGrid').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-mini-iso]');
      if (!btn) return;
      const picked = parseIsoDate(btn.getAttribute('data-mini-iso'));
      if (!picked) return;
      state.cursorDate = picked;
      state.miniDate = new Date(picked.getFullYear(), picked.getMonth(), 1);
      renderAll();
      if (window.innerWidth <= 768) toggleSidebar(true);
    });

    // Inline Per-User Calendar Settings View
    const settingsBtn = document.getElementById('calEventsSettingsBtn');
    const settingsView = document.getElementById('calSettingsView');
    const settingsBody = document.getElementById('calSettingsBody');
    const settingsBackBtn = document.getElementById('calSettingsBackBtn');
    const settingsReset = document.getElementById('calSettingsReset');
    const mainGridEl = document.getElementById('calGridContainer');
    const fabCreateEl = document.getElementById('calFabCreate');

    const expandedSettingRows = new Set();
    const chevronSvg = '<svg class="gcal-sv-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>';

    const renderSubToggle = (label, attrs, checked) => `<div class="gcal-sv-subitem">
      <span class="gcal-sv-subitem-label">${escapeHtml(label)}</span>
      <label class="gcal-switch">
        <input type="checkbox" ${attrs} ${checked ? 'checked' : ''} />
        <span class="gcal-switch-slider"></span>
      </label>
    </div>`;

    const renderSettingsView = () => {
      if (!settingsBody) return;
      const vs = state.viewSettings || getDefaultViewSettings();
      const showRankFilters = (state.mode !== 'profile');

      const categoriesHtml = DEFAULT_CATEGORIES.map(c => {
        const rowId = `cat_${c.id}`;
        const isOpen = expandedSettingRows.has(rowId);
        const isOn = state.enabledCategories.has(c.id);
        const ranks = (vs.categories && vs.categories[c.id]) || ['officers', 'jco', 'or'];

        let submenuContent = '';
        if (showRankFilters) {
          const rankRows = RANK_GROUPS.map(g =>
            renderSubToggle(g.label, `data-cat-rank-key="${c.id}" data-rank-id="${g.id}"`, ranks.includes(g.id))
          ).join('');
          submenuContent += `<div class="gcal-sv-subgroup-label">Filter by Rank</div>${rankRows}`;
        }
        if (c.id === 'leave') {
          const leaveRows = LEAVE_TYPE_LIST.map(lt =>
            renderSubToggle(lt, `data-leave-type-toggle="${escapeHtml(lt)}"`, vs.leaveTypes.includes(lt))
          ).join('');
          submenuContent += `<div class="gcal-sv-subgroup-label">Leave Types</div>${leaveRows}`;
        }

        const hasSubmenu = submenuContent.length > 0;
        const leftPart = hasSubmenu
          ? `<button type="button" class="gcal-sv-row-trigger" data-sv-expand="${rowId}" aria-expanded="${isOpen ? 'true' : 'false'}">
              <span class="gcal-sv-dot" style="background:${c.color};"></span>
              <span class="gcal-sv-label">${escapeHtml(c.label)}</span>
              ${chevronSvg}
            </button>`
          : `<div class="gcal-sv-row-trigger" style="cursor:default;">
              <span class="gcal-sv-dot" style="background:${c.color};"></span>
              <span class="gcal-sv-label">${escapeHtml(c.label)}</span>
            </div>`;

        return `<div class="gcal-sv-row${hasSubmenu && isOpen ? ' is-open' : ''}">
          <div class="gcal-sv-row-main">
            ${leftPart}
            <label class="gcal-switch" title="Show or hide ${escapeHtml(c.label)}">
              <input type="checkbox" data-sv-cat-toggle="${c.id}" ${isOn ? 'checked' : ''} />
              <span class="gcal-switch-slider"></span>
            </label>
          </div>
          ${hasSubmenu ? `<div class="gcal-sv-submenu${isOn ? '' : ' is-disabled'}">${submenuContent}</div>` : ''}
        </div>`;
      }).join('');

      const milestonesHtml = MILESTONE_SETTINGS_META.map(({ key, label }) => {
        const rowId = `ms_${key}`;
        const isOpen = expandedSettingRows.has(rowId);
        const cfg = (vs.milestones && vs.milestones[key]) || { enabled: true, ranks: ['officers', 'jco', 'or'] };

        if (!showRankFilters) {
          return `<div class="gcal-sv-row">
            <div class="gcal-sv-row-main">
              <div class="gcal-sv-row-trigger" style="cursor:default;">
                <span class="gcal-sv-dot" style="background:#d69029;"></span>
                <span class="gcal-sv-label">${escapeHtml(label)}</span>
              </div>
              <label class="gcal-switch" title="Show or hide ${escapeHtml(label)}">
                <input type="checkbox" data-ms-toggle="${key}" ${cfg.enabled ? 'checked' : ''} />
                <span class="gcal-switch-slider"></span>
              </label>
            </div>
          </div>`;
        }

        const rankRows = RANK_GROUPS.map(g =>
          renderSubToggle(g.label, `data-ms-rank-key="${key}" data-rank-id="${g.id}"`, cfg.ranks.includes(g.id))
        ).join('');

        return `<div class="gcal-sv-row${isOpen ? ' is-open' : ''}">
          <div class="gcal-sv-row-main">
            <button type="button" class="gcal-sv-row-trigger" data-sv-expand="${rowId}" aria-expanded="${isOpen ? 'true' : 'false'}">
              <span class="gcal-sv-dot" style="background:#d69029;"></span>
              <span class="gcal-sv-label">${escapeHtml(label)}</span>
              ${chevronSvg}
            </button>
            <label class="gcal-switch" title="Show or hide ${escapeHtml(label)}">
              <input type="checkbox" data-ms-toggle="${key}" ${cfg.enabled ? 'checked' : ''} />
              <span class="gcal-switch-slider"></span>
            </label>
          </div>
          <div class="gcal-sv-submenu${cfg.enabled ? '' : ' is-disabled'}">
            <div class="gcal-sv-subgroup-label">Filter by Rank</div>
            ${rankRows}
          </div>
        </div>`;
      }).join('');

      const displayHtml = `<div class="gcal-sv-row">
        <div class="gcal-sv-row-main">
          <span class="gcal-sv-label">Default View</span>
          <select class="gcal-sv-select" id="svDefaultViewSelect" aria-label="Default Calendar View">
            <option value="month"${vs.defaultView === 'month' ? ' selected' : ''}>Month</option>
            <option value="week"${vs.defaultView === 'week' ? ' selected' : ''}>Week</option>
            <option value="day"${vs.defaultView === 'day' ? ' selected' : ''}>Day</option>
            <option value="schedule"${vs.defaultView === 'schedule' ? ' selected' : ''}>Schedule</option>
          </select>
        </div>
      </div>`;

      settingsBody.innerHTML = `
        <div class="gcal-sv-section">
          <div class="gcal-sv-section-title">Event Categories</div>
          <div class="gcal-sv-list">${categoriesHtml}</div>
        </div>
        <div class="gcal-sv-section">
          <div class="gcal-sv-section-title">Personal Profile Events</div>
          <div class="gcal-sv-list">${milestonesHtml}</div>
        </div>
        <div class="gcal-sv-section">
          <div class="gcal-sv-section-title">Display</div>
          <div class="gcal-sv-list">${displayHtml}</div>
        </div>
      `;
    };

    const setSettingsViewOpen = (open) => {
      state.settingsOpen = !!open;
      if (settingsView) settingsView.style.display = state.settingsOpen ? 'flex' : 'none';
      if (mainGridEl) mainGridEl.style.display = state.settingsOpen ? 'none' : 'flex';
      if (fabCreateEl) fabCreateEl.style.display = state.settingsOpen ? 'none' : '';
      if (settingsBtn) settingsBtn.classList.toggle('is-active', state.settingsOpen);
      if (state.settingsOpen) {
        renderSettingsView();
        if (window.innerWidth <= 768) toggleSidebar(true);
      } else {
        renderAll();
      }
    };

    if (settingsBtn && settingsView) {
      settingsBtn.addEventListener('click', () => setSettingsViewOpen(!state.settingsOpen));
      if (settingsBackBtn) settingsBackBtn.addEventListener('click', () => setSettingsViewOpen(false));
      if (settingsReset) {
        settingsReset.addEventListener('click', () => {
          state.viewSettings = getDefaultViewSettings();
          state.enabledCategories = new Set(DEFAULT_CATEGORIES.map(c => c.id));
          state.view = state.viewSettings.defaultView;
          const vSel = document.getElementById('calViewSelect');
          if (vSel) vSel.value = state.view;
          persistCategoryPrefs();
          persistViewSettings();
          renderCategories();
          renderSettingsView();
          renderAll();
          if (state.searchQuery.trim()) renderSearchResults();
        });
      }
      if (settingsBody) {
        settingsBody.addEventListener('click', (e) => {
          const trigger = e.target.closest('button[data-sv-expand]');
          if (!trigger) return;
          const rowId = trigger.getAttribute('data-sv-expand');
          if (expandedSettingRows.has(rowId)) expandedSettingRows.delete(rowId);
          else expandedSettingRows.add(rowId);
          renderSettingsView();
        });
        settingsBody.addEventListener('change', (e) => {
          const catToggle = e.target.closest('input[data-sv-cat-toggle]');
          if (catToggle) {
            const catId = catToggle.getAttribute('data-sv-cat-toggle');
            if (catToggle.checked) state.enabledCategories.add(catId);
            else state.enabledCategories.delete(catId);
            persistCategoryPrefs();
            renderCategories();
            renderSettingsView();
            renderAll();
            if (state.searchQuery.trim()) renderSearchResults();
            return;
          }
          const catRankToggle = e.target.closest('input[data-cat-rank-key]');
          if (catRankToggle) {
            const catId = catRankToggle.getAttribute('data-cat-rank-key');
            const rankId = catRankToggle.getAttribute('data-rank-id');
            const arr = state.viewSettings.categories[catId];
            if (!Array.isArray(arr)) return;
            const idx = arr.indexOf(rankId);
            if (catRankToggle.checked && idx < 0) arr.push(rankId);
            else if (!catRankToggle.checked && idx >= 0) arr.splice(idx, 1);
            persistViewSettings();
            renderAll();
            if (state.searchQuery.trim()) renderSearchResults();
            return;
          }
          const leaveToggle = e.target.closest('input[data-leave-type-toggle]');
          if (leaveToggle) {
            const lt = leaveToggle.getAttribute('data-leave-type-toggle');
            const arr = state.viewSettings.leaveTypes;
            const idx = arr.indexOf(lt);
            if (leaveToggle.checked && idx < 0) arr.push(lt);
            else if (!leaveToggle.checked && idx >= 0) arr.splice(idx, 1);
            persistViewSettings();
            renderAll();
            if (state.searchQuery.trim()) renderSearchResults();
            return;
          }
          const msToggle = e.target.closest('input[data-ms-toggle]');
          if (msToggle) {
            const key = msToggle.getAttribute('data-ms-toggle');
            if (state.viewSettings.milestones[key]) {
              state.viewSettings.milestones[key].enabled = msToggle.checked;
              persistViewSettings();
              renderSettingsView();
              renderAll();
              if (state.searchQuery.trim()) renderSearchResults();
            }
            return;
          }
          const msRankToggle = e.target.closest('input[data-ms-rank-key]');
          if (msRankToggle) {
            const key = msRankToggle.getAttribute('data-ms-rank-key');
            const rankId = msRankToggle.getAttribute('data-rank-id');
            const cfg = state.viewSettings.milestones[key];
            if (!cfg) return;
            const idx = cfg.ranks.indexOf(rankId);
            if (msRankToggle.checked && idx < 0) cfg.ranks.push(rankId);
            else if (!msRankToggle.checked && idx >= 0) cfg.ranks.splice(idx, 1);
            persistViewSettings();
            renderAll();
            if (state.searchQuery.trim()) renderSearchResults();
            return;
          }
          if (e.target && e.target.id === 'svDefaultViewSelect') {
            state.viewSettings.defaultView = e.target.value;
            state.view = e.target.value;
            const vSel = document.getElementById('calViewSelect');
            if (vSel) vSel.value = state.view;
            persistViewSettings();
          }
        });
      }
    }

    document.getElementById('calCategoryList').addEventListener('change', (e) => {
      const cb = e.target.closest('input[data-cat-id]');
      if (!cb) return;
      const catId = cb.getAttribute('data-cat-id');
      if (cb.checked) state.enabledCategories.add(catId);
      else state.enabledCategories.delete(catId);
      persistCategoryPrefs();
      if (state.settingsOpen) renderSettingsView();
      renderAll();
      if (state.searchQuery.trim()) renderSearchResults();
    });

    document.getElementById('calViewSelect').addEventListener('change', (e) => {
      state._userChangedView = true;
      state.view = e.target.value;
      if (state.settingsOpen) setSettingsViewOpen(false);
      else renderAll();
      if (state.searchQuery.trim()) renderSearchResults();
    });

    const searchWrap = document.getElementById('calSearchWrap');
    const searchInp = document.getElementById('calSearchInput');
    const searchClear = document.getElementById('calSearchClear');
    const searchResultsEl = document.getElementById('calSearchResults');

    if (searchWrap && searchInp) {
      searchWrap.addEventListener('click', (e) => {
        if (!searchWrap.classList.contains('is-expanded')) {
          e.stopPropagation();
          searchWrap.classList.add('is-expanded');
          setTimeout(() => searchInp.focus(), 40);
        }
      });
      searchInp.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && searchInp.value.trim() === '') {
          searchWrap.classList.remove('is-expanded');
          searchInp.blur();
          if (searchResultsEl) searchResultsEl.style.display = 'none';
        }
      });
      document.addEventListener('click', (e) => {
        if (searchWrap.classList.contains('is-expanded') && !searchWrap.contains(e.target)) {
          if (searchResultsEl) searchResultsEl.style.display = 'none';
          if (searchInp.value.trim() === '') {
            searchWrap.classList.remove('is-expanded');
          }
        }
      });
    }

    const formatSearchDateRange = (evt) => {
      const s = parseIsoDate(evt.start_date);
      const e = parseIsoDate(evt.end_date || evt.start_date);
      if (!s) return evt.start_date || '';
      const fmt = (d) => `${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
      if (!e || evt.start_date === evt.end_date) return fmt(s);
      return `${fmt(s)} – ${fmt(e)}`;
    };

    const getSearchableEvents = () => {
      const list = state.events.slice();
      if (state.mode === 'profile' && state.person) {
        const milestones = buildProfileMilestones(state.person, state.cursorDate.getFullYear());
        // Keep only the active cursor year's birthday (avoid 3 duplicate birthday rows)
        const activeYear = state.cursorDate.getFullYear();
        milestones.forEach(m => {
          if (m.id.startsWith('milestone_dob_') && m.id !== `milestone_dob_${activeYear}`) return;
          list.push(m);
        });
      }
      return list;
    };

    const renderSearchResults = () => {
      if (!searchResultsEl) return;
      const q = state.searchQuery.trim().toLowerCase();
      if (!q) {
        searchResultsEl.style.display = 'none';
        searchResultsEl.innerHTML = '';
        return;
      }
      const matches = getSearchableEvents().filter(evt => {
        const rawCat = evt.category || 'others';
        const cat = DEFAULT_CATEGORIES.some(c => c.id === rawCat) ? rawCat : 'others';
        if (!state.enabledCategories.has(cat)) return false;
        if (!isEventAllowedBySettings(evt, cat)) return false;
        const catObj = DEFAULT_CATEGORIES.find(c => c.id === cat);
        const dateText = formatSearchDateRange(evt);
        const hay = `${evt.title || ''} ${evt.location || ''} ${evt.notes || ''} ${cat} ${catObj ? catObj.label : ''} ${evt.leave_type || ''} ${evt.start_date || ''} ${dateText}`.toLowerCase();
        return hay.includes(q);
      });

      matches.sort((a, b) => String(a.start_date || '').localeCompare(String(b.start_date || '')));

      if (matches.length === 0) {
        searchResultsEl.innerHTML = '<div class="gcal-search-empty">No matching events found</div>';
      } else {
        searchResultsEl.innerHTML = matches.slice(0, 30).map((evt, idx) => {
          const rawCat = evt.category || 'others';
          const catObj = DEFAULT_CATEGORIES.find(c => c.id === rawCat) || DEFAULT_CATEGORIES[DEFAULT_CATEGORIES.length - 1];
          const color = evt.color || resolveEventColor(rawCat, evt.leave_type);
          const tag = evt.leave_type ? `${catObj.label} (${evt.leave_type})` : catObj.label;
          return `<button type="button" class="gcal-search-item" data-search-idx="${idx}">
            <span class="gcal-search-dot" style="background:${escapeHtml(color)};"></span>
            <div class="gcal-search-info">
              <div class="gcal-search-title">${escapeHtml(evt.title || '(No title)')}</div>
              <div class="gcal-search-meta">${escapeHtml(formatSearchDateRange(evt))} &middot; ${escapeHtml(tag)}</div>
            </div>
          </button>`;
        }).join('');
        searchResultsEl._matches = matches.slice(0, 30);
      }
      searchResultsEl.style.display = 'block';
    };

    searchInp.addEventListener('input', () => {
      state.searchQuery = searchInp.value;
      searchClear.style.display = searchInp.value ? 'block' : 'none';
      renderAll();
      renderSearchResults();
    });
    searchInp.addEventListener('focus', () => {
      if (state.searchQuery.trim()) renderSearchResults();
    });
    searchClear.addEventListener('click', () => {
      searchInp.value = '';
      state.searchQuery = '';
      searchClear.style.display = 'none';
      if (searchResultsEl) searchResultsEl.style.display = 'none';
      renderAll();
    });
    if (searchResultsEl) {
      searchResultsEl.addEventListener('click', (e) => {
        const item = e.target.closest('[data-search-idx]');
        if (!item || !searchResultsEl._matches) return;
        const evt = searchResultsEl._matches[Number(item.getAttribute('data-search-idx'))];
        if (!evt) return;
        const targetDate = parseIsoDate(evt.start_date);
        if (targetDate) {
          const prevTs = state.cursorDate.getTime();
          state.cursorDate = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate());
          state.miniDate = new Date(targetDate.getFullYear(), targetDate.getMonth(), 1);
          renderAll();
          if (state.cursorDate.getTime() !== prevTs) {
            triggerPeriodMotion(state.cursorDate.getTime() > prevTs ? 'gcal-anim-next' : 'gcal-anim-prev');
          }
        }
        searchResultsEl.style.display = 'none';
      });
      document.addEventListener('click', (e) => {
        const wrap = document.getElementById('calSearchWrap');
        if (searchResultsEl.style.display !== 'none' && wrap && !wrap.contains(e.target)) {
          searchResultsEl.style.display = 'none';
        }
      });
    }

    document.getElementById('calCreateBtn').addEventListener('click', () => openEventModal());
    document.getElementById('calFabCreate').addEventListener('click', () => openEventModal());

    // Main grid click & drag-to-select / drag-to-resize interactions
    const gridContainer = document.getElementById('calGridContainer');
    let suppressNextGridClick = false;
    let dragState = null;

    const minutesToHHMM = (mins) => {
      const clamped = Math.max(0, Math.min(23 * 60 + 45, mins));
      return `${pad2(Math.floor(clamped / 60))}:${pad2(clamped % 60)}`;
    };

    const diffDaysIso = (isoA, isoB) => {
      const a = parseIsoDate(isoA);
      const b = parseIsoDate(isoB);
      if (!a || !b) return 0;
      return Math.round((b.getTime() - a.getTime()) / 86400000);
    };

    const setEventSizedShadow = (startIso, endIso, title, color) => {
      const minIso = startIso <= endIso ? startIso : endIso;
      const maxIso = startIso <= endIso ? endIso : startIso;
      state.draftEvent = {
        id: '__draft__',
        title: title || '(No title)',
        category: DEFAULT_CATEGORIES[0].id,
        color: color || '#4c8bf5',
        all_day: true,
        start_date: minIso,
        end_date: maxIso,
        start_time: '',
        end_time: '',
        isDraft: true
      };
      renderAll();
    };

    const clearEventSizedShadow = () => {
      const had = !!(state.draftEvent || state.draggingEventId);
      state.draftEvent = null;
      state.draggingEventId = null;
      if (had) renderAll();
    };

    const optimisticSaveEvent = (updated, verbLabel) => {
      const prevEvents = state.events.map(e => ({ ...e }));
      // 1. Immediately reflect new location in UI (0ms lag)
      const idx = state.events.findIndex(e => e.id === updated.id);
      if (idx !== -1) state.events[idx] = { ...updated };
      else state.events.push({ ...updated });
      renderAll();

      // 2. Persist in background; toast on actual write, rollback on failure
      getAdapter().saveEvent(state, updated).then((savedList) => {
        if (Array.isArray(savedList)) {
          state.events = savedList;
          renderAll();
        }
        showToast(verbLabel, false);
      }).catch((err) => {
        state.events = prevEvents;
        renderAll();
        showToast((err && err.message ? err.message : 'Save failed') + ' — reverted to previous position', true);
      });
    };

    const resolveIsoUnderPoint = (clientX, clientY) => {
      const els = document.elementsFromPoint ? document.elementsFromPoint(clientX, clientY) : [document.elementFromPoint(clientX, clientY)];
      for (let i = 0; i < els.length; i++) {
        const el = els[i];
        if (!el) continue;
        const cell = el.closest('[data-day-iso]');
        if (cell) return cell.getAttribute('data-day-iso');
      }
      return null;
    };

    const resolveTimeColUnderPoint = (clientX, clientY) => {
      const els = document.elementsFromPoint ? document.elementsFromPoint(clientX, clientY) : [document.elementFromPoint(clientX, clientY)];
      for (let i = 0; i < els.length; i++) {
        const el = els[i];
        if (!el) continue;
        const col = el.closest('.gcal-tg-col[data-tg-iso]');
        if (col) return col;
      }
      return null;
    };

    gridContainer.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;

      // 1. Horizontal resize handle on Month / All-day event pill
      const hHandle = e.target.closest('[data-resize-evt]');
      if (hHandle) {
        e.preventDefault();
        e.stopPropagation();
        const ev = findEventById(hHandle.getAttribute('data-resize-evt'));
        if (!ev || ev.readonly) return;
        state.draggingEventId = ev.id;
        dragState = {
          kind: 'resize-day',
          event: { ...ev },
          edge: hHandle.getAttribute('data-resize-edge'),
          startIso: ev.start_date,
          endIso: ev.end_date || ev.start_date,
          moved: false
        };
        setEventSizedShadow(dragState.startIso, dragState.endIso, ev.title, ev.color);
        document.body.classList.add('gcal-dragging-range');
        return;
      }

      // 2. Vertical resize handle on Week/Day timed event block
      const vHandle = e.target.closest('[data-resize-time-evt]');
      if (vHandle) {
        e.preventDefault();
        e.stopPropagation();
        const ev = findEventById(vHandle.getAttribute('data-resize-time-evt'));
        const blockEl = vHandle.closest('.gcal-timed-block');
        const colEl = vHandle.closest('.gcal-tg-col');
        if (!ev || ev.readonly || !blockEl || !colEl) return;
        const sMin = timeToMinutes(ev.start_time || '09:00');
        const eMin = Math.max(sMin + 30, timeToMinutes(ev.end_time || '10:00'));
        const shadow = document.createElement('div');
        shadow.className = 'gcal-timed-shadow';
        shadow.style.setProperty('--shadow-color', ev.color || '#4c8bf5');
        shadow.style.top = `${(sMin / 60) * 48}px`;
        shadow.style.height = `${Math.max(18, ((eMin - sMin) / 60) * 48)}px`;
        shadow.innerHTML = `<div style="font-weight:600;">${escapeHtml(ev.title)}</div><div class="gcal-shadow-range">${escapeHtml(formatTime12(ev.start_time))} – ${escapeHtml(formatTime12(ev.end_time))}</div>`;
        colEl.appendChild(shadow);
        blockEl.classList.add('gcal-is-dragging-source');
        dragState = {
          kind: 'resize-time',
          event: { ...ev },
          edge: vHandle.getAttribute('data-resize-edge'),
          blockEl,
          colEl,
          shadowEl: shadow,
          startMin: sMin,
          endMin: eMin,
          moved: false
        };
        document.body.classList.add('gcal-dragging-range');
        return;
      }

      // 3. Move entire timed event block (preserving duration) in Week/Day view
      const timedBlock = e.target.closest('.gcal-timed-block[data-evt-id]');
      if (timedBlock) {
        const ev = findEventById(timedBlock.getAttribute('data-evt-id'));
        const colEl = timedBlock.closest('.gcal-tg-col');
        if (!ev || ev.readonly || !colEl) return;
        const sMin = timeToMinutes(ev.start_time || '09:00');
        const eMin = Math.max(sMin + 30, timeToMinutes(ev.end_time || '10:00'));
        const rect = colEl.getBoundingClientRect();
        const clickMin = ((Math.max(0, e.clientY - rect.top)) / 48) * 60;
        dragState = {
          kind: 'move-time',
          event: { ...ev },
          blockEl: timedBlock,
          colEl,
          targetColEl: colEl,
          targetIso: colEl.getAttribute('data-tg-iso'),
          shadowEl: null,
          durationMin: eMin - sMin,
          grabOffsetMin: Math.max(0, clickMin - sMin),
          startMin: sMin,
          endMin: eMin,
          startX: e.clientX,
          startY: e.clientY,
          moved: false
        };
        return;
      }

      // 4. Move entire all-day / multi-day event pill (preserving duration)
      const evtPill = e.target.closest('.gcal-evt-pill[data-evt-id]');
      if (evtPill) {
        const ev = findEventById(evtPill.getAttribute('data-evt-id'));
        if (!ev || ev.readonly) return;
        const grabIso = resolveIsoUnderPoint(e.clientX, e.clientY) || ev.start_date;
        const evEnd = ev.end_date || ev.start_date;
        dragState = {
          kind: 'move-day',
          event: { ...ev },
          durationDays: Math.max(0, diffDaysIso(ev.start_date, evEnd)),
          grabOffsetDays: Math.max(0, diffDaysIso(ev.start_date, grabIso)),
          startIso: ev.start_date,
          endIso: evEnd,
          startX: e.clientX,
          startY: e.clientY,
          moved: false
        };
        return;
      }

      if (e.target.closest('[data-more-iso]')) return;

      // Drag-select date/time range is mouse-only; touch swipe navigates month/week/day
      if (e.pointerType !== 'mouse') return;

      // 5. Drag-select date range in Month view
      const dayCell = e.target.closest('.gcal-day-cell[data-day-iso]');
      if (dayCell) {
        const anchorIso = dayCell.getAttribute('data-day-iso');
        dragState = {
          kind: 'select-days',
          anchorIso,
          currentIso: anchorIso,
          startX: e.clientX,
          startY: e.clientY,
          moved: false
        };
        document.body.classList.add('gcal-dragging-range');
        return;
      }

      // 6. Drag-select time range in Week/Day view
      const tgCol = e.target.closest('.gcal-tg-col[data-tg-iso]');
      if (tgCol) {
        const rect = tgCol.getBoundingClientRect();
        const rawMin = Math.floor(((Math.max(0, e.clientY - rect.top)) / 48) * 60 / 15) * 15;
        const preview = document.createElement('div');
        preview.className = 'gcal-drag-preview';
        preview.style.top = `${(rawMin / 60) * 48}px`;
        preview.style.height = '24px';
        tgCol.appendChild(preview);
        dragState = {
          kind: 'select-time',
          iso: tgCol.getAttribute('data-tg-iso'),
          colEl: tgCol,
          previewEl: preview,
          anchorMin: rawMin,
          currentMin: rawMin + 30,
          startY: e.clientY,
          moved: false
        };
        document.body.classList.add('gcal-dragging-range');
      }
    });

    document.addEventListener('pointermove', (e) => {
      if (!dragState) return;

      if (dragState.kind === 'select-days') {
        const iso = resolveIsoUnderPoint(e.clientX, e.clientY);
        if (iso && (iso !== dragState.currentIso || (!dragState.moved && Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY) > 6))) {
          dragState.moved = true;
          dragState.currentIso = iso;
          setEventSizedShadow(dragState.anchorIso, dragState.currentIso, '(No title)', '#4c8bf5');
        }
      } else if (dragState.kind === 'resize-day') {
        const iso = resolveIsoUnderPoint(e.clientX, e.clientY);
        if (iso) {
          if (dragState.edge === 'end') {
            const nextEnd = iso < dragState.event.start_date ? dragState.event.start_date : iso;
            if (nextEnd !== dragState.endIso) {
              dragState.endIso = nextEnd;
              dragState.moved = true;
              state.draggingEventId = dragState.event.id;
              setEventSizedShadow(dragState.startIso, dragState.endIso, dragState.event.title, dragState.event.color);
            }
          } else {
            const origEnd = dragState.event.end_date || dragState.event.start_date;
            const nextStart = iso > origEnd ? origEnd : iso;
            if (nextStart !== dragState.startIso) {
              dragState.startIso = nextStart;
              dragState.moved = true;
              state.draggingEventId = dragState.event.id;
              setEventSizedShadow(dragState.startIso, dragState.endIso, dragState.event.title, dragState.event.color);
            }
          }
        }
      } else if (dragState.kind === 'move-day') {
        if (!dragState.moved && Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY) < 6) return;
        if (!dragState.moved) {
          dragState.moved = true;
          state.draggingEventId = dragState.event.id;
          document.body.classList.add('gcal-dragging-range');
        }
        const hoverIso = resolveIsoUnderPoint(e.clientX, e.clientY);
        if (hoverIso) {
          const hoverDate = parseIsoDate(hoverIso);
          if (hoverDate) {
            const newStart = toIsoDate(addDays(hoverDate, -dragState.grabOffsetDays));
            const newEnd = toIsoDate(addDays(parseIsoDate(newStart), dragState.durationDays));
            if (newStart !== dragState.startIso || newEnd !== dragState.endIso || !state.draftEvent) {
              dragState.startIso = newStart;
              dragState.endIso = newEnd;
              setEventSizedShadow(dragState.startIso, dragState.endIso, dragState.event.title, dragState.event.color);
            }
          }
        }
      } else if (dragState.kind === 'select-time') {
        const rect = dragState.colEl.getBoundingClientRect();
        const y = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
        const snapped = Math.round(((y / 48) * 60) / 15) * 15;
        if (Math.abs(e.clientY - dragState.startY) > 6) dragState.moved = true;
        dragState.currentMin = snapped;
        const minM = Math.min(dragState.anchorMin, dragState.currentMin);
        const maxM = Math.max(minM + 30, Math.max(dragState.anchorMin, dragState.currentMin));
        dragState.previewEl.style.top = `${(minM / 60) * 48}px`;
        dragState.previewEl.style.height = `${Math.max(20, ((maxM - minM) / 60) * 48)}px`;
        dragState.previewEl.textContent = `${formatTime12(minutesToHHMM(minM))} – ${formatTime12(minutesToHHMM(maxM))}`;
      } else if (dragState.kind === 'resize-time') {
        const rect = dragState.colEl.getBoundingClientRect();
        const y = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
        const snapped = Math.round(((y / 48) * 60) / 15) * 15;
        if (dragState.edge === 'bottom') {
          const nextEnd = Math.max(dragState.startMin + 15, Math.min(24 * 60, snapped));
          if (nextEnd !== dragState.endMin) {
            dragState.endMin = nextEnd;
            dragState.moved = true;
          }
        } else {
          const nextStart = Math.max(0, Math.min(dragState.endMin - 15, snapped));
          if (nextStart !== dragState.startMin) {
            dragState.startMin = nextStart;
            dragState.moved = true;
          }
        }
        if (dragState.shadowEl) {
          dragState.shadowEl.style.top = `${(dragState.startMin / 60) * 48}px`;
          dragState.shadowEl.style.height = `${Math.max(18, ((dragState.endMin - dragState.startMin) / 60) * 48)}px`;
          const rangeEl = dragState.shadowEl.querySelector('.gcal-shadow-range');
          if (rangeEl) rangeEl.textContent = `${formatTime12(minutesToHHMM(dragState.startMin))} – ${formatTime12(minutesToHHMM(dragState.endMin))}`;
        }
      } else if (dragState.kind === 'move-time') {
        if (!dragState.moved && Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY) < 6) return;
        if (!dragState.moved) {
          dragState.moved = true;
          document.body.classList.add('gcal-dragging-range');
          dragState.blockEl.classList.add('gcal-is-dragging-source');
          const shadow = document.createElement('div');
          shadow.className = 'gcal-timed-shadow';
          shadow.style.setProperty('--shadow-color', dragState.event.color || '#4c8bf5');
          shadow.innerHTML = `<div style="font-weight:600;">${escapeHtml(dragState.event.title)}</div><div class="gcal-shadow-range"></div>`;
          dragState.targetColEl.appendChild(shadow);
          dragState.shadowEl = shadow;
        }
        const colUnder = resolveTimeColUnderPoint(e.clientX, e.clientY) || dragState.targetColEl;
        if (colUnder && colUnder !== dragState.targetColEl) {
          dragState.targetColEl = colUnder;
          dragState.targetIso = colUnder.getAttribute('data-tg-iso');
          if (dragState.shadowEl) colUnder.appendChild(dragState.shadowEl);
        }
        const rect = dragState.targetColEl.getBoundingClientRect();
        const y = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
        const rawStart = ((y / 48) * 60) - dragState.grabOffsetMin;
        const snappedStart = Math.max(0, Math.min(24 * 60 - dragState.durationMin, Math.round(rawStart / 15) * 15));
        dragState.startMin = snappedStart;
        dragState.endMin = snappedStart + dragState.durationMin;
        if (dragState.shadowEl) {
          dragState.shadowEl.style.top = `${(dragState.startMin / 60) * 48}px`;
          dragState.shadowEl.style.height = `${Math.max(18, (dragState.durationMin / 60) * 48)}px`;
          const rangeEl = dragState.shadowEl.querySelector('.gcal-shadow-range');
          if (rangeEl) rangeEl.textContent = `${formatTime12(minutesToHHMM(dragState.startMin))} – ${formatTime12(minutesToHHMM(dragState.endMin))}`;
        }
      }
    });

    document.addEventListener('pointerup', () => {
      if (!dragState) return;
      const finished = dragState;
      dragState = null;
      document.body.classList.remove('gcal-dragging-range');
      if (finished.shadowEl) finished.shadowEl.remove();

      if (finished.kind === 'select-days' && finished.moved) {
        suppressNextGridClick = true;
        state.draggingEventId = null;
        const startIso = finished.anchorIso <= finished.currentIso ? finished.anchorIso : finished.currentIso;
        const endIso = finished.anchorIso <= finished.currentIso ? finished.currentIso : finished.anchorIso;
        openEventModal({ date: startIso, endDate: endIso });
      } else if (finished.kind === 'select-time') {
        if (finished.previewEl) finished.previewEl.remove();
        if (finished.moved) {
          suppressNextGridClick = true;
          const minM = Math.min(finished.anchorMin, finished.currentMin);
          const maxM = Math.max(minM + 30, Math.max(finished.anchorMin, finished.currentMin));
          openEventModal({
            date: finished.iso,
            startTime: minutesToHHMM(minM),
            endTime: minutesToHHMM(maxM)
          });
        }
      } else if ((finished.kind === 'resize-day' || finished.kind === 'move-day') && finished.moved) {
        suppressNextGridClick = true;
        state.draftEvent = null;
        state.draggingEventId = null;
        if (finished.startIso === finished.event.start_date && finished.endIso === (finished.event.end_date || finished.event.start_date)) {
          renderAll();
          return;
        }
        const updated = { ...finished.event, start_date: finished.startIso, end_date: finished.endIso };
        const verb = finished.kind === 'move-day' ? 'Moved' : 'Updated';
        optimisticSaveEvent(updated, `${verb}: ${updated.start_date} → ${updated.end_date}`);
      } else if ((finished.kind === 'resize-time' || finished.kind === 'move-time') && finished.moved) {
        suppressNextGridClick = true;
        clearEventSizedShadow();
        const targetIso = finished.targetIso || finished.event.start_date;
        const updated = {
          ...finished.event,
          start_date: targetIso,
          end_date: targetIso,
          start_time: minutesToHHMM(finished.startMin),
          end_time: minutesToHHMM(finished.endMin)
        };
        const verb = finished.kind === 'move-time' ? 'Moved' : 'Updated';
        optimisticSaveEvent(updated, `${verb}: ${formatTime12(updated.start_time)} – ${formatTime12(updated.end_time)}`);
      } else {
        clearEventSizedShadow();
      }
    });

    gridContainer.addEventListener('click', (e) => {
      if (suppressNextGridClick) {
        suppressNextGridClick = false;
        return;
      }
      closeMorePopover();
      const evtEl = e.target.closest('[data-evt-id]');
      if (evtEl) {
        e.stopPropagation();
        const ev = findEventById(evtEl.getAttribute('data-evt-id'));
        if (ev) openEventModal({ event: ev, anchorRect: evtEl.getBoundingClientRect() });
        return;
      }
      const moreBtn = e.target.closest('[data-more-iso]');
      if (moreBtn) {
        e.stopPropagation();
        openMorePopover(moreBtn.getAttribute('data-more-iso'), moreBtn);
        return;
      }
      const tgCol = e.target.closest('[data-tg-iso]');
      if (tgCol) {
        const rect = tgCol.getBoundingClientRect();
        const y = Math.max(0, e.clientY - rect.top);
        const hr = Math.min(23, Math.floor(y / 48));
        openEventModal({
          date: tgCol.getAttribute('data-tg-iso'),
          startTime: `${pad2(hr)}:00`,
          endTime: `${pad2(Math.min(23, hr + 1))}:00`
        });
        return;
      }
      const dayCell = e.target.closest('[data-day-iso]');
      if (dayCell) {
        openEventModal({ date: dayCell.getAttribute('data-day-iso'), anchorRect: dayCell.getBoundingClientRect() });
      }
    });

    document.getElementById('calMoreList').addEventListener('click', (e) => {
      const evtEl = e.target.closest('[data-evt-id]');
      if (!evtEl) return;
      const ev = findEventById(evtEl.getAttribute('data-evt-id'));
      closeMorePopover();
      if (ev) openEventModal({ event: ev });
    });
    document.getElementById('calMoreClose').addEventListener('click', closeMorePopover);

    // Modal & Draggable Top Bar handlers
    const modalPanel = document.getElementById('calEventPanel');
    const modalDragBar = document.getElementById('calModalDragBar');
    let panelDrag = null;
    if (modalDragBar && modalPanel) {
      modalDragBar.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button')) return;
        e.preventDefault();
        const rect = modalPanel.getBoundingClientRect();
        panelDrag = {
          offsetX: e.clientX - rect.left,
          offsetY: e.clientY - rect.top
        };
        document.body.classList.add('gcal-dragging-range');
      });
      document.addEventListener('pointermove', (e) => {
        if (!panelDrag) return;
        const pw = modalPanel.offsetWidth || 448;
        const ph = modalPanel.offsetHeight || 360;
        const left = Math.max(8, Math.min(window.innerWidth - pw - 8, e.clientX - panelDrag.offsetX));
        const top = Math.max(8, Math.min(window.innerHeight - ph - 8, e.clientY - panelDrag.offsetY));
        modalPanel.style.left = `${left}px`;
        modalPanel.style.top = `${top}px`;
      });
      document.addEventListener('pointerup', () => {
        if (panelDrag) {
          panelDrag = null;
          document.body.classList.remove('gcal-dragging-range');
        }
      });
    }

    document.getElementById('calModalClose').addEventListener('click', closeEventModal);
    document.getElementById('evtCancelBtn').addEventListener('click', closeEventModal);

    const dateSummaryBtn = document.getElementById('evtDateSummaryBtn');
    const toggleTimeBtn = document.getElementById('evtToggleTimeBtn');
    const pickersWrap = document.getElementById('evtDatePickersWrap');
    if (dateSummaryBtn && pickersWrap) {
      dateSummaryBtn.addEventListener('click', () => {
        pickersWrap.style.display = (pickersWrap.style.display === 'none') ? 'block' : 'none';
      });
    }
    if (toggleTimeBtn) {
      toggleTimeBtn.addEventListener('click', () => {
        const allDayInp = document.getElementById('evtAllDay');
        allDayInp.checked = !allDayInp.checked;
        const showTime = !allDayInp.checked;
        if (pickersWrap) pickersWrap.style.display = 'block';
        document.getElementById('evtTimeRow').style.display = showTime ? 'grid' : 'none';
        updateModalDateSummary();
        syncDraftPreview();
      });
    }
    document.getElementById('evtTitle').addEventListener('input', syncDraftPreview);
    if (window.AppDateTimePicker) {
      window.AppDateTimePicker.enhanceDateInput(document.getElementById('evtStartDate'));
      window.AppDateTimePicker.enhanceDateInput(document.getElementById('evtEndDate'));
      window.AppDateTimePicker.enhanceTimeInput(document.getElementById('evtStartTime'));
      window.AppDateTimePicker.enhanceTimeInput(document.getElementById('evtEndTime'));
    }

    document.getElementById('evtStartDate').addEventListener('change', (e) => {
      const eDate = document.getElementById('evtEndDate');
      if (eDate.value < e.target.value) eDate.value = e.target.value;
      updateModalDateSummary();
      syncDraftPreview();
    });
    document.getElementById('evtEndDate').addEventListener('change', () => { updateModalDateSummary(); syncDraftPreview(); });
    document.getElementById('evtStartTime').addEventListener('change', () => { updateModalDateSummary(); syncDraftPreview(); });
    document.getElementById('evtEndTime').addEventListener('change', () => { updateModalDateSummary(); syncDraftPreview(); });
    document.getElementById('evtCategory').addEventListener('change', () => { updateModalCategoryDot(); syncDraftPreview(); });
    const leaveTypeEl = document.getElementById('evtLeaveType');
    if (leaveTypeEl) {
      leaveTypeEl.addEventListener('change', () => { updateModalCategoryDot(); syncDraftPreview(); });
    }

    document.getElementById('calEventForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const catId = document.getElementById('evtCategory').value;
      const leaveTypeSel = document.getElementById('evtLeaveType');
      const leaveType = catId === 'leave' && leaveTypeSel ? leaveTypeSel.value : '';
      const payload = {
        id: document.getElementById('evtId').value.trim(),
        title: document.getElementById('evtTitle').value.trim(),
        category: catId,
        leave_type: leaveType,
        color: resolveEventColor(catId, leaveType),
        all_day: document.getElementById('evtAllDay').checked,
        start_date: document.getElementById('evtStartDate').value,
        end_date: document.getElementById('evtEndDate').value || document.getElementById('evtStartDate').value,
        start_time: document.getElementById('evtStartTime').value,
        end_time: document.getElementById('evtEndTime').value,
        location: document.getElementById('evtLocation').value.trim(),
        notes: document.getElementById('evtNotes').value.trim()
      };
      const saveBtn = document.getElementById('evtSaveBtn');
      saveBtn.disabled = true;
      saveBtn.textContent = 'Saving...';
      try {
        state.events = await getAdapter().saveEvent(state, payload);
        closeEventModal();
        renderAll();
        showToast(payload.id ? 'Commitment updated' : 'Commitment added');
      } catch (err) {
        showToast(err.message || 'Save failed');
      } finally {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Save';
      }
    });

    document.getElementById('evtDeleteBtn').addEventListener('click', async () => {
      const id = document.getElementById('evtId').value.trim();
      if (!id) return;
      const evtTitle = document.getElementById('evtTitle').value.trim() || 'this commitment';
      const delBtn = document.getElementById('evtDeleteBtn');

      if (typeof window.showCustomConfirm === 'function') {
        const confirmed = await window.showCustomConfirm({
          title: 'Delete Commitment',
          message: `Are you sure you want to delete "${evtTitle}"? This action cannot be undone.`,
          confirmText: 'Delete',
          cancelText: 'Cancel',
          isDestructive: true,
          successMessage: 'Commitment Deleted',
          async onConfirm() {
            delBtn.disabled = true;
            try {
              state.events = await getAdapter().deleteEvent(state, id);
              return true;
            } catch (err) {
              showToast(err.message || 'Delete failed', true);
              return false;
            } finally {
              delBtn.disabled = false;
            }
          }
        });
        if (confirmed) {
          closeEventModal();
          renderAll();
        }
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeEventModal();
        closeMorePopover();
      }
    });
  }

  /* ---------- Boot ---------- */
  async function init() {
    document.getElementById('calTodayBadge').textContent = String(today.getDate());

    const params = new URLSearchParams(window.location.search);
    state.ownerId = (params.get('id') || '').trim();
    const rawMode = (params.get('mode') || '').trim().toLowerCase();
    state.mode = rawMode || (state.ownerId ? 'profile' : 'org');
    state.customTitle = (params.get('title') || '').trim();
    state.returnUrl = (params.get('from') || '').trim();

    // Collapse sidebar by default on mobile screens
    if (window.innerWidth <= 768) {
      document.getElementById('calWorkspace').classList.add('sidebar-collapsed');
    }
    syncHeaderBrandVisibility();

    // Hydrate profile context from sessionStorage if opened from profile.html
    if (state.mode === 'profile' && state.ownerId) {
      try {
        const raw = sessionStorage.getItem('calendar_profile_ctx_' + state.ownerId)
          || sessionStorage.getItem('profile_node_' + state.ownerId);
        if (raw) state.person = JSON.parse(raw);
      } catch (_) {}
    }

    const headerInfo = getAdapter().resolveHeader(state);
    document.getElementById('calHeaderTitle').textContent = headerInfo.title;
    document.getElementById('calHeaderSubtitle').textContent = headerInfo.subtitle;
    document.title = headerInfo.subtitle ? `${headerInfo.title} (${headerInfo.subtitle}) — Calendar` : `${headerInfo.title} — Calendar`;

    const headerAvatar = document.getElementById('calHeaderAvatar');
    const headerFallback = document.getElementById('calHeaderIconFallback');
    if (headerAvatar && headerFallback) {
      if (state.mode === 'profile') {
        headerAvatar.src = headerInfo.photo || 'images/default.png';
        headerAvatar.alt = headerInfo.title || 'User photo';
        headerAvatar.style.display = 'block';
        headerFallback.style.display = 'none';
      } else if (state.mode === 'org') {
        headerAvatar.style.display = 'none';
        headerFallback.style.display = 'none';
      } else {
        headerAvatar.style.display = 'none';
        headerFallback.style.display = 'inline-flex';
      }
    }

    loadLocalCategoryPrefs();
    loadLocalViewSettings();
    renderOwnerCard();
    renderCategories();
    bindEvents();
    renderAll();

    try {
      state.events = await getAdapter().loadEvents(state);
      renderAll();
    } catch (err) {
      showToast(err.message || 'Could not load commitments');
    }
  }

  // Expose pluggable registry for future calendar modes across the app
  window.CalendarApp = {
    registerMode(name, adapter) {
      if (name && adapter) CalendarModes[String(name).toLowerCase()] = adapter;
    },
    reload() { renderAll(); }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
