// ============================================================================
// Core Application Runtime (app.js)
// Shared across Org Chart, Dashboard, Data Table, Map, and Profile pages.
// Page-specific logic lives in chart.js, dashboard.js, data.js, map.js, and profile.js.
// ============================================================================

// Data access visibility control
let CURRENT_DATA_ACCESS = '';
let CURRENT_USER_ROLE = null; // 'admin', 'co', etc. If 'admin' we bypass filtering
let VISIBLE_NODE_SET = null; // Set of visible node IDs based on data access
let DATA_VERSION = 0; // Bumps when data is (re)loaded to invalidate caches
let AUTH_READY = false; // Becomes true after data access is hydrated or fetched
let CURRENT_DATA_ACCESS_MODE = 'path'; // 'path' | 'node'
let CURRENT_DATA_ACCESS_ANCHOR = '';   // Node ID for 'node' mode
let CURRENT_USER_ID = null;            // Set after auth check

// Synchronously hydrate auth & data access from sessionStorage at 0ms so initial render never waits on network
(function hydrateCachedAuthSync() {
  try {
    const raw = sessionStorage.getItem('auth_cache_v1');
    if (raw) {
      const cached = JSON.parse(raw);
      if (cached && cached.authenticated) {
        CURRENT_USER_ID = cached.user_id || null;
        CURRENT_USER_ROLE = cached.role || sessionStorage.getItem('user_role') || null;
        CURRENT_DATA_ACCESS = (cached.data_access || '').trim();
        CURRENT_DATA_ACCESS_MODE = (cached.data_access_mode || 'path').trim() || 'path';
        CURRENT_DATA_ACCESS_ANCHOR = (cached.data_access_anchor || '').trim();
        AUTH_READY = true;
        return;
      }
    }
    const fallbackRole = sessionStorage.getItem('user_role');
    if (fallbackRole) {
      CURRENT_USER_ROLE = fallbackRole;
    }
  } catch (_) {}
})();

// Build and send client meta once per session
function sendClientMetaOnce(sessionId) {
  try {
    if (!sessionId) return;
    const key = 'client_meta_sent:' + sessionId;
    try { if (localStorage.getItem(key) === '1') return; } catch (_) {}
    const meta = buildClientMeta();
    const body = new URLSearchParams({ action: 'session_update_meta', session_id: sessionId, client_meta: JSON.stringify(meta) });
    fetch('auth.php', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body
    }).then(r => r.json()).then(res => {
      if (res && res.success) {
        try { localStorage.setItem(key, '1'); } catch (_) {}
      }
    }).catch(() => {});
  } catch (_) {}
}

