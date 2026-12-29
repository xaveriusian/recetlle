import {
  collection,
  doc,
  getDocs,
  query,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { Transaction, TransactionWithId } from '@recettle/shared';
import { db } from './firebase';

const DUPLICATE_WINDOW_MS = 10 * 60 * 1000; // ±10 minutes

/**
 * Checks Firestore for an existing transaction with the same totalAmount
 * within ±10 minutes of `occurredAt`. Uses a single-field range query
 * so no extra composite index is required.
 */
export async function findPotentialDuplicate(
  userId: string,
  totalAmount: number,
  occurredAt: Date,
): Promise<TransactionWithId<Timestamp> | null> {
  const minTs = Timestamp.fromMillis(occurredAt.getTime() - DUPLICATE_WINDOW_MS);
  const maxTs = Timestamp.fromMillis(occurredAt.getTime() + DUPLICATE_WINDOW_MS);

  const q = query(
    collection(db, 'users', userId, 'transactions'),
    where('occurredAt', '>=', minTs),
    where('occurredAt', '<=', maxTs),
  );

  const snap = await getDocs(q);
  for (const d of snap.docs) {
    const data = d.data() as Transaction<Timestamp>;
    if (data.totalAmount === totalAmount) {
      return { id: d.id, ...data };
    }
  }
  return null;
}

/**
 * Merges incoming note/reference details into an existing transaction
 * without overwriting bank-verified amounts or timestamps.
 */
export async function mergeIntoTransaction(
  userId: string,
  existing: TransactionWithId<Timestamp>,
  incomingNote?: string | null,
  incomingRef?: string | null,
): Promise<void> {
  const updates: Record<string, unknown> = { updatedAt: Timestamp.now() };
  const trimmedIncomingNote = incomingNote?.trim() || '';
  if (trimmedIncomingNote) {
    const mergedNote = existing.note?.trim()
      ? `${existing.note.trim()} · ${trimmedIncomingNote}`
      : trimmedIncomingNote;
    updates.note = mergedNote.slice(0, 500);
  }
  if (!existing.referenceNo && incomingRef?.trim()) {
    updates.referenceNo = incomingRef.trim().slice(0, 200);
  }
  await updateDoc(doc(db, 'users', userId, 'transactions', existing.id), updates);
}
