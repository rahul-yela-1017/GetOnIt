import { useEffect } from 'react';
import {
  AlertCircle,
  Cloud,
  Download,
  HardDrive,
  LogIn,
  LogOut,
  RefreshCw,
  RotateCcw,
  X,
} from 'lucide-react';
import type { AuthUserSummary, SyncMode } from '../types/domain';
import { getFirebaseEnvConfig, isFirebaseConfigured } from '../services/firebaseConfig';

interface CloudAccountModalProps {
  isOpen: boolean;
  syncMode: SyncMode;
  syncError: string | null;
  authError: string | null;
  user: AuthUserSummary;
  onClose: () => void;
  onSignInWithGoogle: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onSwitchToLocalDemo: () => void;
  onRetrySync: () => void;
  onRequestResetDemo: () => void;
}

export function CloudAccountModal({
  isOpen,
  syncMode,
  syncError,
  authError,
  user,
  onClose,
  onSignInWithGoogle,
  onSignOut,
  onSwitchToLocalDemo,
  onRetrySync,
  onRequestResetDemo,
}: CloudAccountModalProps) {
  const firebaseReady = isFirebaseConfigured();
  const firebaseProjectId = getFirebaseEnvConfig().projectId;

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cloud-account-title"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-[#E2E8F0] bg-white p-6 shadow-lg">
        <div className="flex items-center justify-between gap-4">
          <h2 id="cloud-account-title" className="text-lg font-bold text-[#0F172A]">
            Sync &amp; Account Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sync and account dialog"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Status Banner */}
        <div className="mt-4 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4">
          <div className="flex items-center gap-2.5">
            {syncMode === 'cloud_synced' ? (
              <Cloud className="h-5 w-5 text-[#16A34A]" aria-hidden="true" />
            ) : syncMode === 'cloud_error' ? (
              <AlertCircle className="h-5 w-5 text-[#DC2626]" aria-hidden="true" />
            ) : (
              <HardDrive className="h-5 w-5 text-slate-600" aria-hidden="true" />
            )}
            <div>
              <p className="text-sm font-bold text-[#0F172A]">
                {syncMode === 'cloud_synced'
                  ? 'Cloud Synced (Firestore)'
                  : syncMode === 'cloud_error'
                    ? 'Cloud Sync Error'
                    : syncMode === 'cloud_syncing'
                      ? 'Syncing with Cloud Firestore...'
                      : 'Local Demo Mode (Browser Storage)'}
              </p>
              <p className="text-xs text-slate-600">
                {syncMode === 'cloud_synced'
                  ? `Signed in as ${user.displayName ?? user.email ?? 'Google User'}`
                  : syncMode === 'cloud_error'
                    ? syncError ?? 'Could not sync with Firestore.'
                    : 'All projects, roster members, and tasks are stored locally in your browser.'}
              </p>
            </div>
          </div>

          {syncMode === 'cloud_error' && (
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onRetrySync}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 text-xs font-semibold text-white hover:bg-blue-700"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Retry Cloud Sync</span>
              </button>
              <button
                type="button"
                onClick={onSwitchToLocalDemo}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                <span>Work Offline in Local Demo Mode</span>
              </button>
            </div>
          )}
        </div>

        {/* Auth Actions */}
        <div className="mt-4 space-y-3">
          {authError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-[#DC2626]"
            >
              <p className="font-semibold">{authError}</p>
              {authError.toLowerCase().includes('unauthorized-domain') && (
                <p className="mt-1 text-red-700">
                  Add this host under Firebase Console &rarr; Authentication &rarr; Settings &rarr; Authorized domains.
                </p>
              )}
            </div>
          )}

          {firebaseReady ? (
            user.isDemoGuest ? (
              <div className="space-y-2.5">
                <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 text-xs text-slate-700">
                  Connected to Firebase project{' '}
                  <code className="font-mono font-semibold text-[#0F172A]">
                    {firebaseProjectId}
                  </code>
                  . Sign in with Google to enable Cloud Firestore persistence.
                </div>
                <button
                  type="button"
                  onClick={onSignInWithGoogle}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-white hover:bg-blue-700"
                >
                  <LogIn className="h-4 w-4" aria-hidden="true" />
                  <span>Sign in with Google for Cloud Sync</span>
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#E2E8F0] bg-white px-4 text-sm font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  <span>Sign Out (Switch to Local Demo)</span>
                </button>
              </div>
            )
          ) : (
            <div className="rounded-lg border border-[#E2E8F0] bg-white p-4 text-xs leading-relaxed text-slate-600 space-y-2">
              <p className="font-semibold text-[#0F172A]">
                Firebase Cloud Configuration Not Detected
              </p>
              <p>
                GetOnIt automatically runs in <strong>Local Demo Mode</strong> when{' '}
                <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px]">
                  VITE_FIREBASE_*
                </code>{' '}
                environment variables are unset.
              </p>
              <p>
                To enable Google Sign-In, Firestore persistence, and Firebase Cloud Functions:
              </p>
              <ol className="list-decimal space-y-1 pl-4">
                <li>
                  Copy <code className="font-mono">.env.example</code> to{' '}
                  <code className="font-mono">.env</code> and fill in your Firebase Web SDK keys.
                </li>
                <li>
                  Enable <strong>Google Sign-In</strong> in Firebase Authentication and create a{' '}
                  <strong>Cloud Firestore</strong> database.
                </li>
                <li>
                  Deploy <code className="font-mono">firestore.rules</code> and set your Gemini secret:{' '}
                  <code className="font-mono">firebase functions:secrets:set GEMINI_API_KEY</code>.
                </li>
              </ol>
              <p className="text-slate-500">See <code className="font-mono">SETUP.md</code> for full instructions.</p>
            </div>
          )}

          {syncMode === 'local_demo' && (
            <div className="flex items-center justify-between rounded-lg border border-[#E2E8F0] bg-white px-4 py-3">
              <div>
                <p className="text-xs font-semibold text-[#0F172A]">Reset Local Demo Data</p>
                <p className="text-[11px] text-slate-500">
                  Restore the sample &ldquo;Hack Day 2026 — Sprint 1&rdquo; workspace.
                </p>
              </div>
              <button
                type="button"
                onClick={onRequestResetDemo}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-xs font-semibold text-[#0F172A] hover:bg-slate-100"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reset Demo</span>
              </button>
            </div>
          )}

          <div className="flex items-center justify-between gap-3 rounded-lg border border-[#E2E8F0] bg-white px-4 py-3">
            <div>
              <p className="text-xs font-semibold text-[#0F172A]">Run Locally on Your Laptop</p>
              <p className="text-[11px] text-slate-500">
                Download the complete source archive, then run{' '}
                <code className="font-mono">npm install &amp;&amp; npm run dev</code>.
              </p>
            </div>
            <a
              href="/api/download-project"
              download="getonit-project.zip"
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-xs font-semibold text-[#0F172A] hover:bg-slate-100"
            >
              <Download className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
              <span>Download .zip</span>
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
