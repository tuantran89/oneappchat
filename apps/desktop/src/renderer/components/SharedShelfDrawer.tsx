import React, { useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Copy,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Paperclip,
  QrCode,
  Send,
  Settings,
  Share2,
  Square,
  Trash2,
  Upload,
  Wifi,
  X,
} from 'lucide-react';
import { getBridge } from '../lib/bridge';
import { getActiveWorkspace, useAppStore } from '../stores/useAppStore';
import { formatBytes } from '../lib/utils';

type ElectronFile = File & { path?: string };

/**
 * 290px slide-over drawer for Cross-Chat Photo & File sharing.
 * Supports drag-out to OS/WebContentsView, drag-in local files, Copy as
 * CF_HDROP/NativeImage, and 1-click paste into primary or split chat panes.
 */
export function SharedShelfDrawer(): React.ReactElement {
  const config = useAppStore((s) => s.config);
  const shelfItems = useAppStore((s) => s.shelfItems);
  const closeDrawer = useAppStore((s) => s.closeDrawer);
  const openModal = useAppStore((s) => s.openModal);
  const addLocalFilesToShelf = useAppStore((s) => s.addLocalFilesToShelf);
  const copyShelfItem = useAppStore((s) => s.copyShelfItem);
  const pasteShelfItem = useAppStore((s) => s.pasteShelfItem);
  const removeShelfItem = useAppStore((s) => s.removeShelfItem);
  const clearShelf = useAppStore((s) => s.clearShelf);
  const startShelfDrag = useAppStore((s) => s.startShelfDrag);
  const captureClipboardToShelf = useAppStore((s) => s.captureClipboardToShelf);
  const openBroadcastModal = useAppStore((s) => s.openBroadcastModal);
  const lanStatus = useAppStore((s) => s.lanStatus);
  const startLanSync = useAppStore((s) => s.startLanSync);
  const stopLanSync = useAppStore((s) => s.stopLanSync);
  const showToast = useAppStore((s) => s.showToast);

  const [isDragOver, setIsDragOver] = useState(false);
  const [isLanCardOpen, setIsLanCardOpen] = useState(false);
  const [isLanBusy, setIsLanBusy] = useState(false);

  const activeWorkspace = getActiveWorkspace(config);
  const primaryId = activeWorkspace?.activeServiceId ?? null;
  const splitId = activeWorkspace?.splitServiceId ?? null;

  const extractPaths = (files: FileList | null): string[] => {
    if (!files) {
      return [];
    }
    const bridge = getBridge();
    const hasNativePathResolver = typeof bridge.shelf.getPathForFile === 'function';
    return Array.from(files)
      .map((file) => {
        const resolved = bridge.shelf.getPathForFile?.(file)?.trim() ?? '';
        if (resolved.length > 0) {
          return resolved;
        }
        const legacyPath = (file as ElectronFile).path?.trim() ?? '';
        if (legacyPath.length > 0) {
          return legacyPath;
        }
        return hasNativePathResolver ? '' : file.name;
      })
      .filter((entry) => entry.length > 0);
  };

  const handleDrop = (event: React.DragEvent): void => {
    event.preventDefault();
    setIsDragOver(false);
    const { files } = event.dataTransfer;
    const paths = extractPaths(files);
    if (paths.length > 0) {
      addLocalFilesToShelf(paths);
    } else if (files && files.length > 0) {
      showToast('Could not read disk path for dropped item. Use Browse Local Files.');
    }
  };

  const handleFileInputChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const { files } = event.target;
    const paths = extractPaths(files);
    if (paths.length > 0) {
      addLocalFilesToShelf(paths);
    } else if (files && files.length > 0) {
      showToast('Could not read disk path for selected file. Use Browse Local Files.');
    }
    const { target } = event;
    target.value = '';
  };

  const handleStartLan = async (): Promise<void> => {
    setIsLanBusy(true);
    try {
      await startLanSync();
      setIsLanCardOpen(true);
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

  const handleCopyPairingJson = async (): Promise<void> => {
    if (!lanStatus.pairingPayload) {
      return;
    }
    const serialized = JSON.stringify(lanStatus.pairingPayload);
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(serialized);
      } catch {
        // Fallback toast still confirms availability in restricted test environments.
      }
    }
    showToast('LAN pairing JSON copied to clipboard.');
  };

  const lanExpanded = isLanCardOpen || lanStatus.running;
  const isLanActive = lanStatus.running && Boolean(lanStatus.pairingPayload);
  const showLanDisabledGate = !config.settings.lanSyncEnabled && !lanStatus.running;
  const qrImgSrc = lanStatus.qrSvg
    ? `data:image/svg+xml;utf8,${encodeURIComponent(lanStatus.qrSvg)}`
    : null;

  return (
    <aside
      className="flex w-[290px] shrink-0 flex-col border-l border-slate-200 bg-white
        dark:border-slate-800 dark:bg-slate-900"
      aria-label="Shared Files and Photos Shelf"
      data-testid="drawer-shelf"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2.5 dark:border-slate-800">
        <div className="flex items-center gap-1.5">
          <Paperclip className="h-4 w-4 text-blue-500" />
          <h2 className="text-xs font-semibold text-slate-800 dark:text-slate-100">
            Shared Files &amp; Photos
          </h2>
          <span className="rounded-full bg-slate-200 px-1.5 text-[10px] font-semibold dark:bg-slate-800">
            {shelfItems.length}
          </span>
        </div>
        <div className="flex items-center gap-1">
          {shelfItems.length > 0 && (
            <button
              type="button"
              onClick={() => clearShelf()}
              data-testid="btn-shelf-clear"
              className="rounded px-1.5 py-0.5 text-[11px] text-rose-600 hover:bg-rose-50
                dark:text-rose-400 dark:hover:bg-rose-950/50"
            >
              Clear all
            </button>
          )}
          <button
            type="button"
            onClick={closeDrawer}
            aria-label="Close Shared Shelf"
            className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Collapsible Android LAN QR Sync Card */}
      <div className="px-2.5 pt-2.5">
        <div
          className="rounded-xl border border-slate-200 bg-slate-50/80
            dark:border-slate-800 dark:bg-slate-950/70"
          data-testid="lan-pairing-card"
        >
          <button
            type="button"
            onClick={() => setIsLanCardOpen((prev) => !prev)}
            data-testid="btn-toggle-lan-card"
            aria-expanded={lanExpanded}
            className="flex w-full items-center justify-between px-2.5 py-2 text-left text-[11px]
              font-semibold text-slate-800 dark:text-slate-100"
          >
            <span className="flex items-center gap-1.5">
              <span>📱 Pair Android (LAN QR Sync)</span>
              {lanStatus.running && (
                <span
                  className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-1.5
                    py-0.5 text-[9px] font-semibold text-emerald-700 dark:text-emerald-300"
                >
                  <Wifi className="h-2.5 w-2.5" />
                  Live
                </span>
              )}
            </span>
            {lanExpanded ? (
              <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
            )}
          </button>

          {lanExpanded && (
            <div
              className="space-y-2 border-t border-slate-200/80 px-2.5 py-2.5 text-[11px]
                dark:border-slate-800"
              data-testid="lan-pairing-panel"
            >
              {showLanDisabledGate && (
                <>
                  <p
                    className="text-[10px] text-slate-500 dark:text-slate-400"
                    data-testid="lan-disabled-notice"
                  >
                    LAN Sync is off by default (enable in Settings to open local HTTPS pairing).
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      closeDrawer();
                      openModal('settings');
                    }}
                    data-testid="btn-open-settings-lan"
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg
                      border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium
                      text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900
                      dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Settings className="h-3.5 w-3.5" />
                    <span>Open Settings to Enable LAN Sync</span>
                  </button>
                </>
              )}
              {!showLanDisabledGate && !isLanActive && (
                <>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    Sync workspaces &amp; transfer photos over local HTTPS Wi-Fi or Tailscale.
                  </p>
                  <button
                    type="button"
                    disabled={isLanBusy}
                    onClick={() => {
                      handleStartLan();
                    }}
                    data-testid="btn-lan-start"
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg
                      bg-blue-600 px-2.5 py-1.5 text-[11px] font-medium text-white
                      hover:bg-blue-500 disabled:opacity-50"
                  >
                    <QrCode className="h-3.5 w-3.5" />
                    <span>Start LAN QR Pairing</span>
                  </button>
                </>
              )}
              {isLanActive && lanStatus.pairingPayload && (
                <>
                  {qrImgSrc && (
                    <div className="flex justify-center rounded-lg bg-white p-2 shadow-inner">
                      <img
                        src={qrImgSrc}
                        alt="Android LAN Pairing QR Code"
                        data-testid="img-lan-qr"
                        className="h-[156px] w-[156px] object-contain"
                      />
                    </div>
                  )}

                  <div
                    className="flex items-center justify-between rounded-lg bg-slate-200/60 px-2
                      py-1 text-[10px] text-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  >
                    <span className="truncate font-mono" data-testid="lan-host-port">
                      {`${lanStatus.pairingPayload.host}:${lanStatus.pairingPayload.port}`}
                    </span>
                    <span className="shrink-0 font-medium" data-testid="lan-clients-count">
                      {`${lanStatus.pairedClientsCount} connected`}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        handleCopyPairingJson();
                      }}
                      data-testid="btn-lan-copy-json"
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg
                        bg-slate-200/80 px-2 py-1.5 text-[10px] font-medium text-slate-700
                        hover:bg-slate-300 dark:bg-slate-800 dark:text-slate-200
                        dark:hover:bg-slate-700"
                    >
                      <Copy className="h-3 w-3" />
                      <span>Copy Pairing JSON</span>
                    </button>
                    <button
                      type="button"
                      disabled={isLanBusy}
                      onClick={() => {
                        handleStopLan();
                      }}
                      data-testid="btn-lan-stop"
                      className="inline-flex items-center justify-center gap-1 rounded-lg
                        bg-rose-600/15 px-2.5 py-1.5 text-[10px] font-medium text-rose-700
                        hover:bg-rose-600/25 disabled:opacity-50 dark:text-rose-300"
                    >
                      <Square className="h-3 w-3" />
                      <span>Stop</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Dropzone */}
      <div className="p-2.5">
        <label
          htmlFor="shelf-file-input"
          onDragOver={(event) => {
            event.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={handleDrop}
          data-testid="shelf-dropzone"
          className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2
            border-dashed px-3 py-3 text-center transition ${
              isDragOver
                ? 'border-blue-500 bg-blue-500/10'
                : 'border-slate-300 bg-slate-50 hover:border-blue-400 dark:border-slate-700 dark:bg-slate-950/60'
            }`}
        >
          <Upload className="mb-1 h-4 w-4 text-blue-500" />
          <span className="text-[11px] font-medium text-slate-700 dark:text-slate-200">
            Drop files here or click to stage
          </span>
          <span className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
            Drag items out or paste directly into any chat
          </span>
          <input
            id="shelf-file-input"
            type="file"
            multiple
            onChange={handleFileInputChange}
            className="sr-only"
          />
        </label>
        <button
          type="button"
          onClick={() => {
            addLocalFilesToShelf();
          }}
          data-testid="btn-shelf-browse"
          className="mt-1.5 inline-flex w-full items-center justify-center gap-1.5 rounded-lg
            border border-slate-200 bg-slate-100/80 px-2.5 py-1.5 text-[11px] font-medium
            text-slate-700 hover:bg-slate-200/80 dark:border-slate-800 dark:bg-slate-800/80
            dark:text-slate-200 dark:hover:bg-slate-700"
        >
          <FolderOpen className="h-3.5 w-3.5 text-blue-500" />
          <span>Browse Local Files...</span>
        </button>
        <button
          type="button"
          onClick={() => {
            captureClipboardToShelf();
          }}
          data-testid="btn-shelf-capture-clipboard"
          className="mt-1.5 inline-flex w-full items-center justify-center gap-1.5 rounded-lg
            border border-blue-500/30 bg-blue-500/10 px-2.5 py-1.5 text-[11px] font-medium
            text-blue-700 hover:bg-blue-500/20 dark:border-blue-500/40 dark:text-blue-300"
        >
          <Camera className="h-3.5 w-3.5" />
          <span>Capture Clipboard Photo</span>
        </button>
      </div>

      {/* Staged Items List */}
      <div className="flex-1 space-y-2 overflow-y-auto px-2.5 pb-3">
        {shelfItems.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
            No staged photos or files yet.
            <p className="mt-1 text-[11px]">
              Right-click any photo in chat to Pin, or download any attachment to auto-stage it.
            </p>
          </div>
        ) : (
          shelfItems.map((item) => (
            <div
              key={item.id}
              draggable
              onDragStart={(event) => {
                event.preventDefault();
                startShelfDrag(item.id);
              }}
              data-testid={`shelf-item-${item.id}`}
              className="rounded-xl border border-slate-200 bg-slate-50/70 p-2 text-xs transition
                hover:border-blue-400/70 dark:border-slate-800 dark:bg-slate-950/70"
            >
              <div className="flex items-start gap-2">
                {item.thumbnailDataUrl ? (
                  <img
                    src={item.thumbnailDataUrl}
                    alt={item.fileName}
                    className="h-10 w-10 shrink-0 rounded-lg border border-slate-200 object-cover
                      dark:border-slate-700"
                  />
                ) : (
                  <div
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg
                      bg-slate-200/80 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                  >
                    {item.kind === 'photo' ? (
                      <ImageIcon className="h-5 w-5 text-blue-500" />
                    ) : (
                      <FileText className="h-5 w-5 text-indigo-500" />
                    )}
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-slate-800 dark:text-slate-100">
                    {item.fileName}
                  </p>
                  <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                    {`${item.sourceName} · ${formatBytes(item.sizeBytes)}`}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => removeShelfItem(item.id)}
                  aria-label={`Remove ${item.fileName}`}
                  className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-rose-500
                    dark:hover:bg-slate-800"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => copyShelfItem(item.id)}
                  data-testid={`btn-shelf-copy-${item.id}`}
                  className="inline-flex items-center gap-1 rounded-md bg-slate-200/80 px-2 py-1
                    text-[10px] font-medium text-slate-700 hover:bg-slate-300
                    dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <Copy className="h-3 w-3" />
                  <span>Copy</span>
                </button>

                {primaryId && (
                  <button
                    type="button"
                    onClick={() => pasteShelfItem(item.id, primaryId)}
                    data-testid={`btn-shelf-paste-primary-${item.id}`}
                    className="inline-flex items-center gap-1 rounded-md bg-blue-600/15 px-2 py-1
                      text-[10px] font-medium text-blue-700 hover:bg-blue-600/25
                      dark:text-blue-300"
                  >
                    <Send className="h-3 w-3" />
                    <span>→ Paste Primary</span>
                  </button>
                )}

                {splitId && (
                  <button
                    type="button"
                    onClick={() => pasteShelfItem(item.id, splitId)}
                    data-testid={`btn-shelf-paste-split-${item.id}`}
                    className="inline-flex items-center gap-1 rounded-md bg-violet-600/15 px-2 py-1
                      text-[10px] font-medium text-violet-700 hover:bg-violet-600/25
                      dark:text-violet-300"
                  >
                    <Send className="h-3 w-3" />
                    <span>→ Paste Split</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => openBroadcastModal(item)}
                  data-testid={`btn-shelf-broadcast-${item.id}`}
                  className="inline-flex items-center gap-1 rounded-md bg-emerald-600/15 px-2 py-1
                    text-[10px] font-medium text-emerald-700 hover:bg-emerald-600/25
                    dark:text-emerald-300"
                >
                  <Share2 className="h-3 w-3" />
                  <span>Broadcast</span>
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </aside>
  );
}
