import React, { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Lock, Unlock } from 'lucide-react';
import { useAppStore } from '../stores/useAppStore';
import { useTranslation } from '../lib/i18n';

/**
 * Full-screen privacy cover triggered by Ctrl+Shift+B or the sidebar overflow menu.
 * Native WebContentsViews are hidden while this overlay is active.
 */
export function PrivacyBlurCover(): React.ReactElement {
  const t = useTranslation();
  const togglePrivacyBlur = useAppStore((s) => s.togglePrivacyBlur);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-950/90
        text-center text-white backdrop-blur-xl"
      role="dialog"
      aria-modal="true"
      aria-label={t("Privacy mode is on")}
      data-testid="overlay-privacy-blur"
    >
      <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-violet-600/25 text-violet-300">
        <EyeOff className="h-8 w-8" />
      </div>
      <h1 className="text-lg font-semibold">{t("Screen blur is on")}</h1>
      <p className="mt-1 text-xs text-slate-400">
        {t("All chat panes are hidden. Press Ctrl+Shift+B or the button below to continue.")}
      </p>
      <button
        type="button"
        onClick={togglePrivacyBlur}
        data-testid="btn-resume-privacy"
        className="mt-5 inline-flex items-center gap-2 rounded-xl bg-violet-600 px-5 py-2.5
          text-xs font-semibold text-white shadow-lg transition hover:bg-violet-500"
      >
        <Eye className="h-4 w-4" />
        <span>{t("Show chats")}</span>
      </button>
    </div>
  );
}

/**
 * Full-screen App Lock PIN screen preventing unauthorized access to chat windows.
 */
export function AppLockScreen(): React.ReactElement {
  const t = useTranslation();
  const unlockApp = useAppStore((s) => s.unlockApp);
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const pinInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    pinInputRef.current?.focus();
  }, []);

  const handleUnlock = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    const ok = await unlockApp(pin);
    if (!ok) {
      setError(t("Incorrect PIN. Please try again."));
      setPin('');
    } else {
      setError(null);
      setPin('');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-950/95
        p-4 text-white backdrop-blur-xl"
      role="dialog"
      aria-modal="true"
      aria-label={t("OneChatApp is locked")}
      data-testid="overlay-app-lock"
    >
      <div className="w-full max-w-xs rounded-2xl border border-slate-800 bg-slate-900 p-6 text-center shadow-2xl">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-600/20 text-blue-400">
          <Lock className="h-6 w-6" />
        </div>
        <h1 className="text-base font-semibold">{t("OneChatApp is locked")}</h1>
        <p className="mt-1 text-xs text-slate-400">{t("Enter your PIN to continue.")}</p>

        <form onSubmit={(event) => handleUnlock(event)} className="mt-4 space-y-3">
          <input
            ref={pinInputRef}
            type="password"
            value={pin}
            onChange={(event) => {
              setPin(event.target.value);
              setError(null);
            }}
            placeholder={t("Enter PIN")}
            aria-label={t("Unlock PIN")}
            data-testid="input-unlock-pin"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5
              text-center text-sm tracking-widest text-white focus:border-blue-500
              focus:outline-none"
          />

          {error && (
            <p className="text-xs text-rose-400" data-testid="unlock-error">
              {error}
            </p>
          )}

          <button
            type="submit"
            data-testid="btn-unlock-app"
            className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-blue-600
              px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-blue-500"
          >
            <Unlock className="h-4 w-4" />
            <span>{t("Unlock")}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
