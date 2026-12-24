import React, { useEffect, useState } from 'react';
import {
  BedDouble,
  Camera,
  Download,
  Lock,
  RefreshCw,
  Settings,
  Shield,
  Upload,
  X,
} from 'lucide-react';
import {
  SERVICE_CATALOG,
  type RecipeId,
  type SmartHibernationSettings,
  type StartupLoadMode,
  type UpdaterStatus,
} from '@onechat/shared';
import { useAppStore, type SettingsTabType } from '../stores/useAppStore';
import { NotificationSettingsPanel } from './NotificationSettingsPanel';
import { useTranslation } from '../lib/i18n';

type SettingsTab = SettingsTabType;

/** RAM budgets offered for all chat apps together. */
const MEMORY_LIMIT_OPTIONS_MB = [500, 800, 1000, 1500, 2000, 3000];

/** Tray sleep delays offered in minutes. */
const TRAY_SLEEP_OPTIONS_MINUTES = [5, 15, 30, 60];

const UPDATE_ERRORS_VI: Record<string, string> = {
  'The update release source is unavailable or inaccessible.':
    'Không truy cập được nguồn phát hành bản cập nhật.',
  'The update request failed. Please try again later.':
    'Yêu cầu cập nhật thất bại. Hãy thử lại sau.',
  'Portable update or checksum is missing from this release.':
    'Bản phát hành thiếu tệp portable hoặc mã kiểm tra SHA-256.',
  'Invalid portable update checksum.': 'Mã kiểm tra SHA-256 của bản portable không hợp lệ.',
  'Portable update checksum mismatch.': 'Tệp portable tải về không khớp mã kiểm tra SHA-256.',
  'Invalid stable release version.': 'Số phiên bản phát hành không hợp lệ.',
  'Invalid stable release.': 'Thông tin bản phát hành không hợp lệ.',
  'Invalid release download URL.': 'Địa chỉ tải bản cập nhật không hợp lệ.',
  'Download the update first.': 'Hãy tải bản cập nhật trước.',
  'Check for an update first.': 'Hãy kiểm tra bản cập nhật trước.',
  'Cannot write to the portable executable folder.':
    'Không có quyền ghi vào thư mục chứa tệp portable.',
};

function formatUpdaterStatus(status: UpdaterStatus | null, language: 'en' | 'vi'): string {
  if (language === 'en') {
    if (!status) return 'No update information.';
    switch (status.state) {
      case 'checking':
        return 'Checking for updates...';
      case 'available':
        return `Version ${status.availableVersion ?? ''} is available.`;
      case 'not-available':
        return `You are up to date (v${status.currentVersion}).`;
      case 'downloading':
        return `Downloading update (${Math.round(status.progressPercent ?? 0)}%)...`;
      case 'downloaded':
        return `Version ${status.availableVersion ?? ''} is ready to install.`;
      case 'unsupported':
        return status.message ?? 'Automatic updates are unavailable in this build.';
      case 'error':
        return status.message ?? 'Update check failed.';
      default:
        return `Current version v${status.currentVersion}`;
    }
  }
  if (!status) {
    return 'Chưa có thông tin phiên bản.';
  }
  switch (status.state) {
    case 'checking':
      return 'Đang kiểm tra bản cập nhật...';
    case 'available':
      return `Đã có phiên bản mới v${status.availableVersion ?? 'mới'}.`;
    case 'not-available':
      return `Bạn đang dùng phiên bản mới nhất (v${status.currentVersion}).`;
    case 'downloading':
      return `Đang tải bản cập nhật (${Math.round(status.progressPercent ?? 0)}%)...`;
    case 'downloaded':
      return `Phiên bản v${status.availableVersion ?? 'mới'} đã sẵn sàng để cài đặt.`;
    case 'unsupported':
      return 'Tự động cập nhật không khả dụng trên bản dựng này.';
    case 'error':
      return UPDATE_ERRORS_VI[status.message ?? ''] ?? 'Cập nhật thất bại. Hãy thử lại sau.';
    case 'idle':
    default:
      return `Phiên bản hiện tại v${status.currentVersion}`;
  }
}

/**
 * Streamlined Settings modal with 3 Vietnamese tabs:
 * Khóa PIN & Bảo mật, Cập nhật & Hệ thống, and Sao lưu.
 */
