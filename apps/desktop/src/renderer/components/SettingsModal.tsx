import React, { useEffect, useState } from 'react';
import {
  Download,
  Lock,
  Moon,
  Plus,
  Settings,
  Shield,
  Sliders,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { getWorkspaceServices, useAppStore } from '../stores/useAppStore';

type SettingsTab = 'general' | 'workspaces' | 'focus' | 'security' | 'backup';

/**
 * Comprehensive Settings modal supporting Theme selection, Desktop behavior,
 * Workspace CRUD, Timed DND presets, App Lock PIN setup/disable, and JSON Backup.
 */
export function SettingsModal(): React.ReactElement {
  const config = useAppStore((s) => s.config);
  const closeModal = useAppStore((s) => s.closeModal);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const setTimedDnd = useAppStore((s) => s.setTimedDnd);
  const addWorkspace = useAppStore((s) => s.addWorkspace);
  const renameWorkspace = useAppStore((s) => s.renameWorkspace);
  const deleteWorkspace = useAppStore((s) => s.deleteWorkspace);
  const deleteService = useAppStore((s) => s.deleteService);
  const openModal = useAppStore((s) => s.openModal);
  const setPin = useAppStore((s) => s.setPin);
  const disablePin = useAppStore((s) => s.disablePin);
  const exportBackup = useAppStore((s) => s.exportBackup);
  const importBackup = useAppStore((s) => s.importBackup);

  const [tab, setTab] = useState<SettingsTab>('general');

  // Workspace CRUD state
  const [newWsName, setNewWsName] = useState('');
  const [newWsIcon, setNewWsIcon] = useState('💼');

  // PIN state
  const [pinInput, setPinInput] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [currentPinInput, setCurrentPinInput] = useState('');
  const [pinFeedback, setPinFeedback] = useState<string | null>(null);

  // Backup state
  const [backupFeedback, setBackupFeedback] = useState<string | null>(null);

  useEffect(() => {
    const onEscape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        closeModal();
      }
    };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [closeModal]);

  const handleCreateWorkspace = (event: React.FormEvent): void => {
    event.preventDefault();
    if (!newWsName.trim()) {
      return;
    }
    addWorkspace(newWsName, newWsIcon);
    setNewWsName('');
  };

  const handleEnablePin = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (pinInput.trim().length < 4) {
      setPinFeedback('PIN must be at least 4 characters.');
      return;
    }
    if (pinInput !== pinConfirm) {
      setPinFeedback('PIN confirmation does not match.');
      return;
    }
    const ok = await setPin(pinInput);
    if (ok) {
      setPinInput('');
      setPinConfirm('');
      setPinFeedback('App Lock PIN saved successfully.');
    } else {
      setPinFeedback('Failed to set PIN.');
    }
  };

  const handleDisablePin = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    const ok = await disablePin(currentPinInput);
    if (ok) {
      setCurrentPinInput('');
      setPinFeedback('App Lock PIN disabled.');
    } else {
      setPinFeedback('Incorrect current PIN.');
    }
  };

  const handleExportBackup = async (): Promise<void> => {
    const result = await exportBackup();
    if (result.ok) {
      const targetPath = result.filePath ? ` to ${result.filePath}` : '';
      setBackupFeedback(
        `Backup exported${targetPath} (App Lock secrets are automatically omitted).`,
      );
    } else if (!result.cancelled) {
      setBackupFeedback(`Export failed: ${result.error ?? 'Unknown error'}`);
    }
  };

  const handleImportBackup = async (): Promise<void> => {
    const result = await importBackup();
    if (result.ok) {
      setBackupFeedback('Backup imported successfully.');
    } else if (!result.cancelled) {
      setBackupFeedback(`Import failed: ${result.error ?? 'Unknown error'}`);
    }
  };

  const tabs: Array<{ id: SettingsTab; label: string }> = [
    { id: 'general', label: 'General' },
    { id: 'workspaces', label: 'Workspaces' },
    { id: 'focus', label: 'Focus & DND' },
    { id: 'security', label: 'App Lock' },
    { id: 'backup', label: 'Backup' },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4
        backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      data-testid="modal-settings"
    >
      <button
        type="button"
        aria-label="Close Settings backdrop"
        onClick={closeModal}
        className="fixed inset-0 cursor-default bg-transparent"
      />
      <div
        className="relative z-10 flex h-[520px] w-full max-w-2xl flex-col overflow-hidden
          rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700
          dark:bg-slate-900"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Settings className="h-4 w-4 text-blue-500" />
            <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-100">Settings</h2>
          </div>
          <button
            type="button"
            onClick={closeModal}
            aria-label="Close Settings"
            data-testid="btn-close-settings"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body with Sidebar Tabs */}
        <div className="flex flex-1 overflow-hidden">
          <nav
            className="w-40 shrink-0 space-y-1 border-r border-slate-200 bg-slate-50/70 p-2.5
              text-xs dark:border-slate-800 dark:bg-slate-950/60"
            aria-label="Settings sections"
          >
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                data-testid={`settings-tab-${item.id}`}
                className={`w-full rounded-lg px-3 py-2 text-left font-medium transition ${
                  tab === item.id
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="flex-1 overflow-y-auto p-5 text-xs">
            {/* GENERAL TAB */}
            {tab === 'general' && (
              <div className="space-y-4">
                <div>
                  <p className="mb-2 font-semibold text-slate-800 dark:text-slate-100">
                    Appearance Theme
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {(['dark', 'light', 'system'] as const).map((themeOption) => (
                      <button
                        key={themeOption}
                        type="button"
                        onClick={() => updateSettings({ theme: themeOption })}
                        data-testid={`btn-theme-${themeOption}`}
                        className={`rounded-xl border px-3 py-2 capitalize font-medium
                          transition ${
                            config.settings.theme === themeOption
                              ? 'border-blue-500 bg-blue-500/15 text-blue-700 dark:text-blue-300'
                              : 'border-slate-200 hover:border-slate-300 dark:border-slate-700'
                          }`}
                      >
                        {themeOption}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2.5 border-t border-slate-200 pt-4 dark:border-slate-800">
                  <label
                    htmlFor="setting-tray"
                    className="flex cursor-pointer items-center justify-between"
                  >
                    <span>Minimize to System Tray on close</span>
                    <input
                      id="setting-tray"
                      type="checkbox"
                      checked={config.settings.minimizeToTray}
                      onChange={(event) => updateSettings({ minimizeToTray: event.target.checked })}
                    />
                  </label>

                  <label
                    htmlFor="setting-startup"
                    className="flex cursor-pointer items-center justify-between"
                  >
                    <span>Launch OneChatApp on OS startup</span>
                    <input
                      id="setting-startup"
                      type="checkbox"
                      checked={config.settings.launchOnStartup}
                      onChange={(event) =>
                        updateSettings({ launchOnStartup: event.target.checked })
                      }
                    />
                  </label>

                  <label
                    htmlFor="setting-spellcheck"
                    className="flex cursor-pointer items-center justify-between"
                  >
                    <span>Enable Spellcheck in chat inputs</span>
                    <input
                      id="setting-spellcheck"
                      type="checkbox"
                      checked={config.settings.spellcheckEnabled}
                      onChange={(event) =>
                        updateSettings({ spellcheckEnabled: event.target.checked })
                      }
                    />
                  </label>

                  <label
                    htmlFor="setting-subfolder"
                    className="flex cursor-pointer items-center justify-between"
                  >
                    <span>Organize downloads into per-service subfolders</span>
                    <input
                      id="setting-subfolder"
                      type="checkbox"
                      checked={config.settings.autoSubfolderDownloads}
                      onChange={(event) =>
                        updateSettings({ autoSubfolderDownloads: event.target.checked })
                      }
                    />
                  </label>
                </div>
              </div>
            )}

            {/* WORKSPACES TAB */}
            {tab === 'workspaces' && (
              <div className="space-y-4">
                <form onSubmit={handleCreateWorkspace} className="flex gap-2">
                  <input
                    type="text"
                    value={newWsIcon}
                    onChange={(event) => setNewWsIcon(event.target.value)}
                    aria-label="Workspace icon"
                    className="w-12 rounded-lg border border-slate-300 bg-white px-2 py-1.5
                      text-center dark:border-slate-700 dark:bg-slate-950"
                  />
                  <input
                    type="text"
                    value={newWsName}
                    onChange={(event) => setNewWsName(event.target.value)}
                    placeholder="New workspace name..."
                    aria-label="New workspace name"
                    data-testid="input-new-workspace"
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5
                      focus:border-blue-500 focus:outline-none dark:border-slate-700
                      dark:bg-slate-950"
                  />
                  <button
                    type="submit"
                    data-testid="btn-add-workspace"
                    className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5
                      font-semibold text-white hover:bg-blue-500"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add</span>
                  </button>
                </form>

                <div className="space-y-2.5">
                  {config.workspaces.map((ws) => {
                    const wsServices = getWorkspaceServices(config, ws.id);
                    return (
                      <div
                        key={ws.id}
                        className="space-y-2 rounded-xl border border-slate-200 p-3
                          dark:border-slate-800"
                      >
                        <div className="flex items-center gap-2">
                          <span className="text-base">{ws.icon}</span>
                          <input
                            type="text"
                            defaultValue={ws.name}
                            aria-label={`Rename ${ws.name}`}
                            onBlur={(event) => {
                              if (event.target.value.trim() && event.target.value !== ws.name) {
                                renameWorkspace(ws.id, event.target.value);
                              }
                            }}
                            className="flex-1 rounded border border-transparent bg-transparent
                              px-1.5 py-1 font-semibold hover:border-slate-300
                              focus:border-blue-500 focus:outline-none dark:hover:border-slate-700"
                          />
                          <button
                            type="button"
                            disabled={config.workspaces.length <= 1}
                            onClick={() => deleteWorkspace(ws.id)}
                            aria-label={`Delete workspace ${ws.name}`}
                            className="rounded p-1.5 text-slate-400 hover:bg-rose-50
                              hover:text-rose-600 disabled:opacity-30 dark:hover:bg-rose-950/50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        {wsServices.length > 0 ? (
                          <div className="space-y-1 border-t border-slate-100 pt-2 dark:border-slate-800/80">
                            {wsServices.map((svc) => (
                              <div
                                key={svc.id}
                                data-testid={`settings-service-row-${svc.id}`}
                                className="flex items-center justify-between rounded-lg
                                  bg-slate-50 px-2.5 py-1.5 dark:bg-slate-950/60"
                              >
                                <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                                  {svc.name}
                                </span>
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => openModal('serviceCatalog', svc.id)}
                                    aria-label={`Edit ${svc.name}`}
                                    className="rounded p-1 text-slate-500 hover:bg-slate-200
                                      dark:hover:bg-slate-800"
                                  >
                                    <Sliders className="h-3 w-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => deleteService(svc.id)}
                                    aria-label={`Remove ${svc.name}`}
                                    data-testid={`settings-remove-service-${svc.id}`}
                                    className="rounded p-1 text-rose-500 hover:bg-rose-500/15"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-[11px] text-slate-400">
                            No chat services in this workspace.
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* FOCUS & DND TAB */}
            {tab === 'focus' && (
              <div className="space-y-4">
                <div className="flex items-center gap-2">
                  <Moon className="h-4 w-4 text-amber-500" />
                  <p className="font-semibold text-slate-800 dark:text-slate-100">
                    Do Not Disturb Presets
                  </p>
                </div>
                <p className="text-slate-500 dark:text-slate-400">
                  Silence all desktop notifications across workspaces for focused work.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setTimedDnd('30m')}
                    data-testid="btn-dnd-30m"
                    className="rounded-xl border border-slate-200 px-3 py-2.5 font-medium
                      hover:border-amber-500 hover:bg-amber-500/10 dark:border-slate-700"
                  >
                    Pause for 30 minutes
                  </button>
                  <button
                    type="button"
                    onClick={() => setTimedDnd('1h')}
                    data-testid="btn-dnd-1h"
                    className="rounded-xl border border-slate-200 px-3 py-2.5 font-medium
                      hover:border-amber-500 hover:bg-amber-500/10 dark:border-slate-700"
                  >
                    Pause for 1 hour
                  </button>
                  <button
                    type="button"
                    onClick={() => setTimedDnd('tomorrow')}
                    data-testid="btn-dnd-tomorrow"
                    className="rounded-xl border border-slate-200 px-3 py-2.5 font-medium
                      hover:border-amber-500 hover:bg-amber-500/10 dark:border-slate-700"
                  >
                    Until tomorrow (9:00 AM)
                  </button>
                  <button
                    type="button"
                    onClick={() => setTimedDnd('off')}
                    data-testid="btn-dnd-off"
                    className="rounded-xl border border-slate-200 px-3 py-2.5 font-medium
                      hover:border-emerald-500 hover:bg-emerald-500/10 dark:border-slate-700"
                  >
                    Resume Notifications
                  </button>
                </div>
              </div>
            )}

            {/* SECURITY / APP LOCK TAB */}
            {tab === 'security' && (
              <div className="space-y-4">
                <div className="flex items-center gap-2">
                  <Shield className="h-4 w-4 text-emerald-500" />
                  <p className="font-semibold text-slate-800 dark:text-slate-100">
                    App Lock PIN Protection
                  </p>
                </div>

                {!config.settings.appLockEnabled ? (
                  <form
                    onSubmit={(event) => handleEnablePin(event)}
                    className="space-y-3 rounded-xl border border-slate-200 p-3.5
                      dark:border-slate-800"
                  >
                    <label htmlFor="pin-new" className="block font-medium">
                      <span className="mb-1 block">New PIN (minimum 4 digits/characters)</span>
                      <input
                        id="pin-new"
                        type="password"
                        value={pinInput}
                        onChange={(event) => setPinInput(event.target.value)}
                        data-testid="input-set-pin"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5
                          font-normal dark:border-slate-700 dark:bg-slate-950"
                      />
                    </label>
                    <label htmlFor="pin-confirm" className="block font-medium">
                      <span className="mb-1 block">Confirm PIN</span>
                      <input
                        id="pin-confirm"
                        type="password"
                        value={pinConfirm}
                        onChange={(event) => setPinConfirm(event.target.value)}
                        data-testid="input-confirm-pin"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5
                          font-normal dark:border-slate-700 dark:bg-slate-950"
                      />
                    </label>
                    <button
                      type="submit"
                      data-testid="btn-enable-pin"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5
                        py-2 font-semibold text-white hover:bg-blue-500"
                    >
                      <Lock className="h-3.5 w-3.5" />
                      <span>Enable App Lock PIN</span>
                    </button>
                  </form>
                ) : (
                  <form
                    onSubmit={(event) => handleDisablePin(event)}
                    className="space-y-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5
                      p-3.5"
                  >
                    <p className="font-medium text-emerald-700 dark:text-emerald-300">
                      App Lock PIN is currently enabled.
                    </p>
                    <label htmlFor="pin-current" className="block font-medium">
                      <span className="mb-1 block">Enter current PIN to disable</span>
                      <input
                        id="pin-current"
                        type="password"
                        value={currentPinInput}
                        onChange={(event) => setCurrentPinInput(event.target.value)}
                        data-testid="input-current-pin"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5
                          font-normal dark:border-slate-700 dark:bg-slate-950"
                      />
                    </label>
                    <button
                      type="submit"
                      data-testid="btn-disable-pin"
                      className="rounded-lg bg-rose-600 px-3.5 py-2 font-semibold text-white
                        hover:bg-rose-500"
                    >
                      Disable App Lock
                    </button>
                  </form>
                )}

                {pinFeedback && (
                  <p
                    data-testid="pin-feedback"
                    className="text-xs font-medium text-blue-600 dark:text-blue-400"
                  >
                    {pinFeedback}
                  </p>
                )}
              </div>
            )}

            {/* BACKUP TAB */}
            {tab === 'backup' && (
              <div className="space-y-3">
                <p className="font-semibold text-slate-800 dark:text-slate-100">
                  JSON Configuration Backup &amp; Restore
                </p>
                <p className="text-slate-500 dark:text-slate-400">
                  Export workspaces, services, snippets, and preferences as a JSON file. Local App
                  Lock PIN hashes and salts are never included in exported backups.
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleExportBackup()}
                    data-testid="btn-export-backup"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5
                      font-semibold text-white hover:bg-blue-500"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Export Backup JSON</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleImportBackup()}
                    data-testid="btn-import-backup"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300
                      px-3 py-1.5 font-semibold hover:bg-slate-100 dark:border-slate-700
                      dark:hover:bg-slate-800"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>Import Backup JSON</span>
                  </button>
                </div>

                {backupFeedback && (
                  <p
                    data-testid="backup-feedback"
                    className="text-xs font-medium text-blue-600 dark:text-blue-400"
                  >
                    {backupFeedback}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
