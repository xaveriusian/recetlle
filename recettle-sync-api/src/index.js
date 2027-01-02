import 'dotenv/config';
import express from 'express';
import { google } from 'googleapis';
import { decryptToken, encryptToken, hashEmail } from './crypto.js';
import { db, FieldValue } from './firebase.js';
import { runSyncOnce, startSyncWorker } from './worker.js';

const app = express();
app.use(express.json());

const PORT = Number(process.env.PORT || 3000);
const APP_URL = (process.env.APP_URL || 'http://localhost:5173').replace(/\/$/, '');
const ALLOWED_ORIGINS = new Set([
  APP_URL,
  'http://localhost:5173',
  'http://127.0.0.1:4173',
]);

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  return next();
});

process.on('unhandledRejection', (reason) => {
  console.error('[process] unhandledRejection:', reason);
});
process.on('uncaughtException', (err) => {
  console.error('[process] uncaughtException:', err);
});

function createOAuthClient() {
  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_REDIRECT_URI,
  );
}

app.get('/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/auth/google', (req, res) => {
  const uid = String(req.query.uid || '').trim();
  if (!uid) {
    return res.status(400).json({ error: 'Missing uid query parameter.' });
  }

  const oauth2 = createOAuthClient();
  const url = oauth2.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: [
      'https://www.googleapis.com/auth/gmail.readonly',
      'https://www.googleapis.com/auth/userinfo.email',
    ],
    state: uid,
  });

  return res.redirect(url);
});

app.get('/auth/google/callback', async (req, res) => {
  const oauthError = String(req.query.error || '').trim();
  if (oauthError) {
    return res.redirect(
      `${APP_URL}/profile?linked=error&reason=${encodeURIComponent(oauthError)}`,
    );
  }

  const code = String(req.query.code || '').trim();
  const uid = String(req.query.state || '').trim();

  if (!code || !uid) {
    return res.status(400).json({ error: 'Missing code or state parameter.' });
  }

  try {
    const oauth2 = createOAuthClient();
    const { tokens } = await oauth2.getToken(code);
    if (!tokens.refresh_token) {
      return res.redirect(`${APP_URL}/profile?linked=error&reason=no_refresh_token`);
    }

    oauth2.setCredentials(tokens);
    const oauth2Api = google.oauth2({ version: 'v2', auth: oauth2 });
    const profile = await oauth2Api.userinfo.get();
    const email = String(profile.data.email || '').trim().toLowerCase();
    if (!email) {
      return res.redirect(`${APP_URL}/profile?linked=error&reason=no_email`);
    }

    const emailHash = hashEmail(email);
    await db
      .collection('users')
      .doc(uid)
      .collection('linkedGmails')
      .doc(emailHash)
      .set(
        {
          email,
          encryptedRefreshToken: encryptToken(tokens.refresh_token),
          active: true,
          lastError: null,
          connectedAt: FieldValue.serverTimestamp(),
          lastSyncedAt: null,
          createdAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );

    void runSyncOnce();

    return res.redirect(`${APP_URL}/profile?linked=success`);
  } catch (err) {
    console.error('[oauth/callback]', err.message);
    return res.redirect(`${APP_URL}/profile?linked=error`);
  }
});

app.delete('/auth/google/:emailHash', async (req, res) => {
  const uid = String(req.query.uid || '').trim();
  const emailHash = String(req.params.emailHash || '').trim();

  if (!uid || !emailHash) {
    return res.status(400).json({ error: 'Missing uid or emailHash.' });
  }

  try {
    const docRef = db
      .collection('users')
      .doc(uid)
      .collection('linkedGmails')
      .doc(emailHash);

    const snap = await docRef.get();
    if (!snap.exists) {
      return res.status(404).json({ error: 'Linked Gmail account not found.' });
    }

    const encrypted = snap.data()?.encryptedRefreshToken;
    if (encrypted) {
      try {
        const oauth2 = createOAuthClient();
        await oauth2.revokeToken(decryptToken(encrypted));
      } catch {
        // Proceed with deletion even if token was already revoked
      }
    }

    await docRef.delete();
    return res.json({ ok: true, deleted: emailHash });
  } catch (err) {
    console.error('[oauth/delete]', err.message);
    return res.status(500).json({ error: 'Failed to unlink Gmail account.' });
  }
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[recettle-sync-api] listening on 0.0.0.0:${PORT}`);
  startSyncWorker();
});
