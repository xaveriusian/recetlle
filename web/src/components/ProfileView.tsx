import { useEffect, useRef, useState } from 'react';
import { signOut, updateProfile, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDocs,
  onSnapshot,
  setDoc,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';
import { Camera, LogOut, Plus, Trash2, X } from 'lucide-react';
import { auth, db } from '../lib/firebase';
import {
  DEFAULT_QUICK_CHIPS,
  normalizeQuickChips,
  type QuickChip,
} from '../lib/quickChips';
import { BetaNotice } from './BetaNotice';
import { IdrInput } from './IdrInput';
import { LinkedEmailsSection } from './LinkedEmailsSection';

export interface UserProfilePrefs {
  displayName: string;
  avatarDataUrl: string | null;
}

interface ProfileViewProps {
  user: User;
  profilePrefs: UserProfilePrefs;
}

const APP_VERSION = '0.9-beta';

async function compressAvatarFile(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to load selected image.'));
      el.src = url;
    });

    const size = 224;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context is unavailable.');

    const minDim = Math.min(img.naturalWidth, img.naturalHeight);
    const sx = Math.max(0, Math.round((img.naturalWidth - minDim) / 2));
    const sy = Math.max(0, Math.round((img.naturalHeight - minDim) / 2));
    ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);

    return canvas.toDataURL('image/jpeg', 0.78);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function ProfileView({ user, profilePrefs }: ProfileViewProps) {
  const effectiveName =
    profilePrefs.displayName || user.displayName || user.email?.split('@')[0] || 'User';
  const effectiveAvatar = profilePrefs.avatarDataUrl || user.photoURL || null;
  const initials =
    effectiveName
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join('') || 'R';

  const [nameInput, setNameInput] = useState(effectiveName);
  const [monthlyLimit, setMonthlyLimit] = useState(0);
  const [paydayInput, setPaydayInput] = useState('');
  const [quickChips, setQuickChips] = useState<QuickChip[]>(DEFAULT_QUICK_CHIPS);
  const [newChipLabel, setNewChipLabel] = useState('');
  const [newChipAmount, setNewChipAmount] = useState('');
  const [newChipCategory, setNewChipCategory] = useState('Food & Beverage');
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [resetOpen, setResetOpen] = useState(false);
  const [resetText, setResetText] = useState('');

  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'users', user.uid, 'settings', 'budget'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          setMonthlyLimit(typeof data.monthlyLimit === 'number' ? data.monthlyLimit : 0);
          setPaydayInput(
            typeof data.paydayDate === 'number' && data.paydayDate >= 1 && data.paydayDate <= 31
              ? String(Math.round(data.paydayDate))
              : '',
          );
          setQuickChips(normalizeQuickChips(data.quickChips));
        }
      },
      () => {},
    );
    return unsub;
  }, [user.uid]);

  async function saveBudgetSettings(patch: {
    paydayDate?: number | null;
    quickChips?: QuickChip[];
  }) {
    await setDoc(
      doc(db, 'users', user.uid, 'settings', 'budget'),
      {
        monthlyLimit,
        ...patch,
        updatedAt: Timestamp.now(),
      },
      { merge: true },
    );
  }

  async function handleSavePayday() {
    setErrorMsg(null);
    setStatusMsg(null);
    const trimmed = paydayInput.trim();
    if (!trimmed) {
      setSaving(true);
      try {
        await saveBudgetSettings({ paydayDate: null });
        setStatusMsg('Payday date cleared.');
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to save payday.');
      } finally {
        setSaving(false);
      }
      return;
    }
    const day = Number(trimmed);
    if (!Number.isInteger(day) || day < 1 || day > 31) {
      setErrorMsg('Payday date must be between 1 and 31.');
      return;
    }
    setSaving(true);
    try {
      await saveBudgetSettings({ paydayDate: day });
      setStatusMsg(`Payday date set to day ${day}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save payday.');
    } finally {
      setSaving(false);
    }
  }

  async function handleAddChip() {
    setErrorMsg(null);
    setStatusMsg(null);
    const label = newChipLabel.trim();
    const amount = Number(newChipAmount.trim());
    if (!label || !Number.isSafeInteger(amount) || amount <= 0) {
      setErrorMsg('Enter a preset label and valid IDR amount.');
      return;
    }
    if (quickChips.length >= 12) {
      setErrorMsg('Maximum 12 quick chips allowed.');
      return;
    }
    const next: QuickChip[] = [
      ...quickChips,
      { label: label.slice(0, 32), amount, merchant: label.slice(0, 60), category: newChipCategory },
    ];
    setSaving(true);
    try {
      await saveBudgetSettings({ quickChips: next });
      setQuickChips(next);
      setNewChipLabel('');
      setNewChipAmount('');
      setStatusMsg('Quick chip added.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to add quick chip.');
    } finally {
      setSaving(false);
    }
  }

  async function handleRemoveChip(index: number) {
    const next = quickChips.filter((_, i) => i !== index);
    setSaving(true);
    setErrorMsg(null);
    try {
      await saveBudgetSettings({ quickChips: next });
      setQuickChips(next);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to remove quick chip.');
    } finally {
      setSaving(false);
    }
  }

  async function handleResetChips() {
    setSaving(true);
    setErrorMsg(null);
    try {
      await saveBudgetSettings({ quickChips: DEFAULT_QUICK_CHIPS });
      setQuickChips(DEFAULT_QUICK_CHIPS);
      setStatusMsg('Quick chips reset to defaults.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to reset quick chips.');
    } finally {
      setSaving(false);
    }
  }

  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true;

  async function saveProfilePrefs(nextName: string, nextAvatar: string | null) {
    await setDoc(doc(db, 'users', user.uid, 'settings', 'profile'), {
      displayName: nextName.slice(0, 100),
      avatarDataUrl: nextAvatar,
      updatedAt: Timestamp.now(),
    });
  }

  async function handleSaveName() {
    const trimmed = nameInput.trim();
    if (!trimmed) {
      setErrorMsg('Display name cannot be empty.');
      return;
    }
    setErrorMsg(null);
    setStatusMsg(null);
    setSaving(true);
    try {
      await updateProfile(user, { displayName: trimmed });
      await saveProfilePrefs(trimmed, profilePrefs.avatarDataUrl);
      setStatusMsg('Display name saved.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update name.');
    } finally {
      setSaving(false);
    }
  }

  async function handleAvatarChange(file: File) {
    if (!file.type.startsWith('image/')) {
      setErrorMsg('Please choose a PNG, JPG, or WEBP image.');
      return;
    }
    setErrorMsg(null);
    setStatusMsg(null);
    setSaving(true);
    try {
      const dataUrl = await compressAvatarFile(file);
      await saveProfilePrefs(effectiveName, dataUrl);
      setStatusMsg('Avatar updated.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update avatar.');
    } finally {
      setSaving(false);
    }
  }

  async function handleResetAllTransactions() {
    if (resetText.trim() !== 'RESET') {
      setErrorMsg('Type RESET in all caps to confirm.');
      return;
    }
    setErrorMsg(null);
    setStatusMsg(null);
    setSaving(true);
    try {
      const snap = await getDocs(collection(db, 'users', user.uid, 'transactions'));
      const docs = snap.docs;
      for (let i = 0; i < docs.length; i += 400) {
        const batch = writeBatch(db);
        for (const d of docs.slice(i, i + 400)) {
          batch.delete(d.ref);
        }
        await batch.commit();
      }
      setResetText('');
      setResetOpen(false);
      setStatusMsg(`Deleted ${docs.length} transaction(s).`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to reset transactions.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={{ display: 'grid', gap: '16px' }}>
      <div>
        <h1 style={{ margin: '0 0 4px', fontSize: '1.25rem', fontWeight: 600, letterSpacing: '-0.02em' }}>
          Profile
        </h1>
        <p style={{ margin: 0, color: 'var(--ink-secondary)', fontSize: '0.86rem' }}>
          Account, Gmail sync, plan, and app info
        </p>
      </div>

      <BetaNotice />

      {statusMsg && (
        <div
          style={{
            padding: '10px 12px',
            borderRadius: '10px',
            background: 'var(--accent-soft)',
            border: '1px solid rgba(4, 120, 87, 0.25)',
            color: 'var(--accent)',
            fontSize: '0.84rem',
            fontWeight: 500,
          }}
        >
          {statusMsg}
        </div>
      )}

      {errorMsg && <div className="alert-banner alert-danger">{errorMsg}</div>}

      {/* Account Header */}
      <section className="card" style={{ display: 'grid', gap: '14px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => avatarInputRef.current?.click()}
            disabled={saving}
            aria-label="Upload avatar photo"
            style={{
              position: 'relative',
              background: 'transparent',
              border: 'none',
              padding: 0,
              cursor: 'pointer',
            }}
          >
            {effectiveAvatar ? (
              <img src={effectiveAvatar} alt={effectiveName} className="avatar-circle" />
            ) : (
              <span className="avatar-circle">{initials}</span>
            )}
            <span
              style={{
                position: 'absolute',
                right: -2,
                bottom: -2,
                width: '22px',
                height: '22px',
                borderRadius: '999px',
                background: 'var(--surface)',
                border: '1px solid var(--border)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--ink)',
              }}
            >
              <Camera size={12} strokeWidth={1.75} />
            </span>
          </button>

          <input
            ref={avatarInputRef}
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void handleAvatarChange(file);
            }}
          />

          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontWeight: 600, fontSize: '1rem' }}>{effectiveName}</div>
            <div
              style={{
                fontSize: '0.82rem',
                color: 'var(--ink-secondary)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {user.email ?? user.uid}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '8px' }}>
          <input
            className="input"
            maxLength={100}
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            placeholder="Display name"
            aria-label="Display name"
          />
          <button
            type="button"
            className="btn btn-primary"
            disabled={saving}
            onClick={() => void handleSaveName()}
          >
            Save
          </button>
        </div>
      </section>

      {/* Payday Safe-to-Spend Settings */}
      <section className="card" style={{ display: 'grid', gap: '10px' }}>
        <div>
          <div style={{ fontWeight: 600, fontSize: '0.94rem' }}>Payday date</div>
          <div style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)', marginTop: '2px' }}>
            Used to calculate daily safe-to-spend on Home (1–31).
          </div>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <input
            className="input tabular"
            type="number"
            inputMode="numeric"
            min={1}
            max={31}
            value={paydayInput}
            onChange={(e) => setPaydayInput(e.target.value)}
            placeholder="e.g. 25"
            aria-label="Payday date (1 to 31)"
          />
          <button
            type="button"
            className="btn btn-primary"
            disabled={saving}
            onClick={() => void handleSavePayday()}
          >
            Save
          </button>
        </div>
      </section>

      {/* Warung / Cash Quick Chips Editor */}
      <section className="card" style={{ display: 'grid', gap: '12px' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
          }}
        >
          <div>
            <div style={{ fontWeight: 600, fontSize: '0.94rem' }}>Quick chips</div>
            <div style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)', marginTop: '2px' }}>
              1-tap cash presets in manual entry.
            </div>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            disabled={saving}
            onClick={() => void handleResetChips()}
          >
            Reset
          </button>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {quickChips.map((chip, idx) => (
            <span
              key={`${chip.label}-${idx}`}
              className="chip tabular"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                cursor: 'default',
              }}
            >
              <span>{chip.label}</span>
              <button
                type="button"
                onClick={() => void handleRemoveChip(idx)}
                aria-label={`Remove ${chip.label}`}
                style={{
                  border: 'none',
                  background: 'transparent',
                  padding: 0,
                  display: 'inline-flex',
                  color: 'var(--ink-muted)',
                  cursor: 'pointer',
                }}
              >
                <X size={13} strokeWidth={2} />
              </button>
            </span>
          ))}
        </div>

        <div className="form-grid">
          <input
            className="input"
            maxLength={32}
            value={newChipLabel}
            onChange={(e) => setNewChipLabel(e.target.value)}
            placeholder="Label (e.g. Es Teh 5k)"
            aria-label="New chip label"
          />
          <IdrInput
            value={newChipAmount}
            onValueChange={setNewChipAmount}
            placeholder="Amount (IDR)"
            aria-label="New chip amount"
          />
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <select
            className="select"
            value={newChipCategory}
            onChange={(e) => setNewChipCategory(e.target.value)}
            aria-label="New chip category"
          >
            <option value="Food & Beverage">Food &amp; Beverage</option>
            <option value="Transport">Transport</option>
            <option value="Shopping">Shopping</option>
            <option value="Bills">Bills</option>
            <option value="Entertainment">Entertainment</option>
          </select>
          <button
            type="button"
            className="btn"
            style={{ flexShrink: 0 }}
            disabled={saving}
            onClick={() => void handleAddChip()}
          >
            <Plus size={15} strokeWidth={1.75} />
            Add
          </button>
        </div>
      </section>

      {/* Linked Email Accounts (OAuth) */}
      <LinkedEmailsSection userId={user.uid} />

      {/* Founding Beta Plan Card */}
      <section className="card" style={{ display: 'grid', gap: '12px' }}>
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
            <div style={{ fontSize: '0.95rem', fontWeight: 600, color: 'var(--ink)' }}>
              Recettle Founding Beta
            </div>
            <div style={{ fontSize: '0.78rem', color: 'var(--ink-secondary)', marginTop: '2px' }}>
              Locked-in founding beta rate
            </div>
          </div>
          <div className="tabular" style={{ textAlign: 'right' }}>
            <div
              style={{
                fontSize: '0.76rem',
                color: 'var(--ink-muted)',
                textDecoration: 'line-through',
              }}
            >
              Rp 49.000/bln
            </div>
            <div style={{ fontSize: '1.05rem', fontWeight: 600, color: 'var(--accent)' }}>
              Rp 29.000/bln
            </div>
          </div>
        </div>

        <a
          href={`https://wa.me/6285128009510?text=Hi%20Jacob%2C%20saya%20mau%20daftar%20Recettle%20Founding%20Beta%20(Rp%2029.000%2Fbln).%20UID%3A%20${encodeURIComponent(user.uid)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="btn btn-primary"
          style={{ width: '100%', textDecoration: 'none' }}
        >
          Join Beta via WhatsApp
        </a>

        <div style={{ fontSize: '0.76rem', color: 'var(--ink-secondary)', textAlign: 'center' }}>
          Pembayaran manual via QRIS / transfer setelah konfirmasi WhatsApp.
        </div>
      </section>

      {/* Danger Zone */}
      <button
        type="button"
        className="btn btn-danger-outline"
        style={{ width: '100%' }}
        onClick={() => {
          setResetText('');
          setErrorMsg(null);
          setResetOpen(true);
        }}
      >
        <Trash2 size={16} strokeWidth={1.75} />
        Reset all transactions
      </button>

      {/* App Info */}
      <section className="card" style={{ paddingTop: '6px', paddingBottom: '6px' }}>
        <div className="list-row" style={{ cursor: 'default' }}>
          <span style={{ fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>
            Version
          </span>
          <span className="mono" style={{ fontSize: '0.84rem' }}>
            Recettle v{APP_VERSION}
          </span>
        </div>
        <div className="list-row" style={{ cursor: 'default' }}>
          <span style={{ fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>
            Mode
          </span>
          <span style={{ fontSize: '0.84rem' }}>
            {isStandalone ? 'PWA' : 'Browser'}
          </span>
        </div>
        <div className="list-row" style={{ cursor: 'default' }}>
          <span style={{ fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>
            Timezone
          </span>
          <span style={{ fontSize: '0.84rem' }}>Asia/Jakarta (WIB)</span>
        </div>
      </section>

      <button
        type="button"
        className="btn"
        style={{ width: '100%' }}
        onClick={() => void signOut(auth)}
      >
        <LogOut size={16} strokeWidth={1.75} />
        Sign out
      </button>

      {/* Reset Confirmation Modal */}
      {resetOpen && (
        <div
          className="modal-backdrop"
          onClick={() => setResetOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Reset all transactions"
        >
          <div
            className="modal-panel"
            style={{ display: 'grid', gap: '12px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 600 }}>
                Reset all transactions
              </h2>
              <button
                type="button"
                className="btn btn-sm"
                style={{ padding: '0 8px' }}
                onClick={() => setResetOpen(false)}
                aria-label="Close"
              >
                <X size={18} strokeWidth={1.75} />
              </button>
            </div>
            <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>
              This permanently deletes every transaction in your account. Type{' '}
              <strong style={{ color: 'var(--ink)' }}>RESET</strong> to confirm.
            </p>
            <input
              className="input mono"
              value={resetText}
              onChange={(e) => setResetText(e.target.value)}
              placeholder="RESET"
              aria-label="Type RESET to confirm"
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                className="btn"
                onClick={() => setResetOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger-outline"
                disabled={saving || resetText.trim() !== 'RESET'}
                onClick={() => void handleResetAllTransactions()}
              >
                {saving ? 'Deleting...' : 'Delete all'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
