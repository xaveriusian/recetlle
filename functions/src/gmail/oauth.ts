import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { google, gmail_v1 } from 'googleapis';
import { HttpsError, onCall, onRequest } from 'firebase-functions/v2/https';
import {
  decryptToken,
  encryptToken,
  signOAuthState,
  verifyOAuthState,
} from '../crypto';

export const GMAIL_READONLY_SCOPE =
  'https://www.googleapis.com/auth/gmail.readonly';

export interface GmailIntegrationDoc {
  encryptedRefreshToken: string;
  scope: string;
  connectedAt: Timestamp;
  updatedAt: Timestamp;
  lastHistoryId: string | null;
  lastSyncedAt: Timestamp | null;
}

function createOAuth2Client() {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  const redirectUri = process.env.GOOGLE_REDIRECT_URI?.trim();

  if (!clientId || !clientSecret || !redirectUri) {
    throw new Error(
      'Missing GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, or GOOGLE_REDIRECT_URI.',
    );
  }

  return new google.auth.OAuth2(clientId, clientSecret, redirectUri);
}

export function getGmailIntegrationRef(userId: string) {
  return getFirestore().doc(`users/${userId}/integrations/gmail`);
}

/**
 * Encrypts and stores a user's Gmail OAuth2 refresh token in `/users/{userId}/integrations/gmail`.
 */
export async function saveGmailRefreshToken(
  userId: string,
  refreshToken: string,
  scope: string,
): Promise<void> {
  const ref = getGmailIntegrationRef(userId);
  const existing = await ref.get();
  const now = Timestamp.now();

  const existingData = existing.exists
    ? (existing.data() as Partial<GmailIntegrationDoc>)
    : undefined;

  const doc: GmailIntegrationDoc = {
    encryptedRefreshToken: encryptToken(refreshToken),
    scope,
    connectedAt: existingData?.connectedAt ?? now,
    updatedAt: now,
    lastHistoryId: existingData?.lastHistoryId ?? null,
    lastSyncedAt: existingData?.lastSyncedAt ?? null,
  };

  await ref.set(doc);
}

/**
 * Loads and decrypts the user's Gmail refresh token and returns an authenticated Gmail API client.
 */
export async function getAuthorizedGmailClient(userId: string): Promise<{
  gmail: gmail_v1.Gmail;
  integration: GmailIntegrationDoc;
}> {
  const snap = await getGmailIntegrationRef(userId).get();
  if (!snap.exists) {
    throw new HttpsError(
      'failed-precondition',
      'Gmail integration is not connected for this user.',
    );
  }

  const integration = snap.data() as GmailIntegrationDoc;
  if (!integration.encryptedRefreshToken) {
    throw new HttpsError(
      'failed-precondition',
      'Gmail refresh token is missing; please reconnect Gmail.',
    );
  }

  const refreshToken = decryptToken(integration.encryptedRefreshToken);
  const oauth2Client = createOAuth2Client();
  oauth2Client.setCredentials({ refresh_token: refreshToken });

  const gmail = google.gmail({ version: 'v1', auth: oauth2Client });
  return { gmail, integration };
}

/**
 * Callable function returning a Google OAuth2 consent URL for `gmail.readonly`.
 */
export const getGmailAuthUrl = onCall((request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Authentication is required.');
  }

  const oauth2Client = createOAuth2Client();
  const state = signOAuthState(request.auth.uid);
  const authUrl = oauth2Client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: [GMAIL_READONLY_SCOPE],
    state,
  });

  return { authUrl };
});

/**
 * OAuth2 callback endpoint that exchanges the authorization code and stores
 * the encrypted refresh token server-side without exposing tokens to the client.
 */
export const gmailOAuthCallback = onRequest(async (req, res) => {
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const state = typeof req.query.state === 'string' ? req.query.state : '';
  const oauthError = typeof req.query.error === 'string' ? req.query.error : '';

  if (oauthError) {
    res.status(400).send('Gmail authorization was cancelled or denied.');
    return;
  }

  if (!code || !state) {
    res.status(400).send('Missing required OAuth2 code or state parameter.');
    return;
  }

  try {
    const { uid } = verifyOAuthState(state);
    const oauth2Client = createOAuth2Client();
    const { tokens } = await oauth2Client.getToken(code);

    if (!tokens.refresh_token) {
      res
        .status(400)
        .send(
          'No refresh token returned by Google. Please revoke app access and reconnect with consent.',
        );
      return;
    }

    await saveGmailRefreshToken(
      uid,
      tokens.refresh_token,
      tokens.scope ?? GMAIL_READONLY_SCOPE,
    );

    res
      .status(200)
      .setHeader('Content-Type', 'text/html; charset=utf-8')
      .send(
        '<!DOCTYPE html><html><body><h1>Gmail Connected</h1><p>You may close this window and return to Recettle.</p></body></html>',
      );
  } catch (err) {
    console.error('gmailOAuthCallback failed:', err);
    res.status(400).send('Invalid or expired OAuth2 callback request.');
  }
});

/**
 * Callable function returning safe Gmail connection metadata (never exposing tokens).
 */
export const getGmailSyncStatus = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Authentication is required.');
  }

  const snap = await getGmailIntegrationRef(request.auth.uid).get();
  if (!snap.exists) {
    return {
      connected: false,
      lastSyncedAt: null,
      lastHistoryId: null,
    };
  }

  const data = snap.data() as GmailIntegrationDoc;
  return {
    connected: Boolean(data.encryptedRefreshToken),
    lastSyncedAt: data.lastSyncedAt ? data.lastSyncedAt.toDate().toISOString() : null,
    lastHistoryId: data.lastHistoryId ?? null,
  };
});

/**
 * Callable function to disconnect Gmail and remove the stored encrypted token.
 */
export const disconnectGmail = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Authentication is required.');
  }

  await getGmailIntegrationRef(request.auth.uid).delete();
  return { disconnected: true };
});
