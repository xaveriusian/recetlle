import { useId, useState, type FormEvent } from 'react';
import { addDoc, collection, doc, Timestamp, updateDoc } from 'firebase/firestore';
import { Lock, Unlock } from 'lucide-react';
import {
  inferCategoryFromMerchant,
  TRANSACTION_TYPES,
  type Transaction,
  type TransactionSource,
  type TransactionType,
  type TransactionWithId,
} from '@recettle/shared';
import { db } from '../lib/firebase';
import { fromWibInputString, toWibInputString } from '../lib/format';
import { IdrInput } from './IdrInput';

export interface TransactionDraft {
  amount: number;
  fee: number;
  totalAmount: number;
  merchant: string;
  category: string;
  transactionType: TransactionType;
  sourceAccount: string;
  referenceNo: string;
  note?: string;
  occurredAtWib: string;
}

interface TransactionFormProps {
  userId: string;
  source: TransactionSource;
  initialValues?: Partial<TransactionDraft>;
  editingTransaction?: TransactionWithId<Timestamp>;
  submitLabel: string;
  onSaved: () => void;
  onCancel?: () => void;
}

export function TransactionForm({
  userId,
  source,
  initialValues,
  editingTransaction,
  submitLabel,
  onSaved,
  onCancel,
}: TransactionFormProps) {
  const formId = useId();
  const isEditing = Boolean(editingTransaction);
  const isGmailSource = editingTransaction?.source === 'gmail';

  // Lock transaction fields by default when editing so the client safely adds a note;
  // allow unlocking non-Gmail (OCR/manual) entries if an amount typo needs fixing.
  const [fieldsLocked, setFieldsLocked] = useState(isEditing);

  const [amount, setAmount] = useState(
    editingTransaction !== undefined
      ? String(editingTransaction.amount)
      : initialValues?.amount !== undefined
        ? String(initialValues.amount)
        : '',
  );
  const [fee, setFee] = useState(
    editingTransaction !== undefined
      ? String(editingTransaction.fee)
      : initialValues?.fee !== undefined
        ? String(initialValues.fee)
        : '0',
  );
  const [totalAmount, setTotalAmount] = useState(
    editingTransaction !== undefined
      ? String(editingTransaction.totalAmount)
      : initialValues?.totalAmount !== undefined
        ? String(initialValues.totalAmount)
        : '',
  );
  const [merchant, setMerchant] = useState(
    editingTransaction?.merchant ?? initialValues?.merchant ?? '',
  );
  const [category, setCategory] = useState(
    editingTransaction?.category ?? initialValues?.category ?? 'Uncategorized',
  );
  const [categoryTouched, setCategoryTouched] = useState(
    Boolean(
      editingTransaction ||
        (initialValues?.category && initialValues.category !== 'Uncategorized'),
    ),
  );
  const [transactionType, setTransactionType] = useState<TransactionType>(
    editingTransaction?.transactionType ??
      initialValues?.transactionType ??
      'expense',
  );
  const [sourceAccount, setSourceAccount] = useState(
    editingTransaction?.sourceAccount ?? initialValues?.sourceAccount ?? 'BCA',
  );
  const [referenceNo, setReferenceNo] = useState(
    editingTransaction?.referenceNo ?? initialValues?.referenceNo ?? '',
  );
  const [note, setNote] = useState(
    editingTransaction?.note ?? initialValues?.note ?? '',
  );
  const [occurredAtWib, setOccurredAtWib] = useState(
    editingTransaction
      ? toWibInputString(editingTransaction.occurredAt.toDate())
      : initialValues?.occurredAtWib ?? toWibInputString(new Date()),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function parseStrictInt(raw: string): number | null {
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) {
      return null;
    }
    const n = Number(trimmed);
    return Number.isSafeInteger(n) ? n : null;
  }

  function syncTotal(nextAmountStr: string, nextFeeStr: string) {
    const a = parseStrictInt(nextAmountStr || '0');
    const f = parseStrictInt(nextFeeStr || '0');
    if (a !== null && f !== null) {
      setTotalAmount(String(a + f));
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const parsedAmount = parseStrictInt(amount);
    const parsedFee = parseStrictInt(fee || '0');
    const parsedTotal = parseStrictInt(
      totalAmount ||
        (parsedAmount !== null && parsedFee !== null
          ? String(parsedAmount + parsedFee)
          : ''),
    );

    if (
      parsedAmount === null ||
      parsedFee === null ||
      parsedTotal === null
    ) {
      setError('Amount, fee, and total amount must be non-negative whole IDR integers.');
      return;
    }

    if (parsedTotal <= 0) {
      setError('Total amount must be greater than Rp 0.');
      return;
    }

    if (!merchant.trim() || !category.trim() || !sourceAccount.trim()) {
      setError('Merchant, category, and source account are required.');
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
      const now = Timestamp.now();
      const trimmedNote = note.trim();
      const payload: Transaction<Timestamp> = {
        amount: editingTransaction && fieldsLocked ? editingTransaction.amount : parsedAmount,
        fee: editingTransaction && fieldsLocked ? editingTransaction.fee : parsedFee,
        totalAmount:
          editingTransaction && fieldsLocked
            ? editingTransaction.totalAmount
            : parsedTotal,
        merchant:
          editingTransaction && fieldsLocked
            ? editingTransaction.merchant
            : merchant.trim().slice(0, 200),
        category:
          editingTransaction && fieldsLocked
            ? editingTransaction.category
            : category.trim().slice(0, 100),
        transactionType:
          editingTransaction && fieldsLocked
            ? editingTransaction.transactionType
            : transactionType,
        source: editingTransaction ? editingTransaction.source : source,
        sourceAccount:
          editingTransaction && fieldsLocked
            ? editingTransaction.sourceAccount
            : sourceAccount.trim().slice(0, 100),
        referenceNo:
          editingTransaction && fieldsLocked
            ? editingTransaction.referenceNo
            : referenceNo.trim()
              ? referenceNo.trim().slice(0, 200)
              : null,
        note: trimmedNote ? trimmedNote.slice(0, 500) : null,
        occurredAt:
          editingTransaction && fieldsLocked
            ? editingTransaction.occurredAt
            : Timestamp.fromDate(occurredDate),
        createdAt: editingTransaction ? editingTransaction.createdAt : now,
        updatedAt: now,
      };

      if (editingTransaction) {
        await updateDoc(
          doc(db, 'users', userId, 'transactions', editingTransaction.id),
          payload as unknown as Record<string, unknown>,
        );
      } else {
        await addDoc(collection(db, 'users', userId, 'transactions'), payload);
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save transaction.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} style={{ display: 'grid', gap: '12px' }}>
      {error && (
        <div className="alert-banner alert-danger">{error}</div>
      )}

      {isEditing && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            padding: '10px 12px',
            borderRadius: '12px',
            border: '1px solid var(--border)',
            background: 'rgba(255, 255, 255, 0.03)',
            fontSize: '0.8rem',
            color: 'var(--muted)',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
            {fieldsLocked ? <Lock size={14} color="var(--accent-bright)" /> : <Unlock size={14} color="var(--warning)" />}
            <span>
              {isGmailSource
                ? 'Synced from BCA Gmail — core fields are locked. Add a note below.'
                : fieldsLocked
                  ? 'Fields locked so you can safely add a note.'
                  : 'Fields unlocked — careful when correcting OCR/manual numbers.'}
            </span>
          </div>

          {!isGmailSource && (
            <button
              type="button"
              className="btn"
              style={{ padding: '4px 10px', fontSize: '0.75rem' }}
              onClick={() => setFieldsLocked((v) => !v)}
            >
              {fieldsLocked ? 'Unlock to fix typo' : 'Lock fields'}
            </button>
          )}
        </div>
      )}

      <div>
        <label className="field-label" htmlFor={`${formId}-note`}>
          Note (Purpose / Context)
        </label>
        <textarea
          id={`${formId}-note`}
          className="input"
          rows={2}
          maxLength={500}
          autoFocus={isEditing}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="e.g. Client lunch, Monthly groceries, Reimbursable..."
          style={{ resize: 'vertical' }}
        />
      </div>

      <div className="form-grid">
        <div>
          <label className="field-label" htmlFor={`${formId}-merchant`}>
            Merchant / Beneficiary
          </label>
          <input
            id={`${formId}-merchant`}
            className="input"
            required
            disabled={fieldsLocked}
            value={merchant}
            onChange={(e) => {
              const nextMerchant = e.target.value;
              setMerchant(nextMerchant);
              if (!categoryTouched) {
                setCategory(
                  inferCategoryFromMerchant(nextMerchant, transactionType),
                );
              }
            }}
            placeholder="e.g. Kopi Kenangan"
          />
        </div>
        <div>
          <label className="field-label" htmlFor={`${formId}-category`}>
            Category
          </label>
          <input
            id={`${formId}-category`}
            className="input"
            required
            disabled={fieldsLocked}
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setCategoryTouched(true);
            }}
            placeholder="e.g. Food & Beverage"
          />
        </div>
      </div>

      <div className="form-grid">
        <div>
          <label className="field-label" htmlFor={`${formId}-amount`}>
            Amount (IDR)
          </label>
          <IdrInput
            id={`${formId}-amount`}
            required
            disabled={fieldsLocked}
            value={amount}
            onValueChange={(next) => {
              setAmount(next);
              syncTotal(next, fee);
            }}
            placeholder="50.000"
          />
        </div>
        <div>
          <label className="field-label" htmlFor={`${formId}-fee`}>
            Fee (IDR)
          </label>
          <IdrInput
            id={`${formId}-fee`}
            required
            disabled={fieldsLocked}
            value={fee}
            onValueChange={(next) => {
              const normalized = next || '0';
              setFee(normalized);
              syncTotal(amount, normalized);
            }}
            placeholder="0"
          />
        </div>
      </div>

      <div className="form-grid">
        <div>
          <label className="field-label" htmlFor={`${formId}-total`}>
            Total Amount (IDR)
          </label>
          <IdrInput
            id={`${formId}-total`}
            required
            disabled={fieldsLocked}
            value={totalAmount}
            onValueChange={setTotalAmount}
            placeholder="50.000"
          />
        </div>
        <div>
          <label className="field-label" htmlFor={`${formId}-type`}>
            Transaction Type
          </label>
          <select
            id={`${formId}-type`}
            className="select"
            disabled={fieldsLocked}
            value={transactionType}
            onChange={(e) =>
              setTransactionType(e.target.value as TransactionType)
            }
          >
            {TRANSACTION_TYPES.map((t) => (
              <option key={t} value={t}>
                {t.toUpperCase()}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="form-grid">
        <div>
          <label className="field-label" htmlFor={`${formId}-account`}>
            Source Account
          </label>
          <input
            id={`${formId}-account`}
            className="input"
            required
            disabled={fieldsLocked}
            value={sourceAccount}
            onChange={(e) => setSourceAccount(e.target.value)}
            placeholder="e.g. BCA, GoPay, Cash"
          />
        </div>
        <div>
          <label className="field-label" htmlFor={`${formId}-ref`}>
            Reference No (optional)
          </label>
          <input
            id={`${formId}-ref`}
            className="input"
            disabled={fieldsLocked}
            value={referenceNo}
            onChange={(e) => setReferenceNo(e.target.value)}
            placeholder="e.g. REF-12345"
          />
        </div>
      </div>

      <div>
        <label className="field-label" htmlFor={`${formId}-occurred`}>
          Occurred At (WIB / UTC+7)
        </label>
        <input
          id={`${formId}-occurred`}
          className="input"
          type="datetime-local"
          required
          disabled={fieldsLocked}
          value={occurredAtWib}
          onChange={(e) => setOccurredAtWib(e.target.value)}
        />
      </div>

      <div
        style={{
          display: 'flex',
          justifyContent: 'flex-end',
          gap: '10px',
          marginTop: '6px',
        }}
      >
        {onCancel && (
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? 'Saving...' : isEditing && fieldsLocked ? 'Save Note' : submitLabel}
        </button>
      </div>
    </form>
  );
}
