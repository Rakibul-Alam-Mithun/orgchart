/* ==========================================================================
   DASHBOARD PAGE LOGIC (dashboard.js)
   Modular, pre-indexed, event-delegated dashboard with 1-click cross-filtering,
   compound filters, global search, quick remark editing, and zero-leak bindings.
   ========================================================================== */

/* Rank hierarchy definition for consistent military rank sorting */
const RANK_HIERARCHY = [
    'General', 'Lt Gen', 'Maj Gen', 'Brig Gen', 'Col', 'Lt Col', 'Maj',
    'Capt', 'Lt', '2Lt', 'Hon Capt', 'Hon Lt', 'MWO', 'SWO', 'WO',
    'Sgt', 'Cpl', 'LCpl', 'Snk', 'NC'
];

const RANK_INDEX_MAP = new Map(RANK_HIERARCHY.map((r, i) => [r.toLowerCase(), i]));

function compareRanks(a, b) {
    const normalize = r => (r || '').replace(/\s*\(.*\)\s*/g, '').trim();
    const cleanA = normalize(a);
    const cleanB = normalize(b);
    const lowerA = cleanA.toLowerCase();
    const lowerB = cleanB.toLowerCase();

    if (lowerA === lowerB) return 0;
    if (lowerA === 'civil') return 1;
    if (lowerB === 'civil') return -1;

    const idxA = RANK_INDEX_MAP.has(lowerA) ? RANK_INDEX_MAP.get(lowerA) : -1;
    const idxB = RANK_INDEX_MAP.has(lowerB) ? RANK_INDEX_MAP.get(lowerB) : -1;

    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;

    return cleanA.localeCompare(cleanB, undefined, { numeric: true, sensitivity: 'base' });
}

function naturalCompare(a, b) {
    return String(a || '').localeCompare(String(b || ''), undefined, { numeric: true, sensitivity: 'base' });
}

function normalizeCourseOrCadreName(val) {
    if (!val) return '';
    let name = String(val).trim();
    let suffix = '';
    const parenMatch = name.match(/\s*\([^)]*\)\s*$/);
    if (parenMatch) {
        suffix = parenMatch[0].trim();
        name = name.slice(0, name.length - parenMatch[0].length).trim();
    }
    name = name.replace(/[-\s]*\d+$/, '').trim();
    if (!name) return suffix || String(val).trim();
    return suffix ? `${name} ${suffix}`.trim() : name;
}

function normalizeCourseName(course) { return normalizeCourseOrCadreName(course); }
function normalizeCadreName(cadre) { return normalizeCourseOrCadreName(cadre); }

function escapeHtml(str) {
    if (str == null) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function containsWholeWord(text, words) {
    const normalized = String(text || '').replace(/[^\w\s]|_/g, ' ').replace(/\s+/g, ' ').toLowerCase();
    const wordList = normalized.split(' ');
    return words.every(word => wordList.includes(word));
}

function getDriverType(person) {
    if (!person) return null;
    const fields = [person.Rank || '', person.Appt || '', person.Qual || ''];
    for (let i = 0; i < fields.length; i++) {
        const f = fields[i].toLowerCase();
        if (containsWholeWord(f, ['apc']) && (containsWholeWord(f, ['dvr']) || containsWholeWord(f, ['driver']))) {
            return 'APC Driver';
        }
    }
    for (let i = 0; i < fields.length; i++) {
        const f = fields[i].toLowerCase();
        if ((containsWholeWord(f, ['dvr']) || containsWholeWord(f, ['driver'])) && !containsWholeWord(f, ['apc'])) {
            return 'B Veh Driver';
        }
    }
    return null;
}

function getTavTbvType(person) {
    if (!person) return null;
    const primaryFields = [person.Rank || '', person.Appt || '', person['Unit Appt'] || ''];
    for (let i = 0; i < primaryFields.length; i++) {
        const f = primaryFields[i].toLowerCase();
        if (containsWholeWord(f, ['tav'])) return 'TAV';
        if (containsWholeWord(f, ['tbv'])) return 'TBV';
    }
    const qual = (person.Qual || '').toLowerCase();
    if (containsWholeWord(qual, ['tav'])) return 'TAV';
    if (containsWholeWord(qual, ['tbv'])) return 'TBV';
    return null;
}

function isCookPerson(person) {
    if (!person) return false;
    const fields = [person.Rank || '', person.Appt || '', person['Unit Appt'] || '', person.Qual || ''];
    for (let i = 0; i < fields.length; i++) {
        const f = fields[i].toLowerCase();
        if (containsWholeWord(f, ['cook']) || containsWholeWord(f, ['cooks']) || containsWholeWord(f, ['ck'])) {
            return true;
        }
    }
    return false;
}

function parseFlexibleDate(raw) {
    if (!raw) return null;
    const s = String(raw).trim();
    if (!s) return null;

    // DD-MM-YYYY or DD/MM/YYYY
    let m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
    if (m) {
        const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
        return isNaN(d.getTime()) ? null : d;
    }
    // YYYY-MM-DD
    m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
    if (m) {
        const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
        return isNaN(d.getTime()) ? null : d;
    }
    // DD Mon YY or DD Mon YYYY (e.g. 11 Nov 25, 11 Nov 2025)
    m = s.match(/^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{2,4})$/);
    if (m) {
        const yearNum = m[3].length === 2 ? (2000 + Number(m[3])) : Number(m[3]);
        const d = new Date(`${m[2]} ${m[1]}, ${yearNum}`);
        return isNaN(d.getTime()) ? null : d;
    }
    const parsed = Date.parse(s);
    return isNaN(parsed) ? null : new Date(parsed);
}

/* ==========================================================================
   DECLARATIVE CATEGORY CONFIGURATION (Replaces 11 duplicate dropdown handlers)
   ========================================================================== */
const LIST_CATEGORY_CONFIG = {
    'All': {
        label: 'All Personnel',
        stateName: 'Parade State',
        dataCol: '',
        hasSecondary: false
    },
    'Unit': {
        label: 'Unit / Posting',
        stateName: 'Parade State',
        dataCol: 'Posting',
        hasSecondary: true
    },
    'Course': {
        label: 'Course',
        stateName: 'Course State',
        dataCol: 'Course',
        hasSecondary: true
    },
    'Cadre': {
        label: 'Cadre',
        stateName: 'Cadre State',
        dataCol: 'Cadre',
        hasSecondary: true
    },
    'Specialist': {
        label: 'Specialist',
        stateName: 'Specialist State',
        dataCol: 'Specialist',
        hasSecondary: true
    },
    'Drivers': {
        label: 'Drivers',
        stateName: 'Dvr State',
        dataCol: 'Qual',
        hasSecondary: true
    },
    'TAV/TBV': {
        label: 'TAV/TBV',
        stateName: 'TAV/TBV State',
        dataCol: 'Qual',
        hasSecondary: true
    },
    'Cook': {
        label: 'Cook',
        stateName: 'Cook State',
        dataCol: 'Qual',
        hasSecondary: true
    },
    'Rank': {
        label: 'Rank',
        stateName: 'Rank State',
        dataCol: 'Rank',
        hasSecondary: true,
        isRank: true
    },
    'Arms': {
        label: 'Arms',
        stateName: 'Arms State',
        dataCol: 'Arms',
        hasSecondary: true
    },
    'Gender': {
        label: 'Gender',
        stateName: 'Gender State',
        dataCol: 'Gender',
        hasSecondary: true,
        includeUnassigned: true
    },
    'Religion': {
        label: 'Religion',
        stateName: 'Religion State',
        dataCol: 'Religion',
        hasSecondary: true,
        includeUnassigned: true
    },
    'Blood Gp': {
        label: 'Blood Gp',
        stateName: 'Blood Gp State',
        dataCol: 'Blood Gp',
        hasSecondary: true
    },
    'District': {
        label: 'District',
        stateName: 'District State',
        dataCol: 'Dist',
        hasSecondary: true
    },
    'Marital Status': {
        label: 'Marital Status',
        stateName: 'Marital Status State',
        dataCol: 'Marital Status',
        hasSecondary: true,
        includeUnassigned: true
    },
    'Med Cat': {
        label: 'Med Cat',
        stateName: 'Med Cat State',
        dataCol: 'Med Cat',
        hasSecondary: true
    }
};

const STATE_TO_LIST_CATEGORY = {
    'Parade State': 'Unit',
    'Course State': 'Course',
    'Cadre State': 'Cadre',
    'Specialist State': 'Specialist',
    'Dvr State': 'Drivers',
    'TAV/TBV State': 'TAV/TBV',
    'Cook State': 'Cook',
    'Rank State': 'Rank',
    'Arms State': 'Arms',
    'Gender State': 'Gender',
    'Religion State': 'Religion',
    'Blood Gp State': 'Blood Gp',
    'District State': 'District',
    'Marital Status State': 'Marital Status',
    'Med Cat State': 'Med Cat'
};

/* ==========================================================================
   CENTRALIZED DASHBOARD STATE & PERSISTENCE
   ========================================================================== */
const DASHBOARD_PREFS_KEY = 'orgchart_dashboard_prefs_v2';
const CORRUPTED_BULK_REMARK_TS = 1792282294335; // Known bulk-overwritten timestamp from pre-fix save_data.php

const dashState = {
    listCategory: 'Course',
    listValue: '',
    stateType: 'Parade State',
    stateSortMode: 'alpha', // 'alpha' | 'count'
    globalSearch: '',
    unitFilter: null,       // { posting: string, label: string, includeDescendants: boolean } | null
    activeAlert: null,      // 'retiringSoon' | 'nonAMedCat' | 'missingPhoto' | 'noMobile' | null
    activePieFilter: null,  // { fieldKey: string, category: string } | null
    remarksSearch: '',
    remarksTimeRange: 'all', // 'all' | '24h' | '7d'
    currentListPeople: [],
    currentStateRows: [],
    comboboxOpen: false,
    comboboxHighlightIdx: -1
};

const paradeStateCollapsed = new Set();
let paradeStateDefaultsInitialized = false;

function loadDashboardPrefs() {
    try {
        const raw = localStorage.getItem(DASHBOARD_PREFS_KEY);
        if (!raw) return;
        const saved = JSON.parse(raw);
        if (saved && typeof saved === 'object') {
            if (saved.listCategory && LIST_CATEGORY_CONFIG[saved.listCategory]) {
                dashState.listCategory = saved.listCategory;
            }
            if (typeof saved.listValue === 'string') {
                dashState.listValue = saved.listValue;
            }
            if (saved.stateType && STATE_TO_LIST_CATEGORY[saved.stateType]) {
                dashState.stateType = saved.stateType;
            }
            if (saved.stateSortMode === 'alpha' || saved.stateSortMode === 'count') {
                dashState.stateSortMode = saved.stateSortMode;
            }
            if (saved.remarksTimeRange === 'all' || saved.remarksTimeRange === '24h' || saved.remarksTimeRange === '7d') {
                dashState.remarksTimeRange = saved.remarksTimeRange;
            }
        }
    } catch (_) {}
}

function saveDashboardPrefs() {
    try {
        localStorage.setItem(DASHBOARD_PREFS_KEY, JSON.stringify({
            listCategory: dashState.listCategory,
            listValue: dashState.listValue,
            stateType: dashState.stateType,
            stateSortMode: dashState.stateSortMode,
            remarksTimeRange: dashState.remarksTimeRange
        }));
    } catch (_) {}
}

/* ==========================================================================
   MEMOIZED DATA INDEX (Pre-computed once per DATA_VERSION for <1ms switching)
   ========================================================================== */
let cachedIndexKey = '';
let cachedDashboardIndex = null;

function getSafeVisibleData() {
    let dataset = [];
    if (typeof getVisibleData === 'function') {
        try { dataset = getVisibleData(); } catch (_) {}
    }
    if ((!Array.isArray(dataset) || dataset.length === 0) && Array.isArray(window.data) && window.data.length > 0) {
        dataset = window.data;
    }
    return Array.isArray(dataset) ? dataset : [];
}

function computeCommonPostingPrefix(people) {
    const segLists = [];
    for (let i = 0; i < people.length; i++) {
        const p = (people[i] && people[i].Posting) ? String(people[i].Posting).trim() : '';
        if (!p || p === 'Unassigned') continue;
        const parts = p.split(',').map(s => s.trim()).filter(Boolean);
        if (parts.length > 1) segLists.push(parts);
    }
    if (segLists.length < 2) return [];
    const first = segLists[0];
    let commonLen = 0;
    for (let idx = 0; idx < first.length - 1; idx++) {
        const token = first[idx].toLowerCase();
        let allMatch = true;
        for (let j = 1; j < segLists.length; j++) {
            if (segLists[j].length <= idx + 1 || segLists[j][idx].toLowerCase() !== token) {
                allMatch = false;
                break;
            }
        }
        if (allMatch) commonLen++;
        else break;
    }
    return first.slice(0, commonLen);
}

function formatShortPosting(fullPosting, commonPrefix) {
    if (!fullPosting) return 'N/A';
    const raw = String(fullPosting).trim();
    if (!raw) return 'N/A';
    if (!commonPrefix || commonPrefix.length === 0) return raw;
    const parts = raw.split(',').map(s => s.trim()).filter(Boolean);
    if (parts.length <= commonPrefix.length) return raw;
    let matches = true;
    for (let i = 0; i < commonPrefix.length; i++) {
        if (parts[i].toLowerCase() !== commonPrefix[i].toLowerCase()) {
            matches = false;
            break;
        }
    }
    return matches ? parts.slice(commonPrefix.length).join(', ') : raw;
}

function buildParadeHierarchy(people) {
    const postingCounts = new Map();
    for (let i = 0; i < people.length; i++) {
        const posting = people[i].Posting || 'Unassigned';
        if (posting !== 'Unassigned') {
            postingCounts.set(posting, (postingCounts.get(posting) || 0) + 1);
        }
    }

    const nodeMap = new Map();
    const treeRoots = [];
    for (let i = 0; i < people.length; i++) {
        const d = people[i];
        nodeMap.set(d.ID, {
            ID: d.ID,
            Posting: d.Posting,
            ManagerID: d.ManagerID,
            RelationType: d.RelationType,
            _children: [],
            _staff: []
        });
    }
    for (let i = 0; i < people.length; i++) {
        const d = people[i];
        const node = nodeMap.get(d.ID);
        if (d.ManagerID && nodeMap.has(d.ManagerID)) {
            const parent = nodeMap.get(d.ManagerID);
            const rel = (d.RelationType || '').toLowerCase();
            if (rel === 'personal' || rel === 'personalstaff' || rel === 'staff') {
                parent._staff.push(node);
            } else {
                parent._children.push(node);
            }
        } else {
            treeRoots.push(node);
        }
    }

    // Natural sort sibling sub-units so Sec 1, Sec 2, Sec 3 always appear in true numeric order
    const sortByPostingLeaf = (a, b) => {
        const leafA = (a.Posting || '').split(',').pop().trim();
        const leafB = (b.Posting || '').split(',').pop().trim();
        return naturalCompare(leafA, leafB);
    };
    nodeMap.forEach(node => {
        if (node._children.length > 1) {
            // Keep original relative order of distinct branches except naturally ordering numbered sub-units like Sec 1/2/3 or Pl 1/2/3
            const allHaveNumbers = node._children.every(c => /\d/.test((c.Posting || '').split(',').pop() || ''));
            if (allHaveNumbers) {
                node._children.sort(sortByPostingLeaf);
            }
        }
    });

    const orderedPostings = [];
    const orderedSet = new Set(); // O(1) lookup instead of O(N) includes()
    const postingDepths = new Map();

    function traverseTree(node, depth) {
        if (!node) return;
        const p = node.Posting;
        if (p && p !== 'Unassigned') {
            if (!orderedSet.has(p)) {
                orderedSet.add(p);
                orderedPostings.push(p);
                postingDepths.set(p, depth);
            } else if (depth < postingDepths.get(p)) {
                postingDepths.set(p, depth);
            }
        }
        const staff = node._staff;
        for (let i = 0; i < staff.length; i++) traverseTree(staff[i], depth + 1);
        const children = node._children;
        for (let i = 0; i < children.length; i++) traverseTree(children[i], depth + 1);
    }

    for (let i = 0; i < treeRoots.length; i++) traverseTree(treeRoots[i], 0);

    postingCounts.forEach((_, p) => {
        if (!orderedSet.has(p)) {
            orderedSet.add(p);
            orderedPostings.push(p);
        }
    });

    const visiblePostings = orderedPostings.filter(p => postingCounts.has(p));

    const items = visiblePostings.map((posting, idx) => {
        let level;
        if (postingDepths.has(posting)) {
            level = postingDepths.get(posting);
        } else {
            const parts = posting.split(',').map(s => s.trim()).filter(Boolean);
            level = Math.max(0, parts.length - 1);
        }
        return {
            index: idx,
            posting,
            displayPosting: posting.split(',').pop().trim(),
            level,
            count: postingCounts.get(posting) || 0,
            subIndices: [],
            descendantPostings: new Set([posting])
        };
    });

    for (let i = 0; i < items.length; i++) {
        const parent = items[i];
        for (let j = i + 1; j < items.length; j++) {
            const next = items[j];
            if (next.level <= parent.level) break;
            parent.subIndices.push(j);
            parent.descendantPostings.add(next.posting);
        }
    }

    let total = 0;
    postingCounts.forEach(c => { total += c; });

    return { items, total };
}

