import React, { useEffect, useRef, useState } from 'react';
import {
  BedDouble,
  ChevronDown,
  ChevronUp,
  Columns2,
  Minus,
  Monitor,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Search,
  Sliders,
  Smartphone,
  Sun,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { type DesktopPaneMode } from '@onechat/shared';
import { useTranslation } from '../lib/i18n';
import {
  getActiveWorkspace,
  getWorkspaceServices,
  isThreePaneLayout,
  resolveEffectiveTileLayout,
  useAppStore,
} from '../stores/useAppStore';
import { clampZoomFactor, stepZoomFactor } from '../lib/utils';
import { TileLayoutPopover } from './TileLayoutPopover';
import { PaneProgressBar } from './PaneChrome';
import { ServiceIcon } from './ServiceIcon';

const menuItemClass =
  'flex w-full items-center gap-2 px-3 py-1.5 text-left transition hover:bg-slate-100 ' +
  'disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-slate-800';
const menuTextClass = 'text-slate-700 dark:text-slate-200';

/**
 * 36px context toolbar above the chat viewport with active service info,
 * inline first-time split hint, editable zoom (+/-/%), <700px compact lock toggle,
 * mute, hibernation, phone link, edit/remove actions, 4-shape layout popover, and Ctrl+F bar.
 */
export function ContextToolbar(): React.ReactElement {
  const t = useTranslation();
  const LAYOUT_SHORT_LABELS: Record<string, string> = {
    single: t('One column'),
    '2-col': t('Two columns'),
    '2-row': t('Two rows'),
    '3-col': t('Three columns'),
    'main-left-2': t('Left + 2'),
    'main-right-2': t('Right + 2'),
    '2-top-1-bottom': t('2 above 1 below'),
  };
  const config = useAppStore((s) => s.config);
  const sleepingIds = useAppStore((s) => s.sleepingIds);
  const loadingServiceIds = useAppStore((s) => s.loadingServiceIds);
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
  const focusedServiceId = useAppStore((s) => s.focusedServiceId);
  const isToolbarMoreOpen = useAppStore((s) => s.isToolbarMoreOpen);
  const setToolbarMoreOpen = useAppStore((s) => s.setToolbarMoreOpen);
  const reloadService = useAppStore((s) => s.reloadService);

  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [zoomInput, setZoomInput] = useState('100%');
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  const activeWorkspace = getActiveWorkspace(config);
  const wsServices = activeWorkspace ? getWorkspaceServices(config, activeWorkspace.id) : [];
  const effectiveLayout = resolveEffectiveTileLayout(activeWorkspace);
  const isThreePane = isThreePaneLayout(effectiveLayout);
  const layoutPrimaryService =
    wsServices.find((svc) => svc.id === activeWorkspace?.activeServiceId) ?? null;
  const splitService =
    effectiveLayout !== 'single'
      ? (wsServices.find((svc) => svc.id === activeWorkspace?.splitServiceId) ?? null)
      : null;
  const tertiaryService = isThreePane
    ? (wsServices.find((svc) => svc.id === activeWorkspace?.tertiaryServiceId) ?? null)
    : null;
  const isMultiPane = Boolean(layoutPrimaryService && splitService);
  // Toolbar actions follow the pane the user last clicked (falls back to the main pane).
  const primaryService =
    (focusedServiceId &&
      [layoutPrimaryService, splitService, tertiaryService].find(
        (svc) => svc?.id === focusedServiceId,
      )) ||
    layoutPrimaryService;
  let targetPaneLabel: string | null = null;
  if (isMultiPane && primaryService) {
    if (primaryService.id === splitService?.id) {
      targetPaneLabel = t('Pane 2');
    } else if (primaryService.id === tertiaryService?.id) {
      targetPaneLabel = t('Pane 3');
    } else {
      targetPaneLabel = t('Main pane');
    }
  }

  useEffect(() => {
    setConfirmRemoveId(null);
  }, [primaryService?.id]);

  // Close the overflow menu on any outside click.
  useEffect(() => {
    if (!isToolbarMoreOpen) {
      return undefined;
    }
    const close = (event: MouseEvent): void => {
      if (moreMenuRef.current?.contains(event.target as Node)) {
        return;
      }
      setToolbarMoreOpen(false);
    };
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [isToolbarMoreOpen, setToolbarMoreOpen]);

  useEffect(() => {
    const pct = Math.round((primaryService?.zoomFactor ?? 1) * 100);
    setZoomInput(`${pct}%`);
  }, [primaryService?.id, primaryService?.zoomFactor]);

  const isPrimarySleeping = primaryService ? sleepingIds.includes(primaryService.id) : false;
  const isPrimaryLoading = Boolean(
    primaryService && !isPrimarySleeping && loadingServiceIds[primaryService.id],
  );
  const primaryMemoryMb = primaryService ? (serviceMetrics[primaryService.id]?.memoryMb ?? 0) : 0;
  const isPrimaryMuted = primaryService
    ? primaryService.isMuted || primaryService.audioMuted
    : false;
  const splitCandidates = wsServices.filter((svc) => svc.id !== layoutPrimaryService?.id);
  const tertiaryCandidates = wsServices.filter(
    (svc) => svc.id !== layoutPrimaryService?.id && svc.id !== splitService?.id,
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
    auto: t('Auto <700px'),
    compact: t('Lock compact'),
    desktop: t('Desktop'),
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
              <ServiceIcon service={primaryService} className="h-5 w-5 rounded-md text-[8px]" />
              <span className="truncate font-semibold text-slate-800 dark:text-slate-100">
                {primaryService.name}
              </span>
              {targetPaneLabel && (
                <span
                  data-testid="toolbar-target-pane"
                  title={t('Toolbar actions apply to this pane. Click another pane to switch.')}
                  className="shrink-0 rounded-full bg-blue-500/10 px-1.5 py-0.5 text-[10px] font-semibold
                    text-blue-700 dark:text-blue-300"
                >
                  {targetPaneLabel}
                </span>
              )}
              {!isPrimarySleeping && primaryMemoryMb > 0 && (
                <span
                  data-testid="active-service-ram"
                  title={t('Process memory usage')}
                  className="shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 font-mono text-[10px]
                    font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                >
                  {`${Math.round(primaryMemoryMb)} MB`}
                </span>
              )}
              {showSplitHint && (
                <span
                  data-testid="split-view-hint"
                  className="ml-1 inline-flex shrink-0 items-center gap-1 rounded-full
                    bg-violet-500/12 px-2 py-0.5 text-[11px] font-medium text-violet-700
                    dark:text-violet-300"
                >
                  <span>{t('Shift+click to view side by side')}</span>
                  <button
                    type="button"
                    onClick={() => dismissSplitHint()}
                    aria-label={t('Hide split view hint')}
                    data-testid="btn-dismiss-split-hint"
                    className="rounded-full p-0.5 hover:bg-violet-500/20"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                </span>
              )}
            </>
          ) : (
            <span className="text-slate-500 dark:text-slate-400">{t('No app selected')}</span>
          )}
        </div>

        {/* Right: Quick controls */}
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={!primaryService}
            onClick={() => setFindBarOpen(!findBarOpen)}
            title={t('Find in page (Ctrl+F)')}
            data-testid="btn-find-toggle"
            className={`flex h-7 items-center gap-1 rounded-md px-2 transition
              disabled:opacity-40 ${
                findBarOpen
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
          >
            <Search className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t('Find')}</span>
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
              title={t('Zoom out (Ctrl+-)')}
              aria-label={t('Zoom out')}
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
              aria-label={t('Zoom level (%)')}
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
              title={t('Zoom in (Ctrl++)')}
              aria-label={t('Zoom in')}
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
            title={isPrimaryMuted ? t('Unmute app') : t('Mute app')}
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
            <span className="hidden md:inline">{isPrimaryMuted ? t('Muted') : t('Audio')}</span>
          </button>

          {/* Overflow menu: less frequent per-app actions */}
          <div className="relative" ref={moreMenuRef}>
            <button
              type="button"
              disabled={!primaryService}
              onClick={(event) => {
                event.stopPropagation();
                setConfirmRemoveId(null);
                setToolbarMoreOpen(!isToolbarMoreOpen);
              }}
              title={t('More actions')}
              aria-label={t('More actions')}
              aria-haspopup="menu"
              aria-expanded={isToolbarMoreOpen}
              data-testid="btn-toolbar-more"
              className={`flex h-7 w-7 items-center justify-center rounded-md transition disabled:opacity-40 ${
                isToolbarMoreOpen
                  ? 'bg-slate-200 text-slate-900 dark:bg-slate-700 dark:text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
            {isToolbarMoreOpen && primaryService && (
              <div
                role="menu"
                data-testid="toolbar-more-menu"
                className="animate-popover-in absolute right-0 top-8 z-50 w-60 overflow-hidden rounded-xl border
                  border-slate-200 bg-white py-1 text-xs shadow-xl dark:border-slate-700 dark:bg-slate-900"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    if (isPrimarySleeping) {
                      wakeService(primaryService.id);
                    } else {
                      hibernateService(primaryService.id);
                    }
                    setToolbarMoreOpen(false);
                  }}
                  title={isPrimarySleeping ? t('Wake app') : t('Sleep to save RAM')}
                  data-testid="btn-service-sleep"
                  className={`${menuItemClass} ${menuTextClass}`}
                >
                  {isPrimarySleeping ? (
                    <Sun className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <BedDouble className="h-3.5 w-3.5" />
                  )}
                  <span>{isPrimarySleeping ? t('Wake') : t('Put to sleep')}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    reloadService(primaryService.id);
                    setToolbarMoreOpen(false);
                  }}
                  data-testid="btn-toolbar-reload"
                  className={`${menuItemClass} ${menuTextClass}`}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>{t('Reload')}</span>
                  <kbd className="ml-auto text-[10px] text-slate-400">Ctrl+R</kbd>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={primaryService.recipeId === 'messenger'}
                  onClick={() => {
                    updateService(primaryService.id, {
                      desktopPaneMode: nextPaneMode[currentPaneMode],
                    });
                  }}
                  title={`${t('Narrow pane display mode <700px')}: ${paneModeLabels[currentPaneMode]}`}
                  aria-label={t('Lock narrow pane display mode')}
                  data-testid="btn-pane-compact-mode"
                  className={`${menuItemClass} ${menuTextClass}`}
                >
                  {currentPaneMode === 'compact' ? (
                    <Smartphone className="h-3.5 w-3.5" />
                  ) : (
                    <Monitor className="h-3.5 w-3.5" />
                  )}
                  <span>{t('Narrow pane display')}</span>
                  <span className="ml-auto text-[10px] text-slate-400">
                    {paneModeLabels[currentPaneMode]}
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setToolbarMoreOpen(false);
                    captureActiveServiceLoginQr();
                    openModal('phoneLink');
                  }}
                  title={t('Phone account link (QR / LAN)')}
                  aria-label={t('Link phone')}
                  data-testid="btn-toolbar-link-phone"
                  className={`${menuItemClass} ${menuTextClass}`}
                >
                  <span aria-hidden="true" className="w-3.5 text-center">
                    📱
                  </span>
                  <span>{t('Phone link')}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setToolbarMoreOpen(false);
                    openModal('serviceCatalog', primaryService.id);
                  }}
                  title={t('Edit active app')}
                  aria-label={t('Edit app')}
                  data-testid="btn-toolbar-edit-service"
                  className={`${menuItemClass} ${menuTextClass}`}
                >
                  <Sliders className="h-3.5 w-3.5" />
                  <span>{t('Edit app')}</span>
                </button>
                <div className="my-1 h-px bg-slate-100 dark:bg-slate-800" />
                {confirmRemoveId === primaryService.id ? (
                  <div className="flex items-center gap-1 px-2 py-1">
                    <button
                      type="button"
                      onClick={() => {
                        deleteService(primaryService.id);
                        setConfirmRemoveId(null);
                        setToolbarMoreOpen(false);
                      }}
                      data-testid="btn-toolbar-confirm-remove"
                      className="flex h-7 flex-1 items-center justify-center gap-1 rounded-md bg-rose-600 px-2 font-semibold
                        text-white hover:bg-rose-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>{t('Delete?')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmRemoveId(null)}
                      aria-label={t('Cancel app removal')}
                      className="flex h-7 items-center rounded-md px-1.5 text-slate-500
                        hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => setConfirmRemoveId(primaryService.id)}
                    title={t('Remove app from workspace')}
                    aria-label={t('Remove app')}
                    data-testid="btn-toolbar-remove-service"
                    className={`${menuItemClass} text-rose-600 dark:text-rose-400`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>{t('Remove app')}</span>
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="mx-0.5 h-4 w-px bg-slate-200 dark:bg-slate-700" />

          {/* 4-Shape Layout Popover Trigger */}
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              setLayoutPopoverOpen(!isLayoutPopoverOpen);
            }}
            title={t('Choose split layout (Ctrl+\\)')}
            aria-label={t('Split layout')}
            data-testid="btn-layout-popover"
            className={`flex h-7 items-center gap-1.5 rounded-md px-2.5 font-medium transition ${
              effectiveLayout !== 'single' || isLayoutPopoverOpen
                ? 'bg-violet-600 text-white hover:bg-violet-500'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            <Columns2 className="h-3.5 w-3.5" />
            <span>{LAYOUT_SHORT_LABELS[effectiveLayout] ?? t('Split view')}</span>
            <ChevronDown className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Real page-load progress on the toolbar edge (split panes show it in their header) */}
      {!isMultiPane && isPrimaryLoading && primaryService && (
        <div
          aria-hidden="true"
          data-testid="toolbar-loading-bar"
          className="pointer-events-none relative h-[2px] w-full overflow-hidden bg-blue-500/10"
        >
          <PaneProgressBar serviceId={primaryService.id} />
        </div>
      )}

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
            placeholder={t('Search the active chat...')}
            aria-label={t('Find in active page')}
            className="h-6 flex-1 rounded border border-slate-300 bg-white px-2 text-xs
              text-slate-800 focus:border-blue-500 focus:outline-none
              dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          <button
            type="button"
            onClick={() => findNext(false)}
            aria-label={t('Previous result')}
            className="flex h-6 w-6 items-center justify-center rounded hover:bg-slate-200
              dark:hover:bg-slate-800"
          >
            <ChevronUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => findNext(true)}
            aria-label={t('Next result')}
            className="flex h-6 w-6 items-center justify-center rounded hover:bg-slate-200
              dark:hover:bg-slate-800"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setFindBarOpen(false)}
            aria-label={t('Close find bar')}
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
