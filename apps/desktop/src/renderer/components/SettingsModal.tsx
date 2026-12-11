import React, { useEffect, useState } from 'react';
import {
  BedDouble,
  Camera,
  Clock,
  Download,
  Lock,
  Moon,
  Plus,
  RefreshCw,
  Settings,
  Shield,
  Sliders,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  isWorkspaceInQuietHours,
  SERVICE_CATALOG,
  type ProxyConfig,
  type ProxyProtocol,
  type RecipeId,
  type SmartHibernationSettings,
  type UpdaterStatus,
  type WorkspaceFocusOverride,
  type WorkspaceSchedule,
} from '@onechat/shared';
import { getWorkspaceServices, useAppStore } from '../stores/useAppStore';

type SettingsTab = 'general' | 'workspaces' | 'focus' | 'security' | 'backup';

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

const DEFAULT_WORK_SCHEDULE: WorkspaceSchedule = {
  enabled: false,
  days: [1, 2, 3, 4, 5],
  startTime: '09:00',
  endTime: '18:00',
  suppressNotifications: true,
  hideBadges: true,
};

function formatUpdaterStatus(status: UpdaterStatus | null): string {
  if (!status) {
    return 'Version status unavailable.';
  }
  switch (status.state) {
    case 'checking':
      return 'Checking for updates...';
    case 'available':
      return `Update v${status.availableVersion ?? 'new'} is available.`;
    case 'not-available':
      return status.message ?? `Up to date (v${status.currentVersion}).`;
    case 'downloading':
      return `Downloading update (${Math.round(status.progressPercent ?? 0)}%)...`;
    case 'downloaded':
      return `Update v${status.availableVersion ?? 'new'} ready to install.`;
    case 'unsupported':
      return status.message ?? 'Auto-updates are unavailable in this build.';
    case 'error':
      return status.message ?? 'Update check failed.';
    case 'idle':
    default:
      return status.message ?? `Current version v${status.currentVersion}`;
  }
}

/**
 * Comprehensive Settings modal supporting Theme selection, Desktop behavior,
 * Application Updates, Workspace CRUD, Timed DND presets, Smart Hibernation,
 * App Lock PIN setup/disable, Site Permissions, and JSON Backup.
 */
