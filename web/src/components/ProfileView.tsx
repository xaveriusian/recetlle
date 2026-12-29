import { useRef, useState } from 'react';
import { signOut, updateProfile, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDocs,
  setDoc,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';
import { Camera, LogOut, Trash2, X } from 'lucide-react';
import { auth, db } from '../lib/firebase';
import { IntegrationsView } from './IntegrationsView';

export interface UserProfilePrefs {
  displayName: string;
  avatarDataUrl: string | null;
}

interface ProfileViewProps {
  user: User;
  profilePrefs: UserProfilePrefs;
}

const APP_VERSION = '1.2.0';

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
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [resetOpen, setResetOpen] = useState(false);
  const [resetText, setResetText] = useState('');

  const avatarInputRef = useRef<HTMLInputElement | null>(null);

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

      {/* Embedded BCA Gmail Auto-Sync */}
      <IntegrationsView userId={user.uid} />

      {/* Plan */}
      <section className="card" style={{ paddingTop: '6px', paddingBottom: '6px' }}>
        <div className="list-row" style={{ cursor: 'default' }}>
          <span style={{ fontSize: '0.9rem', fontWeight: 500 }}>Starter</span>
          <span style={{ fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>Free</span>
        </div>
        <div className="list-row" style={{ cursor: 'default' }}>
          <span style={{ fontSize: '0.9rem', color: 'var(--ink-secondary)' }}>
            Recettle Pro
          </span>
          <span style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>
            Coming soon
          </span>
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
            v{APP_VERSION}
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
