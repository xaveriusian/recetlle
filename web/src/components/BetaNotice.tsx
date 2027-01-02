const WHATSAPP_FEEDBACK_URL =
  'https://wa.me/6285128009510?text=Hi%20Jacob%2C%20saya%20mau%20kasih%20feedback%20untuk%20Recettle%20Beta.';

export function BetaBadge() {
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        padding: '1px 6px',
        borderRadius: '6px',
        fontSize: '0.65rem',
        fontWeight: 600,
        letterSpacing: '0.06em',
        background: 'var(--surface-muted)',
        color: 'var(--ink-secondary)',
        border: '1px solid var(--border)',
        lineHeight: 1.4,
      }}
    >
      BETA
    </span>
  );
}

export function BetaNotice() {
  return (
    <div
      style={{
        padding: '9px 12px',
        borderRadius: '10px',
        border: '1px solid var(--border)',
        background: 'var(--surface)',
        fontSize: '0.78rem',
        color: 'var(--ink-secondary)',
        lineHeight: 1.45,
      }}
    >
      <strong style={{ color: 'var(--ink)', fontWeight: 500 }}>Public Beta</strong>
      {' · Active development — automated Gmail sync & OCR may occasionally miss formats. Feedback welcome via '}
      <a
        href={WHATSAPP_FEEDBACK_URL}
        target="_blank"
        rel="noopener noreferrer"
        style={{ fontWeight: 500, textDecoration: 'underline', textUnderlineOffset: '2px' }}
      >
        WhatsApp
      </a>
      .
    </div>
  );
}
