/**
 * Home Inventory — Google Apps Script Backend
 * Provides Email OTP Authentication + Private Google Sheet & Drive Sync
 *
 * Deployment:
 * 1. Open your Google Sheet -> Extensions -> Apps Script
 * 2. Paste this entire file into Code.gs and Save
 * 3. Click Deploy -> New deployment -> Web app
 *    - Execute as: Me (snssanghvi@gmail.com)
 *    - Who has access: Anyone
 * 4. Copy the Web App URL (ends with /exec) into config.js on GitHub Pages
 */

const SPREADSHEET_ID = '15MhQqAx-BNrNj8bvvFnr9iu1Tr4yl8uHASv4CKmEurY';

const ALLOWED_USERS = {
  'snssanghvi@gmail.com': { name: 'Shrut', role: 'Admin' },
  'drnssjns@gmail.com': { name: 'Nishith Sanghvi', role: 'Family' },
  'drjnsnss@gmail.com': { name: 'Mom', role: 'Family' }
};

const OTP_TTL_SECONDS = 600; // 10 minutes
const OTP_COOLDOWN_SECONDS = 30;
const MAX_OTP_ATTEMPTS = 5;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

/**
 * Health check endpoint (never returns private data)
 */
function doGet() {
  return jsonResponse({
    ok: true,
    service: 'Home Inventory API',
    version: '1.0.0',
    timestamp: new Date().toISOString()
  });
}

/**
 * Main JSON POST router
 * Frontend sends Content-Type: text/plain;charset=utf-8 to avoid CORS preflight
 */
function doPost(e) {
  try {
    const raw = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const body = JSON.parse(raw);
    const action = String(body.action || '').trim();

    switch (action) {
      case 'request_otp':
        return jsonResponse(handleRequestOtp(body));
      case 'verify_otp':
        return jsonResponse(handleVerifyOtp(body));
      case 'check_session':
        return jsonResponse(handleCheckSession(body));
      case 'logout':
        return jsonResponse(handleLogout(body));
      case 'get_inventory':
        return jsonResponse(handleGetInventory(body));
      case 'add_row':
        return jsonResponse(handleAddRow(body));
      case 'update_row':
        return jsonResponse(handleUpdateRow(body));
      case 'delete_row':
        return jsonResponse(handleDeleteRow(body));
      case 'create_sheet':
        return jsonResponse(handleCreateSheet(body));
      case 'move_row':
        return jsonResponse(handleMoveRow(body));
      case 'rename_columns':
        return jsonResponse(handleRenameColumns(body));
      case 'batch_update_cells':
        return jsonResponse(handleBatchUpdateCells(body));
      case 'upload_photo':
        return jsonResponse(handleUploadPhoto(body));
      case 'get_photo':
        return jsonResponse(handleGetPhoto(body));
      case 'add_location':
        return jsonResponse(handleSaveLocation(body));
      case 'save_location':
        return jsonResponse(handleSaveLocation(body));
      case 'organize_drive':
        if (!validateSession(body.token)) {
          return jsonResponse({ ok: false, authError: true, error: 'Session expired. Please sign in again.' });
        }
        return jsonResponse(setupHomeStorageDriveInternal());
      default:
        return jsonResponse({ ok: false, error: 'Unknown action: ' + action });
    }
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: err && err.message ? err.message : 'Internal server error'
    });
  }
}

/* ==================== AUTHENTICATION ==================== */

