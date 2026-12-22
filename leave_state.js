(function () {
  'use strict';

  const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DAYS_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  const state = {
    date: toIsoLocal(new Date()),
    today: toIsoLocal(new Date()),
    tableMode: 'rank', // 'rank' | 'group'
    filterLeaveType: '', // '' or bucket name
    filterRank: '', // '' or base_rank / group id
    filterRankLabel: '',
    search: '',
    showAllView: false,
    page: 1,
    pageSize: 20,
    senFilterMode: 'all', // 'all' | 'rank' | 'group'
    senFilterValue: '',
    senSearch: '',
    senShowAll: false,
    senPage: 1,
    data: null,
    loading: false,
    error: ''
  };

  function pad2(n) { return String(n).padStart(2, '0'); }
  function toIsoLocal(d) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }
  function parseIso(str) {
    const m = String(str || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return new Date();
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }
  function shiftDate(iso, days) {
    const d = parseIso(iso);
    d.setDate(d.getDate() + days);
    return toIsoLocal(d);
  }
  function formatReadableDate(iso) {
    const d = parseIso(iso);
    return `${DAYS_FULL[d.getDay()]}, ${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;
  }
  function formatShortDate(iso) {
    const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return iso || '';
    return `${m[3]}/${m[2]}/${m[1]}`;
  }
  function formatDateRange(startIso, endIso) {
    if (!startIso) return '';
    if (!endIso || endIso === startIso) return formatShortDate(startIso);
    return `${formatShortDate(startIso)} – ${formatShortDate(endIso)}`;
  }
  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
  function resolvePhoto(photo) {
    const p = String(photo || '').trim();
    if (!p) return 'images/default.png';
    return p;
  }

  function getActiveColumns(data) {
    const cols = Array.isArray(data && data.leave_types)
      ? data.leave_types.slice()
      : ['P Lve', 'C Lve', 'Weekend', 'R Lve', 'Joining Lve'];
    if (data && data.has_other) cols.push('Other');
    return cols;
  }

  function getColor(bucket, data) {
    const colors = (data && data.leave_colors) || {};
    return colors[bucket] || '#2e9b6b';
  }

  function numCell(val, extraClass) {
    const n = Number(val) || 0;
    const cls = ['num', extraClass || ''].filter(Boolean).join(' ');
    if (n === 0) return `<td class="${cls}"></td>`;
    return `<td class="${cls}">${n}</td>`;
  }

  function formatDaysLeft(item) {
    const total = Number(item.total_days) || 1;
    const left = Number(item.days_left) || 1;
    const durLabel = total === 1 ? '1 day' : `${total} days`;
    if (left <= 1) return `${durLabel} · Last day`;
    return `${durLabel} · ${left}d left`;
  }

  function getFilteredPersonnel() {
    if (!state.data || !Array.isArray(state.data.on_leave)) return [];
    const q = state.search.trim().toLowerCase();
    const filtered = state.data.on_leave.filter(item => {
      if (state.filterLeaveType && item.leave_bucket !== state.filterLeaveType) return false;
      if (state.filterRank) {
        if (state.tableMode === 'group') {
          if (item.rank_group !== state.filterRank) return false;
        } else {
          if (item.base_rank !== state.filterRank) return false;
        }
      }
      if (q) {
        const hay = `${item.name} ${item.rank} ${item.army_no} ${item.leave_type} ${item.title} ${item.posting} ${item.appt}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    // Sort latest entries first
    filtered.sort((a, b) => {
      const sa = String(a.start_date || '');
      const sb = String(b.start_date || '');
      if (sb !== sa) return sb.localeCompare(sa);
      if ((a.rank_order || 99) !== (b.rank_order || 99)) return (a.rank_order || 99) - (b.rank_order || 99);
      return String(a.name || '').localeCompare(String(b.name || ''));
    });
    return filtered;
  }

  function renderHeader() {
    const isToday = state.date === state.today;
    const sub = isToday
      ? `Today · ${formatReadableDate(state.date)}`
      : formatReadableDate(state.date);
    return `
      <div class="ls-header">
        <div class="ls-title-group">
          <h1 class="ls-title">Leave State</h1>
          <p class="ls-subtitle">${esc(sub)}</p>
        </div>
        <div class="ls-date-controls">
          <button type="button" class="ls-btn ls-btn-icon" id="lsPrevDay" title="Previous day" aria-label="Previous day">&#8249;</button>
          <input type="date" class="ls-date-input" id="lsDateInput" value="${esc(state.date)}" aria-label="Select date" />
          <button type="button" class="ls-btn ls-btn-icon" id="lsNextDay" title="Next day" aria-label="Next day">&#8250;</button>
          <button type="button" class="ls-btn ls-btn-icon" id="lsRefreshBtn" title="Refresh" aria-label="Refresh">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="width:14px;height:14px;flex-shrink:0;">
              <polyline points="23 4 23 10 17 10"></polyline>
              <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path>
            </svg>
          </button>
        </div>
      </div>
    `;
  }

  function renderSummary(data) {
    const s = data.summary || { total: 0, present: 0, absent: 0, by_leave_type: {} };
    return `
      <div class="ls-summary-grid">
        <div class="ls-kpi">
          <span class="ls-kpi-label">Total Strength</span>
          <span class="ls-kpi-value">${Number(s.total) || 0}</span>
        </div>
        <div class="ls-kpi ls-kpi-present">
          <span class="ls-kpi-label">Present</span>
          <span class="ls-kpi-value">${Number(s.present) || 0}</span>
        </div>
        <div class="ls-kpi ls-kpi-absent">
          <span class="ls-kpi-label">On Leave</span>
          <span class="ls-kpi-value">${Number(s.absent) || 0}</span>
        </div>
      </div>
    `;
  }

  function renderRankTable(data) {
    const cols = getActiveColumns(data);
    const isGroup = state.tableMode === 'group';
    const rows = isGroup ? (data.rank_groups || []) : (data.rank_rows || []);
    const s = data.summary || { total: 0, present: 0, absent: 0, by_leave_type: {} };

    const headCols = cols.map(lt => `<th class="num ls-col-leave">${esc(lt)}</th>`).join('');
    const bodyRows = rows.length === 0
      ? `<tr><td colspan="${4 + cols.length}" class="ls-empty">No personnel found within your access scope.</td></tr>`
      : rows.map(r => {
          const key = isGroup ? r.id : r.rank;
          const groupLabels = { officers: 'Officer', jco: 'JCO', or: 'OR' };
          const label = isGroup ? (groupLabels[r.id] || r.label) : r.rank;
          const isActive = state.filterRank === key ? 'active' : '';
          const leaveCells = cols.map(lt => numCell(r.by_leave_type && r.by_leave_type[lt], 'ls-col-leave')).join('');
          return `
            <tr class="ls-rank-row ${isActive}" data-rank-key="${esc(key)}" data-rank-label="${esc(label)}" title="Click to filter list by ${esc(label)}">
              <td><strong>${esc(label)}</strong></td>
              ${numCell(r.total)}
              ${numCell(r.present, 'ls-num-present')}
              ${numCell(r.absent, 'ls-num-absent')}
              ${leaveCells}
            </tr>
          `;
        }).join('');

    const footLeaveCells = cols.map(lt => numCell(s.by_leave_type && s.by_leave_type[lt], 'ls-col-leave')).join('');

    return `
      <div class="ls-card">
        <div class="ls-card-header">
          <div class="ls-card-title-wrap">
            <h2 class="ls-card-title">Rank-wise State</h2>
            <span class="ls-hint">Click a row to filter below</span>
          </div>
          <div class="ls-segmented" role="tablist" aria-label="Grouping mode">
            <button type="button" class="ls-seg-btn ${!isGroup ? 'active' : ''}" data-table-mode="rank">By Rank</button>
            <button type="button" class="ls-seg-btn ${isGroup ? 'active' : ''}" data-table-mode="group">By Group</button>
          </div>
        </div>
        <div class="ls-table-wrap">
          <table class="ls-table ls-rank-table">
            <thead>
              <tr>
                <th>${isGroup ? 'Group' : 'Rank'}</th>
                <th class="num">Total</th>
                <th class="num">Present</th>
                <th class="num">Absent</th>
                ${headCols}
              </tr>
            </thead>
            <tbody>
              ${bodyRows}
            </tbody>
            <tfoot>
              <tr>
                <td>Total</td>
                <td class="num">${Number(s.total) || 0}</td>
                <td class="num ls-num-present">${Number(s.present) || 0}</td>
                <td class="num ls-num-absent">${Number(s.absent) || 0}</td>
                ${footLeaveCells}
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    `;
  }

  function renderMobileAbsentSummary(data) {
    const cols = getActiveColumns(data);
    const groups = Array.isArray(data.rank_groups) ? data.rank_groups : [];
    const byId = {};
    groups.forEach(g => { byId[g.id] = g; });
    const off = byId.officers || { absent: 0, by_leave_type: {} };
    const jco = byId.jco || { absent: 0, by_leave_type: {} };
    const or = byId.or || { absent: 0, by_leave_type: {} };
    const s = data.summary || { absent: 0, by_leave_type: {} };

    const bodyRows = cols.map(lt => {
      const offC = (off.by_leave_type && Number(off.by_leave_type[lt])) || 0;
      const jcoC = (jco.by_leave_type && Number(jco.by_leave_type[lt])) || 0;
      const orC = (or.by_leave_type && Number(or.by_leave_type[lt])) || 0;
      const totC = (s.by_leave_type && Number(s.by_leave_type[lt])) || (offC + jcoC + orC);
      return `
        <tr>
          <td><strong>${esc(lt)}</strong></td>
          ${numCell(offC)}
          ${numCell(jcoC)}
          ${numCell(orC)}
          ${numCell(totC, 'ls-num-absent')}
        </tr>
      `;
    }).join('');

    return `
      <div class="ls-card ls-mobile-absent-summary">
        <div class="ls-card-header">
          <div class="ls-card-title-wrap">
            <h2 class="ls-card-title">Absent Summary</h2>
          </div>
        </div>
        <div class="ls-table-wrap">
          <table class="ls-table ls-absent-summary-table">
            <thead>
              <tr>
                <th>Type</th>
                <th class="num">Officer</th>
                <th class="num">JCO</th>
                <th class="num">OR</th>
                <th class="num">Total</th>
              </tr>
            </thead>
            <tbody>
              ${bodyRows}
            </tbody>
            <tfoot>
              <tr>
                <td>Total</td>
                ${numCell(off.absent)}
                ${numCell(jco.absent)}
                ${numCell(or.absent)}
                ${numCell(s.absent, 'ls-num-absent')}
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    `;
  }

  function renderPersonnelTable(data) {
    const list = getFilteredPersonnel();
    const totalFiltered = list.length;
    const totalOnLeave = Array.isArray(data.on_leave) ? data.on_leave.length : 0;

    let displayList = list;
    let footerHtml = '';

    if (state.showAllView) {
      const totalPages = Math.max(1, Math.ceil(totalFiltered / state.pageSize));
      if (state.page > totalPages) state.page = totalPages;
      if (state.page < 1) state.page = 1;
      const startIdx = (state.page - 1) * state.pageSize;
      const endIdx = Math.min(startIdx + state.pageSize, totalFiltered);
      displayList = list.slice(startIdx, endIdx);

      if (totalFiltered > 0) {
        const pageBtns = [];
        for (let p = 1; p <= totalPages; p++) {
          if (totalPages > 7 && p > 2 && p < totalPages - 1 && Math.abs(p - state.page) > 1) {
            if (pageBtns[pageBtns.length - 1] !== '...') pageBtns.push('...');
            continue;
          }
          pageBtns.push(p);
        }
        const pagesMarkup = pageBtns.map(p => {
          if (p === '...') return `<span class="ls-page-ellipsis">&hellip;</span>`;
          return `<button type="button" class="ls-page-btn ${p === state.page ? 'active' : ''}" data-page="${p}">${p}</button>`;
        }).join('');

        footerHtml = `
          <div class="ls-card-footer ls-pagination-bar">
            <span class="ls-page-info">Showing ${startIdx + 1}–${endIdx} of ${totalFiltered}</span>
            <div class="ls-page-controls">
              <button type="button" class="ls-page-btn" data-page="${state.page - 1}" ${state.page <= 1 ? 'disabled' : ''}>&#8249; Prev</button>
              ${pagesMarkup}
              <button type="button" class="ls-page-btn" data-page="${state.page + 1}" ${state.page >= totalPages ? 'disabled' : ''}>Next &#8250;</button>
            </div>
          </div>
        `;
      }
    } else {
      if (totalFiltered > 10) {
        displayList = list.slice(0, 10);
        footerHtml = `
          <div class="ls-card-footer ls-show-all-bar">
            <button type="button" class="ls-btn ls-show-all-btn" id="lsShowAllBtn">Show all (${totalFiltered})</button>
          </div>
        `;
      }
    }

    const chips = [];
    if (state.filterLeaveType) {
      chips.push(`
        <span class="ls-filter-chip">
          ${esc(state.filterLeaveType)}
          <button type="button" id="lsClearLeaveFilter" title="Clear leave filter">&times;</button>
        </span>
      `);
    }
    if (state.filterRank) {
      chips.push(`
        <span class="ls-filter-chip">
          ${esc(state.filterRankLabel || state.filterRank)}
          <button type="button" id="lsClearRankFilter" title="Clear rank filter">&times;</button>
        </span>
      `);
    }

    let content = '';
    if (displayList.length === 0) {
      let msg;
      if (totalOnLeave === 0) {
        const verb = state.date < state.today ? 'were' : (state.date > state.today ? 'will be' : 'are');
        msg = `No personnel ${verb} on leave on ${formatShortDate(state.date)}.`;
      } else {
        msg = 'No personnel match the active filters.';
      }
      content = `<div class="ls-empty">${esc(msg)}</div>`;
    } else {
      const rows = displayList.map(item => {
        const profileUrl = `profile.html?id=${encodeURIComponent(item.army_no)}`;
        const calUrl = `calendar.html?mode=profile&id=${encodeURIComponent(item.army_no)}`;
        const color = item.color || getColor(item.leave_bucket, data);
        const subText = [item.army_no, item.appt].filter(Boolean).join(' · ');
        const titleDiff = item.title && item.title.toLowerCase() !== String(item.leave_type || '').toLowerCase();
        return `
          <tr>
            <td>
              <div class="ls-person-cell">
                <img class="ls-avatar" src="${esc(resolvePhoto(item.photo))}" alt="" onerror="this.src='images/default.png'" />
                <div class="ls-person-meta">
                  <a class="ls-person-link" href="${profileUrl}">${esc(item.rank)} ${esc(item.name)}</a>
                  <span class="ls-person-sub">${esc(subText)}</span>
                </div>
              </div>
            </td>
            <td>
              <span class="ls-leave-badge" style="background:${esc(color)};">${esc(item.leave_type)}</span>
            </td>
            <td class="ls-muted-cell">${titleDiff ? esc(item.title) : '—'}</td>
            <td>
              <div class="ls-date-range">${esc(formatDateRange(item.start_date, item.end_date))}</div>
              <div class="ls-days-left">${esc(formatDaysLeft(item))}</div>
            </td>
            <td class="num">
              <a class="ls-cal-link" href="${calUrl}" title="Open Calendar" aria-label="Open Calendar for ${esc(item.name)}">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                  <line x1="16" y1="2" x2="16" y2="6"></line>
                  <line x1="8" y1="2" x2="8" y2="6"></line>
                  <line x1="3" y1="10" x2="21" y2="10"></line>
                </svg>
              </a>
            </td>
          </tr>
        `;
      }).join('');

      content = `
        <div class="ls-table-wrap">
          <table class="ls-table">
            <thead>
              <tr>
                <th>Personnel</th>
                <th>Leave Type</th>
                <th>Details</th>
                <th>Duration</th>
                <th class="num">Cal</th>
              </tr>
            </thead>
            <tbody>
              ${rows}
            </tbody>
          </table>
        </div>
      `;
    }

    const backBtn = state.showAllView
      ? `<button type="button" class="ls-btn ls-back-btn" id="lsBackBtn">&#8249; Back</button>`
      : '';

    return `
      <div class="ls-card" id="lsPersonnelCard">
        <div class="ls-card-header">
          <div class="ls-card-title-wrap">
            ${backBtn}
            <h2 class="ls-card-title">Personnel on Leave</h2>
            <span class="ls-badge-count">${totalFiltered}</span>
          </div>
          <div class="ls-card-tools">
            ${chips.join('')}
            <input type="search" class="ls-search" id="lsSearchInput" value="${esc(state.search)}" placeholder="Search name, rank, ID..." aria-label="Search personnel on leave" />
          </div>
        </div>
        <div id="lsPersonnelBody">${content}</div>
        ${footerHtml}
      </div>
    `;
  }

  function getFilteredSeniority() {
    if (!state.data || !Array.isArray(state.data.leave_seniority)) return [];
    const q = state.senSearch.trim().toLowerCase();
    return state.data.leave_seniority.filter(item => {
      if (state.senFilterMode === 'rank' && state.senFilterValue && item.base_rank !== state.senFilterValue) return false;
      if (state.senFilterMode === 'group' && state.senFilterValue && item.rank_group !== state.senFilterValue) return false;
      if (q) {
        const hay = `${item.name} ${item.rank} ${item.army_no} ${item.appt} ${item.posting} ${item.last_leave_type}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderLeaveSeniority(data) {
    const list = getFilteredSeniority();
    const totalFiltered = list.length;

    let displayList = list;
    let footerHtml = '';
    if (state.senShowAll) {
      const totalPages = Math.max(1, Math.ceil(totalFiltered / state.pageSize));
      if (state.senPage > totalPages) state.senPage = totalPages;
      if (state.senPage < 1) state.senPage = 1;
      const startIdx = (state.senPage - 1) * state.pageSize;
      const endIdx = Math.min(startIdx + state.pageSize, totalFiltered);
      displayList = list.slice(startIdx, endIdx);

      if (totalFiltered > state.pageSize) {
        const pageBtns = [];
        for (let p = 1; p <= totalPages; p++) {
          if (totalPages > 7 && p > 2 && p < totalPages - 1 && Math.abs(p - state.senPage) > 1) {
            if (pageBtns[pageBtns.length - 1] !== '...') pageBtns.push('...');
            continue;
          }
          pageBtns.push(p);
        }
        const pagesMarkup = pageBtns.map(p => {
          if (p === '...') return `<span class="ls-page-ellipsis">&hellip;</span>`;
          return `<button type="button" class="ls-page-btn ${p === state.senPage ? 'active' : ''}" data-sen-page="${p}">${p}</button>`;
        }).join('');
        footerHtml = `
          <div class="ls-card-footer ls-pagination-bar">
            <span class="ls-page-info">Showing ${startIdx + 1}–${endIdx} of ${totalFiltered}</span>
            <div class="ls-page-controls">
              <button type="button" class="ls-page-btn" data-sen-page="${state.senPage - 1}" ${state.senPage <= 1 ? 'disabled' : ''}>&#8249; Prev</button>
              ${pagesMarkup}
              <button type="button" class="ls-page-btn" data-sen-page="${state.senPage + 1}" ${state.senPage >= totalPages ? 'disabled' : ''}>Next &#8250;</button>
            </div>
          </div>
          <div class="ls-card-footer ls-show-all-bar">
            <button type="button" class="ls-btn ls-show-all-btn" id="lsSenBackBtn">Show less</button>
          </div>
        `;
      } else {
        footerHtml = `
          <div class="ls-card-footer ls-show-all-bar">
            <button type="button" class="ls-btn ls-show-all-btn" id="lsSenBackBtn">Show less</button>
          </div>
        `;
      }
    } else if (totalFiltered > 10) {
      displayList = list.slice(0, 10);
      footerHtml = `
        <div class="ls-card-footer ls-show-all-bar">
          <button type="button" class="ls-btn ls-show-all-btn" id="lsSenShowAllBtn">Show all (${totalFiltered})</button>
        </div>
      `;
    }

    const rankOptions = (data.rank_rows || []).map(r =>
      `<option value="${esc(r.rank)}" ${state.senFilterValue === r.rank ? 'selected' : ''}>${esc(r.rank)}</option>`
    ).join('');

    const groupOptions = [
      { id: 'officers', label: 'Officer' },
      { id: 'jco', label: 'JCO' },
      { id: 'or', label: 'OR' }
    ].map(g =>
      `<option value="${esc(g.id)}" ${state.senFilterValue === g.id ? 'selected' : ''}>${esc(g.label)}</option>`
    ).join('');

    const valueSelect = state.senFilterMode === 'rank'
      ? `<select class="ls-select" id="lsSenFilterValue" aria-label="Select rank"><option value="">All Ranks</option>${rankOptions}</select>`
      : state.senFilterMode === 'group'
        ? `<select class="ls-select" id="lsSenFilterValue" aria-label="Select group"><option value="">All Groups</option>${groupOptions}</select>`
        : '';

    let content = '';
    if (displayList.length === 0) {
      content = `<div class="ls-empty">No personnel match the selected filter.</div>`;
    } else {
      const rows = displayList.map(item => {
        const profileUrl = `profile.html?id=${encodeURIComponent(item.army_no)}`;
        const calUrl = `calendar.html?mode=profile&id=${encodeURIComponent(item.army_no)}`;
        const subText = [item.army_no, item.appt].filter(Boolean).join(' · ');
        const hasLeave = Boolean(item.last_leave_end);
        const upcomingHtml = item.next_leave_start
          ? (() => {
              const m = String(item.next_leave_start).match(/^(\d{4})-(\d{2})-(\d{2})$/);
              const fmt = m ? `${Number(m[3])} ${MONTHS_SHORT[Number(m[2]) - 1] || ''} ${m[1]}` : item.next_leave_start;
              return `<div class="ls-upcoming-leave">${esc(item.next_leave_type || 'Leave')} will start: ${esc(fmt)}</div>`;
            })()
          : '';
        const daysLabel = (item.currently_on_leave
          ? `<span class="ls-leave-badge" style="background:#d97706;">On Leave</span>`
          : hasLeave
            ? `<strong>${Number(item.days_passed)} ${Number(item.days_passed) === 1 ? 'day' : 'days'}</strong>`
            : `<span class="ls-muted-cell">No leave record</span>`) + upcomingHtml;
        const lastLeaveCell = hasLeave
          ? `<div class="ls-date-range">${esc(formatDateRange(item.last_leave_start, item.last_leave_end))}</div><div class="ls-days-left">${esc(item.last_leave_type || 'Leave')}</div>`
          : `<span class="ls-muted-cell">—</span>`;

        return `
          <tr>
            <td>
              <div class="ls-person-cell">
                <img class="ls-avatar" src="${esc(resolvePhoto(item.photo))}" alt="" onerror="this.src='images/default.png'" />
                <div class="ls-person-meta">
                  <a class="ls-person-link" href="${profileUrl}">${esc(item.rank)} ${esc(item.name)}</a>
                  <span class="ls-person-sub">${esc(subText)}</span>
                </div>
              </div>
            </td>
            <td>${lastLeaveCell}</td>
            <td>${daysLabel}</td>
            <td class="num">
              <a class="ls-cal-link" href="${calUrl}" title="Open Calendar" aria-label="Open Calendar for ${esc(item.name)}">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                  <line x1="16" y1="2" x2="16" y2="6"></line>
                  <line x1="8" y1="2" x2="8" y2="6"></line>
                  <line x1="3" y1="10" x2="21" y2="10"></line>
                </svg>
              </a>
            </td>
          </tr>
        `;
      }).join('');

      content = `
        <div class="ls-table-wrap">
          <table class="ls-table ls-seniority-table">
            <thead>
              <tr>
                <th>Personnel</th>
                <th>Last Leave</th>
                <th>Days Passed</th>
                <th class="num">Cal</th>
              </tr>
            </thead>
            <tbody>
              ${rows}
            </tbody>
          </table>
        </div>
      `;
    }

    return `
      <div class="ls-card" id="lsSeniorityCard">
        <div class="ls-card-header">
          <div class="ls-card-title-wrap">
            <h2 class="ls-card-title">Leave Seniority</h2>
            <span class="ls-badge-count">${totalFiltered}</span>
          </div>
          <div class="ls-card-tools">
            <div class="ls-segmented" role="tablist" aria-label="Seniority filter mode">
              <button type="button" class="ls-seg-btn ${state.senFilterMode === 'all' ? 'active' : ''}" data-sen-mode="all">All</button>
              <button type="button" class="ls-seg-btn ${state.senFilterMode === 'rank' ? 'active' : ''}" data-sen-mode="rank">By Rank</button>
              <button type="button" class="ls-seg-btn ${state.senFilterMode === 'group' ? 'active' : ''}" data-sen-mode="group">By Group</button>
            </div>
            ${valueSelect}
            <input type="search" class="ls-search" id="lsSenSearchInput" value="${esc(state.senSearch)}" placeholder="Search name, rank, ID..." aria-label="Search leave seniority" />
          </div>
        </div>
        <div id="lsSeniorityBody">${content}</div>
        ${footerHtml}
      </div>
    `;
  }

  function updateSeniorityOnly() {
    if (!state.data) return;
    const prevInput = document.getElementById('lsSenSearchInput');
    const hadFocus = prevInput && document.activeElement === prevInput;
    const caret = hadFocus ? prevInput.selectionStart : null;

    const existingCard = document.getElementById('lsSeniorityCard');
    if (existingCard) {
      const tmp = document.createElement('div');
      tmp.innerHTML = renderLeaveSeniority(state.data);
      const nextCard = tmp.firstElementChild;
      if (nextCard) {
        existingCard.replaceWith(nextCard);
        bindSeniorityEvents();
        if (hadFocus) {
          const inp = document.getElementById('lsSenSearchInput');
          if (inp) {
            inp.focus();
            if (caret !== null) {
              try { inp.setSelectionRange(caret, caret); } catch (_) {}
            }
          }
        }
      }
    }
  }

  function bindSeniorityEvents() {
    const searchInput = document.getElementById('lsSenSearchInput');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        state.senSearch = e.target.value;
        state.senPage = 1;
        updateSeniorityOnly();
      });
    }
    document.querySelectorAll('.ls-seg-btn[data-sen-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-sen-mode') || 'all';
        if (mode !== state.senFilterMode) {
          state.senFilterMode = mode;
          state.senFilterValue = '';
          state.senPage = 1;
          updateSeniorityOnly();
        }
      });
    });
    const filterSel = document.getElementById('lsSenFilterValue');
    if (filterSel) {
      filterSel.addEventListener('change', (e) => {
        state.senFilterValue = e.target.value;
        state.senPage = 1;
        updateSeniorityOnly();
      });
    }
    const showAllBtn = document.getElementById('lsSenShowAllBtn');
    if (showAllBtn) {
      showAllBtn.addEventListener('click', () => {
        state.senShowAll = true;
        state.senPage = 1;
        updateSeniorityOnly();
      });
    }
    const backBtn = document.getElementById('lsSenBackBtn');
    if (backBtn) {
      backBtn.addEventListener('click', () => {
        state.senShowAll = false;
        state.senPage = 1;
        updateSeniorityOnly();
      });
    }
    document.querySelectorAll('.ls-page-btn[data-sen-page]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        const p = Number(btn.getAttribute('data-sen-page'));
        if (!isNaN(p) && p >= 1 && p !== state.senPage) {
          state.senPage = p;
          updateSeniorityOnly();
        }
      });
    });
  }

  function render() {
    const root = document.getElementById('leaveStateRoot');
    if (!root) return;

    let body = '';
    if (state.loading) {
      body = `<div class="ls-card"><div class="ls-loading">Loading leave state…</div></div>`;
    } else if (state.error) {
      body = `<div class="ls-error">${esc(state.error)}</div>`;
    } else if (state.data) {
      if (state.showAllView) {
        body = renderPersonnelTable(state.data);
      } else {
        body = renderSummary(state.data) + renderRankTable(state.data) + renderMobileAbsentSummary(state.data) + renderPersonnelTable(state.data) + renderLeaveSeniority(state.data);
      }
    }

    root.innerHTML = renderHeader() + body;
    bindEvents();
  }

  function updatePersonnelOnly() {
    if (!state.data) return;
    const prevInput = document.getElementById('lsSearchInput');
    const hadFocus = prevInput && document.activeElement === prevInput;
    const caret = hadFocus ? prevInput.selectionStart : null;

    const existingCard = document.getElementById('lsPersonnelCard');
    if (existingCard) {
      const tmp = document.createElement('div');
      tmp.innerHTML = renderPersonnelTable(state.data);
      const nextCard = tmp.firstElementChild;
      if (nextCard) {
        existingCard.replaceWith(nextCard);
        bindPersonnelEvents();
        if (hadFocus) {
          const inp = document.getElementById('lsSearchInput');
          if (inp) {
            inp.focus();
            if (caret !== null) {
              try { inp.setSelectionRange(caret, caret); } catch (_) {}
            }
          }
        }
      }
    }
  }

  function bindPersonnelEvents() {
    const searchInput = document.getElementById('lsSearchInput');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        state.search = e.target.value;
        state.page = 1;
        updatePersonnelOnly();
      });
    }
    const clearLeave = document.getElementById('lsClearLeaveFilter');
    if (clearLeave) {
      clearLeave.addEventListener('click', () => {
        state.filterLeaveType = '';
        state.page = 1;
        render();
      });
    }
    const clearRank = document.getElementById('lsClearRankFilter');
    if (clearRank) {
      clearRank.addEventListener('click', () => {
        state.filterRank = '';
        state.filterRankLabel = '';
        state.page = 1;
        render();
      });
    }
    const showAllBtn = document.getElementById('lsShowAllBtn');
    if (showAllBtn) {
      showAllBtn.addEventListener('click', () => {
        state.showAllView = true;
        state.page = 1;
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    }
    const backBtn = document.getElementById('lsBackBtn');
    if (backBtn) {
      backBtn.addEventListener('click', () => {
        state.showAllView = false;
        state.page = 1;
        render();
      });
    }
    document.querySelectorAll('.ls-page-btn[data-page]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        const p = Number(btn.getAttribute('data-page'));
        if (!isNaN(p) && p >= 1 && p !== state.page) {
          state.page = p;
          updatePersonnelOnly();
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      });
    });
  }

  function bindEvents() {
    const prevBtn = document.getElementById('lsPrevDay');
    const nextBtn = document.getElementById('lsNextDay');
    const todayBtn = document.getElementById('lsTodayBtn');
    const dateInput = document.getElementById('lsDateInput');
    const refreshBtn = document.getElementById('lsRefreshBtn');

    if (prevBtn) prevBtn.addEventListener('click', () => loadDate(shiftDate(state.date, -1)));
    if (nextBtn) nextBtn.addEventListener('click', () => loadDate(shiftDate(state.date, 1)));
    if (todayBtn) todayBtn.addEventListener('click', () => loadDate(state.today));
    if (dateInput) {
      dateInput.addEventListener('change', (e) => {
        if (e.target.value && e.target.value !== state.date) loadDate(e.target.value);
      });
      if (window.AppDateTimePicker && typeof window.AppDateTimePicker.enhanceDateInput === 'function') {
        window.AppDateTimePicker.enhanceDateInput(dateInput);
      }
    }
    if (refreshBtn) refreshBtn.addEventListener('click', () => loadDate(state.date));

    document.querySelectorAll('.ls-type-pill').forEach(btn => {
      btn.addEventListener('click', () => {
        const lt = btn.getAttribute('data-leave-type') || '';
        state.filterLeaveType = (state.filterLeaveType === lt) ? '' : lt;
        render();
      });
    });

    document.querySelectorAll('.ls-seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-table-mode');
        if (mode && mode !== state.tableMode) {
          state.tableMode = mode;
          state.filterRank = '';
          state.filterRankLabel = '';
          render();
        }
      });
    });

    document.querySelectorAll('.ls-rank-row').forEach(row => {
      row.addEventListener('click', () => {
        const key = row.getAttribute('data-rank-key') || '';
        const label = row.getAttribute('data-rank-label') || key;
        if (state.filterRank === key) {
          state.filterRank = '';
          state.filterRankLabel = '';
        } else {
          state.filterRank = key;
          state.filterRankLabel = label;
        }
        render();
      });
    });

    bindPersonnelEvents();
    bindSeniorityEvents();
  }

  async function loadDate(dateIso) {
    state.date = dateIso;
    state.loading = true;
    state.error = '';
    render();

    try {
      const res = await fetch('save_data.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'get_leave_state', date: state.date })
      });

      if (res.status === 401 || res.status === 403) {
        window.location.href = 'login.html';
        return;
      }

      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json || json.success !== true) {
        throw new Error((json && json.message) || 'Failed to load leave state.');
      }
      state.data = json;
      state.loading = false;
      render();
    } catch (err) {
      state.loading = false;
      state.error = (err && err.message) ? err.message : 'Unable to load leave state.';
      render();
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    loadDate(state.date);
  });
})();
