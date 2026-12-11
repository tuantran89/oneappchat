import React, { useState } from 'react';
import {
  BellOff,
  CheckCheck,
  Columns2,
  Download,
  Fingerprint,
  FolderOpen,
  HelpCircle,
  KeyRound,
  Link2,
  Lock,
  Plus,
  QrCode,
  RotateCcw,
  Send,
  Shield,
  Smartphone,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { computeWorkspaceBadges, formatShortTime } from '../lib/mobileUtils';
import {
  getActiveMobileWorkspace,
  getMobileWorkspaceServices,
  useMobileStore,
} from '../stores/useMobileStore';

const WORKSPACE_ICONS = ['💼', '🏠', '🚀', '🎮', '🔒'] as const;
const PIN_PAD_DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

/**
 * Bottom sheet for switching, muting, creating, and deleting workspaces.
 */
export function WorkspaceSheet(): React.ReactElement {
  const config = useMobileStore((s) => s.config);
  const badges = useMobileStore((s) => s.badges);
  const closeSheet = useMobileStore((s) => s.closeSheet);
  const switchWorkspace = useMobileStore((s) => s.switchWorkspace);
  const addWorkspace = useMobileStore((s) => s.addWorkspace);
  const deleteWorkspace = useMobileStore((s) => s.deleteWorkspace);
  const toggleWorkspaceMute = useMobileStore((s) => s.toggleWorkspaceMute);
  const deleteService = useMobileStore((s) => s.deleteService);

  const [newName, setNewName] = useState('');
  const [newIcon, setNewIcon] = useState<string>('🚀');

  const handleCreate = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!newName.trim()) {
      return;
    }
    await addWorkspace(newName, newIcon);
    setNewName('');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Workspaces"
      data-testid="sheet-workspaces"
      className="fixed inset-0 z-50 flex flex-col justify-end bg-slate-950/60 backdrop-blur-xs"
    >
      <button
        type="button"
        aria-label="Close workspaces sheet"
        onClick={() => closeSheet()}
        className="flex-1 cursor-default bg-transparent"
      />

      <div
        className="safe-bottom relative max-h-[80vh] w-full overflow-hidden rounded-t-3xl border-t
          border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        <div
          className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5
            dark:border-slate-800"
        >
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Workspaces</h2>
          <button
            type="button"
            onClick={() => closeSheet()}
            aria-label="Close workspaces"
            data-testid="btn-close-workspaces"
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[66vh] space-y-3 overflow-y-auto p-4 text-xs">
          <div className="space-y-2">
            {config.workspaces.map((ws) => {
              const isActive = ws.id === config.activeWorkspaceId;
              const counts = computeWorkspaceBadges(ws.id, config.services, badges);
              const wsServices = getMobileWorkspaceServices(config, ws.id);
              const svcCount = wsServices.length;

              return (
                <div
                  key={ws.id}
                  data-testid={`workspace-row-${ws.id}`}
                  className={`space-y-2 rounded-2xl border p-2.5 ${
                    isActive
                      ? 'border-blue-500 bg-blue-500/10'
                      : 'border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => switchWorkspace(ws.id)}
                      data-testid={`btn-select-workspace-${ws.id}`}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                    >
                      <span className="text-lg">{ws.icon}</span>
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-900 dark:text-slate-100">
                          {ws.name}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {`${svcCount} service${svcCount === 1 ? '' : 's'}`}
                        </p>
                      </div>
                      {counts.direct > 0 && (
                        <span
                          className="rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold
                            text-white"
                        >
                          {counts.direct}
                        </span>
                      )}
                    </button>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => toggleWorkspaceMute(ws.id)}
                        aria-label={ws.isMuted ? `Unmute ${ws.name}` : `Mute ${ws.name}`}
                        data-testid={`btn-mute-workspace-${ws.id}`}
                        className="rounded-xl p-2 text-slate-500 hover:bg-slate-200
                          dark:hover:bg-slate-800"
                      >
                        {ws.isMuted ? (
                          <VolumeX className="h-4 w-4 text-rose-500" />
                        ) : (
                          <Volume2 className="h-4 w-4" />
                        )}
                      </button>

                      {config.workspaces.length > 1 && (
                        <button
                          type="button"
                          onClick={() => deleteWorkspace(ws.id)}
                          aria-label={`Delete ${ws.name}`}
                          data-testid={`btn-delete-workspace-${ws.id}`}
                          className="rounded-xl p-2 text-rose-500 hover:bg-rose-500/10"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {wsServices.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 border-t border-slate-200/70 pt-2 dark:border-slate-800">
                      {wsServices.map((svc) => (
                        <div
                          key={svc.id}
                          className="inline-flex items-center gap-1 rounded-xl border
                            border-slate-200 bg-white px-2 py-1 text-[11px] dark:border-slate-700
                            dark:bg-slate-900"
                        >
                          <span className="max-w-[110px] truncate font-medium text-slate-700 dark:text-slate-200">
                            {svc.name}
                          </span>
                          <button
                            type="button"
                            onClick={() => deleteService(svc.id)}
                            aria-label={`Remove ${svc.name}`}
                            data-testid={`ws-remove-service-${svc.id}`}
                            className="rounded p-0.5 text-rose-500 hover:bg-rose-500/15"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <form
            onSubmit={(event) => handleCreate(event)}
            className="space-y-2.5 rounded-2xl border border-slate-200 p-3 dark:border-slate-800"
          >
            <p className="font-semibold text-slate-800 dark:text-slate-200">New Workspace</p>
            <div className="flex items-center gap-1.5">
              {WORKSPACE_ICONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => setNewIcon(emoji)}
                  aria-label={`Select icon ${emoji}`}
                  className={`flex h-8 w-8 items-center justify-center rounded-xl border text-sm ${
                    newIcon === emoji
                      ? 'border-blue-500 bg-blue-500/15'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {emoji}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="new-workspace-name" className="min-w-0 flex-1">
                <span className="sr-only">Workspace name</span>
                <input
                  id="new-workspace-name"
                  type="text"
                  value={newName}
                  onChange={(event) => setNewName(event.target.value)}
                  placeholder="Workspace name (e.g., Clients)"
                  data-testid="input-new-workspace"
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs
                    text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700
                    dark:bg-slate-950 dark:text-slate-100"
                />
              </label>
              <button
                type="submit"
                data-testid="btn-create-workspace"
                className="inline-flex items-center gap-1 rounded-xl bg-blue-600 px-3 py-2
                  font-semibold text-white"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Create</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

/**
 * Bottom sheet for managing quick-reply snippets and inserting them into active chat inputs.
 */
export function SnippetsSheet(): React.ReactElement {
  const snippets = useMobileStore((s) => s.config.snippets);
  const closeSheet = useMobileStore((s) => s.closeSheet);
  const addSnippet = useMobileStore((s) => s.addSnippet);
  const deleteSnippet = useMobileStore((s) => s.deleteSnippet);
  const insertSnippet = useMobileStore((s) => s.insertSnippet);

  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');

  const handleAdd = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!title.trim() || !content.trim()) {
      return;
    }
    await addSnippet(title, content);
    setTitle('');
    setContent('');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Quick Snippets"
      data-testid="sheet-snippets"
      className="fixed inset-0 z-50 flex flex-col justify-end bg-slate-950/60 backdrop-blur-xs"
    >
      <button
        type="button"
        aria-label="Close snippets sheet"
        onClick={() => closeSheet()}
        className="flex-1 cursor-default bg-transparent"
      />

      <div
        className="safe-bottom relative max-h-[82vh] w-full overflow-hidden rounded-t-3xl border-t
          border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        <div
          className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5
            dark:border-slate-800"
        >
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Quick Reply Snippets
          </h2>
          <button
            type="button"
            onClick={() => closeSheet()}
            aria-label="Close snippets"
            data-testid="btn-close-snippets"
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[68vh] space-y-3 overflow-y-auto p-4 text-xs">
          <div className="space-y-2">
            {snippets.map((snippet) => (
              <div
                key={snippet.id}
                data-testid={`snippet-card-${snippet.id}`}
                className="rounded-2xl border border-slate-200 bg-slate-50 p-3
                  dark:border-slate-800 dark:bg-slate-950/60"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      {snippet.title}
                    </p>
                    <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-500 dark:text-slate-400">
                      {snippet.content}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => insertSnippet(snippet.content)}
                      data-testid={`btn-insert-snippet-${snippet.id}`}
                      className="inline-flex items-center gap-1 rounded-xl bg-blue-600 px-2.5 py-1.5
                        font-semibold text-white active:scale-95"
                    >
                      <Send className="h-3 w-3" />
                      <span>Insert</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteSnippet(snippet.id)}
                      aria-label={`Delete ${snippet.title}`}
                      data-testid={`btn-delete-snippet-${snippet.id}`}
                      className="rounded-xl p-1.5 text-rose-500 hover:bg-rose-500/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <form
            onSubmit={(event) => handleAdd(event)}
            className="space-y-2 rounded-2xl border border-slate-200 p-3 dark:border-slate-800"
          >
            <p className="font-semibold text-slate-800 dark:text-slate-200">New Snippet</p>
            <label htmlFor="snippet-title-input" className="block">
              <span className="sr-only">Snippet Title</span>
              <input
                id="snippet-title-input"
                type="text"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Snippet title"
                data-testid="input-snippet-title"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs
                  text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700
                  dark:bg-slate-950 dark:text-slate-100"
              />
            </label>
            <label htmlFor="snippet-content-input" className="block">
              <span className="sr-only">Snippet Content</span>
              <textarea
                id="snippet-content-input"
                rows={2}
                value={content}
                onChange={(event) => setContent(event.target.value)}
                placeholder="Message text to insert..."
                data-testid="input-snippet-content"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs
                  text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700
                  dark:bg-slate-950 dark:text-slate-100"
              />
            </label>
            <button
              type="submit"
              data-testid="btn-add-snippet"
              className="inline-flex w-full items-center justify-center gap-1 rounded-xl bg-blue-600
                py-2 font-semibold text-white"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Save Snippet</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

/**
 * Bottom sheet displaying captured cross-service notifications and quick DND controls.
 */
export function NotificationsSheet(): React.ReactElement {
  const notifications = useMobileStore((s) => s.notifications);
  const globalDnd = useMobileStore((s) => s.config.settings.globalDnd);
  const closeSheet = useMobileStore((s) => s.closeSheet);
  const markAllNotificationsRead = useMobileStore((s) => s.markAllNotificationsRead);
  const clearNotifications = useMobileStore((s) => s.clearNotifications);
  const jumpToNotification = useMobileStore((s) => s.jumpToNotification);
  const toggleGlobalDnd = useMobileStore((s) => s.toggleGlobalDnd);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Notifications"
      data-testid="sheet-notifications"
      className="fixed inset-0 z-50 flex flex-col justify-end bg-slate-950/60 backdrop-blur-xs"
    >
      <button
        type="button"
        aria-label="Close notifications sheet"
        onClick={() => closeSheet()}
        className="flex-1 cursor-default bg-transparent"
      />

      <div
        className="safe-bottom relative max-h-[80vh] w-full overflow-hidden rounded-t-3xl border-t
          border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        <div
          className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5
            dark:border-slate-800"
        >
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Notifications
          </h2>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => toggleGlobalDnd()}
              data-testid="btn-notif-dnd"
              className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs
                font-semibold ${
                  globalDnd
                    ? 'bg-amber-500 text-white'
                    : 'border border-slate-300 text-slate-700 dark:border-slate-700 dark:text-slate-200'
                }`}
            >
              <BellOff className="h-3.5 w-3.5" />
              <span>{globalDnd ? 'DND On' : 'DND'}</span>
            </button>
            <button
              type="button"
              onClick={() => markAllNotificationsRead()}
              aria-label="Mark all read"
              data-testid="btn-notif-read-all"
              className="rounded-xl border border-slate-300 p-1.5 text-slate-600
                dark:border-slate-700 dark:text-slate-300"
            >
              <CheckCheck className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => clearNotifications()}
              aria-label="Clear notifications"
              data-testid="btn-notif-clear"
              className="rounded-xl border border-slate-300 p-1.5 text-slate-600
                dark:border-slate-700 dark:text-slate-300"
            >
              <Trash2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => closeSheet()}
              aria-label="Close notifications"
              className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="max-h-[64vh] space-y-2 overflow-y-auto p-4 text-xs">
          {notifications.length === 0 ? (
            <p className="py-8 text-center text-slate-500 dark:text-slate-400">
              No recent notifications.
            </p>
          ) : (
            notifications.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => jumpToNotification(item)}
                data-testid={`notif-item-${item.id}`}
                className={`flex w-full flex-col rounded-2xl border p-3 text-left transition ${
                  item.read
                    ? 'border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950/50'
                    : 'border-blue-500/40 bg-blue-500/10'
                }`}
              >
                <div className="flex w-full items-center justify-between text-[11px] text-slate-500">
                  <span className="font-semibold text-blue-600 dark:text-blue-400">
                    {item.serviceName}
                  </span>
                  <span>{formatShortTime(item.timestamp)}</span>
                </div>
                <p className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                  {item.title}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">{item.body}</p>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Settings & Security bottom sheet covering Theme, DND, PIN Lock, Privacy `FLAG_SECURE`,
 * Background Sync (`sideload` flavor), Backup JSON Export/Import, and Session Reset.
 */
export function SettingsSheet(): React.ReactElement {
  const config = useMobileStore((s) => s.config);
  const runtimeInfo = useMobileStore((s) => s.runtimeInfo);
  const hasPin = useMobileStore((s) => s.hasPin);
  const privacyShield = useMobileStore((s) => s.privacyShield);
  const closeSheet = useMobileStore((s) => s.closeSheet);
  const updateSettings = useMobileStore((s) => s.updateSettings);
  const toggleGlobalDnd = useMobileStore((s) => s.toggleGlobalDnd);
  const setPin = useMobileStore((s) => s.setPin);
  const disablePin = useMobileStore((s) => s.disablePin);
  const lockNow = useMobileStore((s) => s.lockNow);
  const setPrivacyShield = useMobileStore((s) => s.setPrivacyShield);
  const setBackgroundSync = useMobileStore((s) => s.setBackgroundSync);
  const exportBackupJson = useMobileStore((s) => s.exportBackupJson);
  const importBackupJson = useMobileStore((s) => s.importBackupJson);
  const resetServiceSession = useMobileStore((s) => s.resetServiceSession);

  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [backupJson, setBackupJson] = useState('');
  const [backupError, setBackupError] = useState<string | null>(null);

  const activeWs = getActiveMobileWorkspace(config);
  const wsServices = activeWs ? getMobileWorkspaceServices(config, activeWs.id) : [];
  const activeService = wsServices.find((svc) => svc.id === activeWs?.activeServiceId) ?? null;

  const handleEnablePin = async (): Promise<void> => {
    setPinError(null);
    const res = await setPin(pinInput);
    if (!res.ok) {
      setPinError(res.error || 'Invalid PIN.');
      return;
    }
    setPinInput('');
  };

  const handleDisablePin = async (): Promise<void> => {
    setPinError(null);
    const res = await disablePin(pinInput);
    if (!res.ok) {
      setPinError(res.error || 'Incorrect current PIN.');
      return;
    }
    setPinInput('');
  };

  const handleExportBackup = async (): Promise<void> => {
    setBackupError(null);
    const res = await exportBackupJson();
    if (res.ok && res.json) {
      setBackupJson(res.json);
    } else {
      setBackupError(res.error || 'Failed to export backup.');
    }
  };

  const handleImportBackup = async (): Promise<void> => {
    setBackupError(null);
    const res = await importBackupJson(backupJson);
    if (!res.ok) {
      setBackupError(res.error || 'Failed to import backup.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Settings and Security"
      data-testid="sheet-settings"
      className="fixed inset-0 z-50 flex flex-col justify-end bg-slate-950/60 backdrop-blur-xs"
    >
      <button
        type="button"
        aria-label="Close settings sheet"
        onClick={() => closeSheet()}
        className="flex-1 cursor-default bg-transparent"
      />

      <div
        className="safe-bottom relative max-h-[88vh] w-full overflow-hidden rounded-t-3xl border-t
          border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        <div
          className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5
            dark:border-slate-800"
        >
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Settings & Security
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {`Build Flavor: ${runtimeInfo.flavor} • Multi-Profile: ${
                runtimeInfo.multiProfileSupported ? 'Enabled' : 'Unavailable'
              }`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => closeSheet()}
            aria-label="Close settings"
            data-testid="btn-close-settings"
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[74vh] space-y-4 overflow-y-auto p-4 text-xs">
          {/* Theme */}
          <div className="rounded-2xl border border-slate-200 p-3 dark:border-slate-800">
            <p className="mb-2 font-semibold text-slate-800 dark:text-slate-200">Appearance</p>
            <div className="grid grid-cols-3 gap-2">
              {(['system', 'light', 'dark'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => updateSettings({ theme: mode })}
                  data-testid={`btn-theme-${mode}`}
                  className={`rounded-xl border py-2 font-semibold capitalize ${
                    config.settings.theme === mode
                      ? 'border-blue-500 bg-blue-600 text-white'
                      : 'border-slate-300 text-slate-700 dark:border-slate-700 dark:text-slate-300'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          {/* Toggles: DND, Privacy Shield, Background Sync */}
          <div className="space-y-2.5 rounded-2xl border border-slate-200 p-3 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <div>
                <p className="font-semibold text-slate-800 dark:text-slate-200">Do Not Disturb</p>
                <p className="text-[11px] text-slate-500">Silence incoming notification banners</p>
              </div>
              <button
                type="button"
                onClick={() => toggleGlobalDnd()}
                aria-pressed={config.settings.globalDnd}
                data-testid="btn-settings-dnd"
                className={`rounded-xl px-3 py-1.5 font-semibold ${
                  config.settings.globalDnd
                    ? 'bg-amber-500 text-white'
                    : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {config.settings.globalDnd ? 'Enabled' : 'Off'}
              </button>
            </div>

            <div className="flex items-center justify-between border-t border-slate-200 pt-2.5 dark:border-slate-800">
              <div>
                <p className="font-semibold text-slate-800 dark:text-slate-200">
                  Privacy Shield (FLAG_SECURE)
                </p>
                <p className="text-[11px] text-slate-500">
                  Hide chats in Android Recents & block screenshots
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPrivacyShield(!privacyShield)}
                aria-pressed={privacyShield}
                data-testid="btn-settings-privacy-shield"
                className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 font-semibold ${
                  privacyShield
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                <Shield className="h-3.5 w-3.5" />
                <span>{privacyShield ? 'Protected' : 'Off'}</span>
              </button>
            </div>

            <div className="flex items-center justify-between border-t border-slate-200 pt-2.5 dark:border-slate-800">
              <div>
                <p className="font-semibold text-slate-800 dark:text-slate-200">
                  Background Message Sync
                </p>
                <p className="text-[11px] text-slate-500">
                  {runtimeInfo.flavor === 'sideload'
                    ? 'Foreground service keep-alive for instant web messages'
                    : 'Disabled on Play Store flavor per background policy'}
                </p>
              </div>
              <button
                type="button"
                disabled={runtimeInfo.flavor !== 'sideload'}
                onClick={() => setBackgroundSync(!runtimeInfo.backgroundSyncEnabled)}
                aria-pressed={runtimeInfo.backgroundSyncEnabled}
                data-testid="btn-settings-bgsync"
                className={`rounded-xl px-3 py-1.5 font-semibold disabled:opacity-40 ${
                  runtimeInfo.backgroundSyncEnabled
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {runtimeInfo.backgroundSyncEnabled ? 'Active' : 'Off'}
              </button>
            </div>
          </div>

          {/* PIN Lock */}
          <div className="space-y-2 rounded-2xl border border-slate-200 p-3 dark:border-slate-800">
            <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
              <KeyRound className="h-4 w-4 text-blue-500" />
              <span>App PIN & Biometric Lock</span>
            </div>

            {!hasPin ? (
              <div className="flex items-center gap-2">
                <label htmlFor="settings-new-pin" className="min-w-0 flex-1">
                  <span className="sr-only">Set 4 to 8 digit PIN</span>
                  <input
                    id="settings-new-pin"
                    type="password"
                    inputMode="numeric"
                    value={pinInput}
                    onChange={(event) => setPinInput(event.target.value)}
                    placeholder="Set 4–8 digit PIN"
                    data-testid="input-set-pin"
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2
                      text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950
                      dark:text-slate-100"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => handleEnablePin()}
                  data-testid="btn-enable-pin"
                  className="rounded-xl bg-blue-600 px-3 py-2 font-semibold text-white"
                >
                  Enable PIN
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <label htmlFor="settings-disable-pin" className="min-w-0 flex-1">
                    <span className="sr-only">Current PIN to disable</span>
                    <input
                      id="settings-disable-pin"
                      type="password"
                      inputMode="numeric"
                      value={pinInput}
                      onChange={(event) => setPinInput(event.target.value)}
                      placeholder="Enter current PIN to disable"
                      data-testid="input-disable-pin"
                      className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2
                        text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950
                        dark:text-slate-100"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => handleDisablePin()}
                    data-testid="btn-disable-pin"
                    className="rounded-xl border border-rose-500/40 px-3 py-2 font-semibold
                      text-rose-600 dark:text-rose-400"
                  >
                    Disable PIN
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => lockNow()}
                  data-testid="btn-settings-lock-now"
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl
                    bg-slate-800 py-2 font-semibold text-white dark:bg-slate-700"
                >
                  <Lock className="h-3.5 w-3.5" />
                  <span>Lock App Immediately</span>
                </button>
              </div>
            )}

            {pinError && (
              <p data-testid="settings-pin-error" className="text-[11px] font-medium text-rose-600">
                {pinError}
              </p>
            )}
          </div>

          {/* Backup JSON Export / Import */}
          <div className="space-y-2 rounded-2xl border border-slate-200 p-3 dark:border-slate-800">
            <p className="font-semibold text-slate-800 dark:text-slate-200">
              Backup Export / Import
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleExportBackup()}
                data-testid="btn-export-backup"
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl
                  bg-blue-600 py-2 font-semibold text-white"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export JSON</span>
              </button>
              <button
                type="button"
                onClick={() => handleImportBackup()}
                data-testid="btn-import-backup"
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl border
                  border-slate-300 py-2 font-semibold text-slate-700 dark:border-slate-700
                  dark:text-slate-200"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Import JSON</span>
              </button>
            </div>
            <label htmlFor="settings-backup-json" className="block">
              <span className="sr-only">Backup JSON payload</span>
              <textarea
                id="settings-backup-json"
                rows={3}
                value={backupJson}
                onChange={(event) => setBackupJson(event.target.value)}
                placeholder="Exported backup JSON appears here, or paste backup JSON to import..."
                data-testid="textarea-backup-json"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 p-2.5 font-mono
                  text-[11px] text-slate-900 dark:border-slate-700 dark:bg-slate-950
                  dark:text-slate-100"
              />
            </label>
            {backupError && (
              <p
                data-testid="settings-backup-error"
                className="text-[11px] font-medium text-rose-600"
              >
                {backupError}
              </p>
            )}
          </div>

          {/* Active Service Session Reset */}
          {activeService && (
            <div className="rounded-2xl border border-rose-500/30 bg-rose-500/5 p-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                    {`Reset ${activeService.name} Session`}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Clears cookies and storage only for this isolated ProfileStore partition.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => resetServiceSession(activeService.id)}
                  data-testid="btn-reset-session"
                  className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-rose-600 px-3
                    py-2 font-semibold text-white"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Full-screen mobile security lock overlay with Android BiometricPrompt trigger and PIN pad.
 */
export function MobileLockScreen(): React.ReactElement {
  const biometricAvailable = useMobileStore((s) => s.runtimeInfo.biometricAvailable);
  const unlockWithPin = useMobileStore((s) => s.unlockWithPin);
  const unlockWithBiometrics = useMobileStore((s) => s.unlockWithBiometrics);

  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handlePinSubmit = async (event?: React.FormEvent): Promise<void> => {
    event?.preventDefault();
    setError(null);
    const ok = await unlockWithPin(pin);
    if (!ok) {
      setError('Incorrect PIN. Please try again.');
      setPin('');
    }
  };

  const handleBiometric = async (): Promise<void> => {
    setError(null);
    const ok = await unlockWithBiometrics();
    if (!ok) {
      setError('Biometric verification failed. Enter your PIN.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Unlock OneChatApp"
      data-testid="mobile-lock-screen"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-950 p-6
        text-white"
    >
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-600 shadow-lg">
        <Lock className="h-7 w-7" />
      </div>
      <h1 className="text-base font-bold">OneChatApp Locked</h1>
      <p className="mt-1 text-xs text-slate-400">
        Authenticate with biometrics or your PIN to resume chats.
      </p>

      <form onSubmit={(event) => handlePinSubmit(event)} className="mt-5 w-full max-w-xs space-y-3">
        <label htmlFor="unlock-pin-input" className="block">
          <span className="sr-only">Enter PIN</span>
          <input
            id="unlock-pin-input"
            type="password"
            inputMode="numeric"
            value={pin}
            onChange={(event) => {
              setPin(event.target.value);
              setError(null);
            }}
            placeholder="Enter PIN"
            data-testid="input-unlock-pin"
            className="w-full rounded-2xl border border-slate-700 bg-slate-900 px-4 py-3
              text-center text-base tracking-widest text-white focus:border-blue-500
              focus:outline-none"
          />
        </label>

        {/* Touch Numeric Keypad */}
        <div className="grid grid-cols-3 gap-2">
          {PIN_PAD_DIGITS.map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => setPin((prev) => `${prev}${digit}`)}
              data-testid={`btn-pad-${digit}`}
              className="rounded-2xl bg-slate-900 py-3 text-sm font-semibold text-slate-100
                hover:bg-slate-800 active:scale-95"
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setPin('')}
            data-testid="btn-pad-clear"
            className="rounded-2xl bg-slate-900 py-3 text-xs font-medium text-slate-400
              hover:bg-slate-800"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={() => setPin((prev) => `${prev}0`)}
            data-testid="btn-pad-0"
            className="rounded-2xl bg-slate-900 py-3 text-sm font-semibold text-slate-100
              hover:bg-slate-800 active:scale-95"
          >
            0
          </button>
          <button
            type="submit"
            data-testid="btn-unlock-pin"
            className="rounded-2xl bg-blue-600 py-3 text-xs font-semibold text-white
              active:scale-95"
          >
            Unlock
          </button>
        </div>

        {biometricAvailable && (
          <button
            type="button"
            onClick={() => handleBiometric()}
            data-testid="btn-unlock-biometric"
            className="flex w-full items-center justify-center gap-2 rounded-2xl border
              border-slate-700 bg-slate-900/80 py-2.5 text-xs font-semibold text-blue-300
              hover:bg-slate-800"
          >
            <Fingerprint className="h-4 w-4" />
            <span>Unlock with Biometrics</span>
          </button>
        )}

        {error && (
          <p data-testid="lock-error-msg" className="text-center text-xs font-medium text-rose-400">
            {error}
          </p>
        )}
      </form>
    </div>
  );
}

/**
 * Mobile Help & Quick Guide bottom sheet explaining Multi-Account `ProfileStore`,
 * Focus vs Desktop QR modes, 1-Tap Shared Shelf attachment, PC LAN QR Sync, and Service Removal.
 */
export function HelpSheet(): React.ReactElement {
  const config = useMobileStore((s) => s.config);
  const closeSheet = useMobileStore((s) => s.closeSheet);
  const openSheet = useMobileStore((s) => s.openSheet);
  const reloadActiveService = useMobileStore((s) => s.reloadActiveService);

  const activeWs = getActiveMobileWorkspace(config);
  const hasActiveService = Boolean(activeWs?.activeServiceId);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Help and Quick Guide"
      data-testid="sheet-help"
      className="fixed inset-0 z-50 flex flex-col justify-end bg-slate-950/60 backdrop-blur-xs"
    >
      <button
        type="button"
        aria-label="Close help sheet"
        onClick={() => closeSheet()}
        className="flex-1 cursor-default bg-transparent"
      />

      <div
        className="safe-bottom relative max-h-[84vh] w-full overflow-hidden rounded-t-3xl border-t
          border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        <div
          className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5
            dark:border-slate-800"
        >
          <div className="flex items-center gap-2">
            <HelpCircle className="h-4 w-4 text-sky-500" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              OneChatApp Mobile Guide (v1.1.2)
            </h2>
          </div>
          <button
            type="button"
            onClick={() => closeSheet()}
            aria-label="Close help"
            data-testid="btn-close-help"
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[70vh] space-y-3 overflow-y-auto p-4 text-xs">
          <div className="rounded-2xl border border-slate-200 p-3 dark:border-slate-800">
            <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
              <Link2 className="h-3.5 w-3.5 text-emerald-500" />
              <span>Link Phone Account (Same-Phone &amp; PC Relay)</span>
            </div>
            <p className="text-slate-600 dark:text-slate-400">
              Tap <strong>Link</strong> in the top bar to sign into Telegram, Discord, Zalo, or
              WhatsApp directly via the native app installed on this phone—or approve Desktop
              OneChatApp logins from <strong>PC LAN Sync</strong> without pointing a second camera.
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 p-3 dark:border-slate-800">
            <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
              <Smartphone className="h-3.5 w-3.5 text-blue-500" />
              <span>Focus Mode vs Desktop Mode (Zalo / WhatsApp / Messenger)</span>
            </div>
            <p className="text-slate-600 dark:text-slate-400">
              Tap the mode chip in the top bar to switch between <strong>Desktop</strong> (full
              pan/pinch-zoom canvas—ideal for scanning login QR codes) and <strong>Focus</strong>{' '}
              (single-column phone layout with the <strong>Chats</strong> list toggle).
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 p-3 dark:border-slate-800">
            <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
              <Trash2 className="h-3.5 w-3.5 text-rose-500" />
              <span>Edit or Remove Any Chat Service</span>
            </div>
            <p className="text-slate-600 dark:text-slate-400">
              Tap the pencil icon on the active service tab in the bottom dock, open the top-right{' '}
              <strong>⋮</strong> menu → <strong>Remove Service</strong>, or manage services inside
              the <strong>Workspaces</strong> sheet.
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 p-3 dark:border-slate-800">
            <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
              <FolderOpen className="h-3.5 w-3.5 text-emerald-500" />
              <span>1-Tap Cross-Chat Photo &amp; PDF Forwarding</span>
            </div>
            <p className="text-slate-600 dark:text-slate-400">
              Long-press any photo in a chat (or use Android <strong>Share → OneChatApp</strong>) to
              arm it on the <strong>Shared Media Shelf</strong>. Then tap the paperclip button in
              another chat to attach it in 1 tap!
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 p-3 dark:border-slate-800">
            <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
              <Columns2 className="h-3.5 w-3.5 text-violet-500" />
              <span>Foldable / Tablet Split View &amp; PC LAN QR Sync</span>
            </div>
            <p className="text-slate-600 dark:text-slate-400">
              Use <strong>⋮ → Split View</strong> on wide screens to run two chats side-by-side, or
              tap the <strong>QR</strong> icon to pair with OneChatApp Desktop over encrypted Wi-Fi.
            </p>
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              disabled={!hasActiveService}
              onClick={async () => {
                await reloadActiveService(true);
                await closeSheet();
              }}
              data-testid="btn-mobile-help-hard-reload"
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2
                font-semibold text-white disabled:opacity-40"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Hard Reload Active Chat</span>
            </button>
            <button
              type="button"
              onClick={() => openSheet('lansync')}
              data-testid="btn-mobile-help-lansync"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3
                py-2 font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"
            >
              <QrCode className="h-3.5 w-3.5" />
              <span>Open PC LAN QR Sync</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