function handleRequestOtp(body) {
  const email = normalizeEmail(body.email);
  const user = ALLOWED_USERS[email];
  if (!user) {
    return { ok: false, error: 'This email is not authorized for Home Inventory.' };
  }

  const cache = CacheService.getScriptCache();
  const cooldownKey = 'otp_cd_' + sha256(email);
  if (cache.get(cooldownKey)) {
    return {
      ok: false,
      error: 'Please wait 30 seconds before requesting another code.'
    };
  }

  const otp = generateOtp();
  const salt = Utilities.getUuid();
  const otpRecord = {
    hash: sha256(otp + ':' + salt),
    salt: salt,
    attempts: 0,
    createdAt: Date.now()
  };

  cache.put('otp_' + sha256(email), JSON.stringify(otpRecord), OTP_TTL_SECONDS);
  cache.put(cooldownKey, '1', OTP_COOLDOWN_SECONDS);

  const subject = 'Your Home Inventory Login Code: ' + otp;
  const plainBody =
    'Hi ' + user.name + ',\n\n' +
    'Your 6-digit login code for Home Inventory is: ' + otp + '\n\n' +
    'This code expires in 10 minutes. If you did not request this, you can safely ignore this email.';

  const htmlBody =
    '<div style="font-family: -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif; max-width: 440px; margin: 0 auto; padding: 24px; background: #0f172a; color: #f8fafc; border-radius: 16px;">' +
    '<h2 style="margin: 0 0 8px; font-size: 20px; color: #f8fafc;">Home Inventory</h2>' +
    '<p style="margin: 0 0 20px; color: #94a3b8; font-size: 14px;">Hi ' + escapeHtml(user.name) + ', use this code to sign in:</p>' +
    '<div style="background: #1e293b; border: 1px solid #334155; border-radius: 12px; padding: 18px; text-align: center; letter-spacing: 8px; font-size: 32px; font-weight: 700; color: #38bdf8;">' +
    otp +
    '</div>' +
    '<p style="margin: 20px 0 0; color: #64748b; font-size: 12px;">Expires in 10 minutes. Single-use only.</p>' +
    '</div>';

  MailApp.sendEmail({
    to: email,
    subject: subject,
    body: plainBody,
    htmlBody: htmlBody,
    name: 'Home Inventory'
  });

  return {
    ok: true,
    message: 'OTP sent to ' + email,
    expiresInSeconds: OTP_TTL_SECONDS
  };
}

function handleVerifyOtp(body) {
  const email = normalizeEmail(body.email);
  const otp = String(body.otp || '').replace(/\s+/g, '');
  const user = ALLOWED_USERS[email];

  if (!user) {
    return { ok: false, error: 'Unauthorized email.' };
  }
  if (!/^\d{6}$/.test(otp)) {
    return { ok: false, error: 'Please enter a valid 6-digit code.' };
  }

  const cache = CacheService.getScriptCache();
  const key = 'otp_' + sha256(email);
  const raw = cache.get(key);
  if (!raw) {
    return { ok: false, error: 'OTP expired or not found. Please request a new code.' };
  }

  const record = JSON.parse(raw);
  const expectedHash = sha256(otp + ':' + record.salt);

  if (expectedHash !== record.hash) {
    record.attempts = (record.attempts || 0) + 1;
    if (record.attempts >= MAX_OTP_ATTEMPTS) {
      cache.remove(key);
      return { ok: false, error: 'Too many invalid attempts. Please request a new code.' };
    }
    cache.put(key, JSON.stringify(record), OTP_TTL_SECONDS);
    return {
      ok: false,
      error: 'Incorrect code. ' + (MAX_OTP_ATTEMPTS - record.attempts) + ' attempts remaining.'
    };
  }

  // Valid OTP — consume immediately
  cache.remove(key);

  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const sessionData = {
    email: email,
    name: user.name,
    role: user.role,
    expiresAt: expiresAt
  };

  const props = PropertiesService.getScriptProperties();
  props.setProperty('sess_' + sha256(token), JSON.stringify(sessionData));
  cleanupExpiredSessions(props);

  return {
    ok: true,
    token: token,
    user: { email: email, name: user.name, role: user.role },
    expiresAt: expiresAt
  };
}

function handleCheckSession(body) {
  const session = validateSession(body.token);
  if (!session) {
    return { ok: false, error: 'Session expired. Please sign in again.' };
  }
  return {
    ok: true,
    user: { email: session.email, name: session.name, role: session.role },
    expiresAt: session.expiresAt
  };
}

function handleLogout(body) {
  const token = String(body.token || '');
  if (token) {
    PropertiesService.getScriptProperties().deleteProperty('sess_' + sha256(token));
  }
  return { ok: true };
}