function buildClientMeta() {
  const m = {};
  try {
    m.screen = {
      w: (screen && screen.width) || null,
      h: (screen && screen.height) || null,
      aw: (screen && screen.availWidth) || null,
      ah: (screen && screen.availHeight) || null,
      cd: (screen && screen.colorDepth) || null,
      pd: (screen && screen.pixelDepth) || null
    };
  } catch (_) {}
  try {
    m.viewport = { w: window.innerWidth || null, h: window.innerHeight || null, dpr: (window.devicePixelRatio || 1) };
  } catch (_) {}
  try { m.ua = navigator.userAgent || ''; } catch (_) { m.ua = ''; }
  try { m.language = navigator.language || ''; } catch (_) {}
  try { m.languages = navigator.languages || []; } catch (_) {}
  try { m.platform = (navigator.platform || (navigator.userAgentData && navigator.userAgentData.platform) || ''); } catch (_) {}
  try { m.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (_) {}
  try { m.utcOffsetMinutes = -new Date().getTimezoneOffset(); } catch (_) {}
  try {
    const c = (navigator.connection || navigator.mozConnection || navigator.webkitConnection);
    if (c) m.network = { effectiveType: c.effectiveType || '', downlink: c.downlink || null, rtt: c.rtt || null, saveData: !!c.saveData };
  } catch (_) {}
  try { m.hardware = { cores: navigator.hardwareConcurrency || null, memory: navigator.deviceMemory || null }; } catch (_) {}
  try { m.inputs = { maxTouchPoints: navigator.maxTouchPoints || 0, touchSupport: ('ontouchstart' in window) }; } catch (_) {}
  try {
    const ua = (m.ua || '').toLowerCase();
    let deviceType = 'desktop';
    if (/mobile|iphone|android|opera mini|iemobile|wpdesktop/.test(ua)) deviceType = 'mobile';
    else if (/ipad|tablet/.test(ua)) deviceType = 'tablet';
    const browser = (/chrome|crios/.test(ua) && !/edge|edg\//.test(ua)) ? 'Chrome' : (/edg\//.test(ua) ? 'Edge' : (/safari/.test(ua) && !/chrome|crios|edg\//.test(ua) ? 'Safari' : (/firefox|fxios/.test(ua) ? 'Firefox' : 'Other')));
    const os = (/windows nt 10/.test(ua) ? 'Windows 10/11' : (/windows nt/.test(ua) ? 'Windows' : (/android/.test(ua) ? 'Android' : (/iphone|ipad|ios/.test(ua) ? 'iOS' : (/mac os x/.test(ua) ? 'macOS' : 'Other')))));
    m.derived = { deviceType, browser, os };
  } catch (_) {}
  try { m.cookiesEnabled = navigator.cookieEnabled; } catch (_) {}
  return m;
}

// --- Client auto-update: force-refresh when a new version is deployed ---
try { window.APP_VERSION = window.APP_VERSION || ''; } catch (_) {}
(function () {
  async function checkForUpdate() {
    try {
      const resp = await fetch('version.json?ts=' + Date.now(), { cache: 'no-store' });
      if (!resp.ok) return;
      const json = await resp.json().catch(() => null);
      const latest = json && (json.version || json.V || json.app_version);
      let current = (typeof APP_VERSION !== 'undefined') ? APP_VERSION : (window.APP_VERSION || '');
      if (!current) {
        try { current = sessionStorage.getItem('app_version') || ''; } catch (_) {}
      }
      if (!current && latest) {
        try { window.APP_VERSION = latest; } catch (_) {}
        try { sessionStorage.setItem('app_version', latest); } catch (_) {}
        return;
      }
      if (latest && current && latest !== current && !window.__reloadingForUpdate) {
        window.__reloadingForUpdate = true;
        try { sessionStorage.setItem('app_version', latest); } catch (_) {}
        try {
          document.querySelectorAll('link[rel="stylesheet"]').forEach(link => {
            if (!link.href) return;
            const url = new URL(link.href, window.location.origin);
            if (!url.pathname.endsWith('.css')) return;
            url.searchParams.set('v', latest);
            link.href = url.toString();
          });
        } catch (_) {}
        const url = new URL(window.location.href);
        url.searchParams.set('v', latest || String(Date.now()));
        window.location.replace(url.toString());
      }
    } catch (_) {}
  }
  try { setTimeout(checkForUpdate, 1500); } catch (_) {}
  try { setInterval(checkForUpdate, 30 * 60 * 1000); } catch (_) {}
})();

function triggerAllPageRenders() {
  try {
    if (Array.isArray(window.data) && window.data.length) {
      if (typeof layoutAndRender === 'function') layoutAndRender();
      if (typeof renderDataTable === 'function') renderDataTable();
      if (typeof renderDashboardCharts === 'function') renderDashboardCharts();
      if (typeof handleStateSelectionChange === 'function') handleStateSelectionChange();
      if (typeof handleListSelectionChangeRight === 'function') handleListSelectionChangeRight();
      if (typeof renderRemarksCard === 'function') renderRemarksCard();
      if (typeof window.onMapDataReady === 'function') window.onMapDataReady();
    }
  } catch (_) {}
}

// Check authentication using unified single-roundtrip endpoint + sessionStorage hydration
function checkAuth() {
  if (window.location.pathname.endsWith('login.html')) {
    return;
  }

  fetch('auth.php?action=check', { credentials: 'same-origin' })
    .then(response => {
      if (!response.ok) throw new Error('Network response was not ok');
      return response.json();
    })
    .then(res => {
      if (!res.authenticated) {
        try {
          sessionStorage.removeItem('auth_cache_v1');
          sessionStorage.removeItem('auth_username');
        } catch (_) {}
        window.location.href = 'login.html';
        return;
      }

      const usernameEl = document.getElementById('username');
      const menuUsernameEl = document.getElementById('menuUsername');
      const uname = res.username || 'User';
      if (usernameEl) usernameEl.textContent = uname;
      if (menuUsernameEl) menuUsernameEl.textContent = uname;

      // Defer session tracking so it never competes with initial page render
      try { setTimeout(initSessionTracking, 600); } catch (_) {}

      const prevRole = CURRENT_USER_ROLE || '';
      const prevAccess = CURRENT_DATA_ACCESS || '';
      const prevMode = CURRENT_DATA_ACCESS_MODE || 'path';
      const prevAnchor = CURRENT_DATA_ACCESS_ANCHOR || '';
      const wasReady = AUTH_READY;

      CURRENT_USER_ID = res.user_id || CURRENT_USER_ID;
      if (res.role) {
        CURRENT_USER_ROLE = res.role;
      }
      if (typeof res.data_access !== 'undefined') {
        CURRENT_DATA_ACCESS = (res.data_access || '').trim();
        CURRENT_DATA_ACCESS_MODE = (res.data_access_mode || 'path').trim() || 'path';
        CURRENT_DATA_ACCESS_ANCHOR = (res.data_access_anchor || '').trim();
      }
      AUTH_READY = true;

      try {
        sessionStorage.setItem('auth_username', uname);
        if (CURRENT_USER_ROLE) sessionStorage.setItem('user_role', CURRENT_USER_ROLE);
        sessionStorage.setItem('auth_cache_v1', JSON.stringify({
          authenticated: true,
          user_id: CURRENT_USER_ID,
          username: uname,
          role: CURRENT_USER_ROLE,
          data_access: CURRENT_DATA_ACCESS,
          data_access_mode: CURRENT_DATA_ACCESS_MODE,
          data_access_anchor: CURRENT_DATA_ACCESS_ANCHOR,
          ts: Date.now()
        }));
      } catch (_) {}

      const accessChanged = !wasReady ||
        prevRole !== (CURRENT_USER_ROLE || '') ||
        prevAccess !== (CURRENT_DATA_ACCESS || '') ||
        prevMode !== (CURRENT_DATA_ACCESS_MODE || 'path') ||
        prevAnchor !== (CURRENT_DATA_ACCESS_ANCHOR || '');

      if (accessChanged) {
        try { if (typeof visibilityCache !== 'undefined') visibilityCache.clear(); } catch (_) {}
        try { if (typeof processedPostings !== 'undefined') processedPostings.clear(); } catch (_) {}
        triggerAllPageRenders();
      }
    })
    .catch(error => {
      console.error('Auth check failed:', error);
      if (!AUTH_READY && !window.location.pathname.endsWith('login.html')) {
        window.location.href = 'login.html';
      }
    });
}

function wireLogoutElement(el) {
  if (!el || el._logoutWired) return;
  el._logoutWired = true;
  el.addEventListener('click', async function (e) {
    e.preventDefault();
    try {
      const sid = (localStorage.getItem('current_session_id') || sessionStorage.getItem('current_session_id'));
      if (sid) {
        const body = new URLSearchParams({ action: 'session_end', session_id: sid });
        if (navigator && typeof navigator.sendBeacon === 'function') {
          try { navigator.sendBeacon('auth.php', body); } catch (_) {}
        } else {
          try {
            await fetch('auth.php', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body, keepalive: true });
          } catch (_) {}
        }
      }
    } catch (_) {}
    try { localStorage.removeItem('current_session_id'); localStorage.removeItem('session_token'); } catch (_) {}
    try {
      sessionStorage.removeItem('current_session_id');
      sessionStorage.removeItem('session_token');
      sessionStorage.removeItem('auth_cache_v1');
      sessionStorage.removeItem('auth_username');
      sessionStorage.removeItem('user_role');
    } catch (_) {}
    try {
      await fetch('auth.php?action=logout', { credentials: 'same-origin' });
    } catch (_) {}
    window.location.href = 'login.html';
  });
}

// Initialize auth checks and logout handlers robustly
function initApp() {
  try { checkAuth(); } catch (_) {}
  wireLogoutElement(document.getElementById('logoutBtn'));
  wireLogoutElement(document.getElementById('menuLogoutBtn'));
}

// --- Session tracking: per-tab session with heartbeat and graceful end ---
function initSessionTracking() {
  try {
    if (window.__sessionTrackingBound) return;
    window.__sessionTrackingBound = true;

    let tok = null;
    try { tok = localStorage.getItem('session_token') || sessionStorage.getItem('session_token'); } catch (_) {}
    if (!tok) {
      try {
        tok = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : (Date.now() + '-' + Math.random().toString(36).slice(2));
      } catch (_) { tok = String(Date.now()); }
      try { localStorage.setItem('session_token', tok); } catch (_) { try { sessionStorage.setItem('session_token', tok); } catch (_) {} }
    }

    const entry = (location && (location.pathname + location.search)) || '';
    const startSession = () => {
      fetch('auth.php', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ action: 'session_start', session_token: tok, entry_url: entry })
      }).then(r => r.json()).then(res => {
        if (res && res.success && res.session_id) {
          try { localStorage.setItem('current_session_id', String(res.session_id)); } catch (_) { try { sessionStorage.setItem('current_session_id', String(res.session_id)); } catch (_) {} }
          try { sendClientMetaOnce(String(res.session_id)); } catch (_) {}
        }
      }).catch(() => {});
    };
    if (document.visibilityState === 'visible') {
      startSession();
    } else {
      const onVis = () => {
        if (document.visibilityState === 'visible') {
          document.removeEventListener('visibilitychange', onVis);
          startSession();
        }
      };
      document.addEventListener('visibilitychange', onVis);
    }

    if (!window.__sessionHeartbeatTimer) {
      window.__sessionHeartbeatTimer = setInterval(() => {
        try {
          if (document.visibilityState !== 'visible') return;
          const sid = (localStorage.getItem('current_session_id') || sessionStorage.getItem('current_session_id'));
          if (!sid) return;
          fetch('auth.php', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ action: 'session_heartbeat', session_id: sid })
          }).catch(() => {});
        } catch (_) {}
      }, 2 * 60 * 1000);
    }

    const onVisibleHeartbeat = () => {
      try {
        if (document.visibilityState !== 'visible') return;
        const sid = (localStorage.getItem('current_session_id') || sessionStorage.getItem('current_session_id'));
        if (!sid) return;
        fetch('auth.php', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ action: 'session_heartbeat', session_id: sid })
        }).catch(() => {});
      } catch (_) {}
    };
    document.addEventListener('visibilitychange', onVisibleHeartbeat);

    const onPageHide = () => {
      try {
        const sid = (localStorage.getItem('current_session_id') || sessionStorage.getItem('current_session_id'));
        if (!sid) return;
        const body = new URLSearchParams({ action: 'session_heartbeat', session_id: sid });
        if (navigator && typeof navigator.sendBeacon === 'function') {
          try { navigator.sendBeacon('auth.php', body); } catch (_) {}
        } else {
          fetch('auth.php', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body,
            keepalive: true
          }).catch(() => {});
        }
      } catch (_) {}
    };
    window.addEventListener('pagehide', onPageHide);
  } catch (_) {}
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}

