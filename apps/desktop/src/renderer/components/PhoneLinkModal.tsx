import React, { useEffect, useState } from 'react';
import { Copy, QrCode, RefreshCw, Settings, Smartphone, Square, Wifi, X } from 'lucide-react';
import { resolveEffectiveRecipe } from '@onechat/shared';
import { useExtraTranslation } from '../lib/extra-i18n';
import { getActiveWorkspace, getWorkspaceServices, useAppStore } from '../stores/useAppStore';

/**
 * Accessible modal guiding the user to sign into the active Desktop messaging service
 * using accounts already logged in on their Android phone — either via 1-Tap LAN QR Relay
 * or via the enlarged live Service QR / pairing code spotlight.
 */
export function PhoneLinkModal(): React.ReactElement {
  const tr = useExtraTranslation();
  const config = useAppStore((s) => s.config);
  const lanStatus = useAppStore((s) => s.lanStatus);
  const loginQrSnapshot = useAppStore((s) => s.loginQrSnapshot);
  const loginQrLoading = useAppStore((s) => s.loginQrLoading);
  const closeModal = useAppStore((s) => s.closeModal);
  const openModal = useAppStore((s) => s.openModal);
  const startLanSync = useAppStore((s) => s.startLanSync);
  const stopLanSync = useAppStore((s) => s.stopLanSync);
  const captureActiveServiceLoginQr = useAppStore((s) => s.captureActiveServiceLoginQr);
  const showToast = useAppStore((s) => s.showToast);

  const [isLanBusy, setIsLanBusy] = useState(false);

  const activeWorkspace = getActiveWorkspace(config);
  const wsServices = activeWorkspace ? getWorkspaceServices(config, activeWorkspace.id) : [];
  const activeService =
    wsServices.find((svc) => svc.id === activeWorkspace?.activeServiceId) ?? null;
  const effectiveRecipe = activeService ? resolveEffectiveRecipe(activeService) : null;

  useEffect(() => {
    const onEscape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        closeModal();
      }
    };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [closeModal]);

  const handleStartLan = async (): Promise<void> => {
    setIsLanBusy(true);
    try {
      await startLanSync();
    } finally {
      setIsLanBusy(false);
    }
  };

  const handleStopLan = async (): Promise<void> => {
    setIsLanBusy(true);
    try {
      await stopLanSync();
    } finally {
      setIsLanBusy(false);
    }
  };

  const handleCopyText = async (text: string, message: string): Promise<void> => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        // Fallback toast still confirms action in restricted environments.
      }
    }
    showToast(message);
  };

  const isLanActive = lanStatus.running && Boolean(lanStatus.pairingPayload);
  const showLanDisabledGate = !config.settings.lanSyncEnabled && !lanStatus.running;
  const lanQrImgSrc = lanStatus.qrSvg
    ? `data:image/svg+xml;utf8,${encodeURIComponent(lanStatus.qrSvg)}`
    : null;

  return (
    <div
      className="animate-backdrop-in fixed inset-0 z-50 flex items-center justify-center
        bg-slate-950/65 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={tr('Liên kết tài khoản điện thoại')}
      data-testid="modal-phone-link"
    >
      <button
        type="button"
        aria-label={tr('Đóng nền Liên kết điện thoại')}
        onClick={closeModal}
        className="fixed inset-0 cursor-default bg-transparent"
      />
      <div
        className="animate-modal-in relative z-10 flex max-h-[88vh] w-full max-w-3xl flex-col
          overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl
          dark:border-slate-700 dark:bg-slate-900"
      >
        {/* Header */}
        <div
          className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5
            dark:border-slate-800"
        >
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-600/15
                text-blue-600 dark:text-blue-400"
            >
              <Smartphone className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {tr('Liên kết tài khoản điện thoại')}
                </h2>
                {activeService && effectiveRecipe && (
                  <span
                    className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2
                      py-0.5 text-[11px] font-medium text-slate-700 dark:bg-slate-800
                      dark:text-slate-200"
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: effectiveRecipe.accentColor }}
                    />
                    {activeService.name}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {tr(
                  'Đăng nhập nhanh trên máy tính bằng các ứng dụng đã đăng nhập sẵn trên Android.',
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={closeModal}
            aria-label={tr('Đóng Liên kết điện thoại')}
            data-testid="btn-close-phone-link"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Two-column linking options */}
        <div className="grid grid-cols-1 gap-4 overflow-y-auto p-5 text-xs md:grid-cols-2">
          {/* Option 1: 1-Tap Relay via Paired OneChatApp Android */}
          <section
            className="flex flex-col justify-between rounded-xl border border-slate-200
              bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60"
            data-testid="phone-link-option-lan"
          >
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-400">
                  {tr('Cách 1 · Chuyển tiếp 1 chạm')}
                </span>
                {lanStatus.running ? (
                  <span
                    className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2
                      py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300"
                  >
                    <Wifi className="h-3 w-3" />
                    {tr('LAN đang bật')}
                  </span>
                ) : (
                  <span
                    className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-medium
                      text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                  >
                    {tr('Đang tắt')}
                  </span>
                )}
              </div>

              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {tr('OneChatApp Android đã ghép đôi (QR LAN)')}
              </h3>
              <p className="leading-relaxed text-slate-600 dark:text-slate-400">
                {tr('Ghép đôi điện thoại qua Wi-Fi nội bộ, sau đó nhấn')}{' '}
                <strong className="text-slate-800 dark:text-slate-200">
                  {tr('Xác nhận đăng nhập máy tính')}
                </strong>{' '}
                {tr(
                  'trên điện thoại để mở Telegram, Zalo hoặc Discord mà không cần giơ camera lên màn hình.',
                )}
              </p>
            </div>

            <div className="mt-4 space-y-3">
              {showLanDisabledGate && (
                <div className="space-y-2.5">
                  <p
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px]
                      text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
                    data-testid="phone-link-lan-disabled-notice"
                  >
                    {tr('Đồng bộ LAN đang tắt (bật trong Cài đặt để mở ghép đôi HTTPS cục bộ).')}
                  </p>
                  <button
                    type="button"
                    onClick={() => openModal('settings')}
                    data-testid="btn-open-settings-lan"
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl
                      border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold
                      text-slate-700 shadow-sm transition hover:bg-slate-100 dark:border-slate-700
                      dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Settings className="h-4 w-4" />
                    <span>{tr('Mở Cài đặt để bật đồng bộ LAN')}</span>
                  </button>
                </div>
              )}
              {!showLanDisabledGate && !isLanActive && (
                <button
                  type="button"
                  disabled={isLanBusy}
                  onClick={() => handleStartLan()}
                  data-testid="btn-phone-link-start-lan"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl
                    bg-blue-600 px-3.5 py-2.5 text-xs font-semibold text-white shadow-sm
                    transition hover:bg-blue-500 disabled:opacity-50"
                >
                  <QrCode className="h-4 w-4" />
                  <span>{tr('Bắt đầu ghép đôi QR LAN')}</span>
                </button>
              )}
              {isLanActive && lanStatus.pairingPayload && (
                <>
                  {lanQrImgSrc && (
                    <div className="flex justify-center rounded-xl bg-white p-3 shadow-inner">
                      <img
                        src={lanQrImgSrc}
                        alt={tr('Mã QR ghép đôi LAN')}
                        data-testid="img-phone-link-lan-qr"
                        className="h-40 w-40 object-contain"
                      />
                    </div>
                  )}

                  <div
                    className="flex items-center justify-between rounded-lg bg-slate-200/70 px-2.5
                      py-1.5 text-[11px] text-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  >
                    <span className="truncate font-mono">
                      {`${lanStatus.pairingPayload.host}:${lanStatus.pairingPayload.port}`}
                    </span>
                    <span className="shrink-0 font-medium">
                      {`${lanStatus.pairedClientsCount} ${tr('thiết bị')}`}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (lanStatus.pairingPayload) {
                          handleCopyText(
                            JSON.stringify(lanStatus.pairingPayload),
                            tr('Đã sao chép mã ghép đôi LAN JSON vào khay nhớ tạm.'),
                          );
                        }
                      }}
                      data-testid="btn-phone-link-copy-lan"
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg
                        bg-slate-200/80 px-2.5 py-2 text-[11px] font-medium text-slate-700
                        hover:bg-slate-300 dark:bg-slate-800 dark:text-slate-200
                        dark:hover:bg-slate-700"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>{tr('Sao chép JSON')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={isLanBusy}
                      onClick={() => handleStopLan()}
                      data-testid="btn-phone-link-stop-lan"
                      className="inline-flex items-center justify-center gap-1 rounded-lg
                        bg-rose-600/15 px-3 py-2 text-[11px] font-medium text-rose-700
                        hover:bg-rose-600/25 disabled:opacity-50 dark:text-rose-300"
                    >
                      <Square className="h-3 w-3" />
                      <span>{tr('Dừng')}</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </section>

          {/* Option 2: Direct Live Service QR / Phone Pairing Spotlight */}
          <section
            className="flex flex-col justify-between rounded-xl border border-slate-200
              bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60"
            data-testid="phone-link-option-spotlight"
          >
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-violet-600 dark:text-violet-400">
                  {tr('Cách 2 · Quét trực tiếp')}
                </span>
                <span
                  className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-medium
                    text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                >
                  {tr('Mã QR phóng to')}
                </span>
              </div>

              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {tr('Mã QR / Mã ghép đôi trực tiếp từ khung chat')}
              </h3>
              <p className="leading-relaxed text-slate-600 dark:text-slate-400">
                {tr(
                  'Quét mã QR phóng to dưới đây bằng ứng dụng trên điện thoại hoặc nhập mã ghép đôi tương ứng.',
                )}
              </p>
            </div>

            <div className="mt-4 space-y-3">
              <div
                className="flex min-h-[192px] flex-col items-center justify-center rounded-xl
                  border border-slate-200 bg-white p-3 text-center shadow-inner
                  dark:border-slate-800 dark:bg-slate-900"
              >
                {loginQrLoading && (
                  <div className="flex flex-col items-center gap-2 text-slate-500 dark:text-slate-400">
                    <RefreshCw className="h-5 w-5 animate-spin text-blue-500" />
                    <span>{tr('Đang chụp mã QR đăng nhập...')}</span>
                  </div>
                )}
                {!loginQrLoading && loginQrSnapshot?.qrImageDataUrl && (
                  <img
                    src={loginQrSnapshot.qrImageDataUrl}
                    alt={`${tr('Mã QR đăng nhập')} ${loginQrSnapshot.serviceName}`}
                    data-testid="img-desktop-login-qr"
                    className="max-h-44 max-w-full rounded-lg bg-white object-contain p-1"
                  />
                )}
                {!loginQrLoading && !loginQrSnapshot?.qrImageDataUrl && (
                  <p className="max-w-[220px] text-[11px] text-slate-500 dark:text-slate-400">
                    {loginQrSnapshot?.error ??
                      tr('Mở màn hình đăng nhập trong ứng dụng đang chọn rồi nhấn Làm mới mã QR.')}
                  </p>
                )}
              </div>

              {loginQrSnapshot?.pairingCode && (
                <div
                  className="flex items-center justify-between rounded-lg border
                    border-emerald-500/30 bg-emerald-500/10 px-3 py-2"
                >
                  <div>
                    <div className="text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                      {tr('Mã ghép đôi điện thoại')}
                    </div>
                    <div
                      className="font-mono text-sm font-bold tracking-wider text-emerald-800
                        dark:text-emerald-200"
                      data-testid="text-desktop-pairing-code"
                    >
                      {loginQrSnapshot.pairingCode}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (loginQrSnapshot.pairingCode) {
                        handleCopyText(
                          loginQrSnapshot.pairingCode,
                          tr('Đã sao chép mã ghép đôi vào khay nhớ tạm.'),
                        );
                      }
                    }}
                    data-testid="btn-copy-pairing-code"
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5
                      py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-500"
                  >
                    <Copy className="h-3 w-3" />
                    <span>{tr('Sao chép')}</span>
                  </button>
                </div>
              )}

              <button
                type="button"
                disabled={!activeService || loginQrLoading}
                onClick={() => captureActiveServiceLoginQr()}
                data-testid="btn-refresh-login-qr"
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border
                  border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-800
                  transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700
                  dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loginQrLoading ? 'animate-spin' : ''}`} />
                <span>{tr('Làm mới mã QR')}</span>
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