function validateSession(token) {
  if (!token || typeof token !== 'string') return null;
  const props = PropertiesService.getScriptProperties();
  const key = 'sess_' + sha256(token);
  const raw = props.getProperty(key);
  if (!raw) return null;

  try {
    const session = JSON.parse(raw);
    if (!session.expiresAt || Date.now() > session.expiresAt) {
      props.deleteProperty(key);
      return null;
    }
    if (!ALLOWED_USERS[session.email]) {
      props.deleteProperty(key);
      return null;
    }
    return session;
  } catch (e) {
    props.deleteProperty(key);
    return null;
  }
}

function cleanupExpiredSessions(props) {
  const all = props.getProperties();
  const now = Date.now();
  Object.keys(all).forEach(function (k) {
    if (k.indexOf('sess_') !== 0) return;
    try {
      const s = JSON.parse(all[k]);
      if (!s.expiresAt || now > s.expiresAt) {
        props.deleteProperty(k);
      }
    } catch (e) {
      props.deleteProperty(k);
    }
  });
}

/* ==================== INVENTORY DATA ==================== */

function getSpreadsheet() {
  try {
    const active = SpreadsheetApp.getActiveSpreadsheet();
    if (active && active.getId() === SPREADSHEET_ID) {
      return active;
    }
  } catch (e) {
    // Fallback to openById
  }
  return SpreadsheetApp.openById(SPREADSHEET_ID);
}

function handleGetInventory(body) {
  const session = validateSession(body.token);
  if (!session) {
    return { ok: false, authError: true, error: 'Session expired. Please sign in again.' };
  }

  const ss = getSpreadsheet();
  const sheets = ss.getSheets();
  const resultSheets = [];

  sheets.forEach(function (sheet) {
    const lastRow = sheet.getLastRow();
    const lastCol = sheet.getLastColumn();

    if (lastRow === 0 || lastCol === 0) {
      resultSheets.push({
        name: sheet.getName(),
        gid: sheet.getSheetId(),
        headers: [],
        rows: []
      });
      return;
    }

    const range = sheet.getRange(1, 1, lastRow, lastCol);
    const displayValues = range.getDisplayValues();
    const richTextValues = range.getRichTextValues();

    const headers = displayValues[0].map(function (h, idx) {
      const trimmed = String(h || '').trim();
      return trimmed || 'Column ' + (idx + 1);
    });

    const rows = [];
    for (let r = 1; r < displayValues.length; r++) {
      const rowVals = displayValues[r];
      const isEmpty = rowVals.every(function (cell) {
        return String(cell || '').trim() === '';
      });
      if (isEmpty) continue;

      const links = [];
      for (let c = 0; c < rowVals.length; c++) {
        let linkUrl = '';
        try {
          const rt = richTextValues[r][c];
          if (rt) {
            linkUrl = rt.getLinkUrl() || '';
            if (!linkUrl) {
              const runs = rt.getRuns();
              for (let k = 0; k < runs.length; k++) {
                if (runs[k].getLinkUrl()) {
                  linkUrl = runs[k].getLinkUrl();
                  break;
                }
              }
            }
          }
        } catch (e) {
          // Ignore rich text errors
        }
        if (!linkUrl) {
          const match = String(rowVals[c] || '').match(/https?:\/\/[^\s]+/i);
          if (match) linkUrl = match[0];
        }
        links.push(linkUrl);
      }

      rows.push({
        rowNumber: r + 1, // 1-indexed sheet row number
        values: rowVals,
        links: links
      });
    }

    resultSheets.push({
      name: sheet.getName(),
      gid: sheet.getSheetId(),
      headers: headers,
      rows: rows
    });
  });

  return {
    ok: true,
    spreadsheetName: ss.getName(),
    spreadsheetUrl: ss.getUrl(),
    sheets: resultSheets,
    updatedAt: new Date().toISOString()
  };
}

