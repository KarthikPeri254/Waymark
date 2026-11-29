import { useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Download,
  HardDrive,
  Lock,
  LogOut,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  formatBytes,
  type JournalEntry,
  type JourneyPlace,
  type UserProfile,
} from '../../types/journal';
import { updateUserProfileSettings } from '../../services/journalService';
import { purgeOwnerVault } from '../../services/videoVault';

interface PrivacyViewProps {
  user: User;
  profile: UserProfile | null;
  entries: JournalEntry[];
  places: JourneyPlace[];
  vaultClipCount: number;
  vaultBytes: number;
  onLockNow: () => void;
  onSignOut: () => Promise<void>;
  onVaultPurged: () => void;
}

export function PrivacyView({
  user,
  profile,
  entries,
  places,
  vaultClipCount,
  vaultBytes,
  onLockNow,
  onSignOut,
  onVaultPurged,
}: PrivacyViewProps) {
  const [confirmPurge, setConfirmPurge] = useState(false);
  const [purging, setPurging] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [togglingLock, setTogglingLock] = useState(false);

  const handleToggleAutoLock = async () => {
    setTogglingLock(true);
    try {
      await updateUserProfileSettings(user.uid, {
        vaultLockEnabled: !profile?.vaultLockEnabled,
      });
      setNotice(
        !profile?.vaultLockEnabled
          ? 'Privacy curtain preference enabled.'
          : 'Privacy curtain preference disabled.'
      );
    } finally {
      setTogglingLock(false);
    }
  };

  const handleExportBackup = () => {
    const backup = {
      exportedAt: new Date().toISOString(),
      ownerEmail: user.email,
      dailyGoalLabel: profile?.dailyGoalLabel || '',
      weeklyTargetDays: profile?.weeklyTargetDays || 5,
      entries: entries.map(({ thumbnailDataUrl: _thumb, ...rest }) => rest),
      places,
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `waymark_backup_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 2500);
    setNotice('Personal journal backup exported as JSON.');
  };

  const handlePurgeLocalVideos = async () => {
    setPurging(true);
    try {
      const removed = await purgeOwnerVault(user.uid);
      setConfirmPurge(false);
      onVaultPurged();
      setNotice(
        `Cleared ${removed} local video ${removed === 1 ? 'file' : 'files'} from this browser. Your synced reflections remain safe.`
      );
    } finally {
      setPurging(false);
    }
  };

  return (
    <div className="space-y-8 max-w-4xl">
      <div className="space-y-2">
        <p className="text-xs text-[#5E5E5A]">Vault safeguards · Data ownership</p>
        <h1 className="text-3xl sm:text-4xl font-normal tracking-tight text-[#141413]">
          Privacy & Security
        </h1>
        <p className="text-sm sm:text-base text-[#5E5E5A] leading-relaxed">
          Your journal is designed strictly for an audience of one. Review your account isolation,
          local device storage, and privacy controls below.
        </p>
      </div>

      {notice && (
        <div className="px-4 py-3 rounded-xl bg-white border border-[#E6E6E2] text-sm text-[#141413]">
          {notice}
        </div>
      )}

      {/* Security Architecture Summary */}
      <section className="bg-white border border-[#E6E6E2] rounded-2xl p-6 space-y-5">
        <div className="flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-[#F9F9F8] border border-[#E6E6E2] flex items-center justify-center text-[#141413] shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h2 className="text-xl font-medium text-[#141413]">Owner-Locked Account</h2>
            <p className="text-sm text-[#5E5E5A]">
              Signed in as <span className="text-[#141413] font-medium">{user.email}</span>
              {user.emailVerified ? ' · Verified Google identity' : ''}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-4 border-t border-[#E6E6E2] text-sm">
          <div className="space-y-1">
            <p className="font-medium text-[#141413]">Strict UID Isolation</p>
            <p className="text-xs text-[#5E5E5A] leading-relaxed">
              Firestore rules enforce verified Google Auth and block every read, list, or write
              from any account other than your own UID.
            </p>
          </div>
          <div className="space-y-1">
            <p className="font-medium text-[#141413]">Local-Only Raw Video</p>
            <p className="text-xs text-[#5E5E5A] leading-relaxed">
              Your raw phone clips are stored inside this device’s IndexedDB vault scoped to your
              UID and are never uploaded to public links.
            </p>
          </div>
          <div className="space-y-1">
            <p className="font-medium text-[#141413]">Schema & Input Guards</p>
            <p className="text-xs text-[#5E5E5A] leading-relaxed">
              Every field, timestamp, array size, and update action is strictly validated on the
              database server to reject tampered payloads.
            </p>
          </div>
        </div>
      </section>

      {/* Local Video Storage & Backup */}
      <section className="bg-white border border-[#E6E6E2] rounded-2xl p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-[#F9F9F8] border border-[#E6E6E2] flex items-center justify-center text-[#141413] shrink-0">
              <HardDrive className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-xl font-medium text-[#141413]">This Device’s Video Vault</h2>
              <p className="text-xs text-[#5E5E5A] mt-0.5 font-mono tabular-nums">
                {vaultClipCount} {vaultClipCount === 1 ? 'clip' : 'clips'} stored locally ·{' '}
                {formatBytes(vaultBytes)} used
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleExportBackup}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[#D6D6D0] bg-white text-sm font-medium text-[#141413] hover:bg-[#F9F9F8] transition-colors whitespace-nowrap cursor-pointer min-h-[44px]"
          >
            <Download className="w-4 h-4" />
            Export Notes Backup (.json)
          </button>
        </div>

        <div className="pt-5 border-t border-[#E6E6E2] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-0.5">
            <p className="text-sm font-medium text-[#141413]">Clear local browser video cache</p>
            <p className="text-xs text-[#5E5E5A]">
              Useful if you are using a shared computer. Removes raw video blobs from this browser
              without deleting your synced reflections.
            </p>
          </div>

          {!confirmPurge ? (
            <button
              type="button"
              disabled={vaultClipCount === 0}
              onClick={() => setConfirmPurge(true)}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[#E6E6E2] text-xs font-medium text-[#D9381E] hover:bg-[#D9381E]/5 disabled:opacity-40 transition-colors whitespace-nowrap cursor-pointer min-h-[44px]"
            >
              <Trash2 className="w-4 h-4" />
              Clear Local Videos
            </button>
          ) : (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setConfirmPurge(false)}
                className="px-3.5 py-2 rounded-lg text-xs text-[#5E5E5A] hover:text-[#141413] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={purging}
                onClick={() => void handlePurgeLocalVideos()}
                className="px-4 py-2 rounded-lg bg-[#D9381E] text-white text-xs font-semibold cursor-pointer"
              >
                {purging ? 'Clearing...' : 'Confirm Clear'}
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Session & Privacy Curtain Controls */}
      <section className="bg-white border border-[#E6E6E2] rounded-2xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-0.5">
            <h2 className="text-xl font-medium text-[#141413]">Privacy Curtain</h2>
            <p className="text-xs text-[#5E5E5A]">
              Instantly hide your journal screen when someone walks by, or enable curtain-on-return
              when switching tabs.
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              disabled={togglingLock}
              onClick={() => void handleToggleAutoLock()}
              className={`px-4 py-2.5 rounded-xl text-xs font-medium border transition-colors whitespace-nowrap cursor-pointer min-h-[44px] ${
                profile?.vaultLockEnabled
                  ? 'bg-[#141413] text-white border-[#141413]'
                  : 'bg-white text-[#141413] border-[#D6D6D0] hover:bg-[#F9F9F8]'
              }`}
            >
              {profile?.vaultLockEnabled ? 'Auto-Lock On Tab Hide: On' : 'Auto-Lock On Tab Hide: Off'}
            </button>

            <button
              type="button"
              onClick={onLockNow}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#141413] text-white text-xs font-medium hover:bg-[#2B2B29] transition-colors whitespace-nowrap cursor-pointer min-h-[44px]"
            >
              <Lock className="w-3.5 h-3.5" />
              Lock Screen
            </button>
          </div>
        </div>

        <div className="pt-5 border-t border-[#E6E6E2] flex items-center justify-between gap-4">
          <p className="text-xs text-[#5E5E5A]">
            End your authenticated session on this device.
          </p>
          <button
            type="button"
            onClick={() => void onSignOut()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#D6D6D0] bg-white text-xs font-medium text-[#141413] hover:bg-[#F9F9F8] transition-colors whitespace-nowrap cursor-pointer min-h-[44px]"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </section>
    </div>
  );
}
