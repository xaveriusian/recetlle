import { initializeApp } from 'firebase-admin/app';
import { Timestamp } from 'firebase-admin/firestore';
import { onRequest } from 'firebase-functions/v2/https';
import type { Transaction } from '@recettle/shared';

initializeApp();

/**
 * Type-level verification that `@recettle/shared` `Transaction` is compatible
 * with `firebase-admin/firestore` `Timestamp`.
 */
export type ServerTransaction = Transaction<Timestamp>;

/**
 * Basic health check endpoint for Cloud Functions & Local Emulator verification.
 */
export const health = onRequest((_req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'recettle-functions',
    timestamp: new Date().toISOString(),
  });
});

export {
  getGmailAuthUrl,
  gmailOAuthCallback,
  getGmailSyncStatus,
  disconnectGmail,
} from './gmail/oauth';
export { syncBcaEmails, scheduledSyncBcaEmails } from './gmail/sync';