function handleAddRow(body) {
  const session = validateSession(body.token);
  if (!session) {
    return { ok: false, authError: true, error: 'Session expired. Please sign in again.' };
  }

  const sheetName = String(body.sheetName || '');
  const values = Array.isArray(body.values) ? body.values : [];
  const ss = getSpreadsheet();
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    return { ok: false, error: 'Sheet not found: ' + sheetName };
  }

  sheet.appendRow(values);
  return {
    ok: true,
    rowNumber: sheet.getLastRow()
  };
}

function handleUpdateRow(body) {
  const session = validateSession(body.token);
  if (!session) {
    return { ok: false, authError: true, error: 'Session expired. Please sign in again.' };
  }

  const sheetName = String(body.sheetName || '');
  const rowNumber = Number(body.rowNumber);
  const values = Array.isArray(body.values) ? body.values : [];

  if (!rowNumber || rowNumber < 2) {
    return { ok: false, error: 'Invalid row number.' };
  }

  const ss = getSpreadsheet();
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    return { ok: false, error: 'Sheet not found: ' + sheetName };
  }

  sheet.getRange(rowNumber, 1, 1, values.length).setValues([values]);
  return { ok: true };
}

function handleDeleteRow(body) {
  const session = validateSession(body.token);
  if (!session) {
    return { ok: false, authError: true, error: 'Session expired. Please sign in again.' };
  }

  const sheetName = String(body.sheetName || '');
  const rowNumber = Number(body.rowNumber);
  if (!rowNumber || rowNumber < 2) {
    return { ok: false, error: 'Invalid row number.' };
  }

  const ss = getSpreadsheet();
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    return { ok: false, error: 'Sheet not found: ' + sheetName };
  }

  sheet.deleteRow(rowNumber);
  return { ok: true };
}

function handleCreateSheet(body) {
  const session = validateSession(body.token);
  if (!session) {
    return { ok: false, authError: true, error: 'Session expired. Please sign in again.' };
  }

  const name = String(body.name || '').trim();
  if (!name) {
    return { ok: false, error: 'Storage area name is required.' };
  }

  const ss = getSpreadsheet();
  if (ss.getSheetByName(name)) {
    return { ok: false, error: 'A tab named "' + name + '" already exists.' };
  }

  const defaultHeaders = [
    'Item Name',
    'Bag / Container',
    'Room / Location',
    'Category',
    'Qty',
    'Owner',
    'Status',
    'Photo / Drive Link',
    'Notes',
    'Last Updated'
  ];
  const headers =
    Array.isArray(body.headers) && body.headers.length ? body.headers : defaultHeaders;

  const sheet = ss.insertSheet(name);
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  sheet.setFrozenRows(1);

  return {
    ok: true,
    sheetName: name,
    gid: sheet.getSheetId(),
    headers: headers
  };
}

function handleMoveRow(body) {
  const session = validateSession(body.token);
  if (!session) {
    return { ok: false, authError: true, error: 'Session expired. Please sign in again.' };
  }

  const fromSheetName = String(body.fromSheet || '');
  const toSheetName = String(body.toSheet || '');
  const rowNumber = Number(body.rowNumber);
  const values = Array.isArray(body.values) ? body.values : [];

  if (!fromSheetName || !toSheetName || !rowNumber || rowNumber < 2) {
    return { ok: false, error: 'Invalid move parameters.' };
  }

  const ss = getSpreadsheet();
  const fromSheet = ss.getSheetByName(fromSheetName);
  const toSheet = ss.getSheetByName(toSheetName);
  if (!fromSheet || !toSheet) {
    return { ok: false, error: 'Source or destination tab not found.' };
  }

  toSheet.appendRow(values);
  fromSheet.deleteRow(rowNumber);

  return { ok: true, newRowNumber: toSheet.getLastRow() };
}