export function SettingsModal(): React.ReactElement {
  const config = useAppStore((s) => s.config);
  const originPermissions = useAppStore((s) => s.originPermissions);
  const updaterStatus = useAppStore((s) => s.updaterStatus);
  const closeModal = useAppStore((s) => s.closeModal);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const setTimedDnd = useAppStore((s) => s.setTimedDnd);
  const addWorkspace = useAppStore((s) => s.addWorkspace);
  const renameWorkspace = useAppStore((s) => s.renameWorkspace);
  const deleteWorkspace = useAppStore((s) => s.deleteWorkspace);
  const updateWorkspaceSchedule = useAppStore((s) => s.updateWorkspaceSchedule);
  const setWorkspaceFocusOverride = useAppStore((s) => s.setWorkspaceFocusOverride);
  const addSessionProfile = useAppStore((s) => s.addSessionProfile);
  const deleteSessionProfile = useAppStore((s) => s.deleteSessionProfile);
  const deleteService = useAppStore((s) => s.deleteService);
  const openModal = useAppStore((s) => s.openModal);
  const setPin = useAppStore((s) => s.setPin);
  const disablePin = useAppStore((s) => s.disablePin);
  const revokeOriginPermission = useAppStore((s) => s.revokeOriginPermission);
  const clearOriginPermissions = useAppStore((s) => s.clearOriginPermissions);
  const checkForUpdates = useAppStore((s) => s.checkForUpdates);
  const downloadUpdate = useAppStore((s) => s.downloadUpdate);
  const installUpdate = useAppStore((s) => s.installUpdate);
  const exportBackup = useAppStore((s) => s.exportBackup);
  const importBackup = useAppStore((s) => s.importBackup);

  const [tab, setTab] = useState<SettingsTab>('general');

  // Workspace CRUD state
  const [newWsName, setNewWsName] = useState('');
  const [newWsIcon, setNewWsIcon] = useState('💼');

  // Shared Session Profile CRUD state
  const [newProfileName, setNewProfileName] = useState('');
  const [newProfileColor, setNewProfileColor] = useState('#2563EB');
  const [newProfileUseProxy, setNewProfileUseProxy] = useState(false);
  const [newProfileProxyProtocol, setNewProfileProxyProtocol] = useState<ProxyProtocol>('http');
  const [newProfileProxyHost, setNewProfileProxyHost] = useState('');
  const [newProfileProxyPort, setNewProfileProxyPort] = useState('8080');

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

  const handleCreateProfile = (event: React.FormEvent): void => {
    event.preventDefault();
    if (!newProfileName.trim()) {
      return;
    }
    let profileProxy: ProxyConfig | undefined;
    const parsedPort = Number.parseInt(newProfileProxyPort, 10) || 0;
    if (newProfileUseProxy && newProfileProxyHost.trim() && parsedPort > 0) {
      profileProxy = {
        mode: 'custom',
        protocol: newProfileProxyProtocol,
        host: newProfileProxyHost.trim(),
        port: parsedPort,
      };
    }
    addSessionProfile(newProfileName, newProfileColor, profileProxy);
    setNewProfileName('');
    setNewProfileUseProxy(false);
    setNewProfileProxyHost('');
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

  const smartHibernation: SmartHibernationSettings = {
    enabled: config.settings.smartHibernation?.enabled ?? true,
    defaultIdleMinutes: config.settings.smartHibernation?.defaultIdleMinutes ?? 30,
    exemptRecipeIds: config.settings.smartHibernation?.exemptRecipeIds ?? [],
    exemptServiceIds: config.settings.smartHibernation?.exemptServiceIds ?? [],
    protectUnreadDirect: config.settings.smartHibernation?.protectUnreadDirect ?? false,
  };

  const updateSmartHibernation = (patch: Partial<SmartHibernationSettings>): void => {
    updateSettings({
      smartHibernation: {
        ...smartHibernation,
        ...patch,
      },
    });
  };

  const toggleExemptRecipe = (recipeId: RecipeId): void => {
    const exists = smartHibernation.exemptRecipeIds.includes(recipeId);
    const nextExempt = exists
      ? smartHibernation.exemptRecipeIds.filter((id) => id !== recipeId)
      : [...smartHibernation.exemptRecipeIds, recipeId];
    updateSmartHibernation({ exemptRecipeIds: nextExempt });
  };

  const tabs: Array<{ id: SettingsTab; label: string }> = [
    { id: 'general', label: 'General' },
    { id: 'workspaces', label: 'Workspaces' },
    { id: 'focus', label: 'Focus & DND' },
    { id: 'security', label: 'Security & Lock' },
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

                  <label
                    htmlFor="setting-lan-sync"
                    className="flex cursor-pointer items-center justify-between"
                  >
                    <span>Enable Local HTTPS LAN Sync (Android Companion)</span>
                    <input
                      id="setting-lan-sync"
                      type="checkbox"
                      data-testid="toggle-lan-sync"
                      checked={Boolean(config.settings.lanSyncEnabled)}
                      onChange={(event) => updateSettings({ lanSyncEnabled: event.target.checked })}
                    />
                  </label>

                  <label
                    htmlFor="setting-internal-url-routing"
                    className="flex cursor-pointer items-center justify-between"
                  >
                    <span>Route matching chat links internally inside OneChatApp</span>
                    <input
                      id="setting-internal-url-routing"
                      type="checkbox"
                      data-testid="toggle-internal-url-routing"
                      checked={config.settings.internalUrlRoutingEnabled !== false}
                      onChange={(event) =>
                        updateSettings({ internalUrlRoutingEnabled: event.target.checked })
                      }
                    />
                  </label>
                </div>

                {/* Global Media Capture Hotkey */}
                <div
                  className="space-y-3 rounded-xl border border-slate-200 p-3.5
                    dark:border-slate-800"
                  data-testid="global-capture-section"
                >
                  <div className="flex items-center gap-2">
                    <Camera className="h-3.5 w-3.5 text-blue-500" />
                    <p className="font-semibold text-slate-800 dark:text-slate-100">
                      Global Media Capture Hotkey
                    </p>
                  </div>

                  <label
                    htmlFor="setting-global-capture"
                    className="flex cursor-pointer items-center justify-between"
                  >
                    <span>Enable Global Clipboard Media Capture Hotkey</span>
                    <input
                      id="setting-global-capture"
                      type="checkbox"
                      data-testid="toggle-global-capture"
                      checked={Boolean(config.settings.globalCaptureEnabled)}
                      onChange={(event) =>
                        updateSettings({ globalCaptureEnabled: event.target.checked })
                      }
                    />
                  </label>

                  <label htmlFor="setting-global-capture-hotkey" className="block space-y-1">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Global Hotkey Accelerator
                    </span>
                    <input
                      id="setting-global-capture-hotkey"
                      type="text"
                      value={config.settings.globalCaptureHotkey ?? 'CommandOrControl+Shift+A'}
                      onChange={(event) =>
                        updateSettings({ globalCaptureHotkey: event.target.value })
                      }
                      data-testid="input-global-capture-hotkey"
                      placeholder="CommandOrControl+Shift+A"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5
                        font-mono text-xs focus:border-blue-500 focus:outline-none
                        dark:border-slate-700 dark:bg-slate-950"
                    />
                  </label>
                </div>

                {/* Application Updates */}
                <div
                  className="space-y-3 rounded-xl border border-slate-200 p-3.5
                    dark:border-slate-800"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <RefreshCw className="h-3.5 w-3.5 text-blue-500" />
                      <p className="font-semibold text-slate-800 dark:text-slate-100">
                        Application Updates
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={updaterStatus?.state === 'checking'}
                      onClick={() => checkForUpdates()}
                      data-testid="btn-check-updates"
                      className="rounded-lg border border-slate-300 px-2.5 py-1 font-medium
                        text-slate-700 hover:bg-slate-100 disabled:opacity-50
                        dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      Check for Updates
                    </button>
                  </div>

                  <label
                    htmlFor="setting-auto-updates"
                    className="flex cursor-pointer items-center justify-between"
                  >
                    <span>Automatically check for updates on startup</span>
                    <input
                      id="setting-auto-updates"
                      type="checkbox"
                      data-testid="toggle-auto-updates"
                      checked={Boolean(config.settings.autoCheckUpdates)}
                      onChange={(event) =>
                        updateSettings({ autoCheckUpdates: event.target.checked })
                      }
                    />
                  </label>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p
                      data-testid="updater-status-text"
                      className="text-[11px] text-slate-500 dark:text-slate-400"
                    >
                      {formatUpdaterStatus(updaterStatus)}
                    </p>
                    {updaterStatus?.state === 'available' && (
                      <button
                        type="button"
                        onClick={() => downloadUpdate()}
                        data-testid="btn-download-update"
                        className="rounded-lg bg-blue-600 px-2.5 py-1 font-semibold text-white
                          hover:bg-blue-500"
                      >
                        Download Update
                      </button>
                    )}
                    {updaterStatus?.state === 'downloaded' && (
                      <button
                        type="button"
                        onClick={() => installUpdate()}
                        data-testid="btn-install-update"
                        className="rounded-lg bg-emerald-600 px-2.5 py-1 font-semibold text-white
                          hover:bg-emerald-500"
                      >
                        Restart &amp; Install
                      </button>
                    )}
                  </div>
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

                {/* Shared Session Profiles (SSO) */}
                <div
                  data-testid="session-profiles-section"
                  className="space-y-3 rounded-xl border border-slate-200 p-3.5
                    dark:border-slate-800"
                >
                  <div className="flex items-center gap-2">
                    <Users className="h-3.5 w-3.5 text-blue-500" />
                    <p className="font-semibold text-slate-800 dark:text-slate-100">
                      Shared Session Profiles (SSO)
                    </p>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Group services into a shared cookie/SSO session and optional shared proxy.
                  </p>

                  <form onSubmit={handleCreateProfile} className="space-y-2">
                    <div className="flex gap-2">
                      <input
                        type="color"
                        value={newProfileColor}
                        onChange={(event) => setNewProfileColor(event.target.value)}
                        aria-label="Profile color"
                        data-testid="input-new-profile-color"
                        className="h-8 w-10 cursor-pointer rounded-lg border border-slate-300
                          bg-white p-0.5 dark:border-slate-700 dark:bg-slate-950"
                      />
                      <input
                        type="text"
                        value={newProfileName}
                        onChange={(event) => setNewProfileName(event.target.value)}
                        placeholder="New profile name (e.g. Corp Google SSO)..."
                        aria-label="New session profile name"
                        data-testid="input-new-profile-name"
                        className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5
                          focus:border-blue-500 focus:outline-none dark:border-slate-700
                          dark:bg-slate-950"
                      />
                      <button
                        type="submit"
                        data-testid="btn-add-profile"
                        className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3
                          py-1.5 font-semibold text-white hover:bg-blue-500"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add Profile</span>
                      </button>
                    </div>

                    <label
                      htmlFor="new-profile-use-proxy"
                      className="flex cursor-pointer items-center gap-2 text-[11px] text-slate-600
                        dark:text-slate-300"
                    >
                      <input
                        id="new-profile-use-proxy"
                        type="checkbox"
                        checked={newProfileUseProxy}
                        onChange={(event) => setNewProfileUseProxy(event.target.checked)}
                      />
                      <span>Attach custom proxy to this profile</span>
                    </label>

                    {newProfileUseProxy && (
                      <div className="grid grid-cols-4 gap-2">
                        <select
                          aria-label="Profile proxy protocol"
                          value={newProfileProxyProtocol}
                          onChange={(event) =>
                            setNewProfileProxyProtocol(event.target.value as ProxyProtocol)
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs
                            dark:border-slate-700 dark:bg-slate-950"
                        >
                          <option value="http">HTTP</option>
                          <option value="https">HTTPS</option>
                          <option value="socks4">SOCKS4</option>
                          <option value="socks5">SOCKS5</option>
                        </select>
                        <input
                          type="text"
                          value={newProfileProxyHost}
                          onChange={(event) => setNewProfileProxyHost(event.target.value)}
                          placeholder="Proxy host"
                          aria-label="Profile proxy host"
                          className="col-span-2 rounded-lg border border-slate-300 bg-white px-2
                            py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                        />
                        <input
                          type="number"
                          min={1}
                          max={65535}
                          value={newProfileProxyPort}
                          onChange={(event) => setNewProfileProxyPort(event.target.value)}
                          placeholder="Port"
                          aria-label="Profile proxy port"
                          className="rounded-lg border border-slate-300 bg-white px-2 py-1
                            font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                        />
                      </div>
                    )}
                  </form>

                  {(config.profiles ?? []).length > 0 ? (
                    <div className="space-y-1.5">
                      {(config.profiles ?? []).map((profile) => (
                        <div
                          key={profile.id}
                          data-testid={`profile-row-${profile.id}`}
                          className="flex items-center justify-between rounded-lg bg-slate-50
                            px-2.5 py-1.5 dark:bg-slate-950/60"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{ backgroundColor: profile.color ?? '#2563EB' }}
                            />
                            <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                              {profile.name}
                            </span>
                            {profile.proxy?.mode === 'custom' && (
                              <span
                                className="rounded bg-slate-200 px-1.5 py-0.5 font-mono
                                  text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                              >
                                {`${profile.proxy.protocol}://${profile.proxy.host}:${profile.proxy.port}`}
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => deleteSessionProfile(profile.id)}
                            aria-label={`Delete profile ${profile.name}`}
                            data-testid={`btn-delete-profile-${profile.id}`}
                            className="rounded p-1 text-rose-500 hover:bg-rose-500/15"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-400">
                      No shared profiles yet. Services default to isolated private sessions.
                    </p>
                  )}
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

                {/* Smart Hibernation */}
                <div
                  data-testid="smart-hibernation-section"
                  className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800"
                >
                  <div className="flex items-center gap-2">
                    <BedDouble className="h-4 w-4 text-blue-500" />
                    <p className="font-semibold text-slate-800 dark:text-slate-100">
                      Smart Hibernation
                    </p>
                  </div>

                  <label
                    htmlFor="setting-smart-hibernation"
                    className="flex cursor-pointer items-center justify-between"
                  >
                    <span>Enable automatic background hibernation</span>
                    <input
                      id="setting-smart-hibernation"
                      type="checkbox"
                      data-testid="toggle-smart-hibernation"
                      checked={smartHibernation.enabled}
                      onChange={(event) =>
                        updateSmartHibernation({ enabled: event.target.checked })
                      }
                    />
                  </label>

                  <label
                    htmlFor="setting-default-hibernation-mins"
                    className="flex items-center justify-between gap-3"
                  >
                    <span>Default idle timeout (minutes)</span>
                    <input
                      id="setting-default-hibernation-mins"
                      type="number"
                      min={1}
                      max={1440}
                      value={smartHibernation.defaultIdleMinutes}
                      onChange={(event) =>
                        updateSmartHibernation({
                          defaultIdleMinutes: Math.min(
                            1440,
                            Math.max(1, Number(event.target.value) || 1),
                          ),
                        })
                      }
                      data-testid="input-default-hibernation-mins"
                      className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1
                        text-right dark:border-slate-700 dark:bg-slate-950"
                    />
                  </label>

                  <label
                    htmlFor="setting-protect-unread"
                    className="flex cursor-pointer items-center justify-between"
                  >
                    <span>Protect services with unread direct messages</span>
                    <input
                      id="setting-protect-unread"
                      type="checkbox"
                      data-testid="toggle-protect-unread"
                      checked={smartHibernation.protectUnreadDirect}
                      onChange={(event) =>
                        updateSmartHibernation({ protectUnreadDirect: event.target.checked })
                      }
                    />
                  </label>

                  <div className="space-y-1.5">
                    <p className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Exempt platforms (never auto-hibernate)
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {SERVICE_CATALOG.map((recipe) => {
                        const isExempt = smartHibernation.exemptRecipeIds.includes(recipe.id);
                        return (
                          <button
                            key={recipe.id}
                            type="button"
                            aria-pressed={isExempt}
                            onClick={() => toggleExemptRecipe(recipe.id)}
                            data-testid={`exempt-recipe-${recipe.id}`}
                            className={`rounded-full border px-2.5 py-1 text-[11px] font-medium
                              transition ${
                                isExempt
                                  ? 'border-blue-500 bg-blue-500/15 text-blue-700 dark:text-blue-300'
                                  : 'border-slate-200 text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:text-slate-300'
                              }`}
                          >
                            {recipe.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Workspace Work Hours & Focus Mode */}
                <div
                  data-testid="workspace-work-hours-section"
                  className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800"
                >
                  <div className="flex items-center gap-2">
                    <Clock className="h-4 w-4 text-violet-500" />
                    <p className="font-semibold text-slate-800 dark:text-slate-100">
                      Workspace Work Hours &amp; Focus Mode
                    </p>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Define active work hours per workspace. Outside work hours, quiet mode
                    suppresses notifications and hides unread badges.
                  </p>

                  <div className="space-y-3">
                    {config.workspaces.map((ws) => {
                      const schedule: WorkspaceSchedule = {
                        ...DEFAULT_WORK_SCHEDULE,
                        ...(ws.workSchedule ?? {}),
                      };
                      const focusOverride: WorkspaceFocusOverride = ws.focusOverride ?? 'auto';
                      const quietNow = isWorkspaceInQuietHours(ws);

                      const patchSchedule = (patch: Partial<WorkspaceSchedule>): void => {
                        updateWorkspaceSchedule(ws.id, { ...schedule, ...patch });
                      };

                      const toggleDay = (dayIndex: number): void => {
                        const exists = schedule.days.includes(dayIndex);
                        const nextDays = exists
                          ? schedule.days.filter((d) => d !== dayIndex)
                          : [...schedule.days, dayIndex].sort((a, b) => a - b);
                        patchSchedule({ days: nextDays });
                      };

                      return (
                        <div
                          key={ws.id}
                          className="space-y-2.5 rounded-xl border border-slate-200 p-3
                            dark:border-slate-800"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <span>{ws.icon}</span>
                              <span className="font-semibold text-slate-800 dark:text-slate-100">
                                {ws.name}
                              </span>
                              {quietNow && (
                                <span
                                  className="rounded-full bg-indigo-500/15 px-2 py-0.5 text-[10px]
                                    font-medium text-indigo-600 dark:text-indigo-300"
                                >
                                  🌙 Quiet
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-2">
                              <select
                                aria-label={`Focus override for ${ws.name}`}
                                data-testid={`select-focus-override-${ws.id}`}
                                value={focusOverride}
                                onChange={(event) =>
                                  setWorkspaceFocusOverride(
                                    ws.id,
                                    event.target.value as WorkspaceFocusOverride,
                                  )
                                }
                                className="rounded-lg border border-slate-300 bg-white px-2 py-1
                                  text-[11px] dark:border-slate-700 dark:bg-slate-950"
                              >
                                <option value="auto">Auto (Schedule)</option>
                                <option value="force-active">Force Active</option>
                                <option value="force-quiet">Force Quiet</option>
                              </select>

                              <label
                                htmlFor={`work-hours-enabled-${ws.id}`}
                                className="flex cursor-pointer items-center gap-1.5 text-[11px]"
                              >
                                <span>Schedule</span>
                                <input
                                  id={`work-hours-enabled-${ws.id}`}
                                  type="checkbox"
                                  data-testid={`toggle-work-hours-${ws.id}`}
                                  checked={schedule.enabled}
                                  onChange={(event) =>
                                    patchSchedule({ enabled: event.target.checked })
                                  }
                                />
                              </label>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1">
                            {WEEKDAY_LABELS.map((label, dayIdx) => {
                              const selected = schedule.days.includes(dayIdx);
                              return (
                                <button
                                  key={label}
                                  type="button"
                                  aria-pressed={selected}
                                  onClick={() => toggleDay(dayIdx)}
                                  data-testid={`work-day-${ws.id}-${dayIdx}`}
                                  className={`rounded-full border px-2 py-0.5 text-[10px]
                                    font-medium transition ${
                                      selected
                                        ? 'border-violet-500 bg-violet-500/15 text-violet-700 dark:text-violet-300'
                                        : 'border-slate-200 text-slate-500 hover:border-slate-300 dark:border-slate-700 dark:text-slate-400'
                                    }`}
                                >
                                  {label}
                                </button>
                              );
                            })}
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <label
                              htmlFor={`work-start-${ws.id}`}
                              className="flex items-center justify-between gap-2 text-[11px]"
                            >
                              <span className="text-slate-500">Start</span>
                              <input
                                id={`work-start-${ws.id}`}
                                type="time"
                                value={schedule.startTime}
                                onChange={(event) =>
                                  patchSchedule({ startTime: event.target.value })
                                }
                                data-testid={`input-work-start-${ws.id}`}
                                className="rounded border border-slate-300 bg-white px-2 py-0.5
                                  text-xs dark:border-slate-700 dark:bg-slate-950"
                              />
                            </label>
                            <label
                              htmlFor={`work-end-${ws.id}`}
                              className="flex items-center justify-between gap-2 text-[11px]"
                            >
                              <span className="text-slate-500">End</span>
                              <input
                                id={`work-end-${ws.id}`}
                                type="time"
                                value={schedule.endTime}
                                onChange={(event) => patchSchedule({ endTime: event.target.value })}
                                data-testid={`input-work-end-${ws.id}`}
                                className="rounded border border-slate-300 bg-white px-2 py-0.5
                                  text-xs dark:border-slate-700 dark:bg-slate-950"
                              />
                            </label>
                          </div>

                          <div className="flex flex-wrap items-center gap-4 text-[11px]">
                            <label
                              htmlFor={`work-suppress-${ws.id}`}
                              className="flex cursor-pointer items-center gap-1.5"
                            >
                              <input
                                id={`work-suppress-${ws.id}`}
                                type="checkbox"
                                data-testid={`toggle-work-suppress-${ws.id}`}
                                checked={schedule.suppressNotifications}
                                onChange={(event) =>
                                  patchSchedule({ suppressNotifications: event.target.checked })
                                }
                              />
                              <span>Suppress notifications</span>
                            </label>

                            <label
                              htmlFor={`work-hide-badges-${ws.id}`}
                              className="flex cursor-pointer items-center gap-1.5"
                            >
                              <input
                                id={`work-hide-badges-${ws.id}`}
                                type="checkbox"
                                data-testid={`toggle-work-hide-badges-${ws.id}`}
                                checked={schedule.hideBadges}
                                onChange={(event) =>
                                  patchSchedule({ hideBadges: event.target.checked })
                                }
                              />
                              <span>Hide unread badges</span>
                            </label>
                          </div>
                        </div>
                      );
                    })}
                  </div>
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

                {/* Site Permissions */}
                <div
                  data-testid="site-permissions-section"
                  className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800"
                >
                  <div className="flex items-center justify-between">
                    <p className="font-semibold text-slate-800 dark:text-slate-100">
                      Site Permissions (Mic, Camera &amp; Clipboard)
                    </p>
                    <button
                      type="button"
                      disabled={originPermissions.length === 0}
                      onClick={() => clearOriginPermissions()}
                      data-testid="btn-clear-permissions"
                      className="rounded-lg border border-slate-300 px-2.5 py-1 text-[11px]
                        font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-40
                        dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      Clear All
                    </button>
                  </div>

                  {originPermissions.length === 0 ? (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      No custom site permissions recorded yet.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {originPermissions.map((record) => (
                        <div
                          key={`${record.origin}:${record.permission}`}
                          className="flex items-center justify-between gap-2 rounded-lg border
                            border-slate-200 px-3 py-2 dark:border-slate-800"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-slate-800 dark:text-slate-100">
                              {record.origin}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              {`${record.permission} · ${record.decision}`}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => revokeOriginPermission(record.origin, record.permission)}
                            data-testid="btn-revoke-permission"
                            className="shrink-0 rounded-md border border-rose-300 px-2 py-1
                              text-[11px] font-medium text-rose-600 hover:bg-rose-500/10
                              dark:border-rose-800 dark:text-rose-400"
                          >
                            Revoke
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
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
