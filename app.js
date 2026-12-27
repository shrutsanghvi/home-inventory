(function () {
  'use strict';

  const CONFIG = window.HOME_INVENTORY_CONFIG || {};
  const STORAGE_KEYS = {
    API_URL: 'home_inventory_api_url',
    TOKEN: 'home_inventory_token',
    USER: 'home_inventory_user',
    VIEW_MODE: 'home_inventory_view_mode'
  };

  const state = {
    apiUrl: '',
    token: localStorage.getItem(STORAGE_KEYS.TOKEN) || '',
    user: safeJsonParse(localStorage.getItem(STORAGE_KEYS.USER)),
    pendingEmail: '',
    resendTimer: null,
    resendSeconds: 0,
    inventory: null,
    activeTab: '__ALL__',
    searchQuery: '',
    filterColumnIndex: -1,
    filterValue: '',
    viewMode: localStorage.getItem(STORAGE_KEYS.VIEW_MODE) || 'cards',
    editingContext: null // { sheetName, rowNumber, headers, values }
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

    searchInput: document.getElementById('search-input'),
    clearSearchBtn: document.getElementById('clear-search-btn'),
    filterSelect: document.getElementById('filter-select'),
    viewCardsBtn: document.getElementById('view-cards-btn'),
    viewTableBtn: document.getElementById('view-table-btn'),
    tabsBar: document.getElementById('tabs-bar'),
    statsStrip: document.getElementById('stats-strip'),
    loadingState: document.getElementById('loading-state'),
    emptyState: document.getElementById('empty-state'),
    cardsContainer: document.getElementById('cards-container'),
    tableContainer: document.getElementById('table-container'),

    itemModal: document.getElementById('item-modal'),
    modalTitle: document.getElementById('modal-title'),
    modalFields: document.getElementById('modal-fields'),
    itemForm: document.getElementById('item-form'),
    modalCloseBtn: document.getElementById('modal-close-btn'),
    modalCancelBtn: document.getElementById('modal-cancel-btn'),
    modalDeleteBtn: document.getElementById('modal-delete-btn'),
    modalSaveBtn: document.getElementById('modal-save-btn'),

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
      throw new Error('Unexpected response from Google Apps Script. Verify deployment access is set to "Anyone".');
    }

    if (data && data.authError) {
      clearSession();
      showView('auth');
      toast(data.error || 'Session expired. Please sign in again.', 'error');
      throw new Error(data.error || 'Session expired');
    }

    return data;
  }

  /* ==================== SETUP & AUTH ==================== */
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
      toast('Welcome back, ' + (state.user.name || state.user.email) + '!', 'success');
      await loadInventory();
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

  /* ==================== INVENTORY LOAD & RENDER ==================== */
  async function loadInventory() {
    el.loadingState.classList.remove('hidden');
    el.cardsContainer.innerHTML = '';
    el.tableContainer.innerHTML = '';
    el.emptyState.classList.add('hidden');

    try {
      const data = await apiPost({ action: 'get_inventory', token: state.token });
      if (!data.ok) {
        toast(data.error || 'Could not load inventory.', 'error');
        return false;
      }

      state.inventory = data;
      el.spreadsheetTitle.textContent = data.spreadsheetName || 'Home Inventory';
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
        state.activeTab = sheets.length === 1 ? sheets[0].name : '__ALL__';
      }

      renderTabs();
      updateSmartFilter();
      renderInventory();
      return true;
    } catch (err) {
      toast(err.message || 'Failed to sync inventory.', 'error');
      return false;
    } finally {
      el.loadingState.classList.add('hidden');
    }
  }

  function renderTabs() {
    const sheets = (state.inventory && state.inventory.sheets) || [];
    const totalCount = sheets.reduce((sum, s) => sum + s.rows.length, 0);
    el.tabsBar.innerHTML = '';

    if (sheets.length > 1) {
      el.tabsBar.appendChild(createTabButton('__ALL__', 'All Tabs', totalCount));
    }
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
      state.filterValue = '';
      renderTabs();
      updateSmartFilter();
      renderInventory();
    });
    return btn;
  }

  function updateSmartFilter() {
    const sheets = (state.inventory && state.inventory.sheets) || [];
    const activeSheet = sheets.find((s) => s.name === state.activeTab);

    if (!activeSheet || !activeSheet.rows.length) {
      state.filterColumnIndex = -1;
      el.filterSelect.classList.add('hidden');
      return;
    }

    // Prefer columns named Bag, Location, Room, Category, Container, Box, Owner, Status
    const preferredRegex = /(bag|location|room|category|container|box|shelf|drawer|owner|status|type)/i;
    let chosenIdx = activeSheet.headers.findIndex((h) => preferredRegex.test(h));

    if (chosenIdx === -1) {
      // Otherwise pick first column with 2..30 distinct non-empty values
      for (let i = 0; i < activeSheet.headers.length; i++) {
        const distinct = new Set(
          activeSheet.rows.map((r) => String(r.values[i] || '').trim()).filter(Boolean)
        );
        if (distinct.size >= 2 && distinct.size <= 30) {
          chosenIdx = i;
          break;
        }
      }
    }

    if (chosenIdx === -1) {
      state.filterColumnIndex = -1;
      el.filterSelect.classList.add('hidden');
      return;
    }

    const values = Array.from(
      new Set(activeSheet.rows.map((r) => String(r.values[chosenIdx] || '').trim()).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b));

    if (values.length < 2) {
      state.filterColumnIndex = -1;
      el.filterSelect.classList.add('hidden');
      return;
    }

    state.filterColumnIndex = chosenIdx;
    const headerName = activeSheet.headers[chosenIdx];
    el.filterSelect.innerHTML =
      '<option value="">All ' + escapeHtml(headerName) + '</option>' +
      values
        .map((v) => '<option value="' + escapeAttr(v) + '">' + escapeHtml(v) + '</option>')
        .join('');
    el.filterSelect.value = state.filterValue;
    el.filterSelect.classList.remove('hidden');
  }

  function getFilteredItems() {
    const sheets = (state.inventory && state.inventory.sheets) || [];
    const query = state.searchQuery.trim().toLowerCase();
    const items = [];

    sheets.forEach((sheet) => {
      if (state.activeTab !== '__ALL__' && sheet.name !== state.activeTab) return;

      sheet.rows.forEach((row) => {
        if (
          state.activeTab !== '__ALL__' &&
          state.filterColumnIndex >= 0 &&
          state.filterValue
        ) {
          const cellVal = String(row.values[state.filterColumnIndex] || '').trim();
          if (cellVal !== state.filterValue) return;
        }

        if (query) {
          const haystack = (
            sheet.name +
            ' ' +
            row.values.join(' ') +
            ' ' +
            (row.links || []).join(' ')
          ).toLowerCase();
          if (!haystack.includes(query)) return;
        }

        items.push({ sheet: sheet, row: row });
      });
    });

    return items;
  }

  function renderInventory() {
    const items = getFilteredItems();
    const sheets = (state.inventory && state.inventory.sheets) || [];
    const totalRows = sheets.reduce((sum, s) => sum + s.rows.length, 0);

    el.statsStrip.innerHTML =
      '<span>Showing <strong>' + items.length + '</strong> of ' + totalRows + ' items</span>' +
      (CONFIG.SPREADSHEET_URL
        ? '<a href="' + escapeAttr(CONFIG.SPREADSHEET_URL) + '" target="_blank" rel="noopener">Open Google Sheet ↗</a>'
        : '');

    if (!items.length) {
      el.cardsContainer.classList.add('hidden');
      el.tableContainer.classList.add('hidden');
      el.emptyState.classList.remove('hidden');
      return;
    }

    el.emptyState.classList.add('hidden');

    if (state.viewMode === 'table' && state.activeTab !== '__ALL__') {
      el.cardsContainer.classList.add('hidden');
      el.tableContainer.classList.remove('hidden');
      renderTable(items);
    } else {
      el.tableContainer.classList.add('hidden');
      el.cardsContainer.classList.remove('hidden');
      renderCards(items);
    }
  }

  function renderCards(items) {
    const frag = document.createDocumentFragment();

    items.forEach(({ sheet, row }) => {
      const card = document.createElement('article');
      card.className = 'item-card';

      // Find first Google Drive image/file link in the row
      const drivePhoto = findFirstDriveLink(row);
      if (drivePhoto) {
        const photoWrap = document.createElement('div');
        photoWrap.className = 'item-photo-wrap';
        photoWrap.innerHTML =
          '<img loading="lazy" src="' + escapeAttr(drivePhoto.thumbUrl) + '" alt="Item photo" />' +
          '<span class="item-photo-badge">Drive Photo</span>';
        const img = photoWrap.querySelector('img');
        img.addEventListener('error', () => {
          photoWrap.classList.add('hidden');
        });
        photoWrap.addEventListener('click', () => {
          openLightbox(drivePhoto.largeUrl, drivePhoto.viewUrl, row.values[0] || sheet.name);
        });
        card.appendChild(photoWrap);
      }

      const body = document.createElement('div');
      body.className = 'item-body';

      const primaryVal = row.values.find((v) => String(v || '').trim() !== '') || 'Untitled Item';
      const primaryIdx = row.values.indexOf(primaryVal);

      const headerHtml =
        '<div class="item-header">' +
        '<h3 class="item-title">' + escapeHtml(primaryVal) + '</h3>' +
        (state.activeTab === '__ALL__'
          ? '<span class="sheet-pill">' + escapeHtml(sheet.name) + '</span>'
          : '') +
        '</div>';

      body.innerHTML = headerHtml;

      const fieldsWrap = document.createElement('div');
      fieldsWrap.className = 'item-fields';

      sheet.headers.forEach((header, idx) => {
        if (idx === primaryIdx) return;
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

      body.appendChild(fieldsWrap);

      const actions = document.createElement('div');
      actions.className = 'item-actions';
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-ghost btn-sm';
      editBtn.textContent = 'Edit';
      editBtn.addEventListener('click', () => openItemModal(sheet, row));
      actions.appendChild(editBtn);
      body.appendChild(actions);

      card.appendChild(body);
      frag.appendChild(card);
    });

    el.cardsContainer.innerHTML = '';
    el.cardsContainer.appendChild(frag);
  }

  function renderTable(items) {
    const sheet = items[0].sheet;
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
    items.forEach(({ row }) => {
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
      editBtn.addEventListener('click', () => openItemModal(sheet, row));
      actionTd.appendChild(editBtn);
      tr.appendChild(actionTd);
      tbody.appendChild(tr);
    });

    table.appendChild(tbody);
    el.tableContainer.innerHTML = '';
    el.tableContainer.appendChild(table);
  }

  /* ==================== ADD / EDIT / DELETE MODAL ==================== */
  function openItemModal(sheet, row) {
    const sheets = (state.inventory && state.inventory.sheets) || [];
    const targetSheet =
      sheet ||
      sheets.find((s) => s.name === state.activeTab) ||
      sheets[0];

    if (!targetSheet || !targetSheet.headers.length) {
      toast('No sheet columns available to add items.', 'error');
      return;
    }

    const isEdit = Boolean(row);
    state.editingContext = {
      sheetName: targetSheet.name,
      rowNumber: isEdit ? row.rowNumber : null,
      headers: targetSheet.headers
    };

    el.modalTitle.textContent = (isEdit ? 'Edit Item' : 'Add Item') + ' — ' + targetSheet.name;
    el.modalDeleteBtn.classList.toggle('hidden', !isEdit);

    el.modalFields.innerHTML = '';
    targetSheet.headers.forEach((header, idx) => {
      const wrap = document.createElement('div');
      wrap.className = 'stack-sm';
      const label = document.createElement('label');
      label.className = 'field-label';
      label.textContent = header;

      const input = document.createElement('input');
      input.className = 'input';
      input.type = 'text';
      input.name = 'col_' + idx;
      input.value = isEdit ? String(row.values[idx] || '') : '';
      input.placeholder = 'Enter ' + header;

      wrap.appendChild(label);
      wrap.appendChild(input);
      el.modalFields.appendChild(wrap);
    });

    el.itemModal.classList.remove('hidden');
    const firstInput = el.modalFields.querySelector('input');
    if (firstInput) firstInput.focus();
  }

  function closeItemModal() {
    el.itemModal.classList.add('hidden');
    state.editingContext = null;
  }

  async function handleSaveItem(e) {
    e.preventDefault();
    if (!state.editingContext) return;

    const { sheetName, rowNumber, headers } = state.editingContext;
    const values = headers.map((_, idx) => {
      const input = el.modalFields.querySelector('input[name="col_' + idx + '"]');
      return input ? input.value.trim() : '';
    });

    setButtonLoading(el.modalSaveBtn, true, 'Saving...');
    try {
      const action = rowNumber ? 'update_row' : 'add_row';
      const data = await apiPost({
        action: action,
        token: state.token,
        sheetName: sheetName,
        rowNumber: rowNumber,
        values: values
      });

      if (!data.ok) {
        toast(data.error || 'Failed to save item.', 'error');
        return;
      }

      closeItemModal();
      toast(rowNumber ? 'Item updated!' : 'Item added to Google Sheet!', 'success');
      await loadInventory();
    } catch (err) {
      toast(err.message || 'Save failed.', 'error');
    } finally {
      setButtonLoading(el.modalSaveBtn, false, 'Save');
    }
  }

  async function handleDeleteItem() {
    if (!state.editingContext || !state.editingContext.rowNumber) return;
    if (!window.confirm('Delete this row from your Google Sheet?')) return;

    const { sheetName, rowNumber } = state.editingContext;
    setButtonLoading(el.modalDeleteBtn, true, 'Deleting...');
    try {
      const data = await apiPost({
        action: 'delete_row',
        token: state.token,
        sheetName: sheetName,
        rowNumber: rowNumber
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

  /* ==================== GOOGLE DRIVE HELPERS ==================== */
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

  /* ==================== EVENTS ==================== */
  function bindEvents() {
    // Setup form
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
        toast('Could not copy automatically. Click "View Code.gs" instead.', 'error');
      }
    });

    el.openSetupFromAuth.addEventListener('click', () => {
      el.apiUrlInput.value = state.apiUrl || '';
      showView('setup');
    });

    // Email OTP
    el.emailForm.addEventListener('submit', (e) => {
      e.preventDefault();
      handleRequestOtp(el.emailInput.value);
    });

    el.changeEmailBtn.addEventListener('click', () => {
      el.authStepOtp.classList.add('hidden');
      el.authStepEmail.classList.remove('hidden');
      el.emailInput.focus();
    });

    el.resendOtpBtn.addEventListener('click', () => {
      handleRequestOtp(state.pendingEmail);
    });

    el.otpForm.addEventListener('submit', (e) => {
      e.preventDefault();
      handleVerifyOtp();
    });

    // OTP 6-box keyboard & paste UX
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

    // Dashboard controls
    el.refreshBtn.addEventListener('click', () => loadInventory());
    el.addItemBtn.addEventListener('click', () => openItemModal(null, null));
    el.logoutBtn.addEventListener('click', () => handleLogout());

    el.searchInput.addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      el.clearSearchBtn.classList.toggle('hidden', !state.searchQuery);
      renderInventory();
    });

    el.clearSearchBtn.addEventListener('click', () => {
      state.searchQuery = '';
      el.searchInput.value = '';
      el.clearSearchBtn.classList.add('hidden');
      renderInventory();
    });

    el.filterSelect.addEventListener('change', (e) => {
      state.filterValue = e.target.value;
      renderInventory();
    });

    el.viewCardsBtn.addEventListener('click', () => setViewMode('cards'));
    el.viewTableBtn.addEventListener('click', () => setViewMode('table'));

    // Modals
    el.itemForm.addEventListener('submit', handleSaveItem);
    el.modalCloseBtn.addEventListener('click', closeItemModal);
    el.modalCancelBtn.addEventListener('click', closeItemModal);
    el.modalDeleteBtn.addEventListener('click', handleDeleteItem);
    el.itemModal.addEventListener('click', (e) => {
      if (e.target === el.itemModal) closeItemModal();
    });

    el.lightboxCloseBtn.addEventListener('click', closeLightbox);
    el.lightboxModal.addEventListener('click', (e) => {
      if (e.target === el.lightboxModal) closeLightbox();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeItemModal();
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

  function setViewMode(mode) {
    state.viewMode = mode;
    localStorage.setItem(STORAGE_KEYS.VIEW_MODE, mode);
    applyViewModeUI();
    renderInventory();
  }

  function applyViewModeUI() {
    el.viewCardsBtn.classList.toggle('active', state.viewMode === 'cards');
    el.viewTableBtn.classList.toggle('active', state.viewMode === 'table');
  }

  /* ==================== UTILS ==================== */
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