function handleRenameColumns(body) {
  const session = validateSession(body.token);
  if (!session) {
    return { ok: false, authError: true, error: 'Session expired. Please sign in again.' };
  }

  const sheetName = String(body.sheetName || '');
  const headers = Array.isArray(body.headers) ? body.headers : [];
  if (!sheetName || !headers.length) {
    return { ok: false, error: 'Sheet name and headers are required.' };
  }

  const ss = getSpreadsheet();
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    return { ok: false, error: 'Sheet not found: ' + sheetName };
  }

  const cleanHeaders = headers.map(function (h, i) {
    const t = String(h || '').trim();
    return t || 'Column ' + (i + 1);
  });

  // If sheet had no header row yet or row 1 is data, user can pass insertHeaderRow: true
  const targetRow = Number(body.headerRowNumber) >= 1 ? Number(body.headerRowNumber) : 1;
  const startCol = Number(body.startCol) >= 1 ? Number(body.startCol) : 1;

  if (body.insertHeaderRow) {
    sheet.insertRowBefore(targetRow);
  }

  sheet.getRange(targetRow, startCol, 1, cleanHeaders.length).setValues([cleanHeaders]);
  sheet.getRange(targetRow, startCol, 1, cleanHeaders.length).setFontWeight('bold');
  if (targetRow === 1) {
    sheet.setFrozenRows(1);
  }

  return { ok: true, headers: cleanHeaders };
}

function getOrCreateSubfolder(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function getOrCreateRootFolder() {
  const it = DriveApp.getFoldersByName('Home Storage');
  return it.hasNext() ? it.next() : DriveApp.createFolder('Home Storage');
}

/**
 * Run this ONCE from the Apps Script editor (Select "setupHomeStorageDrive" -> Run)
 * Creates:
 *   Home Storage/
 *     ├── Locations & Cabinets/
 *     ├── Bags/
 *     ├── Clothes/
 *     └── Documents/
 * Moves your Google Sheet + all existing bag & cabinet photos into the right folders,
 * and shares "Home Storage" (Viewer) with Nishith & Mom.
 */
function setupHomeStorageDrive() {
  const result = setupHomeStorageDriveInternal();
  Logger.log(JSON.stringify(result, null, 2));
  return result;
}

function setupHomeStorageDriveInternal() {
  const root = getOrCreateRootFolder();
  const locationsFolder = getOrCreateSubfolder(root, 'Locations & Cabinets');
  const bagsFolder = getOrCreateSubfolder(root, 'Bags');
  getOrCreateSubfolder(root, 'Clothes');
  getOrCreateSubfolder(root, 'Documents');

  // Share root folder with Nishith & Mom (Viewer access)
  ['drnssjns@gmail.com', 'drjnsnss@gmail.com'].forEach(function (email) {
    try {
      root.addViewer(email);
    } catch (e) {
      // Already shared or external restriction
    }
  });

  // Move the Google Sheet into Home Storage/
  let movedSheet = false;
  try {
    const ssFile = DriveApp.getFileById(SPREADSHEET_ID);
    ssFile.moveTo(root);
    movedSheet = true;
  } catch (e) {
    // Ignore if already in root or permission error
  }

  // Scan the sheet for all Drive file links and organize them into Bags/ or Locations & Cabinets/
  const ss = getSpreadsheet();
  const movedBags = [];
  const movedLocations = [];
  const seenIds = {};

  ss.getSheets().forEach(function (sheet) {
    const lastRow = sheet.getLastRow();
    const lastCol = sheet.getLastColumn();
    if (lastRow === 0 || lastCol === 0) return;

    const range = sheet.getRange(1, 1, lastRow, lastCol);
    const displayValues = range.getDisplayValues();
    const richTextValues = range.getRichTextValues();
    const isLocationsSheet = /^locations$/i.test(sheet.getName());
    let inPhotoFooter = false;

    for (let r = 0; r < displayValues.length; r++) {
      const rowVals = displayValues[r];
      const firstNonEmpty = rowVals.map(function (v) { return String(v || '').trim(); }).filter(Boolean)[0] || '';
      if (/^(cabinet\s*photos|location\s*photos|room\s*photos)$/i.test(firstNonEmpty)) {
        inPhotoFooter = true;
        continue;
      }

      const targetFolder = (isLocationsSheet || inPhotoFooter) ? locationsFolder : bagsFolder;

      for (let c = 0; c < rowVals.length; c++) {
        const urls = [];
        try {
          const rt = richTextValues[r][c];
          if (rt && rt.getLinkUrl()) urls.push(rt.getLinkUrl());
        } catch (e) {}
        const strVal = String(rowVals[c] || '');
        const match = strVal.match(/https?:\/\/[^\s]+/i);
        if (match) urls.push(match[0]);

        urls.forEach(function (u) {
          const id = extractDriveIdFromUrl(u);
          if (!id || seenIds[id] || id === SPREADSHEET_ID) return;
          seenIds[id] = true;
          try {
            const f = DriveApp.getFileById(id);
            f.moveTo(targetFolder);
            if (targetFolder.getId() === locationsFolder.getId()) {
              movedLocations.push(f.getName());
            } else {
              movedBags.push(f.getName());
            }
          } catch (e) {
            // Skip files not owned by user or inaccessible
          }
        });
      }
    }
  });

  return {
    ok: true,
    rootFolderUrl: root.getUrl(),
    movedSheet: movedSheet,
    movedBagPhotos: movedBags.length,
    movedLocationPhotos: movedLocations.length
  };
}

function extractDriveIdFromUrl(url) {
  if (!url) return '';
  const patterns = [
    /drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]{10,})/,
    /drive\.google\.com\/open\?id=([a-zA-Z0-9_-]{10,})/,
    /drive\.google\.com\/uc\?(?:export=[^&]+&)?id=([a-zA-Z0-9_-]{10,})/
  ];
  for (let i = 0; i < patterns.length; i++) {
    const m = String(url).match(patterns[i]);
    if (m && m[1]) return m[1];
  }
  return '';
}

