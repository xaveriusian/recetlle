import { useEffect, useState, type CSSProperties } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import {
  Home,
  List,
  LogOut,
  Plus,
  ScanLine,
  User as UserIcon,
} from 'lucide-react';
import { auth, db } from './lib/firebase';
import { getWibDateKey } from './lib/format';
import { AuthScreen } from './components/AuthScreen';
import { BetaBadge } from './components/BetaNotice';
import { DashboardView } from './components/DashboardView';
import { EntryActionSheet } from './components/EntryActionSheet';
import { ManualEntryModal } from './components/ManualEntryModal';
import { ProfileView, type UserProfilePrefs } from './components/ProfileView';
import { RecettleLogo } from './components/RecettleLogo';
import { ScanReceiptView } from './components/ScanReceiptView';
import { TransactionsView } from './components/TransactionsView';

type Tab = 'dashboard' | 'transactions' | 'scan' | 'profile';

const TAB_TO_INDEX: Record<Tab, number> = {
  dashboard: 0,
  transactions: 1,
  scan: 2,
  profile: 3,
};

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [tab, setTab] = useState<Tab>('dashboard');
  const [selectedMonth, setSelectedMonth] = useState<string>(() =>
    getWibDateKey(new Date()).slice(0, 7),
  );
  const [entrySheetOpen, setEntrySheetOpen] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [profilePrefs, setProfilePrefs] = useState<UserProfilePrefs>({
    displayName: '',
    avatarDataUrl: null,
  });

  useEffect(() => {
    return onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
  }, []);

  useEffect(() => {
    if (!user) {
      setProfilePrefs({ displayName: '', avatarDataUrl: null });
      return;
    }

    const unsub = onSnapshot(
      doc(db, 'users', user.uid, 'settings', 'profile'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          setProfilePrefs({
            displayName:
              typeof data.displayName === 'string' ? data.displayName : '',
            avatarDataUrl:
              typeof data.avatarDataUrl === 'string' ? data.avatarDataUrl : null,
          });
        } else {
          setProfilePrefs({ displayName: '', avatarDataUrl: null });
        }
      },
      () => {
        // Ignore silently
      },
    );

    return unsub;
  }, [user]);

  if (!authReady) {
    return (
      <div
        style={{
          minHeight: '100dvh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '12px',
          background: 'var(--bg)',
          color: 'var(--ink-secondary)',
        }}
      >
        <RecettleLogo size={36} />
        <span style={{ fontSize: '0.9rem', fontWeight: 500, color: 'var(--ink)' }}>
          Recettle
        </span>
      </div>
    );
  }

  if (!user) {
    return <AuthScreen />;
  }

  const effectiveName =
    profilePrefs.displayName || user.displayName || user.email || user.uid;
  const effectiveAvatar = profilePrefs.avatarDataUrl || user.photoURL || null;

  const activeNavIndex = TAB_TO_INDEX[tab];
  const ActiveIcon =
    tab === 'dashboard'
      ? Home
      : tab === 'transactions'
        ? List
        : tab === 'scan'
          ? ScanLine
          : UserIcon;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div>
          <div className="brand-row">
            <RecettleLogo size={28} />
            <span>Recettle</span>
            <BetaBadge />
          </div>
          <nav className="nav-list" aria-label="Main navigation">
            <button
              type="button"
              className={`nav-btn ${tab === 'dashboard' ? 'active' : ''}`}
              onClick={() => setTab('dashboard')}
            >
              <Home size={18} strokeWidth={1.75} />
              <span>Home</span>
            </button>
            <button
              type="button"
              className={`nav-btn ${tab === 'transactions' ? 'active' : ''}`}
              onClick={() => setTab('transactions')}
            >
              <List size={18} strokeWidth={1.75} />
              <span>Transactions</span>
            </button>
            <button
              type="button"
              className={`nav-btn ${tab === 'scan' ? 'active' : ''}`}
              onClick={() => setTab('scan')}
            >
              <ScanLine size={18} strokeWidth={1.75} />
              <span>Scan receipt</span>
            </button>
            <button
              type="button"
              className={`nav-btn ${tab === 'profile' ? 'active' : ''}`}
              onClick={() => setTab('profile')}
            >
              <UserIcon size={18} strokeWidth={1.75} />
              <span>Profile</span>
            </button>

            <button
              type="button"
              className="btn btn-primary"
              style={{ marginTop: '12px', width: '100%' }}
              onClick={() => setQuickAddOpen(true)}
            >
              <Plus size={16} strokeWidth={2} />
              Add entry
            </button>
          </nav>
        </div>

        <div
          style={{
            borderTop: '1px solid var(--border)',
            paddingTop: '14px',
            display: 'grid',
            gap: '8px',
          }}
        >
          <button
            type="button"
            onClick={() => setTab('profile')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              background: 'transparent',
              border: 'none',
              padding: '4px 2px',
              cursor: 'pointer',
              textAlign: 'left',
              minWidth: 0,
            }}
            title={effectiveName}
          >
            {effectiveAvatar ? (
              <img
                src={effectiveAvatar}
                alt={effectiveName}
                className="avatar-circle"
                style={{ width: '32px', height: '32px' }}
              />
            ) : (
              <span
                className="avatar-circle"
                style={{ width: '32px', height: '32px', fontSize: '0.78rem' }}
              >
                {effectiveName.slice(0, 1).toUpperCase()}
              </span>
            )}
            <span
              style={{
                fontSize: '0.84rem',
                color: 'var(--ink)',
                fontWeight: 500,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {effectiveName}
            </span>
          </button>

          <button
            type="button"
            className="btn btn-sm"
            style={{ width: '100%', justifyContent: 'flex-start' }}
            onClick={() => void signOut(auth)}
          >
            <LogOut size={15} strokeWidth={1.75} />
            Sign out
          </button>
        </div>
      </aside>

      <main className="main-content">
        {tab === 'dashboard' && (
          <DashboardView
            userId={user.uid}
            selectedMonth={selectedMonth}
            onSelectMonth={setSelectedMonth}
            onSeeAll={() => setTab('transactions')}
          />
        )}
        {tab === 'transactions' && (
          <TransactionsView
            userId={user.uid}
            selectedMonth={selectedMonth}
            onSelectMonth={setSelectedMonth}
          />
        )}
        {tab === 'scan' && <ScanReceiptView userId={user.uid} />}
        {tab === 'profile' && (
          <ProfileView user={user} profilePrefs={profilePrefs} />
        )}
      </main>

      {/* Curved-Notch Full-Width Mobile Bottom Navigation Bar */}
      <nav
        className="curved-nav"
        aria-label="Mobile navigation"
        style={{ '--active-idx': activeNavIndex } as CSSProperties}
      >
        <div className="curved-nav-bg" aria-hidden="true">
          <div className="curved-nav-track">
            <div className="curved-nav-strip">
              <div className="curved-nav-wing" />
              <svg
                className="curved-nav-notch-svg"
                viewBox="0 0 112 40"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                {/* White cradle fill — matches circle (d=52, center=(56,8)) with ~5px gap */}
                <path
                  d="M0 0.5 C16 0.5 21 39 56 39 C91 39 96 0.5 112 0.5 L112 40 L0 40 Z"
                  fill="#FFFFFF"
                />
                {/* Crisp hairline stroke along the top edge & concave shoulders only */}
                <path
                  d="M0 0.5 C16 0.5 21 39 56 39 C91 39 96 0.5 112 0.5"
                  stroke="#E4E4E7"
                  strokeWidth="1"
                />
              </svg>
              <div className="curved-nav-wing" />
            </div>
          </div>
          <div className="curved-nav-filler" />
        </div>

        <div className="curved-nav-pill-bounds" aria-hidden="true">
          <div className="curved-nav-pill-track">
            <div className="curved-nav-circle">
              <ActiveIcon size={22} strokeWidth={1.75} />
            </div>
          </div>
        </div>

        <div className="curved-nav-buttons">
          <button
            type="button"
            className={`curved-nav-btn ${activeNavIndex === 0 ? 'is-active' : ''}`}
            aria-label="Home"
            onClick={() => {
              setEntrySheetOpen(false);
              setQuickAddOpen(false);
              setTab('dashboard');
            }}
          >
            <Home size={22} strokeWidth={1.75} />
          </button>

          <button
            type="button"
            className={`curved-nav-btn ${activeNavIndex === 1 ? 'is-active' : ''}`}
            aria-label="Transactions"
            onClick={() => {
              setEntrySheetOpen(false);
              setQuickAddOpen(false);
              setTab('transactions');
            }}
          >
            <List size={22} strokeWidth={1.75} />
          </button>

          <button
            type="button"
            className={`curved-nav-btn ${activeNavIndex === 2 ? 'is-active' : ''}`}
            aria-label="Scan"
            onClick={() => {
              setQuickAddOpen(false);
              setEntrySheetOpen(true);
            }}
          >
            <ScanLine size={22} strokeWidth={1.75} />
          </button>

          <button
            type="button"
            className={`curved-nav-btn ${activeNavIndex === 3 ? 'is-active' : ''}`}
            aria-label="Profile"
            onClick={() => {
              setEntrySheetOpen(false);
              setQuickAddOpen(false);
              setTab('profile');
            }}
          >
            <UserIcon size={22} strokeWidth={1.75} />
          </button>
        </div>
      </nav>

      {entrySheetOpen && (
        <EntryActionSheet
          onClose={() => setEntrySheetOpen(false)}
          onScanReceipt={() => {
            setEntrySheetOpen(false);
            setTab('scan');
          }}
          onAddManually={() => {
            setEntrySheetOpen(false);
            setQuickAddOpen(true);
          }}
        />
      )}

      {quickAddOpen && (
        <ManualEntryModal
          userId={user.uid}
          onClose={() => setQuickAddOpen(false)}
          onOpenScanner={() => {
            setQuickAddOpen(false);
            setTab('scan');
          }}
        />
      )}
    </div>
  );
}