document.addEventListener('navbarLoaded', () => {
  try {
    wireLogoutElement(document.getElementById('menuLogoutBtn'));
    wireLogoutElement(document.getElementById('logoutBtn'));
  } catch (_) {}
});

/* ---------------- CSV PARSER ---------------- */
function parseCSV(text) {
  const rows = []; let cur = '', row = [], inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i], n = text[i + 1];
    if (c === '"') {
      if (inQ && n === '"') { cur += '"'; i++; } else inQ = !inQ;
    } else if (c === ',' && !inQ) { row.push(cur); cur = ''; }
    else if ((c === '\n' || c === '\r') && !inQ) {
      if (cur !== '' || row.length) { row.push(cur); rows.push(row); row = []; cur = ''; }
    } else cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  if (rows.length && rows[0].length) rows[0][0] = rows[0][0].replace(/^\uFEFF/, '');
  return rows;
}

/* ---------------- Schema ---------------- */
// IMPORTANT: Do NOT change, reorder, or insert into the existing column sequence below.
// The sequence of these columns is used in multiple places across the app and linked Excel/CSV files.
// Any new data field/column MUST be appended at the very right (end of the array) so existing
// columns are not shifted and linked data is not corrupted.
const SCHEMA = [
  "Ser", "Army No", "Rank", "Name", "Appt", "Unit Appt", "Prev Unit", "Arms",
  "Course/Batch", "Date of Birth", "Gender", "Joined Army", "Retd Dt", "Dist", "House",
  "Marital Status", "Children", "Posting", "Qual", "Course", "Cadre", "IPFT", "RET", "Med", "Passport No", "Med Cat", "Flt No",
  "Pers Mobile", "Family Mobile", "Blood Gp", "Specialist", "ManagerID", "Rmk", "Photo", "RelationType", "Email", "Religion", "Punishment"
];

/* ---------------- Model & History ---------------- */
let data = [];
Object.defineProperty(window, 'data', {
  get: () => data,
  set: (val) => { data = val; },
  configurable: true
});
let nodesById = new Map(), roots = [], positions = new Map();
let historyStack = [], redoStack = [];
let filterVisible = false;
let activeFilters = [];
let isMultiSelectDropdownOpen = false;
let isEditing = false;
let dashboardSelectedState = 'Parade State';

/* ---------------- Remarks Metadata & Timestamps ---------------- */
const REMARKS_META_STORAGE_KEY = 'orgchart_remarks_meta';

function getRemarksMeta() {
  try {
    const raw = localStorage.getItem(REMARKS_META_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch (_) {
    return {};
  }
}

function saveRemarksMeta(meta) {
  try {
    localStorage.setItem(REMARKS_META_STORAGE_KEY, JSON.stringify(meta));
  } catch (_) {}
}

function recordRemarkEdit(armyOrId) {
  if (!armyOrId) return;
  const key = String(armyOrId).trim();
  const meta = getRemarksMeta();
  meta[key] = {
    timestamp: Date.now(),
    updated_at: new Date().toISOString()
  };
  saveRemarksMeta(meta);
  try {
    fetch('save_data.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'update_remark_meta',
        army_no: key,
        timestamp: Date.now()
      })
    }).catch(() => {});
  } catch (_) {}
}
window.getRemarksMeta = getRemarksMeta;
window.saveRemarksMeta = saveRemarksMeta;
window.recordRemarkEdit = recordRemarkEdit;

/* ---------------- Shared Lookup Constants ---------------- */
const BANGLADESH_DISTRICTS = [
  "Bagerhat", "Bandarban", "Barguna", "Barishal", "Bhola", "Bogura", "Brahmanbaria", "Chandpur", "Chapai Nawabganj", "Chattogram", "Chuadanga",
  "Cox's Bazar", "Cumilla", "Dhaka", "Dinajpur", "Faridpur", "Feni", "Gaibandha", "Gazipur", "Gopalganj", "Habiganj",
  "Jamalpur", "Jashore", "Jhalokathi", "Jhenaidah", "Joypurhat", "Khagrachari", "Khulna", "Kishoreganj", "Kurigram", "Kushtia",
  "Lakshmipur", "Lalmonirhat", "Madaripur", "Magura", "Manikganj", "Meherpur", "Moulvibazar", "Munshiganj", "Mymensingh", "Naogaon",
  "Narail", "Narayanganj", "Narsingdi", "Natore", "Netrokona", "Nilphamari", "Noakhali", "Pabna", "Panchagarh", "Patuakhali",
  "Pirojpur", "Rajbari", "Rajshahi", "Rangamati", "Rangpur", "Satkhira", "Shariatpur", "Sherpur", "Sirajganj", "Sunamganj",
  "Sylhet", "Tangail", "Thakurgaon"
];

const ARMS_SERVICES = [
  "AC", "Arty", "AAD", "Engrs", "Sigs", "BIR", "EB", "ASC", "AMC", "ORD", "EME", "RVFC", "ADC", "AEC", "JAG", "AFNS", "Army Avn"
].sort((a, b) => a.localeCompare(b));

const BLOOD_GROUPS = ["O+", "O-", "A+", "A-", "B+", "B-", "AB+", "AB-"];
const MARITAL_STATUSES = ["Married", "Unmarried"];
const GENDERS = ["Male", "Female", "Other"];

/* ---------------- Data Access Helpers ---------------- */
let processedPostings = new Map();
function getProcessedPath(posting) {
  if (!processedPostings.has(posting)) {
    processedPostings.set(posting, splitPath(posting));
  }
  return processedPostings.get(posting);
}
function normalizeSegment(s) {
  return (s || '').replace(/\s+HQ$/i, '').trim().replace(/\s+/g, ' ');
}
function splitPath(path) {
  if (!path) return [];
  return path.split(',').map(p => normalizeSegment(p)).filter(Boolean);
}
function matchesDataAccess(posting, access) {
  if (!access || (CURRENT_USER_ROLE && CURRENT_USER_ROLE.toLowerCase() === 'admin')) return true;
  const postSegs = getProcessedPath(posting);
  const accSegs = splitPath(access);
  if (accSegs.length === 0) return true;
  if (postSegs.length < accSegs.length) return false;
  for (let i = 0; i < accSegs.length; i++) {
    if (postSegs[i].toLowerCase() !== accSegs[i].toLowerCase()) return false;
  }
  return true;
}

function resolveEffectiveAccessPath(access) {
  const accSegs = splitPath(access);
  const accLen = accSegs.length;
  if (accLen === 0) return '';

  const accLow = accSegs.map(s => s.toLowerCase());
  const allSegs = [];
  let hasExactPrefix = false;

  for (const n of data) {
    const segs = getProcessedPath(n.Posting || '');
    if (!segs.length) continue;
    allSegs.push(segs);
    if (!hasExactPrefix && segs.length >= accLen) {
      let ok = true;
      for (let i = 0; i < accLen; i++) {
        if ((segs[i] || '').toLowerCase() !== accLow[i]) { ok = false; break; }
      }
      if (ok) hasExactPrefix = true;
    }
  }

  // If the exact saved path prefix already exists in the chart, keep it strictly
  // so it can never be hijacked by a deeper unit sharing the same trailing name.
  if (hasExactPrefix) {
    return accSegs.join(', ');
  }

  // Progressive tail-layer uniqueness resolution:
  // Start with up to 4 tail layers (or all available layers if < 4).
  // If multiple distinct units share that tail, expand to 5th, 6th, ... layers until unique.
  // If still ambiguous (or not found), fail closed (return null) to prevent cross-unit leakage.
  const findCandidatesByTail = (tailLen) => {
    const tailLow = accLow.slice(accLen - tailLen);
    const candidates = new Map();
    for (const segs of allSegs) {
      if (segs.length < tailLen) continue;
      for (let endIdx = tailLen; endIdx <= segs.length; endIdx++) {
        let ok = true;
        for (let i = 0; i < tailLen; i++) {
          if ((segs[endIdx - tailLen + i] || '').toLowerCase() !== tailLow[i]) {
            ok = false;
            break;
          }
        }
        if (ok) {
          const prefix = segs.slice(0, endIdx);
          const key = prefix.map(s => s.toLowerCase()).join('\0');
          if (!candidates.has(key)) candidates.set(key, prefix);
        }
      }
    }
    return Array.from(candidates.values());
  };

  const startLen = Math.min(4, accLen);
  for (let k = startLen; k <= accLen; k++) {
    const matches = findCandidatesByTail(k);
    if (matches.length === 1) {
      return matches[0].join(', ');
    }
    if (matches.length === 0) {
      return null;
    }
    // matches.length > 1: ambiguous at k tail layers -> expand to k + 1 if available
  }

  // Still ambiguous even after checking all available layers -> fail closed
  return null;
}

