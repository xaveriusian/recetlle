import { useEffect, useState } from 'react';
import {
  collection,
  onSnapshot,
  type Timestamp,
} from 'firebase/firestore';
import { CheckCircle2, Plus, RefreshCw, Unlink } from 'lucide-react';
import { db } from '../lib/firebase';
import { formatWibDateTime } from '../lib/format';
import { SYNC_API_BASE_URL } from '../lib/syncConfig';

interface LinkedGmailDoc {
  email: string;
  active?: boolean;
  connectedAt?: Timestamp | null;
  createdAt?: Timestamp | null;
  lastSyncedAt?: Timestamp | null;
}

interface LinkedGmailItem extends LinkedGmailDoc {
  id: string;
}

interface LinkedEmailsSectionProps {
  userId: string;
}

const TOKEN_WINDOW_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

function getConnectionStatus(item: LinkedGmailItem): {
  needsReconnect: boolean;
  label: string;
} {
  if (item.active === false) {
    return { needsReconnect: true, label: 'Reconnect needed' };
  }
  const ts = item.connectedAt ?? item.createdAt ?? null;
  if (!ts?.toMillis) {
    return { needsReconnect: false, label: `Active · ${TOKEN_WINDOW_DAYS}d left` };
  }
  const elapsedDays = Math.floor((Date.now() - ts.toMillis()) / DAY_MS);
  const daysLeft = TOKEN_WINDOW_DAYS - elapsedDays;
  if (daysLeft <= 0) {
    return { needsReconnect: true, label: 'Reconnect needed' };
  }
  return { needsReconnect: false, label: `Active · ${daysLeft}d left` };
}

