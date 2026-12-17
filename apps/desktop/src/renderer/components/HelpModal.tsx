import React, { useEffect } from 'react';
import {
  Columns2,
  HelpCircle,
  Keyboard,
  Paperclip,
  QrCode,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { DESKTOP_SHORTCUT_TABLE } from '@onechat/shared';
import { useTranslation } from '../lib/i18n';
import { getActiveWorkspace, useAppStore } from '../stores/useAppStore';

/**
 * In-app Help, Quick Guide, Troubleshooting, and Keyboard Shortcuts modal
 * synchronized directly with `DESKTOP_SHORTCUT_TABLE` from `@onechat/shared`.
 */
export function HelpModal(): React.ReactElement {
  const t = useTranslation();
  const config = useAppStore((s) => s.config);
  const closeModal = useAppStore((s) => s.closeModal);
  const toggleDrawer = useAppStore((s) => s.toggleDrawer);
  const reloadService = useAppStore((s) => s.reloadService);
  const resetServiceSession = useAppStore((s) => s.resetServiceSession);

  const activeWorkspace = getActiveWorkspace(config);
  const activeServiceId = activeWorkspace?.activeServiceId ?? null;

  useEffect(() => {
    const onEscape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        closeModal();
      }
    };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [closeModal]);

  return (
    <div
      className="animate-backdrop-in fixed inset-0 z-50 flex items-center justify-center
        bg-slate-950/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={t('Help & shortcuts')}
      data-testid="modal-help"
    >
      <button
        type="button"
        aria-label={t('Close help backdrop')}
        onClick={closeModal}
        className="fixed inset-0 cursor-default bg-transparent"
      />
      <div
        className="animate-modal-in relative z-10 flex max-h-[86vh] w-full max-w-2xl flex-col
          overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl
          dark:border-slate-700 dark:bg-slate-900"
      >
        {/* Header */}
        <div
          className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5
            dark:border-slate-800"
        >
          <div className="flex items-center gap-2">
            <HelpCircle className="h-4 w-4 text-blue-500" />
            <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
              {t('Help & shortcuts')}
            </h2>
          </div>
          <button
            type="button"
            onClick={closeModal}
            aria-label={t('Close help')}
            data-testid="btn-close-help"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 overflow-y-auto p-5 text-xs">
          {/* Quick Feature Cards */}
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
              <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
                <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                <span>{t('Edit or remove an app')}</span>
              </div>
              <p className="text-slate-600 dark:text-slate-400">
                {t('Use Edit or Delete on the toolbar, or right-click the app in the sidebar.')}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
              <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
                <Columns2 className="h-3.5 w-3.5 text-violet-500" />
                <span>{t('Multiple accounts and split panes')}</span>
              </div>
              <p className="text-slate-600 dark:text-slate-400">
                {t(
                  'Each app has its own login session. Shift-click an app or choose a toolbar layout to see up to three panes.',
                )}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
              <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
                <Paperclip className="h-3.5 w-3.5 text-blue-500" />
                <span>{t('Share attachments between chats')}</span>
              </div>
              <p className="text-slate-600 dark:text-slate-400">
                {t(
                  'Drag a file or photo onto the shelf to copy it or attach it to open conversations.',
                )}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
              <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
                <QrCode className="h-3.5 w-3.5 text-emerald-500" />
                <span>{t('Android LAN sync')}</span>
              </div>
              <p className="text-slate-600 dark:text-slate-400">
                {t(
                  'Open the phone link or the shelf to pair OneChatApp with Android over local Wi-Fi.',
                )}
              </p>
            </div>
          </div>

          {/* Quick Troubleshooting Actions */}
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3.5">
            <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
              <RotateCcw className="h-3.5 w-3.5 text-amber-500" />
              <span>{t('Troubleshoot the current app')}</span>
            </div>
            <p className="mb-2.5 text-slate-600 dark:text-slate-400">
              {t(
                'If the page looks stale or fails to load, try reloading without cache. Reset the session if you need to sign in again.',
              )}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!activeServiceId}
                onClick={() => {
                  if (activeServiceId) {
                    reloadService(activeServiceId, true);
                    closeModal();
                  }
                }}
                data-testid="btn-help-hard-reload"
                className="rounded-lg bg-blue-600 px-3 py-1.5 font-semibold text-white
                  hover:bg-blue-500 disabled:opacity-40"
              >
                {t('Reload without cache')}
              </button>
              <button
                type="button"
                disabled={!activeServiceId}
                onClick={() => {
                  if (activeServiceId) {
                    resetServiceSession(activeServiceId);
                    closeModal();
                  }
                }}
                data-testid="btn-help-reset-session"
                className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium
                  text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700
                  dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {t('Reset login session')}
              </button>
              <button
                type="button"
                onClick={() => {
                  closeModal();
                  toggleDrawer('shelf');
                }}
                data-testid="btn-help-open-lan-sync"
                className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium
                  text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200
                  dark:hover:bg-slate-800"
              >
                {t('Open LAN sync')}
              </button>
            </div>
          </div>

          {/* Keyboard Shortcuts Table */}
          <div>
            <div className="mb-2 flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
              <Keyboard className="h-3.5 w-3.5 text-blue-500" />
              <span>{t('Keyboard shortcuts')}</span>
            </div>
            <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
              {DESKTOP_SHORTCUT_TABLE.map((item) => (
                <div
                  key={item.keys}
                  className="flex items-center justify-between gap-3 border-b border-slate-100
                    px-3 py-1.5 last:border-b-0 dark:border-slate-800/80"
                >
                  <span className="text-slate-600 dark:text-slate-300">
                    {config.settings.language === 'vi' ? item.descriptionVi : item.descriptionEn}
                  </span>
                  <kbd
                    className="shrink-0 rounded border border-slate-300 bg-slate-100 px-2 py-0.5
                      font-mono text-[11px] font-semibold text-slate-800 dark:border-slate-700
                      dark:bg-slate-800 dark:text-slate-200"
                  >
                    {item.keys}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