function getDashboardIndex(forceRebuild = false) {
    const people = getSafeVisibleData();
    const ver = (typeof DATA_VERSION !== 'undefined') ? DATA_VERSION : 0;
    const access = (typeof CURRENT_DATA_ACCESS !== 'undefined') ? CURRENT_DATA_ACCESS : '';
    const key = `${ver}|${people.length}|${access}`;

    if (!forceRebuild && cachedDashboardIndex && cachedIndexKey === key) {
        return cachedDashboardIndex;
    }

    const buckets = {
        Unit: new Map(),
        Course: new Map(),
        Cadre: new Map(),
        Specialist: new Map(),
        Drivers: new Map([['APC Driver', []], ['B Veh Driver', []]]),
        'TAV/TBV': new Map([['TAV', []], ['TBV', []]]),
        Cook: new Map([['Cook', []]]),
        Rank: new Map(),
        Arms: new Map(),
        Gender: new Map(),
        Religion: new Map(),
        'Blood Gp': new Map(),
        District: new Map(),
        'Marital Status': new Map(),
        'Med Cat': new Map()
    };

    const addBucket = (bucketMap, canonKey, person, caseFoldMap) => {
        if (!canonKey) return;
        let finalKey = canonKey;
        if (caseFoldMap) {
            const lower = canonKey.toLowerCase();
            if (caseFoldMap.has(lower)) {
                finalKey = caseFoldMap.get(lower);
            } else {
                caseFoldMap.set(lower, canonKey);
            }
        }
        let arr = bucketMap.get(finalKey);
        if (!arr) {
            arr = [];
            bucketMap.set(finalKey, arr);
        }
        arr.push(person);
    };

    const foldMaps = {
        Rank: new Map(),
        Arms: new Map(),
        Gender: new Map(),
        Religion: new Map(),
        'Blood Gp': new Map(),
        District: new Map(),
        'Marital Status': new Map(),
        'Med Cat': new Map()
    };

    const alerts = {
        retiringSoon: [],
        nonAMedCat: [],
        ipftRetAttention: [],
        hasPunishment: [],
        unassignedPosting: [],
        birthdayMonth: [],
        missingPhoto: [],
        noMobile: []
    };

    const nowDate = new Date();
    const currentMonth = nowDate.getMonth();
    const nowMs = nowDate.getTime();
    const sixMonthsMs = 180 * 86400000;

    for (let i = 0; i < people.length; i++) {
        const p = people[i];
        if (!p) continue;

        // Unit / Posting
        const posting = (p.Posting || '').trim();
        if (posting && posting !== 'Unassigned') {
            addBucket(buckets.Unit, posting, p);
        }

        // Course (normalized)
        const courses = String(p.Course || '').split(',').map(c => normalizeCourseName(c)).filter(Boolean);
        const seenCourse = new Set();
        courses.forEach(c => {
            if (!seenCourse.has(c)) {
                seenCourse.add(c);
                addBucket(buckets.Course, c, p);
            }
        });

        // Cadre (normalized)
        const cadres = String(p.Cadre || '').split(',').map(c => normalizeCadreName(c)).filter(Boolean);
        const seenCadre = new Set();
        cadres.forEach(c => {
            if (!seenCadre.has(c)) {
                seenCadre.add(c);
                addBucket(buckets.Cadre, c, p);
            }
        });

        // Specialist
        const specs = String(p.Specialist || '').split(',').map(c => c.trim()).filter(Boolean);
        const seenSpec = new Set();
        specs.forEach(s => {
            if (!seenSpec.has(s)) {
                seenSpec.add(s);
                addBucket(buckets.Specialist, s, p);
            }
        });

        // Drivers
        const dvr = getDriverType(p);
        if (dvr) buckets.Drivers.get(dvr).push(p);

        // TAV/TBV
        const tavTbv = getTavTbvType(p);
        if (tavTbv) buckets['TAV/TBV'].get(tavTbv).push(p);

        // Cook (also matches Ck)
        if (isCookPerson(p)) buckets.Cook.get('Cook').push(p);

        // Rank (strip parenthetical)
        const rawRank = String(p.Rank || '').replace(/\s*\(.*\)\s*/g, '').trim();
        if (rawRank) addBucket(buckets.Rank, rawRank, p, foldMaps.Rank);

        // Arms
        String(p.Arms || '').split(',').map(s => s.trim()).filter(Boolean).forEach(v => addBucket(buckets.Arms, v, p, foldMaps.Arms));

        // Gender (with Unassigned)
        const rawGender = String(p.Gender || '').trim();
        if (!rawGender) addBucket(buckets.Gender, 'Unassigned', p, foldMaps.Gender);
        else rawGender.split(',').map(s => s.trim()).filter(Boolean).forEach(v => addBucket(buckets.Gender, v, p, foldMaps.Gender));

        // Religion (with Unassigned)
        const rawRel = String(p.Religion || '').trim();
        if (!rawRel) addBucket(buckets.Religion, 'Unassigned', p, foldMaps.Religion);
        else rawRel.split(',').map(s => s.trim()).filter(Boolean).forEach(v => addBucket(buckets.Religion, v, p, foldMaps.Religion));

        // Blood Gp
        String(p['Blood Gp'] || '').split(',').map(s => s.trim()).filter(Boolean).forEach(v => addBucket(buckets['Blood Gp'], v, p, foldMaps['Blood Gp']));

        // District
        String(p.Dist || '').split(',').map(s => s.trim()).filter(Boolean).forEach(v => addBucket(buckets.District, v, p, foldMaps.District));

        // Marital Status (with Unassigned)
        const rawMar = String(p['Marital Status'] || '').trim();
        if (!rawMar) addBucket(buckets['Marital Status'], 'Unassigned', p, foldMaps['Marital Status']);
        else rawMar.split(',').map(s => s.trim()).filter(Boolean).forEach(v => addBucket(buckets['Marital Status'], v, p, foldMaps['Marital Status']));

        // Med Cat
        const rawMed = String(p['Med Cat'] || '').trim();
        if (rawMed) {
            rawMed.split(',').map(s => s.trim()).filter(Boolean).forEach(v => addBucket(buckets['Med Cat'], v, p, foldMaps['Med Cat']));
            // Non-A medical category alert (A / AYE / A-1 are standard fit)
            if (!/^a(ye|\b|[^a-z])/i.test(rawMed)) {
                alerts.nonAMedCat.push(p);
            }
        }

        // Retiring Soon (within next 6 months)
        const retdDate = parseFlexibleDate(p['Retd Dt']);
        if (retdDate) {
            const diff = retdDate.getTime() - nowMs;
            if (diff >= -30 * 86400000 && diff <= sixMonthsMs) {
                alerts.retiringSoon.push(p);
            }
        }

        // Missing Photo
        const photoStr = String(p.Photo || '').trim();
        if (!photoStr || /(^|\/)(default|na)\.png$/i.test(photoStr.split('?')[0])) {
            alerts.missingPhoto.push(p);
        }

        // Missing Mobile
        if (!String(p['Pers Mobile'] || '').trim()) {
            alerts.noMobile.push(p);
        }

        // Failed / Pending / Overdue IPFT or RET
        const ipftVal = String(p.IPFT || '').trim();
        const retVal = String(p.RET || '').trim();
        const attentionRe = /\b(fail|failed|unfit|pending|absent|due|overdue|not\s*done|exempt|excused)\b/i;
        if (attentionRe.test(ipftVal) || attentionRe.test(retVal)) {
            alerts.ipftRetAttention.push(p);
        }

        // Has Punishment (non-empty and not Nil / None / N/A / -)
        const punVal = String(p.Punishment || '').trim();
        if (punVal && !/^(nil|none|n\/?a|-+|0)$/i.test(punVal)) {
            alerts.hasPunishment.push(p);
        }

        // Unassigned Posting
        if (!posting || posting.toLowerCase() === 'unassigned') {
            alerts.unassignedPosting.push(p);
        }

        // Birthday This Month
        const dobDate = parseFlexibleDate(p['Date of Birth']);
        if (dobDate && dobDate.getMonth() === currentMonth) {
            alerts.birthdayMonth.push(p);
        }
    }

    // Remove empty driver / TAV/TBV / Cook types if count is 0
    if (buckets.Drivers.get('APC Driver').length === 0) buckets.Drivers.delete('APC Driver');
    if (buckets.Drivers.get('B Veh Driver').length === 0) buckets.Drivers.delete('B Veh Driver');
    if (buckets['TAV/TBV'].get('TAV').length === 0) buckets['TAV/TBV'].delete('TAV');
    if (buckets['TAV/TBV'].get('TBV').length === 0) buckets['TAV/TBV'].delete('TBV');
    if (buckets.Cook.get('Cook').length === 0) buckets.Cook.delete('Cook');

    const paradeTree = buildParadeHierarchy(people);
    const commonPostingPrefix = computeCommonPostingPrefix(people);

    // Pre-build search blob per person for instant global search
    const searchIndex = people.map(p => ({
        person: p,
        haystack: [
            p.Name, p['Army No'], p.ID, p.Rank, p.Posting, p.Appt, p['Unit Appt'],
            p.Qual, p.Course, p.Cadre, p.Specialist, p.Dist, p['Blood Gp'], p['Pers Mobile'], p.Rmk,
            isCookPerson(p) ? 'cook ck' : ''
        ].filter(Boolean).join(' ').toLowerCase()
    }));

    cachedIndexKey = key;
    cachedDashboardIndex = {
        people,
        buckets,
        alerts,
        paradeTree,
        commonPostingPrefix,
        searchIndex
    };
    return cachedDashboardIndex;
}

/* ==========================================================================
   ALERT STRIP RENDERING (#22)
   ========================================================================== */
function renderAlertStrip() {
    const menu = document.getElementById('dashboard-alert-strip');
    const filterBtn = document.getElementById('dashboard-filter-btn');
    const activeDot = document.getElementById('dashboard-filter-active-dot');
    if (!menu) return;
    const idx = getDashboardIndex();
    const { alerts } = idx;

    const defs = [
        { key: 'retiringSoon', label: 'Retiring < 6 Months', count: alerts.retiringSoon.length, cls: 'alert-warn' },
        { key: 'nonAMedCat', label: 'Non-A Medical Cat', count: alerts.nonAMedCat.length, cls: 'alert-danger' },
        { key: 'ipftRetAttention', label: 'IPFT / RET Attention', count: alerts.ipftRetAttention.length, cls: 'alert-danger' },
        { key: 'hasPunishment', label: 'Punishment Record', count: alerts.hasPunishment.length, cls: 'alert-warn' },
        { key: 'unassignedPosting', label: 'Unassigned Posting', count: alerts.unassignedPosting.length, cls: 'alert-warn' },
        { key: 'birthdayMonth', label: 'Birthday This Month', count: alerts.birthdayMonth.length, cls: '' },
        { key: 'missingPhoto', label: 'Missing Photo', count: alerts.missingPhoto.length, cls: '' },
        { key: 'noMobile', label: 'Missing Mobile', count: alerts.noMobile.length, cls: '' }
    ];

    const available = defs.filter(d => d.count > 0);
    if (filterBtn) {
        filterBtn.classList.toggle('is-active', !!dashState.activeAlert);
        filterBtn.style.display = available.length > 0 ? 'inline-flex' : 'none';
    }
    if (activeDot) {
        activeDot.style.display = dashState.activeAlert ? 'block' : 'none';
    }

    let html = '<div class="dashboard-filter-dropdown-header">Quick Filters</div>';
    if (available.length === 0) {
        html += '<div class="dashboard-filter-dropdown-empty">No alerts right now</div>';
    } else {
        available.forEach(d => {
            const active = dashState.activeAlert === d.key ? ' is-active' : '';
            html += `<button type="button" class="dashboard-filter-dropdown-item ${d.cls}${active}" role="menuitem" data-alert-key="${d.key}">
                <span class="dashboard-filter-item-label">${d.label}</span>
                <span class="dashboard-alert-pill-count">${d.count}</span>
            </button>`;
        });
        if (dashState.activeAlert) {
            html += `<div class="dashboard-filter-dropdown-divider"></div>
                <button type="button" class="dashboard-filter-dropdown-item dashboard-filter-clear-item" role="menuitem" data-alert-clear="1">
                    <span>Clear Active Filter</span>
                </button>`;
        }
    }
    menu.innerHTML = html;
}

function closeDashboardFilterMenu() {
    const menu = document.getElementById('dashboard-alert-strip');
    const btn = document.getElementById('dashboard-filter-btn');
    if (menu) menu.style.display = 'none';
    if (btn) btn.setAttribute('aria-expanded', 'false');
}

/* ==========================================================================
   STATE CARD RENDERING (Interactive rows, cached Parade tree, sort toggle, bars)
   ========================================================================== */
function toggleParadeStateCollapse(posting) {
    if (paradeStateCollapsed.has(posting)) {
        paradeStateCollapsed.delete(posting);
    } else {
        paradeStateCollapsed.add(posting);
    }
    renderParadeState('list-box-content');
}
window.toggleParadeStateCollapse = toggleParadeStateCollapse;

function updateStateHeaderControls() {
    const expandBtn = document.getElementById('btn-state-expand-toggle');
    const sortBtn = document.getElementById('btn-state-sort-toggle');
    const isParade = dashState.stateType === 'Parade State';

    if (expandBtn) {
        expandBtn.style.display = isParade ? 'inline-flex' : 'none';
        const anyCollapsed = paradeStateCollapsed.size > 0;
        expandBtn.title = anyCollapsed ? 'Expand All Units' : 'Collapse Sub-Units';
        expandBtn.innerHTML = anyCollapsed
            ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="7 13 12 18 17 13"></polyline><polyline points="7 6 12 11 17 6"></polyline></svg>`
            : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="7 11 12 6 17 11"></polyline><polyline points="7 18 12 13 17 18"></polyline></svg>`;
    }
    if (sortBtn) {
        sortBtn.style.display = isParade ? 'none' : 'inline-flex';
        sortBtn.textContent = dashState.stateSortMode === 'count' ? 'Count ↓' : 'A-Z';
        sortBtn.title = dashState.stateSortMode === 'count' ? 'Sorted by Count (click for A-Z)' : 'Sorted A-Z (click for Count ↓)';
    }
}

