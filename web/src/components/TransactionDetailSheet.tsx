import { useEffect, useId, useState, type FormEvent } from 'react';
import { deleteDoc, doc, Timestamp, updateDoc } from 'firebase/firestore';
import { Lock, Unlock, X } from 'lucide-react';
import {
  TRANSACTION_TYPES,
  type TransactionType,
  type TransactionWithId,
} from '@recettle/shared';
import { db } from '../lib/firebase';
import { formatSourceTag, fromWibInputString, toWibInputString } from '../lib/format';
import { IdrInput } from './IdrInput';

interface TransactionDetailSheetProps {
  userId: string;
  transaction: TransactionWithId<Timestamp>;
  onClose: () => void;
}

const SOURCE_LABELS = {
  gmail: 'BCA Gmail',
  ocr: 'Receipt OCR',
  manual: 'Manual',
} as const;

/**
 * Transaction Detail / Edit bottom sheet.
 * Smart-Lock lives exclusively here:
 * - Core fields start locked so users can safely add/edit the note.
 * - Gmail transactions are permanently read-only on core fields.
 * - OCR/Manual entries include an explicit "Unlock to fix typo" toggle.
 */
export function TransactionDetailSheet({
  userId,
  transaction,
  onClose,
}: TransactionDetailSheetProps) {
  const formId = useId();
  const isGmail = transaction.source === 'gmail';

  const [unlocked, setUnlocked] = useState(false);
  const fieldsLocked = isGmail || !unlocked;

  const [note, setNote] = useState(transaction.note ?? '');
  const [amount, setAmount] = useState(String(transaction.totalAmount));
  const [merchant, setMerchant] = useState(transaction.merchant);
  const [category, setCategory] = useState(transaction.category);
  const [txType, setTxType] = useState<TransactionType>(
    transaction.transactionType,
  );
  const [occurredAtWib, setOccurredAtWib] = useState(
    toWibInputString(transaction.occurredAt.toDate()),
  );

  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmedNote = note.trim();
    const now = Timestamp.now();

    if (fieldsLocked) {
      setSaving(true);
      try {
        await updateDoc(doc(db, 'users', userId, 'transactions', transaction.id), {
          note: trimmedNote ? trimmedNote.slice(0, 500) : null,
          updatedAt: now,
        });
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to save note.');
      } finally {
        setSaving(false);
      }
      return;
    }

    if (!/^\d+$/.test(amount.trim())) {
      setError('Enter a valid amount in IDR.');
      return;
    }
    const parsedTotal = Number(amount.trim());
    if (!Number.isSafeInteger(parsedTotal) || parsedTotal <= 0) {
      setError('Amount must be greater than Rp 0.');
      return;
    }
    if (!merchant.trim() || !category.trim()) {
      setError('Merchant and category are required.');
      return;
    }

    let occurredDate: Date;
    try {
      occurredDate = fromWibInputString(occurredAtWib);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid WIB date/time.');
      return;
    }

    setSaving(true);
    try {
      const nextFee = Math.min(transaction.fee, parsedTotal);
      await updateDoc(doc(db, 'users', userId, 'transactions', transaction.id), {
        amount: Math.max(0, parsedTotal - nextFee),
        fee: nextFee,
        totalAmount: parsedTotal,
        merchant: merchant.trim().slice(0, 200),
        category: category.trim().slice(0, 100),
        transactionType: txType,
        note: trimmedNote ? trimmedNote.slice(0, 500) : null,
        occurredAt: Timestamp.fromDate(occurredDate),
        updatedAt: now,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update transaction.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    setSaving(true);
    setError(null);
    try {
      await deleteDoc(doc(db, 'users', userId, 'transactions', transaction.id));
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete transaction.');
      setSaving(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby={`${formId}-title`}
    >
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: '12px',
            marginBottom: '14px',
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <h2
                id={`${formId}-title`}
                style={{ margin: 0, fontSize: '1.05rem', fontWeight: 600 }}
              >
                Transaction details
              </h2>
              <span className="tag">
                {transaction.source === 'gmail'
                  ? `${formatSourceTag(transaction.source, transaction.sourceAccount, transaction.id)} Gmail`
                  : SOURCE_LABELS[transaction.source]}
              </span>
            </div>
            {transaction.referenceNo && (
              <div
                className="mono tabular"
                style={{
                  fontSize: '0.75rem',
                  color: 'var(--ink-secondary)',
                  marginTop: '4px',
                  overflowWrap: 'anywhere',
                }}
              >
                Ref: {transaction.referenceNo}
              </div>
            )}
          </div>

          <button
            type="button"
            className="btn btn-sm"
            style={{ padding: '0 8px' }}
            onClick={onClose}
            aria-label="Close"
          >
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>

        <form onSubmit={handleSave} style={{ display: 'grid', gap: '12px' }}>
          {error && <div className="alert-banner alert-danger">{error}</div>}

          {/* Smart-Lock Status Row */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
              padding: '10px 12px',
              borderRadius: '10px',
              border: '1px solid var(--border)',
              background: 'var(--bg)',
              fontSize: '0.8rem',
              color: 'var(--ink-secondary)',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {fieldsLocked ? (
                <Lock size={15} strokeWidth={1.75} color="#71717A" />
              ) : (
                <Unlock size={15} strokeWidth={1.75} color="#B45309" />
              )}
              <span>
                {isGmail
                  ? 'Bank-verified · Core fields locked'
                  : fieldsLocked
                    ? 'Core fields locked · Note editable'
                    : 'Core fields unlocked for typo correction'}
              </span>
            </div>

            {!isGmail && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setUnlocked((v) => !v)}
              >
                {unlocked ? 'Lock fields' : 'Unlock to fix typo'}
              </button>
            )}
          </div>

          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: '6px',
              }}
            >
              <label
                className="field-label"
                htmlFor={`${formId}-note`}
                style={{ marginBottom: 0 }}
              >
                Note
              </label>
              <span
                className="tabular"
                style={{ fontSize: '0.74rem', color: 'var(--ink-secondary)' }}
              >
                {note.length}/500
              </span>
            </div>
            <textarea
              id={`${formId}-note`}
              className="input"
              rows={2}
              maxLength={500}
              autoFocus
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Add purpose or context..."
              style={{ resize: 'vertical' }}
            />
          </div>

          <div>
            <label className="field-label" htmlFor={`${formId}-amount`}>
              Total amount (IDR)
            </label>
            <IdrInput
              id={`${formId}-amount`}
              disabled={fieldsLocked}
              value={amount}
              onValueChange={setAmount}
            />
          </div>

          <div className="form-grid">
            <div>
              <label className="field-label" htmlFor={`${formId}-merchant`}>
                Merchant
              </label>
              <input
                id={`${formId}-merchant`}
                className="input"
                disabled={fieldsLocked}
                value={merchant}
                onChange={(e) => setMerchant(e.target.value)}
              />
            </div>
            <div>
              <label className="field-label" htmlFor={`${formId}-category`}>
                Category
              </label>
              <input
                id={`${formId}-category`}
                className="input"
                disabled={fieldsLocked}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              />
            </div>
          </div>

          <div className="form-grid">
            <div>
              <label className="field-label" htmlFor={`${formId}-date`}>
                Date &amp; time (WIB)
              </label>
              <input
                id={`${formId}-date`}
                className="input tabular"
                type="datetime-local"
                disabled={fieldsLocked}
                value={occurredAtWib}
                onChange={(e) => setOccurredAtWib(e.target.value)}
              />
            </div>
            <div>
              <label className="field-label" htmlFor={`${formId}-type`}>
                Type
              </label>
              <select
                id={`${formId}-type`}
                className="select"
                disabled={fieldsLocked}
                value={txType}
                onChange={(e) => setTxType(e.target.value as TransactionType)}
              >
                {TRANSACTION_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t.toUpperCase()}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div style={{ display: 'grid', gap: '8px', marginTop: '6px' }}>
            <button
              type="submit"
              className="btn btn-primary"
              style={{ width: '100%' }}
              disabled={saving}
            >
              {saving ? 'Saving...' : 'Save changes'}
            </button>

            {confirmDelete ? (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  background: 'var(--rose-bg)',
                  border: '1px solid var(--rose-border)',
                  fontSize: '0.82rem',
                  color: 'var(--rose-ink)',
                }}
              >
                <span>Delete this transaction?</span>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setConfirmDelete(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger-outline"
                    disabled={saving}
                    onClick={() => void handleDelete()}
                  >
                    Delete
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                className="btn btn-danger-outline"
                style={{ width: '100%' }}
                onClick={() => setConfirmDelete(true)}
              >
                Delete transaction
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
