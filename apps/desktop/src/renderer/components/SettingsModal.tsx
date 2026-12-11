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
  type UpdaterStatus,
} from '@onechat/shared';
import { useAppStore } from '../stores/useAppStore';

type SettingsTab = 'security' | 'general' | 'backup';

function formatUpdaterStatusVi(status: UpdaterStatus | null): string {
  if (!status) {
    return 'Chưa có thông tin phiên bản.';
  }
  switch (status.state) {
    case 'checking':
      return 'Đang kiểm tra bản cập nhật...';
    case 'available':
      return `Đã có phiên bản mới v${status.availableVersion ?? 'mới'}.`;
    case 'not-available':
      return status.message ?? `Bạn đang dùng phiên bản mới nhất (v${status.currentVersion}).`;
    case 'downloading':
      return `Đang tải bản cập nhật (${Math.round(status.progressPercent ?? 0)}%)...`;
    case 'downloaded':
      return `Phiên bản v${status.availableVersion ?? 'mới'} đã sẵn sàng để cài đặt.`;
    case 'unsupported':
      return status.message ?? 'Tự động cập nhật không khả dụng trên bản dựng này.';
    case 'error':
      return status.message ?? 'Kiểm tra cập nhật thất bại.';
    case 'idle':
    default:
      return status.message ?? `Phiên bản hiện tại v${status.currentVersion}`;
  }
}

/**
 * Streamlined Settings modal with 3 Vietnamese tabs:
 * Khóa PIN & Bảo mật, Cập nhật & Hệ thống, and Sao lưu.
 */