function renderParadeState(containerId = 'list-box-content') {
    const container = document.getElementById(containerId);
    if (!container) return;

    const idx = getDashboardIndex();
    const { items, total } = idx.paradeTree;

    if (!paradeStateDefaultsInitialized && items.length > 0) {
        items.forEach(item => {
            if (item.subIndices.length > 0 && item.level >= 2) {
                paradeStateCollapsed.add(item.posting);
            }
        });
        paradeStateDefaultsInitialized = true;
    }

    const hiddenIndices = new Set();
    for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.subIndices.length > 0 && paradeStateCollapsed.has(item.posting)) {
            item.subIndices.forEach(subIdx => hiddenIndices.add(subIdx));
        }
    }

    const maxCount = Math.max(1, total);
    const activeUnitPosting = dashState.unitFilter ? dashState.unitFilter.posting : '';
    const stateRows = [];
    let html = '<ul>';

    for (let i = 0; i < items.length; i++) {
        if (hiddenIndices.has(i)) continue;
        const item = items[i];
        const hasSub = item.subIndices.length > 0;
        const isCollapsed = hasSub && paradeStateCollapsed.has(item.posting);

        let label = item.displayPosting;
        if (isCollapsed) label = label.replace(/\s+hq$/i, '');

        let countToDisplay = item.count;
        if (isCollapsed) {
            let sumDesc = 0;
            for (let k = 0; k < item.subIndices.length; k++) {
                sumDesc += items[item.subIndices[k]].count;
            }
            countToDisplay = item.count + sumDesc;
        }

        const pct = Math.min(100, Math.round((countToDisplay / maxCount) * 100));
        const indentPx = item.level * 14;
        const isActive = activeUnitPosting === item.posting;

        const toggleHtml = hasSub
            ? `<button type="button" class="parade-state-toggle-btn" data-toggle-posting="${escapeHtml(item.posting)}" title="${isCollapsed ? 'Expand sub-units' : 'Collapse sub-units'}">${isCollapsed ? '+' : '−'}</button>`
            : `<span class="parade-leaf-spacer"></span>`;

        stateRows.push({ label: `${'  '.repeat(item.level)}${label}`, count: countToDisplay });

        html += `<li class="state-row-clickable${isActive ? ' state-row-active' : ''}"
            style="--bar-pct: ${pct}%;"
            data-state-type="Parade State"
            data-posting="${escapeHtml(item.posting)}"
            data-label="${escapeHtml(label)}"
            data-collapsed="${isCollapsed ? '1' : '0'}"
            title="Click to list ${countToDisplay} personnel in ${escapeHtml(label)}">
            <div style="padding-left: ${indentPx}px; flex: 1; min-width: 0; display: inline-flex; align-items: center; justify-content: flex-start; text-align: left;">
                ${toggleHtml}
                <span class="parade-item-label">${escapeHtml(label)}</span>
            </div>
            <span class="parade-item-count" style="flex-shrink: 0;">${countToDisplay}</span>
        </li>`;
    }

    html += `<li style="font-weight: bold; padding: 6px 8px; border-top: 1px solid rgba(0,247,255,0.2); margin-top: 4px;">
        <div style="flex: 1; min-width: 0; text-align: left;"><span style="color: var(--accent);">Total</span></div>
        <span class="parade-item-count" style="color: var(--accent); flex-shrink: 0;">${total}</span>
    </li>`;
    html += '</ul>';

    container.innerHTML = html;
    dashState.currentStateRows = stateRows;

    const badge = document.getElementById('state-count-badge');
    if (badge) {
        badge.textContent = String(total);
        badge.style.display = total > 0 ? 'inline-flex' : 'none';
    }
    updateStateHeaderControls();
}

function renderBucketStateList(categoryKey, containerId = 'list-box-content') {
    const container = document.getElementById(containerId);
    if (!container) return;

    const idx = getDashboardIndex();
    const bucketMap = idx.buckets[categoryKey];
    if (!bucketMap || bucketMap.size === 0) {
        container.innerHTML = '<ul><li style="color:var(--muted); font-style:italic; padding:8px;">No records found</li></ul>';
        dashState.currentStateRows = [];
        const badge = document.getElementById('state-count-badge');
        if (badge) badge.style.display = 'none';
        updateStateHeaderControls();
        return;
    }

    const entries = [];
    let maxVal = 1;
    let totalCount = 0;
    bucketMap.forEach((arr, key) => {
        if (arr.length > 0) {
            entries.push([key, arr.length]);
            if (arr.length > maxVal) maxVal = arr.length;
            totalCount += arr.length;
        }
    });

    const isRank = categoryKey === 'Rank';
    entries.sort((a, b) => {
        if (a[0] === 'Unassigned') return 1;
        if (b[0] === 'Unassigned') return -1;
        if (dashState.stateSortMode === 'count') {
            if (b[1] !== a[1]) return b[1] - a[1];
            return isRank ? compareRanks(a[0], b[0]) : naturalCompare(a[0], b[0]);
        }
        return isRank ? compareRanks(a[0], b[0]) : naturalCompare(a[0], b[0]);
    });

    const isCurrentListCat = (dashState.listCategory === categoryKey && !dashState.globalSearch && !dashState.activeAlert);
    const activeValLower = isCurrentListCat ? String(dashState.listValue || '').toLowerCase() : '';

    const stateRows = [];
    let html = '<ul>';
    for (let i = 0; i < entries.length; i++) {
        const [val, count] = entries[i];
        const pct = Math.min(100, Math.round((count / maxVal) * 100));
        const isActive = isCurrentListCat && activeValLower === val.toLowerCase();
        stateRows.push({ label: val, count });
        html += `<li class="state-row-clickable${isActive ? ' state-row-active' : ''}"
            style="--bar-pct: ${pct}%;"
            data-state-category="${escapeHtml(categoryKey)}"
            data-state-value="${escapeHtml(val)}"
            title="Click to list ${count} personnel for ${escapeHtml(val)}">
            <span>${escapeHtml(val)}</span>
            <span>${count}</span>
        </li>`;
    }
    html += '</ul>';
    container.innerHTML = html;
    dashState.currentStateRows = stateRows;

    const badge = document.getElementById('state-count-badge');
    if (badge) {
        badge.textContent = String(entries.length);
        badge.style.display = entries.length > 0 ? 'inline-flex' : 'none';
    }
    updateStateHeaderControls();
}

function renderDvrList(containerId = 'list-box-content') {
    renderBucketStateList('Drivers', containerId);
}

function handleStateSelectionChange() {
    const select = document.getElementById('state-select');
    const container = document.getElementById('list-box-content');
    if (!select || !container) return;

    const selectedValue = select.value || 'Parade State';
    dashState.stateType = selectedValue;
    if (typeof dashboardSelectedState !== 'undefined') {
        dashboardSelectedState = selectedValue;
    }
    saveDashboardPrefs();

    if (selectedValue === 'Parade State') {
        renderParadeState('list-box-content');
    } else {
        const cat = STATE_TO_LIST_CATEGORY[selectedValue];
        if (cat) {
            renderBucketStateList(cat, 'list-box-content');
        } else {
            container.innerHTML = '';
        }
    }
}

/* ==========================================================================
   LIST CARD: SEARCHABLE COMBOBOX + COMPOUND FILTERING + QUICK ACTIONS
   ========================================================================== */
function getOptionsForCategory(category) {
    const idx = getDashboardIndex();
    const bucket = idx.buckets[category];
    if (!bucket) return [];
    const opts = [];
    bucket.forEach((arr, key) => {
        if (arr.length > 0) {
            const label = (category === 'Unit')
                ? formatShortPosting(key, idx.commonPostingPrefix)
                : key;
            opts.push({ value: key, label, count: arr.length });
        }
    });
    if (category === 'Rank') {
        opts.sort((a, b) => compareRanks(a.value, b.value));
    } else {
        opts.sort((a, b) => {
            if (a.value === 'Unassigned') return 1;
            if (b.value === 'Unassigned') return -1;
            return naturalCompare(a.label, b.label);
        });
    }
    return opts;
}

function renderComboboxMenu(filterText = '') {
    const menu = document.getElementById('list-value-menu');
    if (!menu) return;
    const opts = getOptionsForCategory(dashState.listCategory);
    const q = String(filterText || '').trim().toLowerCase();
    const filtered = q ? opts.filter(o => o.label.toLowerCase().includes(q) || o.value.toLowerCase().includes(q)) : opts;

    if (filtered.length === 0) {
        menu.innerHTML = '<div style="padding:8px 10px; color:var(--muted); font-size:12.5px; font-style:italic;">No matching options</div>';
        return;
    }

    let html = '';
    const selLower = String(dashState.listValue || '').toLowerCase();
    for (let i = 0; i < filtered.length; i++) {
        const o = filtered[i];
        const isSel = o.value.toLowerCase() === selLower;
        const isHl = i === dashState.comboboxHighlightIdx;
        html += `<div class="dashboard-combobox-option${isSel ? ' is-selected' : ''}${isHl ? ' is-highlighted' : ''}"
            role="option"
            data-opt-value="${escapeHtml(o.value)}"
            data-opt-label="${escapeHtml(o.label)}">
            <span>${escapeHtml(o.label)}</span>
            <span class="dashboard-combobox-opt-count">${o.count}</span>
        </div>`;
    }
    menu.innerHTML = html;
}

function openComboboxMenu(filterText = '') {
    const menu = document.getElementById('list-value-menu');
    if (!menu) return;
    dashState.comboboxOpen = true;
    dashState.comboboxHighlightIdx = -1;
    renderComboboxMenu(filterText);
    menu.style.display = 'block';
}

function closeComboboxMenu() {
    const menu = document.getElementById('list-value-menu');
    if (menu) menu.style.display = 'none';
    dashState.comboboxOpen = false;
    dashState.comboboxHighlightIdx = -1;
    syncComboboxInputText();
}

function syncComboboxInputText() {
    const wrap = document.getElementById('list-combobox-wrap');
    const input = document.getElementById('list-value-input');
    const cfg = LIST_CATEGORY_CONFIG[dashState.listCategory];
    if (!wrap || !input) return;

    if (!cfg || !cfg.hasSecondary) {
        wrap.style.display = 'none';
        return;
    }
    wrap.style.display = 'flex';
    const opts = getOptionsForCategory(dashState.listCategory);
    const match = opts.find(o => o.value.toLowerCase() === String(dashState.listValue || '').toLowerCase());
    if (match) {
        input.value = match.label;
    } else {
        input.value = dashState.listValue || '';
    }
    input.placeholder = `Filter ${cfg.label} (${opts.length})...`;
}

function renderActiveFilterChips() {
    const bar = document.getElementById('list-active-filters');
    if (!bar) return;
    const chips = [];

    if (dashState.globalSearch) {
        chips.push(`<span class="dashboard-active-filter-chip">Search: "${escapeHtml(dashState.globalSearch)}" <button type="button" data-clear-chip="search" title="Clear search">&times;</button></span>`);
    }
    if (dashState.activeAlert) {
        const labels = {
            retiringSoon: 'Retiring < 6m',
            nonAMedCat: 'Non-A Med Cat',
            ipftRetAttention: 'IPFT / RET Attention',
            hasPunishment: 'Punishment Record',
            unassignedPosting: 'Unassigned Posting',
            birthdayMonth: 'Birthday This Month',
            missingPhoto: 'No Photo',
            noMobile: 'No Mobile'
        };
        chips.push(`<span class="dashboard-active-filter-chip">Alert: ${labels[dashState.activeAlert] || dashState.activeAlert} <button type="button" data-clear-chip="alert" title="Clear alert">&times;</button></span>`);
    }
    if (dashState.unitFilter && dashState.listCategory !== 'Unit') {
        chips.push(`<span class="dashboard-active-filter-chip">In: ${escapeHtml(dashState.unitFilter.label)} <button type="button" data-clear-chip="unit" title="Clear unit filter">&times;</button></span>`);
    }
    if (dashState.activePieFilter) {
        chips.push(`<span class="dashboard-active-filter-chip">${escapeHtml(dashState.activePieFilter.fieldKey)}: ${escapeHtml(dashState.activePieFilter.category)} <button type="button" data-clear-chip="pie" title="Clear chart filter">&times;</button></span>`);
    }

    if (chips.length > 0) {
        bar.innerHTML = chips.join('');
        bar.style.display = 'flex';
    } else {
        bar.innerHTML = '';
        bar.style.display = 'none';
    }
}

function getFilteredListPeople() {
    const idx = getDashboardIndex();
    let baseList = [];

    // Priority 1: Global instant search
    if (dashState.globalSearch) {
        const tokens = dashState.globalSearch.toLowerCase().split(/\s+/).filter(Boolean);
        baseList = idx.searchIndex
            .filter(entry => tokens.every(t => entry.haystack.includes(t)))
            .map(entry => entry.person);
    }
    // Priority 2: Active alert pill
    else if (dashState.activeAlert && idx.alerts[dashState.activeAlert]) {
        baseList = idx.alerts[dashState.activeAlert].slice();
    }
    // Priority 3: Standard LIST category + value
    else if (dashState.listCategory === 'All') {
        baseList = idx.people.slice();
    } else {
        const bucket = idx.buckets[dashState.listCategory];
        if (bucket && dashState.listValue) {
            // Exact or case-insensitive lookup
            if (bucket.has(dashState.listValue)) {
                baseList = bucket.get(dashState.listValue).slice();
            } else {
                const lower = dashState.listValue.toLowerCase();
                for (const [k, arr] of bucket.entries()) {
                    if (k.toLowerCase() === lower) {
                        baseList = arr.slice();
                        break;
                    }
                }
            }
        }
    }

    // Compound unit filter (e.g., Unit from STATE + Attribute from LIST/Pie/Alert)
    if (dashState.unitFilter && dashState.listCategory !== 'Unit') {
        const uf = dashState.unitFilter;
        if (uf.includeDescendants && uf.postingsSet) {
            baseList = baseList.filter(p => p && uf.postingsSet.has(p.Posting));
        } else {
            baseList = baseList.filter(p => p && p.Posting === uf.posting);
        }
    } else if (dashState.listCategory === 'Unit' && dashState.unitFilter && dashState.unitFilter.includeDescendants && dashState.unitFilter.postingsSet && !dashState.globalSearch && !dashState.activeAlert) {
        // When user clicked a collapsed parent unit in Parade State, include all descendant postings to match row count!
        baseList = idx.people.filter(p => p && dashState.unitFilter.postingsSet.has(p.Posting));
    }

    return baseList;
}

function renderListPeople() {
    const area = document.getElementById('list-content-area');
    const badge = document.getElementById('list-count-badge');
    if (!area) return;

    const idx = getDashboardIndex();
    const people = getFilteredListPeople();
    dashState.currentListPeople = people;

    renderActiveFilterChips();

    if (badge) {
        badge.textContent = String(people.length);
        badge.style.display = 'inline-flex';
    }

    if (people.length === 0) {
        area.innerHTML = '<div class="remarks-empty" style="padding: 28px 12px;">No matching personnel found.</div>';
        return;
    }

    const commonPrefix = idx.commonPostingPrefix;
    const parts = ['<ul>'];

    for (let i = 0; i < people.length; i++) {
        const person = people[i];
        const id = person.ID || person['Army No'] || '';
        const armyNo = person['Army No'] || id;
        const rank = person.Rank || '';
        const name = person.Name || 'Unnamed';
        const fullPosting = person.Posting || 'N/A';
        const shortPosting = formatShortPosting(fullPosting, commonPrefix);
        const mobile = String(person['Pers Mobile'] || '').trim();
        const profileUrl = `profile.html?id=${encodeURIComponent(id)}`;

        const callBtn = mobile
            ? `<a href="tel:${escapeHtml(mobile)}" class="list-row-action-btn call-btn" title="Call ${escapeHtml(mobile)}" data-stop-nav="1"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg></a>`
            : '';

        const copyBtn = armyNo
            ? `<button type="button" class="list-row-action-btn" data-copy-army="${escapeHtml(armyNo)}" title="Copy Army No (${escapeHtml(armyNo)})"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg></button>`
            : '';

        parts.push(`<li class="list-person-row">
            <div class="list-person-main">
                <div class="list-person-top">
                    <span class="list-person-idx">${i + 1}.</span>
                    ${rank ? `<span class="list-person-rank">${escapeHtml(rank)}</span>` : ''}
                    <a href="${profileUrl}" class="person-name-clickable" data-id="${escapeHtml(id)}">${escapeHtml(name)}</a>
                </div>
                <div class="list-person-sub" title="${escapeHtml(fullPosting)}">${escapeHtml(shortPosting)}</div>
            </div>
            <div class="list-person-actions">${callBtn}${copyBtn}</div>
        </li>`);
    }

    parts.push('</ul>');
    area.innerHTML = parts.join('');
}

