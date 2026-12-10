# ATHS Stage Crew Inventory

Mobile PWA for checking Stage Crew gear in and out by scanning barcodes with the phone camera, plus Code 39 label generation for the **Nelko PM220** (203 dpi PNG).

- **Frontend:** Vite + React, installable PWA (manifest + service worker). Camera scanning uses the native `BarcodeDetector` where available (Android Chrome) and ZXing everywhere else (iPhone Safari).
- **Backend:** Express + Postgres (`server/index.js`). Tables are created automatically on boot.
- **Hosting:** Railway. Needs `DATABASE_URL` (reference the Postgres service). Optional: `OWNER_IDS` (comma-separated permanent admin IDs, default `3300480`), `CODE_PREFIX` (default `ATSC`), `SESSION_SECRET` (auto-generated and stored in the DB if unset).

## Printing labels on the Nelko PM220
Admins open an item (or create a new tag) → pick label size → **Save image**. On a phone this opens the share sheet: send it to the Nelko app (or save to Photos and import it in the Nelko app) and print. Labels are 8 px/mm (203 dpi), black on white, Code 39.

## Local dev
```
DATABASE_URL=postgres://... npm start   # API on :3000
npm run dev                              # Vite on :5173, proxies /api
```
