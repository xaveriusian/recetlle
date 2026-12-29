import { useEffect, useRef, useState } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
  type Timestamp,
} from 'firebase/firestore';
import { Check, Copy } from 'lucide-react';
import type { Transaction } from '@recettle/shared';
import { db } from '../lib/firebase';
import { formatIdr, formatWibDateTime } from '../lib/format';

interface IntegrationsViewProps {
  userId: string;
}

export function IntegrationsView({ userId }: IntegrationsViewProps) {
  const projectId =
    import.meta.env.VITE_FIREBASE_PROJECT_ID || 'demo-recettle';

  const [latestGmailTx, setLatestGmailTx] =
    useState<Transaction<Timestamp> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<'project' | 'uid' | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const q = query(
      collection(db, 'users', userId, 'transactions'),
      where('source', '==', 'gmail'),
      orderBy('occurredAt', 'desc'),
      limit(1),
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        setLatestGmailTx(
          snap.empty ? null : (snap.docs[0].data() as Transaction<Timestamp>),
        );
        setLoading(false);
        setError(null);
      },
      (err) => {
        setError(err.message);
        setLoading(false);
      },
    );

    return unsub;
  }, [userId]);

  async function copyValue(field: 'project' | 'uid', value: string) {
    setCopyError(null);
    let copied = false;

    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(value);
        copied = true;
      } catch {
        // Fallback below
      }
    }

    if (!copied) {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = value;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        copied = document.execCommand('copy');
        document.body.removeChild(textarea);
      } catch {
        copied = false;
      }
    }

    if (!copied) {
      setCopyError('Copy failed. Please select and copy manually.');
      return;
    }

    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    setCopiedField(field);
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedField(null);
      copyTimerRef.current = null;
    }, 2000);
  }

  return (
    <div className="card" style={{ display: 'grid', gap: '14px' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
        }}
      >
        <div style={{ fontWeight: 600, fontSize: '0.94rem' }}>
          Bank &amp; wallet Gmail sync
        </div>
        <span className="tag">
          {loading ? 'Checking...' : latestGmailTx ? 'Active' : 'Waiting'}
        </span>
      </div>

      {error && (
        <div className="alert-banner alert-danger">
          Failed to load Gmail sync status: {error}
        </div>
      )}

      <div style={{ fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>
        Latest import:{' '}
        <span style={{ color: 'var(--ink)', fontWeight: 500 }}>
          {latestGmailTx ? (
            <>
              {latestGmailTx.merchant} ·{' '}
              <span className="tabular">{formatIdr(latestGmailTx.totalAmount)}</span> ·{' '}
              <span className="tabular">
                {formatWibDateTime(latestGmailTx.occurredAt.toDate())} WIB
              </span>
            </>
          ) : (
            'No Gmail-synced transactions yet'
          )}
        </span>
      </div>

      {copyError && (
        <div style={{ color: 'var(--rose-ink)', fontSize: '0.8rem' }}>
          {copyError}
        </div>
      )}

      <div style={{ display: 'grid', gap: '8px' }}>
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
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '0.72rem', color: 'var(--ink-secondary)' }}>
              FIREBASE_PROJECT_ID
            </div>
            <code className="mono" style={{ fontSize: '0.82rem', wordBreak: 'break-all' }}>
              {projectId}
            </code>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            style={{ flexShrink: 0 }}
            onClick={() => void copyValue('project', projectId)}
          >
            {copiedField === 'project' ? <Check size={14} /> : <Copy size={14} />}
            {copiedField === 'project' ? 'Copied' : 'Copy'}
          </button>
        </div>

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
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '0.72rem', color: 'var(--ink-secondary)' }}>
              USER_UID
            </div>
            <code
              className="mono"
              style={{
                fontSize: '0.78rem',
                display: 'block',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              title={userId}
            >
              {userId}
            </code>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            style={{ flexShrink: 0 }}
            onClick={() => void copyValue('uid', userId)}
          >
            {copiedField === 'uid' ? <Check size={14} /> : <Copy size={14} />}
            {copiedField === 'uid' ? 'Copied' : 'Copy'}
          </button>
        </div>
      </div>

      <details style={{ borderTop: '1px solid var(--border)', paddingTop: '10px' }}>
        <summary
          style={{
            cursor: 'pointer',
            fontSize: '0.82rem',
            fontWeight: 500,
            color: 'var(--ink-secondary)',
          }}
        >
          Setup instructions (apps-script/syncBca.gs)
        </summary>
        <ol
          style={{
            margin: '10px 0 0',
            paddingLeft: '18px',
            color: 'var(--ink-secondary)',
            fontSize: '0.82rem',
            display: 'grid',
            gap: '6px',
          }}
        >
          <li>Create a project at script.google.com.</li>
          <li>
            Paste <code>apps-script/syncBca.gs</code> into <code>Code.gs</code> and
            add <code>apps-script/appsscript.json</code>.
          </li>
          <li>
            Set Script Properties <code>FIREBASE_PROJECT_ID</code> and{' '}
            <code>USER_UID</code> using the values above.
          </li>
          <li>
            Run <code>syncBankEmails</code> (or <code>syncBcaEmails</code>) once to
            authorize, then add a 15-minute time-driven trigger. Supports BCA,
            Mandiri Livin&apos;, BRI, WONDR by BNI, GoPay, OVO, ShopeePay, and QRIS emails with
            automatic <code>±10 min</code> duplicate checks.
          </li>
          <li>
            <strong>Multiple Gmail accounts:</strong> install the same script in
            each Gmail account using the same <code>FIREBASE_PROJECT_ID</code> and{' '}
            <code>USER_UID</code>. Optionally set <code>ACCOUNT_LABEL</code>{' '}
            (e.g. <code>personal</code> / <code>work</code>) or{' '}
            <code>GMAIL_SEARCH_QUERY</code>.
          </li>
        </ol>
      </details>
    </div>
  );
}
