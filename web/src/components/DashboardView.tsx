import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  Timestamp,
} from 'firebase/firestore';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import {
  type Transaction,
  type TransactionType,
  type TransactionWithId,
} from '@recettle/shared';
import { db } from '../lib/firebase';
import { formatIdr, formatSourceTag, formatWibDateTime, getDaysUntilPayday, getWibDateKey } from '../lib/format';
import { BetaBadge } from './BetaNotice';
import { IdrInput } from './IdrInput';
import { RecettleLogo } from './RecettleLogo';
import { TransactionDetailSheet } from './TransactionDetailSheet';

interface DashboardViewProps {
  userId: string;
  selectedMonth: string;
  onSelectMonth: (month: string) => void;
  onSeeAll: () => void;
}

const INCOME_TYPES = new Set<TransactionType>(['income', 'refund']);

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

function merchantMonogram(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'TX';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0] ?? ''}${words[1][0] ?? ''}`.toUpperCase();
}

export function DashboardView({
  userId,
  selectedMonth,
  onSelectMonth,
  onSeeAll,
}: DashboardViewProps) {
  const [transactions, setTransactions] = useState<
    TransactionWithId<Timestamp>[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [wibTodayKey, setWibTodayKey] = useState(() => getWibDateKey(new Date()));
  const currentWibMonth = wibTodayKey.slice(0, 7);

  const [selectedTx, setSelectedTx] =
    useState<TransactionWithId<Timestamp> | null>(null);

  const [monthlyLimit, setMonthlyLimit] = useState<number | null>(null);
  const [paydayDate, setPaydayDate] = useState<number | null>(null);
  const [editingBudget, setEditingBudget] = useState(false);
  const [budgetInput, setBudgetInput] = useState('');
  const [budgetSaving, setBudgetSaving] = useState(false);
  const [budgetError, setBudgetError] = useState<string | null>(null);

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

  useEffect(() => {
    const budgetRef = doc(db, 'users', userId, 'settings', 'budget');
    const unsub = onSnapshot(
      budgetRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          const val = data.monthlyLimit;
          setMonthlyLimit(typeof val === 'number' && val > 0 ? val : null);
          const pd = data.paydayDate;
          setPaydayDate(
            typeof pd === 'number' && pd >= 1 && pd <= 31 ? Math.round(pd) : null,
          );
        } else {
          setMonthlyLimit(null);
          setPaydayDate(null);
        }
      },
      () => {
        // Ignore silently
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

  const analytics = useMemo(() => {
    let todaySpend = 0;
    let monthIncome = 0;
    let monthOutcome = 0;

    const merchantTotals = new Map<string, number>();
    const categoryTotals = new Map<string, number>();

    for (const tx of monthTransactions) {
      const key = getWibDateKey(tx.occurredAt.toDate());
      if (INCOME_TYPES.has(tx.transactionType)) {
        monthIncome += tx.totalAmount;
        continue;
      }

      monthOutcome += tx.totalAmount;
      if (key === wibTodayKey) {
        todaySpend += tx.totalAmount;
      }

      const mName = tx.merchant.trim() || 'Unknown';
      merchantTotals.set(mName, (merchantTotals.get(mName) ?? 0) + tx.totalAmount);

      const cName = tx.category.trim() || 'Uncategorized';
      categoryTotals.set(cName, (categoryTotals.get(cName) ?? 0) + tx.totalAmount);
    }

    const sortedMerchants = Array.from(merchantTotals.entries()).sort(
      (a, b) => b[1] - a[1],
    );
    const sortedCategories = Array.from(categoryTotals.entries()).sort(
      (a, b) => b[1] - a[1],
    );

    const topMerchant = sortedMerchants[0]
      ? {
          name: sortedMerchants[0][0],
          amount: sortedMerchants[0][1],
          share:
            monthOutcome > 0
              ? Math.round((sortedMerchants[0][1] / monthOutcome) * 100)
              : 0,
        }
      : null;

    const topCategory = sortedCategories[0]
      ? {
          name: sortedCategories[0][0],
          amount: sortedCategories[0][1],
          share:
            monthOutcome > 0
              ? Math.round((sortedCategories[0][1] / monthOutcome) * 100)
              : 0,
        }
      : null;

    let cutbackNote: string | null = null;
    if (monthOutcome > 0) {
      if (topMerchant && topMerchant.share >= 25) {
        cutbackNote = `${topMerchant.name} is ${topMerchant.share}% of spending. Trimming 20% saves ${formatIdr(Math.round(topMerchant.amount * 0.2))}.`;
      } else if (topCategory && topCategory.share >= 35) {
        cutbackNote = `${topCategory.name} is ${topCategory.share}% of spending. Trimming 15% saves ${formatIdr(Math.round(topCategory.amount * 0.15))}.`;
      }
    }

    return {
      todaySpend,
      monthIncome,
      monthOutcome,
      netCashflow: monthIncome - monthOutcome,
      topMerchant,
      topCategory,
      cutbackNote,
    };
  }, [monthTransactions, wibTodayKey]);

  const recentTransactions = useMemo(
    () => monthTransactions.slice(0, 5),
    [monthTransactions],
  );

  async function handleSaveBudget() {
    setBudgetError(null);
    const trimmed = budgetInput.trim();
    if (!trimmed) {
      setBudgetSaving(true);
      try {
        await setDoc(
          doc(db, 'users', userId, 'settings', 'budget'),
          {
            monthlyLimit: 0,
            updatedAt: Timestamp.now(),
          },
          { merge: true },
        );
        setEditingBudget(false);
      } catch (err) {
        setBudgetError(err instanceof Error ? err.message : 'Failed to clear budget.');
      } finally {
        setBudgetSaving(false);
      }
      return;
    }

    if (!/^\d+$/.test(trimmed)) {
      setBudgetError('Enter a valid whole IDR amount.');
      return;
    }

    setBudgetSaving(true);
    try {
      await setDoc(
        doc(db, 'users', userId, 'settings', 'budget'),
        {
          monthlyLimit: Number(trimmed),
          updatedAt: Timestamp.now(),
        },
        { merge: true },
      );
      setEditingBudget(false);
    } catch (err) {
      setBudgetError(err instanceof Error ? err.message : 'Failed to save budget.');
    } finally {
      setBudgetSaving(false);
    }
  }

  const budgetPct =
    monthlyLimit && monthlyLimit > 0
      ? Math.round((analytics.monthOutcome / monthlyLimit) * 100)
      : null;

  const paydaySummary =
    monthlyLimit && monthlyLimit > 0 && paydayDate && selectedMonth === currentWibMonth
      ? (() => {
          const daysLeft = getDaysUntilPayday(new Date(), paydayDate);
          const remaining = monthlyLimit - analytics.monthOutcome;
          const perDay = remaining > 0 ? Math.floor(remaining / daysLeft) : 0;
          return { daysLeft, perDay, remaining };
        })()
      : null;

  const periodLabel =
    selectedMonth === 'all' ? 'All time' : formatMonthLabel(selectedMonth);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', minWidth: 0, maxWidth: '100%' }}>
      {/* Header */}
      <header className="dash-header" style={{ marginBottom: 0 }}>
        <div className="mobile-only-brand">
          <RecettleLogo size={26} />
          <h1 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 600, letterSpacing: '-0.02em' }}>
            Recettle
          </h1>
          <BetaBadge />
        </div>
        <h1
          className="desktop-only-title"
          style={{ margin: 0, fontSize: '1.25rem', fontWeight: 600, letterSpacing: '-0.02em' }}
        >
          Home
        </h1>

        <div className="month-stepper" aria-label="Month picker">
          <button
            type="button"
            className="month-stepper-btn"
            aria-label="Previous month"
            disabled={selectedMonth === 'all' || monthIndex >= availableMonths.length - 1}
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

      {/* Hero Cashflow Card */}
      <section className="hero-card" style={{ marginBottom: 0 }}>
        <div className="hero-label">Net cashflow · {periodLabel}</div>
        <div
          className={`hero-figure ${analytics.netCashflow >= 0 ? 'positive' : ''}`}
        >
          {analytics.netCashflow >= 0 ? '+' : '-'}
          {formatIdr(Math.abs(analytics.netCashflow))}
        </div>

        <div className="hero-metrics">
          <div className="hero-metric">
            <div className="hero-metric-label">Outcome</div>
            <div className="hero-metric-val">
              {formatIdr(analytics.monthOutcome)}
            </div>
          </div>
          <div className="hero-metric">
            <div className="hero-metric-label">Income</div>
            <div className="hero-metric-val income">
              +{formatIdr(analytics.monthIncome)}
            </div>
          </div>
          <div className="hero-metric">
            <div className="hero-metric-label">Today (WIB)</div>
            <div className="hero-metric-val">
              {formatIdr(analytics.todaySpend)}
            </div>
          </div>
        </div>

        {paydaySummary && (
          <div
            className="tabular"
            style={{
              marginTop: '14px',
              paddingTop: '12px',
              borderTop: '1px solid var(--border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              flexWrap: 'wrap',
              fontSize: '0.82rem',
              color: 'var(--ink-secondary)',
            }}
          >
            <span>
              {paydaySummary.daysLeft}{' '}
              {paydaySummary.daysLeft === 1 ? 'day' : 'days'} to payday
            </span>
            <span style={{ color: 'var(--ink)', fontWeight: 500 }}>
              {formatIdr(paydaySummary.perDay)}/day safe-to-spend
            </span>
          </div>
        )}
      </section>

      {/* Monthly Budget Bar */}
      <section className="card-tight" style={{ display: 'grid', gap: '10px' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
          }}
        >
          <span style={{ fontSize: '0.86rem', fontWeight: 500 }}>
            Monthly budget
          </span>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              setBudgetInput(monthlyLimit ? String(monthlyLimit) : '');
              setBudgetError(null);
              setEditingBudget((v) => !v);
            }}
          >
            {editingBudget ? 'Cancel' : monthlyLimit ? 'Edit' : 'Set limit'}
          </button>
        </div>

        {editingBudget ? (
          <div style={{ display: 'grid', gap: '8px' }}>
            <div style={{ display: 'flex', gap: '8px' }}>
              <IdrInput
                placeholder="e.g. 10.000.000"
                value={budgetInput}
                onValueChange={setBudgetInput}
                aria-label="Monthly budget limit in IDR"
              />
              <button
                type="button"
                className="btn btn-primary"
                disabled={budgetSaving}
                onClick={() => void handleSaveBudget()}
              >
                {budgetSaving ? 'Saving...' : 'Save'}
              </button>
            </div>
            {budgetError && (
              <div style={{ color: 'var(--rose-ink)', fontSize: '0.8rem' }}>
                {budgetError}
              </div>
            )}
          </div>
        ) : monthlyLimit && budgetPct !== null ? (
          <>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: '0.82rem',
                color: 'var(--ink-secondary)',
              }}
            >
              <span className="tabular">
                {formatIdr(analytics.monthOutcome)} / {formatIdr(monthlyLimit)}
              </span>
              <span className="tabular" style={{ fontWeight: 500, color: 'var(--ink)' }}>
                {budgetPct}%
              </span>
            </div>
            <div className="progress-track">
              <div
                className={`progress-fill ${
                  budgetPct >= 100
                    ? 'danger'
                    : budgetPct >= 80
                      ? 'warning'
                      : ''
                }`}
                style={{ width: `${Math.min(100, budgetPct)}%` }}
              />
            </div>
            {budgetPct >= 100 ? (
              <div className="alert-banner alert-danger">
                <AlertTriangle size={15} strokeWidth={1.75} style={{ flexShrink: 0 }} />
                <span>Over budget ({budgetPct}% of monthly limit).</span>
              </div>
            ) : budgetPct >= 80 ? (
              <div className="alert-banner alert-warning">
                <AlertTriangle size={15} strokeWidth={1.75} style={{ flexShrink: 0 }} />
                <span>Approaching limit ({budgetPct}% of monthly budget).</span>
              </div>
            ) : null}
          </>
        ) : (
          <div style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>
            No monthly limit set.
          </div>
        )}
      </section>

      {/* Top Spending & Cutback Insights */}
      {analytics.topMerchant && (
        <section
          className="card-tight"
          style={{ display: 'grid', gap: '6px', fontSize: '0.84rem' }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              gap: '12px',
              flexWrap: 'wrap',
            }}
          >
            <div>
              <span style={{ color: 'var(--ink-secondary)' }}>Top merchant: </span>
              <span style={{ fontWeight: 500 }}>{analytics.topMerchant.name}</span>
            </div>
            <span className="tabular" style={{ color: 'var(--ink-secondary)' }}>
              {formatIdr(analytics.topMerchant.amount)} ({analytics.topMerchant.share}%)
            </span>
          </div>

          {analytics.topCategory && (
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                gap: '12px',
                flexWrap: 'wrap',
              }}
            >
              <div>
                <span style={{ color: 'var(--ink-secondary)' }}>Top category: </span>
                <span style={{ fontWeight: 500 }}>{analytics.topCategory.name}</span>
              </div>
              <span className="tabular" style={{ color: 'var(--ink-secondary)' }}>
                {formatIdr(analytics.topCategory.amount)} ({analytics.topCategory.share}%)
              </span>
            </div>
          )}

          {analytics.cutbackNote && (
            <div
              style={{
                marginTop: '4px',
                paddingTop: '8px',
                borderTop: '1px solid var(--border)',
                color: 'var(--ink-secondary)',
                fontSize: '0.81rem',
              }}
            >
              {analytics.cutbackNote}
            </div>
          )}
        </section>
      )}

      {/* Recent Transactions (Latest 5) */}
      <section className="card" style={{ paddingTop: '14px', paddingBottom: '10px' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            marginBottom: '4px',
          }}
        >
          <span style={{ fontSize: '0.92rem', fontWeight: 600, color: 'var(--ink)' }}>
            Recent transactions
          </span>
          <button
            type="button"
            onClick={onSeeAll}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--accent)',
              fontSize: '0.84rem',
              fontWeight: 500,
              minHeight: '44px',
              padding: '0 4px',
              cursor: 'pointer',
            }}
          >
            See all
          </button>
        </div>

        {error && (
          <div className="alert-banner alert-danger" style={{ margin: '10px 0' }}>
            {error}
          </div>
        )}

        {loading ? (
          <p style={{ color: 'var(--ink-secondary)', fontSize: '0.88rem' }}>
            Loading transactions...
          </p>
        ) : recentTransactions.length === 0 ? (
          <p style={{ color: 'var(--ink-secondary)', fontSize: '0.88rem' }}>
            No transactions in {periodLabel.toLowerCase()}.
          </p>
        ) : (
          <div className="tx-list">
            {recentTransactions.map((tx) => {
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
                          {formatWibDateTime(tx.occurredAt.toDate())} WIB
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
