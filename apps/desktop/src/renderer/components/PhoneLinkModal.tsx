import React, { useEffect, useState } from 'react';
import { Copy, QrCode, RefreshCw, Settings, Smartphone, Square, Wifi, X } from 'lucide-react';
import { resolveEffectiveRecipe } from '@onechat/shared';
import { getActiveWorkspace, getWorkspaceServices, useAppStore } from '../stores/useAppStore';

/**
 * Accessible modal guiding the user to sign into the active Desktop messaging service
 * using accounts already logged in on their Android phone — either via 1-Tap LAN QR Relay
 * with paired OneChatApp Android or via the enlarged live Service QR / pairing code spotlight.
 */
export function PhoneLinkModal(): React.ReactElement {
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4
        backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Link Phone Accounts"
      data-testid="modal-phone-link"
    >
      <button
        type="button"
        aria-label="Close Link Phone backdrop"
        onClick={closeModal}
        className="fixed inset-0 cursor-default bg-transparent"
      />
      <div
        className="relative z-10 flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden
          rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700
          dark:bg-slate-900"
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
                  Link Phone Accounts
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
                Sign into Desktop using the messaging apps already logged in on your Android phone.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={closeModal}
            aria-label="Close Link Phone"
            data-testid="btn-close-phone-link"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Two-column linking options */}
        <div className="grid grid-cols-1 gap-4 overflow-y-auto p-5 text-xs md:grid-cols-2">
          {/* Option 1: 1-Tap Relay via Paired OneChatApp Android (LAN QR Sync) */}
          <section
            className="flex flex-col justify-between rounded-xl border border-slate-200
              bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60"
            data-testid="phone-link-option-lan"
          >
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-400">
                  Option 1 · 1-Tap Relay
                </span>
                {lanStatus.running ? (
                  <span
                    className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2
                      py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300"
                  >
                    <Wifi className="h-3 w-3" />
                    LAN Sync Live
                  </span>
                ) : (
                  <span
                    className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-medium
                      text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                  >
                    Offline
                  </span>
                )}
              </div>

              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Paired OneChatApp Android (LAN QR Sync)
              </h3>
              <p className="leading-relaxed text-slate-600 dark:text-slate-400">
                Pair your phone once over encrypted local Wi-Fi, then tap{' '}
                <strong className="text-slate-800 dark:text-slate-200">
                  Approve Desktop Login from This Phone
                </strong>{' '}
                in OneChatApp Mobile to trigger native Telegram, Zalo, or Discord login without
                pointing your camera at the monitor.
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
                    LAN Sync is off by default (enable in Settings to open local HTTPS pairing).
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
                    <span>Open Settings to Enable LAN Sync</span>
                  </button>
                </div>
              )}
              {!showLanDisabledGate && !isLanActive && (
                <button
                  type="button"
                  disabled={isLanBusy}
                  onClick={() => {
                    handleStartLan();
                  }}
                  data-testid="btn-phone-link-start-lan"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl
                    bg-blue-600 px-3.5 py-2.5 text-xs font-semibold text-white shadow-sm
                    transition hover:bg-blue-500 disabled:opacity-50"
                >
                  <QrCode className="h-4 w-4" />
                  <span>Start LAN QR Pairing</span>
                </button>
              )}
              {isLanActive && lanStatus.pairingPayload && (
                <>
                  {lanQrImgSrc && (
                    <div className="flex justify-center rounded-xl bg-white p-3 shadow-inner">
                      <img
                        src={lanQrImgSrc}
                        alt="Desktop LAN Pairing QR Code"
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
                      {`${lanStatus.pairedClientsCount} connected`}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (lanStatus.pairingPayload) {
                          handleCopyText(
                            JSON.stringify(lanStatus.pairingPayload),
                            'LAN pairing JSON copied to clipboard.',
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
                      <span>Copy Pairing JSON</span>
                    </button>
                    <button
                      type="button"
                      disabled={isLanBusy}
                      onClick={() => {
                        handleStopLan();
                      }}
                      data-testid="btn-phone-link-stop-lan"
                      className="inline-flex items-center justify-center gap-1 rounded-lg
                        bg-rose-600/15 px-3 py-2 text-[11px] font-medium text-rose-700
                        hover:bg-rose-600/25 disabled:opacity-50 dark:text-rose-300"
                    >
                      <Square className="h-3 w-3" />
                      <span>Stop</span>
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
                  Option 2 · Live Spotlight
                </span>
                <span
                  className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-medium
                    text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                >
                  Direct Scan
                </span>
              </div>

              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Direct Live Service QR / Pairing Code
              </h3>
              <p className="leading-relaxed text-slate-600 dark:text-slate-400">
                Scan this enlarged live snapshot with your phone&apos;s native messenger app, or
                enter the detected phone-linking code directly.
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
                    <span>Capturing live login QR...</span>
                  </div>
                )}
                {!loginQrLoading && loginQrSnapshot?.qrImageDataUrl && (
                  <img
                    src={loginQrSnapshot.qrImageDataUrl}
                    alt={`${loginQrSnapshot.serviceName} Login QR Code`}
                    data-testid="img-desktop-login-qr"
                    className="max-h-44 max-w-full rounded-lg bg-white object-contain p-1"
                  />
                )}
                {!loginQrLoading && !loginQrSnapshot?.qrImageDataUrl && (
                  <p className="max-w-[220px] text-[11px] text-slate-500 dark:text-slate-400">
                    {loginQrSnapshot?.error ??
                      'Open the login screen in your active service and click Refresh Service QR.'}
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
                      Phone Pairing Code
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
                          'Pairing code copied to clipboard.',
                        );
                      }
                    }}
                    data-testid="btn-copy-pairing-code"
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5
                      py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-500"
                  >
                    <Copy className="h-3 w-3" />
                    <span>Copy</span>
                  </button>
                </div>
              )}

              <button
                type="button"
                disabled={!activeService || loginQrLoading}
                onClick={() => {
                  captureActiveServiceLoginQr();
                }}
                data-testid="btn-refresh-login-qr"
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border
                  border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-800
                  transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700
                  dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loginQrLoading ? 'animate-spin' : ''}`} />
                <span>Refresh Service QR</span>
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