let visibilityCache = new Map();
function recomputeVisibility() {
  const cacheKey = `${CURRENT_DATA_ACCESS || ''}_${CURRENT_DATA_ACCESS_MODE || 'path'}_${CURRENT_DATA_ACCESS_ANCHOR || ''}_${CURRENT_USER_ROLE || ''}_v${DATA_VERSION}`;
  if (visibilityCache.has(cacheKey)) {
    VISIBLE_NODE_SET = visibilityCache.get(cacheKey);
    return;
  }

  const isAdmin = (CURRENT_USER_ROLE && CURRENT_USER_ROLE.toLowerCase() === 'admin');
  const mode = (CURRENT_DATA_ACCESS_MODE || 'path');
  const hasAccessPath = !!(CURRENT_DATA_ACCESS && CURRENT_DATA_ACCESS.trim());
  const hasAnchor = !!(CURRENT_DATA_ACCESS_ANCHOR && CURRENT_DATA_ACCESS_ANCHOR.trim());

  try { window.NO_DATA_MESSAGE = false; } catch (_) {}

  if (isAdmin && ((mode === 'path' && !hasAccessPath) || (mode === 'node' && !hasAnchor))) {
    VISIBLE_NODE_SET = null;
    visibilityCache.set(cacheKey, VISIBLE_NODE_SET);
    return;
  }

  if (!isAdmin) {
    if (mode === 'path' && !hasAccessPath) {
      VISIBLE_NODE_SET = new Set();
      try { window.NO_DATA_MESSAGE = true; } catch (_) {}
      visibilityCache.set(cacheKey, VISIBLE_NODE_SET);
      return;
    }
    if (mode === 'node' && !hasAnchor) {
      VISIBLE_NODE_SET = new Set();
      try { window.NO_DATA_MESSAGE = true; } catch (_) {}
      visibilityCache.set(cacheKey, VISIBLE_NODE_SET);
      return;
    }
  }

  if (mode === 'path') {
    const set = new Set();
    const effectiveAccess = resolveEffectiveAccessPath(CURRENT_DATA_ACCESS);
    if (effectiveAccess) {
      for (const n of data) {
        if (matchesDataAccess(n.Posting || '', effectiveAccess)) {
          set.add(n.ID);
        }
      }
    }
    VISIBLE_NODE_SET = set;
  } else if (mode === 'node') {
    const anchorId = (CURRENT_DATA_ACCESS_ANCHOR || '').trim();
    let anchorNode = nodesById.get(anchorId);
    if (!anchorNode && anchorId) {
      const low = anchorId.toLowerCase();
      const norm = low.replace(/[\s\-_]+/g, '');
      anchorNode = data.find(n => {
        const id = String(n.ID || '').trim().toLowerCase();
        const army = String(n['Army No'] || '').trim().toLowerCase();
        return id === low || army === low ||
          (norm && (id.replace(/[\s\-_]+/g, '') === norm || army.replace(/[\s\-_]+/g, '') === norm));
      });
    }
    const set = new Set();
    if (anchorNode) {
      const stack = [anchorNode];
      while (stack.length) {
        const cur = stack.pop();
        if (!cur || set.has(cur.ID)) continue;
        set.add(cur.ID);
        if (Array.isArray(cur._children)) cur._children.forEach(ch => { if (ch) stack.push(ch); });
        if (Array.isArray(cur._staff)) cur._staff.forEach(st => { if (st) stack.push(st); });
      }
    }
    VISIBLE_NODE_SET = set;
  } else {
    VISIBLE_NODE_SET = new Set();
  }
  visibilityCache.set(cacheKey, VISIBLE_NODE_SET);
}

function getVisibleData() {
  try { recomputeVisibility(); } catch (_) {}
  if (VISIBLE_NODE_SET === null) return data;
  return data.filter(n => VISIBLE_NODE_SET.has(n.ID));
}

function filterByVisibility(arr) {
  try { recomputeVisibility(); } catch (_) {}
  if (VISIBLE_NODE_SET === null) return arr;
  return arr.filter(n => VISIBLE_NODE_SET.has(n.ID));
}

// Refresh user's access settings from server and re-render chart
async function refreshUserAccessAndRender() {
  if (!CURRENT_USER_ID) return;
  try {
    const res = await fetch('auth.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ action: 'get_user_data_access', user_id: CURRENT_USER_ID })
    });
    const json = await res.json();
    if (json && json.success) {
      CURRENT_DATA_ACCESS = (json.data_access || '').trim();
      CURRENT_DATA_ACCESS_MODE = (json.data_access_mode || 'path').trim() || 'path';
      CURRENT_DATA_ACCESS_ANCHOR = (json.data_access_anchor || '').trim();
      try {
        const raw = sessionStorage.getItem('auth_cache_v1');
        if (raw) {
          const cached = JSON.parse(raw);
          cached.data_access = CURRENT_DATA_ACCESS;
          cached.data_access_mode = CURRENT_DATA_ACCESS_MODE;
          cached.data_access_anchor = CURRENT_DATA_ACCESS_ANCHOR;
          sessionStorage.setItem('auth_cache_v1', JSON.stringify(cached));
        }
      } catch (_) {}
      try { if (typeof visibilityCache !== 'undefined') visibilityCache.clear(); } catch (_) {}
      try { if (typeof processedPostings !== 'undefined') processedPostings.clear(); } catch (_) {}
      try {
        if (typeof buildTree === 'function') buildTree();
        triggerAllPageRenders();
      } catch (_) {}
    }
  } catch (_) {}
}

// Serialize only canonical fields for saving to CSV
function serializeForSave(arr) {
  if (!Array.isArray(arr)) return arr;
  return arr.map(n => {
    const o = {};
    for (const k of SCHEMA) { o[k] = n[k] != null ? n[k] : ''; }
    return o;
  });
}

function pushHistory() {
  historyStack.push(JSON.stringify(data));
  if (historyStack.length > 80) historyStack.shift();
  redoStack = [];
  updateUndoRedoButtons();
}

function undo() {
  if (!historyStack.length) return;
  const cur = JSON.stringify(data);
  redoStack.push(cur);
  const snap = historyStack.pop();
  data.length = 0;
  data.push(...JSON.parse(snap));
  if (typeof buildTree === 'function') buildTree();
  if (typeof layoutAndRender === 'function') layoutAndRender();
  if (typeof renderDataTable === 'function') renderDataTable();
  if (typeof handleStateSelectionChange === 'function') handleStateSelectionChange();
  saveDataToServer(data);
  updateUndoRedoButtons();
}