function handleUploadPhoto(body) {
  const session = validateSession(body.token);
  if (!session) {
    return { ok: false, authError: true, error: 'Session expired. Please sign in again.' };
  }

  const base64Data = String(body.base64 || '').replace(/^data:[^;]+;base64,/, '');
  const mimeType = String(body.mimeType || 'image/jpeg');
  const fileName = String(body.fileName || ('photo-' + Date.now() + '.jpg')).replace(/[^a-zA-Z0-9._-]/g, '_');
  const folderHint = String(body.folder || 'Bags').trim();

  if (!base64Data) {
    return { ok: false, error: 'No image data provided.' };
  }

  const root = getOrCreateRootFolder();
  let subName = 'Bags';
  if (/location|cabinet|room/i.test(folderHint)) subName = 'Locations & Cabinets';
  else if (/cloth|wardrobe/i.test(folderHint)) subName = 'Clothes';
  else if (/doc/i.test(folderHint)) subName = 'Documents';

  const folder = getOrCreateSubfolder(root, subName);

  const bytes = Utilities.base64Decode(base64Data);
  const blob = Utilities.newBlob(bytes, mimeType, fileName);
  const file = folder.createFile(blob);

  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (e) {
    // Fallback if domain restricts public link sharing
  }

  const fileId = file.getId();
  return {
    ok: true,
    fileId: fileId,
    url: 'https://drive.google.com/file/d/' + fileId + '/view?usp=drivesdk',
    thumbUrl: 'https://drive.google.com/thumbnail?id=' + fileId + '&sz=w600'
  };
}

function handleGetPhoto(body) {
  const session = validateSession(body.token);
  if (!session) {
    return { ok: false, authError: true, error: 'Session expired. Please sign in again.' };
  }

  const fileId = String(body.fileId || '').trim();
  if (!/^[a-zA-Z0-9_-]{10,}$/.test(fileId)) {
    return { ok: false, error: 'Invalid file ID.' };
  }

  try {
    const file = DriveApp.getFileById(fileId);
    let blob = null;
    try {
      blob = file.getThumbnail();
    } catch (e) {
      blob = null;
    }
    if (!blob) {
      blob = file.getBlob();
    }
    const mime = blob.getContentType() || 'image/jpeg';
    const b64 = Utilities.base64Encode(blob.getBytes());
    return {
      ok: true,
      dataUrl: 'data:' + mime + ';base64,' + b64
    };
  } catch (err) {
    return {
      ok: false,
      error: err && err.message ? err.message : 'Could not load photo.'
    };
  }
}

