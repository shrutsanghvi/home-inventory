(function () {
  'use strict';

  const CONFIG = window.HOME_INVENTORY_CONFIG || {};
  const STORAGE_KEYS = {
    API_URL: 'home_inventory_api_url',
    TOKEN: 'home_inventory_token',
    USER: 'home_inventory_user',
    VIEW_MODE: 'home_inventory_view_mode',
    STORAGE_MODE: 'home_inventory_storage_mode_v2',
    LIKED_CONTAINERS: 'home_inventory_liked_containers',
    CUSTOM_LOCATIONS: 'home_inventory_custom_locations'
  };

  const COLUMN_TEMPLATES = {
    bags: [
      'Bag ID',
      'Bag Name / Description',
      'Location',
      'Category',
      'Items Inside',
      'Photo / Visual Notes',
      'Last Updated',
      'Notes',
      'Open / Extra Photo'
    ],
    clothes: [
      'Item ID',
      'Clothing / Outfit',
      'Location',
      'Wardrobe / Bag',
      'Season / Category',
      'Owner',
      'Status',
      'Photo',
      'Notes',
      'Last Updated'
    ],
    documents: [
      'Doc ID',
      'Document Name',
      'Location',
      'Folder / Box',
      'Category',
      'Owner',
      'Expiry / Date',
      'Scan / Drive Link',
      'Notes',
      'Last Updated'
    ],
    general: [
      'Item ID',
      'Item Name',
      'Location',
      'Container / Box',
      'Category',
      'Qty',
      'Owner',
      'Status',
      'Photo',
      'Notes',
      'Last Updated'
    ]
  };

  const COL_MATCHERS = {
    bagId: /^(bag\s*id|item\s*id|doc\s*id|container\s*id|box\s*id|id|code|tag|ref)$/i,
    container: /^(bag\s*id|bag|bag\s*name(\s*\/?\s*description)?|bag\s*\/?\s*(container|wardrobe)|container|box|suitcase|luggage|pouch|tote|bin|crate|trunk|pack|folder|folder\s*\/?\s*box|storage\s*unit)/i,
    item: /^(bag\s*name(\s*\/?\s*description)?|item|item\s*name|item\s*\/?\s*outfit|document\s*name|name|title|product)/i,
    contents: /^(items\s*inside|contents|what'?s\s*inside|inside|stuff|things)/i,
    description: /^(bag\s*name\s*\/?\s*description|description(\s*\/?\s*contents)?|desc|details|summary)/i,
    location: /^(location|room|room\s*\/?\s*(location|safe)|cabinet|place|where|cupboard|closet|shelf|rack|drawer|zone|area|kept\s*at|stored\s*in)/i,
    category: /^(category|season\s*\/?\s*category|type|section|group|kind|tag|tags)/i,
    qty: /^(qty|quantity|size\s*\/?\s*qty|count|nos|no\.|number|pcs|pieces)/i,
    owner: /^(owner|belongs\s*to|person|for|member|whose)/i,
    status: /^(status|state|condition|availability)/i,
    photo: /^(photo|open\s*\/?\s*extra\s*photo|image|img|picture|pic|drive|drive\s*link|photo\s*\/?\s*(visual\s*notes|drive\s*link)|scan\s*\/?\s*drive\s*link|link|url)/i,
    notes: /^(notes|note|remarks|comment|comments)/i,
    updated: /^(last\s*updated|updated|updated\s*at|date|expiry)/i
  };

  const state = {
    apiUrl: '',
    token: localStorage.getItem(STORAGE_KEYS.TOKEN) || '',
    user: safeJsonParse(localStorage.getItem(STORAGE_KEYS.USER)),
    selectedMember: null,
    pendingEmail: '',
    resendTimer: null,
    resendSeconds: 0,
    inventory: null,
    records: [],
    locationPhotos: {}, // { "cabinet k2": drivePhotoObj }
    savedLocations: [], // [{ name, photo, notes }] from Locations tab + localStorage
    photoCache: {}, // { fileId: dataUrl }
    photoPromises: {}, // { fileId: Promise }
    activeTab: '__ALL__',
    storageMode: localStorage.getItem(STORAGE_KEYS.STORAGE_MODE) || 'locations',
    drilldown: null, // { type: 'container' | 'location', key: string, parentLocation?: string }
    searchQuery: '',
    likedOnly: false,
    likedContainers: new Set(safeJsonParse(localStorage.getItem(STORAGE_KEYS.LIKED_CONTAINERS)) || []),
    filters: { location: '', container: '', category: '', owner: '' },
    viewMode: localStorage.getItem(STORAGE_KEYS.VIEW_MODE) || 'cards',
    editingContext: null,
    locationEditContainer: null,
    editingLocationOriginalName: null,
    descEditContext: null
  };

  /* ==================== DOM REFS ==================== */
  const el = {
    authView: document.getElementById('auth-view'),
    appView: document.getElementById('app-view'),

    familyPills: document.getElementById('family-pills'),
    authStepEmail: document.getElementById('auth-step-email'),
    authStepOtp: document.getElementById('auth-step-otp'),
    emailForm: document.getElementById('email-form'),
    maskedEmailPreview: document.getElementById('masked-email-preview'),
    selectUserHint: document.getElementById('select-user-hint'),
    sendOtpBtn: document.getElementById('send-otp-btn'),
    otpEmailDisplay: document.getElementById('otp-email-display'),
    changeEmailBtn: document.getElementById('change-email-btn'),
    otpForm: document.getElementById('otp-form'),
    otpBoxes: Array.from(document.querySelectorAll('.otp-box')),
    verifyOtpBtn: document.getElementById('verify-otp-btn'),
    resendOtpBtn: document.getElementById('resend-otp-btn'),

    spreadsheetTitle: document.getElementById('spreadsheet-title'),
    syncStatus: document.getElementById('sync-status'),
    userBadge: document.getElementById('user-badge'),
    printBtn: document.getElementById('print-btn'),
    refreshBtn: document.getElementById('refresh-btn'),
    newLocationBtn: document.getElementById('new-location-btn'),
    newContainerBtn: document.getElementById('new-container-btn'),
    logoutBtn: document.getElementById('logout-btn'),

    kpiStrip: document.getElementById('kpi-strip'),
    modeButtons: Array.from(document.querySelectorAll('.mode-btn')),
    mobNavButtons: Array.from(document.querySelectorAll('[data-mob-mode]')),
    mobAddBtn: document.getElementById('mob-add-btn'),
    searchInput: document.getElementById('search-input'),
    clearSearchBtn: document.getElementById('clear-search-btn'),
    likedFilterBtn: document.getElementById('liked-filter-btn'),
    tabsBar: document.getElementById('tabs-bar'),
    renameColsBtn: document.getElementById('rename-cols-btn'),
    newAreaBtn: document.getElementById('new-area-btn'),
    locationListBar: document.getElementById('location-list-bar'),
    locationListPills: document.getElementById('location-list-pills'),
    addLocationInlineBtn: document.getElementById('add-location-inline-btn'),

    drilldownBar: document.getElementById('drilldown-bar'),
    drilldownBackBtn: document.getElementById('drilldown-back-btn'),
    drilldownTitle: document.getElementById('drilldown-title'),
    drilldownSub: document.getElementById('drilldown-sub'),
    drilldownEditLocBtn: document.getElementById('drilldown-edit-loc-btn'),
    drilldownLikeBtn: document.getElementById('drilldown-like-btn'),
    drilldownLocationBtn: document.getElementById('drilldown-location-btn'),
    drilldownDescBtn: document.getElementById('drilldown-desc-btn'),
    drilldownPrintBtn: document.getElementById('drilldown-print-btn'),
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
    printSheet: document.getElementById('print-sheet'),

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

    locationModal: document.getElementById('location-modal'),
    locationModalDesc: document.getElementById('location-modal-desc'),
    locationForm: document.getElementById('location-form'),
    locationNewInput: document.getElementById('location-new-input'),
    existingLocationsDl: document.getElementById('existing-locations-dl'),
    locationQuickChips: document.getElementById('location-quick-chips'),
    locationCloseBtn: document.getElementById('location-close-btn'),
    locationCancelBtn: document.getElementById('location-cancel-btn'),
    locationSaveBtn: document.getElementById('location-save-btn'),

    descModal: document.getElementById('desc-modal'),
    descModalSub: document.getElementById('desc-modal-sub'),
    descForm: document.getElementById('desc-form'),
    descTextarea: document.getElementById('desc-textarea'),
    descCloseBtn: document.getElementById('desc-close-btn'),
    descCancelBtn: document.getElementById('desc-cancel-btn'),
    descSaveBtn: document.getElementById('desc-save-btn'),

    colsModal: document.getElementById('cols-modal'),
    colsForm: document.getElementById('cols-form'),
    colsSheetSelect: document.getElementById('cols-sheet-select'),
    colsInputsList: document.getElementById('cols-inputs-list'),
    addColInputBtn: document.getElementById('add-col-input-btn'),
    colsInsertRowChk: document.getElementById('cols-insert-row-chk'),
    colsCloseBtn: document.getElementById('cols-close-btn'),
    colsCancelBtn: document.getElementById('cols-cancel-btn'),
    colsSaveBtn: document.getElementById('cols-save-btn'),
    colPresetBtns: Array.from(document.querySelectorAll('[data-col-preset]')),

    newLocModal: document.getElementById('new-location-modal'),
    newLocModalTitle: document.getElementById('new-loc-modal-title'),
    newLocForm: document.getElementById('new-loc-form'),
    newLocNameInput: document.getElementById('new-loc-name-input'),
    newLocPhotoInput: document.getElementById('new-loc-photo-input'),
    newLocPhotoBtn: document.getElementById('new-loc-photo-btn'),
    newLocPhotoFile: document.getElementById('new-loc-photo-file'),
    newLocPhotoPreview: document.getElementById('new-loc-photo-preview'),
    newLocNotesInput: document.getElementById('new-loc-notes-input'),
    newLocCloseBtn: document.getElementById('new-loc-close-btn'),
    newLocCancelBtn: document.getElementById('new-loc-cancel-btn'),
    newLocSaveBtn: document.getElementById('new-loc-save-btn'),
    locPresetChips: Array.from(document.querySelectorAll('[data-loc-preset]')),

    areaModal: document.getElementById('area-modal'),
    areaForm: document.getElementById('area-form'),
    areaNameInput: document.getElementById('area-name-input'),
    areaTemplateSelect: document.getElementById('area-template-select'),
    areaCloseBtn: document.getElementById('area-close-btn'),
    areaCancelBtn: document.getElementById('area-cancel-btn'),
    areaCreateBtn: document.getElementById('area-create-btn'),
    areaPresetChips: Array.from(document.querySelectorAll('[data-preset]')),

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
    renderFamilyPills();
    bindEvents();
    applyModeUI();
    applyViewModeUI();

    if (state.token && state.apiUrl) {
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
    el.authView.classList.toggle('hidden', view !== 'auth');
    el.appView.classList.toggle('hidden', view !== 'app');
  }

  /* ==================== MASKED EMAIL AUTH ==================== */
  function maskEmail(email) {
    const parts = String(email || '').trim().split('@');
    if (parts.length !== 2) return '***';
    const local = parts[0];
    const domain = parts[1];
    const visible = local.slice(0, Math.min(2, local.length));
    const maskedPart = '*'.repeat(Math.max(4, local.length - visible.length));
    return visible + maskedPart + '@' + domain;
  }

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
        state.selectedMember = m;
        document.querySelectorAll('.family-pill').forEach((p) => p.classList.remove('active'));
        btn.classList.add('active');
        el.maskedEmailPreview.textContent = maskEmail(m.email);
        el.emailForm.classList.remove('hidden');
        el.selectUserHint.classList.add('hidden');
      });
      el.familyPills.appendChild(btn);
    });
  }

  async function apiPost(payload) {
    if (!state.apiUrl) {
      throw new Error('Backend endpoint is not configured.');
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
      throw new Error('Unexpected response from backend.');
    }

    if (data && data.authError) {
      clearSession();
      showView('auth');
      toast(data.error || 'Session expired. Please sign in again.', 'error');
      throw new Error(data.error || 'Session expired');
    }

    return data;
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
      el.otpEmailDisplay.textContent = maskEmail(cleanEmail);
      el.authStepEmail.classList.add('hidden');
      el.authStepOtp.classList.remove('hidden');
      clearOtpInputs();
      el.otpBoxes[0].focus();
      startResendCooldown(30);
      toast('6-digit OTP sent! Check your email.', 'success');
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
      toast('Welcome, ' + (state.user.name || 'Family') + '!', 'success');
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
      el.userBadge.textContent = state.user.name || 'Family';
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

  /* ==================== SCHEMA & SMART SHEET PARSING ==================== */
  function isGenericHeaderRow(headers) {
    if (!headers || !headers.length) return true;
    const realCount = headers.filter((h) => {
      const t = String(h || '').trim();
      return t && !/^Column\s+\d+$/i.test(t);
    }).length;
    return realCount < 2;
  }

  function looksLikeHeaderRow(values) {
    const nonEmpty = values.map((v) => String(v || '').trim()).filter(Boolean);
    if (nonEmpty.length < 3) return false;
    let matches = 0;
    nonEmpty.forEach((cell) => {
      if (
        /^(bag\s*id|bag\s*name|item|document|location|room|category|items\s*inside|contents|photo|notes|last\s*updated|owner|status|qty|folder|description)/i.test(
          cell
        )
      ) {
        matches += 1;
      }
    });
    return matches >= 3;
  }

  function preprocessSheets(inventory) {
    state.locationPhotos = {};
    const savedLocMap = new Map();
    const localCustomLocs = safeJsonParse(localStorage.getItem(STORAGE_KEYS.CUSTOM_LOCATIONS)) || [];
    localCustomLocs.forEach((l) => {
      if (l && l.name) {
        savedLocMap.set(l.name.toLowerCase(), l);
        if (l.photo) state.locationPhotos[l.name.toLowerCase()] = l.photo;
      }
    });

    const allSheets = (inventory && inventory.sheets) || [];
    const inventorySheets = [];

    allSheets.forEach((sheet) => {
      // Dedicated "Locations" directory tab (shared across all family members)
      if (/^locations$/i.test(String(sheet.name || '').trim())) {
        (sheet.rows || []).forEach((r) => {
          const name = String((r.values && r.values[0]) || '').trim();
          if (!name) return;
          const notes = String((r.values && r.values[2]) || '').trim();
          const photo = findFirstDriveLink(r);
          if (photo) state.locationPhotos[name.toLowerCase()] = photo;
          savedLocMap.set(name.toLowerCase(), { name: name, photo: photo, notes: notes });
        });
        return;
      }

      let headerRowIdx = -1;
      let headerRowNumber = 1;
      let rawHeaders = sheet.headers || [];
      let rawRows = sheet.rows || [];

      if (isGenericHeaderRow(rawHeaders)) {
        headerRowIdx = rawRows.findIndex((r) => looksLikeHeaderRow(r.values));
        if (headerRowIdx >= 0) {
          headerRowNumber = rawRows[headerRowIdx].rowNumber || headerRowIdx + 2;
          rawHeaders = rawRows[headerRowIdx].values.slice();
          rawRows = rawRows.slice(headerRowIdx + 1);
        }
      }

      const activeColIndices = [];
      rawHeaders.forEach((h, idx) => {
        if (String(h || '').trim() !== '') {
          activeColIndices.push(idx);
        }
      });

      const colMap = activeColIndices.length
        ? activeColIndices
        : rawHeaders.map((_, i) => i);

      sheet._colMap = colMap;
      sheet._headerRowNumber = headerRowNumber;
      sheet._startCol = (colMap[0] || 0) + 1;
      sheet._rawColCount = rawHeaders.length;
      sheet.headers = colMap.map((cIdx, i) => {
        const t = String(rawHeaders[cIdx] || '').trim();
        return t || 'Column ' + (i + 1);
      });

      const cleanRows = [];
      let inPhotoFooter = false;

      rawRows.forEach((r) => {
        const nonEmptyCells = r.values.map((v) => String(v || '').trim()).filter(Boolean);
        if (!nonEmptyCells.length) return;

        if (/^(cabinet\s*photos|location\s*photos|room\s*photos)$/i.test(nonEmptyCells[0])) {
          inPhotoFooter = true;
          return;
        }

        if (inPhotoFooter) {
          const locName = nonEmptyCells[0];
          const photo = findFirstDriveLink(r);
          if (locName && photo) {
            state.locationPhotos[locName.toLowerCase()] = photo;
          }
          return;
        }

        const projectedValues = colMap.map((cIdx) => String(r.values[cIdx] || ''));
        const projectedLinks = colMap.map((cIdx) => (r.links && r.links[cIdx]) || '');
        if (projectedValues.every((v) => !v.trim())) return;

        cleanRows.push({
          rowNumber: r.rowNumber,
          values: projectedValues,
          links: projectedLinks,
          _rawValues: r.values
        });
      });

      sheet.rows = cleanRows;
      inventorySheets.push(sheet);
    });

    if (inventory) {
      inventory.sheets = inventorySheets;
    }
    state.savedLocations = Array.from(savedLocMap.values());
  }

  function analyzeSheetSchema(headers) {
    const map = {
      bagId: -1,
      container: -1,
      item: -1,
      contents: -1,
      description: -1,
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

    if (map.item === -1 && map.container === -1 && headers.length > 0) {
      map.container = 0;
      if (headers.length > 1) map.description = 1;
    } else if (map.item === -1) {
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
    if (/[\n•;]/.test(text) || (text.includes(',') && text.length > 18)) {
      return text
        .split(/[\n•;,]+/)
        .map((s) => s.replace(/^[-*\d.)\s]+/, '').trim())
        .filter(Boolean);
    }
    return [text];
  }

  function parsePrimaryLocation(rawLoc, fallback) {
    const clean = String(rawLoc || '').trim();
    if (!clean) return { primary: fallback || 'General Storage', nestedNote: '' };
    // e.g. "Inside Bag B-05 (Cabinet K1)" -> primary: "Cabinet K1", nestedNote: "Inside Bag B-05"
    const nestedMatch = clean.match(/^(Inside\s+Bag\s+[^()]+)\s*\(([^)]+)\)$/i);
    if (nestedMatch) {
      return {
        primary: nestedMatch[2].trim(),
        nestedNote: nestedMatch[1].trim()
      };
    }
    return { primary: clean, nestedNote: '' };
  }

  function getNextBagId() {
    let maxNum = 0;
    state.records.forEach((r) => {
      const m = String(r.bagId || r.container || '').match(/\bB-(\d+)\b/i);
      if (m) {
        const n = parseInt(m[1], 10);
        if (n > maxNum) maxNum = n;
      }
    });
    const next = maxNum + 1;
    return 'B-' + (next < 10 ? '0' + next : String(next));
  }

  function buildNormalizedRecords(inventory) {
    preprocessSheets(inventory);
    const records = [];
    const sheets = (inventory && inventory.sheets) || [];

    sheets.forEach((sheet) => {
      const schema = analyzeSheetSchema(sheet.headers);
      sheet._schema = schema;

      sheet.rows.forEach((row) => {
        const getVal = (colIdx) =>
          colIdx >= 0 ? String(row.values[colIdx] || '').trim() : '';

        const rawBagId = getVal(schema.bagId);
        const rawContainer = getVal(schema.container);
        const rawItem = getVal(schema.item);
        const rawContents = getVal(schema.contents);
        const rawDesc = getVal(schema.description);
        const rawLocation = getVal(schema.location);
        const rawCategory = getVal(schema.category);
        const rawQty = getVal(schema.qty);
        const rawOwner = getVal(schema.owner);
        const rawStatus = getVal(schema.status);
        const rawNotes = getVal(schema.notes);
        const photos = findAllDriveLinks(row);
        const drivePhoto = photos[0] || null;

        let shortName = rawItem || rawDesc || '';
        if (shortName.includes('—')) {
          shortName = shortName.split('—')[0].trim();
        }
        shortName = shortName.replace(/\(with\s+[^)]+label[^)]*\)/i, '').trim();

        const containerName =
          rawBagId && shortName && shortName.toLowerCase() !== rawBagId.toLowerCase()
            ? rawBagId + ' · ' + shortName
            : rawBagId || rawContainer || sheet.name;

        const locParsed = parsePrimaryLocation(rawLocation, sheet.name);
        const locationName = locParsed.primary;
        const nestedIn = locParsed.nestedNote;

        const title =
          rawBagId && shortName
            ? rawBagId + ' · ' + shortName
            : rawItem || rawBagId || rawContainer || 'Untitled Item';

        const descriptionText = rawDesc || rawNotes || '';
        const parsedItems = rawContents
          ? splitContentsList(rawContents)
          : descriptionText
          ? splitContentsList(descriptionText)
          : splitContentsList(title);

        const searchBlob = (
          sheet.name +
          ' ' +
          containerName +
          ' ' +
          locationName +
          ' ' +
          nestedIn +
          ' ' +
          rawContents +
          ' ' +
          descriptionText +
          ' ' +
          row.values.join(' ') +
          ' ' +
          (row.links || []).join(' ')
        ).toLowerCase();

        records.push({
          sheet: sheet,
          schema: schema,
          row: row,
          bagId: rawBagId,
          title: title,
          container: containerName,
          location: locationName,
          rawLocation: rawLocation || locationName,
          nestedIn: nestedIn,
          contents: rawContents,
          description: descriptionText,
          category: rawCategory,
          qty: rawQty,
          owner: rawOwner,
          status: rawStatus,
          notes: rawNotes,
          parsedItems: parsedItems,
          photo: drivePhoto,
          photos: photos,
          searchBlob: searchBlob
        });
      });
    });

    return records;
  }

  /* ==================== LIKES ==================== */
  function toggleLikeContainer(containerName) {
    if (!containerName) return;
    if (state.likedContainers.has(containerName)) {
      state.likedContainers.delete(containerName);
      toast('Removed "' + containerName + '" from Liked.');
    } else {
      state.likedContainers.add(containerName);
      toast('Liked "' + containerName + '" ♥', 'success');
    }
    localStorage.setItem(
      STORAGE_KEYS.LIKED_CONTAINERS,
      JSON.stringify(Array.from(state.likedContainers))
    );
    renderKpis();
    renderWorkspace();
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
      if (state.likedOnly && !state.likedContainers.has(rec.container)) return false;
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
    const locations = new Set(
      recs.map((r) => r.location).concat(state.savedLocations.map((l) => l.name)).filter(Boolean)
    );
    const likedCount = Array.from(containers).filter((c) => state.likedContainers.has(c)).length;

    el.kpiStrip.innerHTML = '';

    const kpis = [
      {
        label: 'Locations',
        value: locations.size,
        sub: 'Rooms & cabinets',
        onClick: () => setStorageMode('locations')
      },
      {
        label: 'Bags & Containers',
        value: containers.size,
        sub: 'Tap to browse all',
        onClick: () => setStorageMode('containers')
      },
      {
        label: 'Inventories',
        value: (state.inventory && state.inventory.sheets.length) || 0,
        sub: recs.length + ' total entries',
        onClick: () => openAreaModal()
      },
      {
        label: 'Liked Containers',
        value: likedCount,
        sub: 'Quick-access favorites',
        onClick: () => {
          state.likedOnly = !state.likedOnly;
          updateLikedFilterUI();
          setStorageMode('containers');
        }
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

    el.tabsBar.appendChild(createTabButton('__ALL__', 'All Inventories', state.records.length));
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

  function updateLikedFilterUI() {
    el.likedFilterBtn.classList.toggle('active', state.likedOnly);
    el.likedFilterBtn.textContent = state.likedOnly ? '♥ Liked' : '♡ Liked';
  }

  function renderWorkspace() {
    hideAllDataViews();

    const filtered = getFilteredRecords();
    const isDrilldown = Boolean(state.drilldown);

    if (isDrilldown) {
      el.drilldownBar.classList.remove('hidden');
      const isContainer = state.drilldown.type === 'container';
      el.drilldownTitle.textContent = (isContainer ? '🧳 ' : '📍 ') + state.drilldown.key;
      const locs = distinctSorted(filtered.map((r) => r.location));
      const bags = distinctSorted(filtered.map((r) => r.container));
      el.drilldownSub.textContent = isContainer
        ? filtered.length + ' entr' + (filtered.length === 1 ? 'y' : 'ies') + (locs.length ? ' • Located in ' + locs.join(', ') : '')
        : filtered.length + ' entr' + (filtered.length === 1 ? 'y' : 'ies') + ' across ' + bags.length + ' bag(s)';

      el.drilldownEditLocBtn.classList.toggle('hidden', isContainer);
      el.drilldownLikeBtn.classList.toggle('hidden', !isContainer);
      el.drilldownLocationBtn.classList.toggle('hidden', !isContainer);
      el.drilldownDescBtn.classList.toggle('hidden', !isContainer);

      if (isContainer) {
        const liked = state.likedContainers.has(state.drilldown.key);
        el.drilldownLikeBtn.textContent = liked ? '♥ Liked' : '♡ Like';
        el.drilldownLikeBtn.classList.toggle('liked-toggle-btn', true);
        el.drilldownLikeBtn.classList.toggle('active', liked);
      }
      el.drilldownAddBtn.textContent = isContainer ? '+ Add to Bag' : '+ Add in Room';
    } else {
      el.drilldownBar.classList.add('hidden');
    }

    const isLocationsTop = !isDrilldown && state.storageMode === 'locations';
    el.locationListBar.classList.toggle('hidden', !isLocationsTop);

    const showItemList = state.storageMode === 'items' || (isDrilldown && state.drilldown.type === 'container');
    el.filtersBar.classList.toggle('hidden', !showItemList);

    el.statsStrip.innerHTML =
      '<span>Showing <strong>' + filtered.length + '</strong> bag(s) / entr' + (filtered.length === 1 ? 'y' : 'ies') + '</span>' +
      (CONFIG.SPREADSHEET_URL
        ? '<a href="' + escapeAttr(CONFIG.SPREADSHEET_URL) + '" target="_blank" rel="noopener">Open Google Sheet ↗</a>'
        : '');

    if (!filtered.length && !isLocationsTop) {
      el.emptyState.classList.remove('hidden');
      el.emptyTitle.textContent = state.likedOnly
        ? 'No liked containers yet'
        : state.searchQuery
        ? 'Nothing found for "' + state.searchQuery + '"'
        : 'No items here yet';
      el.emptySub.textContent = state.likedOnly
        ? 'Tap the ♡ heart on any bag or container to favorite it.'
        : 'Try another search or tap "+ Container" to add one.';
      return;
    }

    // Flow: Locations -> Click a Location -> Shows Bags in that Location -> Click a Bag -> Shows full Bag details!
    if (isDrilldown && state.drilldown.type === 'location') {
      renderContainersGrid(filtered);
    } else if (isLocationsTop) {
      renderLocationsGrid(filtered);
    } else if (!isDrilldown && state.storageMode === 'containers') {
      renderContainersGrid(filtered);
    } else {
      renderItemsView(filtered);
    }
  }

  /* ==================== VIEW 1: BAGS & CONTAINERS ==================== */
  function groupByContainer(records) {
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
          description: '',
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
      if (!g.description && rec.description) g.description = rec.description;
      rec.parsedItems.forEach((item) => {
        if (item && item.toLowerCase() !== key.toLowerCase() && g.previewItems.length < 12) {
          g.previewItems.push(item);
        }
      });
    });

    return Array.from(groups.values()).sort((a, b) => {
      const aLiked = state.likedContainers.has(a.name) ? 1 : 0;
      const bLiked = state.likedContainers.has(b.name) ? 1 : 0;
      if (aLiked !== bLiked) return bLiked - aLiked;
      return a.name.localeCompare(b.name);
    });
  }

  function renderContainersGrid(records) {
    const groups = groupByContainer(records);
    const frag = document.createDocumentFragment();

    groups.forEach((g) => {
      const isLiked = state.likedContainers.has(g.name);
      const card = document.createElement('article');
      card.className = 'container-card' + (isLiked ? ' liked' : '');

      const openDrilldown = () => {
        const parentLoc =
          state.drilldown && state.drilldown.type === 'location'
            ? state.drilldown.key
            : null;
        state.drilldown = { type: 'container', key: g.name, parentLocation: parentLoc };
        window.history.replaceState(null, '', '#bag=' + encodeURIComponent(g.name));
        renderWorkspace();
      };

      // Photo area + Like FAB
      const photoDiv = document.createElement('div');
      photoDiv.className = 'container-photo';
      if (g.photo) {
        photoDiv.innerHTML =
          '<img loading="lazy" referrerpolicy="no-referrer" src="' + escapeAttr(g.photo.thumbUrl) + '" alt="' + escapeAttr(g.name) + '" />' +
          '<span class="container-photo-count">' + g.records.length + ' entr' + (g.records.length === 1 ? 'y' : 'ies') + '</span>';
        const img = photoDiv.querySelector('img');
        attachDriveImgFallback(img, g.photo.id, () => {
          img.remove();
          const ph = document.createElement('span');
          ph.className = 'container-photo-placeholder';
          ph.textContent = '🧳';
          photoDiv.prepend(ph);
        });
      } else {
        photoDiv.innerHTML =
          '<span class="container-photo-placeholder">🧳</span>' +
          '<span class="container-photo-count">' + g.records.length + ' entr' + (g.records.length === 1 ? 'y' : 'ies') + '</span>';
      }

      const likeBtn = document.createElement('button');
      likeBtn.type = 'button';
      likeBtn.className = 'like-fab' + (isLiked ? ' liked' : '');
      likeBtn.setAttribute('aria-label', isLiked ? 'Unlike container' : 'Like container');
      likeBtn.textContent = isLiked ? '♥' : '♡';
      likeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleLikeContainer(g.name);
      });
      photoDiv.appendChild(likeBtn);
      photoDiv.addEventListener('click', openDrilldown);
      card.appendChild(photoDiv);

      // Body
      const body = document.createElement('div');
      body.className = 'container-body';

      const title = document.createElement('h3');
      title.className = 'container-title';
      title.textContent = g.name;
      title.addEventListener('click', openDrilldown);
      body.appendChild(title);

      const badges = document.createElement('div');
      badges.className = 'badges-row';
      Array.from(g.locations).slice(0, 2).forEach((loc) => {
        badges.innerHTML += '<span class="badge badge-location">📍 ' + escapeHtml(loc) + '</span>';
      });
      const nestedRec = g.records.find((r) => r.nestedIn);
      if (nestedRec) {
        badges.innerHTML += '<span class="badge badge-status">↳ ' + escapeHtml(nestedRec.nestedIn) + '</span>';
      }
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

      if (g.description) {
        const descP = document.createElement('p');
        descP.className = 'container-desc';
        descP.textContent = g.description;
        body.appendChild(descP);
      }

      if (g.previewItems.length) {
        const chips = document.createElement('div');
        chips.className = 'preview-chips';
        g.previewItems.slice(0, 4).forEach((it) => {
          const sp = document.createElement('span');
          sp.className = 'preview-chip';
          sp.textContent = it;
          chips.appendChild(sp);
        });
        if (g.previewItems.length > 4) {
          const more = document.createElement('span');
          more.className = 'preview-chip more';
          more.textContent = '+' + (g.previewItems.length - 4) + ' more';
          chips.appendChild(more);
        }
        body.appendChild(chips);
      }

      // Quick Actions: Move Location, Edit Description, Open
      const actions = document.createElement('div');
      actions.className = 'container-quick-actions';

      const leftGroup = document.createElement('div');
      leftGroup.className = 'quick-action-group';

      const moveBtn = document.createElement('button');
      moveBtn.type = 'button';
      moveBtn.className = 'mini-btn';
      moveBtn.textContent = '📍 Move';
      moveBtn.title = 'Change location of this bag/container';
      moveBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openLocationModal(g.name);
      });

      const descBtn = document.createElement('button');
      descBtn.type = 'button';
      descBtn.className = 'mini-btn';
      descBtn.textContent = '✏️ Desc';
      descBtn.title = 'Update description';
      descBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openDescModal(g.name);
      });

      leftGroup.appendChild(moveBtn);
      leftGroup.appendChild(descBtn);

      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'mini-btn primary';
      openBtn.textContent = 'Open →';
      openBtn.addEventListener('click', openDrilldown);

      actions.appendChild(leftGroup);
      actions.appendChild(openBtn);
      body.appendChild(actions);

      card.appendChild(body);
      frag.appendChild(card);
    });

    el.containersView.innerHTML = '';
    el.containersView.appendChild(frag);
    el.containersView.classList.remove('hidden');
  }

  /* ==================== VIEW 2: ROOMS & LOCATIONS ==================== */
  function renderLocationsGrid(records) {
    const groups = new Map();

    // Seed all saved/custom locations first so newly added (empty) locations show up immediately
    const q = state.searchQuery.trim().toLowerCase();
    state.savedLocations.forEach((loc) => {
      if (q && !loc.name.toLowerCase().includes(q)) return;
      groups.set(loc.name, {
        name: loc.name,
        records: [],
        containers: new Set(),
        notes: loc.notes || ''
      });
    });

    records.forEach((rec) => {
      const key = rec.location || 'General Storage';
      if (!groups.has(key)) {
        groups.set(key, { name: key, records: [], containers: new Set(), notes: '' });
      }
      const g = groups.get(key);
      g.records.push(rec);
      if (rec.container) g.containers.add(rec.container);
    });

    const sortedGroups = Array.from(groups.values()).sort((a, b) => a.name.localeCompare(b.name));

    // Render quick-jump Location List pills
    el.locationListPills.innerHTML = '';
    sortedGroups.forEach((g) => {
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'loc-pill-btn';
      pill.innerHTML =
        '<span>📍 ' + escapeHtml(g.name) + '</span>' +
        '<span class="tab-count">' + g.records.length + '</span>';
      pill.addEventListener('click', () => {
        state.drilldown = { type: 'location', key: g.name };
        window.history.replaceState(null, '', '#room=' + encodeURIComponent(g.name));
        renderWorkspace();
      });
      el.locationListPills.appendChild(pill);
    });

    const frag = document.createDocumentFragment();
    sortedGroups.forEach((g) => {
      const card = document.createElement('article');
      card.className = 'location-card';
      const locPhoto = state.locationPhotos[g.name.toLowerCase()] || null;
      const containerList = Array.from(g.containers).slice(0, 5);
      card.innerHTML =
        (locPhoto
          ? '<div class="item-photo-wrap" style="margin:-18px -18px 8px;height:145px;border-radius:14px 14px 0 0;">' +
            '<img loading="lazy" referrerpolicy="no-referrer" src="' + escapeAttr(locPhoto.thumbUrl) + '" alt="' + escapeAttr(g.name) + '" />' +
            '<span class="item-photo-badge">Cabinet Photo</span></div>'
          : '') +
        '<div class="location-head">' +
        '<h3 class="location-name">📍 ' + escapeHtml(g.name) + '</h3>' +
        '<span class="badge badge-tab">' + g.records.length + ' bag(s)</span>' +
        '</div>' +
        (g.notes ? '<p class="muted" style="margin:0;font-size:0.8rem;">' + escapeHtml(g.notes) + '</p>' : '') +
        '<div class="location-meta">' +
        '<span>🧳 ' + g.containers.size + ' bag(s) / container(s)</span>' +
        '</div>' +
        (containerList.length
          ? '<div class="preview-chips">' +
            containerList.map((c) => '<span class="preview-chip">' + escapeHtml(c) + '</span>').join('') +
            (g.containers.size > 5
              ? '<span class="preview-chip more">+' + (g.containers.size - 5) + ' more</span>'
              : '') +
            '</div>'
          : '<p class="muted" style="margin:0;font-size:0.8rem;">Empty location — tap to add bags here</p>') +
        '<div class="container-quick-actions" style="margin-top:auto;">' +
        '<button type="button" class="mini-btn edit-loc-card-btn">📷 Edit / Photo</button>' +
        '<span class="mini-btn primary">Open →</span>' +
        '</div>';

      const editLocBtn = card.querySelector('.edit-loc-card-btn');
      if (editLocBtn) {
        editLocBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          openNewLocationModal(g.name);
        });
      }

      const imgWrap = card.querySelector('.item-photo-wrap');
      if (imgWrap && locPhoto) {
        const locImg = imgWrap.querySelector('img');
        if (locImg) {
          attachDriveImgFallback(locImg, locPhoto.id, () => imgWrap.classList.add('hidden'));
        }
        imgWrap.addEventListener('click', (e) => {
          e.stopPropagation();
          openLightbox(locPhoto.largeUrl, locPhoto.viewUrl, g.name, locPhoto.id);
        });
      }

      card.addEventListener('click', () => {
        state.drilldown = { type: 'location', key: g.name };
        window.history.replaceState(null, '', '#room=' + encodeURIComponent(g.name));
        renderWorkspace();
      });
      frag.appendChild(card);
    });

    // Clear "+ Add New Location" card at the end of the grid
    const addCard = document.createElement('button');
    addCard.type = 'button';
    addCard.className = 'add-location-card';
    addCard.innerHTML =
      '<span class="add-location-plus">＋</span>' +
      '<strong>Add New Location</strong>' +
      '<span style="font-size:0.8rem;">Create a new cabinet, room, or shelf</span>';
    addCard.addEventListener('click', () => openNewLocationModal());
    frag.appendChild(addCard);

    el.locationsView.innerHTML = '';
    el.locationsView.appendChild(frag);
    el.locationsView.classList.remove('hidden');
  }

  /* ==================== VIEW 3: ITEMS ==================== */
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
          '<img loading="lazy" referrerpolicy="no-referrer" src="' + escapeAttr(rec.photo.thumbUrl) + '" alt="Item photo" />' +
          '<span class="item-photo-badge">Drive Photo</span>';
        const img = photoWrap.querySelector('img');
        attachDriveImgFallback(img, rec.photo.id, () => photoWrap.classList.add('hidden'));
        photoWrap.addEventListener('click', () => {
          openLightbox(rec.photo.largeUrl, rec.photo.viewUrl, rec.title, rec.photo.id);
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

      if (schema.description >= 0 && rec.parsedItems.length > 1) {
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

      const fieldsWrap = document.createElement('div');
      fieldsWrap.className = 'item-fields';
      const skipCols = new Set([schema.item, schema.container, schema.location, schema.owner, schema.status, schema.qty]);
      if (schema.description >= 0 && rec.parsedItems.length > 1) skipCols.add(schema.description);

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
      editBtn.addEventListener('click', () => openItemModal(sheet, row, null, false));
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
          thumb.referrerPolicy = 'no-referrer';
          thumb.src = 'https://drive.google.com/thumbnail?id=' + driveId + '&sz=w200';
          thumb.alt = 'Drive preview';
          thumb.addEventListener('click', () => {
            openLightbox(
              'https://drive.google.com/thumbnail?id=' + driveId + '&sz=w1200',
              link || 'https://drive.google.com/file/d/' + driveId + '/view',
              row.values[0] || sheet.name,
              driveId
            );
          });
          attachDriveImgFallback(thumb, driveId, () => {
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
      editBtn.addEventListener('click', () => openItemModal(sheet, row, null, false));
      actionTd.appendChild(editBtn);
      tr.appendChild(actionTd);
      tbody.appendChild(tr);
    });

    table.appendChild(tbody);
    el.tableContainer.innerHTML = '';
    el.tableContainer.appendChild(table);
  }

  /* ==================== PRETTY PRINT GENERATOR ==================== */
  function triggerPrettyPrint() {
    const records = getFilteredRecords();
    if (!records.length) {
      toast('Nothing to print in the current view.', 'error');
      return;
    }

    const scopeLabel = state.drilldown
      ? (state.drilldown.type === 'container' ? 'Container: ' : 'Room: ') + state.drilldown.key
      : state.activeTab === '__ALL__'
      ? 'Complete Home Storage'
      : 'Area: ' + state.activeTab;

    const groups = groupByContainer(records);
    const locations = distinctSorted(records.map((r) => r.location));
    const dateStr = new Date().toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });

    let html =
      '<div class="print-header">' +
      '<div><h1>' + escapeHtml((state.inventory && state.inventory.spreadsheetName) || 'Sanghvi Home Storage') + '</h1>' +
      '<div style="color:#475569;margin-top:4px;font-size:10.5pt;">' + escapeHtml(scopeLabel) + '</div></div>' +
      '<div class="print-meta">Printed: ' + escapeHtml(dateStr) + '<br/>Prepared by: ' + escapeHtml((state.user && state.user.name) || 'Family') + '</div>' +
      '</div>' +
      '<div class="print-summary-bar">' +
      '<span><strong>Containers / Bags:</strong> ' + groups.length + '</span>' +
      '<span><strong>Locations:</strong> ' + locations.length + '</span>' +
      '<span><strong>Total Entries:</strong> ' + records.length + '</span>' +
      '</div>';

    groups.forEach((g) => {
      const locText = Array.from(g.locations).join(', ') || 'General Storage';
      const ownerText = Array.from(g.owners).join(', ');
      const sheet = g.records[0].sheet;
      const visibleCols = sheet.headers
        .map((h, idx) => ({ h, idx }))
        .filter(({ idx }) => idx !== sheet._schema.photo);

      html +=
        '<div class="print-container-block">' +
        '<div class="print-container-head">' +
        '<span class="print-container-title">' +
        (state.likedContainers.has(g.name) ? '★ ' : '') +
        escapeHtml(g.name) +
        '</span>' +
        '<span class="print-container-meta">Location: <strong>' + escapeHtml(locText) + '</strong>' +
        (ownerText ? ' &bull; Owner: ' + escapeHtml(ownerText) : '') +
        ' &bull; ' + g.records.length + ' item(s)</span>' +
        '</div>' +
        '<table class="print-table"><thead><tr><th class="print-check">✓</th>' +
        visibleCols.map((c) => '<th>' + escapeHtml(c.h) + '</th>').join('') +
        '</tr></thead><tbody>';

      g.records.forEach((rec) => {
        html += '<tr><td class="print-check">☐</td>';
        visibleCols.forEach(({ idx }) => {
          html += '<td>' + escapeHtml(String(rec.row.values[idx] || '')) + '</td>';
        });
        html += '</tr>';
      });

      html += '</tbody></table></div>';
    });

    el.printSheet.innerHTML = html;
    window.print();
  }

  /* ==================== CHANGE CONTAINER LOCATION MODAL ==================== */
  function openLocationModal(containerName) {
    const recs = state.records.filter((r) => r.container === containerName);
    if (!recs.length) return;

    state.locationEditContainer = containerName;
    const currentLocs = distinctSorted(recs.map((r) => r.location));
    el.locationModalDesc.textContent =
      'Move "' + containerName + '" (' + recs.length + ' entr' + (recs.length === 1 ? 'y' : 'ies') + '). Current: ' +
      (currentLocs.join(', ') || 'Unassigned');

    const allLocations = distinctSorted(
      state.records
        .map((r) => r.location)
        .concat(state.savedLocations.map((l) => l.name))
        .concat(['Cabinet K1', 'Cabinet K2', 'Cabinet K3', "Dadi's Room (Adjacent Bedroom) — Upper Cabinet"])
    );

    el.existingLocationsDl.innerHTML = allLocations
      .map((l) => '<option value="' + escapeAttr(l) + '"></option>')
      .join('');

    el.locationQuickChips.innerHTML = '';
    allLocations.slice(0, 8).forEach((loc) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip-btn';
      btn.textContent = loc;
      btn.addEventListener('click', () => {
        el.locationNewInput.value = loc;
      });
      el.locationQuickChips.appendChild(btn);
    });

    el.locationNewInput.value = currentLocs[0] || '';
    el.locationModal.classList.remove('hidden');
    el.locationNewInput.focus();
  }

  function closeLocationModal() {
    el.locationModal.classList.add('hidden');
    state.locationEditContainer = null;
  }

  async function handleSaveContainerLocation(e) {
    e.preventDefault();
    const containerName = state.locationEditContainer;
    const newLoc = el.locationNewInput.value.trim();
    if (!containerName || !newLoc) return;

    const recs = state.records.filter((r) => r.container === containerName);
    setButtonLoading(el.locationSaveBtn, true, 'Moving...');

    try {
      // Ensure every affected sheet has a Location column; if not, add "Room / Location" automatically
      const affectedSheets = new Map();
      recs.forEach((r) => affectedSheets.set(r.sheet.name, r.sheet));

      for (const sheet of affectedSheets.values()) {
        if (sheet._schema.location === -1) {
          const newHeaders = sheet.headers.concat(['Room / Location']);
          const res = await apiPost({
            action: 'rename_columns',
            token: state.token,
            sheetName: sheet.name,
            headers: newHeaders
          });
          if (!res.ok) throw new Error(res.error || 'Could not add Location column.');
          sheet.headers = newHeaders;
          sheet._schema.location = newHeaders.length - 1;
        }
      }

      const updates = recs.map((r) => {
        const uiCol = r.sheet._schema.location;
        const sheetCol0 = r.sheet._colMap ? r.sheet._colMap[uiCol] : uiCol;
        return {
          sheetName: r.sheet.name,
          rowNumber: r.row.rowNumber,
          colIndex: sheetCol0 + 1,
          value: newLoc
        };
      });

      const data = await apiPost({
        action: 'batch_update_cells',
        token: state.token,
        updates: updates
      });
      if (!data.ok) {
        toast(data.error || 'Could not update location.', 'error');
        return;
      }

      closeLocationModal();
      toast('Moved "' + containerName + '" to ' + newLoc + '!', 'success');
      await loadInventory();
    } catch (err) {
      toast(err.message || 'Location update failed.', 'error');
    } finally {
      setButtonLoading(el.locationSaveBtn, false, 'Update Location');
    }
  }

  /* ==================== UPDATE CONTAINER DESCRIPTION MODAL ==================== */
  function openDescModal(containerName) {
    const recs = state.records.filter((r) => r.container === containerName);
    if (!recs.length) return;

    const primaryRec = recs[0];
    state.descEditContext = { containerName: containerName, rec: primaryRec };
    el.descModalSub.textContent = 'Editing description for "' + containerName + '" (' + primaryRec.sheet.name + ')';
    el.descTextarea.value = primaryRec.description || '';
    el.descModal.classList.remove('hidden');
    el.descTextarea.focus();
  }

  function closeDescModal() {
    el.descModal.classList.add('hidden');
    state.descEditContext = null;
  }

  async function handleSaveDescription(e) {
    e.preventDefault();
    if (!state.descEditContext) return;

    const { containerName, rec } = state.descEditContext;
    const newDesc = el.descTextarea.value.trim();
    const sheet = rec.sheet;

    setButtonLoading(el.descSaveBtn, true, 'Saving...');
    try {
      let targetCol = sheet._schema.description;
      if (targetCol === -1) targetCol = sheet._schema.notes;

      if (targetCol === -1) {
        const newHeaders = sheet.headers.concat(['Description / Contents']);
        const res = await apiPost({
          action: 'rename_columns',
          token: state.token,
          sheetName: sheet.name,
          headers: newHeaders
        });
        if (!res.ok) throw new Error(res.error || 'Could not add Description column.');
        sheet.headers = newHeaders;
        targetCol = newHeaders.length - 1;
      }

      const sheetCol0 = sheet._colMap ? sheet._colMap[targetCol] : targetCol;
      const data = await apiPost({
        action: 'batch_update_cells',
        token: state.token,
        updates: [
          {
            sheetName: sheet.name,
            rowNumber: rec.row.rowNumber,
            colIndex: sheetCol0 + 1,
            value: newDesc
          }
        ]
      });

      if (!data.ok) {
        toast(data.error || 'Failed to update description.', 'error');
        return;
      }

      closeDescModal();
      toast('Description updated for "' + containerName + '"!', 'success');
      await loadInventory();
    } catch (err) {
      toast(err.message || 'Description update failed.', 'error');
    } finally {
      setButtonLoading(el.descSaveBtn, false, 'Save Description');
    }
  }

  /* ==================== NAME / EDIT COLUMNS MODAL ==================== */
  function openColsModal() {
    const sheets = (state.inventory && state.inventory.sheets) || [];
    if (!sheets.length) return;

    el.colsSheetSelect.innerHTML = sheets
      .map((s) => '<option value="' + escapeAttr(s.name) + '">' + escapeHtml(s.name) + '</option>')
      .join('');

    const defaultSheet =
      sheets.find((s) => s.name === state.activeTab) || sheets[0];
    el.colsSheetSelect.value = defaultSheet.name;
    el.colsInsertRowChk.checked = false;
    renderColInputs(defaultSheet.headers);
    el.colsModal.classList.remove('hidden');
  }

  function renderColInputs(headers) {
    el.colsInputsList.innerHTML = '';
    const list = headers && headers.length ? headers : ['Column 1', 'Column 2', 'Column 3'];
    list.forEach((h, idx) => appendColInputRow(h, idx + 1));
  }

  function appendColInputRow(value, num) {
    const row = document.createElement('div');
    row.className = 'col-edit-row';
    const label = document.createElement('span');
    label.className = 'col-num';
    label.textContent = 'Col ' + num;

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'input';
    input.value = value || '';
    input.placeholder = 'Column ' + num + ' name';

    row.appendChild(label);
    row.appendChild(input);
    el.colsInputsList.appendChild(row);
  }

  function closeColsModal() {
    el.colsModal.classList.add('hidden');
  }

  async function handleSaveColumns(e) {
    e.preventDefault();
    const sheetName = el.colsSheetSelect.value;
    const inputs = Array.from(el.colsInputsList.querySelectorAll('input'));
    const headers = inputs.map((inp) => inp.value.trim()).filter(Boolean);
    if (!headers.length) {
      toast('Please enter at least one column name.', 'error');
      return;
    }

    setButtonLoading(el.colsSaveBtn, true, 'Saving...');
    try {
      const sheets = (state.inventory && state.inventory.sheets) || [];
      const targetSheet = sheets.find((s) => s.name === sheetName);
      const data = await apiPost({
        action: 'rename_columns',
        token: state.token,
        sheetName: sheetName,
        headers: headers,
        headerRowNumber: (targetSheet && targetSheet._headerRowNumber) || 1,
        startCol: (targetSheet && targetSheet._startCol) || 1,
        insertHeaderRow: el.colsInsertRowChk.checked
      });
      if (!data.ok) {
        toast(data.error || 'Could not rename columns.', 'error');
        return;
      }
      closeColsModal();
      toast('Column names saved for "' + sheetName + '"!', 'success');
      await loadInventory();
    } catch (err) {
      toast(err.message || 'Column update failed.', 'error');
    } finally {
      setButtonLoading(el.colsSaveBtn, false, 'Save Column Names');
    }
  }

  /* ==================== ADD / EDIT / MOVE ITEM OR CONTAINER MODAL ==================== */
  function openItemModal(sheet, row, prefill, isNewContainer) {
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

    el.modalTitle.textContent = isEdit
      ? 'Edit / Move Entry'
      : isNewContainer
      ? 'Add New Bag / Container'
      : 'Add Item to Storage';
    el.modalDeleteBtn.classList.toggle('hidden', !isEdit);

    el.modalSheetSelect.innerHTML = sheets
      .map((s) => '<option value="' + escapeAttr(s.name) + '">' + escapeHtml(s.name) + '</option>')
      .join('');
    el.modalSheetSelect.value = targetSheet.name;
    el.modalSheetRow.classList.toggle('hidden', sheets.length < 2);

    renderModalFields(targetSheet, isEdit ? row.values : null, prefill);
    el.itemModal.classList.remove('hidden');

    const firstInput = el.modalFields.querySelector('input, textarea');
    if (firstInput) firstInput.focus();
  }

  function renderModalFields(sheet, existingValues, prefill) {
    el.modalFields.innerHTML = '';
    const schema = sheet._schema || analyzeSheetSchema(sheet.headers);

    const suggestions = {
      container: distinctSorted(state.records.map((r) => r.container)),
      location: distinctSorted(
        state.records
          .map((r) => r.location)
          .concat(state.savedLocations.map((l) => l.name))
          .concat(['Cabinet K1', 'Cabinet K2', 'Cabinet K3', "Dadi's Room (Adjacent Bedroom) — Upper Cabinet"])
      ),
      category: distinctSorted(
        state.records
          .map((r) => r.category)
          .concat(['Travel Bags', 'Clothes', 'Documents', 'Winter Wear', 'Electronics', 'Accessories'])
      ),
      owner: distinctSorted(
        state.records
          .map((r) => r.owner)
          .concat(['Shrut Sanghvi', 'Nishith Sanghvi', 'Jhankhana Sanghvi', 'Shared'])
      ),
      status: distinctSorted(
        state.records
          .map((r) => r.status)
          .concat(['In Storage', 'In Use', 'Packed', 'Lent Out', 'Donate'])
      )
    };

    sheet.headers.forEach((header, idx) => {
      const wrap = document.createElement('div');
      wrap.className = 'stack-sm';
      const label = document.createElement('label');
      label.className = 'field-label';
      label.textContent = header;

      const isLongField = idx === schema.description || idx === schema.contents || idx === schema.notes;
      const isPhotoField = COL_MATCHERS.photo.test(header);
      const input = document.createElement(isLongField ? 'textarea' : 'input');
      input.className = isLongField ? 'input textarea' : 'input';
      if (!isLongField) input.type = 'text';
      else input.rows = 3;
      input.name = 'col_' + idx;
      input.placeholder = isPhotoField ? 'Upload a photo or paste Drive link' : 'Enter ' + header;

      let value = existingValues ? String(existingValues[idx] || '') : '';
      if (!existingValues) {
        if (idx === schema.bagId && !value) value = getNextBagId();
        if (prefill) {
          if (idx === schema.container && prefill.container && idx !== schema.bagId) value = prefill.container;
          if (idx === schema.location && prefill.location) value = prefill.location;
        }
        if (idx === schema.category && !value && /bag/i.test(sheet.name)) {
          value = 'Travel & Luggage';
        }
      }
      if (idx === schema.updated && !value) {
        value = new Date().toISOString().slice(0, 10);
      }
      input.value = value;

      wrap.appendChild(label);

      if (isPhotoField) {
        const uploadRow = document.createElement('div');
        uploadRow.className = 'photo-upload-row';
        uploadRow.appendChild(input);

        const fileInput = document.createElement('input');
        fileInput.type = 'file';
        fileInput.accept = 'image/*';
        fileInput.className = 'hidden';

        const pickBtn = document.createElement('button');
        pickBtn.type = 'button';
        pickBtn.className = 'btn btn-secondary btn-sm';
        pickBtn.textContent = '📷 Photo';

        const previewImg = document.createElement('img');
        previewImg.className = 'photo-preview-mini hidden';
        const existingId = extractDriveFileId(value);
        if (existingId) {
          previewImg.src = 'https://drive.google.com/thumbnail?id=' + existingId + '&sz=w400';
          previewImg.classList.remove('hidden');
        }

        pickBtn.addEventListener('click', () => fileInput.click());
        fileInput.addEventListener('change', async () => {
          const file = fileInput.files && fileInput.files[0];
          if (!file) return;
          setButtonLoading(pickBtn, true, 'Uploading...');
          try {
            const compressed = await compressImageFile(file, 1200, 0.82);
            previewImg.src = compressed.dataUrl;
            previewImg.classList.remove('hidden');
            const bagIdField = el.modalFields.querySelector('[name="col_' + schema.bagId + '"]');
            const prefix = bagIdField && bagIdField.value.trim() ? bagIdField.value.trim() + '-' : 'bag-';
            const res = await apiPost({
              action: 'upload_photo',
              token: state.token,
              folder: sheet.name,
              base64: compressed.dataUrl,
              mimeType: 'image/jpeg',
              fileName: prefix + Date.now() + '.jpg'
            });
            if (!res.ok) {
              toast(res.error || 'Photo upload failed. Make sure Code.gs is updated & Drive permission granted.', 'error');
              return;
            }
            input.value = res.url;
            toast('Photo uploaded to Google Drive!', 'success');
          } catch (err) {
            toast(err.message || 'Could not upload photo.', 'error');
          } finally {
            setButtonLoading(pickBtn, false, '📷 Photo');
            fileInput.value = '';
          }
        });

        uploadRow.appendChild(pickBtn);
        uploadRow.appendChild(fileInput);
        wrap.appendChild(uploadRow);
        wrap.appendChild(previewImg);
      } else {
        if (!isLongField) {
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
        }
        wrap.appendChild(input);
      }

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
    const uiValues = targetSheet.headers.map((_, idx) => {
      const field = el.modalFields.querySelector('[name="col_' + idx + '"]');
      let v = field ? field.value.trim() : '';
      if (idx === schema.updated) {
        v = new Date().toISOString().slice(0, 10);
      }
      return v;
    });

    // Map UI columns back to raw Google Sheet column positions (preserves blank Col A if present)
    let values = uiValues;
    if (targetSheet._colMap && targetSheet._rawColCount) {
      const rawArr = new Array(targetSheet._rawColCount).fill('');
      targetSheet._colMap.forEach((rawIdx, uiIdx) => {
        rawArr[rawIdx] = uiValues[uiIdx] !== undefined ? uiValues[uiIdx] : '';
      });
      values = rawArr;
    }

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
        toast(data.error || 'Failed to save.', 'error');
        return;
      }

      closeItemModal();
      toast(
        isMoved
          ? 'Moved to ' + selectedSheetName + '!'
          : isEdit
          ? 'Updated!'
          : 'Added to ' + selectedSheetName + '!',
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
    if (!window.confirm('Delete this entry from your Google Sheet?')) return;

    setButtonLoading(el.modalDeleteBtn, true, 'Deleting...');
    try {
      const data = await apiPost({
        action: 'delete_row',
        token: state.token,
        sheetName: state.editingContext.originalSheetName,
        rowNumber: state.editingContext.rowNumber
      });
      if (!data.ok) {
        toast(data.error || 'Failed to delete.', 'error');
        return;
      }
      closeItemModal();
      toast('Entry deleted.', 'success');
      await loadInventory();
    } catch (err) {
      toast(err.message || 'Delete failed.', 'error');
    } finally {
      setButtonLoading(el.modalDeleteBtn, false, 'Delete');
    }
  }

  /* ==================== CREATE / EDIT LOCATION MODAL ==================== */
  function openNewLocationModal(existingName) {
    const isEdit = Boolean(existingName);
    state.editingLocationOriginalName = isEdit ? existingName : null;

    const saved = isEdit
      ? state.savedLocations.find((l) => l.name.toLowerCase() === existingName.toLowerCase())
      : null;
    const existingPhoto = isEdit ? state.locationPhotos[existingName.toLowerCase()] : null;

    el.newLocModalTitle.textContent = isEdit ? 'Edit Location — ' + existingName : 'Add New Location';
    el.newLocSaveBtn.textContent = isEdit ? 'Save Location' : 'Add Location';
    el.newLocNameInput.value = isEdit ? existingName : '';
    el.newLocPhotoInput.value = existingPhoto ? existingPhoto.viewUrl : '';
    el.newLocNotesInput.value = saved && saved.notes ? saved.notes : '';

    if (existingPhoto) {
      el.newLocPhotoPreview.src = existingPhoto.thumbUrl;
      el.newLocPhotoPreview.classList.remove('hidden');
    } else {
      el.newLocPhotoPreview.src = '';
      el.newLocPhotoPreview.classList.add('hidden');
    }

    el.newLocModal.classList.remove('hidden');
    if (isEdit) {
      el.newLocPhotoInput.focus();
    } else {
      el.newLocNameInput.focus();
    }
  }

  function closeNewLocationModal() {
    el.newLocModal.classList.add('hidden');
    state.editingLocationOriginalName = null;
  }

  async function handleCreateNewLocation(e) {
    e.preventDefault();
    const originalName = state.editingLocationOriginalName;
    const name = el.newLocNameInput.value.trim();
    const photoUrl = el.newLocPhotoInput.value.trim();
    const notes = el.newLocNotesInput.value.trim();
    if (!name) return;

    setButtonLoading(el.newLocSaveBtn, true, 'Saving...');
    try {
      const photoId = extractDriveFileId(photoUrl);
      const photoObj = photoId
        ? {
            id: photoId,
            thumbUrl: 'https://drive.google.com/thumbnail?id=' + photoId + '&sz=w600',
            largeUrl: 'https://drive.google.com/thumbnail?id=' + photoId + '&sz=w1400',
            viewUrl: 'https://drive.google.com/file/d/' + photoId + '/view'
          }
        : null;

      // Save/update in Google Sheet "Locations" tab (shared across all family members)
      const data = await apiPost({
        action: 'save_location',
        token: state.token,
        originalName: originalName || '',
        name: name,
        photoUrl: photoUrl,
        notes: notes
      });

      if (!data.ok && /unknown action/i.test(String(data.error || ''))) {
        // Graceful fallback to localStorage if user hasn't redeployed Code.gs yet
        const list = safeJsonParse(localStorage.getItem(STORAGE_KEYS.CUSTOM_LOCATIONS)) || [];
        const matchKey = (originalName || name).toLowerCase();
        const idx = list.findIndex((l) => l.name.toLowerCase() === matchKey);
        const entry = { name: name, photo: photoObj, notes: notes };
        if (idx >= 0) list[idx] = entry;
        else list.push(entry);
        localStorage.setItem(STORAGE_KEYS.CUSTOM_LOCATIONS, JSON.stringify(list));
        closeNewLocationModal();
        toast('Location "' + name + '" saved!', 'success');
        await loadInventory();
        return;
      }

      if (!data.ok) {
        toast(data.error || 'Could not save location.', 'error');
        return;
      }

      closeNewLocationModal();
      toast(originalName ? 'Location "' + name + '" updated!' : 'Location "' + name + '" added!', 'success');
      await loadInventory();
    } catch (err) {
      toast(err.message || 'Failed to save location.', 'error');
    } finally {
      setButtonLoading(el.newLocSaveBtn, false, originalName ? 'Save Location' : 'Add Location');
    }
  }

  /* ==================== NEW INVENTORY MODAL ==================== */
  function openAreaModal() {
    el.areaNameInput.value = '';
    el.areaTemplateSelect.value = 'bags';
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

    const tpl = el.areaTemplateSelect.value || 'bags';
    const headers = COLUMN_TEMPLATES[tpl] || COLUMN_TEMPLATES.bags;

    setButtonLoading(el.areaCreateBtn, true, 'Creating...');
    try {
      const data = await apiPost({
        action: 'create_sheet',
        token: state.token,
        name: name,
        headers: headers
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

  function findAllDriveLinks(row) {
    const seen = new Set();
    const out = [];
    const candidates = [].concat(row.links || [], row.values || []);
    for (let i = 0; i < candidates.length; i++) {
      const id = extractDriveFileId(candidates[i]);
      if (id && !seen.has(id)) {
        seen.add(id);
        out.push({
          id: id,
          thumbUrl: 'https://drive.google.com/thumbnail?id=' + id + '&sz=w600',
          largeUrl: 'https://drive.google.com/thumbnail?id=' + id + '&sz=w1400',
          viewUrl: 'https://drive.google.com/file/d/' + id + '/view'
        });
      }
    }
    return out;
  }

  function findFirstDriveLink(row) {
    const all = findAllDriveLinks(row);
    return all.length ? all[0] : null;
  }

  async function fetchDrivePhotoViaProxy(fileId) {
    if (!fileId) return '';
    if (state.photoCache[fileId]) return state.photoCache[fileId];
    if (!state.photoPromises[fileId]) {
      state.photoPromises[fileId] = apiPost({
        action: 'get_photo',
        token: state.token,
        fileId: fileId
      })
        .then((res) => {
          if (res && res.ok && res.dataUrl) {
            state.photoCache[fileId] = res.dataUrl;
            return res.dataUrl;
          }
          return '';
        })
        .catch(() => '')
        .finally(() => {
          delete state.photoPromises[fileId];
        });
    }
    return state.photoPromises[fileId];
  }

  function attachDriveImgFallback(imgEl, fileId, onFinalFail) {
    if (!imgEl || !fileId) return;
    if (state.photoCache[fileId]) {
      imgEl.src = state.photoCache[fileId];
      return;
    }
    let triedProxy = false;
    imgEl.addEventListener('error', async () => {
      if (triedProxy) {
        if (onFinalFail) onFinalFail();
        return;
      }
      triedProxy = true;
      const dataUrl = await fetchDrivePhotoViaProxy(fileId);
      if (dataUrl) {
        imgEl.src = dataUrl;
      } else if (onFinalFail) {
        onFinalFail();
      }
    });
  }

  function openLightbox(imgUrl, driveUrl, caption, fileId) {
    el.lightboxImg.referrerPolicy = 'no-referrer';
    el.lightboxImg.src = (fileId && state.photoCache[fileId]) || imgUrl;
    if (fileId && !state.photoCache[fileId]) {
      el.lightboxImg.onerror = async () => {
        el.lightboxImg.onerror = null;
        const dataUrl = await fetchDrivePhotoViaProxy(fileId);
        if (dataUrl) el.lightboxImg.src = dataUrl;
      };
    } else {
      el.lightboxImg.onerror = null;
    }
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
    el.mobNavButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mobMode === state.storageMode);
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
    // Auth
    el.emailForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!state.selectedMember) {
        toast('Please select your profile first.', 'error');
        return;
      }
      handleRequestOtp(state.selectedMember.email);
    });

    el.changeEmailBtn.addEventListener('click', () => {
      el.authStepOtp.classList.add('hidden');
      el.authStepEmail.classList.remove('hidden');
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

    // Mode nav (desktop + mobile bottom nav)
    el.modeButtons.forEach((btn) => {
      btn.addEventListener('click', () => setStorageMode(btn.dataset.mode));
    });
    el.mobNavButtons.forEach((btn) => {
      btn.addEventListener('click', () => setStorageMode(btn.dataset.mobMode));
    });
    el.mobAddBtn.addEventListener('click', () => openItemModal(null, null, null, true));

    // Topbar
    el.printBtn.addEventListener('click', () => triggerPrettyPrint());
    el.refreshBtn.addEventListener('click', () => loadInventory());
    el.newLocationBtn.addEventListener('click', () => openNewLocationModal());
    el.addLocationInlineBtn.addEventListener('click', () => openNewLocationModal());
    el.newContainerBtn.addEventListener('click', () => openItemModal(null, null, null, true));
    el.logoutBtn.addEventListener('click', () => handleLogout());
    el.renameColsBtn.addEventListener('click', () => openColsModal());
    el.newAreaBtn.addEventListener('click', () => openAreaModal());

    // Search & Liked Filter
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

    el.likedFilterBtn.addEventListener('click', () => {
      state.likedOnly = !state.likedOnly;
      updateLikedFilterUI();
      renderWorkspace();
    });

    // Drilldown actions
    el.drilldownBackBtn.addEventListener('click', () => {
      if (state.drilldown && state.drilldown.type === 'container' && state.drilldown.parentLocation) {
        const parentLoc = state.drilldown.parentLocation;
        state.drilldown = { type: 'location', key: parentLoc };
        window.history.replaceState(null, '', '#room=' + encodeURIComponent(parentLoc));
      } else {
        state.drilldown = null;
        if (window.location.hash) {
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
        }
      }
      renderWorkspace();
    });

    el.drilldownEditLocBtn.addEventListener('click', () => {
      if (state.drilldown && state.drilldown.type === 'location') {
        openNewLocationModal(state.drilldown.key);
      }
    });

    el.drilldownLikeBtn.addEventListener('click', () => {
      if (state.drilldown && state.drilldown.type === 'container') {
        toggleLikeContainer(state.drilldown.key);
      }
    });

    el.drilldownLocationBtn.addEventListener('click', () => {
      if (state.drilldown && state.drilldown.type === 'container') {
        openLocationModal(state.drilldown.key);
      }
    });

    el.drilldownDescBtn.addEventListener('click', () => {
      if (state.drilldown && state.drilldown.type === 'container') {
        openDescModal(state.drilldown.key);
      }
    });

    el.drilldownPrintBtn.addEventListener('click', () => triggerPrettyPrint());

    el.drilldownAddBtn.addEventListener('click', () => {
      if (!state.drilldown) return openItemModal(null, null, null, false);
      const prefill =
        state.drilldown.type === 'container'
          ? { container: state.drilldown.key }
          : { location: state.drilldown.key };
      const matching = getFilteredRecords();
      const targetSheet = matching.length ? matching[0].sheet : null;
      if (state.drilldown.type === 'container' && matching.length && matching[0].location) {
        prefill.location = matching[0].location;
      }
      openItemModal(targetSheet, null, prefill, false);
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

    // Location Modal
    el.locationForm.addEventListener('submit', handleSaveContainerLocation);
    el.locationCloseBtn.addEventListener('click', closeLocationModal);
    el.locationCancelBtn.addEventListener('click', closeLocationModal);
    el.locationModal.addEventListener('click', (e) => {
      if (e.target === el.locationModal) closeLocationModal();
    });

    // Description Modal
    el.descForm.addEventListener('submit', handleSaveDescription);
    el.descCloseBtn.addEventListener('click', closeDescModal);
    el.descCancelBtn.addEventListener('click', closeDescModal);
    el.descModal.addEventListener('click', (e) => {
      if (e.target === el.descModal) closeDescModal();
    });

    // Columns Modal
    el.colsSheetSelect.addEventListener('change', () => {
      const sheets = (state.inventory && state.inventory.sheets) || [];
      const s = sheets.find((sh) => sh.name === el.colsSheetSelect.value);
      if (s) renderColInputs(s.headers);
    });
    el.addColInputBtn.addEventListener('click', () => {
      const count = el.colsInputsList.querySelectorAll('.col-edit-row').length;
      appendColInputRow('', count + 1);
    });
    el.colPresetBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const tpl = COLUMN_TEMPLATES[btn.dataset.colPreset];
        if (tpl) renderColInputs(tpl);
      });
    });
    el.colsForm.addEventListener('submit', handleSaveColumns);
    el.colsCloseBtn.addEventListener('click', closeColsModal);
    el.colsCancelBtn.addEventListener('click', closeColsModal);
    el.colsModal.addEventListener('click', (e) => {
      if (e.target === el.colsModal) closeColsModal();
    });

    // New Location Modal
    el.newLocForm.addEventListener('submit', handleCreateNewLocation);
    el.newLocCloseBtn.addEventListener('click', closeNewLocationModal);
    el.newLocCancelBtn.addEventListener('click', closeNewLocationModal);
    el.newLocModal.addEventListener('click', (e) => {
      if (e.target === el.newLocModal) closeNewLocationModal();
    });
    el.locPresetChips.forEach((chip) => {
      chip.addEventListener('click', () => {
        el.newLocNameInput.value = chip.dataset.locPreset;
        el.newLocNameInput.focus();
      });
    });
    el.newLocPhotoBtn.addEventListener('click', () => el.newLocPhotoFile.click());
    el.newLocPhotoFile.addEventListener('change', async () => {
      const file = el.newLocPhotoFile.files && el.newLocPhotoFile.files[0];
      if (!file) return;
      setButtonLoading(el.newLocPhotoBtn, true, 'Uploading...');
      try {
        const compressed = await compressImageFile(file, 1200, 0.82);
        el.newLocPhotoPreview.src = compressed.dataUrl;
        el.newLocPhotoPreview.classList.remove('hidden');
        const locPrefix = (el.newLocNameInput.value.trim() || 'location').replace(/[^a-zA-Z0-9]+/g, '-');
        const res = await apiPost({
          action: 'upload_photo',
          token: state.token,
          folder: 'Locations & Cabinets',
          base64: compressed.dataUrl,
          mimeType: 'image/jpeg',
          fileName: locPrefix + '-' + Date.now() + '.jpg'
        });
        if (!res.ok) {
          toast(res.error || 'Photo upload failed.', 'error');
          return;
        }
        el.newLocPhotoInput.value = res.url;
        toast('Location photo uploaded to Drive!', 'success');
      } catch (err) {
        toast(err.message || 'Could not upload photo.', 'error');
      } finally {
        setButtonLoading(el.newLocPhotoBtn, false, '📷 Photo');
        el.newLocPhotoFile.value = '';
      }
    });

    // Area / Inventory Modal
    el.areaForm.addEventListener('submit', handleCreateArea);
    el.areaCloseBtn.addEventListener('click', closeAreaModal);
    el.areaCancelBtn.addEventListener('click', closeAreaModal);
    el.areaModal.addEventListener('click', (e) => {
      if (e.target === el.areaModal) closeAreaModal();
    });
    el.areaPresetChips.forEach((chip) => {
      chip.addEventListener('click', () => {
        el.areaNameInput.value = chip.dataset.preset;
        if (chip.dataset.tpl) el.areaTemplateSelect.value = chip.dataset.tpl;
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
        closeLocationModal();
        closeNewLocationModal();
        closeDescModal();
        closeColsModal();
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
  function compressImageFile(file, maxWidth, quality) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Failed to read image file.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Invalid image file.'));
        img.onload = () => {
          let w = img.width;
          let h = img.height;
          if (w > maxWidth) {
            h = Math.round((h * maxWidth) / w);
            w = maxWidth;
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          resolve({ dataUrl: canvas.toDataURL('image/jpeg', quality || 0.82) });
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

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
