import { google } from 'googleapis';
import { decryptToken } from './crypto.js';
import { db, Timestamp, FieldValue } from './firebase.js';
import { parseBankEmail } from './parser.js';

const GMAIL_BASE_QUERY =
  'from:(bca.co.id OR mandiri.co.id OR bri.co.id OR bankbsi.co.id OR bsi.co.id OR gojek.com OR grab.com OR shopeepay.co.id)';

function isTokenRevokedError(err) {
  const msg = String(err?.message || '').toLowerCase();
  const reason = String(err?.response?.data?.error || '').toLowerCase();
  const status = err?.code || err?.response?.status;
  return (
    status === 401 ||
    reason === 'invalid_grant' ||
    msg.includes('invalid_grant') ||
    msg.includes('token has been expired or revoked') ||
    msg.includes('invalid credentials')
  );
}

function decodeBody(payload) {
  if (!payload) return '';
  if (payload.body?.data) {
    return Buffer.from(payload.body.data, 'base64url').toString('utf8');
  }
  if (Array.isArray(payload.parts)) {
    for (const part of payload.parts) {
      if (part.mimeType === 'text/html' || part.mimeType === 'text/plain') {
        const text = decodeBody(part);
        if (text) return text;
      }
    }
    for (const part of payload.parts) {
      const nested = decodeBody(part);
      if (nested) return nested;
    }
  }
  return '';
}

function getHeader(headers, name) {
  return (
    headers?.find((h) => h.name?.toLowerCase() === name.toLowerCase())?.value || ''
  );
}

async function syncAccountDoc(docSnap) {
  const data = docSnap.data();
  const uid = docSnap.ref.parent.parent?.id;
  if (!uid || !data.encryptedRefreshToken) return;

  const oauth2 = new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_REDIRECT_URI,
  );
  oauth2.setCredentials({ refresh_token: decryptToken(data.encryptedRefreshToken) });

  const gmail = google.gmail({ version: 'v1', auth: oauth2 });
  const isFirstSync = !data.lastSyncedAt;
  const query = `${GMAIL_BASE_QUERY} ${isFirstSync ? 'newer_than:90d' : 'newer_than:2d'}`;
  const listRes = await gmail.users.messages.list({
    userId: 'me',
    q: query,
    maxResults: isFirstSync ? 100 : 30,
  });

  const messages = listRes.data.messages || [];
  let synced = 0;

  for (const item of messages) {
    const msgRes = await gmail.users.messages.get({
      userId: 'me',
      id: item.id,
      format: 'full',
    });
    const headers = msgRes.data.payload?.headers || [];
    const from = getHeader(headers, 'From');
    const subject = getHeader(headers, 'Subject');
    const internalMs = Number(msgRes.data.internalDate || Date.now());
    const body = decodeBody(msgRes.data.payload);

    const parsed = parseBankEmail(from, subject, body, new Date(internalMs));
    if (!parsed) {
      console.log(`[sync:skip] uid=${uid} from="${from}" subject="${subject}"`);
      continue;
    }

    const txRef = db
      .collection('users')
      .doc(uid)
      .collection('transactions')
      .doc(`email_${parsed.refId}`);

    try {
      await txRef.create({
        amount: parsed.amount,
        fee: 0,
        totalAmount: parsed.amount,
        merchant: parsed.merchant,
        category: parsed.category,
        transactionType: parsed.transactionType,
        source: 'gmail',
        sourceAccount: parsed.sourceAccount,
        referenceNo: parsed.referenceNo,
        note: null,
        occurredAt: Timestamp.fromDate(parsed.timestamp),
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      synced += 1;
    } catch (writeErr) {
      // gRPC ALREADY_EXISTS (6) means this email was already imported — never overwrite user notes/edits.
      if (writeErr?.code !== 6 && !String(writeErr?.message || '').includes('ALREADY_EXISTS')) {
        throw writeErr;
      }
    }
  }

  await docSnap.ref.set(
    { lastSyncedAt: FieldValue.serverTimestamp(), lastError: null },
    { merge: true },
  );
  console.log(`[sync] uid=${uid} email=${data.email} checked=${messages.length} synced=${synced}`);
}

let running = false;

export async function runSyncOnce() {
  if (running) return;
  running = true;
  try {
    const snap = await db
      .collectionGroup('linkedGmails')
      .where('active', '==', true)
      .get();

    for (const docSnap of snap.docs) {
      try {
        await syncAccountDoc(docSnap);
      } catch (err) {
        if (isTokenRevokedError(err)) {
          console.warn(`[sync] token revoked/expired for ${docSnap.ref.path} — marking active=false`);
          await docSnap.ref.set(
            { active: false, lastError: 'Reconnect needed' },
            { merge: true },
          ).catch(() => {});
        } else {
          console.error(`[sync] failed for ${docSnap.ref.path}:`, err.message);
        }
      }
    }
  } catch (err) {
    console.error('[worker] sync failed:', err.message);
  } finally {
    running = false;
  }
}

export function startSyncWorker() {
  const intervalMs = Number(process.env.SYNC_INTERVAL_MS || 5 * 60 * 1000);
  console.log(`[worker] starting Gmail sync worker every ${Math.round(intervalMs / 1000)}s`);
  setTimeout(() => void runSyncOnce(), 5_000);
  setInterval(() => void runSyncOnce(), intervalMs);
}