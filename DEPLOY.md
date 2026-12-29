# Recettle — Production Deployment Guide (Plan B: 100% Free Firebase Spark Tier)

Recettle runs completely free on the **Firebase Spark tier** (no Blaze plan and no Cloud Functions required) by deploying **Firebase Hosting + Cloud Firestore + Firebase Auth** and using **Google Apps Script** for automated BCA Gmail sync.

## 1. Link Firebase Project & Enable Spark Services

1. **Authenticate and link your Firebase project**:
   ```bash
   firebase login
   firebase use --add
   ```
   Select your Firebase project and assign an alias (e.g., `default` or `prod`).

2. **Enable services in the Firebase Console**:
   - **Authentication → Sign-in method**: Enable **Email/Password** and **Google**.
   - **Cloud Firestore**: Create a database in your preferred region (e.g., `asia-southeast2` for Jakarta).

3. **Configure frontend environment (`web/.env.production`, gitignored)**:
   ```bash
   cp web/.env.example web/.env.production
   ```
   Fill in your Firebase Web App config from **Project Settings → Your apps** and keep `VITE_USE_EMULATORS=false`.

4. **Build and deploy Hosting + Firestore only**:
   ```bash
   npm --prefix web run build
   firebase deploy --only hosting,firestore
   ```

## 2. Set Up Google Apps Script (`syncBca.gs`)

1. Open [script.google.com](https://script.google.com) using the Google account that receives `bca@bca.co.id` alerts (and has owner/editor access to your Firebase project for Firestore REST API writes).
2. Create a **New project** (e.g., `Recettle BCA Sync`).
3. Replace the default `Code.gs` contents with [apps-script/syncBca.gs](apps-script/syncBca.gs).
4. In **Project Settings**, check **Show "appsscript.json" manifest file in editor**, then open `appsscript.json` and replace its contents with [apps-script/appsscript.json](apps-script/appsscript.json) (includes `gmail.modify`, `datastore`, and `script.external_request` scopes).

## 3. Configure Script Properties

1. Open your deployed Recettle app (`https://<YOUR_PROJECT_ID>.web.app`), sign in, and go to **Integrations** to copy your `FIREBASE_PROJECT_ID` and `USER_UID`.
2. In Apps Script, go to **Project Settings → Script Properties → Add script property** and add:
   - `FIREBASE_PROJECT_ID` = `<your-firebase-project-id>`
   - `USER_UID` = `<your-firebase-auth-uid>`

## 4. Authorize & Add 15-Minute Time-Driven Trigger

1. In the Apps Script editor, select `syncBcaEmails` in the function dropdown and click **Run** once to grant Gmail and Firestore permissions.
2. In the left sidebar, open **Triggers** (clock icon) → **+ Add Trigger**:
   - **Choose which function to run**: `syncBcaEmails`
   - **Select event source**: `Time-driven`
   - **Select type of time based trigger**: `Minutes timer`
   - **Select minute interval**: `Every 15 minutes`
   - Click **Save**.

## 5. End-to-End Smoke Test (4-Point Check)

1. **Auth Sign-In**: Open `https://<YOUR_PROJECT_ID>.web.app`, sign in with Email/Password or Google, and confirm the Dashboard loads.
2. **Apps Script Gmail Sync**: Mark a test `bca@bca.co.id` alert email as unread, run `syncBcaEmails` in `script.google.com`, and confirm the transaction appears on the Dashboard with `source: GMAIL` and the email is marked read.
3. **OCR Screenshot Upload & Save**: Open **Scan Receipt**, upload a BCA or Indonesian e-wallet screenshot, verify the Canvas-preprocessed preview and extracted fields, and click **Confirm & Save Receipt** (`source: OCR`).
4. **Duplicate Prevention Check**: Mark the same BCA email unread again and re-run `syncBcaEmails`. Verify the Apps Script Execution Log reports `skippedDuplicates: 1` (HTTP 409) and no duplicate transaction is created in Firestore.