function handleListSelectionChangeRight(autoSelectDefault = true) {
    const listSelect = document.getElementById('list-select');
    if (!listSelect) return;

    const selectedCat = listSelect.value || 'All';
    const categoryChanged = dashState.listCategory !== selectedCat;
    dashState.listCategory = selectedCat;

    // Clear global search / alert when user explicitly changes category dropdown
    if (categoryChanged) {
        dashState.activeAlert = null;
        dashState.activePieFilter = null;
        if (selectedCat !== 'Unit' && dashState.unitFilter && dashState.unitFilter.fromUnitCategory) {
            dashState.unitFilter = null;
        }
        renderAlertStrip();
        syncPieActiveState();
    }

    const cfg = LIST_CATEGORY_CONFIG[selectedCat];
    if (!cfg || !cfg.hasSecondary) {
        dashState.listValue = '';
    } else {
        const opts = getOptionsForCategory(selectedCat);
        const stillValid = dashState.listValue && opts.some(o => o.value.toLowerCase() === dashState.listValue.toLowerCase());
        if (!stillValid) {
            if (autoSelectDefault && opts.length > 0) {
                // Auto-pick the most populated option so LIST card is never dead empty (#7)
                let best = opts[0];
                for (let i = 1; i < opts.length; i++) {
                    if (opts[i].value !== 'Unassigned' && opts[i].count > best.count) {
                        best = opts[i];
                    }
                }
                dashState.listValue = best.value;
            } else {
                dashState.listValue = '';
            }
        }
    }

    syncComboboxInputText();
    renderListPeople();
    saveDashboardPrefs();

    // Update active highlight in STATE card if it matches this category
    if (STATE_TO_LIST_CATEGORY[dashState.stateType] === selectedCat) {
        handleStateSelectionChange();
    }
}

/* ==========================================================================
   COPY & EXPORT HELPERS (#20 & #10)
   ========================================================================== */
function notifyToast(msg, type = 'success') {
    if (typeof showSaveNotification === 'function') {
        showSaveNotification(msg, type);
        return;
    }
    const el = document.getElementById('saveNotification');
    if (!el) return;
    el.textContent = msg;
    el.className = `notification show ${type}`;
    setTimeout(() => el.classList.remove('show'), 2200);
}

async function copyTextToClipboard(text, successMsg) {
    try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(text);
        } else {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            ta.remove();
        }
        notifyToast(successMsg, 'success');
    } catch (_) {
        notifyToast('Unable to copy to clipboard', 'error');
    }
}

function copyCurrentListToClipboard() {
    const people = dashState.currentListPeople || [];
    if (people.length === 0) {
        notifyToast('List is empty', 'info');
        return;
    }
    const idx = getDashboardIndex();
    const headerTitle = dashState.globalSearch
        ? `Search: "${dashState.globalSearch}"`
        : dashState.activeAlert
            ? `Alert: ${dashState.activeAlert}`
            : (dashState.listCategory === 'All' ? 'All Personnel' : `${dashState.listCategory}: ${dashState.listValue}`);
    const unitNote = (dashState.unitFilter && dashState.listCategory !== 'Unit') ? ` (${dashState.unitFilter.label})` : '';
    const lines = [`${headerTitle}${unitNote} — Total: ${people.length}`];
    people.forEach((p, i) => {
        const army = p['Army No'] || p.ID || '';
        const rank = p.Rank || '';
        const name = p.Name || 'Unnamed';
        const post = formatShortPosting(p.Posting || '', idx.commonPostingPrefix);
        lines.push(`${i + 1}. ${rank ? rank + ' ' : ''}${name}${army ? ' (' + army + ')' : ''} — ${post}`);
    });
    copyTextToClipboard(lines.join('\n'), `Copied ${people.length} personnel to clipboard`);
}

function copyCurrentStateToClipboard() {
    const rows = dashState.currentStateRows || [];
    if (rows.length === 0) {
        notifyToast('State list is empty', 'info');
        return;
    }
    const lines = [`${dashState.stateType}`];
    let total = 0;
    rows.forEach(r => {
        lines.push(`${r.label}: ${r.count}`);
        total += Number(r.count) || 0;
    });
    if (dashState.stateType !== 'Parade State') {
        lines.push(`Total: ${total}`);
    }
    copyTextToClipboard(lines.join('\n'), `Copied ${dashState.stateType} summary`);
}

function openCurrentListInDataTable() {
    const params = new URLSearchParams();
    const cfg = LIST_CATEGORY_CONFIG[dashState.listCategory];
    if (cfg && cfg.dataCol && dashState.listValue && !dashState.globalSearch && !dashState.activeAlert) {
        params.set('col', cfg.dataCol);
        params.set('val', dashState.listValue);
    }
    if (dashState.unitFilter && dashState.unitFilter.posting && dashState.listCategory !== 'Unit') {
        params.set('unit', dashState.unitFilter.posting);
    }
    const qs = params.toString();
    window.location.href = qs ? `data.html?${qs}` : 'data.html';
}

/* ==========================================================================
   USER TOOLTIP (DESKTOP) & QUICK PREVIEW BOTTOM SHEET (MOBILE)
   ========================================================================== */
let activeUserTooltip = null;
let userTooltipTimer = null;
let userTooltipHideTimer = null;

function findPersonById(id) {
    if (!id) return null;
    if (typeof nodesById !== 'undefined' && nodesById && typeof nodesById.get === 'function') {
        const hit = nodesById.get(id);
        if (hit) return hit;
    }
    const list = window.data || [];
    return list.find(n => n && (n.ID === id || n['Army No'] === id)) || null;
}

function getPersonPhotoSrc(person) {
    if (!person) return 'images/default.png';
    const photo = person.Photo || person.photo || '';
    if (!photo || !photo.trim()) return 'images/default.png';
    const baseUrl = photo.trim().split('?')[0];
    if (!baseUrl) return 'images/default.png';
    let version = '';
    if (typeof photoVersions !== 'undefined' && photoVersions && typeof photoVersions.get === 'function') {
        version = photoVersions.get(baseUrl);
    }
    return version ? `${baseUrl}?v=${version}` : baseUrl;
}

function buildPersonPreviewHtml(person, isMobileSheet = false) {
    const fullName = person.Name || 'Unnamed';
    const rank = person.Rank || '';
    const armyNo = person['Army No'] || person.ID || '';
    const courseBatch = person['Course/Batch'] || person.CourseBatch || person.Course || 'N/A';
    const appt = person.Appt || person['Unit Appt'] || 'N/A';
    const posting = person.Posting || 'N/A';
    const mobile = String(person['Pers Mobile'] || '').trim();
    const bloodGp = person['Blood Gp'] || 'N/A';
    const medCat = person['Med Cat'] || 'N/A';

    let svcLength = 'N/A';
    const joinedDate = person['Joined Army'] || person.JoinedArmy || '';
    if (joinedDate) {
        svcLength = (typeof formatDateForView === 'function') ? (formatDateForView(joinedDate, 'joined') || joinedDate) : joinedDate;
    }

    const photoSrc = getPersonPhotoSrc(person);
    const personId = person.ID || person['Army No'] || '';
    const profileUrl = 'profile.html?id=' + encodeURIComponent(personId);

    const footerHtml = isMobileSheet
        ? `<div class="dashboard-sheet-actions">
            ${mobile ? `<a href="tel:${escapeHtml(mobile)}" class="dashboard-user-tooltip-btn" style="background:rgba(23,198,146,0.2); border-color:#17c692; color:#7ffce0;">Call ${escapeHtml(mobile)}</a>` : `<button type="button" class="dashboard-user-tooltip-btn" data-sheet-close="1">Close</button>`}
            <a href="${profileUrl}" class="dashboard-user-tooltip-btn">Open Profile</a>
          </div>`
        : `<div class="dashboard-user-tooltip-footer">
            <a href="${profileUrl}" target="_blank" rel="noopener noreferrer" class="dashboard-user-tooltip-btn">
                <span>See Profile</span>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
            </a>
          </div>`;

    return `
        <div class="dashboard-user-tooltip-header">
            <img class="dashboard-user-tooltip-avatar" src="${escapeHtml(photoSrc)}" alt="${escapeHtml(fullName)}" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='images/default.png';">
            <div class="dashboard-user-tooltip-title-wrap">
                <div class="dashboard-user-tooltip-name">${escapeHtml(fullName)}</div>
                ${rank ? `<span class="dashboard-user-tooltip-rank-badge">${escapeHtml(rank)}</span>` : ''}
            </div>
        </div>
        <div class="dashboard-user-tooltip-body">
            <div class="dashboard-user-tooltip-row"><span class="dashboard-user-tooltip-label">Army No:</span><span class="dashboard-user-tooltip-val">${escapeHtml(armyNo || 'N/A')}</span></div>
            <div class="dashboard-user-tooltip-row"><span class="dashboard-user-tooltip-label">Posting:</span><span class="dashboard-user-tooltip-val">${escapeHtml(posting)}</span></div>
            <div class="dashboard-user-tooltip-row"><span class="dashboard-user-tooltip-label">Appt (TO&amp;E):</span><span class="dashboard-user-tooltip-val">${escapeHtml(appt)}</span></div>
            <div class="dashboard-user-tooltip-row"><span class="dashboard-user-tooltip-label">Course/Batch:</span><span class="dashboard-user-tooltip-val">${escapeHtml(courseBatch)}</span></div>
            <div class="dashboard-user-tooltip-row"><span class="dashboard-user-tooltip-label">Blood / Med:</span><span class="dashboard-user-tooltip-val">${escapeHtml(bloodGp)} · ${escapeHtml(medCat)}</span></div>
            <div class="dashboard-user-tooltip-row"><span class="dashboard-user-tooltip-label">Svc Length:</span><span class="dashboard-user-tooltip-val">${escapeHtml(svcLength)}</span></div>
            ${mobile ? `<div class="dashboard-user-tooltip-row"><span class="dashboard-user-tooltip-label">Mobile:</span><span class="dashboard-user-tooltip-val">${escapeHtml(mobile)}</span></div>` : ''}
        </div>
        ${footerHtml}
    `;
}

function getOrCreateUserTooltip() {
    if (!activeUserTooltip) {
        activeUserTooltip = document.getElementById('dashboardUserTooltip');
        if (!activeUserTooltip) {
            activeUserTooltip = document.createElement('div');
            activeUserTooltip.id = 'dashboardUserTooltip';
            activeUserTooltip.className = 'dashboard-user-tooltip';
            document.body.appendChild(activeUserTooltip);
            activeUserTooltip.addEventListener('mouseenter', () => {
                if (userTooltipHideTimer) { clearTimeout(userTooltipHideTimer); userTooltipHideTimer = null; }
            });
            activeUserTooltip.addEventListener('mouseleave', () => hideUserTooltip(150));
        }
    }
    return activeUserTooltip;
}

function showUserTooltip(person, targetEl) {
    if (!person || !targetEl) return;
    const tooltip = getOrCreateUserTooltip();
    tooltip.innerHTML = buildPersonPreviewHtml(person, false);
    const rect = targetEl.getBoundingClientRect();
    const tooltipWidth = tooltip.offsetWidth || 280;
    const tooltipHeight = tooltip.offsetHeight || 240;
    const margin = 12;

    let left = rect.right + 12;
    let top = rect.top + (rect.height / 2) - 40;
    if (left + tooltipWidth > window.innerWidth - margin) left = rect.left - tooltipWidth - 12;
    if (left < margin) left = margin;
    if (top + tooltipHeight > window.innerHeight - margin) top = window.innerHeight - tooltipHeight - margin;
    if (top < margin) top = margin;

    tooltip.style.left = left + 'px';
    tooltip.style.top = top + 'px';
    tooltip.classList.add('show');
}

function hideUserTooltip(delay = 120) {
    if (userTooltipTimer) { clearTimeout(userTooltipTimer); userTooltipTimer = null; }
    if (userTooltipHideTimer) clearTimeout(userTooltipHideTimer);
    userTooltipHideTimer = setTimeout(() => {
        if (activeUserTooltip) activeUserTooltip.classList.remove('show');
    }, delay);
}

function openMobilePreviewSheet(person) {
    if (!person) return;
    const sheet = document.getElementById('dashboardMobileSheet');
    const body = document.getElementById('dashboardMobileSheetBody');
    if (!sheet || !body) return;
    body.innerHTML = buildPersonPreviewHtml(person, true);
    sheet.style.display = 'flex';
    sheet.setAttribute('aria-hidden', 'false');
}

function closeMobilePreviewSheet() {
    const sheet = document.getElementById('dashboardMobileSheet');
    if (sheet) {
        sheet.style.display = 'none';
        sheet.setAttribute('aria-hidden', 'true');
    }
}

function navigateToProfileById(id) {
    if (!id) return;
    hideUserTooltip(0);
    const targetNode = findPersonById(id);
    if (targetNode && typeof openOverlay === 'function') {
        openOverlay(targetNode);
        return;
    }
    try { sessionStorage.setItem('profile_return_url', window.location.href); } catch (_) {}
    window.location.href = 'profile.html?id=' + encodeURIComponent(id);
}

/* ==========================================================================
   TOP 5 INTERACTIVE DONUT CHARTS (Includes Gender, Labels, Active Highlight)
   ========================================================================== */
const PIE_COLORS = [
    '#2982ff', '#ff7a28', '#17c692', '#ac54f5', '#f03e3e',
    '#15aabf', '#f59f00', '#e03131', '#12b886'
];
const PIE_COLOR_UNASSIGNED = '#6b778d';

const PIE_CHART_DEFS = [
    { id: 'pie-chart-medcat', title: 'Medical Category', shortLabel: 'Med Cat', fieldKey: 'Med Cat', listCategory: 'Med Cat', stateName: 'Med Cat State' },
    { id: 'pie-chart-gender', title: 'Gender', shortLabel: 'Gender', fieldKey: 'Gender', listCategory: 'Gender', stateName: 'Gender State' },
    { id: 'pie-chart-bloodgp', title: 'Blood Group', shortLabel: 'Blood Gp', fieldKey: 'Blood Gp', listCategory: 'Blood Gp', stateName: 'Blood Gp State' },
    { id: 'pie-chart-marital', title: 'Marital Status', shortLabel: 'Marital', fieldKey: 'Marital Status', listCategory: 'Marital Status', stateName: 'Marital Status State' },
    { id: 'pie-chart-religion', title: 'Religion', shortLabel: 'Religion', fieldKey: 'Religion', listCategory: 'Religion', stateName: 'Religion State' }
];

const cachedPieDataById = new Map();

