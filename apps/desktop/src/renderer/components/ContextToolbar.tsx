import React, { useEffect, useState } from 'react';
import {
  BedDouble,
  ChevronDown,
  ChevronUp,
  Columns2,
  Minus,
  Monitor,
  Plus,
  Search,
  Sliders,
  Smartphone,
  Sun,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { resolveEffectiveRecipe, type DesktopPaneMode } from '@onechat/shared';
import {
  getActiveWorkspace,
  getWorkspaceServices,
  isThreePaneLayout,
  resolveEffectiveTileLayout,
  useAppStore,
} from '../stores/useAppStore';
import { clampZoomFactor, stepZoomFactor } from '../lib/utils';
import { TileLayoutPopover } from './TileLayoutPopover';

const LAYOUT_SHORT_LABELS: Record<string, string> = {
  single: 'Một cột',
  '2-col': 'Hai cột',
  '2-row': 'Hai hàng',
  '3-col': 'Ba cột',
  'main-left-2': 'Trái + 2',
  'main-right-2': 'Phải + 2',
  '2-top-1-bottom': '2 trên 1 dưới',
};

/**
 * 36px context toolbar above the chat viewport with active service info,
 * inline first-time split hint, editable zoom (+/-/%), <700px compact lock toggle,
 * mute, hibernation, phone link, edit/remove actions, 4-shape layout popover, and Ctrl+F bar.
 */
export function ContextToolbar(): React.ReactElement {
  const config = useAppStore((s) => s.config);
  const sleepingIds = useAppStore((s) => s.sleepingIds);
  const serviceMetrics = useAppStore((s) => s.serviceMetrics);
  const findBarOpen = useAppStore((s) => s.findBarOpen);
  const findQuery = useAppStore((s) => s.findQuery);
  const isLayoutPopoverOpen = useAppStore((s) => s.isLayoutPopoverOpen);

  const setFindBarOpen = useAppStore((s) => s.setFindBarOpen);
  const setFindQuery = useAppStore((s) => s.setFindQuery);
  const findNext = useAppStore((s) => s.findNext);
  const setServiceZoom = useAppStore((s) => s.setServiceZoom);
  const toggleServiceMute = useAppStore((s) => s.toggleServiceMute);
  const hibernateService = useAppStore((s) => s.hibernateService);
  const wakeService = useAppStore((s) => s.wakeService);
  const updateService = useAppStore((s) => s.updateService);
  const openModal = useAppStore((s) => s.openModal);
  const captureActiveServiceLoginQr = useAppStore((s) => s.captureActiveServiceLoginQr);
  const deleteService = useAppStore((s) => s.deleteService);
  const dismissSplitHint = useAppStore((s) => s.dismissSplitHint);
  const setLayoutPopoverOpen = useAppStore((s) => s.setLayoutPopoverOpen);

  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [zoomInput, setZoomInput] = useState('100%');

  const activeWorkspace = getActiveWorkspace(config);
  const wsServices = activeWorkspace ? getWorkspaceServices(config, activeWorkspace.id) : [];
  const effectiveLayout = resolveEffectiveTileLayout(activeWorkspace);
  const isThreePane = isThreePaneLayout(effectiveLayout);
  const primaryService =
    wsServices.find((svc) => svc.id === activeWorkspace?.activeServiceId) ?? null;
  const splitService =
    effectiveLayout !== 'single'
      ? (wsServices.find((svc) => svc.id === activeWorkspace?.splitServiceId) ?? null)
      : null;
  const tertiaryService = isThreePane
    ? (wsServices.find((svc) => svc.id === activeWorkspace?.tertiaryServiceId) ?? null)
    : null;

  useEffect(() => {
    setConfirmRemoveId(null);
  }, [primaryService?.id]);

  useEffect(() => {
    const pct = Math.round((primaryService?.zoomFactor ?? 1) * 100);
    setZoomInput(`${pct}%`);
  }, [primaryService?.id, primaryService?.zoomFactor]);

  const isPrimarySleeping = primaryService ? sleepingIds.includes(primaryService.id) : false;
  const primaryMemoryMb = primaryService ? (serviceMetrics[primaryService.id]?.memoryMb ?? 0) : 0;
  const isPrimaryMuted = primaryService
    ? primaryService.isMuted || primaryService.audioMuted
    : false;
  const splitCandidates = wsServices.filter((svc) => svc.id !== primaryService?.id);
  const tertiaryCandidates = wsServices.filter(
    (svc) => svc.id !== primaryService?.id && svc.id !== splitService?.id,
  );

  const showSplitHint =
    wsServices.length >= 2 && effectiveLayout === 'single' && !config.settings.splitHintDismissed;

  const commitZoomInput = (): void => {
    if (!primaryService) {
      return;
    }
    const parsed = Number.parseFloat(zoomInput.replace('%', '').trim());
    if (Number.isNaN(parsed)) {
      setZoomInput(`${Math.round(primaryService.zoomFactor * 100)}%`);
      return;
    }
    const clamped = clampZoomFactor(parsed / 100);
    setServiceZoom(primaryService.id, clamped);
    setZoomInput(`${Math.round(clamped * 100)}%`);
  };

  const currentPaneMode: DesktopPaneMode = primaryService?.desktopPaneMode ?? 'auto';
  const nextPaneMode: Record<DesktopPaneMode, DesktopPaneMode> = {
    auto: 'compact',
    compact: 'desktop',
    desktop: 'auto',
  };
  const paneModeLabels: Record<DesktopPaneMode, string> = {
    auto: 'Tự động <700px',
    compact: 'Khóa gọn',
    desktop: 'Bản desktop',
  };

  return (
    <div className="shrink-0 border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/90">
      <div
        className="flex h-[36px] items-center justify-between gap-2 px-3 text-xs"
        data-testid="context-toolbar"
      >
        {/* Left: Active service indicator + First-time Split Hint */}
        <div className="flex min-w-0 items-center gap-2">
          {primaryService ? (
            <>
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: resolveEffectiveRecipe(primaryService).accentColor }}
              />
              <span className="truncate font-semibold text-slate-800 dark:text-slate-100">
                {primaryService.name}
              </span>
              {!isPrimarySleeping && primaryMemoryMb > 0 && (
                <span
                  data-testid="active-service-ram"
                  title="RAM tiến trình đang dùng"
                  className="shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 font-mono text-[10px]
                    font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                >
                  {`${Math.round(primaryMemoryMb)} MB`}
                </span>
              )}
              {splitService && (
                <>
                  <span className="text-slate-400">+</span>
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: resolveEffectiveRecipe(splitService).accentColor }}
                  />
                  <span className="truncate font-medium text-violet-600 dark:text-violet-300">
                    {splitService.name}
                  </span>
                </>
              )}
              {tertiaryService && (
                <>
                  <span className="text-slate-400">+</span>
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{
                      backgroundColor: resolveEffectiveRecipe(tertiaryService).accentColor,
                    }}
                  />
                  <span className="truncate font-medium text-emerald-600 dark:text-emerald-300">
                    {tertiaryService.name}
                  </span>
                </>
              )}
              {showSplitHint && (
                <span
                  data-testid="split-view-hint"
                  className="ml-1 inline-flex shrink-0 items-center gap-1 rounded-full
                    bg-violet-500/12 px-2 py-0.5 text-[11px] font-medium text-violet-700
                    dark:text-violet-300"
                >
                  <span>Shift+click để xem cạnh nhau</span>
                  <button
                    type="button"
                    onClick={() => dismissSplitHint()}
                    aria-label="Ẩn gợi ý chia khung"
                    data-testid="btn-dismiss-split-hint"
                    className="rounded-full p-0.5 hover:bg-violet-500/20"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                </span>
              )}
            </>
          ) : (
            <span className="text-slate-500 dark:text-slate-400">Chưa chọn ứng dụng</span>
          )}
        </div>

        {/* Right: Quick controls */}
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={!primaryService}
            onClick={() => setFindBarOpen(!findBarOpen)}
            title="Tìm trong trang (Ctrl+F)"
            data-testid="btn-find-toggle"
            className={`flex h-7 items-center gap-1 rounded-md px-2 transition
              disabled:opacity-40 ${
                findBarOpen
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
          >
            <Search className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Tìm</span>
          </button>

          {/* Zoom - / editable % / + */}
          <div className="flex h-7 items-center rounded-md border border-slate-200 bg-slate-50/70 dark:border-slate-700 dark:bg-slate-800/70">
            <button
              type="button"
              disabled={!primaryService}
              onClick={() => {
                if (primaryService) {
                  setServiceZoom(
                    primaryService.id,
                    stepZoomFactor(primaryService.zoomFactor, 'out'),
                  );
                }
              }}
              title="Thu nhỏ (Ctrl+-)"
              aria-label="Thu nhỏ"
              data-testid="btn-zoom-out"
              className="flex h-full items-center px-1.5 text-slate-600 hover:bg-slate-200/70
                disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              <Minus className="h-3 w-3" />
            </button>
            <input
              type="text"
              disabled={!primaryService}
              value={zoomInput}
              onChange={(event) => setZoomInput(event.target.value)}
              onBlur={commitZoomInput}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  commitZoomInput();
                }
              }}
              aria-label="Mức thu phóng (%)"
              data-testid="input-zoom-percent"
              className="w-11 bg-transparent text-center font-mono text-[11px] font-medium
                text-slate-700 focus:outline-none disabled:opacity-40 dark:text-slate-200"
            />
            <button
              type="button"
              disabled={!primaryService}
              onClick={() => {
                if (primaryService) {
                  setServiceZoom(
                    primaryService.id,
                    stepZoomFactor(primaryService.zoomFactor, 'in'),
                  );
                }
              }}
              title="Phóng to (Ctrl++)"
              aria-label="Phóng to"
              data-testid="btn-zoom-in"
              className="flex h-full items-center px-1.5 text-slate-600 hover:bg-slate-200/70
                disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>

          <button
            type="button"
            disabled={!primaryService}
            onClick={() => {
              if (primaryService) {
                toggleServiceMute(primaryService.id);
              }
            }}
            title={isPrimaryMuted ? 'Bật tiếng ứng dụng' : 'Tắt tiếng ứng dụng'}
            data-testid="btn-service-mute"
            className={`flex h-7 items-center gap-1 rounded-md px-2 transition
              disabled:opacity-40 ${
                isPrimaryMuted
                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
          >
            {isPrimaryMuted ? (
              <VolumeX className="h-3.5 w-3.5" />
            ) : (
              <Volume2 className="h-3.5 w-3.5" />
            )}
            <span className="hidden md:inline">{isPrimaryMuted ? 'Đã tắt tiếng' : 'Âm thanh'}</span>
          </button>

          <button
            type="button"
            disabled={!primaryService}
            onClick={() => {
              if (!primaryService) {
                return;
              }
              if (isPrimarySleeping) {
                wakeService(primaryService.id);
              } else {
                hibernateService(primaryService.id);
              }
            }}
            title={isPrimarySleeping ? 'Đánh thức ứng dụng' : 'Cho ngủ để tiết kiệm RAM'}
            data-testid="btn-service-sleep"
            className="flex h-7 items-center gap-1 rounded-md px-2 text-slate-600 transition
              hover:bg-slate-100 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {isPrimarySleeping ? (
              <>
                <Sun className="h-3.5 w-3.5 text-emerald-500" />
                <span className="hidden md:inline">Đánh thức</span>
              </>
            ) : (
              <>
                <BedDouble className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Cho ngủ</span>
              </>
            )}
          </button>

          {/* <700px Compact / Desktop Mode Lock Toggle */}
          <button
            type="button"
            disabled={!primaryService}
            onClick={() => {
              if (primaryService) {
                updateService(primaryService.id, {
                  desktopPaneMode: nextPaneMode[currentPaneMode],
                });
              }
            }}
            title={`Chế độ hiển thị khung hẹp <700px: ${paneModeLabels[currentPaneMode]}`}
            aria-label="Khóa chế độ hiển thị khung hẹp"
            data-testid="btn-pane-compact-mode"
            className={`flex h-7 items-center gap-1 rounded-md px-2 transition
              disabled:opacity-40 ${
                currentPaneMode !== 'auto'
                  ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
          >
            {currentPaneMode === 'compact' ? (
              <Smartphone className="h-3.5 w-3.5" />
            ) : (
              <Monitor className="h-3.5 w-3.5" />
            )}
            <span className="hidden xl:inline">{paneModeLabels[currentPaneMode]}</span>
          </button>

          <button
            type="button"
            disabled={!primaryService}
            onClick={() => {
              if (primaryService) {
                captureActiveServiceLoginQr();
                openModal('phoneLink');
              }
            }}
            title="Liên kết tài khoản điện thoại (QR / LAN)"
            aria-label="Liên kết điện thoại"
            data-testid="btn-toolbar-link-phone"
            className="flex h-7 items-center gap-1 rounded-md px-2 text-blue-600 transition
              hover:bg-blue-500/10 disabled:opacity-40 dark:text-blue-400"
          >
            <span aria-hidden="true">📱</span>
            <span className="hidden lg:inline">Liên kết ĐT</span>
          </button>

          <button
            type="button"
            disabled={!primaryService}
            onClick={() => {
              if (primaryService) {
                openModal('serviceCatalog', primaryService.id);
              }
            }}
            title="Chỉnh sửa ứng dụng đang mở"
            aria-label="Chỉnh sửa ứng dụng"
            data-testid="btn-toolbar-edit-service"
            className="flex h-7 items-center gap-1 rounded-md px-2 text-slate-600 transition
              hover:bg-slate-100 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Sliders className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Sửa</span>
          </button>

          {primaryService && confirmRemoveId === primaryService.id ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  deleteService(primaryService.id);
                  setConfirmRemoveId(null);
                }}
                data-testid="btn-toolbar-confirm-remove"
                className="flex h-7 items-center gap-1 rounded-md bg-rose-600 px-2 font-semibold
                  text-white hover:bg-rose-500"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Xóa?</span>
              </button>
              <button
                type="button"
                onClick={() => setConfirmRemoveId(null)}
                aria-label="Hủy xóa ứng dụng"
                className="flex h-7 items-center rounded-md px-1.5 text-slate-500
                  hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={!primaryService}
              onClick={() => {
                if (primaryService) {
                  setConfirmRemoveId(primaryService.id);
                }
              }}
              title="Xóa ứng dụng khỏi bàn làm việc"
              aria-label="Xóa ứng dụng"
              data-testid="btn-toolbar-remove-service"
              className="flex h-7 items-center gap-1 rounded-md px-2 text-rose-600 transition
                hover:bg-rose-500/10 disabled:opacity-40 dark:text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">Xóa</span>
            </button>
          )}

          <div className="mx-0.5 h-4 w-px bg-slate-200 dark:bg-slate-700" />

          {/* 4-Shape Layout Popover Trigger */}
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              setLayoutPopoverOpen(!isLayoutPopoverOpen);
            }}
            title="Chọn bố cục chia khung (Ctrl+\)"
            aria-label="Bố cục chia khung"
            data-testid="btn-layout-popover"
            className={`flex h-7 items-center gap-1.5 rounded-md px-2.5 font-medium transition ${
              effectiveLayout !== 'single' || isLayoutPopoverOpen
                ? 'bg-violet-600 text-white hover:bg-violet-500'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            <Columns2 className="h-3.5 w-3.5" />
            <span>{LAYOUT_SHORT_LABELS[effectiveLayout] ?? 'Chia khung'}</span>
            <ChevronDown className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* 4-Shape Layout Popover */}
      {isLayoutPopoverOpen && (
        <TileLayoutPopover
          effectiveLayout={effectiveLayout}
          isThreePane={isThreePane}
          splitService={splitService}
          tertiaryService={tertiaryService}
          splitCandidates={splitCandidates}
          tertiaryCandidates={tertiaryCandidates}
          onClose={() => setLayoutPopoverOpen(false)}
        />
      )}

      {/* Collapsible Find-in-Page Bar */}
      {findBarOpen && (
        <div
          className="flex items-center gap-2 border-t border-slate-200 bg-slate-50 px-3 py-1.5
            text-xs dark:border-slate-800 dark:bg-slate-950"
          data-testid="find-in-page-bar"
        >
          <Search className="h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={findQuery}
            onChange={(event) => setFindQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                findNext(!event.shiftKey);
              } else if (event.key === 'Escape') {
                setFindBarOpen(false);
              }
            }}
            placeholder="Tìm nội dung trong khung chat đang mở..."
            aria-label="Tìm trong trang đang mở"
            className="h-6 flex-1 rounded border border-slate-300 bg-white px-2 text-xs
              text-slate-800 focus:border-blue-500 focus:outline-none
              dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          <button
            type="button"
            onClick={() => findNext(false)}
            aria-label="Kết quả trước"
            className="flex h-6 w-6 items-center justify-center rounded hover:bg-slate-200
              dark:hover:bg-slate-800"
          >
            <ChevronUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => findNext(true)}
            aria-label="Kết quả tiếp theo"
            className="flex h-6 w-6 items-center justify-center rounded hover:bg-slate-200
              dark:hover:bg-slate-800"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setFindBarOpen(false)}
            aria-label="Đóng thanh tìm kiếm"
            className="flex h-6 w-6 items-center justify-center rounded hover:bg-slate-200
              dark:hover:bg-slate-800"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
