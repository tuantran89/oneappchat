import React, { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  BedDouble,
  ChevronDown,
  ChevronUp,
  Columns2,
  Search,
  Sliders,
  Sun,
  Trash2,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
} from 'lucide-react';
import { resolveEffectiveRecipe, type TileLayoutPreset } from '@onechat/shared';
import {
  getActiveWorkspace,
  getWorkspaceServices,
  isThreePaneLayout,
  resolveEffectiveTileLayout,
  useAppStore,
} from '../stores/useAppStore';
import { getNextZoomFactor } from '../lib/utils';

/**
 * 36px context toolbar above the chat viewport with zoom, mute, hibernation,
 * split view controls, and a collapsible Ctrl+F Find-in-Page bar.
 */
export function ContextToolbar(): React.ReactElement {
  const config = useAppStore((s) => s.config);
  const sleepingIds = useAppStore((s) => s.sleepingIds);
  const serviceMetrics = useAppStore((s) => s.serviceMetrics);
  const findBarOpen = useAppStore((s) => s.findBarOpen);
  const findQuery = useAppStore((s) => s.findQuery);

  const setFindBarOpen = useAppStore((s) => s.setFindBarOpen);
  const setFindQuery = useAppStore((s) => s.setFindQuery);
  const findNext = useAppStore((s) => s.findNext);
  const setServiceZoom = useAppStore((s) => s.setServiceZoom);
  const toggleServiceMute = useAppStore((s) => s.toggleServiceMute);
  const hibernateService = useAppStore((s) => s.hibernateService);
  const wakeService = useAppStore((s) => s.wakeService);
  const toggleSplitView = useAppStore((s) => s.toggleSplitView);
  const setSplitService = useAppStore((s) => s.setSplitService);
  const swapSplitPanes = useAppStore((s) => s.swapSplitPanes);
  const setTileLayout = useAppStore((s) => s.setTileLayout);
  const setTertiaryService = useAppStore((s) => s.setTertiaryService);
  const openModal = useAppStore((s) => s.openModal);
  const captureActiveServiceLoginQr = useAppStore((s) => s.captureActiveServiceLoginQr);
  const deleteService = useAppStore((s) => s.deleteService);

  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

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

  const isPrimarySleeping = primaryService ? sleepingIds.includes(primaryService.id) : false;
  const primaryMemoryMb = primaryService ? (serviceMetrics[primaryService.id]?.memoryMb ?? 0) : 0;
  const isPrimaryMuted = primaryService
    ? primaryService.isMuted || primaryService.audioMuted
    : false;
  const splitCandidates = wsServices.filter((svc) => svc.id !== primaryService?.id);
  const tertiaryCandidates = wsServices.filter(
    (svc) => svc.id !== primaryService?.id && svc.id !== splitService?.id,
  );

  const handleCycleZoom = (): void => {
    if (!primaryService) {
      return;
    }
    const nextZoom = getNextZoomFactor(primaryService.zoomFactor);
    setServiceZoom(primaryService.id, nextZoom);
  };

  return (
    <div className="shrink-0 border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/90">
      <div
        className="flex h-[36px] items-center justify-between px-3 text-xs"
        data-testid="context-toolbar"
      >
        {/* Left: Active service indicator */}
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
                  title="Live renderer memory usage"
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
            </>
          ) : (
            <span className="text-slate-500 dark:text-slate-400">No active chat service</span>
          )}
        </div>

        {/* Right: Quick controls */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!primaryService}
            onClick={() => setFindBarOpen(!findBarOpen)}
            title="Find in Page (Ctrl+F)"
            data-testid="btn-find-toggle"
            className={`flex h-7 items-center gap-1 rounded-md px-2 transition
              disabled:opacity-40 ${
                findBarOpen
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
          >
            <Search className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Find</span>
          </button>

          <button
            type="button"
            disabled={!primaryService}
            onClick={handleCycleZoom}
            title="Cycle Zoom (90% / 100% / 110% / 125%)"
            data-testid="btn-zoom-cycle"
            className="flex h-7 items-center gap-1 rounded-md px-2 text-slate-600 transition
              hover:bg-slate-100 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <ZoomIn className="h-3.5 w-3.5" />
            <span>{`${Math.round((primaryService?.zoomFactor ?? 1) * 100)}%`}</span>
          </button>

          <button
            type="button"
            disabled={!primaryService}
            onClick={() => {
              if (primaryService) {
                toggleServiceMute(primaryService.id);
              }
            }}
            title={isPrimaryMuted ? 'Unmute Service Sound' : 'Mute Service Sound'}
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
            <span className="hidden md:inline">{isPrimaryMuted ? 'Muted' : 'Sound'}</span>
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
            title={isPrimarySleeping ? 'Wake Service' : 'Hibernate Service to save RAM'}
            data-testid="btn-service-sleep"
            className="flex h-7 items-center gap-1 rounded-md px-2 text-slate-600 transition
              hover:bg-slate-100 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {isPrimarySleeping ? (
              <>
                <Sun className="h-3.5 w-3.5 text-emerald-500" />
                <span className="hidden md:inline">Wake</span>
              </>
            ) : (
              <>
                <BedDouble className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Sleep</span>
              </>
            )}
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
            title="Link Phone Accounts (Approve Login via Android or QR Spotlight)"
            aria-label="Link Phone"
            data-testid="btn-toolbar-link-phone"
            className="flex h-7 items-center gap-1 rounded-md px-2 text-blue-600 transition
              hover:bg-blue-500/10 disabled:opacity-40 dark:text-blue-400"
          >
            <span aria-hidden="true">📱</span>
            <span className="hidden md:inline">Link Phone</span>
          </button>

          <button
            type="button"
            disabled={!primaryService}
            onClick={() => {
              if (primaryService) {
                openModal('serviceCatalog', primaryService.id);
              }
            }}
            title="Edit Active Service"
            aria-label="Edit Active Service"
            data-testid="btn-toolbar-edit-service"
            className="flex h-7 items-center gap-1 rounded-md px-2 text-slate-600 transition
              hover:bg-slate-100 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Sliders className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Edit</span>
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
                <span>Confirm?</span>
              </button>
              <button
                type="button"
                onClick={() => setConfirmRemoveId(null)}
                aria-label="Cancel removing service"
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
              title="Remove Active Service from Workspace"
              aria-label="Remove Active Service"
              data-testid="btn-toolbar-remove-service"
              className="flex h-7 items-center gap-1 rounded-md px-2 text-rose-600 transition
                hover:bg-rose-500/10 disabled:opacity-40 dark:text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">Remove</span>
            </button>
          )}

          <div className="mx-0.5 h-4 w-px bg-slate-200 dark:bg-slate-700" />

          <button
            type="button"
            onClick={() => toggleSplitView()}
            title="Toggle 2-Pane Split View (Ctrl+\)"
            data-testid="btn-toggle-split"
            className={`flex h-7 items-center gap-1.5 rounded-md px-2.5 font-medium transition ${
              splitService
                ? 'bg-violet-600 text-white hover:bg-violet-500'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            <Columns2 className="h-3.5 w-3.5" />
            <span>Split View</span>
          </button>

          <select
            aria-label="Tile layout preset"
            data-testid="select-tile-layout"
            value={effectiveLayout}
            onChange={(event) => setTileLayout(event.target.value as TileLayoutPreset)}
            className="h-7 rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-700
              focus:border-violet-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800
              dark:text-slate-200"
          >
            <option value="single">Single</option>
            <option value="2-col">2-Col</option>
            <option value="2-row">2-Row</option>
            <option value="main-left-2">Main Left + 2</option>
            <option value="main-right-2">Main Right + 2</option>
            <option value="3-col">3-Col</option>
          </select>

          {splitService && (
            <>
              <select
                aria-label="Right split pane service"
                data-testid="select-split-service"
                value={splitService.id}
                onChange={(event) => setSplitService(event.target.value)}
                className="h-7 rounded-md border border-slate-300 bg-white px-2 text-xs
                  text-slate-700 focus:border-violet-500 focus:outline-none
                  dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {splitCandidates.map((svc) => (
                  <option key={svc.id} value={svc.id}>
                    {svc.name}
                  </option>
                ))}
              </select>

              {isThreePane && tertiaryService && (
                <select
                  aria-label="Tertiary pane service"
                  data-testid="select-tertiary-service"
                  value={tertiaryService.id}
                  onChange={(event) => setTertiaryService(event.target.value)}
                  className="h-7 rounded-md border border-slate-300 bg-white px-2 text-xs
                    text-slate-700 focus:border-emerald-500 focus:outline-none
                    dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  {tertiaryCandidates.map((svc) => (
                    <option key={svc.id} value={svc.id}>
                      {svc.name}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                onClick={() => swapSplitPanes()}
                title="Swap Left & Right Panes"
                aria-label="Swap Split Panes"
                data-testid="btn-swap-panes"
                className="flex h-7 w-7 items-center justify-center rounded-md text-slate-600
                  hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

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
            placeholder="Find in active chat..."
            aria-label="Find in active chat"
            className="h-6 flex-1 rounded border border-slate-300 bg-white px-2 text-xs
              text-slate-800 focus:border-blue-500 focus:outline-none
              dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          <button
            type="button"
            onClick={() => findNext(false)}
            aria-label="Previous match"
            className="flex h-6 w-6 items-center justify-center rounded hover:bg-slate-200
              dark:hover:bg-slate-800"
          >
            <ChevronUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => findNext(true)}
            aria-label="Next match"
            className="flex h-6 w-6 items-center justify-center rounded hover:bg-slate-200
              dark:hover:bg-slate-800"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setFindBarOpen(false)}
            aria-label="Close find bar"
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
