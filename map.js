/**
 * Bangladesh 64 Districts Interactive Map
 * OrgChart Suite
 */

(function () {
  'use strict';

  // Division color scheme (cyber-styled with distinct hue per division)
  const DIVISION_COLORS = {
    'Dhaka': '#00f7ff',        // Neon cyan
    'Chattogram': '#3b82f6',   // Electric blue
    'Rajshahi': '#10b981',     // Emerald green
    'Khulna': '#f59e0b',       // Amber / Gold
    'Barishal': '#06b6d4',     // Teal
    'Sylhet': '#8b5cf6',       // Purple / Violet
    'Rangpur': '#ec4899',      // Pink / Rose
    'Mymensingh': '#14b8a6'    // Mint
  };

  // District name phonetic/spelling aliases to achieve 100% match with database.csv
  const DISTRICT_ALIASES = {
    'chapainowobgong': 'chapainababganj',
    'chapainawabganj': 'chapainababganj',
    'nawabganj': 'chapainababganj',
    'kishorgonj': 'kishoreganj',
    'jesore': 'jashore',
    'jessore': 'jashore',
    'jinaidha': 'jhenaidah',
    'jhenaidha': 'jhenaidah',
    'niphamari': 'nilphamari',
    'noykhli': 'noakhali',
    'lokkhipur': 'lakshmipur',
    'mymensing': 'mymensingh',
    'narsindi': 'narsingdi',
    'netrokona': 'netrakona',
    'jmalpur': 'jamalpur',
    'maulvibazar': 'moulvibazar',
    'kustia': 'kushtia',
    'coxbazar': 'coxsbazar',
    'munshigonj': 'munshiganj',
    'sirajgonj': 'sirajganj',
    'manikgong': 'manikganj'
  };

  function normalizeDistrictName(str) {
    if (!str) return '';
    const clean = String(str).toLowerCase().replace(/[^a-z]/g, '');
    if (DISTRICT_ALIASES[clean]) return DISTRICT_ALIASES[clean];
    return clean.replace(/gonj$/, 'ganj').replace(/gong$/, 'ganj');
  }

  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  // State
  let districts = [];
  let selectedDistrict = null;
  let activeDivision = 'ALL';
  let searchQuery = '';

  // User district mapping & Choropleth state
  let districtUserCounts = {};
  let districtUsersMap = {};
  let minUserCount = 0;
  let maxUserCount = 0;
  let totalVisibleUsers = 0;

  // Transform / Pan & Zoom state
  let scale = 1;
  let translateX = 0;
  let translateY = 0;
  let isPanning = false;
  let startX = 0;
  let startY = 0;
  let hasMovedDrag = false;

  // DOM Elements
  let svgEl = null;
  let panZoomGroup = null;
  let districtsGroup = null;
  let labelsGroup = null;
  let tooltip = null;
  let drawer = null;
  let searchInput = null;
  let clearSearchBtn = null;
  let suggestionsBox = null;

  function init() {
    districts = window.BANGLADESH_DISTRICTS || [];
    if (!districts.length) {
      console.warn('BANGLADESH_DISTRICTS data not available.');
      return;
    }

    svgEl = document.getElementById('bangladeshMapSvg');
    panZoomGroup = document.getElementById('mapPanZoomLayer');
    districtsGroup = document.getElementById('districtsGroup');
    labelsGroup = document.getElementById('labelsGroup');
    tooltip = document.getElementById('mapTooltip');
    drawer = document.getElementById('districtDrawer');
    searchInput = document.getElementById('districtSearchInput');
    clearSearchBtn = document.getElementById('clearDistrictSearch');
    suggestionsBox = document.getElementById('searchSuggestions');

    computeDistrictUsers();
    renderMap();
    
    const countryBorderEl = document.getElementById('countryBorderPath');
    if (countryBorderEl && window.BANGLADESH_COUNTRY_OUTLINE) {
      countryBorderEl.setAttribute('d', window.BANGLADESH_COUNTRY_OUTLINE);
    }

    setupPanZoom();
    setupSearch();
    setupDivisionFilters();
    setupDrawer();
    updateLegend();

    // Re-color choropleth map when theme toggles
    if (typeof MutationObserver !== 'undefined') {
      const themeObserver = new MutationObserver((mutations) => {
        for (const m of mutations) {
          if (m.attributeName === 'data-theme') {
            updateChoroplethColors();
            break;
          }
        }
      });
      themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    }
  }

  /**
   * Calculate district user counts and personnel lists based on current access permissions
   */
  function computeDistrictUsers() {
    districtUserCounts = {};
    districtUsersMap = {};

    districts.forEach(d => {
      const norm = normalizeDistrictName(d.name);
      districtUserCounts[norm] = 0;
      districtUsersMap[norm] = [];
    });

    let pool = [];
    if (typeof window.getVisibleData === 'function') {
      try { pool = window.getVisibleData(); } catch(_) { pool = []; }
    }
    if ((!pool || !pool.length) && Array.isArray(window.data) && window.data.length) {
      pool = window.data;
    }

    let validCount = 0;
    if (Array.isArray(pool)) {
      pool.forEach(person => {
        const rawDist = person.Dist || person['Dist'] || '';
        if (!rawDist || !rawDist.trim()) return;
        const norm = normalizeDistrictName(rawDist.trim());
        if (districtUserCounts[norm] !== undefined) {
          districtUserCounts[norm]++;
          districtUsersMap[norm].push(person);
          validCount++;
        } else {
          const match = districts.find(d => normalizeDistrictName(d.name) === norm);
          if (match) {
            const mNorm = normalizeDistrictName(match.name);
            if (!districtUserCounts[mNorm]) districtUserCounts[mNorm] = 0;
            if (!districtUsersMap[mNorm]) districtUsersMap[mNorm] = [];
            districtUserCounts[mNorm]++;
            districtUsersMap[mNorm].push(person);
            validCount++;
          }
        }
      });
    }

    totalVisibleUsers = validCount;

    const positiveCounts = Object.values(districtUserCounts).filter(c => c > 0);
    if (positiveCounts.length > 0) {
      minUserCount = Math.min(...positiveCounts);
      maxUserCount = Math.max(...positiveCounts);
    } else {
      minUserCount = 0;
      maxUserCount = 0;
    }
  }

  /**
   * Smooth 3-stop choropleth color gradient:
   * Stop 0.0 (Least): Deep Marine Blue rgb(14, 78, 138)
   * Stop 0.5 (Mid):   Electric Teal rgb(6, 182, 212)
   * Stop 1.0 (Most):  Vibrant Neon Cyan rgb(0, 247, 255)
   */
  function getDistrictFillColor(count) {
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    if (!count || count <= 0) {
      return isLight ? 'rgba(203, 213, 225, 0.75)' : 'rgba(13, 23, 40, 0.72)';
    }
    if (maxUserCount <= minUserCount) {
      return isLight ? 'rgb(29, 78, 216)' : 'rgb(0, 247, 255)';
    }
    const t = Math.max(0, Math.min(1, (count - minUserCount) / (maxUserCount - minUserCount)));
    let r, g, b;
    if (isLight) {
      // Whitish to blue gradient for light theme:
      // Stop 0.0 (Least): Whitish Ice Blue rgb(239, 246, 255)
      // Stop 0.5 (Mid):   Sky Blue rgb(96, 165, 250)
      // Stop 1.0 (Most):  Deep Blue rgb(29, 78, 216)
      if (t < 0.5) {
        const lt = t / 0.5;
        r = Math.round(239 + (96 - 239) * lt);
        g = Math.round(246 + (165 - 246) * lt);
        b = Math.round(255 + (250 - 255) * lt);
      } else {
        const lt = (t - 0.5) / 0.5;
        r = Math.round(96 + (29 - 96) * lt);
        g = Math.round(165 + (78 - 165) * lt);
        b = Math.round(250 + (216 - 250) * lt);
      }
    } else {
      if (t < 0.5) {
        const lt = t / 0.5;
        r = Math.round(14 + (6 - 14) * lt);
        g = Math.round(78 + (182 - 78) * lt);
        b = Math.round(138 + (212 - 138) * lt);
      } else {
        const lt = (t - 0.5) / 0.5;
        r = Math.round(6 + (0 - 6) * lt);
        g = Math.round(182 + (247 - 182) * lt);
        b = Math.round(212 + (255 - 212) * lt);
      }
    }
    return `rgb(${r}, ${g}, ${b})`;
  }

  function getDistrictStrokeColor(count) {
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    if (isLight) {
      if (!count || count <= 0) {
        return 'rgba(100, 116, 139, 0.35)';
      }
      return 'rgba(30, 64, 175, 0.45)';
    }
    if (!count || count <= 0) {
      return 'rgba(0, 247, 255, 0.22)';
    }
    return 'rgba(0, 247, 255, 0.55)';
  }

  function renderMap() {
    if (!districtsGroup) return;
    districtsGroup.innerHTML = '';
    labelsGroup.innerHTML = '';

    districts.forEach(d => {
      // Create path
      const pathEl = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      pathEl.setAttribute('d', d.path);
      pathEl.setAttribute('class', 'district-path');
      pathEl.setAttribute('id', 'district-' + d.id);
      pathEl.setAttribute('data-id', d.id);
      pathEl.setAttribute('data-name', d.name);
      pathEl.setAttribute('data-division', d.division);

      const color = DIVISION_COLORS[d.division] || '#00f7ff';
      pathEl.style.setProperty('--division-color', color);

      const norm = normalizeDistrictName(d.name);
      const count = districtUserCounts[norm] || 0;
      pathEl.style.setProperty('--district-fill', getDistrictFillColor(count));
      pathEl.style.setProperty('--district-stroke', getDistrictStrokeColor(count));
      pathEl.setAttribute('data-user-count', count);

      // Events
      pathEl.addEventListener('mouseenter', (e) => onDistrictEnter(d, e, pathEl));
      pathEl.addEventListener('mousemove', (e) => onDistrictMove(e));
      pathEl.addEventListener('mouseleave', () => onDistrictLeave(pathEl));
      pathEl.addEventListener('click', (e) => {
        e.stopPropagation();
        if (hasMovedDrag) return;
        selectDistrict(d, false, e);
      });

      districtsGroup.appendChild(pathEl);

      // Create district text label
      if (d.center_x && d.center_y) {
        const textEl = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        textEl.setAttribute('x', d.center_x);
        textEl.setAttribute('y', d.center_y);
        textEl.setAttribute('class', 'district-label');
        textEl.setAttribute('id', 'label-' + d.id);
        textEl.textContent = d.name;
        textEl.addEventListener('click', (e) => {
          e.stopPropagation();
          if (hasMovedDrag) return;
          selectDistrict(d, false, e);
        });
        labelsGroup.appendChild(textEl);
      }
    });
  }

  function clearAllHovered() {
    if (!districtsGroup) return;
    districtsGroup.querySelectorAll('.district-path.hovered').forEach(el => {
      el.classList.remove('hovered');
    });
  }

  function hideTooltip() {
    if (tooltip) {
      tooltip.style.display = 'none';
    }
  }

  function showTooltipForDistrict(d, e) {
    if (!tooltip) return;
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    const color = DIVISION_COLORS[d.division] || (isLight ? '#0284c7' : '#00f7ff');
    const norm = normalizeDistrictName(d.name);
    const count = districtUserCounts[norm] || 0;
    const countLabel = count + ' ' + (count === 1 ? 'User' : 'Users');

    const headerBorder = isLight ? 'rgba(15,23,42,0.1)' : 'rgba(255,255,255,0.1)';
    const titleColor = isLight ? '#0f172a' : '#fff';
    const badgeBg = isLight ? 'rgba(255,255,255,0.85)' : 'rgba(0,0,0,0.4)';
    const mutedColor = isLight ? '#475569' : '#93b5d3';
    const accentColor = isLight ? '#0284c7' : '#00f7ff';
    const areaColor = isLight ? '#1e293b' : '#cfe9ff';

    tooltip.innerHTML = '<div class="tooltip-header" style="border-bottom: 1px solid ' + headerBorder + '; padding-bottom: 4px; margin-bottom: 4px; display: flex; align-items: center; justify-content: space-between; gap: 8px;">' +
      '<strong style="color: ' + titleColor + '; font-size: 13.5px;">' + escapeHtml(d.name) + '</strong>' +
      '<span style="background: ' + badgeBg + '; color: ' + color + '; border: 1px solid ' + color + '; font-size: 10px; padding: 1px 5px; border-radius: 4px;">' + escapeHtml(d.division) + '</span>' +
      '</div>' +
      '<div style="font-size: 11px; color: ' + mutedColor + '; display: flex; flex-direction: column; gap: 2px;">' +
      '<div>Personnel: <strong style="color: ' + accentColor + '; font-size: 12.5px;">' + countLabel + '</strong></div>' +
      '<div>Area: <span style="color: ' + areaColor + ';">' + Number(d.area_sqkm).toLocaleString() + ' km²</span></div>' +
      '<div style="margin-top: 2px; color: ' + accentColor + '; font-size: 10.5px;">Click to view personnel →</div>' +
      '</div>';
    tooltip.style.display = 'block';
    if (e) {
      positionTooltip(e);
    }
  }

  // Hover Tooltip Handlers
  function onDistrictEnter(d, e, pathEl) {
    clearAllHovered();
    if (!selectedDistrict || selectedDistrict.id !== d.id) {
      pathEl.classList.add('hovered');
      districtsGroup.appendChild(pathEl);
      const label = document.getElementById('label-' + d.id);
      if (label) labelsGroup.appendChild(label);
    }
    showTooltipForDistrict(d, e);
  }

  function onDistrictMove(e) {
    positionTooltip(e);
  }

  function positionTooltip(e) {
    if (!tooltip || tooltip.style.display === 'none') return;
    const offset = 14;
    let clientX = e.clientX;
    let clientY = e.clientY;
    if (clientX === undefined && e.touches && e.touches[0]) {
      clientX = e.touches[0].clientX;
      clientY = e.touches[0].clientY;
    }
    if (clientX === undefined && e.changedTouches && e.changedTouches[0]) {
      clientX = e.changedTouches[0].clientX;
      clientY = e.changedTouches[0].clientY;
    }
    if (clientX === undefined) return;

    let left = clientX + offset;
    let top = clientY + offset;

    const tRect = tooltip.getBoundingClientRect();
    if (left + tRect.width > window.innerWidth - 10) {
      left = clientX - tRect.width - offset;
    }
    if (top + tRect.height > window.innerHeight - 10) {
      top = clientY - tRect.height - offset;
    }

    tooltip.style.left = left + 'px';
    tooltip.style.top = top + 'px';
  }

  function onDistrictLeave(pathEl) {
    pathEl.classList.remove('hovered');
    hideTooltip();
  }

  // District Selection & Inspector Drawer
  function selectDistrict(d, shouldZoom = false, event = null) {
    clearAllHovered();

    if (selectedDistrict && selectedDistrict.id === d.id) {
      if (event) {
        showTooltipForDistrict(d, event);
      }
      return;
    }

    if (selectedDistrict) {
      const prevEl = document.getElementById('district-' + selectedDistrict.id);
      if (prevEl) {
        prevEl.classList.remove('selected');
        prevEl.classList.remove('hovered');
      }
      const prevLabel = document.getElementById('label-' + selectedDistrict.id);
      if (prevLabel) prevLabel.classList.remove('selected');
    }

    // Clean up any lingering selections/hovers
    if (districtsGroup) {
      districtsGroup.querySelectorAll('.district-path.selected, .district-path.hovered').forEach(el => {
        el.classList.remove('selected');
        el.classList.remove('hovered');
      });
    }
    if (labelsGroup) {
      labelsGroup.querySelectorAll('.district-label.selected').forEach(el => {
        el.classList.remove('selected');
      });
    }

    selectedDistrict = d;
    const pathEl = document.getElementById('district-' + d.id);
    if (pathEl) {
      pathEl.classList.remove('hovered');
      pathEl.classList.add('selected');
      districtsGroup.appendChild(pathEl);
      const label = document.getElementById('label-' + d.id);
      if (label) {
        label.classList.add('selected');
        labelsGroup.appendChild(label);
      }
    }

    if (event) {
      showTooltipForDistrict(d, event);
    }

    populateDrawer(d);
    openDrawer();

    const distSelect = document.getElementById('districtSelect');
    if (distSelect && distSelect.value !== d.id) {
      distSelect.value = d.id;
    }

    if (shouldZoom) {
      focusDistrictCoordinates(d.center_x, d.center_y);
    }
  }

  function deselectDistrict() {
    clearAllHovered();
    if (selectedDistrict) {
      const prevEl = document.getElementById('district-' + selectedDistrict.id);
      if (prevEl) {
        prevEl.classList.remove('selected');
        prevEl.classList.remove('hovered');
      }
      const prevLabel = document.getElementById('label-' + selectedDistrict.id);
      if (prevLabel) prevLabel.classList.remove('selected');
      selectedDistrict = null;
    }

    if (districtsGroup) {
      districtsGroup.querySelectorAll('.district-path.selected, .district-path.hovered').forEach(el => {
        el.classList.remove('selected');
        el.classList.remove('hovered');
      });
    }
    if (labelsGroup) {
      labelsGroup.querySelectorAll('.district-label.selected').forEach(el => {
        el.classList.remove('selected');
      });
    }

    hideTooltip();

    const distSelect = document.getElementById('districtSelect');
    if (distSelect) distSelect.value = '';
    closeDrawer();
  }

  function populateDrawer(d) {
    if (!drawer) return;
    const badge = document.getElementById('drawerDivisionBadge');
    const title = document.getElementById('drawerDistrictName');
    const divVal = document.getElementById('statDivision');
    const userCountVal = document.getElementById('statUserCount');
    const userBadge = document.getElementById('drawerUserBadge');
    const usersListEl = document.getElementById('drawerUsersList');

    const divColor = DIVISION_COLORS[d.division] || '#00f7ff';

    if (badge) {
      badge.textContent = d.division + ' Division';
      badge.style.borderColor = divColor;
      badge.style.color = divColor;
    }

    const norm = normalizeDistrictName(d.name);
    const users = districtUsersMap[norm] || [];
    const count = users.length;

    if (title) title.textContent = d.name;
    if (divVal) divVal.textContent = d.division;
    if (userCountVal) userCountVal.textContent = count;
    if (userBadge) userBadge.textContent = count;

    if (usersListEl) {
      if (users.length === 0) {
        usersListEl.innerHTML = '<div class="drawer-users-empty">No personnel registered in this district.</div>';
      } else {
        usersListEl.innerHTML = users.map((person, idx) => {
          const rank = person.Rank || '';
          const name = person.Name || 'Unnamed';
          const armyNo = person['Army No'] || person.ID || '';
          const appt = person.Appt || person.Position || person.Posting || '';
          const photo = person.Photo ? person.Photo.trim() : '';
          const initials = (name.replace(/^(md\.?|mohammad|mss|sree|dr\.?)\s+/i, '').trim().slice(0, 2) || 'BD').toUpperCase();

          const avatarHtml = photo
            ? `<div class="drawer-user-avatar">
                <img src="${escapeHtml(photo)}" alt="${escapeHtml(name)}" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';" />
                <div style="display:none; width:100%; height:100%; align-items:center; justify-content:center;">${escapeHtml(initials)}</div>
              </div>`
            : `<div class="drawer-user-avatar">${escapeHtml(initials)}</div>`;

          const metaText = [rank, armyNo].filter(Boolean).join(' • ');
          const subText = appt ? `<span style="color: #64748b;">(${escapeHtml(appt)})</span>` : '';

          return `
            <div class="drawer-user-item" role="button" tabindex="0" data-user-idx="${idx}" title="Click to view profile of ${escapeHtml(name)} - ${escapeHtml(appt)}">
              ${avatarHtml}
              <div class="drawer-user-info">
                <div class="drawer-user-name">${escapeHtml(name)}</div>
                <div class="drawer-user-meta">${escapeHtml(metaText)} ${subText}</div>
              </div>
              <svg class="drawer-user-arrow" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="9 18 15 12 9 6"></polyline>
              </svg>
            </div>
          `;
        }).join('');

        // Attach click & enter key handlers to open profile
        usersListEl.querySelectorAll('.drawer-user-item').forEach(el => {
          const idx = parseInt(el.getAttribute('data-user-idx'), 10);
          const person = users[idx];
          if (!person) return;

          const openHandler = (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (typeof window.openOverlay === 'function') {
              window.openOverlay(person);
            } else {
              const id = person.ID || person['Army No'] || '';
              if (id) {
                try {
                  sessionStorage.setItem('profile_return_url', window.location.href);
                  sessionStorage.setItem('profile_node_' + id, JSON.stringify(person));
                } catch(_) {}
                window.location.href = 'profile.html?id=' + encodeURIComponent(id);
              }
            }
          };

          el.addEventListener('click', openHandler);
          el.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              openHandler(e);
            }
          });
        });
      }
    }
  }

  function openDrawer() {
    if (drawer) drawer.classList.add('active');
  }

  function closeDrawer() {
    if (drawer) drawer.classList.remove('active');
  }

  // Pan & Zoom Implementation
  function setupPanZoom() {
    const container = document.getElementById('mapViewportContainer');
    if (!container || !panZoomGroup) return;

    const zoomInBtn = document.getElementById('mapZoomIn');
    const zoomOutBtn = document.getElementById('mapZoomOut');
    const resetZoomBtn = document.getElementById('mapResetZoom');

    const applyTransform = (smooth = false) => {
      if (smooth) {
        panZoomGroup.style.transition = 'transform 0.25s cubic-bezier(0.16, 1, 0.3, 1)';
        setTimeout(() => { panZoomGroup.style.transition = 'none'; }, 260);
      }
      panZoomGroup.setAttribute('transform', 'translate(' + translateX + ', ' + translateY + ') scale(' + scale + ')');
    };

    const zoom = (factor, originX, originY, smooth = true) => {
      const newScale = Math.min(Math.max(0.6, scale * factor), 8);
      if (newScale === scale) return;

      if (originX === undefined || originY === undefined) {
        originX = 500;
        originY = 600;
      }

      translateX = originX - (originX - translateX) * (newScale / scale);
      translateY = originY - (originY - translateY) * (newScale / scale);
      scale = newScale;
      applyTransform(smooth);
    };

    if (zoomInBtn) zoomInBtn.onclick = () => zoom(1.35, 500, 600, true);
    if (zoomOutBtn) zoomOutBtn.onclick = () => zoom(0.74, 500, 600, true);
    if (resetZoomBtn) resetZoomBtn.onclick = () => {
      scale = 1;
      translateX = 0;
      translateY = 0;
      applyTransform(true);
    };

    container.addEventListener('wheel', (e) => {
      if (e.target.closest('#districtDrawer') ||
          e.target.closest('.map-floating-bar') ||
          e.target.closest('.map-hud-controls') ||
          e.target.closest('#searchSuggestions')) {
        return;
      }

      e.preventDefault();
      const rect = svgEl.getBoundingClientRect();
      const clientX = e.clientX - rect.left;
      const clientY = e.clientY - rect.top;

      const svgX = (clientX / rect.width) * 1000;
      const svgY = (clientY / rect.height) * 1200;

      const factor = e.deltaY < 0 ? 1.15 : 0.87;
      zoom(factor, svgX, svgY, false);
    }, { passive: false });

    let isTouchPanning = false;
    let isPinching = false;
    let touchStartX = 0;
    let touchStartY = 0;
    let touchStartDist = 0;
    let initialTouchScale = 1;
    let dragDistance = 0;

    container.addEventListener('mousedown', (e) => {
      if (e.target.closest('#districtDrawer') || e.target.closest('.map-hud-controls')) return;
      isPanning = true;
      hasMovedDrag = false;
      dragDistance = 0;
      startX = e.clientX - translateX;
      startY = e.clientY - translateY;
      container.style.cursor = 'grabbing';
    });

    window.addEventListener('mousemove', (e) => {
      if (!isPanning) return;
      const nextX = e.clientX - startX;
      const nextY = e.clientY - startY;
      dragDistance += Math.abs(nextX - translateX) + Math.abs(nextY - translateY);
      if (dragDistance > 5) {
        hasMovedDrag = true;
      }
      translateX = nextX;
      translateY = nextY;
      applyTransform(false);
    });

    window.addEventListener('mouseup', () => {
      if (isPanning) {
        isPanning = false;
        container.style.cursor = 'default';
        setTimeout(() => { hasMovedDrag = false; }, 60);
      }
    });

    // Touch Support: Pan & Pinch-Zoom for Mobile/Tablet
    let touchStartClientX = 0;
    let touchStartClientY = 0;

    container.addEventListener('touchstart', (e) => {
      if (e.target.closest('#districtDrawer') || e.target.closest('.map-hud-controls')) return;
      if (e.touches.length === 1) {
        isTouchPanning = true;
        isPinching = false;
        hasMovedDrag = false;
        touchStartClientX = e.touches[0].clientX;
        touchStartClientY = e.touches[0].clientY;
        touchStartX = e.touches[0].clientX - translateX;
        touchStartY = e.touches[0].clientY - translateY;
      } else if (e.touches.length === 2) {
        isTouchPanning = false;
        isPinching = true;
        hasMovedDrag = true;
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        touchStartDist = Math.hypot(dx, dy);
        initialTouchScale = scale;
      }
    }, { passive: true });

    container.addEventListener('touchmove', (e) => {
      if (isTouchPanning && e.touches.length === 1) {
        const moveDist = Math.hypot(e.touches[0].clientX - touchStartClientX, e.touches[0].clientY - touchStartClientY);
        if (moveDist > 10) {
          hasMovedDrag = true;
          translateX = e.touches[0].clientX - touchStartX;
          translateY = e.touches[0].clientY - touchStartY;
          applyTransform(false);
        }
      } else if (isPinching && e.touches.length === 2) {
        e.preventDefault();
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.hypot(dx, dy);
        if (touchStartDist > 0) {
          const factor = dist / touchStartDist;
          const rect = svgEl.getBoundingClientRect();
          const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2 - rect.left;
          const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2 - rect.top;
          const svgX = (midX / rect.width) * 1000;
          const svgY = (midY / rect.height) * 1200;

          const newScale = Math.min(Math.max(0.6, initialTouchScale * factor), 8);
          translateX = svgX - (svgX - translateX) * (newScale / scale);
          translateY = svgY - (svgY - translateY) * (newScale / scale);
          scale = newScale;
          applyTransform(false);
        }
      }
    }, { passive: false });

    container.addEventListener('touchend', (e) => {
      if (e.touches.length === 0) {
        isTouchPanning = false;
        isPinching = false;
        if (!hasMovedDrag) {
          // Tap on touch devices
          const touch = e.changedTouches && e.changedTouches[0];
          const target = touch ? document.elementFromPoint(touch.clientX, touch.clientY) : e.target;
          if (target) {
            const path = target.closest('.district-path');
            if (path) {
              const dId = path.getAttribute('data-id');
              const d = districts.find(x => x.id === dId);
              if (d) {
                selectDistrict(d, false, touch);
              }
            } else if (!target.closest('#districtDrawer') &&
                       !target.closest('.map-floating-bar') &&
                       !target.closest('.map-hud-controls') &&
                       !target.closest('#searchSuggestions')) {
              // Tap outside
              deselectDistrict();
            }
          }
          hasMovedDrag = false;
        } else {
          setTimeout(() => { hasMovedDrag = false; }, 250);
        }
      } else if (e.touches.length === 1) {
        isTouchPanning = true;
        isPinching = false;
        touchStartClientX = e.touches[0].clientX;
        touchStartClientY = e.touches[0].clientY;
        touchStartX = e.touches[0].clientX - translateX;
        touchStartY = e.touches[0].clientY - translateY;
      }
    }, { passive: true });

    // Handle clicks outside of district paths and drawer
    function handleOutsideInteraction(e) {
      if (hasMovedDrag) return;
      if (e.target.closest('#districtDrawer') ||
          e.target.closest('.map-floating-bar') ||
          e.target.closest('.map-hud-controls') ||
          e.target.closest('#searchSuggestions') ||
          e.target.closest('.district-path') ||
          e.target.closest('.district-label')) {
        return;
      }
      deselectDistrict();
    }

    container.addEventListener('click', handleOutsideInteraction);
    document.addEventListener('click', handleOutsideInteraction);
  }

  function focusDistrictCoordinates(targetX, targetY) {
    scale = 3.2;
    translateX = 500 - targetX * scale;
    translateY = 600 - targetY * scale;
    if (panZoomGroup) {
      panZoomGroup.style.transition = 'transform 0.4s cubic-bezier(0.16, 1, 0.3, 1)';
      panZoomGroup.setAttribute('transform', 'translate(' + translateX + ', ' + translateY + ') scale(' + scale + ')');
      setTimeout(() => { panZoomGroup.style.transition = 'none'; }, 420);
    }
  }

  // Division & District Dropdown Filters
  function setupDivisionFilters() {
    const divSelect = document.getElementById('divisionSelect');
    const distSelect = document.getElementById('districtSelect');

    const populateDistrictDropdown = (selectedDiv = 'ALL') => {
      if (!distSelect) return;
      distSelect.innerHTML = '<option value="">Jump to District...</option>';

      const filtered = (selectedDiv === 'ALL')
        ? districts
        : districts.filter(d => d.division === selectedDiv);

      filtered.forEach(d => {
        const opt = document.createElement('option');
        opt.value = d.id;
        opt.textContent = (selectedDiv === 'ALL') ? `${d.name} (${d.division})` : d.name;
        distSelect.appendChild(opt);
      });

      if (selectedDistrict && filtered.some(d => d.id === selectedDistrict.id)) {
        distSelect.value = selectedDistrict.id;
      }
    };

    populateDistrictDropdown('ALL');

    if (divSelect) {
      divSelect.addEventListener('change', (e) => {
        activeDivision = e.target.value;
        populateDistrictDropdown(activeDivision);
        applyFilters();
      });
    }

    if (distSelect) {
      distSelect.addEventListener('change', (e) => {
        const districtId = e.target.value;
        if (!districtId) return;
        const d = districts.find(x => x.id === districtId);
        if (d) {
          selectDistrict(d, true);
        }
      });
    }
  }

  // Search Implementation with Autocomplete
  function setupSearch() {
    if (!searchInput) return;

    searchInput.addEventListener('input', () => {
      searchQuery = searchInput.value.trim().toLowerCase();
      if (clearSearchBtn) {
        clearSearchBtn.style.display = searchQuery ? 'block' : 'none';
      }
      showSuggestions(searchQuery);
      applyFilters();
    });

    if (clearSearchBtn) {
      clearSearchBtn.addEventListener('click', () => {
        searchInput.value = '';
        searchQuery = '';
        clearSearchBtn.style.display = 'none';
        if (suggestionsBox) suggestionsBox.style.display = 'none';
        applyFilters();
        searchInput.focus();
      });
    }

    document.addEventListener('click', (e) => {
      if (suggestionsBox && !searchInput.contains(e.target) && !suggestionsBox.contains(e.target)) {
        suggestionsBox.style.display = 'none';
      }
    });
  }

  function showSuggestions(q) {
    if (!suggestionsBox) return;
    if (!q) {
      suggestionsBox.style.display = 'none';
      return;
    }

    const matches = districts.filter(d =>
      d.name.toLowerCase().includes(q) || d.division.toLowerCase().includes(q)
    ).slice(0, 8);

    if (!matches.length) {
      suggestionsBox.innerHTML = '<div class="suggestion-empty">No districts found</div>';
      suggestionsBox.style.display = 'block';
      return;
    }

    let html = '';
    matches.forEach(d => {
      const color = DIVISION_COLORS[d.division] || '#00f7ff';
      const norm = normalizeDistrictName(d.name);
      const count = districtUserCounts[norm] || 0;
      html += '<div class="suggestion-item" data-id="' + d.id + '">' +
        '<span class="suggestion-name">' + escapeHtml(d.name) + ' <small style="color:#00f7ff; font-weight:normal;">(' + count + ')</small></span>' +
        '<span class="suggestion-div" style="color: ' + color + ';">' + escapeHtml(d.division) + '</span>' +
        '</div>';
    });

    suggestionsBox.innerHTML = html;
    suggestionsBox.style.display = 'block';

    suggestionsBox.querySelectorAll('.suggestion-item').forEach(item => {
      item.addEventListener('click', () => {
        const id = item.getAttribute('data-id');
        const d = districts.find(x => x.id === id);
        if (d) {
          searchInput.value = d.name;
          searchQuery = d.name.toLowerCase();
          suggestionsBox.style.display = 'none';
          selectDistrict(d, true);
        }
      });
    });
  }

  function applyFilters() {
    districts.forEach(d => {
      const pathEl = document.getElementById('district-' + d.id);
      const labelEl = document.getElementById('label-' + d.id);
      if (!pathEl) return;

      const matchesDivision = (activeDivision === 'ALL' || d.division === activeDivision);
      const matchesSearch = (!searchQuery || d.name.toLowerCase().includes(searchQuery) || d.division.toLowerCase().includes(searchQuery));

      if (matchesDivision && matchesSearch) {
        pathEl.classList.remove('dimmed');
        if (labelEl) labelEl.style.opacity = '';
      } else {
        pathEl.classList.add('dimmed');
        if (labelEl) labelEl.style.opacity = '0.15';
      }
    });
  }

  // Drawer Setup
  function setupDrawer() {
    const closeBtn = document.getElementById('closeDrawerBtn');
    if (closeBtn) {
      closeBtn.onclick = (e) => {
        e.stopPropagation();
        deselectDistrict();
      };
    }

    if (drawer) {
      drawer.addEventListener('wheel', (e) => {
        e.stopPropagation();
      }, { passive: true });
    }
  }

  // Legend Updater
  function updateLegend() {
    const minEl = document.getElementById('legendMinCount');
    const maxEl = document.getElementById('legendMaxCount');
    if (minEl) minEl.textContent = minUserCount;
    if (maxEl) maxEl.textContent = maxUserCount;
  }

  // Recalculate and re-color paths based on updated data/access
  function updateChoroplethColors() {
    computeDistrictUsers();
    districts.forEach(d => {
      const pathEl = document.getElementById('district-' + d.id);
      if (!pathEl) return;
      const norm = normalizeDistrictName(d.name);
      const count = districtUserCounts[norm] || 0;
      pathEl.style.setProperty('--district-fill', getDistrictFillColor(count));
      pathEl.style.setProperty('--district-stroke', getDistrictStrokeColor(count));
      pathEl.setAttribute('data-user-count', count);
    });
    updateLegend();
    if (selectedDistrict) {
      populateDrawer(selectedDistrict);
    }
  }

  // React to app.js data readiness and access updates
  window.onMapDataReady = function () {
    updateChoroplethColors();
  };

  document.addEventListener('appDataReady', () => {
    updateChoroplethColors();
  });

  setTimeout(() => {
    updateChoroplethColors();
  }, 400);

  // Standalone fallback: if after 1200ms no data loaded through app.js
  setTimeout(async () => {
    if (totalVisibleUsers === 0 && typeof window.getVisibleData !== 'function' && (!window.data || !window.data.length)) {
      try {
        const res = await fetch('database.php', { cache: 'no-store' });
        if (res.ok) {
          const json = await res.json();
          if (json && json.success && Array.isArray(json.data)) {
            window.data = json.data;
            updateChoroplethColors();
          }
        }
      } catch (_) {}
    }
  }, 1200);

  function parseCSVFallback(text) {
    const rows = [];
    let cur = '', row = [], inQ = false;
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
    return rows;
  }

  // Initialize once DOM is loaded or immediately if already ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