function getPieChartData(fieldKey) {
    const people = getSafeVisibleData();
    if (!people.length) return null;

    const counts = new Map();
    let unassignedCount = 0;
    let totalCount = 0;

    for (let i = 0; i < people.length; i++) {
        const person = people[i];
        totalCount++;
        const raw = person[fieldKey] || '';
        if (!raw || !String(raw).trim()) {
            unassignedCount++;
            continue;
        }
        const parts = String(raw).split(',').map(s => s.trim()).filter(Boolean);
        if (parts.length === 0) {
            unassignedCount++;
            continue;
        }
        parts.forEach(p => {
            const canonical = p.charAt(0).toUpperCase() + p.slice(1);
            if (!counts.has(canonical)) counts.set(canonical, { count: 0, rawValue: p });
            counts.get(canonical).count++;
        });
    }

    if (totalCount === 0) return null;
    const sorted = [...counts.entries()].sort((a, b) => b[1].count - a[1].count);
    if (unassignedCount > 0) {
        sorted.push(['Unassigned', { count: unassignedCount, rawValue: 'Unassigned' }]);
    }

    const categories = sorted.map(([name, dataObj], idx) => {
        const isUnassigned = name === 'Unassigned';
        const pct = (dataObj.count / totalCount) * 100;
        return {
            name,
            rawValue: dataObj.rawValue || name,
            count: dataObj.count,
            pct,
            pctFormatted: pct.toFixed(1) + '%',
            color: isUnassigned ? PIE_COLOR_UNASSIGNED : PIE_COLORS[idx % PIE_COLORS.length]
        };
    });

    return { totalCount, categories };
}

function getPieChartIconSvg(fieldKey) {
    if (fieldKey === 'Marital Status') {
        return `<svg class="dashboard-pie-center-icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="14" r="7"/><path d="M12 2l2.5 3.5h-5L12 2z"/><path d="M9.5 5.5L12 7l2.5-1.5"/></svg>`;
    }
    if (fieldKey === 'Religion') {
        return `<svg class="dashboard-pie-center-icon" width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M11.5 2C6.81 2 3 5.81 3 10.5S6.81 19 11.5 19c2.09 0 4-.75 5.48-2-4.14-.14-7.48-3.55-7.48-7.75 0-3.69 2.58-6.78 6.07-7.59C14.41 2.24 13 2 11.5 2z"/><polygon points="16.5,6.2 17.6,8.5 20.1,8.8 18.3,10.6 18.7,13.1 16.5,11.9 14.3,13.1 14.7,10.6 12.9,8.8 15.4,8.5"/></svg>`;
    }
    if (fieldKey === 'Med Cat') {
        return `<svg class="dashboard-pie-center-icon" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6V3z"/></svg>`;
    }
    if (fieldKey === 'Gender') {
        return `<svg class="dashboard-pie-center-icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="10" cy="14" r="5"/><path d="M10 19v4"/><path d="M7 21h6"/><path d="M13.5 10.5 20 4"/><path d="M15 4h5v5"/></svg>`;
    }
    if (fieldKey === 'Blood Gp') {
        return `<svg class="dashboard-pie-center-icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z"/></svg>`;
    }
    return '';
}

function buildPieChartHtml(def, chartData) {
    const iconSvg = getPieChartIconSvg(def.fieldKey);
    if (!chartData || chartData.totalCount === 0) {
        return `<div class="dashboard-pie-item" id="${escapeHtml(def.id)}" data-field="${escapeHtml(def.fieldKey)}" data-title="${escapeHtml(def.title)}">
            <div class="dashboard-pie-svg-wrap"><div class="dashboard-chart-empty">No data</div></div>
            <div class="dashboard-pie-meta"><span class="dashboard-pie-label">${escapeHtml(def.shortLabel)}</span></div>
        </div>`;
    }

    const radius = 50;
    const circumference = 2 * Math.PI * radius;
    let accumulatedAngle = 0;
    let circlesSvg = '';
    const activePie = dashState.activePieFilter;
    const isChartActive = activePie && activePie.fieldKey === def.fieldKey;

    chartData.categories.forEach(cat => {
        const sliceLength = (cat.pct / 100) * circumference;
        const dashArray = `${sliceLength.toFixed(3)} ${(circumference - sliceLength).toFixed(3)}`;
        const dashOffset = (-accumulatedAngle).toFixed(3);
        accumulatedAngle += sliceLength;
        const isActiveSlice = isChartActive && activePie.category.toLowerCase() === cat.name.toLowerCase();

        circlesSvg += `<circle class="dashboard-pie-slice${isActiveSlice ? ' is-active' : ''}"
            cx="80" cy="80" r="${radius}"
            stroke="${cat.color}"
            stroke-dasharray="${dashArray}"
            stroke-dashoffset="${dashOffset}"
            data-chart-id="${escapeHtml(def.id)}"
            data-field="${escapeHtml(def.fieldKey)}"
            data-category="${escapeHtml(cat.name)}"
            data-raw-value="${escapeHtml(cat.rawValue || cat.name)}" />`;
    });

    const topCat = chartData.categories[0];
    const subText = topCat ? `${topCat.name}: ${Math.round(topCat.pct)}%` : '';

    return `<div class="dashboard-pie-item${isChartActive ? ' has-active-slice' : ''}" id="${escapeHtml(def.id)}" data-field="${escapeHtml(def.fieldKey)}" data-title="${escapeHtml(def.title)}">
        <div class="dashboard-pie-svg-wrap">
            <svg class="dashboard-pie-svg" viewBox="0 0 160 160">${circlesSvg}</svg>
            <div class="dashboard-pie-center-icon-wrap">${iconSvg}</div>
        </div>
        <div class="dashboard-pie-meta">
            <span class="dashboard-pie-label">${escapeHtml(def.shortLabel)}</span>
            ${subText ? `<span class="dashboard-pie-sub">${escapeHtml(subText)}</span>` : ''}
        </div>
    </div>`;
}

let activePieTooltip = null;
function getOrCreatePieTooltip() {
    if (!activePieTooltip) {
        activePieTooltip = document.getElementById('dashboardPieTooltip');
        if (!activePieTooltip) {
            activePieTooltip = document.createElement('div');
            activePieTooltip.id = 'dashboardPieTooltip';
            activePieTooltip.className = 'dashboard-pie-tooltip';
            document.body.appendChild(activePieTooltip);
        }
    }
    return activePieTooltip;
}

function showPieTooltip(e, titleText, chartData, highlightedCategory = '') {
    if (!chartData || !chartData.categories || !chartData.categories.length) return;
    const tooltip = getOrCreatePieTooltip();
    const normHl = String(highlightedCategory || '').trim().toLowerCase();

    let listHtml = '';
    chartData.categories.forEach(cat => {
        const isHl = normHl && (cat.name.toLowerCase() === normHl || String(cat.rawValue || '').toLowerCase() === normHl);
        listHtml += `<div class="dashboard-pie-tooltip-row${isHl ? ' is-highlighted' : ''}">
            <div class="dashboard-pie-tooltip-name-wrap">
                <span class="dashboard-pie-tooltip-dot" style="background-color:${cat.color};"></span>
                <span class="dashboard-pie-tooltip-name">${escapeHtml(cat.name)}:</span>
            </div>
            <div class="dashboard-pie-tooltip-val-wrap">
                <span class="dashboard-pie-tooltip-count">${cat.count}</span>
                <span class="dashboard-pie-tooltip-pct">(${cat.pctFormatted})</span>
            </div>
        </div>`;
    });

    tooltip.innerHTML = `<div class="dashboard-pie-tooltip-title"><span>${escapeHtml(titleText)}</span></div>
        <div class="dashboard-pie-tooltip-list">${listHtml}</div>
        <div class="dashboard-pie-tooltip-divider"></div>
        <div class="dashboard-pie-tooltip-footer">
            <span class="dashboard-pie-tooltip-footer-label">Total:</span>
            <span class="dashboard-pie-tooltip-footer-count">${chartData.totalCount}</span>
        </div>`;

    positionPieTooltip(e, tooltip);
    tooltip.classList.add('show');
}

function positionPieTooltip(e, tooltip) {
    if (!tooltip) return;
    const clientX = (e.touches && e.touches.length > 0) ? e.touches[0].clientX : (e.clientX || 0);
    const clientY = (e.touches && e.touches.length > 0) ? e.touches[0].clientY : (e.clientY || 0);
    const w = tooltip.offsetWidth || 190;
    const h = tooltip.offsetHeight || 130;
    const m = 12;
    let left = clientX + 14;
    let top = clientY + 14;
    if (left + w > window.innerWidth - m) left = clientX - w - 14;
    if (left < m) left = m;
    if (top + h > window.innerHeight - m) top = clientY - h - 14;
    if (top < m) top = m;
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
}

function hidePieTooltip() {
    if (activePieTooltip) activePieTooltip.classList.remove('show');
}

function syncPieActiveState() {
    const container = document.getElementById('demographics-chart-content');
    if (!container) return;
    const active = dashState.activePieFilter;
    container.querySelectorAll('.dashboard-pie-item').forEach(item => {
        const field = item.getAttribute('data-field');
        const isChartActive = !!(active && active.fieldKey === field);
        item.classList.toggle('has-active-slice', isChartActive);
        item.querySelectorAll('.dashboard-pie-slice').forEach(sl => {
            const cat = (sl.getAttribute('data-category') || '').toLowerCase();
            sl.classList.toggle('is-active', isChartActive && active.category.toLowerCase() === cat);
        });
    });
}

function handlePieSliceClick(fieldKey, sliceCategory, sliceRawValue) {
    const def = PIE_CHART_DEFS.find(d => d.fieldKey === fieldKey || d.title === fieldKey);
    if (!def) return;
    const targetVal = String(sliceRawValue || sliceCategory || '').trim();

    // Clicking the already-active slice clears the pie filter
    if (dashState.activePieFilter &&
        dashState.activePieFilter.fieldKey === def.fieldKey &&
        dashState.activePieFilter.category.toLowerCase() === String(sliceCategory || '').toLowerCase()) {
        dashState.activePieFilter = null;
        syncPieActiveState();
        renderActiveFilterChips();
        return;
    }

    dashState.globalSearch = '';
    const gSearch = document.getElementById('dashboard-global-search');
    const gClear = document.getElementById('dashboard-global-search-clear');
    if (gSearch) gSearch.value = '';
    if (gClear) gClear.style.display = 'none';

    dashState.activeAlert = null;
    dashState.activePieFilter = { fieldKey: def.fieldKey, category: sliceCategory || targetVal };
    dashState.listCategory = def.listCategory;
    dashState.listValue = targetVal;
    dashState.stateType = def.stateName;

    const listSelect = document.getElementById('list-select');
    const stateSelect = document.getElementById('state-select');
    if (listSelect) listSelect.value = def.listCategory;
    if (stateSelect) stateSelect.value = def.stateName;

    syncPieActiveState();
    renderAlertStrip();
    syncComboboxInputText();
    renderListPeople();
    handleStateSelectionChange();
    saveDashboardPrefs();
}

function renderDashboardCharts() {
    const container = document.getElementById('demographics-chart-content');
    if (!container) return;

    const people = getSafeVisibleData();
    if (!people.length && !window.APP_DATA_READY) {
        container.innerHTML = `<div class="dashboard-chart-empty" style="opacity: 0.6;">Loading data...</div>`;
        return;
    }

    cachedPieDataById.clear();
    let html = '';
    PIE_CHART_DEFS.forEach(def => {
        const chartData = getPieChartData(def.fieldKey);
        cachedPieDataById.set(def.id, { def, chartData });
        html += buildPieChartHtml(def, chartData);
    });
    container.innerHTML = html;
}
window.renderDashboardCharts = renderDashboardCharts;

/* ==========================================================================
   REMARKS CARD LOGIC (Accurate Timestamps, Military Date Parser, Clamp, Quick Edit)
   ========================================================================== */
function getRemarksMetaMap() {
    let meta = {};
    if (typeof getRemarksMeta === 'function') {
        meta = getRemarksMeta() || {};
    } else {
        try {
            const raw = localStorage.getItem('orgchart_remarks_meta');
            meta = raw ? JSON.parse(raw) : {};
        } catch (_) {}
    }
    return meta;
}

