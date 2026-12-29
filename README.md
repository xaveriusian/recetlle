# Recettle

Personal finance & receipt tracker PWA for Indonesian Rupiah (IDR), designed for BCA and e-wallet spending in `Asia/Jakarta` (WIB).

## Features

- **Home (Dashboard)** — WIB month picker (`< Month YYYY >` + `All time`), net cashflow card (outcome, income/refunds, spending today), monthly budget bar with `>= 80%` amber and `>= 100%` rose alerts, top merchant/category cutback insights, and latest 5 recent transactions with a **See all** link.
- **Transactions (Full Ledger)** — Synced WIB period filter, search (`merchant`, `note`, `category`, `referenceNo`), source/type filter chips, filtered summary strip, and date-grouped feed.
- **Entry Action Sheet & Manual Entry** — Choose between **Take a picture / Scan receipt** and **Add manually**. Numeric IDR input (`IdrInput`) with live 3-digit dot formatting (`10.000.000`) and auto-categorization.
- **Smart-Lock Editing** — Transaction details lock core fields by default so notes (`<= 500` chars) can be added safely. Gmail-synced BCA transactions keep core fields permanently read-only; OCR/manual entries include an explicit **Unlock to fix typo** toggle.
- **Receipt OCR (`ScanReceiptView`)** — WebRTC live camera, native camera capture, and drag-and-drop upload with Canvas preprocessing (resize, grayscale, 1.45× contrast) and `tesseract.js` (`ind+eng`) extraction plus optional auto-save.
- **BCA Gmail Auto-Sync (`apps-script/syncBca.gs`)** — Spark-tier friendly Google Apps Script trigger scanning unread BCA emails and writing deduplicated transactions directly to Firestore.
- **Profile & Settings** — Avatar upload (Canvas-compressed `224×224` JPEG), display name editing, copyable `FIREBASE_PROJECT_ID` / `USER_UID`, plan status, and safe **RESET**-confirmed transaction wipe.

## Tech Stack

- **Frontend:** React, Vite, TypeScript, Tailwind/CSS, `lucide-react`, `tesseract.js`
- **Backend / Sync:** Firebase Auth & Firestore (Spark-tier compatible), Google Apps Script (`apps-script/syncBca.gs`), optional Cloud Functions (`functions/`)
- **Shared:** `@recettle/shared` TypeScript types, WIB date helpers, and merchant categorization

## Project Structure

```text
.
├── apps-script/          # Google Apps Script for BCA Gmail auto-sync
│   ├── appsscript.json
│   └── syncBca.gs
├── functions/            # Optional Firebase Cloud Functions
├── shared/               # Shared types, WIB helpers, category inference
├── web/                  # React + Vite PWA
│   ├── public/           # Manifest, icons, service worker
│   └── src/
├── firestore.rules
├── firestore.indexes.json
├── firebase.json
└── DEPLOY.md             # Deployment guide
```

## Local Development

1. **Install dependencies:**
   ```bash
   npm --prefix shared install
   npm --prefix web install
   ```

2. **Configure environment variables:**
   Copy `web/.env.example` to `web/.env` and fill in your Firebase web app config.

3. **Build shared package & run dev server:**
   ```bash
   npm --prefix shared run build
   npm --prefix web run dev
   ```

4. **Production build:**
   ```bash
   npm --prefix web run build
   ```

## Deployment

See [DEPLOY.md](DEPLOY.md) for full deployment and Google Apps Script setup instructions.

```bash
firebase deploy --only hosting,firestore:rules
```

## Firestore Paths

- `/users/{userId}/transactions/{transactionId}`
- `/users/{userId}/settings/budget`
- `/users/{userId}/settings/profile`
