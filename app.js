(function () {
  'use strict';

  const CONFIG = window.HOME_INVENTORY_CONFIG || {};
  const STORAGE_KEYS = {
    API_URL: 'home_inventory_api_url',
    TOKEN: 'home_inventory_token',
    USER: 'home_inventory_user',
    VIEW_MODE: 'home_inventory_view_mode',
    STORAGE_MODE: 'home_inventory_storage_mode'
  };

  // Flexible semantic column matchers so any existing or future Google Sheet tab
  // automatically works as a structured Home Storage System
  const COL_MATCHERS = {
    container: /^(bag|bag\s*name|bag\s*\/?\s*container|container|box|suitcase|luggage|pouch|tote|bin|crate|trunk|pack|storage\s*unit)/i,
    item: /^(item|item\s*name|name|contents|what'?s\s*inside|stuff|things|description|product|title)/i,
    contents: /^(contents|items|what'?s\s*inside|inside|list|stuff)/i,
    location: /^(room|location|room\s*\/?\s*location|place|where|cupboard|closet|shelf|rack|drawer|zone|area|kept\s*at|stored\s*in)/i,
    category: /^(category|type|section|group|kind|tag|tags)/i,
    qty: /^(qty|quantity|count|nos|no\.|number|pcs|pieces)/i,
    owner: /^(owner|belongs\s*to|person|for|member|whose)/i,
    status: /^(status|state|condition|availability)/i,
    photo: /^(photo|image|img|picture|pic|drive|drive\s*link|photo\s*\/?\s*drive\s*link|link|url)/i,
    notes: /^(notes|note|remarks|comment|comments|details)/i,
    updated: /^(last\s*updated|updated|updated\s*at|date)/i
  };

  const state = {
    apiUrl: '',
    token: localStorage.getItem(STORAGE_KEYS.TOKEN) || '',
    user: safeJsonParse(localStorage.getItem(STORAGE_KEYS.USER)),
    pendingEmail: '',
    resendTimer: null,
    resendSeconds: 0,
    inventory: null,
    records: [], // Normalized storage records across all tabs
    activeTab: '__ALL__',
    storageMode: localStorage.getItem(STORAGE_KEYS.STORAGE_MODE) || 'containers', // 'containers' | 'locations' | 'items'
    drilldown: null, // { type: 'container' | 'location', key: string }
    searchQuery: '',
    filters: {
      location: '',
      container: '',
      category: '',
      owner: ''
    },
    viewMode: localStorage.getItem(STORAGE_KEYS.VIEW_MODE) || 'cards', // 'cards' | 'table'
    editingContext: null // { originalSheetName, sheetName, rowNumber, headers, prefill }
  };

  /* ==================== DOM REFS ==================== */
  const el = {
    setupView: document.getElementById('setup-view'),
    authView: document.getElementById('auth-view'),
    appView: document.getElementById('app-view'),

    setupSheetLink: document.getElementById('setup-sheet-link'),
    copyScriptBtn: document.getElementById('copy-script-btn'),
    setupForm: document.getElementById('setup-form'),
    apiUrlInput: document.getElementById('api-url-input'),

    familyPills: document.getElementById('family-pills'),
    authStepEmail: document.getElementById('auth-step-email'),
    authStepOtp: document.getElementById('auth-step-otp'),
    emailForm: document.getElementById('email-form'),
    emailInput: document.getElementById('email-input'),
    sendOtpBtn: document.getElementById('send-otp-btn'),
    otpEmailDisplay: document.getElementById('otp-email-display'),
    changeEmailBtn: document.getElementById('change-email-btn'),
    otpForm: document.getElementById('otp-form'),
    otpBoxes: Array.from(document.querySelectorAll('.otp-box')),
    verifyOtpBtn: document.getElementById('verify-otp-btn'),
    resendOtpBtn: document.getElementById('resend-otp-btn'),
    openSetupFromAuth: document.getElementById('open-setup-from-auth'),

    spreadsheetTitle: document.getElementById('spreadsheet-title'),
    syncStatus: document.getElementById('sync-status'),
    userBadge: document.getElementById('user-badge'),
    refreshBtn: document.getElementById('refresh-btn'),
    addItemBtn: document.getElementById('add-item-btn'),
    logoutBtn: document.getElementById('logout-btn'),

    kpiStrip: document.getElementById('kpi-strip'),
    modeButtons: Array.from(document.querySelectorAll('.mode-btn')),
    searchInput: document.getElementById('search-input'),
    clearSearchBtn: document.getElementById('clear-search-btn'),
    tabsBar: document.getElementById('tabs-bar'),
    newAreaBtn: document.getElementById('new-area-btn'),

    drilldownBar: document.getElementById('drilldown-bar'),
    drilldownBackBtn: document.getElementById('drilldown-back-btn'),
    drilldownTitle: document.getElementById('drilldown-title'),
    drilldownSub: document.getElementById('drilldown-sub'),
    drilldownCopyLinkBtn: document.getElementById('drilldown-copy-link-btn'),
    drilldownAddBtn: document.getElementById('drilldown-add-btn'),

    filtersBar: document.getElementById('filters-bar'),
    filterLocation: document.getElementById('filter-location'),
    filterContainer: document.getElementById('filter-container'),
    filterCategory: document.getElementById('filter-category'),
    filterOwner: document.getElementById('filter-owner'),
    layoutToggle: document.getElementById('layout-toggle'),
    viewCardsBtn: document.getElementById('view-cards-btn'),
    viewTableBtn: document.getElementById('view-table-btn'),

    statsStrip: document.getElementById('stats-strip'),
    loadingState: document.getElementById('loading-state'),
    emptyState: document.getElementById('empty-state'),
    emptyTitle: document.getElementById('empty-title'),
    emptySub: document.getElementById('empty-sub'),
    containersView: document.getElementById('containers-view'),
    locationsView: document.getElementById('locations-view'),
    cardsContainer: document.getElementById('cards-container'),
    tableContainer: document.getElementById('table-container'),

    itemModal: document.getElementById('item-modal'),
    modalTitle: document.getElementById('modal-title'),
    modalSheetRow: document.getElementById('modal-sheet-row'),
    modalSheetSelect: document.getElementById('modal-sheet-select'),
    modalFields: document.getElementById('modal-fields'),
    itemForm: document.getElementById('item-form'),
    modalCloseBtn: document.getElementById('modal-close-btn'),
    modalCancelBtn: document.getElementById('modal-cancel-btn'),
    modalDeleteBtn: document.getElementById('modal-delete-btn'),
    modalSaveBtn: document.getElementById('modal-save-btn'),

    areaModal: document.getElementById('area-modal'),
    areaForm: document.getElementById('area-form'),
    areaNameInput: document.getElementById('area-name-input'),
    areaCloseBtn: document.getElementById('area-close-btn'),
    areaCancelBtn: document.getElementById('area-cancel-btn'),
    areaCreateBtn: document.getElementById('area-create-btn'),
    presetChips: Array.from(document.querySelectorAll('.chip-btn')),

    lightboxModal: document.getElementById('lightbox-modal'),
    lightboxImg: document.getElementById('lightbox-img'),
    lightboxCaption: document.getElementById('lightbox-caption'),
    lightboxDriveLink: document.getElementById('lightbox-drive-link'),
    lightboxCloseBtn: document.getElementById('lightbox-close-btn'),

    toastContainer: document.getElementById('toast-container')
  };

  /* ==================== INIT ==================== */
  async function init() {
    resolveApiUrl();
    el.setupSheetLink.href = CONFIG.SPREADSHEET_URL || '#';
    renderFamilyPills();
    bindEvents();
    applyModeUI();
    applyViewModeUI();

    if (!state.apiUrl) {
      showView('setup');
      return;
    }

    if (state.token) {
      showView('app');
      updateUserBadge();
      const loaded = await loadInventory();
      if (!loaded && !state.token) {
        showView('auth');
      } else {
        applyHashDeepLink();
      }
    } else {
      showView('auth');
    }
  }

  function resolveApiUrl() {
    const params = new URLSearchParams(window.location.search);
    const paramApi = params.get('api');
    if (paramApi && /^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/i.test(paramApi.trim())) {
      localStorage.setItem(STORAGE_KEYS.API_URL, paramApi.trim());
      params.delete('api');
      const cleanUrl = window.location.pathname + (params.toString() ? '?' + params.toString() : '');
      window.history.replaceState({}, '', cleanUrl);
    }

    state.apiUrl =
      (CONFIG.APPS_SCRIPT_URL && CONFIG.APPS_SCRIPT_URL.trim()) ||
      localStorage.getItem(STORAGE_KEYS.API_URL) ||
      '';
  }

  function applyHashDeepLink() {
    const hash = window.location.hash || '';
    if (hash.startsWith('#bag=')) {
      const key = decodeURIComponent(hash.slice(5));
      if (key) {
        state.storageMode = 'containers';
        state.drilldown = { type: 'container', key: key };
        applyModeUI();
        renderWorkspace();
      }
    } else if (hash.startsWith('#room=')) {
      const key = decodeURIComponent(hash.slice(6));
      if (key) {
        state.storageMode = 'locations';
        state.drilldown = { type: 'location', key: key };
        applyModeUI();
        renderWorkspace();
      }
    }
  }

  function showView(view) {
    el.setupView.classList.toggle('hidden', view !== 'setup');
    el.authView.classList.toggle('hidden', view !== 'auth');
    el.appView.classList.toggle('hidden', view !== 'app');
  }

  /* ==================== API CLIENT ==================== */
  async function apiPost(payload) {
    if (!state.apiUrl) {
      throw new Error('Apps Script Web App URL is not configured.');
    }

    const res = await fetch(state.apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    });

    const text = await res.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      throw new Error('Unexpected response from Google Apps Script. Verify deployment access is "Anyone".');
    }

    if (data && data.authError) {
      clearSession();
      showView('auth');
      toast(data.error || 'Session expired. Please sign in again.', 'error');
      throw new Error(data.error || 'Session expired');
    }

    return data;
  }

  /* ==================== AUTH ==================== */
  function renderFamilyPills() {
    const members = CONFIG.FAMILY_MEMBERS || [];
    el.familyPills.innerHTML = '';
    members.forEach((m) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'family-pill';
      btn.innerHTML =
        '<span class="family-avatar">' + escapeHtml(m.initials || m.name[0]) + '</span>' +
        '<span class="family-name">' + escapeHtml(m.name) + '</span>';
      btn.addEventListener('click', () => {
        el.emailInput.value = m.email;
        document.querySelectorAll('.family-pill').forEach((p) => p.classList.remove('active'));
        btn.classList.add('active');
        el.emailInput.focus();
      });
      el.familyPills.appendChild(btn);
    });
  }

  async function handleRequestOtp(email) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail) return;

    setButtonLoading(el.sendOtpBtn, true, 'Sending OTP...');
    try {
      const data = await apiPost({ action: 'request_otp', email: cleanEmail });
      if (!data.ok) {
        toast(data.error || 'Failed to send OTP.', 'error');
        return;
      }
      state.pendingEmail = cleanEmail;
      el.otpEmailDisplay.textContent = cleanEmail;
      el.authStepEmail.classList.add('hidden');
      el.authStepOtp.classList.remove('hidden');
      clearOtpInputs();
      el.otpBoxes[0].focus();
      startResendCooldown(30);
      toast('6-digit OTP sent! Check your email inbox.', 'success');
    } catch (err) {
      toast(err.message || 'Network error while sending OTP.', 'error');
    } finally {
      setButtonLoading(el.sendOtpBtn, false, 'Send 6-Digit OTP');
    }
  }

  async function handleVerifyOtp() {
    const code = el.otpBoxes.map((b) => b.value.trim()).join('');
    if (code.length !== 6) {
      toast('Please enter all 6 digits.', 'error');
      return;
    }

    setButtonLoading(el.verifyOtpBtn, true, 'Verifying...');
    try {
      const data = await apiPost({
        action: 'verify_otp',
        email: state.pendingEmail,
        otp: code
      });
      if (!data.ok) {
        toast(data.error || 'Invalid OTP code.', 'error');
        clearOtpInputs();
        el.otpBoxes[0].focus();
        return;
      }

      state.token = data.token;
      state.user = data.user;
      localStorage.setItem(STORAGE_KEYS.TOKEN, state.token);
      localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(state.user));

      updateUserBadge();
      showView('app');
      toast('Welcome, ' + (state.user.name || state.user.email) + '!', 'success');
      await loadInventory();
      applyHashDeepLink();
    } catch (err) {
      toast(err.message || 'Verification failed.', 'error');
    } finally {
      setButtonLoading(el.verifyOtpBtn, false, 'Verify & Sign In');
    }
  }

  async function handleLogout() {
    const token = state.token;
    clearSession();
    showView('auth');
    el.authStepOtp.classList.add('hidden');
    el.authStepEmail.classList.remove('hidden');
    toast('Signed out.');
    if (token) {
      apiPost({ action: 'logout', token: token }).catch(() => {});
    }
  }

  function clearSession() {
    state.token = '';
    state.user = null;
    state.inventory = null;
    state.records = [];
    localStorage.removeItem(STORAGE_KEYS.TOKEN);
    localStorage.removeItem(STORAGE_KEYS.USER);
  }

  function updateUserBadge() {
    if (state.user) {
      el.userBadge.textContent = state.user.name || state.user.email;
    }
  }

  function clearOtpInputs() {
    el.otpBoxes.forEach((b) => (b.value = ''));
  }

  function startResendCooldown(seconds) {
    if (state.resendTimer) clearInterval(state.resendTimer);
    state.resendSeconds = seconds;
    el.resendOtpBtn.disabled = true;
    el.resendOtpBtn.textContent = 'Resend in ' + state.resendSeconds + 's';
    state.resendTimer = setInterval(() => {
      state.resendSeconds -= 1;
      if (state.resendSeconds <= 0) {
        clearInterval(state.resendTimer);
        el.resendOtpBtn.disabled = false;
        el.resendOtpBtn.textContent = 'Resend OTP';
      } else {
        el.resendOtpBtn.textContent = 'Resend in ' + state.resendSeconds + 's';
      }
    }, 1000);
  }

  /* ==================== SCHEMA ANALYSIS & NORMALIZATION ==================== */
  function analyzeSheetSchema(headers) {
    const map = {
      container: -1,
      item: -1,
      contents: -1,
      location: -1,
      category: -1,
      qty: -1,
      owner: -1,
      status: -1,
      photo: -1,
      notes: -1,
      updated: -1
    };

    headers.forEach((h, idx) => {
      const clean = String(h || '').trim();
      Object.keys(COL_MATCHERS).forEach((key) => {
        if (map[key] === -1 && COL_MATCHERS[key].test(clean)) {
          map[key] = idx;
        }
      });
    });

    // If no explicit item column, pick first column that isn't photo/location/qty
    if (map.item === -1) {
      for (let i = 0; i < headers.length; i++) {
        if (i !== map.photo && i !== map.location && i !== map.qty) {
          map.item = i;
          break;
        }
      }
    }
    return map;
  }

  function splitContentsList(rawText) {
    const text = String(rawText || '').trim();
    if (!text) return [];
    // Split on newlines, bullets, semicolons, or commas if it looks like a multi-item list
    if (/[\n•;]/.test(text) || (text.includes(',') && text.length > 18)) {
      return text
        .split(/[\n•;,]+/)
        .map((s) => s.replace(/^[-*\d.)\s]+/, '').trim())
        .filter(Boolean);
    }
    return [text];
  }

  function buildNormalizedRecords(inventory) {
    const records = [];
    const sheets = (inventory && inventory.sheets) || [];

    sheets.forEach((sheet) => {
      const schema = analyzeSheetSchema(sheet.headers);
      sheet._schema = schema;

      sheet.rows.forEach((row) => {
        const getVal = (colIdx) =>
          colIdx >= 0 ? String(row.values[colIdx] || '').trim() : '';

        const rawContainer = getVal(schema.container);
        const rawItem = getVal(schema.item);
        const rawContents = getVal(schema.contents);
        const rawLocation = getVal(schema.location);
        const rawCategory = getVal(schema.category);
        const rawQty = getVal(schema.qty);
        const rawOwner = getVal(schema.owner);
        const rawStatus = getVal(schema.status);
        const rawNotes = getVal(schema.notes);
        const drivePhoto = findFirstDriveLink(row);

        // Determine container name:
        // 1. Explicit Bag/Container column
        // 2. Else if sheet tab itself represents a bag/area, use Sheet Name (or first column if contents column exists)
        const containerName =
          rawContainer ||
          (schema.contents >= 0 && rawItem && schema.contents !== schema.item ? rawItem : '') ||
          sheet.name;

        const locationName = rawLocation || sheet.name;
        const title =
          rawItem ||
          rawContainer ||
          row.values.find((v) => String(v || '').trim() !== '') ||
          'Untitled Item';

        const parsedItems = rawContents
          ? splitContentsList(rawContents)
          : splitContentsList(title);

        const searchBlob = (
          sheet.name +
          ' ' +
          containerName +
          ' ' +
          locationName +
          ' ' +
          row.values.join(' ') +
          ' ' +
          (row.links || []).join(' ')
        ).toLowerCase();

        records.push({
          sheet: sheet,
          schema: schema,
          row: row,
          title: title,
          container: containerName,
          location: locationName,
          category: rawCategory,
          qty: rawQty,
          owner: rawOwner,
          status: rawStatus,
          notes: rawNotes,
          parsedItems: parsedItems,
          photo: drivePhoto,
          searchBlob: searchBlob
        });
      });
    });

    return records;
  }

  /* ==================== LOAD & RENDER ==================== */
  async function loadInventory() {
    el.loadingState.classList.remove('hidden');
    hideAllDataViews();

    try {
      const data = await apiPost({ action: 'get_inventory', token: state.token });
      if (!data.ok) {
        toast(data.error || 'Could not load storage data.', 'error');
        return false;
      }

      state.inventory = data;
      state.records = buildNormalizedRecords(data);

      el.spreadsheetTitle.textContent = data.spreadsheetName || 'Home Storage';
      const updatedTime = new Date(data.updatedAt || Date.now()).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit'
      });
      el.syncStatus.textContent = 'Synced at ' + updatedTime;

      const sheets = data.sheets || [];
      if (
        state.activeTab !== '__ALL__' &&
        !sheets.some((s) => s.name === state.activeTab)
      ) {
        state.activeTab = '__ALL__';
      }

      renderTabs();
      renderKpis();
      populateFilterSelects();
      renderWorkspace();
      return true;
    } catch (err) {
      toast(err.message || 'Failed to sync with Google Sheets.', 'error');
      return false;
    } finally {
      el.loadingState.classList.add('hidden');
    }
  }

  function hideAllDataViews() {
    el.containersView.classList.add('hidden');
    el.locationsView.classList.add('hidden');
    el.cardsContainer.classList.add('hidden');
    el.tableContainer.classList.add('hidden');
    el.emptyState.classList.add('hidden');
  }

  function getTabScopedRecords() {
    if (state.activeTab === '__ALL__') return state.records;
    return state.records.filter((r) => r.sheet.name === state.activeTab);
  }

  function getFilteredRecords() {
    const query = state.searchQuery.trim().toLowerCase();
    return getTabScopedRecords().filter((rec) => {
      if (state.drilldown) {
        if (state.drilldown.type === 'container' && rec.container !== state.drilldown.key) {
          return false;
        }
        if (state.drilldown.type === 'location' && rec.location !== state.drilldown.key) {
          return false;
        }
      }
      if (state.filters.location && rec.location !== state.filters.location) return false;
      if (state.filters.container && rec.container !== state.filters.container) return false;
      if (state.filters.category && rec.category !== state.filters.category) return false;
      if (state.filters.owner && rec.owner !== state.filters.owner) return false;
      if (query && !rec.searchBlob.includes(query)) return false;
      return true;
    });
  }

  function renderKpis() {
    const recs = getTabScopedRecords();
    const containers = new Set(recs.map((r) => r.container).filter(Boolean));
    const locations = new Set(recs.map((r) => r.location).filter(Boolean));
    const withPhotos = recs.filter((r) => Boolean(r.photo)).length;
    const totalEntries = recs.length;

    el.kpiStrip.innerHTML = '';

    const kpis = [
      {
        label: 'Bags & Containers',
        value: containers.size,
        sub: 'Click to browse bags',
        onClick: () => setStorageMode('containers')
      },
      {
        label: 'Rooms & Locations',
        value: locations.size,
        sub: 'Where things are kept',
        onClick: () => setStorageMode('locations')
      },
      {
        label: 'Stored Entries',
        value: totalEntries,
        sub: 'Across ' + ((state.inventory && state.inventory.sheets.length) || 0) + ' area(s)',
        onClick: () => setStorageMode('items')
      },
      {
        label: 'With Drive Photos',
        value: withPhotos,
        sub: 'Visual inventory',
        onClick: () => setStorageMode('containers')
      }
    ];

    kpis.forEach((k) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'kpi-card';
      btn.innerHTML =
        '<div class="kpi-label">' + escapeHtml(k.label) + '</div>' +
        '<div class="kpi-value">' + k.value + '</div>' +
        '<div class="kpi-sub">' + escapeHtml(k.sub) + '</div>';
      btn.addEventListener('click', k.onClick);
      el.kpiStrip.appendChild(btn);
    });
  }

  function renderTabs() {
    const sheets = (state.inventory && state.inventory.sheets) || [];
    el.tabsBar.innerHTML = '';

    el.tabsBar.appendChild(createTabButton('__ALL__', 'All Areas', state.records.length));
    sheets.forEach((sheet) => {
      el.tabsBar.appendChild(createTabButton(sheet.name, sheet.name, sheet.rows.length));
    });
  }

  function createTabButton(id, label, count) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tab-btn' + (state.activeTab === id ? ' active' : '');
    btn.innerHTML =
      '<span>' + escapeHtml(label) + '</span>' +
      '<span class="tab-count">' + count + '</span>';
    btn.addEventListener('click', () => {
      state.activeTab = id;
      state.drilldown = null;
      resetFilters();
      renderTabs();
      renderKpis();
      populateFilterSelects();
      renderWorkspace();
    });
    return btn;
  }

  function resetFilters() {
    state.filters = { location: '', container: '', category: '', owner: '' };
  }

  function populateFilterSelects() {
    const recs = getTabScopedRecords();
    fillSelect(el.filterLocation, 'All Locations', distinctSorted(recs.map((r) => r.location)), state.filters.location);
    fillSelect(el.filterContainer, 'All Bags / Containers', distinctSorted(recs.map((r) => r.container)), state.filters.container);
    fillSelect(el.filterCategory, 'All Categories', distinctSorted(recs.map((r) => r.category)), state.filters.category);
    fillSelect(el.filterOwner, 'All Owners', distinctSorted(recs.map((r) => r.owner)), state.filters.owner);
  }

  function fillSelect(selectEl, placeholder, values, current) {
    if (values.length < 2) {
      selectEl.classList.add('hidden');
      selectEl.innerHTML = '';
      return;
    }
    selectEl.classList.remove('hidden');
    selectEl.innerHTML =
      '<option value="">' + escapeHtml(placeholder) + '</option>' +
      values
        .map((v) => '<option value="' + escapeAttr(v) + '">' + escapeHtml(v) + '</option>')
        .join('');
    selectEl.value = current || '';
  }

  function renderWorkspace() {
    hideAllDataViews();

    const filtered = getFilteredRecords();
    const isDrilldown = Boolean(state.drilldown);

    // Drilldown header
    if (isDrilldown) {
      el.drilldownBar.classList.remove('hidden');
      const icon = state.drilldown.type === 'container' ? '🧳 ' : '📍 ';
      el.drilldownTitle.textContent = icon + state.drilldown.key;
      const locs = distinctSorted(filtered.map((r) => r.location));
      const bags = distinctSorted(filtered.map((r) => r.container));
      el.drilldownSub.textContent =
        state.drilldown.type === 'container'
          ? filtered.length + ' item(s)' + (locs.length ? ' • Located in ' + locs.join(', ') : '')
          : filtered.length + ' item(s) across ' + bags.length + ' bag(s) / container(s)';
      el.drilldownAddBtn.textContent =
        state.drilldown.type === 'container' ? '+ Add to Bag' : '+ Add in Room';
    } else {
      el.drilldownBar.classList.add('hidden');
    }

    // Show filters bar in All Items mode or inside a Drilldown
    const showItemList = state.storageMode === 'items' || isDrilldown;
    el.filtersBar.classList.toggle('hidden', !showItemList);

    // Stats strip
    el.statsStrip.innerHTML =
      '<span>Showing <strong>' + filtered.length + '</strong> entr' + (filtered.length === 1 ? 'y' : 'ies') + '</span>' +
      (CONFIG.SPREADSHEET_URL
        ? '<a href="' + escapeAttr(CONFIG.SPREADSHEET_URL) + '" target="_blank" rel="noopener">Open Google Sheet ↗</a>'
        : '');

    if (!filtered.length) {
      el.emptyState.classList.remove('hidden');
      el.emptyTitle.textContent = state.searchQuery ? 'Nothing found for "' + state.searchQuery + '"' : 'No items here yet';
      el.emptySub.textContent = state.searchQuery
        ? 'Try a shorter keyword or clear your filters.'
        : 'Click "+ Add Item" to start organizing your home storage.';
      return;
    }

    if (!isDrilldown && state.storageMode === 'containers') {
      renderContainersGrid(filtered);
    } else if (!isDrilldown && state.storageMode === 'locations') {
      renderLocationsGrid(filtered);
    } else {
      renderItemsView(filtered);
    }
  }

  /* ==================== VIEW 1: BAGS & CONTAINERS ==================== */
  function renderContainersGrid(records) {
    const groups = new Map();
    records.forEach((rec) => {
      const key = rec.container || 'Uncategorized';
      if (!groups.has(key)) {
        groups.set(key, {
          name: key,
          records: [],
          locations: new Set(),
          owners: new Set(),
          statuses: new Set(),
          sheets: new Set(),
          photo: null,
          previewItems: []
        });
      }
      const g = groups.get(key);
      g.records.push(rec);
      if (rec.location && rec.location !== key) g.locations.add(rec.location);
      if (rec.owner) g.owners.add(rec.owner);
      if (rec.status) g.statuses.add(rec.status);
      g.sheets.add(rec.sheet.name);
      if (!g.photo && rec.photo) g.photo = rec.photo;
      rec.parsedItems.forEach((item) => {
        if (item && item.toLowerCase() !== key.toLowerCase() && g.previewItems.length < 12) {
          g.previewItems.push(item);
        }
      });
    });

    const frag = document.createDocumentFragment();
    Array.from(groups.values())
      .sort((a, b) => a.name.localeCompare(b.name))
      .forEach((g) => {
        const card = document.createElement('article');
        card.className = 'container-card';

        // Photo area
        const photoDiv = document.createElement('div');
        photoDiv.className = 'container-photo';
        if (g.photo) {
          photoDiv.innerHTML =
            '<img loading="lazy" src="' + escapeAttr(g.photo.thumbUrl) + '" alt="' + escapeAttr(g.name) + '" />' +
            '<span class="container-photo-count">' + g.records.length + ' entr' + (g.records.length === 1 ? 'y' : 'ies') + '</span>';
          const img = photoDiv.querySelector('img');
          img.addEventListener('error', () => {
            photoDiv.innerHTML =
              '<span class="container-photo-placeholder">🧳</span>' +
              '<span class="container-photo-count">' + g.records.length + ' entr' + (g.records.length === 1 ? 'y' : 'ies') + '</span>';
          });
        } else {
          photoDiv.innerHTML =
            '<span class="container-photo-placeholder">🧳</span>' +
            '<span class="container-photo-count">' + g.records.length + ' entr' + (g.records.length === 1 ? 'y' : 'ies') + '</span>';
        }
        card.appendChild(photoDiv);

        // Body
        const body = document.createElement('div');
        body.className = 'container-body';

        const title = document.createElement('h3');
        title.className = 'container-title';
        title.textContent = g.name;
        body.appendChild(title);

        // Badges (Location, Owner, Status, Sheet)
        const badges = document.createElement('div');
        badges.className = 'badges-row';
        Array.from(g.locations).slice(0, 2).forEach((loc) => {
          badges.innerHTML += '<span class="badge badge-location">📍 ' + escapeHtml(loc) + '</span>';
        });
        Array.from(g.owners).slice(0, 2).forEach((o) => {
          badges.innerHTML += '<span class="badge badge-owner">👤 ' + escapeHtml(o) + '</span>';
        });
        Array.from(g.statuses).slice(0, 1).forEach((s) => {
          badges.innerHTML += '<span class="badge badge-status">' + escapeHtml(s) + '</span>';
        });
        if (state.activeTab === '__ALL__') {
          Array.from(g.sheets).slice(0, 1).forEach((sh) => {
            if (sh !== g.name) {
              badges.innerHTML += '<span class="badge badge-tab">' + escapeHtml(sh) + '</span>';
            }
          });
        }
        if (badges.innerHTML) body.appendChild(badges);

        // Preview chips of contents inside
        if (g.previewItems.length) {
          const chips = document.createElement('div');
          chips.className = 'preview-chips';
          const visible = g.previewItems.slice(0, 5);
          visible.forEach((it) => {
            const sp = document.createElement('span');
            sp.className = 'preview-chip';
            sp.textContent = it;
            chips.appendChild(sp);
          });
          if (g.previewItems.length > 5) {
            const more = document.createElement('span');
            more.className = 'preview-chip more';
            more.textContent = '+' + (g.previewItems.length - 5) + ' more';
            chips.appendChild(more);
          }
          body.appendChild(chips);
        }

        const footer = document.createElement('div');
        footer.className = 'container-footer';
        footer.innerHTML = '<span>Open container</span><span>&rarr;</span>';
        body.appendChild(footer);

        card.appendChild(body);
        card.addEventListener('click', () => {
          state.drilldown = { type: 'container', key: g.name };
          window.history.replaceState(null, '', '#bag=' + encodeURIComponent(g.name));
          renderWorkspace();
        });

        frag.appendChild(card);
      });

    el.containersView.innerHTML = '';
    el.containersView.appendChild(frag);
    el.containersView.classList.remove('hidden');
  }

  /* ==================== VIEW 2: ROOMS & LOCATIONS ==================== */
  function renderLocationsGrid(records) {
    const groups = new Map();
    records.forEach((rec) => {
      const key = rec.location || 'General Storage';
      if (!groups.has(key)) {
        groups.set(key, {
          name: key,
          records: [],
          containers: new Set()
        });
      }
      const g = groups.get(key);
      g.records.push(rec);
      if (rec.container) g.containers.add(rec.container);
    });

    const frag = document.createDocumentFragment();
    Array.from(groups.values())
      .sort((a, b) => a.name.localeCompare(b.name))
      .forEach((g) => {
        const card = document.createElement('article');
        card.className = 'location-card';

        const containerList = Array.from(g.containers).slice(0, 5);
        card.innerHTML =
          '<div class="location-head">' +
          '<h3 class="location-name">📍 ' + escapeHtml(g.name) + '</h3>' +
          '<span class="badge badge-tab">' + g.records.length + ' items</span>' +
          '</div>' +
          '<div class="location-meta">' +
          '<span>🧳 ' + g.containers.size + ' bag(s) / container(s)</span>' +
          '</div>' +
          '<div class="preview-chips">' +
          containerList.map((c) => '<span class="preview-chip">' + escapeHtml(c) + '</span>').join('') +
          (g.containers.size > 5
            ? '<span class="preview-chip more">+' + (g.containers.size - 5) + ' more</span>'
            : '') +
          '</div>';

        card.addEventListener('click', () => {
          state.drilldown = { type: 'location', key: g.name };
          window.history.replaceState(null, '', '#room=' + encodeURIComponent(g.name));
          renderWorkspace();
        });

        frag.appendChild(card);
      });

    el.locationsView.innerHTML = '';
    el.locationsView.appendChild(frag);
    el.locationsView.classList.remove('hidden');
  }

  /* ==================== VIEW 3: ITEMS (CARDS / TABLE) ==================== */
  function renderItemsView(records) {
    const singleSheet = new Set(records.map((r) => r.sheet.name)).size === 1;
    el.layoutToggle.classList.toggle('hidden', !singleSheet);

    if (state.viewMode === 'table' && singleSheet) {
      renderTable(records);
      el.tableContainer.classList.remove('hidden');
    } else {
      renderItemCards(records);
      el.cardsContainer.classList.remove('hidden');
    }
  }

  function renderItemCards(records) {
    const frag = document.createDocumentFragment();

    records.forEach((rec) => {
      const { sheet, row, schema } = rec;
      const card = document.createElement('article');
      card.className = 'item-card';

      if (rec.photo) {
        const photoWrap = document.createElement('div');
        photoWrap.className = 'item-photo-wrap';
        photoWrap.innerHTML =
          '<img loading="lazy" src="' + escapeAttr(rec.photo.thumbUrl) + '" alt="Item photo" />' +
          '<span class="item-photo-badge">Drive Photo</span>';
        const img = photoWrap.querySelector('img');
        img.addEventListener('error', () => photoWrap.classList.add('hidden'));
        photoWrap.addEventListener('click', () => {
          openLightbox(rec.photo.largeUrl, rec.photo.viewUrl, rec.title);
        });
        card.appendChild(photoWrap);
      }

      const body = document.createElement('div');
      body.className = 'item-body';

      body.innerHTML =
        '<div class="item-header">' +
        '<h3 class="item-title">' + escapeHtml(rec.title) + '</h3>' +
        (rec.qty ? '<span class="badge badge-tab">Qty: ' + escapeHtml(rec.qty) + '</span>' : '') +
        '</div>';

      // Structured badges (Bag, Location, Owner, Status)
      const badges = document.createElement('div');
      badges.className = 'badges-row';
      if (rec.container && rec.container !== rec.title) {
        badges.innerHTML += '<span class="badge badge-tab">🧳 ' + escapeHtml(rec.container) + '</span>';
      }
      if (rec.location && rec.location !== rec.container) {
        badges.innerHTML += '<span class="badge badge-location">📍 ' + escapeHtml(rec.location) + '</span>';
      }
      if (rec.owner) {
        badges.innerHTML += '<span class="badge badge-owner">👤 ' + escapeHtml(rec.owner) + '</span>';
      }
      if (rec.status) {
        badges.innerHTML += '<span class="badge badge-status">' + escapeHtml(rec.status) + '</span>';
      }
      if (badges.innerHTML) body.appendChild(badges);

      // If contents column has multiple items, show as clean chips
      if (schema.contents >= 0 && rec.parsedItems.length > 1) {
        const chips = document.createElement('div');
        chips.className = 'item-contents-list';
        rec.parsedItems.forEach((it) => {
          const sp = document.createElement('span');
          sp.className = 'preview-chip';
          sp.textContent = it;
          chips.appendChild(sp);
        });
        body.appendChild(chips);
      }

      // Remaining non-empty fields
      const fieldsWrap = document.createElement('div');
      fieldsWrap.className = 'item-fields';
      const skipCols = new Set([schema.item, schema.container, schema.location, schema.owner, schema.status, schema.qty]);
      if (schema.contents >= 0 && rec.parsedItems.length > 1) skipCols.add(schema.contents);

      sheet.headers.forEach((header, idx) => {
        if (skipCols.has(idx)) return;
        const val = String(row.values[idx] || '').trim();
        const link = (row.links && row.links[idx]) || '';
        if (!val && !link) return;

        const fieldRow = document.createElement('div');
        fieldRow.className = 'item-field';
        const keySpan = document.createElement('span');
        keySpan.className = 'item-field-key';
        keySpan.textContent = header;

        const valSpan = document.createElement('span');
        valSpan.className = 'item-field-val';
        if (link) {
          const a = document.createElement('a');
          a.href = link;
          a.target = '_blank';
          a.rel = 'noopener';
          a.textContent = val && !/^https?:\/\//i.test(val) ? val + ' ↗' : 'Open Link ↗';
          valSpan.appendChild(a);
        } else {
          valSpan.textContent = val;
        }

        fieldRow.appendChild(keySpan);
        fieldRow.appendChild(valSpan);
        fieldsWrap.appendChild(fieldRow);
      });

      if (fieldsWrap.children.length) body.appendChild(fieldsWrap);

      const actions = document.createElement('div');
      actions.className = 'item-actions';

      const areaSpan = document.createElement('span');
      areaSpan.className = 'muted';
      areaSpan.style.fontSize = '0.74rem';
      areaSpan.textContent = sheet.name;
      actions.appendChild(areaSpan);

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-secondary btn-sm';
      editBtn.textContent = 'Edit / Move';
      editBtn.addEventListener('click', () => openItemModal(sheet, row, null));
      actions.appendChild(editBtn);

      body.appendChild(actions);
      card.appendChild(body);
      frag.appendChild(card);
    });

    el.cardsContainer.innerHTML = '';
    el.cardsContainer.appendChild(frag);
  }

  function renderTable(records) {
    const sheet = records[0].sheet;
    const table = document.createElement('table');
    table.className = 'data-table';

    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    sheet.headers.forEach((h) => {
      const th = document.createElement('th');
      th.textContent = h;
      headRow.appendChild(th);
    });
    const actionTh = document.createElement('th');
    actionTh.textContent = 'Actions';
    headRow.appendChild(actionTh);
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    records.forEach(({ row }) => {
      const tr = document.createElement('tr');
      sheet.headers.forEach((_, idx) => {
        const td = document.createElement('td');
        const val = String(row.values[idx] || '').trim();
        const link = (row.links && row.links[idx]) || '';
        const driveId = extractDriveFileId(link || val);

        if (driveId) {
          const thumb = document.createElement('img');
          thumb.className = 'table-thumb';
          thumb.loading = 'lazy';
          thumb.src = 'https://drive.google.com/thumbnail?id=' + driveId + '&sz=w200';
          thumb.alt = 'Drive preview';
          thumb.addEventListener('click', () => {
            openLightbox(
              'https://drive.google.com/thumbnail?id=' + driveId + '&sz=w1200',
              link || 'https://drive.google.com/file/d/' + driveId + '/view',
              row.values[0] || sheet.name
            );
          });
          thumb.addEventListener('error', () => {
            td.innerHTML =
              '<a href="' + escapeAttr(link || val) + '" target="_blank" rel="noopener">Open Drive ↗</a>';
          });
          td.appendChild(thumb);
        } else if (link) {
          td.innerHTML =
            '<a href="' +
            escapeAttr(link) +
            '" target="_blank" rel="noopener">' +
            escapeHtml(val && !/^https?:\/\//i.test(val) ? val : 'Open ↗') +
            '</a>';
        } else {
          td.textContent = val;
        }
        tr.appendChild(td);
      });

      const actionTd = document.createElement('td');
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-ghost btn-sm';
      editBtn.textContent = 'Edit';
      editBtn.addEventListener('click', () => openItemModal(sheet, row, null));
      actionTd.appendChild(editBtn);
      tr.appendChild(actionTd);
      tbody.appendChild(tr);
    });

    table.appendChild(tbody);
    el.tableContainer.innerHTML = '';
    el.tableContainer.appendChild(table);
  }

  /* ==================== ADD / EDIT / MOVE ITEM MODAL ==================== */
  function openItemModal(sheet, row, prefill) {
    const sheets = (state.inventory && state.inventory.sheets) || [];
    if (!sheets.length) {
      toast('Create a storage area first.', 'error');
      return;
    }

    const targetSheet =
      sheet ||
      sheets.find((s) => s.name === state.activeTab) ||
      sheets[0];

    const isEdit = Boolean(row);
    state.editingContext = {
      originalSheetName: targetSheet.name,
      sheetName: targetSheet.name,
      rowNumber: isEdit ? row.rowNumber : null,
      rowValues: isEdit ? row.values.slice() : null,
      prefill: prefill || null
    };

    el.modalTitle.textContent = isEdit ? 'Edit / Move Item' : 'Add Item to Storage';
    el.modalDeleteBtn.classList.toggle('hidden', !isEdit);

    // Populate storage area selector
    el.modalSheetSelect.innerHTML = sheets
      .map((s) => '<option value="' + escapeAttr(s.name) + '">' + escapeHtml(s.name) + '</option>')
      .join('');
    el.modalSheetSelect.value = targetSheet.name;
    el.modalSheetRow.classList.toggle('hidden', sheets.length < 2);

    renderModalFields(targetSheet, isEdit ? row.values : null, prefill);
    el.itemModal.classList.remove('hidden');

    const firstInput = el.modalFields.querySelector('input');
    if (firstInput) firstInput.focus();
  }

  function renderModalFields(sheet, existingValues, prefill) {
    el.modalFields.innerHTML = '';
    const schema = sheet._schema || analyzeSheetSchema(sheet.headers);

    // Build autocomplete suggestions from existing records
    const suggestions = {
      container: distinctSorted(state.records.map((r) => r.container)),
      location: distinctSorted(state.records.map((r) => r.location)),
      category: distinctSorted(state.records.map((r) => r.category)),
      owner: distinctSorted(
        state.records.map((r) => r.owner).concat(['Shrut', 'Nishith Sanghvi', 'Mom', 'Shared'])
      ),
      status: distinctSorted(
        state.records.map((r) => r.status).concat(['In Storage', 'In Use', 'Packed', 'Lent Out', 'Donate'])
      )
    };

    sheet.headers.forEach((header, idx) => {
      const wrap = document.createElement('div');
      wrap.className = 'stack-sm';
      const label = document.createElement('label');
      label.className = 'field-label';
      label.textContent = header;

      const input = document.createElement('input');
      input.className = 'input';
      input.type = 'text';
      input.name = 'col_' + idx;
      input.placeholder = 'Enter ' + header;

      let value = existingValues ? String(existingValues[idx] || '') : '';
      if (!existingValues && prefill) {
        if (idx === schema.container && prefill.container) value = prefill.container;
        if (idx === schema.location && prefill.location) value = prefill.location;
      }
      if (idx === schema.updated && !value) {
        value = new Date().toISOString().slice(0, 10);
      }
      input.value = value;

      // Attach datalist autocomplete if column matches known structured types
      let listKey = '';
      if (idx === schema.container) listKey = 'container';
      else if (idx === schema.location) listKey = 'location';
      else if (idx === schema.category) listKey = 'category';
      else if (idx === schema.owner) listKey = 'owner';
      else if (idx === schema.status) listKey = 'status';

      if (listKey && suggestions[listKey] && suggestions[listKey].length) {
        const listId = 'dl_' + listKey + '_' + idx;
        input.setAttribute('list', listId);
        const dl = document.createElement('datalist');
        dl.id = listId;
        suggestions[listKey].forEach((opt) => {
          const o = document.createElement('option');
          o.value = opt;
          dl.appendChild(o);
        });
        wrap.appendChild(dl);
      }

      wrap.appendChild(label);
      wrap.appendChild(input);
      el.modalFields.appendChild(wrap);
    });
  }

  function closeItemModal() {
    el.itemModal.classList.add('hidden');
    state.editingContext = null;
  }

  async function handleSaveItem(e) {
    e.preventDefault();
    if (!state.editingContext) return;

    const sheets = (state.inventory && state.inventory.sheets) || [];
    const selectedSheetName = el.modalSheetSelect.value || state.editingContext.sheetName;
    const targetSheet = sheets.find((s) => s.name === selectedSheetName);
    if (!targetSheet) return;

    const schema = targetSheet._schema || analyzeSheetSchema(targetSheet.headers);
    const values = targetSheet.headers.map((_, idx) => {
      const input = el.modalFields.querySelector('input[name="col_' + idx + '"]');
      let v = input ? input.value.trim() : '';
      if (idx === schema.updated) {
        v = new Date().toISOString().slice(0, 10);
      }
      return v;
    });

    const isEdit = Boolean(state.editingContext.rowNumber);
    const isMoved = isEdit && selectedSheetName !== state.editingContext.originalSheetName;

    setButtonLoading(el.modalSaveBtn, true, 'Saving...');
    try {
      let data;
      if (isMoved) {
        data = await apiPost({
          action: 'move_row',
          token: state.token,
          fromSheet: state.editingContext.originalSheetName,
          toSheet: selectedSheetName,
          rowNumber: state.editingContext.rowNumber,
          values: values
        });
      } else {
        data = await apiPost({
          action: isEdit ? 'update_row' : 'add_row',
          token: state.token,
          sheetName: selectedSheetName,
          rowNumber: state.editingContext.rowNumber,
          values: values
        });
      }

      if (!data.ok) {
        toast(data.error || 'Failed to save item.', 'error');
        return;
      }

      closeItemModal();
      toast(
        isMoved
          ? 'Moved to ' + selectedSheetName + '!'
          : isEdit
          ? 'Item updated!'
          : 'Item added to ' + selectedSheetName + '!',
        'success'
      );
      await loadInventory();
    } catch (err) {
      toast(err.message || 'Save failed.', 'error');
    } finally {
      setButtonLoading(el.modalSaveBtn, false, 'Save');
    }
  }

  async function handleDeleteItem() {
    if (!state.editingContext || !state.editingContext.rowNumber) return;
    if (!window.confirm('Delete this item from your Google Sheet?')) return;

    setButtonLoading(el.modalDeleteBtn, true, 'Deleting...');
    try {
      const data = await apiPost({
        action: 'delete_row',
        token: state.token,
        sheetName: state.editingContext.originalSheetName,
        rowNumber: state.editingContext.rowNumber
      });
      if (!data.ok) {
        toast(data.error || 'Failed to delete item.', 'error');
        return;
      }
      closeItemModal();
      toast('Item deleted.', 'success');
      await loadInventory();
    } catch (err) {
      toast(err.message || 'Delete failed.', 'error');
    } finally {
      setButtonLoading(el.modalDeleteBtn, false, 'Delete');
    }
  }

  /* ==================== NEW STORAGE AREA MODAL ==================== */
  function openAreaModal() {
    el.areaNameInput.value = '';
    el.areaModal.classList.remove('hidden');
    el.areaNameInput.focus();
  }

  function closeAreaModal() {
    el.areaModal.classList.add('hidden');
  }

  async function handleCreateArea(e) {
    e.preventDefault();
    const name = el.areaNameInput.value.trim();
    if (!name) return;

    setButtonLoading(el.areaCreateBtn, true, 'Creating...');
    try {
      const data = await apiPost({
        action: 'create_sheet',
        token: state.token,
        name: name
      });
      if (!data.ok) {
        toast(data.error || 'Could not create storage area.', 'error');
        return;
      }
      closeAreaModal();
      state.activeTab = name;
      state.drilldown = null;
      toast('Storage area "' + name + '" created!', 'success');
      await loadInventory();
    } catch (err) {
      toast(err.message || 'Failed to create area.', 'error');
    } finally {
      setButtonLoading(el.areaCreateBtn, false, 'Create Area');
    }
  }

  /* ==================== DRIVE & LIGHTBOX ==================== */
  function extractDriveFileId(url) {
    if (!url || typeof url !== 'string') return '';
    const patterns = [
      /drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]{10,})/,
      /drive\.google\.com\/open\?id=([a-zA-Z0-9_-]{10,})/,
      /drive\.google\.com\/uc\?(?:export=[^&]+&)?id=([a-zA-Z0-9_-]{10,})/,
      /lh3\.googleusercontent\.com\/d\/([a-zA-Z0-9_-]{10,})/
    ];
    for (let i = 0; i < patterns.length; i++) {
      const m = url.match(patterns[i]);
      if (m && m[1]) return m[1];
    }
    return '';
  }

  function findFirstDriveLink(row) {
    const candidates = [].concat(row.links || [], row.values || []);
    for (let i = 0; i < candidates.length; i++) {
      const id = extractDriveFileId(candidates[i]);
      if (id) {
        return {
          id: id,
          thumbUrl: 'https://drive.google.com/thumbnail?id=' + id + '&sz=w600',
          largeUrl: 'https://drive.google.com/thumbnail?id=' + id + '&sz=w1400',
          viewUrl: 'https://drive.google.com/file/d/' + id + '/view'
        };
      }
    }
    return null;
  }

  function openLightbox(imgUrl, driveUrl, caption) {
    el.lightboxImg.src = imgUrl;
    el.lightboxDriveLink.href = driveUrl;
    el.lightboxCaption.textContent = caption || '';
    el.lightboxModal.classList.remove('hidden');
  }

  function closeLightbox() {
    el.lightboxModal.classList.add('hidden');
    el.lightboxImg.src = '';
  }

  /* ==================== MODE & VIEW SWITCHING ==================== */
  function setStorageMode(mode) {
    state.storageMode = mode;
    state.drilldown = null;
    localStorage.setItem(STORAGE_KEYS.STORAGE_MODE, mode);
    if (window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    applyModeUI();
    renderWorkspace();
  }

  function applyModeUI() {
    el.modeButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mode === state.storageMode);
    });
  }

  function setViewMode(mode) {
    state.viewMode = mode;
    localStorage.setItem(STORAGE_KEYS.VIEW_MODE, mode);
    applyViewModeUI();
    renderWorkspace();
  }

  function applyViewModeUI() {
    el.viewCardsBtn.classList.toggle('active', state.viewMode === 'cards');
    el.viewTableBtn.classList.toggle('active', state.viewMode === 'table');
  }

  /* ==================== EVENTS ==================== */
  function bindEvents() {
    el.setupForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const url = el.apiUrlInput.value.trim();
      if (!/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/i.test(url)) {
        toast('Please enter a valid Google Apps Script Web App URL ending in /exec', 'error');
        return;
      }
      state.apiUrl = url;
      localStorage.setItem(STORAGE_KEYS.API_URL, url);
      toast('Endpoint saved! You can now sign in with Email OTP.', 'success');
      showView('auth');
    });

    el.copyScriptBtn.addEventListener('click', async () => {
      try {
        const res = await fetch('apps-script/Code.gs');
        const code = await res.text();
        await navigator.clipboard.writeText(code);
        toast('Code.gs copied to clipboard!', 'success');
      } catch (e) {
        toast('Click "View Code.gs" to copy manually.', 'error');
      }
    });

    el.openSetupFromAuth.addEventListener('click', () => {
      el.apiUrlInput.value = state.apiUrl || '';
      showView('setup');
    });

    // Auth
    el.emailForm.addEventListener('submit', (e) => {
      e.preventDefault();
      handleRequestOtp(el.emailInput.value);
    });

    el.changeEmailBtn.addEventListener('click', () => {
      el.authStepOtp.classList.add('hidden');
      el.authStepEmail.classList.remove('hidden');
      el.emailInput.focus();
    });

    el.resendOtpBtn.addEventListener('click', () => handleRequestOtp(state.pendingEmail));

    el.otpForm.addEventListener('submit', (e) => {
      e.preventDefault();
      handleVerifyOtp();
    });

    el.otpBoxes.forEach((box, idx) => {
      box.addEventListener('input', (e) => {
        const digits = e.target.value.replace(/\D/g, '');
        if (!digits) {
          e.target.value = '';
          return;
        }
        if (digits.length > 1) {
          fillOtpFromString(digits);
          return;
        }
        e.target.value = digits[0];
        if (idx < el.otpBoxes.length - 1) {
          el.otpBoxes[idx + 1].focus();
        } else if (el.otpBoxes.every((b) => b.value.length === 1)) {
          handleVerifyOtp();
        }
      });

      box.addEventListener('keydown', (e) => {
        if (e.key === 'Backspace' && !box.value && idx > 0) {
          el.otpBoxes[idx - 1].focus();
        }
      });

      box.addEventListener('paste', (e) => {
        e.preventDefault();
        const pasted = (e.clipboardData || window.clipboardData).getData('text').replace(/\D/g, '');
        if (pasted) fillOtpFromString(pasted);
      });
    });

    // Mode nav
    el.modeButtons.forEach((btn) => {
      btn.addEventListener('click', () => setStorageMode(btn.dataset.mode));
    });

    // Topbar
    el.refreshBtn.addEventListener('click', () => loadInventory());
    el.addItemBtn.addEventListener('click', () => openItemModal(null, null, null));
    el.logoutBtn.addEventListener('click', () => handleLogout());
    el.newAreaBtn.addEventListener('click', () => openAreaModal());

    // Search
    el.searchInput.addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      el.clearSearchBtn.classList.toggle('hidden', !state.searchQuery);
      renderWorkspace();
    });

    el.clearSearchBtn.addEventListener('click', () => {
      state.searchQuery = '';
      el.searchInput.value = '';
      el.clearSearchBtn.classList.add('hidden');
      renderWorkspace();
    });

    // Drilldown
    el.drilldownBackBtn.addEventListener('click', () => {
      state.drilldown = null;
      if (window.location.hash) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
      renderWorkspace();
    });

    el.drilldownCopyLinkBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(window.location.href);
        toast('Direct link copied! Great for sharing or QR labels.', 'success');
      } catch (e) {
        toast('Link: ' + window.location.href);
      }
    });

    el.drilldownAddBtn.addEventListener('click', () => {
      if (!state.drilldown) return openItemModal(null, null, null);
      const prefill =
        state.drilldown.type === 'container'
          ? { container: state.drilldown.key }
          : { location: state.drilldown.key };
      // If all items in this drilldown belong to one sheet, open that sheet
      const matching = getFilteredRecords();
      const targetSheet = matching.length ? matching[0].sheet : null;
      if (state.drilldown.type === 'container' && matching.length && matching[0].location) {
        prefill.location = matching[0].location;
      }
      openItemModal(targetSheet, null, prefill);
    });

    // Filters
    el.filterLocation.addEventListener('change', (e) => {
      state.filters.location = e.target.value;
      renderWorkspace();
    });
    el.filterContainer.addEventListener('change', (e) => {
      state.filters.container = e.target.value;
      renderWorkspace();
    });
    el.filterCategory.addEventListener('change', (e) => {
      state.filters.category = e.target.value;
      renderWorkspace();
    });
    el.filterOwner.addEventListener('change', (e) => {
      state.filters.owner = e.target.value;
      renderWorkspace();
    });

    el.viewCardsBtn.addEventListener('click', () => setViewMode('cards'));
    el.viewTableBtn.addEventListener('click', () => setViewMode('table'));

    // Item Modal
    el.modalSheetSelect.addEventListener('change', () => {
      if (!state.editingContext) return;
      const sheets = (state.inventory && state.inventory.sheets) || [];
      const nextSheet = sheets.find((s) => s.name === el.modalSheetSelect.value);
      if (nextSheet) {
        state.editingContext.sheetName = nextSheet.name;
        renderModalFields(nextSheet, state.editingContext.rowValues, state.editingContext.prefill);
      }
    });

    el.itemForm.addEventListener('submit', handleSaveItem);
    el.modalCloseBtn.addEventListener('click', closeItemModal);
    el.modalCancelBtn.addEventListener('click', closeItemModal);
    el.modalDeleteBtn.addEventListener('click', handleDeleteItem);
    el.itemModal.addEventListener('click', (e) => {
      if (e.target === el.itemModal) closeItemModal();
    });

    // Area Modal
    el.areaForm.addEventListener('submit', handleCreateArea);
    el.areaCloseBtn.addEventListener('click', closeAreaModal);
    el.areaCancelBtn.addEventListener('click', closeAreaModal);
    el.areaModal.addEventListener('click', (e) => {
      if (e.target === el.areaModal) closeAreaModal();
    });
    el.presetChips.forEach((chip) => {
      chip.addEventListener('click', () => {
        el.areaNameInput.value = chip.dataset.preset;
        el.areaNameInput.focus();
      });
    });

    // Lightbox
    el.lightboxCloseBtn.addEventListener('click', closeLightbox);
    el.lightboxModal.addEventListener('click', (e) => {
      if (e.target === el.lightboxModal) closeLightbox();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeItemModal();
        closeAreaModal();
        closeLightbox();
      }
    });
  }

  function fillOtpFromString(str) {
    const digits = str.slice(0, 6).split('');
    el.otpBoxes.forEach((b, i) => {
      b.value = digits[i] || '';
    });
    if (digits.length === 6) {
      el.otpBoxes[5].focus();
      handleVerifyOtp();
    } else if (digits.length > 0) {
      el.otpBoxes[Math.min(digits.length, 5)].focus();
    }
  }

  /* ==================== UTILS ==================== */
  function distinctSorted(arr) {
    return Array.from(new Set(arr.map((v) => String(v || '').trim()).filter(Boolean))).sort((a, b) =>
      a.localeCompare(b)
    );
  }

  function setButtonLoading(btn, loading, label) {
    btn.disabled = loading;
    btn.textContent = label;
  }

  function toast(message, type) {
    const div = document.createElement('div');
    div.className = 'toast' + (type ? ' ' + type : '');
    div.textContent = message;
    el.toastContainer.appendChild(div);
    setTimeout(() => {
      div.style.opacity = '0';
      setTimeout(() => div.remove(), 220);
    }, 3600);
  }

  function safeJsonParse(str) {
    try {
      return str ? JSON.parse(str) : null;
    } catch (e) {
      return null;
    }
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function escapeAttr(str) {
    return escapeHtml(str).replace(/'/g, '&#39;');
  }

  init();
})();
