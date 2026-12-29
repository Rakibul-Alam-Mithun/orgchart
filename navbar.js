(function() {
  // Per-user theme management (isolated per logged-in username + synced to server)
  const THEME_USER_PREFIX = 'orgchart_theme_user_';
  function getCurrentThemeUsername() {
    try {
      const u = sessionStorage.getItem('auth_username');
      return u ? String(u).trim() : '';
    } catch (_) {
      return '';
    }
  }
  function getSavedThemeForUser(username) {
    if (!username) return 'dark';
    try {
      const saved = localStorage.getItem(THEME_USER_PREFIX + username);
      if (saved === 'light' || saved === 'dark') return saved;
    } catch (_) {}
    return 'dark';
  }
  function saveThemeForUser(username, theme) {
    if (!username) return;
    try {
      localStorage.setItem(THEME_USER_PREFIX + username, theme);
    } catch (_) {}
  }
  function updateThemeButtonUI(theme) {
    const btn = document.getElementById('themeToggleBtn');
    if (!btn) return;
    const isLight = theme === 'light';
    const label = isLight ? 'Switch to Dark Mode' : 'Switch to Light Mode';
    btn.title = label;
    btn.setAttribute('aria-label', label);
    btn.setAttribute('aria-pressed', isLight ? 'true' : 'false');
  }
  window.__applyTheme = function(theme, persistToServer) {
    const normalized = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', normalized);
    const uname = getCurrentThemeUsername();
    if (uname) saveThemeForUser(uname, normalized);
    updateThemeButtonUI(normalized);
    document.dispatchEvent(new CustomEvent('themeChanged', { detail: { theme: normalized } }));
    if (persistToServer) {
      const body = new URLSearchParams();
      body.set('action', 'set_theme');
      body.set('theme', normalized);
      fetch('auth.php', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString()
      }).catch(() => {});
    }
  };
  window.__toggleTheme = function() {
    const current = document.documentElement.getAttribute('data-theme') || getSavedThemeForUser(getCurrentThemeUsername());
    window.__applyTheme(current === 'light' ? 'dark' : 'light', true);
  };
  // Instant 0ms apply using current session's username (defaults to dark if unknown)
  document.documentElement.setAttribute('data-theme', getSavedThemeForUser(getCurrentThemeUsername()));

  // Sync authoritative user theme from server
  fetch('auth.php?action=check', { credentials: 'same-origin' })
    .then(r => r.ok ? r.json() : null)
    .then(data => {
      if (data && data.authenticated && data.username) {
        try { sessionStorage.setItem('auth_username', String(data.username)); } catch (_) {}
        const serverTheme = (data.theme === 'light' || data.theme === 'dark') ? data.theme : 'dark';
        saveThemeForUser(String(data.username), serverTheme);
        window.__applyTheme(serverTheme, false);
      }
    })
    .catch(() => {});

  // Shared version.php promise so navbar.js, HTML script loaders, and app.js never make duplicate version.php requests
  let _versionPromise = null;
  window.__getVersionData = function(forceRefresh) {
    if (!forceRefresh && _versionPromise) return _versionPromise;
    _versionPromise = fetch('version.php', { cache: 'no-store' })
      .then(r => r.ok ? r.json() : null)
      .then(json => {
        if (json && json.versions) {
          try {
            localStorage.setItem('asset_versions_cache', JSON.stringify(json.versions));
            if (json.versions.style_css) localStorage.setItem('style_css_version', String(json.versions.style_css));
          } catch (_) {}
        }
        return json;
      })
      .catch(() => null);
    return _versionPromise;
  };

  window.__getCachedAssetVersion = function(key) {
    try {
      const raw = localStorage.getItem('asset_versions_cache');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed[key]) return String(parsed[key]);
      }
    } catch (_) {}
    return '';
  };

  // Style cache busting
  try {
    const cachedStyleV = localStorage.getItem('style_css_version');
    if (cachedStyleV) {
      document.querySelectorAll('link[rel="stylesheet"]').forEach(link => {
        if (link.href && link.href.includes('style.css') && !link.href.includes('?v=')) {
          link.href = 'style.css?v=' + cachedStyleV;
        }
      });
    }
  } catch (_) {}

  let resizeObserver = null;
  const updateToolbarHeight = () => {
    const toolbar = document.querySelector('.toolbar');
    if (toolbar) {
      document.documentElement.style.setProperty('--toolbar-height', `${toolbar.offsetHeight}px`);
      if (!resizeObserver) {
        resizeObserver = new ResizeObserver(() => {
          const tb = document.querySelector('.toolbar');
          if (tb) {
            document.documentElement.style.setProperty('--toolbar-height', `${tb.offsetHeight}px`);
          }
        });
        resizeObserver.observe(toolbar);
      }
    }
  };
  window.addEventListener('resize', updateToolbarHeight);
  document.addEventListener('DOMContentLoaded', updateToolbarHeight);

  const inject = (html) => {
    if (document.getElementById('navbarTitleText')) return; // Avoid duplicate injection
    
    const tempDiv = document.createElement('div');
    tempDiv.innerHTML = html;
    
    // If appContainer exists (like on index.html), inject inside it to fade in nicely
    const appContainer = document.getElementById('appContainer');
    const parent = appContainer || document.body;
    if (!parent) return;
    
    // Insert children in reverse order at the beginning of the parent
    const children = Array.from(tempDiv.childNodes);
    for (let i = children.length - 1; i >= 0; i--) {
      parent.insertBefore(children[i], parent.firstChild);
    }
    
    configureNavbar();
    updateToolbarHeight();
    // Dispatch custom event to notify other scripts that navbar is ready
    document.dispatchEvent(new CustomEvent('navbarLoaded'));
  };

  // 1. Instant 0ms synchronous navbar injection from localStorage cache if available
  let injectedSynchronously = false;
  try {
    const cachedHtml = localStorage.getItem('navbar_html_cache');
    if (cachedHtml && cachedHtml.includes('toolbar-btn theme-toggle-btn') && document.body) {
      inject(cachedHtml);
      injectedSynchronously = true;
    }
  } catch (_) {}

  const fetchNavbar = async (verOverride) => {
    try {
      const cachedNavV = verOverride || localStorage.getItem('navbar_html_version') || '';
      const url = cachedNavV ? `navbar.html?v=${cachedNavV}` : 'navbar.html';
      const res = await fetch(url, { cache: 'no-cache' });
      if (res.ok) {
        const html = await res.text();
        try { localStorage.setItem('navbar_html_cache', html); } catch (_) {}
        if (document.body) {
          inject(html);
        } else {
          const observer = new MutationObserver((mutations, obs) => {
            if (document.body) {
              inject(html);
              obs.disconnect();
            }
          });
          observer.observe(document.documentElement, { childList: true, subtree: true });
          document.addEventListener('DOMContentLoaded', () => inject(html));
        }
      }
    } catch (e) {
      console.error('Error loading navbar:', e);
    }
  };

  if (!injectedSynchronously) {
    fetchNavbar();
  }

  // 2. Background revalidation of style.css and navbar.html versions using shared promise
  (async function checkAssetsVersion() {
    try {
      const json = await window.__getVersionData();
      if (!json || !json.versions) return;
      
      // Check style version
      const styleV = json.versions.style_css ? String(json.versions.style_css) : '';
      if (styleV) {
        const localStyleV = localStorage.getItem('style_css_version');
        if (localStyleV !== styleV) {
          localStorage.setItem('style_css_version', styleV);
          document.querySelectorAll('link[rel="stylesheet"]').forEach(link => {
            if (link.href && link.href.includes('style.css')) {
              const url = new URL(link.href, window.location.origin);
              url.searchParams.set('v', styleV);
              link.href = url.toString();
            }
          });
        }
      }

      // Check navbar html version
      const navV = json.versions.navbar_html ? String(json.versions.navbar_html) : '';
      if (navV) {
        const localNavV = localStorage.getItem('navbar_html_version');
        const hasCachedHtml = !!localStorage.getItem('navbar_html_cache');
        if (localNavV !== navV || !hasCachedHtml) {
          localStorage.setItem('navbar_html_version', navV);
          const res = await fetch(`navbar.html?v=${navV}`, { cache: 'no-store' });
          if (res.ok) {
            const html = await res.text();
            try { localStorage.setItem('navbar_html_cache', html); } catch (_) {}
            const oldOverlay = document.getElementById('menuOverlay');
            if (oldOverlay) oldOverlay.remove();
            const oldToolbar = document.querySelector('.toolbar');
            if (oldToolbar) oldToolbar.remove();
            inject(html);
          }
        }
      }
    } catch (_) {}
  })();

  function configureNavbar() {
    const path = window.location.pathname;
    const page = path.substring(path.lastIndexOf('/') + 1) || 'index.html';
    
    // Immediately hydrate cached username if available in sessionStorage
    try {
      const cachedUser = sessionStorage.getItem('auth_username');
      const menuHeaderName = document.getElementById('menuHeaderName');
      if (cachedUser && menuHeaderName && (!menuHeaderName.textContent || menuHeaderName.textContent === 'User')) {
        menuHeaderName.textContent = cachedUser;
      }
    } catch (_) {}

    const titleText = document.getElementById('navbarTitleText');
    const searchContainer = document.getElementById('navbarSearchContainer');
    const searchIconBtn = document.getElementById('searchIconBtn');
    const undoBtn = document.getElementById('undoBtn');
    const redoBtn = document.getElementById('redoBtn');
    const navDropdownTrigger = document.getElementById('navDropdownTrigger');
    const navDropdownMenu = document.getElementById('navDropdownMenu');
    const navPageDropdown = document.getElementById('navPageDropdown');
    const navDropdownCurrentText = document.getElementById('navDropdownCurrentText');
    const themeToggleBtn = document.getElementById('themeToggleBtn');

    if (themeToggleBtn) {
      updateThemeButtonUI(document.documentElement.getAttribute('data-theme') || getSavedThemeForUser(getCurrentThemeUsername()));
      themeToggleBtn.onclick = () => window.__toggleTheme();
    }
    
    // Hide controls by default
    if (searchContainer) searchContainer.style.display = 'none';
    if (searchIconBtn) searchIconBtn.style.display = 'none';
    if (undoBtn) undoBtn.style.display = 'none';
    if (redoBtn) redoBtn.style.display = 'none';
    if (navPageDropdown) navPageDropdown.style.display = 'none';
    if (navDropdownMenu) navDropdownMenu.style.display = 'none';

    const isOrgChartSuitePage = (page === 'orgchart.html' || page === 'dashboard.html' || page === 'leave_state.html' || page === 'data.html' || page === 'map.html');
    
    // Show and configure page dropdown on all suite pages
    if (isOrgChartSuitePage) {
      document.body.classList.add('nav-suite-page');
      const toolbar = document.querySelector('.toolbar');
      if (toolbar) toolbar.classList.add('nav-suite-toolbar');
      if (navPageDropdown) {
        navPageDropdown.style.display = 'inline-block';
      }
      
      if (navDropdownTrigger) {
        navDropdownTrigger.onclick = (e) => {
          e.stopPropagation();
          if (navDropdownMenu) {
            const isHidden = (navDropdownMenu.style.display === 'none');
            navDropdownMenu.style.display = isHidden ? 'block' : 'none';
          }
        };
      }
      
      // Update dropdown current label
      if (navDropdownCurrentText) {
        if (page === 'orgchart.html') navDropdownCurrentText.textContent = 'Org Chart';
        else if (page === 'dashboard.html') navDropdownCurrentText.textContent = 'Dashboard';
        else if (page === 'leave_state.html') navDropdownCurrentText.textContent = 'Leave State';
        else if (page === 'data.html') navDropdownCurrentText.textContent = 'Data';
        else if (page === 'map.html') navDropdownCurrentText.textContent = 'Map';
      }
      
      // Highlight the active page in the dropdown menu
      const chartLink = document.getElementById('dropdownLinkChart');
      const dashboardLink = document.getElementById('dropdownLinkDashboard');
      const leaveStateLink = document.getElementById('dropdownLinkLeaveState');
      const dataLink = document.getElementById('dropdownLinkData');
      const mapLink = document.getElementById('dropdownLinkMap');
      
      if (chartLink) chartLink.classList.remove('active');
      if (dashboardLink) dashboardLink.classList.remove('active');
      if (leaveStateLink) leaveStateLink.classList.remove('active');
      if (dataLink) dataLink.classList.remove('active');
      if (mapLink) mapLink.classList.remove('active');
      
      if (page === 'orgchart.html' && chartLink) chartLink.classList.add('active');
      else if (page === 'dashboard.html' && dashboardLink) dashboardLink.classList.add('active');
      else if (page === 'leave_state.html' && leaveStateLink) leaveStateLink.classList.add('active');
      else if (page === 'data.html' && dataLink) dataLink.classList.add('active');
      else if (page === 'map.html' && mapLink) mapLink.classList.add('active');
      
      // Close dropdown when clicking outside
      document.addEventListener('click', (e) => {
        if (navDropdownMenu && navDropdownMenu.style.display === 'block') {
          if (!navDropdownMenu.contains(e.target) && !navDropdownTrigger.contains(e.target)) {
            navDropdownMenu.style.display = 'none';
          }
        }
      });
      
      // Page specific settings
      if (page === 'orgchart.html') {
        if (titleText) titleText.textContent = 'Org Chart';
        
        // Search toggle behavior
        if (searchIconBtn) {
          searchIconBtn.style.display = 'inline-flex';
          searchIconBtn.classList.remove('search-active');
          if (searchContainer) {
            searchContainer.style.display = 'inline-block';
            searchContainer.classList.remove('search-active');
          }
          
          const searchBox = document.getElementById('searchBox');
          const searchClearBtn = document.getElementById('searchClearBtn');
          
          // Toggle clear button on input
          if (searchBox && searchClearBtn) {
            searchBox.addEventListener('input', () => {
              searchClearBtn.style.display = (searchBox.value.trim() !== '') ? 'flex' : 'none';
            });
            
            searchClearBtn.onclick = (e) => {
              e.stopPropagation();
              searchBox.value = '';
              searchBox.dispatchEvent(new Event('input'));
              searchClearBtn.style.display = 'none';
              searchBox.focus();
            };
          }
          
          searchIconBtn.onclick = (e) => {
            e.stopPropagation();
            searchIconBtn.classList.add('search-active');
            if (toolbar) toolbar.classList.add('search-open');
            if (searchContainer) {
              searchContainer.classList.add('search-active');
              if (searchBox) {
                // Short timeout to allow CSS width transition to start so focus doesn't jump
                setTimeout(() => {
                  searchBox.focus();
                }, 50);
                searchClearBtn.style.display = (searchBox.value.trim() !== '') ? 'flex' : 'none';
              }
            }
          };
          
          document.addEventListener('click', (e) => {
            if (searchContainer && searchContainer.classList.contains('search-active')) {
              if (!searchContainer.contains(e.target) && !searchIconBtn.contains(e.target)) {
                // Collapse only if there is no text inside the search box
                if (searchBox && searchBox.value.trim() === '') {
                  searchContainer.classList.remove('search-active');
                  searchIconBtn.classList.remove('search-active');
                  if (toolbar) toolbar.classList.remove('search-open');
                }
              }
            }
          });
        }
        
        // Redirect hash queries for compatibility
        const handleHashView = () => {
          const hash = window.location.hash;
          if (hash === '#dashboard') {
            window.location.href = 'dashboard.html';
          } else if (hash === '#data') {
            window.location.href = 'data.html';
          } else if (hash === '#map') {
            window.location.href = 'map.html';
          }
        };
        handleHashView();
        window.addEventListener('hashchange', handleHashView);
      } else if (page === 'dashboard.html') {
        if (titleText) titleText.textContent = 'Dashboard';
      } else if (page === 'leave_state.html') {
        if (titleText) titleText.textContent = 'Leave State';
      } else if (page === 'data.html') {
        if (titleText) titleText.textContent = 'Data';
      } else if (page === 'map.html') {
        if (titleText) titleText.textContent = 'Map';
      }
    } else {
      // Non-suite pages
      if (page === 'feedback.html') {
        if (titleText) titleText.textContent = 'Feedback';
      } else if (page === 'knowledge.html') {
        if (titleText) titleText.textContent = 'Knowledge';
      } else if (page === 'setting.html') {
        if (titleText) titleText.textContent = 'Settings';
      } else if (page === 'profile.html') {
        if (titleText) titleText.textContent = 'User Profile';
      } else if (page === 'calendar.html') {
        if (titleText) titleText.textContent = 'Calendar';
      } else if (page === 'index.html') {
        if (titleText) titleText.textContent = 'OrgChart';
      }
    }
    
    // Hide active page menu link in the hamburger overlay
    const menuLinkHome = document.getElementById('menuLinkHome');
    const menuLinkOrgChart = document.getElementById('menuLinkOrgChart');
    const menuLinkCalendar = document.getElementById('menuLinkCalendar');
    const menuLinkKnowledge = document.getElementById('menuLinkKnowledge');
    const menuLinkSetting = document.getElementById('menuLinkSetting');
    const menuLinkFeedback = document.getElementById('menuLinkFeedback');
    
    if (page === 'index.html' && menuLinkHome) menuLinkHome.style.display = 'none';
    if ((page === 'orgchart.html' || page === 'dashboard.html' || page === 'data.html' || page === 'map.html') && menuLinkOrgChart) menuLinkOrgChart.style.display = 'none';
    if (page === 'calendar.html' && menuLinkCalendar) menuLinkCalendar.style.display = 'none';
    if (page === 'knowledge.html' && menuLinkKnowledge) menuLinkKnowledge.style.display = 'none';
    if (page === 'setting.html' && menuLinkSetting) menuLinkSetting.style.display = 'none';
    if (page === 'feedback.html' && menuLinkFeedback) menuLinkFeedback.style.display = 'none';
    
    // Bind hamburger menu events for all pages (handled uniformly here)
    const menuBtn = document.getElementById('menuBtn');
    const menuOverlay = document.getElementById('menuOverlay');
    const menuCloseBtn = document.getElementById('menuCloseBtn');
    if (menuBtn && menuOverlay) {
      menuBtn.onclick = (e) => {
        e.stopPropagation();
        menuOverlay.classList.toggle('active');
        menuBtn.classList.toggle('active');
      };

      if (menuCloseBtn) {
        menuCloseBtn.onclick = (e) => {
          e.stopPropagation();
          menuOverlay.classList.remove('active');
          menuBtn.classList.remove('active');
        };
      }
      
      document.onclick = (e) => {
        if (!menuOverlay.contains(e.target) && e.target !== menuBtn && !menuBtn.contains(e.target)) {
          menuOverlay.classList.remove('active');
          menuBtn.classList.remove('active');
        }
      };
      
      // Close menu when pressing Escape key
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          menuOverlay.classList.remove('active');
          menuBtn.classList.remove('active');
        }
      });
    }
    updateToolbarHeight();
  }
})();
