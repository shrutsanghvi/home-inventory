# Home Inventory — Sanghvi Family

Fast, private-sheet-backed Home Inventory web app hosted on **GitHub Pages**, protected by **Email OTP Authentication** via **Google Apps Script**.

## Authorized Family Emails
- `snsnsanghvi@gmail.com` — Shrut (Admin)
- `drnssjns@gmail.com` — Nishith Sanghvi
- `drjnsnss@gmail.com` — Mom

## 60-Second Backend Setup (Google Apps Script)

Because your Google Sheet is private and sending OTP emails requires a secure backend, this app uses a free Google Apps Script Web App running under your Google account (no server, no database, no API keys needed):

1. Open your [Home Inventory Google Sheet](https://docs.google.com/spreadsheets/d/15MhQqAx-BNrNj8bvvFnr9iu1Tr4yl8uHASv4CKmEurY/edit).
2. Click **Extensions → Apps Script**.
3. Delete any starter code in `Code.gs` and paste the entire contents of [`apps-script/Code.gs`](apps-script/Code.gs).
4. Press **Ctrl+S** to save.
5. Click **Deploy → New deployment**:
   - **Select type:** Web app
   - **Execute as:** Me (`snsnsanghvi@gmail.com`)
   - **Who has access:** Anyone
6. Click **Deploy** and authorize Gmail (`MailApp`) & Google Sheets (`SpreadsheetApp`) when prompted.
7. Copy the generated **Web App URL** (ends with `/exec`).
8. Either:
   - Paste it directly into the live GitHub Pages site setup box to test immediately, **or**
   - Put it in `config.js` (`APPS_SCRIPT_URL`) and push to `main` so all family members get instant zero-config access on every device.

## Features
- **6-digit Email OTP login** (SHA-256 hashed, 10-minute expiry, 5-attempt lockout, 30s rate limit, 30-day persistent sessions)
- **Private Google Sheet sync** — your sheet stays completely private!
- **All tabs & columns dynamically loaded** with instant global search and smart bag/location filtering
- **Google Drive photo previews** with full-screen lightbox
- **Add, edit, and delete items** synced live back to Google Sheets