function formatRemarkTime(ts) {
    if (!ts || ts <= 0) return '';
    const now = Date.now();
    const diff = now - ts;
    if (diff < 0) {
        // Future date embedded in remark text
        return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    }
    if (diff < 60000) return 'Just now';
    if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
    if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
    if (diff < 7 * 86400000) return `${Math.floor(diff / 86400000)}d ago`;
    const d = new Date(ts);
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function getPersonRemarkTimestamp(person, meta) {
    if (!person) return 0;
    const armyNo = (person['Army No'] || person.ID || '').trim();
    const id = (person.ID || '').trim();

    if (meta) {
        const entry = meta[armyNo] || meta[id];
        if (entry && entry.timestamp && Number(entry.timestamp) !== CORRUPTED_BULK_REMARK_TS) {
            return Number(entry.timestamp);
        }
    }

    // Fallback: parse explicit date inside the remark text (YYYY-MM-DD, DD-MM-YYYY, or military "11 Nov 25")
    const rmk = String(person.Rmk || '').trim();
    const isoMatch = rmk.match(/\b(20\d\d[-/.](?:0[1-9]|1[0-2])[-/.](?:0[1-9]|[12]\d|3[01]))\b/);
    if (isoMatch) {
        const parsed = Date.parse(isoMatch[1].replace(/[/.]/g, '-'));
        if (!isNaN(parsed)) return parsed;
    }
    const dmyMatch = rmk.match(/\b((?:0[1-9]|[12]\d|3[01])[-/.](?:0[1-9]|1[0-2])[-/.](?:20\d\d))\b/);
    if (dmyMatch) {
        const parts = dmyMatch[1].split(/[-/.]/);
        const parsed = Date.parse(`${parts[2]}-${parts[1]}-${parts[0]}`);
        if (!isNaN(parsed)) return parsed;
    }
    const milMatch = rmk.match(/\b(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{2,4})\b/i);
    if (milMatch) {
        const yr = milMatch[3].length === 2 ? (2000 + Number(milMatch[3])) : Number(milMatch[3]);
        const parsed = Date.parse(`${milMatch[2]} ${milMatch[1]}, ${yr}`);
        if (!isNaN(parsed)) return parsed;
    }

    return 0;
}

function renderRemarksCard(containerId = 'remarks-box-content') {
    const container = document.getElementById(containerId);
    const badge = document.getElementById('remarks-count-badge');
    if (!container) return;

    const idx = getDashboardIndex();
    const people = idx.people;
    const meta = getRemarksMetaMap();

    let withRemarks = [];
    for (let i = 0; i < people.length; i++) {
        const p = people[i];
        const rmk = (p && typeof p.Rmk === 'string') ? p.Rmk.trim() : '';
        if (rmk !== '') withRemarks.push(p);
    }

    // Apply Remarks time filter (#21)
    if (dashState.remarksTimeRange !== 'all') {
        const now = Date.now();
        const cutoff = dashState.remarksTimeRange === '24h' ? (now - 86400000) : (now - 7 * 86400000);
        withRemarks = withRemarks.filter(p => {
            const ts = getPersonRemarkTimestamp(p, meta);
            return ts > 0 && ts >= cutoff;
        });
    }

    // Apply Remarks search filter (#21)
    const q = (dashState.remarksSearch || '').trim().toLowerCase();
    if (q) {
        withRemarks = withRemarks.filter(p => {
            const hay = `${p.Name || ''} ${p.Rank || ''} ${p['Army No'] || ''} ${p.Posting || ''} ${p.Rmk || ''}`.toLowerCase();
            return hay.includes(q);
        });
    }

    if (badge) {
        badge.textContent = String(withRemarks.length);
        badge.style.display = 'inline-flex';
    }

    if (withRemarks.length === 0) {
        container.innerHTML = `<div class="remarks-empty">${q || dashState.remarksTimeRange !== 'all' ? 'No remarks match current filter.' : 'No remarks available.'}</div>`;
        return;
    }

    withRemarks.sort((a, b) => {
        const tA = getPersonRemarkTimestamp(a, meta);
        const tB = getPersonRemarkTimestamp(b, meta);
        if (tA !== tB) return tB - tA;
        const serA = parseFloat(a.Ser) || 0;
        const serB = parseFloat(b.Ser) || 0;
        if (serA !== serB) return serB - serA;
        return (a.Name || '').localeCompare(b.Name || '');
    });

    const commonPrefix = idx.commonPostingPrefix;
    const frag = document.createDocumentFragment();

    for (let i = 0; i < withRemarks.length; i++) {
        const person = withRemarks[i];
        const rank = person.Rank || '';
        const name = person.Name || 'Unnamed';
        const rmk = person.Rmk || '';
        const photoSrc = getPersonPhotoSrc(person);
        const ts = getPersonRemarkTimestamp(person, meta);
        const timeBadge = formatRemarkTime(ts);
        const personId = person.ID || person['Army No'] || '';
        const profileUrl = `profile.html?id=${encodeURIComponent(personId)}`;
        const shortPosting = formatShortPosting(person.Posting || '', commonPrefix);
        const isLong = rmk.length > 130 || (rmk.match(/\n/g) || []).length >= 3;

        const card = document.createElement('div');
        card.className = 'remark-card';
        card.setAttribute('data-id', personId);

        card.innerHTML = `
            <div class="remark-avatar-wrap">
                <a href="${profileUrl}" class="person-avatar-clickable" data-id="${escapeHtml(personId)}" title="View Profile">
                    <img class="remark-avatar" src="${escapeHtml(photoSrc)}" alt="${escapeHtml(name)}" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='images/default.png';">
                </a>
            </div>
            <div class="remark-body">
                <div class="remark-header">
                    <div class="remark-user-info">
                        ${rank ? `<span class="remark-rank">${escapeHtml(rank)}</span>` : ''}
                        <a href="${profileUrl}" class="remark-name person-name-clickable" data-id="${escapeHtml(personId)}">${escapeHtml(name)}</a>
                    </div>
                    <div class="remark-header-right">
                        ${timeBadge ? `<span class="remark-time" title="${ts > 0 ? new Date(ts).toLocaleString() : ''}">${escapeHtml(timeBadge)}</span>` : ''}
                    </div>
                </div>
                ${shortPosting && shortPosting !== 'N/A' ? `<div class="remark-meta-row"><span class="remark-posting-tag" title="${escapeHtml(person.Posting || '')}">${escapeHtml(shortPosting)}</span></div>` : ''}
                <div class="remark-text${isLong ? ' is-clamped' : ''}" title="Click to edit remark">${escapeHtml(rmk)}</div>
                ${isLong ? `<button type="button" class="remark-expand-btn" data-expand-remark="1">Show more</button>` : ''}
            </div>
        `;
        frag.appendChild(card);
    }

    container.innerHTML = '';
    container.appendChild(frag);
}
window.renderRemarksCard = renderRemarksCard;

// Sync server remarks meta and purge any stale corrupted bulk timestamps from localStorage
async function syncServerRemarksMeta() {
    try {
        const res = await fetch('Resource/remarks_meta.json?t=' + Date.now(), { cache: 'no-store' });
        if (!res.ok) return;
        const serverMeta = await res.json();
        if (!serverMeta || typeof serverMeta !== 'object') return;

        const localMeta = getRemarksMetaMap();
        const serverCleanVer = Number(serverMeta._meta_version || 0);
        const merged = {};

        // Trust server entries (skipping metadata keys & any corrupted bulk timestamp)
        Object.keys(serverMeta).forEach(k => {
            if (k.startsWith('_')) return;
            const entry = serverMeta[k];
            if (entry && Number(entry.timestamp) !== CORRUPTED_BULK_REMARK_TS) {
                merged[k] = entry;
            }
        });

        // Merge genuinely newer local entries (never re-introducing the purged bulk timestamp)
        Object.keys(localMeta).forEach(k => {
            if (k.startsWith('_')) return;
            const entry = localMeta[k];
            if (!entry || !entry.timestamp) return;
            const ts = Number(entry.timestamp);
            if (ts === CORRUPTED_BULK_REMARK_TS) return;
            // If server upgraded to clean v2 and entry is older than server clean cleanup, drop stale unverified local copy
            if (serverCleanVer >= 2 && !merged[k] && ts <= CORRUPTED_BULK_REMARK_TS) return;
            if (!merged[k] || ts > Number(merged[k].timestamp || 0)) {
                merged[k] = entry;
            }
        });

        if (serverCleanVer >= 2) merged._meta_version = serverCleanVer;
        if (typeof saveRemarksMeta === 'function') saveRemarksMeta(merged);
        renderRemarksCard();
    } catch (_) {}
}

/* ==========================================================================
   QUICK ADD / EDIT REMARK MODAL (Desktop Split / Tablet Split / Mobile Sheet)
   ========================================================================== */
let quickRemarkTargetPerson = null;
let quickRemarkFilterMode = 'all'; // 'all' | 'has_remark'

function updateQuickRemarkCharCount() {
    const ta = document.getElementById('quickRemarkTextarea');
    const counter = document.getElementById('quickRemarkCharCount');
    if (!ta || !counter) return;
    const len = ta.value.length;
    const lines = ta.value ? ta.value.split('\n').length : 0;
    counter.textContent = lines > 1 ? `${len} chars · ${lines} lines` : `${len} chars`;
}

function renderQuickRemarkSelectedBanner() {
    const banner = document.getElementById('quickRemarkSelectedBanner');
    const panel = document.getElementById('quickRemarkPanel');
    const ta = document.getElementById('quickRemarkTextarea');
    if (!banner) return;

    if (!quickRemarkTargetPerson) {
        if (panel) panel.classList.remove('has-selection');
        banner.innerHTML = `<div class="qr-empty-selection">Select a person from the list to add or edit their remark.</div>`;
        if (ta) {
            ta.disabled = true;
            ta.placeholder = 'Select a person first...';
        }
        return;
    }

    if (panel) panel.classList.add('has-selection');
    if (ta) {
        ta.disabled = false;
        ta.placeholder = 'Type remark... (leave empty and save to remove existing remark)';
    }

    const p = quickRemarkTargetPerson;
    const name = p.Name || 'Unnamed';
    const rank = p.Rank || '';
    const armyNo = p['Army No'] || p.ID || '';
    const idx = getDashboardIndex();
    const shortPosting = formatShortPosting(p.Posting || '', idx.commonPostingPrefix);
    const appt = p.Appt || p['Unit Appt'] || '';
    const photoSrc = getPersonPhotoSrc(p);

    banner.innerHTML = `
        <img class="qr-banner-avatar" src="${escapeHtml(photoSrc)}" alt="${escapeHtml(name)}" onerror="this.onerror=null;this.src='images/default.png';">
        <div class="qr-banner-info">
            <div class="qr-banner-top">
                ${rank ? `<span class="qr-banner-rank">${escapeHtml(rank)}</span>` : ''}
                <span class="qr-banner-name">${escapeHtml(name)}</span>
                ${armyNo ? `<span class="qr-banner-army">${escapeHtml(armyNo)}</span>` : ''}
            </div>
            <div class="qr-banner-sub">${escapeHtml(shortPosting)}${appt ? ' · ' + escapeHtml(appt) : ''}</div>
        </div>
        <button type="button" id="quickRemarkChangePersonBtn" class="qr-change-person-btn">Change</button>
    `;
}

function selectQuickRemarkPerson(person, focusTextarea = true) {
    quickRemarkTargetPerson = person || null;
    const panel = document.getElementById('quickRemarkPanel');
    if (panel) panel.classList.remove('mobile-picking');

    renderQuickRemarkSelectedBanner();

    const ta = document.getElementById('quickRemarkTextarea');
    if (ta) {
        ta.value = person ? (person.Rmk || '') : '';
        updateQuickRemarkCharCount();
        if (person && focusTextarea) {
            setTimeout(() => ta.focus(), 30);
        }
    }

    // Highlight active row in left directory
    const listEl = document.getElementById('quickRemarkPersonList');
    if (listEl) {
        const targetId = person ? (person.ID || person['Army No'] || '') : '';
        listEl.querySelectorAll('.qr-person-item').forEach(el => {
            el.classList.toggle('is-selected', targetId !== '' && el.getAttribute('data-qr-pick-id') === targetId);
        });
    }
}

function renderQuickRemarkPersonList(query = '') {
    const listEl = document.getElementById('quickRemarkPersonList');
    const countBadge = document.getElementById('quickRemarkDirCount');
    if (!listEl) return;

    const q = String(query || '').trim().toLowerCase();
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
    const idx = getDashboardIndex();

    let matches = tokens.length > 0
        ? idx.searchIndex.filter(e => tokens.every(t => e.haystack.includes(t))).map(e => e.person)
        : idx.people.slice();

    if (quickRemarkFilterMode === 'has_remark') {
        matches = matches.filter(p => p && typeof p.Rmk === 'string' && p.Rmk.trim() !== '');
    }

    if (countBadge) {
        countBadge.textContent = String(matches.length);
        countBadge.style.display = 'inline-flex';
    }

    if (!matches.length) {
        listEl.innerHTML = '<div class="qr-list-empty">No matching personnel found.</div>';
        return;
    }

    const activeId = quickRemarkTargetPerson ? (quickRemarkTargetPerson.ID || quickRemarkTargetPerson['Army No'] || '') : '';
    const commonPrefix = idx.commonPostingPrefix;
    const parts = [];

    for (let i = 0; i < matches.length; i++) {
        const p = matches[i];
        const id = p.ID || p['Army No'] || '';
        const army = p['Army No'] || id;
        const rank = p.Rank || '';
        const name = p.Name || 'Unnamed';
        const shortPost = formatShortPosting(p.Posting || '', commonPrefix);
        const hasRmk = typeof p.Rmk === 'string' && p.Rmk.trim() !== '';
        const isSel = activeId !== '' && id === activeId;
        const photoSrc = getPersonPhotoSrc(p);

        parts.push(`<button type="button" class="qr-person-item${isSel ? ' is-selected' : ''}" role="option" data-qr-pick-id="${escapeHtml(id)}">
            <img class="qr-person-avatar" src="${escapeHtml(photoSrc)}" alt="" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='images/default.png';">
            <div class="qr-person-meta">
                <div class="qr-person-name-row">
                    ${rank ? `<span class="qr-person-rank">${escapeHtml(rank)}</span>` : ''}
                    <span class="qr-person-name">${escapeHtml(name)}</span>
                </div>
                <div class="qr-person-sub-row">${escapeHtml(shortPost)}</div>
            </div>
            <div class="qr-person-right">
                ${army ? `<span class="qr-person-army">${escapeHtml(army)}</span>` : ''}
                ${hasRmk ? `<span class="qr-has-rmk-dot" title="Has existing remark"></span>` : ''}
            </div>
        </button>`);
    }

    listEl.innerHTML = parts.join('');

    // Scroll active item into view smoothly
    if (activeId) {
        const activeEl = listEl.querySelector('.qr-person-item.is-selected');
        if (activeEl) activeEl.scrollIntoView({ block: 'nearest' });
    }
}

function openQuickRemarkModal(person = null) {
    const modal = document.getElementById('quickRemarkModal');
    const panel = document.getElementById('quickRemarkPanel');
    const title = document.getElementById('quickRemarkModalTitle');
    const searchInp = document.getElementById('quickRemarkPersonSearch');
    if (!modal) return;

    quickRemarkFilterMode = 'all';
    document.querySelectorAll('.qr-filter-chip').forEach(c => {
        c.classList.toggle('is-active', c.getAttribute('data-qr-filter') === 'all');
    });
    if (searchInp) searchInp.value = '';
    if (panel) panel.classList.remove('mobile-picking');

    if (title) title.textContent = person ? 'Edit Remark' : 'Add / Update Remark';

    quickRemarkTargetPerson = person;
    renderQuickRemarkPersonList('');
    selectQuickRemarkPerson(person, !!person);

    modal.style.display = 'flex';
    modal.setAttribute('aria-hidden', 'false');

    if (!person && searchInp) {
        setTimeout(() => searchInp.focus(), 40);
    }
}

function closeQuickRemarkModal() {
    const modal = document.getElementById('quickRemarkModal');
    if (modal) {
        modal.style.display = 'none';
        modal.setAttribute('aria-hidden', 'true');
    }
    quickRemarkTargetPerson = null;
}

function insertTodayDateInQuickRemark() {
    const ta = document.getElementById('quickRemarkTextarea');
    if (!ta || ta.disabled) return;
    const now = new Date();
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const day = String(now.getDate()).padStart(2, '0');
    const yr = String(now.getFullYear()).slice(-2);
    const stamp = `${day} ${months[now.getMonth()]} ${yr} `;
    const start = ta.selectionStart || 0;
    const end = ta.selectionEnd || 0;
    ta.value = ta.value.slice(0, start) + stamp + ta.value.slice(end);
    ta.focus();
    ta.selectionStart = ta.selectionEnd = start + stamp.length;
    updateQuickRemarkCharCount();
}

async function saveQuickRemark() {
    if (!quickRemarkTargetPerson) {
        notifyToast('Please select a person first', 'error');
        return;
    }
    const textarea = document.getElementById('quickRemarkTextarea');
    const saveBtn = document.getElementById('quickRemarkSaveBtn');
    const newRemark = textarea ? textarea.value.trim() : '';
    const armyNo = (quickRemarkTargetPerson['Army No'] || quickRemarkTargetPerson.ID || '').trim();
    if (!armyNo) {
        notifyToast('Missing Army No for selected person', 'error');
        return;
    }

    if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Saving...'; }

    try {
        const res = await fetch('save_data.php', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'save_remark', army_no: armyNo, remark: newRemark })
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json || json.success !== true) {
            throw new Error((json && json.message) || 'Failed to save remark');
        }

        // Update in-memory data immediately
        quickRemarkTargetPerson.Rmk = newRemark;
        const meta = getRemarksMetaMap();
        if (newRemark === '') {
            delete meta[armyNo];
        } else {
            meta[armyNo] = {
                timestamp: json.timestamp || Date.now(),
                updated_at: json.updated_at || new Date().toISOString()
            };
        }
        if (typeof saveRemarksMeta === 'function') saveRemarksMeta(meta);
        if (typeof DATA_VERSION !== 'undefined') DATA_VERSION++;

        // Refresh cached JSON in localStorage in background so reload stays fresh
        try {
            fetch('database.php?v=' + Date.now(), { cache: 'no-store' })
                .then(r => r.ok ? r.json() : null)
                .then(j => { if (j && j.success && Array.isArray(j.data)) localStorage.setItem('db_json_data', JSON.stringify(j.data)); })
                .catch(() => {});
        } catch (_) {}

        closeQuickRemarkModal();
        renderRemarksCard();
        notifyToast(newRemark ? 'Remark saved!' : 'Remark cleared!', 'success');
    } catch (err) {
        notifyToast(err.message || 'Failed to save remark', 'error');
    } finally {
        if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = 'Save Remark'; }
    }
}

/* ==========================================================================
   DELEGATED EVENT BINDINGS (Bound once — Zero Memory Leaks #24 & #26)
   ========================================================================== */
let dashboardEventsBound = false;

