# recettle-sync-api

Minimal standalone Node.js/Express microservice for multi-account Gmail OAuth (`gmail.readonly`) and 5-minute Firestore auto-sync for Recettle.

## Endpoints

- `GET /health` — Health check
- `GET /auth/google?uid={firebaseUid}` — Starts Google OAuth consent (`offline` + `consent`)
- `GET /auth/google/callback` — Encrypts `refresh_token` (AES-256-GCM), saves to `users/{uid}/linkedGmails/{emailHash}`, redirects to `${APP_URL}/profile?linked=success`
- `DELETE /auth/google/:emailHash?uid={firebaseUid}` — Revokes token and deletes the doc

## Google Cloud Console Setup

1. Create/select your project in [Google Cloud Console](https://console.cloud.google.com/).
2. Enable **Gmail API**.
3. Go to **OAuth consent screen**:
   - Choose **External**, keep status in **Testing** mode (no verification needed for personal/test accounts).
   - Add scopes: `https://www.googleapis.com/auth/gmail.readonly` and `https://www.googleapis.com/auth/userinfo.email`.
   - Under **Test users**, add every Gmail address you want to link.
4. Go to **Credentials → Create Credentials → OAuth client ID → Web application**:
   - Add Authorized redirect URI:
     - Local: `http://localhost:3000/auth/google/callback`
     - Prod: `https://your-service-domain/auth/google/callback`
5. Generate `ENCRYPTION_KEY`:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
6. Copy `.env.example` to `.env` and fill in your values.

## Run Locally

```bash
cd recettle-sync-api
npm install
npm start
```

## Free-Tier Deploy (Render / Railway / Fly.io)

- Build/run using the included `Dockerfile` (port `3000`).
- Set all environment variables from `.env.example` in the host dashboard.
- Update `GOOGLE_REDIRECT_URI` in both Google Cloud Console and the host env vars to match the deployed URL.