export function LinkedEmailsSection({ userId }: LinkedEmailsSectionProps) {
  const [accounts, setAccounts] = useState<LinkedGmailItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [disconnectingId, setDisconnectingId] = useState<string | null>(null);
  const [linkedToast, setLinkedToast] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const connectUrl = `${SYNC_API_BASE_URL}/auth/google?uid=${encodeURIComponent(userId)}`;

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('linked') === 'success') {
      setLinkedToast(true);
      params.delete('linked');
      const next = params.toString();
      const nextUrl = `${window.location.pathname}${next ? `?${next}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
    } else if (params.get('linked') === 'error') {
      const reason = params.get('reason');
      if (reason === 'access_denied') {
        setError('Gmail connection cancelled. Please try again when ready.');
      } else if (reason === 'no_refresh_token') {
        setError('Google did not grant offline access. Please disconnect in Google Account and reconnect.');
      } else {
        setError('Failed to connect Gmail account. Please try again.');
      }
      params.delete('linked');
      params.delete('reason');
      const next = params.toString();
      const nextUrl = `${window.location.pathname}${next ? `?${next}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
    }
  }, []);

  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, 'users', userId, 'linkedGmails'),
      (snap) => {
        const rows: LinkedGmailItem[] = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as LinkedGmailDoc) }))
          .sort((a, b) => {
            const ta = (a.connectedAt ?? a.createdAt)?.toMillis?.() ?? 0;
            const tb = (b.connectedAt ?? b.createdAt)?.toMillis?.() ?? 0;
            return tb - ta;
          });
        setAccounts(rows);
        setLoading(false);
      },
      (err) => {
        setError(err.message);
        setLoading(false);
      },
    );
    return unsub;
  }, [userId]);

  async function handleDisconnect(item: LinkedGmailItem) {
    setError(null);
    setDisconnectingId(item.id);
    try {
      const res = await fetch(
        `${SYNC_API_BASE_URL}/auth/google/${encodeURIComponent(item.id)}?uid=${encodeURIComponent(userId)}`,
        { method: 'DELETE' },
      );
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error || `Disconnect failed (HTTP ${res.status}).`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to disconnect Gmail.');
    } finally {
      setDisconnectingId(null);
    }
  }

  return (
    <section className="card" style={{ display: 'grid', gap: '14px' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          flexWrap: 'wrap',
        }}
      >
        <div>
          <div style={{ fontWeight: 600, fontSize: '0.94rem' }}>
            Linked Gmail accounts
          </div>
          <div
            style={{
              fontSize: '0.8rem',
              color: 'var(--ink-secondary)',
              marginTop: '2px',
            }}
          >
            Read-only OAuth sync for bank &amp; e-wallet email receipts.
          </div>
        </div>
        <a
          href={connectUrl}
          className="btn btn-sm btn-primary"
          style={{ textDecoration: 'none' }}
        >
          <Plus size={14} strokeWidth={2} />
          Connect Gmail
        </a>
      </div>

      {linkedToast && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '10px 12px',
            borderRadius: '10px',
            background: 'var(--accent-soft)',
            border: '1px solid rgba(4, 120, 87, 0.25)',
            color: 'var(--accent)',
            fontSize: '0.84rem',
            fontWeight: 500,
          }}
        >
          <CheckCircle2 size={16} strokeWidth={1.75} style={{ flexShrink: 0 }} />
          <span>Gmail connected! Syncing will start shortly.</span>
        </div>
      )}

      {error && <div className="alert-banner alert-danger">{error}</div>}

      {loading ? (
        <div style={{ fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>
          Loading connected Gmail accounts...
        </div>
      ) : accounts.length === 0 ? (
        <div
          style={{
            padding: '12px',
            borderRadius: '10px',
            border: '1px solid var(--border)',
            background: 'var(--bg)',
            fontSize: '0.84rem',
            color: 'var(--ink-secondary)',
          }}
        >
          No Gmail accounts connected yet. Tap <strong>Connect Gmail</strong> to link one.
        </div>
      ) : (
        <div style={{ display: 'grid', gap: '8px' }}>
          {accounts.map((item) => {
            const status = getConnectionStatus(item);
            return (
              <div
                key={item.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  border: '1px solid var(--border)',
                  background: 'var(--bg)',
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ minWidth: 0, flex: '1 1 200px' }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <span
                      style={{
                        fontSize: '0.86rem',
                        fontWeight: 500,
                        overflowWrap: 'anywhere',
                      }}
                    >
                      {item.email}
                    </span>
                    <span
                      className="tabular"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        padding: '1px 7px',
                        borderRadius: '6px',
                        fontSize: '0.72rem',
                        fontWeight: 500,
                        background: status.needsReconnect
                          ? 'var(--amber-bg)'
                          : 'var(--accent-soft)',
                        color: status.needsReconnect
                          ? 'var(--amber-ink)'
                          : 'var(--accent)',
                        border: status.needsReconnect
                          ? '1px solid var(--amber-border)'
                          : '1px solid rgba(4, 120, 87, 0.2)',
                      }}
                    >
                      {status.label}
                    </span>
                  </div>
                  <div
                    className="tabular"
                    style={{
                      fontSize: '0.75rem',
                      color: 'var(--ink-secondary)',
                      marginTop: '3px',
                    }}
                  >
                    {item.lastSyncedAt
                      ? `Last synced ${formatWibDateTime(item.lastSyncedAt.toDate())} WIB`
                      : 'Waiting for first sync'}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                  {status.needsReconnect && (
                    <a
                      href={connectUrl}
                      className="btn btn-sm"
                      style={{ textDecoration: 'none' }}
                    >
                      <RefreshCw size={14} strokeWidth={1.75} />
                      Reconnect
                    </a>
                  )}
                  <button
                    type="button"
                    className="btn btn-sm btn-danger-outline"
                    disabled={disconnectingId === item.id}
                    onClick={() => void handleDisconnect(item)}
                  >
                    <Unlink size={14} strokeWidth={1.75} />
                    {disconnectingId === item.id ? 'Removing...' : 'Disconnect'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