function bindDashboardEventsOnce() {
    if (dashboardEventsBound) return;
    dashboardEventsBound = true;

    // 1. Global Instant Search Bar (#2) + Category Suggestions Dropdown
    const gSearch = document.getElementById('dashboard-global-search');
    const gClear = document.getElementById('dashboard-global-search-clear');
    const gSuggest = document.getElementById('dashboard-search-suggestions');
    let searchDebounce = null;
    let searchSuggestIndex = -1;

    function closeSearchSuggestions() {
        if (gSuggest) {
            gSuggest.style.display = 'none';
            gSuggest.innerHTML = '';
        }
        searchSuggestIndex = -1;
    }

    function getSearchCategorySuggestions(query) {
        const q = String(query || '').trim().toLowerCase();
        if (!q) return [];
        const tokens = q.split(/\s+/).filter(Boolean);
        const idx = getDashboardIndex();
        const results = [];

        Object.keys(LIST_CATEGORY_CONFIG).forEach(catKey => {
            const cfg = LIST_CATEGORY_CONFIG[catKey];
            if (!cfg || !cfg.hasSecondary) return;
            const bucketMap = idx.buckets[catKey];
            if (!bucketMap) return;
            const catLabelLower = (cfg.label || catKey).toLowerCase();

            bucketMap.forEach((arr, rawVal) => {
                if (!arr || arr.length === 0) return;
                const displayVal = (catKey === 'Unit')
                    ? (formatShortPosting(rawVal, idx.commonPostingPrefix) || rawVal)
                    : rawVal;
                const rawLower = String(rawVal).toLowerCase();
                const dispLower = String(displayVal).toLowerCase();
                const extraAlias = (catKey === 'Cook') ? ' ck cooks' : '';
                const combined = `${dispLower} ${rawLower} ${catLabelLower}${extraAlias}`;

                if (!tokens.every(t => combined.includes(t))) return;

                let score = 0;
                if (dispLower === q || rawLower === q) score = 100;
                else if (dispLower.startsWith(q) || rawLower.startsWith(q)) score = 75;
                else if (dispLower.includes(q) || rawLower.includes(q)) score = 50;
                else score = 25;

                results.push({
                    catKey,
                    catLabel: cfg.label || catKey,
                    stateName: cfg.stateName,
                    rawVal,
                    displayVal,
                    count: arr.length,
                    score
                });
            });
        });

        results.sort((a, b) => {
            if (b.score !== a.score) return b.score - a.score;
            if (b.count !== a.count) return b.count - a.count;
            return naturalCompare(a.displayVal, b.displayVal);
        });

        return results.slice(0, 20);
    }

    function renderSearchSuggestions(query) {
        if (!gSuggest) return;
        const matches = getSearchCategorySuggestions(query);
        if (matches.length === 0) {
            closeSearchSuggestions();
            return;
        }
        searchSuggestIndex = -1;
        const html = [
            `<div class="dashboard-search-suggestions-header">Matching Categories</div>`,
            ...matches.map((m, i) => `
                <button type="button" class="dashboard-search-suggestion-item" role="option" data-suggest-idx="${i}" data-cat="${escapeHtml(m.catKey)}" data-val="${escapeHtml(m.rawVal)}">
                    <span class="dashboard-search-suggestion-main">
                        <span class="dashboard-search-suggestion-val">${escapeHtml(m.displayVal)}</span>
                        <span class="dashboard-search-suggestion-cat">${escapeHtml(m.catLabel)}</span>
                    </span>
                    <span class="dashboard-search-suggestion-count">${m.count}</span>
                </button>
            `)
        ].join('');
        gSuggest.innerHTML = html;
        gSuggest.style.display = 'flex';
    }

    function updateSearchSuggestionHighlight() {
        if (!gSuggest) return;
        const items = gSuggest.querySelectorAll('.dashboard-search-suggestion-item');
        items.forEach((el, idx) => {
            el.classList.toggle('is-focused', idx === searchSuggestIndex);
        });
        if (searchSuggestIndex >= 0 && items[searchSuggestIndex]) {
            items[searchSuggestIndex].scrollIntoView({ block: 'nearest' });
        }
    }

    function selectSearchSuggestion(catKey, rawVal) {
        const cfg = LIST_CATEGORY_CONFIG[catKey];
        if (!cfg) return;

        closeSearchSuggestions();
        closeDashboardFilterMenu();

        dashState.globalSearch = '';
        if (gSearch) gSearch.value = '';
        if (gClear) gClear.style.display = 'none';

        dashState.activeAlert = null;
        dashState.activePieFilter = null;
        dashState.unitFilter = null;
        dashState.listCategory = catKey;
        dashState.listValue = rawVal;
        dashState.stateType = cfg.stateName;

        const listSelect = document.getElementById('list-select');
        const stateSelect = document.getElementById('state-select');
        if (listSelect) listSelect.value = catKey;
        if (stateSelect) stateSelect.value = cfg.stateName;

        syncPieActiveState();
        renderAlertStrip();
        syncComboboxInputText();
        renderListPeople();
        handleStateSelectionChange();
        saveDashboardPrefs();
    }

    if (gSuggest) {
        gSuggest.addEventListener('mousedown', (e) => {
            const btn = e.target.closest('.dashboard-search-suggestion-item');
            if (!btn) return;
            e.preventDefault();
            e.stopPropagation();
            selectSearchSuggestion(btn.getAttribute('data-cat'), btn.getAttribute('data-val'));
        });
    }

    if (gSearch) {
        gSearch.addEventListener('input', () => {
            const val = gSearch.value.trim();
            if (gClear) gClear.style.display = val ? 'inline-flex' : 'none';
            closeDashboardFilterMenu();
            renderSearchSuggestions(val);
            clearTimeout(searchDebounce);
            searchDebounce = setTimeout(() => {
                dashState.globalSearch = val;
                if (val) {
                    dashState.activeAlert = null;
                    renderAlertStrip();
                }
                renderListPeople();
            }, 80);
        });
        gSearch.addEventListener('focus', () => {
            const val = gSearch.value.trim();
            if (val) renderSearchSuggestions(val);
        });
        gSearch.addEventListener('keydown', (e) => {
            if (!gSuggest || gSuggest.style.display === 'none') return;
            const items = gSuggest.querySelectorAll('.dashboard-search-suggestion-item');
            if (!items.length) return;
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                searchSuggestIndex = (searchSuggestIndex + 1) % items.length;
                updateSearchSuggestionHighlight();
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                searchSuggestIndex = (searchSuggestIndex <= 0 ? items.length : searchSuggestIndex) - 1;
                updateSearchSuggestionHighlight();
            } else if (e.key === 'Enter' && searchSuggestIndex >= 0 && items[searchSuggestIndex]) {
                e.preventDefault();
                const btn = items[searchSuggestIndex];
                selectSearchSuggestion(btn.getAttribute('data-cat'), btn.getAttribute('data-val'));
            }
        });
    }
    if (gClear) {
        gClear.addEventListener('click', () => {
            if (gSearch) gSearch.value = '';
            gClear.style.display = 'none';
            dashState.globalSearch = '';
            closeSearchSuggestions();
            renderListPeople();
            if (gSearch) gSearch.focus();
        });
    }

    // 2. Inline Search Bar Filter Dropdown (#22)
    const filterBtn = document.getElementById('dashboard-filter-btn');
    const alertStrip = document.getElementById('dashboard-alert-strip');
    if (filterBtn && alertStrip) {
        filterBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const isOpen = alertStrip.style.display !== 'none';
            if (isOpen) {
                closeDashboardFilterMenu();
            } else {
                closeSearchSuggestions();
                renderAlertStrip();
                alertStrip.style.display = 'flex';
                filterBtn.setAttribute('aria-expanded', 'true');
            }
        });
    }
    if (alertStrip) {
        alertStrip.addEventListener('click', (e) => {
            const clearBtn = e.target.closest('[data-alert-clear]');
            if (clearBtn) {
                dashState.activeAlert = null;
                renderAlertStrip();
                renderListPeople();
                closeDashboardFilterMenu();
                return;
            }
            const btn = e.target.closest('[data-alert-key]');
            if (!btn) return;
            const key = btn.getAttribute('data-alert-key');
            dashState.activeAlert = (dashState.activeAlert === key) ? null : key;
            if (dashState.activeAlert) {
                dashState.globalSearch = '';
                if (gSearch) gSearch.value = '';
                if (gClear) gClear.style.display = 'none';
            }
            renderAlertStrip();
            renderListPeople();
            closeDashboardFilterMenu();
        });
    }

    // 3. Top 5 Donut Charts Event Delegation (#3, #12, #26)
    const chartsWrap = document.getElementById('demographics-chart-content');
    if (chartsWrap) {
        const getSliceMeta = (el) => {
            if (!el || !el.classList || !el.classList.contains('dashboard-pie-slice')) return null;
            const chartId = el.getAttribute('data-chart-id');
            const cached = cachedPieDataById.get(chartId);
            if (!cached || !cached.chartData) return null;
            return {
                def: cached.def,
                chartData: cached.chartData,
                category: el.getAttribute('data-category') || '',
                rawValue: el.getAttribute('data-raw-value') || ''
            };
        };

        chartsWrap.addEventListener('mouseover', (e) => {
            const info = getSliceMeta(e.target);
            if (info) showPieTooltip(e, info.def.title, info.chartData, info.category);
        });
        chartsWrap.addEventListener('mousemove', (e) => {
            const info = getSliceMeta(e.target);
            if (info) positionPieTooltip(e, getOrCreatePieTooltip());
        });
        chartsWrap.addEventListener('mouseout', (e) => {
            if (e.target && e.target.classList && e.target.classList.contains('dashboard-pie-slice')) {
                if (e.relatedTarget && e.relatedTarget.classList && e.relatedTarget.classList.contains('dashboard-pie-slice')) return;
                hidePieTooltip();
            }
        });
        chartsWrap.addEventListener('click', (e) => {
            const info = getSliceMeta(e.target);
            if (!info) return;
            e.stopPropagation();
            handlePieSliceClick(info.def.fieldKey, info.category, info.rawValue);
        });
        chartsWrap.addEventListener('touchstart', (e) => {
            const info = getSliceMeta(e.target);
            if (info) showPieTooltip(e, info.def.title, info.chartData, info.category);
        }, { passive: true });
        chartsWrap.addEventListener('touchend', () => {
            setTimeout(hidePieTooltip, 1200);
        }, { passive: true });
    }

    // 4. LIST Category Dropdown + Searchable Combobox (#5, #25)
    const listSelect = document.getElementById('list-select');
    if (listSelect) {
        listSelect.addEventListener('change', () => handleListSelectionChangeRight(true));
    }

    const comboInput = document.getElementById('list-value-input');
    const comboToggle = document.getElementById('list-value-toggle');
    const comboMenu = document.getElementById('list-value-menu');

    if (comboInput) {
        comboInput.addEventListener('focus', () => {
            comboInput.select();
            openComboboxMenu('');
        });
        comboInput.addEventListener('input', () => {
            openComboboxMenu(comboInput.value);
        });
        comboInput.addEventListener('keydown', (e) => {
            if (!comboMenu) return;
            const options = Array.from(comboMenu.querySelectorAll('.dashboard-combobox-option'));
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (!dashState.comboboxOpen) openComboboxMenu('');
                else {
                    dashState.comboboxHighlightIdx = Math.min(options.length - 1, dashState.comboboxHighlightIdx + 1);
                    options.forEach((el, idx) => el.classList.toggle('is-highlighted', idx === dashState.comboboxHighlightIdx));
                    if (options[dashState.comboboxHighlightIdx]) options[dashState.comboboxHighlightIdx].scrollIntoView({ block: 'nearest' });
                }
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                dashState.comboboxHighlightIdx = Math.max(0, dashState.comboboxHighlightIdx - 1);
                options.forEach((el, idx) => el.classList.toggle('is-highlighted', idx === dashState.comboboxHighlightIdx));
                if (options[dashState.comboboxHighlightIdx]) options[dashState.comboboxHighlightIdx].scrollIntoView({ block: 'nearest' });
            } else if (e.key === 'Enter') {
                e.preventDefault();
                const picked = options[dashState.comboboxHighlightIdx >= 0 ? dashState.comboboxHighlightIdx : 0];
                if (picked) {
                    dashState.listValue = picked.getAttribute('data-opt-value') || '';
                    dashState.activeAlert = null;
                    dashState.activePieFilter = null;
                    if (dashState.listCategory === 'Unit') {
                        dashState.unitFilter = { posting: dashState.listValue, label: picked.getAttribute('data-opt-label') || dashState.listValue, includeDescendants: false, fromUnitCategory: true };
                    }
                    closeComboboxMenu();
                    renderListPeople();
                    if (STATE_TO_LIST_CATEGORY[dashState.stateType] === dashState.listCategory) handleStateSelectionChange();
                    saveDashboardPrefs();
                }
            } else if (e.key === 'Escape') {
                closeComboboxMenu();
                comboInput.blur();
            }
        });
    }

    if (comboToggle) {
        comboToggle.addEventListener('click', (e) => {
            e.stopPropagation();
            if (dashState.comboboxOpen) closeComboboxMenu();
            else {
                if (comboInput) comboInput.focus();
                openComboboxMenu('');
            }
        });
    }

    if (comboMenu) {
        comboMenu.addEventListener('mousedown', (e) => {
            const opt = e.target.closest('.dashboard-combobox-option');
            if (!opt) return;
            e.preventDefault();
            dashState.listValue = opt.getAttribute('data-opt-value') || '';
            dashState.activeAlert = null;
            dashState.activePieFilter = null;
            if (dashState.listCategory === 'Unit') {
                dashState.unitFilter = { posting: dashState.listValue, label: opt.getAttribute('data-opt-label') || dashState.listValue, includeDescendants: false, fromUnitCategory: true };
            }
            closeComboboxMenu();
            syncPieActiveState();
            renderAlertStrip();
            renderListPeople();
            if (STATE_TO_LIST_CATEGORY[dashState.stateType] === dashState.listCategory) handleStateSelectionChange();
            saveDashboardPrefs();
        });
    }

    // 5. Active Filter Chips Removal Delegation (#12, #19)
    const activeChips = document.getElementById('list-active-filters');
    if (activeChips) {
        activeChips.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-clear-chip]');
            if (!btn) return;
            const kind = btn.getAttribute('data-clear-chip');
            if (kind === 'search') {
                dashState.globalSearch = '';
                if (gSearch) gSearch.value = '';
                if (gClear) gClear.style.display = 'none';
            } else if (kind === 'alert') {
                dashState.activeAlert = null;
                renderAlertStrip();
            } else if (kind === 'unit') {
                dashState.unitFilter = null;
                if (dashState.stateType === 'Parade State') renderParadeState('list-box-content');
            } else if (kind === 'pie') {
                dashState.activePieFilter = null;
                syncPieActiveState();
            }
            renderListPeople();
        });
    }

    // 6. LIST Header Action Buttons (#10, #20)
    const btnListCopy = document.getElementById('btn-list-copy');
    const btnListOpenData = document.getElementById('btn-list-open-data');
    if (btnListCopy) btnListCopy.addEventListener('click', copyCurrentListToClipboard);
    if (btnListOpenData) btnListOpenData.addEventListener('click', openCurrentListInDataTable);

    // 7. STATE Dropdown, Header Controls, and 1-Click Row Cross-Filtering (#1, #4, #18, #19, #20)
    const stateSelect = document.getElementById('state-select');
    if (stateSelect) {
        stateSelect.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
        stateSelect.addEventListener('change', handleStateSelectionChange);
    }

    const btnStateExpand = document.getElementById('btn-state-expand-toggle');
    if (btnStateExpand) {
        btnStateExpand.addEventListener('click', () => {
            const idx = getDashboardIndex();
            if (paradeStateCollapsed.size > 0) {
                paradeStateCollapsed.clear();
            } else {
                idx.paradeTree.items.forEach(item => {
                    if (item.subIndices.length > 0 && item.level >= 1) {
                        paradeStateCollapsed.add(item.posting);
                    }
                });
            }
            renderParadeState('list-box-content');
        });
    }

    const btnStateSort = document.getElementById('btn-state-sort-toggle');
    if (btnStateSort) {
        btnStateSort.addEventListener('click', () => {
            dashState.stateSortMode = dashState.stateSortMode === 'count' ? 'alpha' : 'count';
            saveDashboardPrefs();
            handleStateSelectionChange();
        });
    }

    const btnStateCopy = document.getElementById('btn-state-copy');
    if (btnStateCopy) btnStateCopy.addEventListener('click', copyCurrentStateToClipboard);

    const stateContent = document.getElementById('list-box-content');
    if (stateContent) {
        stateContent.addEventListener('click', (e) => {
            // Check collapse toggle button first
            const toggleBtn = e.target.closest('[data-toggle-posting]');
            if (toggleBtn) {
                e.stopPropagation();
                toggleParadeStateCollapse(toggleBtn.getAttribute('data-toggle-posting'));
                return;
            }

            const row = e.target.closest('li.state-row-clickable');
            if (!row) return;

            const stateType = row.getAttribute('data-state-type');
            if (stateType === 'Parade State') {
                const posting = row.getAttribute('data-posting');
                const label = row.getAttribute('data-label') || posting;
                const isCollapsed = row.getAttribute('data-collapsed') === '1';

                // Clicking the already-selected unit toggles it off
                if (dashState.unitFilter && dashState.unitFilter.posting === posting) {
                    dashState.unitFilter = null;
                    if (dashState.listCategory === 'Unit') {
                        dashState.listCategory = 'All';
                        dashState.listValue = '';
                        if (listSelect) listSelect.value = 'All';
                        syncComboboxInputText();
                    }
                } else {
                    const idx = getDashboardIndex();
                    const treeItem = idx.paradeTree.items.find(it => it.posting === posting);
                    const postingsSet = (isCollapsed && treeItem) ? treeItem.descendantPostings : new Set([posting]);
                    dashState.unitFilter = {
                        posting,
                        label,
                        includeDescendants: isCollapsed,
                        postingsSet,
                        fromUnitCategory: false
                    };
                    // If LIST is currently showing All or Unit, switch cleanly to Unit view; otherwise compound-filter!
                    if (dashState.listCategory === 'All' || dashState.listCategory === 'Unit') {
                        dashState.listCategory = 'Unit';
                        dashState.listValue = posting;
                        dashState.unitFilter.fromUnitCategory = true;
                        if (listSelect) listSelect.value = 'Unit';
                        syncComboboxInputText();
                    }
                }
                renderParadeState('list-box-content');
                renderListPeople();
                saveDashboardPrefs();
                return;
            }

            // Non-Parade State row -> 1-click drill-down into LIST
            const cat = row.getAttribute('data-state-category');
            const val = row.getAttribute('data-state-value');
            if (cat && val != null) {
                dashState.globalSearch = '';
                if (gSearch) gSearch.value = '';
                if (gClear) gClear.style.display = 'none';
                dashState.activeAlert = null;
                dashState.activePieFilter = null;
                dashState.listCategory = cat;
                dashState.listValue = val;
                if (listSelect) listSelect.value = cat;
                syncPieActiveState();
                renderAlertStrip();
                syncComboboxInputText();
                renderListPeople();
                handleStateSelectionChange();
                saveDashboardPrefs();
            }
        });
    }

    // 8. LIST & REMARKS Delegated Click / Hover Handlers (#8, #9, #15, #23, #26)
    const listArea = document.getElementById('list-content-area');
    if (listArea) {
        listArea.addEventListener('click', (e) => {
            if (e.target.closest('[data-stop-nav="1"]')) return;

            const copyBtn = e.target.closest('[data-copy-army]');
            if (copyBtn) {
                e.preventDefault();
                e.stopPropagation();
                const army = copyBtn.getAttribute('data-copy-army');
                copyTextToClipboard(army, `Copied ${army}`);
                return;
            }

            const link = e.target.closest('.person-name-clickable');
            if (link) {
                if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
                e.preventDefault();
                e.stopPropagation();
                navigateToProfileById(link.getAttribute('data-id'));
            }
        });

        listArea.addEventListener('mouseover', (e) => {
            const link = e.target.closest('.person-name-clickable');
            if (!link || (window.matchMedia && window.matchMedia('(hover: none)').matches)) return;
            const person = findPersonById(link.getAttribute('data-id'));
            if (!person) return;
            if (userTooltipHideTimer) { clearTimeout(userTooltipHideTimer); userTooltipHideTimer = null; }
            if (userTooltipTimer) clearTimeout(userTooltipTimer);
            userTooltipTimer = setTimeout(() => showUserTooltip(person, link), 260);
        });

        listArea.addEventListener('mouseout', (e) => {
            const link = e.target.closest('.person-name-clickable');
            if (!link) return;
            if (userTooltipTimer) { clearTimeout(userTooltipTimer); userTooltipTimer = null; }
            hideUserTooltip(180);
        });
    }

    // 9. REMARKS Search, Time Chips, Add/Edit, Expand, and Card Click Delegation
    const rmkSearch = document.getElementById('remarks-search-input');
    let rmkDebounce = null;
    if (rmkSearch) {
        rmkSearch.addEventListener('input', () => {
            clearTimeout(rmkDebounce);
            rmkDebounce = setTimeout(() => {
                dashState.remarksSearch = rmkSearch.value;
                renderRemarksCard();
            }, 80);
        });
    }

    document.querySelectorAll('.remarks-time-chip').forEach(chip => {
        chip.addEventListener('click', () => {
            const range = chip.getAttribute('data-range') || 'all';
            dashState.remarksTimeRange = range;
            document.querySelectorAll('.remarks-time-chip').forEach(c => c.classList.toggle('is-active', c === chip));
            saveDashboardPrefs();
            renderRemarksCard();
        });
    });

    const btnAddRemark = document.getElementById('btn-remark-add');
    if (btnAddRemark) {
        btnAddRemark.addEventListener('click', () => openQuickRemarkModal(null));
    }

    const rmkContent = document.getElementById('remarks-box-content');
    if (rmkContent) {
        rmkContent.addEventListener('click', (e) => {
            // Show more / less toggle (#15)
            const expBtn = e.target.closest('[data-expand-remark]');
            if (expBtn) {
                e.stopPropagation();
                const card = expBtn.closest('.remark-card');
                const txt = card ? card.querySelector('.remark-text') : null;
                if (txt) {
                    const clamped = txt.classList.toggle('is-clamped');
                    expBtn.textContent = clamped ? 'Show more' : 'Show less';
                }
                return;
            }

            // Name / avatar click -> open profile
            const link = e.target.closest('.person-name-clickable, .person-avatar-clickable');
            if (link) {
                if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
                e.preventDefault();
                e.stopPropagation();
                navigateToProfileById(link.getAttribute('data-id'));
                return;
            }

            // Clicking the actual remark text section -> open direct Edit/Update Remark modal
            const rmkText = e.target.closest('.remark-text');
            if (rmkText) {
                e.stopPropagation();
                const card = rmkText.closest('.remark-card');
                const person = card ? findPersonById(card.getAttribute('data-id')) : null;
                if (person) openQuickRemarkModal(person);
            }
        });

        rmkContent.addEventListener('mouseover', (e) => {
            const link = e.target.closest('.person-name-clickable');
            if (!link || (window.matchMedia && window.matchMedia('(hover: none)').matches)) return;
            const person = findPersonById(link.getAttribute('data-id'));
            if (!person) return;
            if (userTooltipHideTimer) { clearTimeout(userTooltipHideTimer); userTooltipHideTimer = null; }
            if (userTooltipTimer) clearTimeout(userTooltipTimer);
            userTooltipTimer = setTimeout(() => showUserTooltip(person, link), 260);
        });

        rmkContent.addEventListener('mouseout', (e) => {
            const link = e.target.closest('.person-name-clickable');
            if (!link) return;
            if (userTooltipTimer) { clearTimeout(userTooltipTimer); userTooltipTimer = null; }
            hideUserTooltip(180);
        });
    }

    // 10. Quick Remark Modal Controls (Split Workspace + Mobile Flow)
    const qrModal = document.getElementById('quickRemarkModal');
    const qrPanel = document.getElementById('quickRemarkPanel');
    const qrClose = document.getElementById('quickRemarkCloseBtn');
    const qrCancel = document.getElementById('quickRemarkCancelBtn');
    const qrSave = document.getElementById('quickRemarkSaveBtn');
    const qrSearch = document.getElementById('quickRemarkPersonSearch');
    const qrList = document.getElementById('quickRemarkPersonList');
    const qrBanner = document.getElementById('quickRemarkSelectedBanner');
    const qrTextarea = document.getElementById('quickRemarkTextarea');
    const qrInsertDate = document.getElementById('quickRemarkInsertDateBtn');
    const qrClearText = document.getElementById('quickRemarkClearTextBtn');

    if (qrClose) qrClose.addEventListener('click', closeQuickRemarkModal);
    if (qrCancel) qrCancel.addEventListener('click', closeQuickRemarkModal);
    if (qrSave) qrSave.addEventListener('click', saveQuickRemark);
    if (qrInsertDate) qrInsertDate.addEventListener('click', insertTodayDateInQuickRemark);
    if (qrClearText) {
        qrClearText.addEventListener('click', () => {
            if (qrTextarea && !qrTextarea.disabled) {
                qrTextarea.value = '';
                qrTextarea.focus();
                updateQuickRemarkCharCount();
            }
        });
    }
    if (qrTextarea) {
        qrTextarea.addEventListener('input', updateQuickRemarkCharCount);
        qrTextarea.addEventListener('keydown', (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                saveQuickRemark();
            }
        });
    }
    if (qrModal) {
        qrModal.addEventListener('click', (e) => {
            if (e.target === qrModal) closeQuickRemarkModal();
        });
    }
    let qrSearchTimer = null;
    if (qrSearch) {
        qrSearch.addEventListener('input', () => {
            clearTimeout(qrSearchTimer);
            qrSearchTimer = setTimeout(() => renderQuickRemarkPersonList(qrSearch.value), 60);
        });
    }
    document.querySelectorAll('.qr-filter-chip').forEach(chip => {
        chip.addEventListener('click', () => {
            quickRemarkFilterMode = chip.getAttribute('data-qr-filter') || 'all';
            document.querySelectorAll('.qr-filter-chip').forEach(c => c.classList.toggle('is-active', c === chip));
            renderQuickRemarkPersonList(qrSearch ? qrSearch.value : '');
        });
    });
    if (qrList) {
        qrList.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-qr-pick-id]');
            if (!btn) return;
            const person = findPersonById(btn.getAttribute('data-qr-pick-id'));
            if (person) selectQuickRemarkPerson(person, true);
        });
    }
    if (qrBanner) {
        qrBanner.addEventListener('click', (e) => {
            if (e.target.closest('#quickRemarkChangePersonBtn') && qrPanel) {
                qrPanel.classList.add('mobile-picking');
                if (qrSearch) setTimeout(() => qrSearch.focus(), 40);
            }
        });
    }

    // 11. Mobile Preview Bottom Sheet Controls
    const sheet = document.getElementById('dashboardMobileSheet');
    if (sheet) {
        sheet.addEventListener('click', (e) => {
            if (e.target === sheet || e.target.closest('[data-sheet-close]')) {
                closeMobilePreviewSheet();
            }
        });
    }

    // 12. Global Document Click / Touch / Keyboard Shortcuts ('/' to search, 'Esc' to close)
    document.addEventListener('mousedown', (e) => {
        if (dashState.comboboxOpen && !e.target.closest('#list-combobox-wrap')) {
            closeComboboxMenu();
        }
        if (!e.target.closest('#dashboard-global-search-wrap')) {
            closeDashboardFilterMenu();
            closeSearchSuggestions();
        }
    });

    document.addEventListener('touchstart', (e) => {
        if (!e.target.closest('.dashboard-pie-slice')) hidePieTooltip();
    }, { passive: true });

    document.addEventListener('keydown', (e) => {
        const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
        const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select' || (e.target && e.target.isContentEditable);

        if (e.key === '/' && !isTyping) {
            if (gSearch) {
                e.preventDefault();
                gSearch.focus();
                gSearch.select();
            }
        } else if (e.key === 'Escape') {
            if (qrModal && qrModal.style.display !== 'none') {
                closeQuickRemarkModal();
            } else if (sheet && sheet.style.display !== 'none') {
                closeMobilePreviewSheet();
            } else if (dashState.comboboxOpen) {
                closeComboboxMenu();
            } else if (dashState.globalSearch) {
                dashState.globalSearch = '';
                if (gSearch) { gSearch.value = ''; gSearch.blur(); }
                if (gClear) gClear.style.display = 'none';
                renderListPeople();
            }
            hidePieTooltip();
            hideUserTooltip(0);
            closeDashboardFilterMenu();
            closeSearchSuggestions();
        }
    });
}

