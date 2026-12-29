import { useEffect, useRef, useState, type DragEvent } from 'react';
import { addDoc, collection, Timestamp } from 'firebase/firestore';
import { createWorker } from 'tesseract.js';
import { Camera, CheckCircle2, UploadCloud, X } from 'lucide-react';
import { inferCategoryFromMerchant, type Transaction, type TransactionWithId } from '@recettle/shared';
import { db } from '../lib/firebase';
import { findPotentialDuplicate, mergeIntoTransaction } from '../lib/duplicateGuard';
import { formatIdr, formatWibTime, fromWibInputString, toWibInputString } from '../lib/format';
import { parseOcrReceiptText } from '../lib/ocrParser';
import { preprocessReceiptImage } from '../lib/ocrPreprocess';
import { IdrInput } from './IdrInput';
import type { TransactionDraft } from './TransactionForm';

interface ScanReceiptViewProps {
  userId: string;
}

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
  'Uncategorized',
];

export function ScanReceiptView({ userId }: ScanReceiptViewProps) {
  const [dragging, setDragging] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusLabel, setStatusLabel] = useState('');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [rawText, setRawText] = useState<string | null>(null);
  const [draft, setDraft] = useState<Partial<TransactionDraft> | null>(null);
  const [autoSave, setAutoSave] = useState(true);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Editable review state
  const [merchant, setMerchant] = useState('');
  const [totalDigits, setTotalDigits] = useState('');
  const [category, setCategory] = useState('Uncategorized');
  const [occurredAtWib, setOccurredAtWib] = useState(() =>
    toWibInputString(new Date()),
  );
  const [note, setNote] = useState('');
  const [dupMatch, setDupMatch] = useState<TransactionWithId<Timestamp> | null>(null);
  const [pendingPayload, setPendingPayload] = useState<Transaction<Timestamp> | null>(null);
  const [saving, setSaving] = useState(false);

  // WebRTC camera state
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      stopCameraStream();
    };
  }, []);

  function stopCameraStream() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraReady(false);
    setCameraOpen(false);
  }

  async function openCamera() {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      nativeCameraInputRef.current?.click();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
          setCameraReady(true);
        }
      }, 60);
    } catch {
      nativeCameraInputRef.current?.click();
    }
  }

  function captureFromLiveCamera() {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      (blob) => {
        stopCameraStream();
        if (blob) {
          const file = new File([blob], `receipt-${Date.now()}.jpg`, {
            type: 'image/jpeg',
          });
          void processFile(file, true);
        }
      },
      'image/jpeg',
      0.92,
    );
  }

  function hydrateReviewForm(parsed: Partial<TransactionDraft>) {
    const m = (parsed.merchant || '').trim();
    const tType = parsed.transactionType ?? 'expense';
    const inferredCat =
      parsed.category && parsed.category !== 'Uncategorized'
        ? parsed.category
        : inferCategoryFromMerchant(m, tType);
    setMerchant(m);
    setTotalDigits(
      parsed.totalAmount !== undefined ? String(parsed.totalAmount) : '',
    );
    setCategory(inferredCat);
    setOccurredAtWib(parsed.occurredAtWib ?? toWibInputString(new Date()));
    setNote('');
  }

  async function autoSaveParsedDraft(
    parsed: Partial<TransactionDraft>,
  ): Promise<boolean> {
    const total = parsed.totalAmount ?? 0;
    const fee = parsed.fee ?? 0;
    const amount = parsed.amount ?? Math.max(0, total - fee);
    if (!Number.isSafeInteger(total) || total <= 0) return false;

    const txType = parsed.transactionType ?? 'expense';
    const m = (parsed.merchant || '').trim() || 'Scanned receipt';
    const cat =
      parsed.category && parsed.category !== 'Uncategorized'
        ? parsed.category
        : inferCategoryFromMerchant(m, txType);

    const occurredAtDate = parsed.occurredAtWib
      ? fromWibInputString(parsed.occurredAtWib)
      : fromWibInputString(toWibInputString(new Date()));

    const duplicate = await findPotentialDuplicate(userId, total, occurredAtDate);
    if (duplicate) {
      const now = Timestamp.now();
      setDupMatch(duplicate);
      setPendingPayload({
        amount,
        fee,
        totalAmount: total,
        merchant: m.slice(0, 200),
        category: cat.slice(0, 100),
        transactionType: txType,
        source: 'ocr',
        sourceAccount: (parsed.sourceAccount || 'BCA').slice(0, 100),
        referenceNo: parsed.referenceNo?.trim()
          ? parsed.referenceNo.trim().slice(0, 200)
          : null,
        note: null,
        occurredAt: Timestamp.fromDate(occurredAtDate),
        createdAt: now,
        updatedAt: now,
      });
      return false;
    }

    const now = Timestamp.now();
    await addDoc(collection(db, 'users', userId, 'transactions'), {
      amount,
      fee,
      totalAmount: total,
      merchant: m.slice(0, 200),
      category: cat.slice(0, 100),
      transactionType: txType,
      source: 'ocr',
      sourceAccount: (parsed.sourceAccount || 'BCA').slice(0, 100),
      referenceNo: parsed.referenceNo?.trim()
        ? parsed.referenceNo.trim().slice(0, 200)
        : null,
      note: null,
      occurredAt: Timestamp.fromDate(occurredAtDate),
      createdAt: now,
      updatedAt: now,
    });

    setSavedBanner(`Saved: ${m} · ${formatIdr(total)} (${cat})`);
    return true;
  }

  async function processFile(file: File, fromCamera = false) {
    if (!file.type.startsWith('image/')) {
      setError('Please upload a PNG, JPG, or WEBP receipt image.');
      return;
    }

    setError(null);
    setSavedBanner(null);
    setDraft(null);
    setProcessing(true);
    setProgress(0);
    setStatusLabel('Preprocessing image (resize · grayscale · 1.45× contrast)');

    try {
      const preprocessed = await preprocessReceiptImage(file);
      setPreviewUrl(preprocessed.dataUrl);
      setStatusLabel('Running OCR (ind+eng)...');

      const worker = await createWorker(['ind', 'eng'], undefined, {
        logger: (m) => {
          if (m.status === 'recognizing text') {
            setProgress(Math.round(m.progress * 100));
          }
        },
      });

      let text = '';
      try {
        const result = await worker.recognize(preprocessed.dataUrl);
        text = result.data.text ?? '';
      } finally {
        await worker.terminate();
      }

      setRawText(text);
      const parsed = parseOcrReceiptText(text);

      if ((autoSave || fromCamera) && (await autoSaveParsedDraft(parsed))) {
        setDraft(null);
      } else {
        hydrateReviewForm(parsed);
        setDraft(parsed);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OCR processing failed.');
    } finally {
      setProcessing(false);
      setStatusLabel('');
    }
  }

  async function handleSaveReview() {
    setError(null);
    if (!/^\d+$/.test(totalDigits.trim())) {
      setError('Enter a valid total amount in IDR.');
      return;
    }
    const total = Number(totalDigits.trim());
    if (!Number.isSafeInteger(total) || total <= 0) {
      setError('Total amount must be greater than Rp 0.');
      return;
    }
    const m = merchant.trim() || 'Scanned receipt';
    const fee = Math.min(draft?.fee ?? 0, total);

    let occurredAtDate: Date;
    try {
      occurredAtDate = fromWibInputString(occurredAtWib);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid WIB date/time.');
      return;
    }

    setSaving(true);
    try {
      const now = Timestamp.now();
      const payload: Transaction<Timestamp> = {
        amount: Math.max(0, total - fee),
        fee,
        totalAmount: total,
        merchant: m.slice(0, 200),
        category: category.slice(0, 100),
        transactionType: draft?.transactionType ?? 'expense',
        source: 'ocr',
        sourceAccount: (draft?.sourceAccount || 'BCA').slice(0, 100),
        referenceNo: draft?.referenceNo?.trim()
          ? draft.referenceNo.trim().slice(0, 200)
          : null,
        note: note.trim() ? note.trim().slice(0, 500) : null,
        occurredAt: Timestamp.fromDate(occurredAtDate),
        createdAt: now,
        updatedAt: now,
      };

      const duplicate = await findPotentialDuplicate(userId, total, occurredAtDate);
      if (duplicate) {
        setDupMatch(duplicate);
        setPendingPayload(payload);
        setSaving(false);
        return;
      }

      await addDoc(collection(db, 'users', userId, 'transactions'), payload);
      setSavedBanner(`Saved: ${m} · ${formatIdr(total)} (${category})`);
      setDraft(null);
      setDupMatch(null);
      setPendingPayload(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save receipt.');
    } finally {
      setSaving(false);
    }
  }

  async function handleMergeDuplicate() {
    if (!dupMatch || !pendingPayload) return;
    setSaving(true);
    setError(null);
    try {
      await mergeIntoTransaction(
        userId,
        dupMatch,
        note.trim() || pendingPayload.note,
        pendingPayload.referenceNo,
      );
      setSavedBanner(`Merged with ${dupMatch.source.toUpperCase()} entry: ${dupMatch.merchant}`);
      setDraft(null);
      setDupMatch(null);
      setPendingPayload(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to merge receipt.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveSeparately() {
    if (!pendingPayload) return;
    setSaving(true);
    setError(null);
    try {
      await addDoc(collection(db, 'users', userId, 'transactions'), pendingPayload);
      setSavedBanner(
        `Saved: ${pendingPayload.merchant} · ${formatIdr(pendingPayload.totalAmount)} (${pendingPayload.category})`,
      );
      setDraft(null);
      setDupMatch(null);
      setPendingPayload(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save receipt.');
    } finally {
      setSaving(false);
    }
  }

  function handleDrop(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void processFile(file);
  }

  return (
    <div style={{ display: 'grid', gap: '16px' }}>
      <div>
        <h1 style={{ margin: '0 0 4px', fontSize: '1.25rem', fontWeight: 600, letterSpacing: '-0.02em' }}>
          Scan receipt
        </h1>
        <p style={{ margin: 0, color: 'var(--ink-secondary)', fontSize: '0.86rem' }}>
          Capture a paper receipt or upload a BCA / e-wallet screenshot.
        </p>
      </div>

      {error && <div className="alert-banner alert-danger">{error}</div>}

      {savedBanner && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            background: 'var(--accent-soft)',
            border: '1px solid rgba(4, 120, 87, 0.25)',
            color: 'var(--accent)',
            padding: '10px 12px',
            borderRadius: '10px',
            fontSize: '0.84rem',
            fontWeight: 500,
          }}
        >
          <CheckCircle2 size={16} strokeWidth={1.75} style={{ flexShrink: 0 }} />
          <span>{savedBanner}</span>
        </div>
      )}

      {/* State 2: Processing */}
      {processing && (
        <div className="card" style={{ display: 'grid', gap: '12px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem' }}>
            <span style={{ color: 'var(--ink-secondary)' }}>{statusLabel}</span>
            <span className="tabular" style={{ fontWeight: 500 }}>
              {progress}%
            </span>
          </div>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${Math.max(6, progress)}%` }} />
          </div>
        </div>
      )}

      {/* State 1: Capture */}
      {!processing && (
        <div className="card" style={{ display: 'grid', gap: '12px' }}>
          <div className="form-grid">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void openCamera()}
            >
              <Camera size={17} strokeWidth={1.75} />
              Open camera
            </button>

            <button
              type="button"
              className="btn"
              onClick={() => nativeCameraInputRef.current?.click()}
            >
              <Camera size={17} strokeWidth={1.75} />
              Native camera shot
            </button>
          </div>

          <input
            ref={nativeCameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            style={{ display: 'none' }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void processFile(file, true);
            }}
          />

          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              padding: '24px 16px',
              borderRadius: '12px',
              border: `1px dashed ${dragging ? 'var(--accent)' : 'var(--border-strong)'}`,
              background: dragging ? 'var(--accent-soft)' : 'var(--bg)',
              cursor: 'pointer',
              textAlign: 'center',
            }}
          >
            <UploadCloud size={22} strokeWidth={1.75} color="var(--ink-secondary)" />
            <span style={{ fontSize: '0.88rem', fontWeight: 500 }}>
              Drop receipt image or tap to browse
            </span>
            <span style={{ fontSize: '0.78rem', color: 'var(--ink-secondary)' }}>
              PNG, JPG, or WEBP
            </span>
            <input
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void processFile(file);
              }}
            />
          </label>

          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              fontSize: '0.84rem',
              color: 'var(--ink-secondary)',
              cursor: 'pointer',
              minHeight: '32px',
            }}
          >
            <input
              type="checkbox"
              checked={autoSave}
              onChange={(e) => setAutoSave(e.target.checked)}
              style={{ accentColor: '#047857', width: '16px', height: '16px' }}
            />
            <span>Auto-save when valid total detected</span>
          </label>
        </div>
      )}

      {/* State 3: Review / Confirmation */}
      {!processing && (draft || previewUrl) && (
        <div className="card" style={{ display: 'grid', gap: '14px' }}>
          {previewUrl && (
            <img
              src={previewUrl}
              alt="Scanned receipt preview"
              style={{
                width: '100%',
                maxHeight: '220px',
                objectFit: 'contain',
                borderRadius: '10px',
                border: '1px solid var(--border)',
                background: 'var(--bg)',
              }}
            />
          )}

          {dupMatch && pendingPayload && (
            <div
              style={{
                display: 'grid',
                gap: '10px',
                padding: '12px',
                borderRadius: '10px',
                border: '1px solid var(--amber-border)',
                background: 'var(--amber-bg)',
                color: 'var(--amber-ink)',
                fontSize: '0.84rem',
              }}
            >
              <div>
                <strong>
                  Merge with{' '}
                  {dupMatch.source === 'gmail'
                    ? 'BCA'
                    : dupMatch.source === 'ocr'
                      ? 'OCR'
                      : 'manual'}{' '}
                  tx?
                </strong>
                <div className="tabular" style={{ marginTop: '2px', fontSize: '0.78rem' }}>
                  {dupMatch.merchant} · {formatIdr(dupMatch.totalAmount)} ·{' '}
                  {formatWibTime(dupMatch.occurredAt.toDate())} WIB
                </div>
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={saving}
                  onClick={() => void handleMergeDuplicate()}
                >
                  Merge
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={saving}
                  onClick={() => void handleSaveSeparately()}
                >
                  Save separately
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={saving}
                  onClick={() => {
                    setDupMatch(null);
                    setPendingPayload(null);
                  }}
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {draft && (
            <div style={{ display: 'grid', gap: '12px' }}>
              <div>
                <label className="field-label" htmlFor="ocr-merchant">
                  Merchant
                </label>
                <input
                  id="ocr-merchant"
                  className="input"
                  value={merchant}
                  onChange={(e) => setMerchant(e.target.value)}
                  placeholder="Merchant name"
                />
              </div>

              <div className="form-grid">
                <div>
                  <label className="field-label" htmlFor="ocr-total">
                    Total (IDR)
                  </label>
                  <IdrInput
                    id="ocr-total"
                    value={totalDigits}
                    onValueChange={setTotalDigits}
                    placeholder="0"
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="ocr-date">
                    Date (WIB)
                  </label>
                  <input
                    id="ocr-date"
                    className="input tabular"
                    type="datetime-local"
                    value={occurredAtWib}
                    onChange={(e) => setOccurredAtWib(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <label className="field-label" htmlFor="ocr-category">
                  Category
                </label>
                <select
                  id="ocr-category"
                  className="select"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  {CATEGORY_OPTIONS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="field-label" htmlFor="ocr-note">
                  Note (optional)
                </label>
                <textarea
                  id="ocr-note"
                  className="input"
                  rows={2}
                  maxLength={500}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Purpose or context..."
                  style={{ resize: 'vertical' }}
                />
              </div>

              <button
                type="button"
                className="btn btn-primary"
                style={{ width: '100%' }}
                disabled={saving}
                onClick={() => void handleSaveReview()}
              >
                {saving ? 'Saving...' : 'Save receipt'}
              </button>
            </div>
          )}

          {rawText !== null && (
            <details style={{ borderTop: '1px solid var(--border)', paddingTop: '10px' }}>
              <summary
                style={{
                  cursor: 'pointer',
                  fontSize: '0.82rem',
                  fontWeight: 500,
                  color: 'var(--ink-secondary)',
                }}
              >
                Raw OCR text
              </summary>
              <pre
                className="mono"
                style={{
                  marginTop: '8px',
                  padding: '10px',
                  borderRadius: '8px',
                  background: 'var(--bg)',
                  border: '1px solid var(--border)',
                  fontSize: '0.75rem',
                  whiteSpace: 'pre-wrap',
                  overflowWrap: 'anywhere',
                  maxHeight: '200px',
                  overflowY: 'auto',
                  color: 'var(--ink-secondary)',
                }}
              >
                {rawText || '(empty)'}
              </pre>
            </details>
          )}
        </div>
      )}

      {/* WebRTC Camera Modal */}
      {cameraOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Receipt camera"
        >
          <div className="modal-panel" style={{ display: 'grid', gap: '14px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 600 }}>
                Take receipt photo
              </h2>
              <button
                type="button"
                className="btn btn-sm"
                style={{ padding: '0 8px' }}
                onClick={stopCameraStream}
                aria-label="Close camera"
              >
                <X size={18} strokeWidth={1.75} />
              </button>
            </div>

            <video
              ref={videoRef}
              playsInline
              muted
              style={{
                width: '100%',
                maxHeight: '55dvh',
                borderRadius: '12px',
                background: '#18181B',
                objectFit: 'cover',
              }}
            />

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button type="button" className="btn" onClick={stopCameraStream}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!cameraReady}
                onClick={captureFromLiveCamera}
              >
                <Camera size={16} strokeWidth={1.75} />
                Capture &amp; scan
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
