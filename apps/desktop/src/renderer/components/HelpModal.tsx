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
import { getActiveWorkspace, useAppStore } from '../stores/useAppStore';

const SHORTCUTS_LIST: ReadonlyArray<{ keys: string; description: string }> = [
  { keys: 'Ctrl + K', description: 'Open Quick Switcher (jump to workspace, chat, or command)' },
  { keys: 'Ctrl + F', description: 'Find text inside the active chat page' },
  { keys: 'Ctrl + \\', description: 'Toggle 2-Pane Split View side-by-side' },
  { keys: 'Ctrl + 1..9', description: 'Jump directly to chat #1–#9 in current workspace' },
  { keys: 'Ctrl + Tab', description: 'Cycle to next chat service in current workspace' },
  { keys: 'Ctrl + Shift + S', description: 'Open Shared Media Shelf & Android LAN QR Sync' },
  { keys: 'Ctrl + Shift + N', description: 'Open Unified Notification History drawer' },
  { keys: 'Ctrl + Shift + P', description: 'Open Quick Reply Snippets drawer' },
  { keys: 'Ctrl + Shift + M', description: 'Toggle Global Do Not Disturb' },
  { keys: 'Ctrl + Shift + B', description: 'Toggle Instant Privacy Screen Blur' },
  { keys: 'Ctrl + Shift + L', description: 'Lock OneChatApp immediately (when PIN enabled)' },
  { keys: 'Ctrl + ,', description: 'Open Settings & Workspace Manager' },
  { keys: 'F1 / Ctrl + /', description: 'Open this Help & Quick Guide dialog' },
];

/**
 * In-app Help, Quick Guide, Troubleshooting, and Keyboard Shortcuts modal.
 * Automatically suspends native `WebContentsView` overlays via `activeModal === 'help'`.
 */
export function HelpModal(): React.ReactElement {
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4
        backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Help and Quick Guide"
      data-testid="modal-help"
    >
      <button
        type="button"
        aria-label="Close Help backdrop"
        onClick={closeModal}
        className="fixed inset-0 cursor-default bg-transparent"
      />
      <div
        className="relative z-10 flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden
          rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700
          dark:bg-slate-900"
      >
        {/* Header */}
        <div
          className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5
            dark:border-slate-800"
        >
          <div className="flex items-center gap-2">
            <HelpCircle className="h-4 w-4 text-blue-500" />
            <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
              OneChatApp Help &amp; Quick Guide (v1.1.2)
            </h2>
          </div>
          <button
            type="button"
            onClick={closeModal}
            aria-label="Close Help"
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
                <span>Edit or Remove Any Chat Service</span>
              </div>
              <p className="text-slate-600 dark:text-slate-400">
                Use the <strong>Edit</strong> / <strong>Remove</strong> buttons on the top Context
                Toolbar, right-click any sidebar service icon, or manage all services under{' '}
                <strong>Settings → Workspaces</strong>.
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
              <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
                <Columns2 className="h-3.5 w-3.5 text-violet-500" />
                <span>Multi-Account &amp; 2-Pane Split View</span>
              </div>
              <p className="text-slate-600 dark:text-slate-400">
                Every added service gets an isolated session container—log into 2+ Zalo, Telegram,
                WhatsApp, or Messenger accounts and view two chats side-by-side (`Shift+Click`).
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
              <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
                <Paperclip className="h-3.5 w-3.5 text-blue-500" />
                <span>Cross-Chat Photo &amp; File Copy/Paste</span>
              </div>
              <p className="text-slate-600 dark:text-slate-400">
                Right-click any photo in a chat to copy or forward it to the Split Pane, or drop
                PDFs/images onto the <strong>Shared Media Shelf</strong> for 1-click `Ctrl+V`
                attachment.
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
              <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
                <QrCode className="h-3.5 w-3.5 text-emerald-500" />
                <span>PC ↔ Android LAN QR Sync</span>
              </div>
              <p className="text-slate-600 dark:text-slate-400">
                Click <strong>📱 Link Phone</strong> on the Context Toolbar or open the{' '}
                <strong>Shared Media Shelf</strong> to pair OneChatApp Android over encrypted local
                Wi-Fi for 1-tap Desktop login approval, workspace sync, and file transfer.
              </p>
            </div>
          </div>

          {/* Quick Troubleshooting Actions */}
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3.5">
            <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
              <RotateCcw className="h-3.5 w-3.5 text-amber-500" />
              <span>Troubleshooting Active Chat (Cache / Browser Check Repair)</span>
            </div>
            <p className="mb-2.5 text-slate-600 dark:text-slate-400">
              If a web messenger displays a stale cached page, run a Hard Reload first or reset its
              isolated session storage below:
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
                Hard Reload Active Chat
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
                Reset Active Chat Session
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
                Open Android LAN QR Sync
              </button>
            </div>
          </div>

          {/* Keyboard Shortcuts Table */}
          <div>
            <div className="mb-2 flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
              <Keyboard className="h-3.5 w-3.5 text-blue-500" />
              <span>Keyboard Shortcuts</span>
            </div>
            <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
              {SHORTCUTS_LIST.map((item) => (
                <div
                  key={item.keys}
                  className="flex items-center justify-between border-b border-slate-100 px-3
                    py-1.5 last:border-b-0 dark:border-slate-800/80"
                >
                  <span className="text-slate-600 dark:text-slate-300">{item.description}</span>
                  <kbd
                    className="rounded border border-slate-300 bg-slate-100 px-2 py-0.5 font-mono
                      text-[11px] font-semibold text-slate-800 dark:border-slate-700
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
