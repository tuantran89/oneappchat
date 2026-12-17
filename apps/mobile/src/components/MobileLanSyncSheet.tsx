import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Camera,
  CameraOff,
  Laptop,
  Link2,
  MonitorSmartphone,
  RefreshCw,
  Unplug,
  Wifi,
  X,
} from 'lucide-react';
import { resolveEffectiveRecipe } from '@onechat/shared';
import { renderRichText, useMobileT } from '../lib/i18n';
import { formatBytes } from '../lib/mobileUtils';
import { useMobileStore } from '../stores/useMobileStore';

/**
 * PC ↔ Android Local Wi-Fi QR Sync sheet. Supports scanning the Desktop QR code
 * via live camera (`getUserMedia` + `<canvas>` + `jsQR` with graceful fallback)
 * or pasting pairing JSON, 1-tap Workspace & Snippet synchronization, pulling
 * files from the PC Shared Shelf, and pushing local phone Shelf items to PC.
 */
export function MobileLanSyncSheet(): React.ReactElement {
  const lanSession = useMobileStore((s) => s.lanSession);
  const lanRemoteServices = useMobileStore((s) => s.lanRemoteServices);
  const phoneLinkBusy = useMobileStore((s) => s.phoneLinkBusy);
  const shelfItems = useMobileStore((s) => s.shelfItems);
  const closeSheet = useMobileStore((s) => s.closeSheet);
  const connectLanPairing = useMobileStore((s) => s.connectLanPairing);
  const disconnectLan = useMobileStore((s) => s.disconnectLan);
  const refreshLanRemoteShelf = useMobileStore((s) => s.refreshLanRemoteShelf);
  const refreshLanRemoteServices = useMobileStore((s) => s.refreshLanRemoteServices);
  const approveDesktopLoginFromPhone = useMobileStore((s) => s.approveDesktopLoginFromPhone);
  const syncConfigFromPc = useMobileStore((s) => s.syncConfigFromPc);
  const pullShelfItemFromPc = useMobileStore((s) => s.pullShelfItemFromPc);
  const pushShelfItemToPc = useMobileStore((s) => s.pushShelfItemToPc);
  const t = useMobileT();

  const [pairingInput, setPairingInput] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);

  const stopCamera = useCallback((): void => {
    if (scanTimerRef.current !== null) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => () => stopCamera(), [stopCamera]);

  const startCameraScanner = async (): Promise<void> => {
    setCameraError(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setCameraError(
        t(
          'Camera scanning is unavailable in this environment. Paste the Desktop pairing JSON below.',
        ),
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setCameraActive(true);

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(() => {});
      }

      scanTimerRef.current = window.setInterval(() => {
        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (!video || !canvas || video.videoWidth <= 0 || video.videoHeight <= 0) {
          return;
        }
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          return;
        }
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const decoded = jsQR(imageData.data, imageData.width, imageData.height);
        if (decoded && decoded.data) {
          stopCamera();
          setPairingInput(decoded.data);
          connectLanPairing(decoded.data).catch(() => {});
        }
      }, 220);
    } catch {
      stopCamera();
      setCameraError(
        t('Camera permission was denied or no camera was found. Paste the pairing JSON below.'),
      );
    }
  };

  const handleToggleCamera = async (): Promise<void> => {
    if (cameraActive) {
      stopCamera();
      return;
    }
    await startCameraScanner();
  };

  const handleManualConnect = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    await connectLanPairing(pairingInput);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('PC LAN Sync')}
      data-testid="sheet-lansync"
      className="fixed inset-0 z-50 flex flex-col justify-end bg-slate-950/60 backdrop-blur-xs"
    >
      <button
        type="button"
        aria-label={t('Close PC LAN Sync')}
        onClick={() => {
          stopCamera();
          closeSheet();
        }}
        className="flex-1 cursor-default bg-transparent"
      />

      <div
        className="safe-bottom relative max-h-[86vh] w-full overflow-hidden rounded-t-3xl border-t
          border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        {/* Header */}
        <div
          className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5
            dark:border-slate-800"
        >
          <div className="flex items-center gap-2">
            <Wifi className="h-4 w-4 text-blue-500" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {t('PC ↔ Android Local Wi-Fi Sync')}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {t('Zero-cloud pinned TLS transfer for workspaces, snippets, and shelf files.')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              closeSheet();
            }}
            aria-label={t('Close LAN Sync sheet')}
            data-testid="btn-close-lansync"
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[70vh] space-y-4 overflow-y-auto p-4 text-xs">
          {/* Pairing Section (when not connected) */}
          {!lanSession.connected ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-800 dark:text-slate-100">
                  {t('Pair with Desktop OneChatApp')}
                </span>
                <button
                  type="button"
                  onClick={() => handleToggleCamera()}
                  data-testid="btn-toggle-qr-camera"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5
                    font-semibold text-white active:scale-95"
                >
                  {cameraActive ? (
                    <>
                      <CameraOff className="h-3.5 w-3.5" />
                      <span>{t('Stop Scanner')}</span>
                    </>
                  ) : (
                    <>
                      <Camera className="h-3.5 w-3.5" />
                      <span>{t('Scan QR Camera')}</span>
                    </>
                  )}
                </button>
              </div>

              {cameraActive && (
                <div
                  data-testid="qr-camera-viewport"
                  className="relative overflow-hidden rounded-2xl border border-indigo-500/40
                    bg-slate-950"
                >
                  <video ref={videoRef} muted playsInline className="h-48 w-full object-cover" />
                  <canvas ref={canvasRef} className="hidden" />
                  <div
                    className="pointer-events-none absolute inset-x-0 bottom-2 text-center
                      text-[11px] font-medium text-white/90"
                  >
                    {t('Point camera at Desktop LAN Sync QR code')}
                  </div>
                </div>
              )}

              {cameraError && (
                <p
                  data-testid="qr-camera-error"
                  className="rounded-xl bg-amber-500/15 px-3 py-2 text-[11px] font-medium
                    text-amber-800 dark:text-amber-300"
                >
                  {cameraError}
                </p>
              )}

              <form onSubmit={(event) => handleManualConnect(event)} className="space-y-2.5">
                <label
                  htmlFor="lan-pairing-json-input"
                  className="block font-medium text-slate-700 dark:text-slate-300"
                >
                  <span className="mb-1 block">{t('Or paste Desktop Pairing JSON')}</span>
                  <textarea
                    id="lan-pairing-json-input"
                    rows={3}
                    value={pairingInput}
                    onChange={(event) => setPairingInput(event.target.value)}
                    placeholder='{"format":"onechat-lan-pair","version":1,...}'
                    data-testid="input-lan-pairing-json"
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2
                      font-mono text-[11px] text-slate-900 focus:border-blue-500 focus:outline-none
                      dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </label>

                <button
                  type="submit"
                  disabled={lanSession.busy}
                  data-testid="btn-connect-lan"
                  className="w-full rounded-xl bg-blue-600 py-2.5 font-semibold text-white
                    disabled:opacity-50"
                >
                  {lanSession.busy ? t('Connecting...') : t('Connect to PC')}
                </button>
              </form>
            </div>
          ) : (
            /* Connected PC Controls */
            <div className="space-y-4">
              <div
                data-testid="lan-connected-card"
                className="flex items-center justify-between rounded-2xl border
                  border-emerald-500/30 bg-emerald-500/10 p-3"
              >
                <div className="flex items-center gap-2.5">
                  <Laptop className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      {lanSession.deviceName}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {t('Pinned TLS • {host}', { host: lanSession.activeHost ?? '' })}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => refreshLanRemoteShelf()}
                    aria-label={t('Refresh PC shelf')}
                    data-testid="btn-lan-refresh"
                    className="rounded-xl border border-slate-300 p-1.5 text-slate-700
                      dark:border-slate-700 dark:text-slate-200"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => disconnectLan()}
                    aria-label={t('Disconnect from PC')}
                    data-testid="btn-lan-disconnect"
                    className="inline-flex items-center gap-1 rounded-xl border border-rose-500/30
                      px-2.5 py-1.5 font-medium text-rose-600 dark:text-rose-400"
                  >
                    <Unplug className="h-3.5 w-3.5" />
                    <span>{t('Disconnect')}</span>
                  </button>
                </div>
              </div>

              {/* 1-Tap Sync Workspaces & Snippets */}
              <button
                type="button"
                disabled={lanSession.busy}
                onClick={() => syncConfigFromPc()}
                data-testid="btn-lan-sync-config"
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-blue-600
                  px-4 py-3 font-semibold text-white shadow active:scale-95 disabled:opacity-50"
              >
                <RefreshCw className="h-4 w-4" />
                <span>{t('Sync Workspaces & Snippets from PC')}</span>
              </button>

              {/* Approve Desktop Login from This Phone */}
              <div
                data-testid="lan-desktop-login-relay"
                className="space-y-2.5 rounded-2xl border border-indigo-500/30 bg-indigo-500/5 p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                    <MonitorSmartphone className="h-4 w-4 text-indigo-500" />
                    <span>{t('Approve Desktop Login from This Phone')}</span>
                  </div>
                  <button
                    type="button"
                    disabled={lanSession.busy}
                    onClick={() => refreshLanRemoteServices()}
                    data-testid="btn-lan-load-services"
                    className="inline-flex shrink-0 items-center gap-1 rounded-xl border
                      border-indigo-500/30 bg-white px-2.5 py-1 text-[11px] font-semibold
                      text-indigo-700 active:scale-95 disabled:opacity-50 dark:bg-slate-900
                      dark:text-indigo-300"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>
                      {lanRemoteServices.length > 0 ? t('Refresh') : t('Load PC Services')}
                    </span>
                  </button>
                </div>

                {lanRemoteServices.length === 0 ? (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {renderRichText(
                      t(
                        'Tap **Load PC Services** to fetch Desktop chats and approve PC logins using the apps installed on this phone.',
                      ),
                    )}
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {lanRemoteServices.map((svc) => {
                      const recipe = resolveEffectiveRecipe(svc);
                      return (
                        <div
                          key={svc.id}
                          className="flex items-center justify-between gap-2 rounded-xl border
                            border-slate-200 bg-white px-2.5 py-2 dark:border-slate-800
                            dark:bg-slate-950/70"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className="flex h-6 w-6 shrink-0 items-center justify-center
                                rounded-lg text-[10px] font-bold text-white"
                              style={{ backgroundColor: recipe.accentColor }}
                            >
                              {recipe.shortCode}
                            </span>
                            <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
                              {svc.name}
                            </span>
                          </div>
                          <button
                            type="button"
                            disabled={lanSession.busy || phoneLinkBusy}
                            onClick={() => approveDesktopLoginFromPhone(svc)}
                            data-testid={`btn-lan-approve-login-${svc.id}`}
                            className="inline-flex shrink-0 items-center gap-1 rounded-xl
                              bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white
                              active:scale-95 disabled:opacity-50"
                          >
                            <Link2 className="h-3 w-3" />
                            <span>{t('Link via Phone App')}</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* PC Remote Shared Shelf */}
              <div>
                <h3 className="mb-2 font-semibold text-slate-800 dark:text-slate-200">
                  {t('PC Shared Shelf ({count})', { count: lanSession.remoteShelfItems.length })}
                </h3>
                {lanSession.remoteShelfItems.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-300 p-3 text-center text-[11px] text-slate-500 dark:border-slate-700">
                    {t('No files currently staged on your PC Shared Shelf.')}
                  </p>
                ) : (
                  <div data-testid="lan-remote-shelf-list" className="space-y-2">
                    {lanSession.remoteShelfItems.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 rounded-xl border
                          border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800
                          dark:bg-slate-950/60"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-slate-900 dark:text-slate-100">
                            {item.fileName}
                          </p>
                          <p className="text-[10px] text-slate-500 dark:text-slate-400">
                            {`${formatBytes(item.sizeBytes)} • ${item.sourceName}`}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={lanSession.busy}
                          onClick={() => pullShelfItemFromPc(item.id)}
                          data-testid={`btn-lan-pull-${item.id}`}
                          className="inline-flex shrink-0 items-center gap-1 rounded-xl
                            bg-emerald-600 px-2.5 py-1.5 font-semibold text-white active:scale-95"
                        >
                          <ArrowDownToLine className="h-3.5 w-3.5" />
                          <span>{t('Pull to Phone')}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Local Phone Shared Shelf -> Push to PC */}
              <div>
                <h3 className="mb-2 font-semibold text-slate-800 dark:text-slate-200">
                  {t('Phone Shared Shelf ({count})', { count: shelfItems.length })}
                </h3>
                {shelfItems.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-300 p-3 text-center text-[11px] text-slate-500 dark:border-slate-700">
                    {t('Stage photos or files in your Phone Shelf to send them to your PC.')}
                  </p>
                ) : (
                  <div data-testid="lan-local-shelf-list" className="space-y-2">
                    {shelfItems.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 rounded-xl border
                          border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800
                          dark:bg-slate-950/60"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-slate-900 dark:text-slate-100">
                            {item.fileName}
                          </p>
                          <p className="text-[10px] text-slate-500 dark:text-slate-400">
                            {formatBytes(item.sizeBytes)}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={lanSession.busy}
                          onClick={() => pushShelfItemToPc(item.id)}
                          data-testid={`btn-lan-push-${item.id}`}
                          className="inline-flex shrink-0 items-center gap-1 rounded-xl
                            bg-indigo-600 px-2.5 py-1.5 font-semibold text-white active:scale-95"
                        >
                          <ArrowUpFromLine className="h-3.5 w-3.5" />
                          <span>{t('Send to PC')}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {lanSession.error && (
            <p
              data-testid="lan-error-banner"
              className="rounded-xl bg-rose-500/15 px-3 py-2 text-[11px] font-medium text-rose-700
                dark:text-rose-300"
            >
              {lanSession.error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