function redo() {
  if (!redoStack.length) return;
  const cur = JSON.stringify(data);
  historyStack.push(cur);
  const snap = redoStack.pop();
  data.length = 0;
  data.push(...JSON.parse(snap));
  if (typeof buildTree === 'function') buildTree();
  if (typeof layoutAndRender === 'function') layoutAndRender();
  if (typeof renderDataTable === 'function') renderDataTable();
  if (typeof handleStateSelectionChange === 'function') handleStateSelectionChange();
  saveDataToServer(data);
  updateUndoRedoButtons();
}

/* ---------------- Date & Duration Helpers ---------------- */
function cryptoRandomId() { return 'ID-' + Math.random().toString(36).slice(2, 10); }

function calculateDuration(dateFrom, dateTo) {
  if (!dateFrom || !dateTo) return null;
  const from = new Date(dateFrom);
  const to = new Date(dateTo);
  if (isNaN(from.getTime()) || isNaN(to.getTime())) return null;

  let years = to.getFullYear() - from.getFullYear();
  let months = to.getMonth() - from.getMonth();
  let days = to.getDate() - from.getDate();

  if (days < 0) {
    months--;
    const lastMonth = new Date(to.getFullYear(), to.getMonth(), 0);
    days += lastMonth.getDate();
  }
  if (months < 0) {
    years--;
    months += 12;
  }
  return { years, months, days };
}

function formatDuration(duration) {
  if (!duration) return '';
  const parts = [];
  if (duration.years > 0) parts.push(`${duration.years}y`);
  if (duration.months > 0) parts.push(`${duration.months}m`);
  if (duration.days > 0) parts.push(`${duration.days}d`);
  return parts.join(', ');
}

function parseDateString(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const trimmed = dateStr.trim();
  const match = trimmed.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (!match) return null;

  const day = parseInt(match[1], 10);
  const month = parseInt(match[2], 10) - 1;
  const year = parseInt(match[3], 10);

  if (day < 1 || day > 31 || month < 0 || month > 11 || year < 1900 || year > 2100) {
    return null;
  }
  const date = new Date(year, month, day);
  if (date.getFullYear() !== year || date.getMonth() !== month || date.getDate() !== day) {
    return null;
  }
  return date;
}

function formatDateForView(dateStr, columnType) {
  if (!dateStr || typeof dateStr !== 'string') return dateStr;
  const parsedDate = parseDateString(dateStr);
  if (!parsedDate) return dateStr;

  const today = new Date();
  if (columnType === 'birth' || columnType === 'joined') {
    const duration = calculateDuration(parsedDate, today);
    const formatted = formatDuration(duration);
    return formatted || dateStr;
  } else if (columnType === 'retirement') {
    if (parsedDate < today) {
      return dateStr;
    } else {
      const duration = calculateDuration(today, parsedDate);
      const formatted = formatDuration(duration);
      return formatted || dateStr;
    }
  }
  return dateStr;
}

function rowsToObjects(rows) {
  if (!rows.length) return [];
  const header = rows[0].map(h => h.trim());
  const findIdx = (name) => header.indexOf(name);
  const idxMap = {};
  for (const key of SCHEMA) {
    idxMap[key] = findIdx(key);
  }
  const getCanon = (r, key) => {
    const i = idxMap[key];
    return i !== undefined && i !== -1 && r[i] != null ? String(r[i]).trim() : '';
  };

  return rows.slice(1).map(r => {
    const armyNo = getCanon(r, "Army No");
    const ser = getCanon(r, "Ser");
    const obj = {
      ID: (armyNo || ser || cryptoRandomId()),
      ManagerID: getCanon(r, "ManagerID") || ''
    };
    for (const key of SCHEMA) {
      obj[key] = getCanon(r, key);
    }
    obj.Position = obj["Appt"];
    obj.Department = obj["Arms"];
    obj.RelationType = (obj["RelationType"] || 'undercommand').toLowerCase();
    obj.Contact = (obj["Pers Mobile"] || '') + (obj["Family Mobile"] ? ` | Family: ${obj["Family Mobile"]}` : '');
    obj.Details = '';
    obj._children = [];
    obj._staff = [];
    obj._collapsed = false;
    obj._depth = 0;
    obj._w = null;
    obj._manualX = null;
    obj._manualY = null;
    obj._staffVisible = false;
    obj._staffChildrenExpanded = false;
    obj._staffOfStaffVisible = false;
    return obj;
  }).filter(d => d.ID);
}

/* ---------------- Build Tree (with personal staff separation) ---------------- */
function buildTree() {
  nodesById.clear(); roots = [];
  data.forEach(d => {
    d._children = [];
    d._staff = [];
    if (typeof d._collapsed === 'undefined') d._collapsed = false;
    if (typeof d._staffVisible === 'undefined') d._staffVisible = false;
    if (typeof d._staffChildrenExpanded === 'undefined') d._staffChildrenExpanded = false;
    if (typeof d._staffOfStaffVisible === 'undefined') d._staffOfStaffVisible = false;
    d._depth = 0;
    nodesById.set(d.ID, d);
  });
  data.forEach(d => {
    if (d.ManagerID && nodesById.has(d.ManagerID)) {
      const parent = nodesById.get(d.ManagerID);
      if (d.RelationType && (d.RelationType === 'personal' || d.RelationType === 'personalstaff' || d.RelationType === 'staff')) {
        parent._staff.push(d);
      } else {
        parent._children.push(d);
      }
    } else {
      roots.push(d);
    }
  });
}

