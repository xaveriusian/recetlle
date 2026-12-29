import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import type { gmail_v1 } from 'googleapis';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import type { Transaction } from '@recettle/shared';
import { getAuthorizedGmailClient, getGmailIntegrationRef } from './oauth';
import { computeTransactionDocId, parseBcaEmail } from './parseBcaEmail';

const BCA_SENDER = 'bca@bca.co.id';
const MAX_MESSAGES_PER_SYNC = 50;

export interface SyncResult {
  scanned: number;
  imported: number;
  skippedDuplicates: number;
  ignoredNonTransaction: number;
  lastHistoryId: string | null;
}

function decodeBase64Url(data: string): string {
  return Buffer.from(data.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString(
    'utf8',
  );
}

function extractBodyFromPart(
  part: gmail_v1.Schema$MessagePart | undefined,
  mimeType: string,
): string | null {
  if (!part) {
    return null;
  }
  if (part.mimeType === mimeType && part.body?.data) {
    return decodeBase64Url(part.body.data);
  }
  for (const child of part.parts ?? []) {
    const found = extractBodyFromPart(child, mimeType);
    if (found) {
      return found;
    }
  }
  return null;
}

function getHeader(
  headers: gmail_v1.Schema$MessagePartHeader[] | undefined,
  name: string,
): string {
  const target = name.toLowerCase();
  return (
    headers?.find((h) => h.name?.toLowerCase() === target)?.value?.trim() ?? ''
  );
}

function isAlreadyExistsError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    return false;
  }
  const code = (err as { code?: unknown }).code;
  return code === 6 || code === 'ALREADY_EXISTS';
}

async function listCandidateMessageIds(
  gmail: gmail_v1.Gmail,
  lastHistoryId: string | null,
  lastSyncedAt: Timestamp | null,
): Promise<{ messageIds: string[]; latestHistoryId: string | null }> {
  const profile = await gmail.users.getProfile({ userId: 'me' });
  const latestHistoryId = profile.data.historyId ?? lastHistoryId;

  if (lastHistoryId) {
    try {
      const ids = new Set<string>();
      let pageToken: string | undefined;

      do {
        const res = await gmail.users.history.list({
          userId: 'me',
          startHistoryId: lastHistoryId,
          historyTypes: ['messageAdded'],
          pageToken,
        });

        for (const entry of res.data.history ?? []) {
          for (const added of entry.messagesAdded ?? []) {
            if (added.message?.id) {
              ids.add(added.message.id);
            }
          }
        }
        pageToken = res.data.nextPageToken ?? undefined;
      } while (pageToken && ids.size < MAX_MESSAGES_PER_SYNC);

      return {
        messageIds: Array.from(ids).slice(0, MAX_MESSAGES_PER_SYNC),
        latestHistoryId,
      };
    } catch (err) {
      const status = (err as { code?: number; status?: number }).code ??
        (err as { status?: number }).status;
      // 404 indicates historyId is too old/expired; fall back to query search.
      if (status !== 404) {
        throw err;
      }
    }
  }

  const afterClause = lastSyncedAt
    ? ` after:${Math.floor(lastSyncedAt.toMillis() / 1000)}`
    : '';
  const query = `from:${BCA_SENDER} is:unread${afterClause}`;

  const listRes = await gmail.users.messages.list({
    userId: 'me',
    q: query,
    maxResults: MAX_MESSAGES_PER_SYNC,
  });

  const messageIds = (listRes.data.messages ?? [])
    .map((m) => m.id)
    .filter((id): id is string => Boolean(id));

  return { messageIds, latestHistoryId };
}

/**
 * Syncs recent BCA transaction alert emails for a single user and writes
 * deduplicated transactions to `/users/{userId}/transactions/{txId}`.
 */
export async function syncUserBcaEmails(userId: string): Promise<SyncResult> {
  const { gmail, integration } = await getAuthorizedGmailClient(userId);
  const { messageIds, latestHistoryId } = await listCandidateMessageIds(
    gmail,
    integration.lastHistoryId,
    integration.lastSyncedAt,
  );

  const db = getFirestore();
  const txCollection = db.collection(`users/${userId}/transactions`);

  let scanned = 0;
  let imported = 0;
  let skippedDuplicates = 0;
  let ignoredNonTransaction = 0;

  for (const id of messageIds) {
    const msgRes = await gmail.users.messages.get({
      userId: 'me',
      id,
      format: 'full',
    });

    const payload = msgRes.data.payload;
    const from = getHeader(payload?.headers, 'From').toLowerCase();
    if (!from.includes(BCA_SENDER)) {
      continue;
    }

    scanned += 1;
    const subject = getHeader(payload?.headers, 'Subject');
    const htmlOrText =
      extractBodyFromPart(payload, 'text/html') ??
      extractBodyFromPart(payload, 'text/plain') ??
      (payload?.body?.data ? decodeBase64Url(payload.body.data) : '');

    const parsed = parseBcaEmail(subject, htmlOrText);
    if (!parsed) {
      ignoredNonTransaction += 1;
      continue;
    }

    const txId = computeTransactionDocId(parsed);
    const now = Timestamp.now();
    const docData: Transaction<Timestamp> = {
      amount: parsed.amount,
      fee: parsed.fee,
      totalAmount: parsed.totalAmount,
      merchant: parsed.merchant,
      category: parsed.category,
      transactionType: parsed.transactionType,
      source: 'gmail',
      sourceAccount: parsed.sourceAccount,
      referenceNo: parsed.referenceNo,
      occurredAt: Timestamp.fromDate(parsed.occurredAt),
      createdAt: now,
      updatedAt: now,
    };

    try {
      await txCollection.doc(txId).create(docData);
      imported += 1;
    } catch (err) {
      if (isAlreadyExistsError(err)) {
        skippedDuplicates += 1;
      } else {
        throw err;
      }
    }
  }

  const syncTime = Timestamp.now();
  await getGmailIntegrationRef(userId).update({
    lastHistoryId: latestHistoryId,
    lastSyncedAt: syncTime,
    updatedAt: syncTime,
  });

  return {
    scanned,
    imported,
    skippedDuplicates,
    ignoredNonTransaction,
    lastHistoryId: latestHistoryId,
  };
}

/**
 * Callable Cloud Function for an authenticated user to trigger BCA email sync.
 */
export const syncBcaEmails = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Authentication is required.');
  }

  return syncUserBcaEmails(request.auth.uid);
});

/**
 * Scheduled Cloud Function that periodically syncs BCA emails for all connected users.
 */
export const scheduledSyncBcaEmails = onSchedule('every 15 minutes', async () => {
  const db = getFirestore();
  const snapshot = await db.collectionGroup('integrations').get();

  for (const doc of snapshot.docs) {
    if (doc.id !== 'gmail') {
      continue;
    }
    const userId = doc.ref.parent.parent?.id;
    if (!userId) {
      continue;
    }

    try {
      await syncUserBcaEmails(userId);
    } catch (err) {
      console.error(`Scheduled BCA sync failed for user ${userId}:`, err);
    }
  }
});
