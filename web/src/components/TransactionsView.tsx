import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  onSnapshot,
  orderBy,
  query,
  Timestamp,
} from 'firebase/firestore';
import {
  ChevronLeft,
  ChevronRight,
  Search,
} from 'lucide-react';
import {
  TRANSACTION_SOURCES,
  TRANSACTION_TYPES,
  type Transaction,
  type TransactionSource,
  type TransactionType,
  type TransactionWithId,
} from '@recettle/shared';
import { db } from '../lib/firebase';
import { formatIdr, formatSourceTag, formatWibTime, getWibDateKey } from '../lib/format';
import { TransactionDetailSheet } from './TransactionDetailSheet';

interface TransactionsViewProps {
  userId: string;
  selectedMonth: string;
  onSelectMonth: (month: string) => void;
}

const INCOME_TYPES = new Set<TransactionType>(['income', 'refund']);

const SOURCE_LABELS: Record<TransactionSource, string> = {
  gmail: 'Gmail',
  ocr: 'OCR',
  manual: 'Manual',
};

function formatMonthLabel(monthKey: string): string {
  const [year, month] = monthKey.split('-').map(Number);
  if (!year || !month) return monthKey;
  const date = new Date(Date.UTC(year, month - 1, 15));
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

function formatWibGroupHeading(dateKey: string, todayKey: string): string {
  if (dateKey === todayKey) return 'Today';
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

function merchantMonogram(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'TX';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0] ?? ''}${words[1][0] ?? ''}`.toUpperCase();
}

export function TransactionsView({
  userId,
  selectedMonth,
  onSelectMonth,
}: TransactionsViewProps) {
  const [transactions, setTransactions] = useState<
    TransactionWithId<Timestamp>[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [wibTodayKey, setWibTodayKey] = useState(() => getWibDateKey(new Date()));
  const currentWibMonth = wibTodayKey.slice(0, 7);

  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | TransactionType>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | TransactionSource>(
    'all',
  );

  const [selectedTx, setSelectedTx] =
    useState<TransactionWithId<Timestamp> | null>(null);

  useEffect(() => {
    const syncDayKey = () => {
      const next = getWibDateKey(new Date());
      setWibTodayKey((prev) => (prev === next ? prev : next));
    };
    const timer = window.setInterval(syncDayKey, 60_000);
    window.addEventListener('focus', syncDayKey);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', syncDayKey);
    };
  }, []);

  useEffect(() => {
    const q = query(
      collection(db, 'users', userId, 'transactions'),
      orderBy('occurredAt', 'desc'),
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Transaction<Timestamp>),
        }));
        setTransactions(rows);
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

  const availableMonths = useMemo(() => {
    const set = new Set<string>([currentWibMonth]);
    for (const tx of transactions) {
      set.add(getWibDateKey(tx.occurredAt.toDate()).slice(0, 7));
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [transactions, currentWibMonth]);

  const monthIndex = availableMonths.indexOf(selectedMonth);

  function stepMonth(delta: number) {
    if (selectedMonth === 'all') {
      onSelectMonth(availableMonths[0] ?? currentWibMonth);
      return;
    }
    const nextIdx = monthIndex + delta;
    if (nextIdx >= 0 && nextIdx < availableMonths.length) {
      onSelectMonth(availableMonths[nextIdx]);
    }
  }

  const monthTransactions = useMemo(() => {
    if (selectedMonth === 'all') return transactions;
    return transactions.filter((tx) =>
      getWibDateKey(tx.occurredAt.toDate()).startsWith(selectedMonth),
    );
  }, [transactions, selectedMonth]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return monthTransactions.filter((tx) => {
      if (typeFilter !== 'all' && tx.transactionType !== typeFilter) return false;
      if (sourceFilter !== 'all' && tx.source !== sourceFilter) return false;
      if (q) {
        const match =
          tx.merchant.toLowerCase().includes(q) ||
          (tx.note ?? '').toLowerCase().includes(q) ||
          tx.category.toLowerCase().includes(q) ||
          (tx.referenceNo ?? '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [monthTransactions, typeFilter, sourceFilter, searchQuery]);

  const summary = useMemo(() => {
    let totalIn = 0;
    let totalOut = 0;
    for (const tx of filtered) {
      if (INCOME_TYPES.has(tx.transactionType)) {
        totalIn += tx.totalAmount;
      } else {
        totalOut += tx.totalAmount;
      }
    }
    return { count: filtered.length, totalIn, totalOut };
  }, [filtered]);

  const groupedTransactions = useMemo(() => {
    const groups: { dateKey: string; items: TransactionWithId<Timestamp>[] }[] = [];
    for (const tx of filtered) {
      const dateKey = getWibDateKey(tx.occurredAt.toDate());
      const last = groups[groups.length - 1];
      if (last && last.dateKey === dateKey) {
        last.items.push(tx);
      } else {
        groups.push({ dateKey, items: [tx] });
      }
    }
    return groups;
  }, [filtered]);

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
        minWidth: 0,
        maxWidth: '100%',
      }}
    >
      {/* Header */}
      <header className="dash-header" style={{ marginBottom: 0 }}>
        <h1
          style={{
            margin: 0,
            fontSize: '1.25rem',
            fontWeight: 600,
            letterSpacing: '-0.02em',
          }}
        >
          Transactions
        </h1>

        <div className="month-stepper" aria-label="Month picker">
          <button
            type="button"
            className="month-stepper-btn"
            aria-label="Previous month"
            disabled={
              selectedMonth === 'all' ||
              monthIndex >= availableMonths.length - 1
            }
            onClick={() => stepMonth(1)}
          >
            <ChevronLeft size={16} strokeWidth={1.75} />
          </button>
          <select
            className="month-stepper-select tabular"
            value={selectedMonth}
            onChange={(e) => onSelectMonth(e.target.value)}
            aria-label="Select month"
          >
            {availableMonths.map((m) => (
              <option key={m} value={m}>
                {formatMonthLabel(m)}
              </option>
            ))}
            <option value="all">All time</option>
          </select>
          <button
            type="button"
            className="month-stepper-btn"
            aria-label="Next month"
            disabled={selectedMonth === 'all' || monthIndex <= 0}
            onClick={() => stepMonth(-1)}
          >
            <ChevronRight size={16} strokeWidth={1.75} />
          </button>
        </div>
      </header>

      {/* Search & Filters */}
      <section
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
          minWidth: 0,
          maxWidth: '100%',
        }}
      >
        <div style={{ position: 'relative' }}>
          <Search
            size={16}
            strokeWidth={1.75}
            style={{
              position: 'absolute',
              left: '12px',
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--ink-muted)',
              pointerEvents: 'none',
            }}
          />
          <input
            className="input"
            style={{ paddingLeft: '36px' }}
            placeholder="Search merchant, note, category, or ref..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search transactions"
          />
        </div>

        <div className="chip-row" aria-label="Filter by source">
          <button
            type="button"
            className={`chip ${sourceFilter === 'all' ? 'active' : ''}`}
            onClick={() => setSourceFilter('all')}
          >
            All sources
          </button>
          {TRANSACTION_SOURCES.map((s) => (
            <button
              key={s}
              type="button"
              className={`chip ${sourceFilter === s ? 'active' : ''}`}
              onClick={() => setSourceFilter(s)}
            >
              {SOURCE_LABELS[s]}
            </button>
          ))}
        </div>

        <div className="chip-row" aria-label="Filter by type">
          <button
            type="button"
            className={`chip ${typeFilter === 'all' ? 'active' : ''}`}
            onClick={() => setTypeFilter('all')}
          >
            All types
          </button>
          {TRANSACTION_TYPES.map((t) => (
            <button
              key={t}
              type="button"
              className={`chip ${typeFilter === t ? 'active' : ''}`}
              onClick={() => setTypeFilter(t)}
            >
              {t.toUpperCase()}
            </button>
          ))}
        </div>
      </section>

      {/* Filtered Summary Strip */}
      {!loading && filtered.length > 0 && (
        <div
          className="card-tight tabular"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px',
            fontSize: '0.84rem',
            color: 'var(--ink-secondary)',
          }}
        >
          <span>
            <strong style={{ color: 'var(--ink)', fontWeight: 600 }}>
              {summary.count}
            </strong>{' '}
            {summary.count === 1 ? 'entry' : 'entries'}
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
            {summary.totalOut > 0 && (
              <span style={{ color: 'var(--ink)', fontWeight: 500 }}>
                Out {formatIdr(summary.totalOut)}
              </span>
            )}
            {summary.totalIn > 0 && (
              <span style={{ color: 'var(--accent)', fontWeight: 500 }}>
                In +{formatIdr(summary.totalIn)}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Full Date-Grouped Feed */}
      <section className="card" style={{ paddingTop: '10px', paddingBottom: '10px' }}>
        {error && (
          <div className="alert-banner alert-danger" style={{ margin: '10px 0' }}>
            {error}
          </div>
        )}

        {loading ? (
          <p style={{ color: 'var(--ink-secondary)', fontSize: '0.88rem' }}>
            Loading transactions...
          </p>
        ) : transactions.length === 0 ? (
          <p style={{ color: 'var(--ink-secondary)', fontSize: '0.88rem' }}>
            No transactions yet. Tap Scan to add your first entry.
          </p>
        ) : filtered.length === 0 ? (
          <p style={{ color: 'var(--ink-secondary)', fontSize: '0.88rem' }}>
            No transactions match your filters.
          </p>
        ) : (
          groupedTransactions.map((group) => (
            <div key={group.dateKey}>
              <div className="tx-group-header tabular">
                {formatWibGroupHeading(group.dateKey, wibTodayKey)}
              </div>
              <div className="tx-list">
                {group.items.map((tx) => {
                  const isIncome = INCOME_TYPES.has(tx.transactionType);
                  return (
                    <button
                      key={tx.id}
                      type="button"
                      className="tx-row"
                      onClick={() => setSelectedTx(tx)}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '12px',
                          minWidth: 0,
                          flex: 1,
                        }}
                      >
                        <div className="tx-avatar">
                          {merchantMonogram(tx.merchant)}
                        </div>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div
                            style={{
                              fontWeight: 500,
                              fontSize: '0.92rem',
                              color: 'var(--ink)',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {tx.merchant}
                          </div>
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '6px',
                              marginTop: '3px',
                              flexWrap: 'wrap',
                              fontSize: '0.76rem',
                              color: 'var(--ink-secondary)',
                            }}
                          >
                            <span className="tag">{formatSourceTag(tx.source, tx.sourceAccount, tx.id)}</span>
                            <span>{tx.category}</span>
                            <span className="tabular">
                              {formatWibTime(tx.occurredAt.toDate())} WIB
                            </span>
                          </div>
                          {tx.note && (
                            <div
                              style={{
                                marginTop: '3px',
                                fontSize: '0.78rem',
                                color: 'var(--ink-secondary)',
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                              }}
                            >
                              {tx.note}
                            </div>
                          )}
                        </div>
                      </div>

                      <div style={{ textAlign: 'right', flexShrink: 0 }}>
                        <div
                          className="tabular"
                          style={{
                            fontWeight: 600,
                            fontSize: '0.92rem',
                            color: isIncome ? 'var(--accent)' : 'var(--ink)',
                          }}
                        >
                          {isIncome ? '+' : ''}
                          {formatIdr(tx.totalAmount)}
                        </div>
                        {tx.fee > 0 && (
                          <div
                            className="tabular"
                            style={{
                              fontSize: '0.72rem',
                              color: 'var(--ink-secondary)',
                            }}
                          >
                            fee {formatIdr(tx.fee)}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </section>

      {selectedTx && (
        <TransactionDetailSheet
          userId={userId}
          transaction={selectedTx}
          onClose={() => setSelectedTx(null)}
        />
      )}
    </div>
  );
}
