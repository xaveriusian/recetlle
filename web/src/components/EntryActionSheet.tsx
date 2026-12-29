import { useEffect } from 'react';
import { Camera, PenLine, X } from 'lucide-react';

interface EntryActionSheetProps {
  onClose: () => void;
  onScanReceipt: () => void;
  onAddManually: () => void;
}

/**
 * Compact bottom action sheet triggered by the Scan tab.
 * Lets users choose between OCR receipt scanning and manual entry.
 */
export function EntryActionSheet({
  onClose,
  onScanReceipt,
  onAddManually,
}: EntryActionSheetProps) {
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="entry-action-title"
    >
      <div
        className="modal-panel"
        style={{ paddingBottom: 'calc(20px + env(safe-area-inset-bottom, 0px))' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '12px',
          }}
        >
          <h2
            id="entry-action-title"
            style={{
              margin: 0,
              fontSize: '1.05rem',
              fontWeight: 500,
              color: 'var(--ink)',
            }}
          >
            Add transaction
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

        <div
          style={{
            border: '1px solid var(--border)',
            borderRadius: '14px',
            overflow: 'hidden',
          }}
        >
          <button
            type="button"
            onClick={onScanReceipt}
            style={{
              width: '100%',
              minHeight: '64px',
              padding: '12px 14px',
              border: 'none',
              borderBottom: '1px solid var(--border)',
              background: 'var(--surface)',
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
              textAlign: 'left',
              cursor: 'pointer',
            }}
          >
            <span
              style={{
                width: '38px',
                height: '38px',
                borderRadius: '10px',
                background: 'var(--surface-muted)',
                border: '1px solid var(--border)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--accent)',
                flexShrink: 0,
              }}
            >
              <Camera size={18} strokeWidth={1.75} />
            </span>
            <span style={{ minWidth: 0 }}>
              <span
                style={{
                  display: 'block',
                  fontSize: '0.92rem',
                  fontWeight: 500,
                  color: 'var(--ink)',
                }}
              >
                Take a picture / Scan receipt
              </span>
              <span
                style={{
                  display: 'block',
                  fontSize: '0.78rem',
                  color: 'var(--ink-secondary)',
                  marginTop: '2px',
                }}
              >
                Auto-read merchant &amp; total with OCR
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={onAddManually}
            style={{
              width: '100%',
              minHeight: '64px',
              padding: '12px 14px',
              border: 'none',
              background: 'var(--surface)',
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
              textAlign: 'left',
              cursor: 'pointer',
            }}
          >
            <span
              style={{
                width: '38px',
                height: '38px',
                borderRadius: '10px',
                background: 'var(--surface-muted)',
                border: '1px solid var(--border)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--ink)',
                flexShrink: 0,
              }}
            >
              <PenLine size={18} strokeWidth={1.75} />
            </span>
            <span style={{ minWidth: 0 }}>
              <span
                style={{
                  display: 'block',
                  fontSize: '0.92rem',
                  fontWeight: 500,
                  color: 'var(--ink)',
                }}
              >
                Add manually
              </span>
              <span
                style={{
                  display: 'block',
                  fontSize: '0.78rem',
                  color: 'var(--ink-secondary)',
                  marginTop: '2px',
                }}
              >
                Enter amount, merchant &amp; category
              </span>
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