function handleSaveLocation(body) {
  const session = validateSession(body.token);
  if (!session) {
    return { ok: false, authError: true, error: 'Session expired. Please sign in again.' };
  }

  const originalName = String(body.originalName || '').trim();
  const name = String(body.name || '').trim();
  const photoUrl = String(body.photoUrl || '').trim();
  const notes = String(body.notes || '').trim();
  if (!name) {
    return { ok: false, error: 'Location name is required.' };
  }

  const ss = getSpreadsheet();
  let locSheet = ss.getSheetByName('Locations');
  if (!locSheet) {
    locSheet = ss.insertSheet('Locations');
    locSheet.getRange(1, 1, 1, 4).setValues([['Location Name', 'Photo Link', 'Notes', 'Created At']]);
    locSheet.getRange(1, 1, 1, 4).setFontWeight('bold');
    locSheet.setFrozenRows(1);
  }

  const targetMatch = (originalName || name).toLowerCase();
  const lastRow = locSheet.getLastRow();
  const nowDate = new Date().toISOString().slice(0, 10);

  if (lastRow >= 2) {
    const existing = locSheet.getRange(2, 1, lastRow - 1, 4).getDisplayValues();
    for (let i = 0; i < existing.length; i++) {
      if (String(existing[i][0] || '').trim().toLowerCase() === targetMatch) {
        locSheet.getRange(i + 2, 1, 1, 4).setValues([[name, photoUrl, notes, existing[i][3] || nowDate]]);
        return {
          ok: true,
          updated: true,
          location: { name: name, photoUrl: photoUrl, notes: notes }
        };
      }
    }
  }

  locSheet.appendRow([name, photoUrl, notes, nowDate]);

  return {
    ok: true,
    updated: false,
    location: { name: name, photoUrl: photoUrl, notes: notes, createdAt: nowDate }
  };
}

function handleBatchUpdateCells(body) {
  const session = validateSession(body.token);
  if (!session) {
    return { ok: false, authError: true, error: 'Session expired. Please sign in again.' };
  }

  const updates = Array.isArray(body.updates) ? body.updates : [];
  if (!updates.length) {
    return { ok: false, error: 'No updates provided.' };
  }

  const ss = getSpreadsheet();
  const sheetCache = {};

  updates.forEach(function (u) {
    const sName = String(u.sheetName || '');
    const rowNumber = Number(u.rowNumber);
    const colIndex = Number(u.colIndex); // 1-indexed column number
    const value = u.value !== undefined && u.value !== null ? String(u.value) : '';
    if (!sName || !rowNumber || rowNumber < 2 || !colIndex || colIndex < 1) return;

    if (!sheetCache[sName]) {
      sheetCache[sName] = ss.getSheetByName(sName);
    }
    const sheet = sheetCache[sName];
    if (!sheet) return;

    sheet.getRange(rowNumber, colIndex).setValue(value);
  });

  return { ok: true, updatedCount: updates.length };
}

/* ==================== HELPERS ==================== */

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function generateOtp() {
  const uuid = Utilities.getUuid().replace(/[^0-9]/g, '');
  let code = '';
  while (code.length < 6) {
    code += Math.floor(Math.random() * 10);
  }
  // Mix with uuid digits for extra entropy
  let mixed = '';
  for (let i = 0; i < 6; i++) {
    const a = parseInt(code[i], 10);
    const b = uuid.length > i ? parseInt(uuid[i], 10) : 0;
    mixed += String((a + b) % 10);
  }
  return mixed;
}

function sha256(str) {
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(str),
    Utilities.Charset.UTF_8
  );
  return digest
    .map(function (b) {
      const v = b < 0 ? b + 256 : b;
      return (v < 16 ? '0' : '') + v.toString(16);
    })
    .join('');
}

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