/* ---------------- Calculate Postings ---------------- */
function calculatePostings() {
  const calculatedPostings = new Map();

  function shouldHaveHQ(node) {
    if (node && node.ManagerID && nodesById.has(node.ManagerID)) {
      const manager = nodesById.get(node.ManagerID);
      if (manager && Array.isArray(manager._staff) && manager._staff.some(s => s && s.ID === node.ID)) {
        return true;
      }
    }
    return !!(node && Array.isArray(node._staff) && node._staff.length > 0);
  }

  function stripHQTokens(path) {
    return (path || '')
      .split(',')
      .map(s => s.replace(/\bHQ\b/gi, '').replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .join(', ')
      .replace(/\s+HQ$/i, '')
      .trim();
  }

  const titleCase = (str) => str.split(/\s+/).filter(Boolean)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');

  const abbrMap = {
    platoon: 'Pl', pl: 'Pl',
    company: 'Coy', coy: 'Coy',
    section: 'Sec', sec: 'Sec',
    brigade: 'Bde',
    division: 'Div',
    battalion: 'Bn',
    detachment: 'Det', det: 'Det'
  };
  const kwRegex = /\b(platoon|pl|company|coy|section|sec|brigade|division|battalion|detachment|det)\b/i;
  const reorderSet = new Set(['platoon', 'pl', 'company', 'coy', 'section', 'sec', 'detachment', 'det']);
  const preserveSet = new Set(['brigade', 'division', 'battalion']);
  const simpleUnitRegex = /^((\d+)\s+(platoon|pl|company|coy|section|sec|detachment|det)|(platoon|pl|company|coy|section|sec|detachment|det)\s+(\d+))$/i;
  const stripCmdRegex = /\b(general officer commanding|officer commanding|commanding officer|contingent commander|cc|goc|oc|co|director|dir)\b/gi;

  const normalizeUnitWithNumber = (str) => {
    const kwMatch = str.match(kwRegex);
    if (!kwMatch) return '';
    const kw = kwMatch[1].toLowerCase();
    const cleaned = str.trim().replace(/,/g, '').replace(/\s+/g, ' ');
    const simple = cleaned.match(simpleUnitRegex);
    if (simple && reorderSet.has((simple[3] || simple[4] || '').toLowerCase())) {
      const unitKey = (simple[3] || simple[4]).toLowerCase();
      const numVal = (simple[2] || simple[5]);
      return `${abbrMap[unitKey]} ${numVal}`;
    }
    if (preserveSet.has(kw)) {
      const replaced = str.replace(new RegExp(`\\b${kw}\\b`, 'i'), abbrMap[kw]);
      return titleCase(replaced);
    }
    const replaced = str.replace(new RegExp(`\\b${kw}\\b`, 'i'), abbrMap[kw]);
    return titleCase(replaced);
  };

  const normalizeApptText = (str) => {
    if (!str) return '';
    str = str.replace(stripCmdRegex, '').replace(/\bHQ\b/gi, '').replace(/,/g, '').replace(/\s+/g, ' ').trim();
    const unitPosting = normalizeUnitWithNumber(str);
    if (unitPosting) return unitPosting;
    let m = str.match(/^\s*(Coy)\s+(.+)$/i);
    if (m) return `${titleCase(m[2])} ${titleCase(m[1])}`.trim();
    m = str.match(/^\s*(.+)\s+(Coy)\s*$/i);
    if (m) return `${titleCase(m[1])} ${titleCase(m[2])}`.trim();
    return titleCase(str);
  };

  function getPosting(node) {
    if (calculatedPostings.has(node.ID)) return calculatedPostings.get(node.ID);

    if (!node.ManagerID && node._children.length === 0 && node._staff.length === 0) {
      const apptRaw = (node.Appt || '').trim();
      if (/\b(comd|commander)\b/i.test(apptRaw)) {
        let cleaned = apptRaw.replace(/\b(comd|commander)\b/gi, '')
          .replace(/\b(general officer commanding|officer commanding|commanding officer|goc|oc|co)\b/gi, '')
          .replace(/\s+/g, ' ').trim();
        const posting = normalizeApptText(cleaned);
        calculatedPostings.set(node.ID, posting);
        return posting;
      }
    }

    if (node.ManagerID && nodesById.has(node.ManagerID)) {
      const manager = nodesById.get(node.ManagerID);
      const isPersonalStaff = manager._staff.some(s => s.ID === node.ID);
      if (isPersonalStaff && node._children.length === 0 && node._staff.length === 0) {
        const managerPosting = getPosting(manager);
        calculatedPostings.set(node.ID, managerPosting);
        return managerPosting;
      }
    }

    const managerIsStaff = (() => {
      if (!node || !node.ManagerID || !nodesById.has(node.ManagerID)) return false;
      const m = nodesById.get(node.ManagerID);
      if (!m || !m.ManagerID || !nodesById.has(m.ManagerID)) return false;
      const gm = nodesById.get(m.ManagerID);
      return Array.isArray(gm._staff) && gm._staff.some(s => s && s.ID === m.ID);
    })();

    if (node.ManagerID && nodesById.has(node.ManagerID) && node._children.length === 0 && node._staff.length === 0) {
      const mgr = nodesById.get(node.ManagerID);
      const managerPosting = getPosting(mgr);
      const cleanPosting = managerPosting.replace(/\s+HQ$/, '').trim();
      calculatedPostings.set(node.ID, cleanPosting);
      return cleanPosting;
    }

    let parentPosting = '';
    if (node.ManagerID && nodesById.has(node.ManagerID)) {
      const rawParentPosting = getPosting(nodesById.get(node.ManagerID));
      if (managerIsStaff) {
        parentPosting = rawParentPosting.replace(/\s+HQ$/, '').trim();
      } else if (rawParentPosting.endsWith(' HQ')) {
        parentPosting = rawParentPosting.slice(0, -3).trim();
      } else {
        parentPosting = rawParentPosting;
      }
    }

    const appt = node.Appt || '';
    const isCommander = (node._children.length > 0 || node._staff.length > 0) && /\b(comd|commander)\b/i.test(appt);
    let ownPostingPart = isCommander ? appt.replace(/\b(comd|commander)\b/gi, '').trim() : appt;
    if (ownPostingPart) {
      ownPostingPart = normalizeApptText(ownPostingPart);
    }
    let finalPosting = parentPosting;
    if (ownPostingPart) {
      if (finalPosting) finalPosting += ', ';
      finalPosting += ownPostingPart;
    }

    const preserveEmbeddedHQ = /\bHQ\b(?!\s*$)/.test(parentPosting) || managerIsStaff;
    if (!preserveEmbeddedHQ) {
      finalPosting = stripHQTokens(finalPosting);
    }

    let allowHQ = shouldHaveHQ(node);
    if (node.RelationType && (node.RelationType === 'personal' || node.RelationType === 'personalstaff' || node.RelationType === 'staff')) {
      if (node._children.length > 0 && node._staff.length > 0) allowHQ = true;
      else if (node._children.length > 0) allowHQ = false;
      else allowHQ = true;
    }
    if (allowHQ) {
      if (!/\s+HQ$/i.test(finalPosting)) {
        finalPosting = `${(finalPosting || '').trim()} HQ`.trim();
      }
    } else {
      finalPosting = (finalPosting || '').replace(/\s+HQ$/i, '').trim();
    }

    finalPosting = titleCase((finalPosting || '').trim());
    finalPosting = finalPosting.replace(/\s+Hq$/, ' HQ').replace(/\bHq\b/g, 'HQ');

    calculatedPostings.set(node.ID, finalPosting);
    return finalPosting;
  }

  data.forEach(node => {
    node.Posting = getPosting(node);
  });
}

function loadPersonnelData(objs, recordHistory = true) {
  if (!Array.isArray(objs)) return;
  if (recordHistory) pushHistory();
  data.length = 0;
  data.push(...objs.map(o => {
    const copy = { ...o };
    if (!copy.ID && copy['Army No']) copy.ID = copy['Army No'];
    return copy;
  }));
  buildTree();
  calculatePostings();
  try { DATA_VERSION++; } catch (_) {}
  try { if (typeof visibilityCache !== 'undefined') visibilityCache.clear(); } catch (_) {}
  try { if (typeof processedPostings !== 'undefined') processedPostings.clear(); } catch (_) {}
  if (typeof layoutAndRender === 'function') layoutAndRender();
  if (typeof renderDataTable === 'function') renderDataTable();
  if (typeof renderDashboardCharts === 'function') renderDashboardCharts();
  if (typeof handleStateSelectionChange === 'function') handleStateSelectionChange();
  if (typeof handleListSelectionChangeRight === 'function') handleListSelectionChangeRight();
  if (typeof renderRemarksCard === 'function') renderRemarksCard();
  if (typeof window.onMapDataReady === 'function') window.onMapDataReady();
  try { if (typeof RenderGuard !== 'undefined') RenderGuard.schedule(); } catch (_) {}
}

function loadCSVText(text, recordHistory = true) {
  try {
    const rows = parseCSV(text).filter(r => r.length && r.join('').trim() !== '');
    const objs = rowsToObjects(rows);
    loadPersonnelData(objs, recordHistory);
  } catch (err) {
    console.error(err);
    alert('Data load failed');
  }
}

/* ---------------- Photo Version Cache & Rank Helpers ---------------- */
const photoVersions = new Map();
(function initPhotoVersions() {
  try {
    const raw = localStorage.getItem('photo_versions');
    if (raw) {
      const obj = JSON.parse(raw);
      Object.keys(obj).forEach(k => { photoVersions.set(k, obj[k]); });
    }
  } catch (_) {}
})();

function persistPhotoVersions() {
  try {
    const obj = {};
    photoVersions.forEach((v, k) => { obj[k] = v; });
    localStorage.setItem('photo_versions', JSON.stringify(obj));
  } catch (_) {}
}

async function revalidatePhotoVersion(baseUrl, photoEl) {
  if (!baseUrl || !photoEl) return;
  if (photoVersions.has(baseUrl)) return;
  try {
    const res = await fetch(`version.php?photo=${encodeURIComponent(baseUrl)}`, { cache: 'no-store' });
    if (!res.ok) return;
    const json = await res.json();
    if (!json || !json.success || !json.version) return;
    const latest = String(json.version);
    const stored = photoVersions.get(baseUrl) != null ? String(photoVersions.get(baseUrl)) : '';
    if (stored !== latest) {
      photoVersions.set(baseUrl, json.version);
      persistPhotoVersions();
      try {
        photoEl.src = `${baseUrl}?v=${latest}`;
      } catch (_) {}
    }
  } catch (_) {}
}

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

// Lightweight navigation helper for opening a profile from OrgChart / Dashboard / Data / Map.
// On profile.html, profile.js overrides window.openOverlay with openProfileOverlay.
function openOverlay(n) {
  if (!n) return;
  if (!window.location.pathname.endsWith('profile.html')) {
    try {
      sessionStorage.setItem('profile_return_url', window.location.href);
    } catch (_) {}
    try {
      sessionStorage.setItem('profile_node_' + n.ID, JSON.stringify(n));
    } catch (_) {}
    window.location.href = 'profile.html?id=' + encodeURIComponent(n.ID);
    return;
  }
  if (typeof window.openProfileOverlay === 'function') {
    window.openProfileOverlay(n);
  }
}

/* ---------- Validate & Generate Unique Army No ---------- */
function isValidArmyNo(armyNo) {
  if (!armyNo || typeof armyNo !== 'string') return false;
  const trimmed = armyNo.trim();
  if (!trimmed) return false;
  return /[1-9]/.test(trimmed);
}

function generateUniqueArmyNo(armyNo, excludeId) {
  const trimmed = armyNo.trim();
  if (!trimmed) return trimmed;

  const match = trimmed.match(/^(.+?)\s*\((\d+)\)$/);
  let base = trimmed;
  if (match) {
    base = match[1].trim();
  }

  const existingSuffixes = data
    .filter(n => n.ID !== excludeId && n["Army No"])
    .map(n => {
      const ano = n["Army No"];
      if (ano.startsWith(base)) {
        const m = ano.match(new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\((\\d+)\\)$`));
        if (m) return parseInt(m[1], 10);
        if (ano === base) return 0;
      }
      return null;
    })
    .filter(s => s !== null);

  if (existingSuffixes.length === 0) {
    return trimmed;
  }

  const suffixSet = new Set(existingSuffixes);
  let n = 1;
  while (suffixSet.has(n)) {
    n++;
  }
  return n === 0 ? base : `${base} (${n})`;
}

/* ---------- Demo Fallback & Instant-First Database Loader ---------- */
const DEMO_CSV = [
  "Ser,Army No,Rank,Name,Appt,Prev Unit,Arms,Course/Batch,Date of Birth,Joined Army,Retd Dt,Dist,House,Marital Status,Children,Posting,Qual,Course,Cadre,IPFT,RET,Med,Passport No,Med Cat,Flt No,Pers Mobile,Family Mobile,Blood Gp,Specialist,ManagerID,Rmk,Photo,RelationType",
  "1,BA-0001,Maj Gen,Alpha Rahman,Force Commander,HQ,Inf,30,2035-12-31,Dhaka,House-1,Married,2,psc,Pass,Green,F1234567,MC-001,UN123,01700000001,01900000001,A+,Ops,,alpha.jpg,undercommand"
].join('\n');

let CURRENT_DB_VERSION = '';

async function fetchAndCacheDatabaseCsv(serverVersion) {
  const r = await fetch('database.php?v=' + (serverVersion || Date.now()), { cache: 'no-store' });
  if (!r.ok) throw new Error('not found');
  const json = await r.json();
  if (!json || !json.success || !Array.isArray(json.data)) {
    throw new Error((json && json.message) || 'Invalid JSON database response');
  }
  const effectiveVer = serverVersion || String(json.version || Date.now());
  CURRENT_DB_VERSION = effectiveVer;
  const serialized = JSON.stringify(json.data);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('db_json_data', serialized);
      localStorage.setItem('db_json_version', effectiveVer);
      localStorage.removeItem('db_csv_text');
      localStorage.removeItem('db_csv_version');
    }
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem('session_db_json_data', serialized);
      sessionStorage.setItem('session_db_json_version', effectiveVer);
      sessionStorage.removeItem('session_db_csv_text');
      sessionStorage.removeItem('session_db_csv_version');
    }
  } catch (_) {}
  return json.data;
}

// Stale-While-Revalidate JSON Loader:
// 1. If localStorage/sessionStorage has cached JSON, parses & renders synchronously in 0ms!
// 2. Checks version.php in the background and only fetches database.php if MySQL data_versions changed.
async function tryLoadDatabaseCsv() {
  const cachedVersion = (typeof localStorage !== 'undefined') ? (localStorage.getItem('db_json_version') || '') : '';
  let cachedJson = (typeof localStorage !== 'undefined') ? (localStorage.getItem('db_json_data') || '') : '';

  if (!cachedJson && typeof sessionStorage !== 'undefined') {
    cachedJson = sessionStorage.getItem('session_db_json_data') || '';
  }

  if (cachedJson) {
    try {
      const parsed = JSON.parse(cachedJson);
      if (Array.isArray(parsed)) {
        CURRENT_DB_VERSION = cachedVersion || 'cached';
        loadPersonnelData(parsed, false);

        (async () => {
          try {
            const rawVer = (typeof window.__getVersionData === 'function')
              ? await window.__getVersionData()
              : await fetch('version.php', { cache: 'no-store' }).then(r => r.ok ? r.json().then(j => j.versions) : null);
            const versions = (rawVer && rawVer.versions) ? rawVer.versions : rawVer;
            const serverVersion = (versions && (versions.personnel || versions.database_csv)) ? String(versions.personnel || versions.database_csv) : '';
            if (serverVersion && serverVersion !== cachedVersion) {
              const freshData = await fetchAndCacheDatabaseCsv(serverVersion);
              if (Array.isArray(freshData)) {
                loadPersonnelData(freshData, false);
              }
            }
          } catch (_) {}
        })();
        return;
      }
    } catch (_) {
      try { localStorage.removeItem('db_json_data'); localStorage.removeItem('db_json_version'); } catch (_) {}
    }
  }

  // COLD CACHE PATH:
  try {
    let serverVersion = '';
    try {
      const rawVer = (typeof window.__getVersionData === 'function')
        ? await window.__getVersionData()
        : await fetch('version.php', { cache: 'no-store' }).then(r => r.ok ? r.json().then(j => j.versions) : null);
      const versions = (rawVer && rawVer.versions) ? rawVer.versions : rawVer;
      serverVersion = (versions && (versions.personnel || versions.database_csv)) ? String(versions.personnel || versions.database_csv) : '';
    } catch (_) {}
    const rows = await fetchAndCacheDatabaseCsv(serverVersion);
    loadPersonnelData(rows, false);
    return;
  } catch (netErr) {
    console.warn('Network fetch for database.php failed:', netErr);
  }

  loadCSVText(DEMO_CSV, false);
}

function showSaveNotification(message = 'Success', type = 'success') {
  const notification = document.getElementById('saveNotification');
  if (notification) {
    notification.textContent = '';
    const icon = document.createElement('span');
    icon.className = 'icon';
    const text = document.createElement('span');
    text.textContent = message;
    notification.appendChild(icon);
    notification.appendChild(text);
    notification.className = '';
    notification.classList.add(type);
    void notification.offsetWidth;
    notification.classList.add('show');
  }
}

// Cross-tab database synchronization
try {
  const dbSyncChannel = new BroadcastChannel('orgchart_db_sync');
  dbSyncChannel.onmessage = (event) => {
    if (event && event.data && event.data.type === 'db_updated') {
      const newVer = event.data.version || '';
      const newText = (typeof localStorage !== 'undefined') ? localStorage.getItem('db_csv_text') : null;
      if (newText && newVer !== CURRENT_DB_VERSION) {
        CURRENT_DB_VERSION = newVer;
        try {
          if (typeof sessionStorage !== 'undefined') {
            sessionStorage.setItem('session_db_csv_text', newText);
            sessionStorage.setItem('session_db_csv_version', newVer);
          }
        } catch (_) {}
        loadCSVText(newText, false);
      } else if (!newText || (newVer && newVer !== CURRENT_DB_VERSION)) {
        tryLoadDatabaseCsv();
      }
    }
  };
  window.dbSyncChannel = dbSyncChannel;
} catch (_) {}

window.addEventListener('storage', (e) => {
  if (e.key === 'db_csv_text' || e.key === 'db_csv_version') {
    const newVer = localStorage.getItem('db_csv_version') || '';
    const newText = localStorage.getItem('db_csv_text');
    if (newText && newVer !== CURRENT_DB_VERSION) {
      CURRENT_DB_VERSION = newVer;
      try {
        if (typeof sessionStorage !== 'undefined') {
          sessionStorage.setItem('session_db_csv_text', newText);
          sessionStorage.setItem('session_db_csv_version', newVer);
        }
      } catch (_) {}
      loadCSVText(newText, false);
    }
  }
});

async function syncDatabaseOnTabFocus() {
  try {
    const localVer = (typeof localStorage !== 'undefined') ? (localStorage.getItem('db_csv_version') || '') : '';
    if (localVer && CURRENT_DB_VERSION && localVer !== CURRENT_DB_VERSION) {
      const localText = localStorage.getItem('db_csv_text');
      if (localText) {
        CURRENT_DB_VERSION = localVer;
        try {
          if (typeof sessionStorage !== 'undefined') {
            sessionStorage.setItem('session_db_csv_text', localText);
            sessionStorage.setItem('session_db_csv_version', localVer);
          }
        } catch (_) {}
        loadCSVText(localText, false);
      } else {
        await tryLoadDatabaseCsv();
      }
    }
  } catch (_) {}
}

window.addEventListener('focus', syncDatabaseOnTabFocus);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    syncDatabaseOnTabFocus();
  }
});

async function refreshDatabaseCacheAfterWrite() {
  try { await refreshUserAccessAndRender(); } catch (_) {}
  try {
    const vRes = await fetch('version.php', { cache: 'no-store' });
    const vJson = await vRes.json();
    const dbVer = (vJson && vJson.versions && (vJson.versions.personnel || vJson.versions.database_csv))
      ? String(vJson.versions.personnel || vJson.versions.database_csv)
      : String(Date.now());
    if (vJson && vJson.versions) {
      try { localStorage.setItem('asset_versions_cache', JSON.stringify(vJson.versions)); } catch (_) {}
    }
    await fetchAndCacheDatabaseCsv(dbVer);
    if (window.dbSyncChannel) {
      window.dbSyncChannel.postMessage({ type: 'db_updated', version: dbVer });
    }
  } catch (_) {}
}

async function savePersonToServer(personObj, options = {}) {
  try {
    const action = options.isNew ? 'create_person' : 'update_person';
    const payload = {
      action,
      person: personObj,
      old_army_no: options.oldArmyNo || null,
      expected_updated_at: options.expectedUpdatedAt || null,
    };
    const response = await fetch('save_data.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const result = await response.json();
    if (!response.ok || !result.success) {
      throw new Error(result.message || `Server error: ${response.status}`);
    }
    await refreshDatabaseCacheAfterWrite();
    return result;
  } catch (error) {
    console.error('Error saving person:', error);
    alert(error.message || 'Failed to save person to server.');
    return null;
  }
}

async function savePersonnelBatchToServer(rows) {
  try {
    const response = await fetch('save_data.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'update_personnel_batch', rows }),
    });
    const result = await response.json();
    if (!response.ok || !result.success) {
      throw new Error(result.message || `Server error: ${response.status}`);
    }
    await refreshDatabaseCacheAfterWrite();
    return true;
  } catch (error) {
    console.error('Error saving personnel batch:', error);
    alert(error.message || 'Failed to save changes.');
    return false;
  }
}

async function reorderPersonnelOnServer(order) {
  try {
    const response = await fetch('save_data.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'reorder_personnel', order }),
    });
    const result = await response.json();
    if (!response.ok || !result.success) {
      throw new Error(result.message || `Server error: ${response.status}`);
    }
    await refreshDatabaseCacheAfterWrite();
    return true;
  } catch (error) {
    console.error('Error reordering personnel:', error);
    return false;
  }
}

// Function to save data to the server (legacy full-array signature)
async function saveDataToServer(dataToSave) {
  try {
    const serialized = serializeForSave(dataToSave);
    const response = await fetch('save_data.php', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(serialized),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Server error: ${response.status} ${response.statusText} - ${errorText}`);
    }

    const rawText = await response.text();
    let result;
    try {
      result = JSON.parse(rawText);
    } catch (parseErr) {
      throw new Error(`Invalid JSON from server: ${rawText.slice(0, 300)}`);
    }
    console.log('Save successful:', result.message);
    await refreshDatabaseCacheAfterWrite();
    return true;
  } catch (error) {
    console.error('Error saving data to server:', error);
    alert('Failed to save data to server. Check console for details.');
    return false;
  }
}

/* ---------- Init ---------- */
window.APP_DATA_READY = false;
(async function init() {
  await tryLoadDatabaseCsv();
  window.APP_DATA_READY = true;
  document.dispatchEvent(new CustomEvent('appDataReady'));
  if (window.location.pathname.endsWith('profile.html')) {
    if (typeof window.initProfilePage === 'function') {
      window.initProfilePage();
    }
  }
  if (window.location.pathname.endsWith('data.html')) {
    if (typeof renderDataTable === 'function' && document.getElementById('dataTableContainer')) {
      renderDataTable();
    }
  }
  if (window.location.pathname.endsWith('dashboard.html')) {
    if (typeof renderDashboardCharts === 'function' && document.getElementById('demographics-chart-content')) {
      renderDashboardCharts();
    }
    if (typeof renderRemarksCard === 'function' && document.getElementById('remarks-box-content')) {
      renderRemarksCard();
    }
  }
})();

window.addEventListener('resize', () => {
  if (typeof updateViewBox === 'function') updateViewBox();
});

document.addEventListener('click', (e) => {
  const target = e.target.closest('#undoBtn, #redoBtn');
  if (!target) return;
  if (target.id === 'undoBtn') {
    if (typeof undo === 'function') undo();
  } else if (target.id === 'redoBtn') {
    if (typeof redo === 'function') redo();
  }
});

function updateUndoRedoButtons() {
  const undoBtn = document.getElementById('undoBtn');
  const redoBtn = document.getElementById('redoBtn');
  const isProfilePage = window.location.pathname.endsWith('profile.html');
  if (undoBtn) {
    undoBtn.style.display = (!isProfilePage && typeof historyStack !== 'undefined' && historyStack.length > 0) ? 'inline-block' : 'none';
  }
  if (redoBtn) {
    redoBtn.style.display = (!isProfilePage && typeof redoStack !== 'undefined' && redoStack.length > 0) ? 'inline-block' : 'none';
  }
}

if (document.getElementById('undoBtn') || document.getElementById('redoBtn')) {
  updateUndoRedoButtons();
}
document.addEventListener('navbarLoaded', updateUndoRedoButtons);