export function SettingsModal(): React.ReactElement {
  const config = useAppStore((s) => s.config);
  const originPermissions = useAppStore((s) => s.originPermissions);
  const updaterStatus = useAppStore((s) => s.updaterStatus);
  const closeModal = useAppStore((s) => s.closeModal);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const setPin = useAppStore((s) => s.setPin);
  const disablePin = useAppStore((s) => s.disablePin);
  const revokeOriginPermission = useAppStore((s) => s.revokeOriginPermission);
  const clearOriginPermissions = useAppStore((s) => s.clearOriginPermissions);
  const checkForUpdates = useAppStore((s) => s.checkForUpdates);
  const downloadUpdate = useAppStore((s) => s.downloadUpdate);
  const installUpdate = useAppStore((s) => s.installUpdate);
  const exportBackup = useAppStore((s) => s.exportBackup);
  const importBackup = useAppStore((s) => s.importBackup);

  const [tab, setTab] = useState<SettingsTab>('security');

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
      setPinFeedback('Mã PIN phải có ít nhất 4 ký tự.');
      return;
    }
    if (pinInput !== pinConfirm) {
      setPinFeedback('Mã PIN xác nhận không khớp.');
      return;
    }
    const ok = await setPin(pinInput);
    if (ok) {
      setPinInput('');
      setPinConfirm('');
      setPinFeedback('Đã lưu mã PIN khóa ứng dụng.');
    } else {
      setPinFeedback('Không thể thiết lập mã PIN.');
    }
  };

  const handleDisablePin = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    const ok = await disablePin(currentPinInput);
    if (ok) {
      setCurrentPinInput('');
      setPinFeedback('Đã tắt mã PIN khóa ứng dụng.');
    } else {
      setPinFeedback('Mã PIN hiện tại không đúng.');
    }
  };

  const handleExportBackup = async (): Promise<void> => {
    const result = await exportBackup();
    if (result.ok) {
      const targetPath = result.filePath ? ` tại ${result.filePath}` : '';
      setBackupFeedback(`Đã xuất bản sao lưu${targetPath} (mã PIN không được lưu trong tệp).`);
    } else if (!result.cancelled) {
      setBackupFeedback(`Xuất sao lưu thất bại: ${result.error ?? 'Lỗi không xác định'}`);
    }
  };

  const handleImportBackup = async (): Promise<void> => {
    const result = await importBackup();
    if (result.ok) {
      setBackupFeedback('Đã khôi phục bản sao lưu thành công.');
    } else if (!result.cancelled) {
      setBackupFeedback(`Khôi phục thất bại: ${result.error ?? 'Lỗi không xác định'}`);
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
    { id: 'security', label: 'Khóa PIN & Bảo mật' },
    { id: 'general', label: 'Cập nhật & Hệ thống' },
    { id: 'backup', label: 'Sao lưu' },
  ];

  const themeLabels: Record<'dark' | 'light' | 'system', string> = {
    dark: 'Tối',
    light: 'Sáng',
    system: 'Theo hệ thống',
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4
        backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Cài đặt"
      data-testid="modal-settings"
    >
      <button
        type="button"
        aria-label="Đóng nền cài đặt"
        onClick={closeModal}
        className="fixed inset-0 cursor-default bg-transparent"
      />
      <div
        className="relative z-10 flex h-[540px] w-full max-w-2xl flex-col overflow-hidden
          rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700
          dark:bg-slate-900"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Settings className="h-4 w-4 text-blue-500" />
            <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-100">Cài đặt</h2>
          </div>
          <button
            type="button"
            onClick={closeModal}
            aria-label="Đóng Cài đặt"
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
            aria-label="Mục cài đặt"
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
                    Khóa ứng dụng bằng mã PIN
                  </p>
                </div>

                {!config.settings.appLockEnabled ? (
                  <form
                    onSubmit={(event) => handleEnablePin(event)}
                    className="space-y-3 rounded-xl border border-slate-200 p-3.5
                      dark:border-slate-800"
                  >
                    <label htmlFor="pin-new" className="block font-medium">
                      <span className="mb-1 block">Mã PIN mới (tối thiểu 4 ký tự)</span>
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
                      <span className="mb-1 block">Xác nhận mã PIN</span>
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
                      <span>Bật khóa mã PIN</span>
                    </button>
                  </form>
                ) : (
                  <form
                    onSubmit={(event) => handleDisablePin(event)}
                    className="space-y-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5
                      p-3.5"
                  >
                    <p className="font-medium text-emerald-700 dark:text-emerald-300">
                      Khóa mã PIN đang được bật.
                    </p>
                    <label htmlFor="pin-current" className="block font-medium">
                      <span className="mb-1 block">Nhập mã PIN hiện tại để tắt</span>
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
                      Tắt khóa mã PIN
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
                      Quyền trang web (Mic, Camera &amp; Khay nhớ tạm)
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
                      Xóa tất cả
                    </button>
                  </div>

                  {originPermissions.length === 0 ? (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Chưa có quyền trang web nào được lưu.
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
                              {`${record.permission} · ${record.decision === 'allow' ? 'Cho phép' : 'Từ chối'}`}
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
                            Thu hồi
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
                <div>
                  <p className="mb-2 font-semibold text-slate-800 dark:text-slate-100">
                    Giao diện hiển thị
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
                    <span>Thu nhỏ xuống khay hệ thống khi đóng</span>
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
                    <span>Khởi động OneChatApp cùng hệ điều hành</span>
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
                    <span>Kiểm tra chính tả trong khung nhập</span>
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
                    <span>Phân loại tệp tải xuống theo từng ứng dụng</span>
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
                    <span>Bật đồng bộ LAN HTTPS cục bộ (Android)</span>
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
                    <span>Mở liên kết nội bộ ngay trong OneChatApp</span>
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
                      Ngủ thông minh tiết kiệm RAM
                    </p>
                  </div>

                  <label
                    htmlFor="setting-smart-hibernation"
                    className="flex cursor-pointer items-center justify-between"
                  >
                    <span>Tự động cho ứng dụng chạy nền nghỉ</span>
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
                    <span>Thời gian chờ mặc định (phút)</span>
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
                    <span>Giữ ứng dụng đang có tin nhắn chưa đọc</span>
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
                      Ngoại lệ (không tự động ngủ)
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
                      Phím tắt chụp ảnh khay nhớ tạm toàn cục
                    </p>
                  </div>

                  <label
                    htmlFor="setting-global-capture"
                    className="flex cursor-pointer items-center justify-between"
                  >
                    <span>Bật phím tắt chụp &amp; gửi nhanh toàn cục</span>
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
                      Tổ hợp phím tắt toàn cục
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
                        Cập nhật ứng dụng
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
                      Kiểm tra cập nhật
                    </button>
                  </div>

                  <label
                    htmlFor="setting-auto-updates"
                    className="flex cursor-pointer items-center justify-between"
                  >
                    <span>Tự động kiểm tra cập nhật khi khởi động</span>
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
                      {formatUpdaterStatusVi(updaterStatus)}
                    </p>
                    {updaterStatus?.state === 'available' && (
                      <button
                        type="button"
                        onClick={() => downloadUpdate()}
                        data-testid="btn-download-update"
                        className="rounded-lg bg-blue-600 px-2.5 py-1 font-semibold text-white
                          hover:bg-blue-500"
                      >
                        Tải bản cập nhật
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
                        Khởi động lại &amp; Cài đặt
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* BACKUP TAB */}
            {tab === 'backup' && (
              <div className="space-y-3">
                <p className="font-semibold text-slate-800 dark:text-slate-100">
                  Sao lưu &amp; Khôi phục cấu hình JSON
                </p>
                <p className="text-slate-500 dark:text-slate-400">
                  Xuất bàn làm việc, danh sách ứng dụng, tin nhắn mẫu và tùy chỉnh thành tệp JSON.
                  Mã PIN khóa ứng dụng không bao giờ được xuất ra tệp sao lưu.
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
                    <span>Xuất sao lưu JSON</span>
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
                    <span>Nhập sao lưu JSON</span>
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