/* ==========================================================================
   TABLET LAYOUT OBSERVER & DEBOUNCED RESIZE (#29)
   ========================================================================== */
function updateTabRemarksPosition() {
    const container = document.querySelector('.dashboard-container');
    if (!container) return;

    const isTabView = window.matchMedia('(min-width: 769px) and (max-width: 1024px)').matches;
    if (!isTabView) {
        container.classList.remove('remarks-under-list', 'remarks-under-state');
        return;
    }

    const listBox = document.querySelector('.list-box') || document.querySelector('.list-box-container');
    const stateBox = document.querySelector('.state-box') || document.querySelector('.state-box-container');
    if (!listBox || !stateBox) return;

    const listBottom = listBox.getBoundingClientRect().bottom;
    const stateBottom = stateBox.getBoundingClientRect().bottom;
    if (listBottom > stateBottom) {
        container.classList.remove('remarks-under-list');
        container.classList.add('remarks-under-state');
    } else {
        container.classList.remove('remarks-under-state');
        container.classList.add('remarks-under-list');
    }
}

let resizeTimer = null;
function scheduleResizeUpdate() {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
        updateTabRemarksPosition();
    }, 150);
}

/* ==========================================================================
   SINGLE-PASS BOOT & DATA-READY COORDINATION (#29)
   ========================================================================== */
let lastFullRenderSig = '';
let remarksSynced = false;

function renderFullDashboard(force = false) {
    if (!document.getElementById('dashboardWrap')) return;
    const people = getSafeVisibleData();
    const ver = (typeof DATA_VERSION !== 'undefined') ? DATA_VERSION : 0;
    const authFlag = window.AUTH_READY ? '1' : '0';
    const sig = `${ver}|${people.length}|${authFlag}`;

    if (!force && sig === lastFullRenderSig && people.length > 0) {
        return;
    }
    lastFullRenderSig = sig;

    getDashboardIndex(true);
    renderAlertStrip();
    renderDashboardCharts();
    handleStateSelectionChange();
    handleListSelectionChangeRight(true);
    renderRemarksCard();
    updateTabRemarksPosition();
}

function initDashboardPage() {
    if (!document.getElementById('dashboardWrap')) return;

    loadDashboardPrefs();
    bindDashboardEventsOnce();

    // Sync restored UI dropdowns & time chips
    const stateSelect = document.getElementById('state-select');
    const listSelect = document.getElementById('list-select');
    if (stateSelect) stateSelect.value = dashState.stateType;
    if (listSelect) listSelect.value = dashState.listCategory;
    document.querySelectorAll('.remarks-time-chip').forEach(c => {
        c.classList.toggle('is-active', c.getAttribute('data-range') === dashState.remarksTimeRange);
    });

    // If data is already hydrated synchronously from cache, render once immediately;
    // otherwise wait cleanly for appDataReady event (zero 100ms polling storm).
    const people = getSafeVisibleData();
    if (people.length > 0 || window.APP_DATA_READY) {
        renderFullDashboard(true);
    } else {
        renderDashboardCharts(); // Shows subtle "Loading data..." placeholder
    }

    if (!remarksSynced) {
        remarksSynced = true;
        syncServerRemarksMeta();
    }

    // Observe tablet card heights
    if (window.ResizeObserver) {
        const listBox = document.querySelector('.list-box');
        const stateBox = document.querySelector('.state-box');
        const ro = new ResizeObserver(scheduleResizeUpdate);
        if (listBox) ro.observe(listBox);
        if (stateBox) ro.observe(stateBox);
    }
    window.addEventListener('resize', scheduleResizeUpdate, { passive: true });
}

document.addEventListener('appDataReady', () => {
    renderFullDashboard(true);
});

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initDashboardPage);
} else {
    initDashboardPage();
}
