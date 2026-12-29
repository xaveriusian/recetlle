import { useEffect, useId, useState, type FormEvent } from 'react';
import { addDoc, collection, Timestamp } from 'firebase/firestore';
import {
  inferCategoryFromMerchant,
  type Transaction,
  type TransactionType,
} from '@recettle/shared';
import { ScanLine, X } from 'lucide-react';
import { db } from '../lib/firebase';
import { fromWibInputString, toWibInputString } from '../lib/format';
import { IdrInput } from './IdrInput';

const CATEGORY_OPTIONS = [
  'Shopping',
  'Transport',
  'Bills',
  'Food & Beverage',
  'Entertainment',
  'Transfer',
  'Top-Up',
  'Income',
  'Refund',
];

interface ManualEntryModalProps {
  userId: string;
  onClose: () => void;
  onOpenScanner?: () => void;
}

/**
 * Create-only bottom sheet for adding a new manual transaction.
 * Smart-Lock is intentionally kept out of Create mode.
 */
export function ManualEntryModal({
  userId,
  onClose,
  onOpenScanner,
}: ManualEntryModalProps) {
  const formId = useId();
  const [flow, setFlow] = useState<'expense' | 'income'>('expense');
  const [amount, setAmount] = useState('');
  const [merchant, setMerchant] = useState('');
  const [category, setCategory] = useState('Shopping');
  const [categoryTouched, setCategoryTouched] = useState(false);
  const [occurredAtWib, setOccurredAtWib] = useState(() =>
    toWibInputString(new Date()),
  );
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!/^\d+$/.test(amount.trim())) {
      setError('Enter a valid amount in IDR.');
      return;
    }
    const parsedAmount = Number(amount.trim());
    if (!Number.isSafeInteger(parsedAmount) || parsedAmount <= 0) {
      setError('Amount must be greater than Rp 0.');
      return;
    }

    const trimmedMerchant = merchant.trim();
    if (!trimmedMerchant) {
      setError('Merchant or description is required.');
      return;
    }

    let occurredDate: Date;
    try {
      occurredDate = fromWibInputString(occurredAtWib);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid WIB date/time.');
      return;
    }

    const txType: TransactionType =
      flow === 'income'
        ? category === 'Refund'
          ? 'refund'
          : 'income'
        : category === 'Transfer'
          ? 'transfer'
          : category === 'Top-Up'
            ? 'topup'
            : 'expense';

    setSaving(true);
    try {
      const now = Timestamp.now();
      const trimmedNote = note.trim();
      const payload: Transaction<Timestamp> = {
        amount: parsedAmount,
        fee: 0,
        totalAmount: parsedAmount,
        merchant: trimmedMerchant.slice(0, 200),
        category: category.slice(0, 100),
        transactionType: txType,
        source: 'manual',
        sourceAccount: 'Manual',
        referenceNo: null,
        note: trimmedNote ? trimmedNote.slice(0, 500) : null,
        occurredAt: Timestamp.fromDate(occurredDate),
        createdAt: now,
        updatedAt: now,
      };
      await addDoc(collection(db, 'users', userId, 'transactions'), payload);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save entry.');
    } finally {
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
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '16px',
          }}
        >
          <h2
            id={`${formId}-title`}
            style={{ margin: 0, fontSize: '1.05rem', fontWeight: 600 }}
          >
            New entry
          </h2>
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

        <form
          onSubmit={handleSubmit}
          style={{ display: 'flex', flexDirection: 'column', gap: '14px', minWidth: 0, maxWidth: '100%' }}
        >
          {error && <div className="alert-banner alert-danger">{error}</div>}

          <div className="segmented" role="group" aria-label="Entry type">
            <button
              type="button"
              className={`segmented-btn ${flow === 'expense' ? 'active' : ''}`}
              onClick={() => {
                setFlow('expense');
                if (!categoryTouched) setCategory('Shopping');
              }}
            >
              Expense
            </button>
            <button
              type="button"
              className={`segmented-btn ${flow === 'income' ? 'active' : ''}`}
              onClick={() => {
                setFlow('income');
                if (!categoryTouched) setCategory('Income');
              }}
            >
              Income
            </button>
          </div>

          <div>
            <label className="field-label" htmlFor={`${formId}-amount`}>
              Amount (IDR)
            </label>
            <IdrInput
              id={`${formId}-amount`}
              className="input input-hero-idr"
              required
              autoFocus
              value={amount}
              onValueChange={setAmount}
              placeholder="0"
            />
          </div>

          <div>
            <label className="field-label" htmlFor={`${formId}-merchant`}>
              Merchant
            </label>
            <input
              id={`${formId}-merchant`}
              className="input"
              required
              value={merchant}
              onChange={(e) => {
                const next = e.target.value;
                setMerchant(next);
                if (!categoryTouched) {
                  const inferred = inferCategoryFromMerchant(
                    next,
                    flow === 'income' ? 'income' : 'expense',
                  );
                  if (inferred && inferred !== 'Uncategorized') {
                    setCategory(inferred);
                  }
                }
              }}
              placeholder="e.g. Kopi Kenangan"
            />
          </div>

          <div>
            <span className="field-label">Category</span>
            <div className="chip-row">
              {CATEGORY_OPTIONS.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  className={`chip ${category === opt ? 'active' : ''}`}
                  onClick={() => {
                    setCategory(opt);
                    setCategoryTouched(true);
                  }}
                >
                  {opt}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="field-label" htmlFor={`${formId}-date`}>
              Date &amp; time (WIB)
            </label>
            <input
              id={`${formId}-date`}
              className="input tabular"
              type="datetime-local"
              required
              value={occurredAtWib}
              onChange={(e) => setOccurredAtWib(e.target.value)}
            />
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
                Note (optional)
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
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Purpose or context..."
              style={{ resize: 'vertical' }}
            />
          </div>

          <div style={{ display: 'grid', gap: '8px', marginTop: '4px' }}>
            {onOpenScanner && (
              <button
                type="button"
                className="btn"
                style={{ width: '100%' }}
                onClick={onOpenScanner}
              >
                <ScanLine size={16} strokeWidth={1.75} />
                Scan receipt instead
              </button>
            )}
            <button
              type="submit"
              className="btn btn-primary"
              style={{ width: '100%' }}
              disabled={saving}
            >
              {saving ? 'Saving...' : 'Save entry'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