export function SettingsModal(): React.ReactElement {
  const t = useTranslation();
  const config = useAppStore((s) => s.config);
  const originPermissions = useAppStore((s) => s.originPermissions);
  const updaterStatus = useAppStore((s) => s.updaterStatus);
  const tab = useAppStore((s) => s.settingsTab);
  const setTab = useAppStore((s) => s.setSettingsTab);
  const closeModal = useAppStore((s) => s.closeModal);
  const openModal = useAppStore((s) => s.openModal);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const applyHibernationMinutesToAll = useAppStore((s) => s.applyHibernationMinutesToAll);
  const setPin = useAppStore((s) => s.setPin);
  const disablePin = useAppStore((s) => s.disablePin);
  const revokeOriginPermission = useAppStore((s) => s.revokeOriginPermission);
  const clearOriginPermissions = useAppStore((s) => s.clearOriginPermissions);
  const checkForUpdates = useAppStore((s) => s.checkForUpdates);
  const downloadUpdate = useAppStore((s) => s.downloadUpdate);
  const installUpdate = useAppStore((s) => s.installUpdate);
  const exportBackup = useAppStore((s) => s.exportBackup);
  const importBackup = useAppStore((s) => s.importBackup);

  const [confirmInstall, setConfirmInstall] = useState(false);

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

  const handleEnablePin = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (pinInput.trim().length < 4) {
      setPinFeedback(t('PIN must be at least 4 characters.'));
      return;
    }
    if (pinInput !== pinConfirm) {
      setPinFeedback(t('PIN confirmation does not match.'));
      return;
    }
    const ok = await setPin(pinInput);
    if (ok) {
      setPinInput('');
      setPinConfirm('');
      setPinFeedback(t('App lock PIN saved.'));
    } else {
      setPinFeedback(t('Could not set the PIN.'));
    }
  };

  const handleDisablePin = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    const ok = await disablePin(currentPinInput);
    if (ok) {
      setCurrentPinInput('');
      setPinFeedback(t('App lock PIN disabled.'));
    } else {
      setPinFeedback(t('Current PIN is incorrect.'));
    }
  };

  const handleExportBackup = async (): Promise<void> => {
    const result = await exportBackup();
    if (result.ok) {
      const targetPath = result.filePath ? `: ${result.filePath}` : '';
      setBackupFeedback(
        `${t('Backup exported')}${targetPath}. ${t('The PIN is not included in the backup.')}`,
      );
    } else if (!result.cancelled) {
      setBackupFeedback(`${t('Backup export failed')}: ${result.error ?? t('Unknown error')}`);
    }
  };

  const handleImportBackup = async (): Promise<void> => {
    const result = await importBackup();
    if (result.ok) {
      setBackupFeedback(t('Backup restored successfully.'));
    } else if (!result.cancelled) {
      setBackupFeedback(`${t('Backup restore failed')}: ${result.error ?? t('Unknown error')}`);
    }
  };

  const smartHibernation: SmartHibernationSettings = {
    enabled: config.settings.smartHibernation?.enabled ?? true,
    defaultIdleMinutes: config.settings.smartHibernation?.defaultIdleMinutes ?? 30,
    exemptRecipeIds: config.settings.smartHibernation?.exemptRecipeIds ?? [],
    exemptServiceIds: config.settings.smartHibernation?.exemptServiceIds ?? [],
    protectUnreadDirect: config.settings.smartHibernation?.protectUnreadDirect ?? false,
    memoryLimitMb: config.settings.smartHibernation?.memoryLimitMb ?? 0,
    sleepInTrayMinutes: config.settings.smartHibernation?.sleepInTrayMinutes ?? 0,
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
    { id: 'security', label: t('PIN & Security') },
    { id: 'general', label: t('Updates & System') },
    { id: 'notifications', label: t('Notifications') },
    { id: 'backup', label: t('Backup') },
  ];

  const themeLabels: Record<'dark' | 'light' | 'system', string> = {
    dark: t('Dark'),
    light: t('Light'),
    system: t('System'),
  };

  return (
    <div
      className="animate-backdrop-in fixed inset-0 z-50 flex items-center justify-center
        bg-slate-950/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={t('Settings')}
      data-testid="modal-settings"
    >
      <button
        type="button"
        aria-label={t('Close settings backdrop')}
        onClick={closeModal}
        className="fixed inset-0 cursor-default bg-transparent"
      />
      <div
        className="animate-modal-in relative z-10 flex h-[540px] w-full max-w-2xl flex-col
          overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl
          dark:border-slate-700 dark:bg-slate-900"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Settings className="h-4 w-4 text-blue-500" />
            <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
              {t('Settings')}
            </h2>
          </div>
          <button
            type="button"
            onClick={closeModal}
            aria-label={t('Close settings')}
            data-testid="btn-close-settings"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body with 3 Sidebar Tabs */}
        <div className="flex flex-1 overflow-hidden">
          <nav
            className="w-44 shrink-0 space-y-1 border-r border-slate-200 bg-slate-50/70 p-2.5
              text-xs dark:border-slate-800 dark:bg-slate-950/60"
            aria-label={t('Settings sections')}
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
            {/* SECURITY / APP LOCK TAB */}
            {tab === 'security' && (
              <div className="space-y-4">
                <div className="flex items-center gap-2">
                  <Shield className="h-4 w-4 text-emerald-500" />
                  <p className="font-semibold text-slate-800 dark:text-slate-100">
                    {t('Lock the app with a PIN')}
                  </p>
                </div>

                {!config.settings.appLockEnabled ? (
                  <form
                    onSubmit={(event) => handleEnablePin(event)}
                    className="space-y-3 rounded-xl border border-slate-200 p-3.5
                      dark:border-slate-800"
                  >
                    <label htmlFor="pin-new" className="block font-medium">
                      <span className="mb-1 block">{t('New PIN (at least 4 characters)')}</span>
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
                      <span className="mb-1 block">{t('Confirm PIN')}</span>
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
                      <span>{t('Enable PIN lock')}</span>
                    </button>
                  </form>
                ) : (
                  <form
                    onSubmit={(event) => handleDisablePin(event)}
                    className="space-y-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5
                      p-3.5"
                  >
                    <p className="font-medium text-emerald-700 dark:text-emerald-300">
                      {t('PIN lock is enabled.')}
                    </p>
                    <label htmlFor="pin-current" className="block font-medium">
                      <span className="mb-1 block">{t('Enter current PIN to disable')}</span>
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
                      {t('Disable PIN lock')}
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
                      {t('Site permissions (Microphone, Camera & Clipboard)')}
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
                      {t('Clear all')}
                    </button>
                  </div>

                  {originPermissions.length === 0 ? (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {t('No site permissions saved.')}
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
                              {`${record.permission} · ${record.decision === 'allow' ? t('Allow') : t('Deny')}`}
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
                            {t('Revoke')}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* GENERAL / UPDATES & SYSTEM TAB */}
            {tab === 'general' && (
              <div className="space-y-4">
                <label className="flex items-center justify-between" htmlFor="setting-language">
                  <span>{t('Language')}</span>
                  <select
                    id="setting-language"
                    data-testid="setting-language"
                    value={config.settings.language ?? 'en'}
                    onChange={(event) =>
                      updateSettings({ language: event.target.value as 'en' | 'vi' })
                    }
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="en" lang="en">
                      English
                    </option>
                    <option value="vi" lang="vi">
                      Tiếng Việt
                    </option>
                  </select>
                </label>
                <div className="flex items-center justify-between">
                  <span className="text-slate-600 dark:text-slate-300">
                    {t('New here? Take the quick tour again.')}
                  </span>
                  <button
                    type="button"
                    data-testid="btn-show-onboarding"
                    onClick={() => openModal('onboarding')}
                    className="rounded-lg border border-slate-300 px-2.5 py-1 font-medium hover:bg-slate-100
                      dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    {t('Show welcome guide')}
                  </button>
                </div>
                <div>
                  <p className="mb-2 font-semibold text-slate-800 dark:text-slate-100">
                    {t('Appearance')}
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {(['dark', 'light', 'system'] as const).map((themeOption) => (
                      <button
                        key={themeOption}
                        type="button"
                        onClick={() => updateSettings({ theme: themeOption })}
                        data-testid={`btn-theme-${themeOption}`}
                        className={`rounded-xl border px-3 py-2 font-medium transition ${
                          config.settings.theme === themeOption
                            ? 'border-blue-500 bg-blue-500/15 text-blue-700 dark:text-blue-300'
                            : 'border-slate-200 hover:border-slate-300 dark:border-slate-700'
                        }`}
                      >
                        {themeLabels[themeOption]}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2.5 border-t border-slate-200 pt-4 dark:border-slate-800">
                  <label
                    htmlFor="setting-tray"
                    className="flex cursor-pointer items-center justify-between"
                  >
                    <span>{t('Minimize to system tray on close')}</span>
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
                    <span>{t('Launch OneChatApp on startup')}</span>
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
                    htmlFor="setting-startup-load"
                    className="flex items-center justify-between gap-3"
                  >
                    <span>
                      <span className="block">{t('Apps to load when OneChatApp opens')}</span>
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                        {t(
                          'Other apps stay asleep and get no notifications until you open them. Applies from the next start.',
                        )}
                      </span>
                    </span>
                    <select
                      id="setting-startup-load"
                      data-testid="setting-startup-load"
                      value={config.settings.startupLoadMode ?? 'visible'}
                      onChange={(event) =>
                        updateSettings({ startupLoadMode: event.target.value as StartupLoadMode })
                      }
                      className="shrink-0 rounded-lg border border-slate-300 bg-white px-2 py-1
                        dark:border-slate-700 dark:bg-slate-950"
                    >
                      <option value="visible">{t('All split panes')}</option>
                      <option value="main">{t('Main app only')}</option>
                      <option value="none">{t('Nothing (all asleep)')}</option>
                    </select>
                  </label>

                  <label
                    htmlFor="setting-spellcheck"
                    className="flex cursor-pointer items-center justify-between"
                  >
                    <span>{t('Check spelling in text fields')}</span>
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
                    <span>{t('Organize downloads by app')}</span>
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
                    <span>{t('Enable local HTTPS LAN sync (Android)')}</span>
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
                    <span>{t('Open internal links in OneChatApp')}</span>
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

                {/* Smart Hibernation */}
                <div
                  data-testid="smart-hibernation-section"
                  className="space-y-3 rounded-xl border border-slate-200 p-3.5
                    dark:border-slate-800"
                >
                  <div className="flex items-center gap-2">
                    <BedDouble className="h-4 w-4 text-blue-500" />
                    <p className="font-semibold text-slate-800 dark:text-slate-100">
                      {t('Smart hibernation')}
                    </p>
                  </div>

                  <label
                    htmlFor="setting-smart-hibernation"
                    className="flex cursor-pointer items-center justify-between"
                  >
                    <span>{t('Automatically hibernate background apps')}</span>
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
                    <span>{t('Default idle time (minutes)')}</span>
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

                  <div className="flex items-center justify-between gap-3">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {t('New apps use this time. Apps set to 0 minutes never sleep and are kept.')}
                    </p>
                    <button
                      type="button"
                      data-testid="btn-apply-hibernation-all"
                      onClick={() =>
                        applyHibernationMinutesToAll(smartHibernation.defaultIdleMinutes)
                      }
                      className="shrink-0 rounded-lg border border-slate-300 px-2.5 py-1 font-medium
                        hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                    >
                      {t('Apply to all apps')}
                    </button>
                  </div>

                  <label
                    htmlFor="setting-memory-limit"
                    className="flex items-center justify-between gap-3"
                  >
                    <span>
                      <span className="block">{t('RAM limit for chat apps')}</span>
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                        {t('Above it, the apps you have not used for longest go to sleep.')}
                      </span>
                    </span>
                    <select
                      id="setting-memory-limit"
                      data-testid="setting-memory-limit"
                      disabled={!smartHibernation.enabled}
                      value={smartHibernation.memoryLimitMb}
                      onChange={(event) =>
                        updateSmartHibernation({ memoryLimitMb: Number(event.target.value) })
                      }
                      className="shrink-0 rounded-lg border border-slate-300 bg-white px-2 py-1
                        disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950"
                    >
                      <option value={0}>{t('No limit')}</option>
                      {MEMORY_LIMIT_OPTIONS_MB.map((mb) => (
                        <option key={mb} value={mb}>
                          {mb} MB
                        </option>
                      ))}
                    </select>
                  </label>

                  <label
                    htmlFor="setting-tray-sleep"
                    className="flex items-center justify-between gap-3"
                  >
                    <span>
                      <span className="block">{t('Sleep while in the tray')}</span>
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                        {t('Also covers apps in open panes; they wake when you open the window.')}
                      </span>
                    </span>
                    <select
                      id="setting-tray-sleep"
                      data-testid="setting-tray-sleep"
                      disabled={!smartHibernation.enabled}
                      value={smartHibernation.sleepInTrayMinutes}
                      onChange={(event) =>
                        updateSmartHibernation({ sleepInTrayMinutes: Number(event.target.value) })
                      }
                      className="shrink-0 rounded-lg border border-slate-300 bg-white px-2 py-1
                        disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950"
                    >
                      <option value={0}>{t('Never')}</option>
                      {TRAY_SLEEP_OPTIONS_MINUTES.map((minutes) => (
                        <option key={minutes} value={minutes}>
                          {t('After {minutes} minutes').replace('{minutes}', String(minutes))}
                        </option>
                      ))}
                    </select>
                  </label>

                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {t('Sleeping apps do not report new messages until you open them.')}
                  </p>

                  <label
                    htmlFor="setting-protect-unread"
                    className="flex cursor-pointer items-center justify-between"
                  >
                    <span>{t('Keep apps with unread messages active')}</span>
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
                      {t('Exceptions (never automatically hibernate)')}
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

                {/* Global Media Capture Hotkey */}
                <div
                  className="space-y-3 rounded-xl border border-slate-200 p-3.5
                    dark:border-slate-800"
                  data-testid="global-capture-section"
                >
                  <div className="flex items-center gap-2">
                    <Camera className="h-3.5 w-3.5 text-blue-500" />
                    <p className="font-semibold text-slate-800 dark:text-slate-100">
                      {t('Global clipboard capture shortcut')}
                    </p>
                  </div>

                  <label
                    htmlFor="setting-global-capture"
                    className="flex cursor-pointer items-center justify-between"
                  >
                    <span>{t('Enable global capture and send shortcut')}</span>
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
                      {t('Global shortcut')}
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
                        {t('Application updates')}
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
                      {t('Check for updates')}
                    </button>
                  </div>

                  <label
                    htmlFor="setting-auto-updates"
                    className="flex cursor-pointer items-center justify-between"
                  >
                    <span>{t('Automatically check for updates at startup')}</span>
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

                  {updaterStatus?.state === 'downloading' && (
                    <div className="space-y-1" data-testid="updater-progress-bar">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                        <div
                          className="h-full rounded-full bg-blue-600 transition-[width] duration-150"
                          style={{
                            width: `${Math.min(100, Math.max(4, Math.round(updaterStatus.progressPercent ?? 0)))}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p
                      data-testid="updater-status-text"
                      className="text-[11px] text-slate-500 dark:text-slate-400"
                    >
                      {formatUpdaterStatus(updaterStatus, config.settings.language ?? 'en')}
                    </p>
                    {(updaterStatus?.state === 'available' ||
                      (updaterStatus?.state === 'error' &&
                        Boolean(updaterStatus.availableVersion))) && (
                      <button
                        type="button"
                        onClick={() => downloadUpdate()}
                        data-testid="btn-download-update"
                        className="rounded-lg bg-blue-600 px-2.5 py-1 font-semibold text-white
                          hover:bg-blue-500"
                      >
                        {t('Download update')}
                      </button>
                    )}
                    {updaterStatus?.state === 'downloaded' && !confirmInstall && (
                      <button
                        type="button"
                        onClick={() => setConfirmInstall(true)}
                        data-testid="btn-install-update"
                        className="rounded-lg bg-emerald-600 px-2.5 py-1 font-semibold text-white
                          hover:bg-emerald-500"
                      >
                        {t('Restart & install')}
                      </button>
                    )}
                    {updaterStatus?.state === 'downloaded' && confirmInstall && (
                      <div className="flex flex-wrap items-center gap-2">
                        <span>{t('Install the downloaded update and restart OneChatApp?')}</span>
                        <button
                          type="button"
                          onClick={() => installUpdate()}
                          className="rounded-lg bg-emerald-600 px-2.5 py-1 font-semibold text-white"
                        >
                          {t('Confirm installation')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmInstall(false)}
                          className="rounded-lg border px-2.5 py-1"
                        >
                          {t('Cancel')}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* NOTIFICATIONS TAB */}
            {tab === 'notifications' && <NotificationSettingsPanel />}

            {/* BACKUP TAB */}
            {tab === 'backup' && (
              <div className="space-y-3">
                <p className="font-semibold text-slate-800 dark:text-slate-100">
                  {t('JSON backup & restore')}
                </p>
                <p className="text-slate-500 dark:text-slate-400">
                  {t(
                    'Export workspaces, apps, snippets and settings to a JSON file. The app lock PIN is never included in the backup.',
                  )}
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
                    <span>{t('Export JSON backup')}</span>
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
                    <span>{t('Import JSON backup')}</span>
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
