import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BedDouble, Plus, Sparkles } from 'lucide-react';
import {
  getRecipe,
  type ServiceInstance,
  type TileLayoutPreset,
  type ViewportBounds,
} from '@onechat/shared';
import { useTranslation } from '../lib/i18n';
import { snapSplitRatio, type PaneSlot } from '../lib/panes';
import { PANE_HEADER_HEIGHT, PaneDropZones, PaneErrorCard, PaneHeader } from './PaneChrome';
import { ServiceIcon } from './ServiceIcon';
import {
  getActiveWorkspace,
  getWorkspaceServices,
  isThreePaneLayout,
  resolveEffectiveTileLayout,
  useAppStore,
} from '../stores/useAppStore';

interface HibernationCardProps {
  service: ServiceInstance;
  lastKnownMemoryMb?: number;
  onWake: (serviceId: string) => void;
}

function HibernationCard({
  service,
  lastKnownMemoryMb = 0,
  onWake,
}: HibernationCardProps): React.ReactElement {
  const t = useTranslation();
  const recipe = getRecipe(service.recipeId);
  const savedMbLabel = lastKnownMemoryMb > 0 ? `${Math.round(lastKnownMemoryMb)} MB` : '~185 MB';
  return (
    <div
      className="flex h-full w-full flex-col items-center justify-center bg-slate-50/95 p-6
        text-center dark:bg-slate-950/95"
      data-testid={`hibernation-card-${service.id}`}
    >
      <div
        className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl text-white shadow-md"
        style={{ backgroundColor: recipe.accentColor }}
      >
        <BedDouble className="h-7 w-7" />
      </div>
      <h2 className="text-base font-semibold text-slate-800 dark:text-slate-100">
        {`${service.name} ${t('is sleeping')}`}
      </h2>
      <p className="mt-1 max-w-xs text-xs text-slate-500 dark:text-slate-400">
        {`${t('This app is resting to save')} ${savedMbLabel} ${t('RAM while unused.')}`}
      </p>
      <button
        type="button"
        onClick={() => onWake(service.id)}
        data-testid={`btn-wake-${service.id}`}
        className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2
          text-xs font-semibold text-white shadow transition hover:bg-blue-500"
      >
        <Sparkles className="h-3.5 w-3.5" />
        <span>{t('Wake now')}</span>
      </button>
    </div>
  );
}

interface SplitDividerProps {
  axis: 'horizontal' | 'vertical';
  accent: 'violet' | 'emerald';
  ariaLabel: string;
  testId: string;
  active: boolean;
  onMouseDown: (event: React.MouseEvent) => void;
  onKeyDown: (event: React.KeyboardEvent) => void;
  /** Double-click resets the split to an even 50/50. */
  onDoubleClick?: () => void;
  /** Live "60% · 40%" label shown while dragging. */
  ratioLabel?: string | null;
}

/** Formats a split ratio as a "60% · 40%" label. */
export function formatRatio(ratio: number): string {
  const first = Math.round(Math.min(0.8, Math.max(0.2, ratio)) * 100);
  return `${first}% · ${100 - first}%`;
}

function SplitDivider({
  axis,
  accent,
  ariaLabel,
  testId,
  active,
  onMouseDown,
  onKeyDown,
  onDoubleClick,
  ratioLabel,
}: SplitDividerProps): React.ReactElement {
  const isHorizontal = axis === 'horizontal';
  const accentBg =
    accent === 'emerald'
      ? 'hover:bg-emerald-500 focus:bg-emerald-500'
      : 'hover:bg-violet-500 focus:bg-violet-500';
  const activeBg = accent === 'emerald' ? 'bg-emerald-500' : 'bg-violet-500';
  const baseTrack = isHorizontal
    ? 'h-full w-1 cursor-col-resize before:-inset-x-2.5 before:inset-y-0'
    : 'h-1 w-full cursor-row-resize before:inset-x-0 before:-inset-y-2.5';
  const grabPill = isHorizontal ? 'h-8 w-0.5' : 'h-0.5 w-8';

  return (
    <button
      type="button"
      aria-label={ariaLabel}
      data-testid={testId}
      onMouseDown={onMouseDown}
      onKeyDown={onKeyDown}
      onDoubleClick={onDoubleClick}
      className={`group relative z-10 flex shrink-0 items-center justify-center p-0
        transition-colors duration-150 before:absolute before:content-[''] focus:outline-none
        ${baseTrack} ${active ? activeBg : `bg-slate-300 dark:bg-slate-700 ${accentBg}`}`}
    >
      <span
        aria-hidden="true"
        className={`rounded-full transition-opacity duration-150 ${grabPill} ${
          active
            ? 'bg-white/90 opacity-100'
            : 'bg-slate-500/70 opacity-0 group-hover:bg-white/90 group-hover:opacity-100 dark:bg-slate-300/70'
        }`}
      />
      {ratioLabel && (
        <span
          data-testid={`${testId}-ratio`}
          className="pointer-events-none absolute left-1/2 top-1/2 z-20 -translate-x-1/2 -translate-y-1/2
            whitespace-nowrap rounded-md bg-slate-900/90 px-2 py-0.5 text-[11px] font-semibold
            text-white shadow-lg dark:bg-white/90 dark:text-slate-900"
        >
          {ratioLabel}
        </span>
      )}
    </button>
  );
}

function serializeBounds(bounds: ViewportBounds | null): string {
  return bounds ? `${bounds.x},${bounds.y},${bounds.width},${bounds.height}` : 'null';
}

interface ComputedTileBounds {
  primary: ViewportBounds | null;
  secondary: ViewportBounds | null;
  tertiary: ViewportBounds | null;
}

const DIVIDER_GAP = 4;

/**
 * Computes exact 1-, 2-, or 3-pane DIP viewport rectangles for the active TileLayoutPreset.
 */
export function computeTileBounds(
  rect: { x: number; y: number; width: number; height: number },
  layout: TileLayoutPreset,
  hasPrimary: boolean,
  hasSecondary: boolean,
  hasTertiary: boolean,
  primaryRatio: number,
  secondaryRatio: number,
): ComputedTileBounds {
  const { x, y, width, height } = rect;
  if (!hasPrimary) {
    return { primary: null, secondary: null, tertiary: null };
  }
  if (layout === 'single' || !hasSecondary) {
    return { primary: { x, y, width, height }, secondary: null, tertiary: null };
  }

  if (layout === '2-row') {
    const primaryHeight = Math.max(0, Math.round(height * primaryRatio) - DIVIDER_GAP / 2);
    const secondaryY = y + primaryHeight + DIVIDER_GAP;
    const secondaryHeight = Math.max(0, height - primaryHeight - DIVIDER_GAP);
    return {
      primary: { x, y, width, height: primaryHeight },
      secondary: { x, y: secondaryY, width, height: secondaryHeight },
      tertiary: null,
    };
  }

  if (layout === '3-col' && hasTertiary) {
    const availWidth = Math.max(0, width - DIVIDER_GAP * 2);
    const firstFraction = Math.min(0.6, Math.max(0.2, (primaryRatio * 2) / 3));
    const w1 = Math.max(0, Math.round(availWidth * firstFraction));
    const remWidth = Math.max(0, availWidth - w1);
    const w2 = Math.max(0, Math.round(remWidth * secondaryRatio));
    const w3 = Math.max(0, remWidth - w2);
    return {
      primary: { x, y, width: w1, height },
      secondary: { x: x + w1 + DIVIDER_GAP, y, width: w2, height },
      tertiary: { x: x + w1 + DIVIDER_GAP + w2 + DIVIDER_GAP, y, width: w3, height },
    };
  }

  if (layout === 'main-left-2' && hasTertiary) {
    const primaryWidth = Math.max(0, Math.round(width * primaryRatio) - DIVIDER_GAP / 2);
    const rightX = x + primaryWidth + DIVIDER_GAP;
    const rightWidth = Math.max(0, width - primaryWidth - DIVIDER_GAP);
    const topHeight = Math.max(0, Math.round(height * secondaryRatio) - DIVIDER_GAP / 2);
    const bottomY = y + topHeight + DIVIDER_GAP;
    const bottomHeight = Math.max(0, height - topHeight - DIVIDER_GAP);
    return {
      primary: { x, y, width: primaryWidth, height },
      secondary: { x: rightX, y, width: rightWidth, height: topHeight },
      tertiary: { x: rightX, y: bottomY, width: rightWidth, height: bottomHeight },
    };
  }

  if (layout === 'main-right-2' && hasTertiary) {
    const leftWidth = Math.max(0, Math.round(width * (1 - primaryRatio)) - DIVIDER_GAP / 2);
    const rightX = x + leftWidth + DIVIDER_GAP;
    const rightWidth = Math.max(0, width - leftWidth - DIVIDER_GAP);
    const topHeight = Math.max(0, Math.round(height * secondaryRatio) - DIVIDER_GAP / 2);
    const bottomY = y + topHeight + DIVIDER_GAP;
    const bottomHeight = Math.max(0, height - topHeight - DIVIDER_GAP);
    return {
      primary: { x: rightX, y, width: rightWidth, height },
      secondary: { x, y, width: leftWidth, height: topHeight },
      tertiary: { x, y: bottomY, width: leftWidth, height: bottomHeight },
    };
  }

  if (layout === '2-top-1-bottom' && hasTertiary) {
    const topHeight = Math.max(0, Math.round(height * primaryRatio) - DIVIDER_GAP / 2);
    const bottomY = y + topHeight + DIVIDER_GAP;
    const bottomHeight = Math.max(0, height - topHeight - DIVIDER_GAP);
    const topLeftWidth = Math.max(0, Math.round(width * secondaryRatio) - DIVIDER_GAP / 2);
    const topRightX = x + topLeftWidth + DIVIDER_GAP;
    const topRightWidth = Math.max(0, width - topLeftWidth - DIVIDER_GAP);
    return {
      primary: { x, y, width: topLeftWidth, height: topHeight },
      secondary: { x: topRightX, y, width: topRightWidth, height: topHeight },
      tertiary: { x, y: bottomY, width, height: bottomHeight },
    };
  }

  // Default 2-col layout (also fallback when a 3-pane preset lacks a 3rd service)
  const primaryWidth = Math.max(0, Math.round(width * primaryRatio) - DIVIDER_GAP / 2);
  const secondaryX = x + primaryWidth + DIVIDER_GAP;
  const secondaryWidth = Math.max(0, width - primaryWidth - DIVIDER_GAP);
  return {
    primary: { x, y, width: primaryWidth, height },
    secondary: { x: secondaryX, y, width: secondaryWidth, height },
    tertiary: null,
  };
}

/**
 * Center chat viewport container. Observes its bounding box via ResizeObserver
 * to position 1-to-3 native Electron WebContentsViews, renders draggable 4px
 * dividers matching the active TileLayoutPreset, frozen snapshot previews behind
 * floating overlays, and hibernation cards.
 */
export function ChatViewport(): React.ReactElement {
  const t = useTranslation();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const rafIdRef = useRef<number | null>(null);
  const lastBoundsKeyRef = useRef<string>('');
  const [dragAxis, setDragAxis] = useState<'horizontal' | 'vertical' | null>(null);
  const [dragTarget, setDragTarget] = useState<'primary' | 'secondary' | null>(null);

  const config = useAppStore((s) => s.config);
  const sleepingIds = useAppStore((s) => s.sleepingIds);
  const serviceMetrics = useAppStore((s) => s.serviceMetrics);
  const serviceLoadErrors = useAppStore((s) => s.serviceLoadErrors);
  const loadingServiceIds = useAppStore((s) => s.loadingServiceIds);
  const viewPreviews = useAppStore((s) => s.viewPreviews);
  const activeDrawer = useAppStore((s) => s.activeDrawer);
  const findBarOpen = useAppStore((s) => s.findBarOpen);
  const syncViewportBounds = useAppStore((s) => s.syncViewportBounds);
  const previewSplitRatio = useAppStore((s) => s.previewSplitRatio);
  const setSplitRatio = useAppStore((s) => s.setSplitRatio);
  const previewSecondarySplitRatio = useAppStore((s) => s.previewSecondarySplitRatio);
  const setSecondarySplitRatio = useAppStore((s) => s.setSecondarySplitRatio);
  const wakeService = useAppStore((s) => s.wakeService);
  const openModal = useAppStore((s) => s.openModal);
  const resetSplitRatio = useAppStore((s) => s.resetSplitRatio);
  const focusedServiceId = useAppStore((s) => s.focusedServiceId);

  const activeWorkspace = getActiveWorkspace(config);
  const wsServices = activeWorkspace ? getWorkspaceServices(config, activeWorkspace.id) : [];
  const effectiveLayout = resolveEffectiveTileLayout(activeWorkspace);
  const primaryService =
    wsServices.find((svc) => svc.id === activeWorkspace?.activeServiceId) ?? null;
  const splitService =
    effectiveLayout !== 'single'
      ? (wsServices.find((svc) => svc.id === activeWorkspace?.splitServiceId) ?? null)
      : null;
  const tertiaryService = isThreePaneLayout(effectiveLayout)
    ? (wsServices.find((svc) => svc.id === activeWorkspace?.tertiaryServiceId) ?? null)
    : null;

  const primaryRatio = activeWorkspace?.splitRatio ?? 0.5;
  const secondaryRatio = activeWorkspace?.secondarySplitRatio ?? 0.5;
  const isMultiPane = Boolean(primaryService && splitService && effectiveLayout !== 'single');
  const targetServiceId =
    focusedServiceId &&
    [primaryService?.id, splitService?.id, tertiaryService?.id].includes(focusedServiceId)
      ? focusedServiceId
      : (primaryService?.id ?? null);

  const publishBounds = useCallback(
    (force = false): void => {
      const el = containerRef.current;
      if (!el) {
        return;
      }
      const rect = el.getBoundingClientRect();
      if (document.hidden && (rect.width <= 0 || rect.height <= 0)) {
        return;
      }
      const bounds = computeTileBounds(
        {
          x: Math.round(rect.x),
          y: Math.round(rect.y),
          width: Math.max(0, Math.round(rect.width)),
          height: Math.max(0, Math.round(rect.height)),
        },
        effectiveLayout,
        Boolean(primaryService),
        Boolean(splitService),
        Boolean(tertiaryService),
        primaryRatio,
        secondaryRatio,
      );
      if (isMultiPane) {
        // Native views start below each pane's DOM header so the header stays
        // visible and clickable.
        (['primary', 'secondary', 'tertiary'] as const).forEach((key) => {
          const pane = bounds[key];
          if (pane) {
            bounds[key] = {
              ...pane,
              y: pane.y + PANE_HEADER_HEIGHT,
              height: Math.max(0, pane.height - PANE_HEADER_HEIGHT),
            };
          }
        });
      }
      const boundsKey = [
        serializeBounds(bounds.primary),
        serializeBounds(bounds.secondary),
        serializeBounds(bounds.tertiary),
      ].join('|');
      if (!force && boundsKey === lastBoundsKeyRef.current) {
        return;
      }
      lastBoundsKeyRef.current = boundsKey;
      syncViewportBounds(bounds.primary, bounds.secondary, bounds.tertiary);
    },
    [
      syncViewportBounds,
      effectiveLayout,
      isMultiPane,
      primaryService,
      splitService,
      tertiaryService,
      primaryRatio,
      secondaryRatio,
    ],
  );

  const schedulePublishBounds = useCallback((): void => {
    if (typeof window.requestAnimationFrame !== 'function') {
      publishBounds();
      return;
    }
    if (rafIdRef.current !== null) {
      return;
    }
    rafIdRef.current = window.requestAnimationFrame(() => {
      rafIdRef.current = null;
      publishBounds();
    });
  }, [publishBounds]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) {
      return undefined;
    }
    publishBounds(true);

    const handleResize = (): void => schedulePublishBounds();
    const handleVisibilityChange = (): void => {
      if (!document.hidden) {
        publishBounds(true);
        schedulePublishBounds();
      }
    };
    window.addEventListener('resize', handleResize);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const cleanupCommon = (): void => {
      if (rafIdRef.current !== null && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(() => schedulePublishBounds());
      observer.observe(el);
      return () => {
        observer.disconnect();
        cleanupCommon();
      };
    }

    return cleanupCommon;
  }, [
    publishBounds,
    schedulePublishBounds,
    activeDrawer,
    findBarOpen,
    effectiveLayout,
    splitService?.id,
    tertiaryService?.id,
    sleepingIds,
  ]);

  const startDragResize = (
    event: React.MouseEvent,
    axis: 'horizontal' | 'vertical',
    target: 'primary' | 'secondary',
    invert = false,
  ): void => {
    event.preventDefault();
    draggingRef.current = true;
    setDragAxis(axis);
    setDragTarget(target);
    let latestRatio: number | null = null;

    const handleMouseMove = (moveEvent: MouseEvent): void => {
      if (!draggingRef.current || !containerRef.current) {
        return;
      }
      const rect = containerRef.current.getBoundingClientRect();
      if (axis === 'horizontal') {
        if (rect.width <= 0) return;
        const raw = (moveEvent.clientX - rect.left) / rect.width;
        const ratio = snapSplitRatio(invert ? 1 - raw : raw);
        latestRatio = ratio;
        if (target === 'primary') {
          previewSplitRatio(ratio);
        } else {
          previewSecondarySplitRatio(ratio);
        }
      } else {
        if (rect.height <= 0) return;
        const ratio = snapSplitRatio((moveEvent.clientY - rect.top) / rect.height);
        latestRatio = ratio;
        if (target === 'primary') {
          previewSplitRatio(ratio);
        } else {
          previewSecondarySplitRatio(ratio);
        }
      }
    };

    const handleMouseUp = (): void => {
      draggingRef.current = false;
      setDragAxis(null);
      setDragTarget(null);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      if (latestRatio !== null) {
        if (target === 'primary') {
          setSplitRatio(latestRatio);
        } else {
          setSecondarySplitRatio(latestRatio);
        }
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  const renderPaneContent = (service: ServiceInstance): React.ReactElement | null => {
    if (sleepingIds.includes(service.id)) {
      return (
        <HibernationCard
          service={service}
          lastKnownMemoryMb={serviceMetrics[service.id]?.lastKnownMemoryMb ?? 0}
          onWake={(id) => wakeService(id)}
        />
      );
    }
    if (serviceLoadErrors[service.id]) {
      return <PaneErrorCard service={service} />;
    }
    const previewSrc = viewPreviews[service.id];
    if (previewSrc) {
      return (
        <img
          src={previewSrc}
          alt=""
          aria-hidden="true"
          data-testid={`pane-preview-${service.id}`}
          className="pointer-events-none h-full w-full object-cover"
        />
      );
    }
    if (loadingServiceIds[service.id]) {
      return (
        <div
          className="flex h-full w-full flex-col items-center justify-center gap-3 p-6"
          data-testid={`pane-loading-${service.id}`}
          aria-busy="true"
        >
          <ServiceIcon service={service} className="h-11 w-11 rounded-2xl text-xs shadow-sm" />
          <div className="w-40 space-y-2">
            <div className="animate-shimmer h-2.5 w-full rounded-full bg-slate-200 dark:bg-slate-800" />
            <div className="animate-shimmer mx-auto h-2 w-2/3 rounded-full bg-slate-200/80 dark:bg-slate-800/80" />
          </div>
        </div>
      );
    }
    return null;
  };

  /**
   * Wraps pane content with its header (split layouts only) so users can see and pick
   * the active pane.
   */
  const renderPane = (service: ServiceInstance, slot: PaneSlot): React.ReactElement => (
    <div className="flex h-full w-full flex-col" data-pane-slot={slot}>
      {isMultiPane && (
        <PaneHeader service={service} slot={slot} focused={targetServiceId === service.id} />
      )}
      <div className="relative min-h-0 flex-1">{renderPaneContent(service)}</div>
    </div>
  );

  const renderPanes = (): React.ReactElement => {
    if (!primaryService) {
      return (
        <div
          className="flex h-full w-full flex-col items-center justify-center p-8 text-center"
          data-testid="empty-workspace-state"
        >
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            {t('No apps in this workspace')}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {t('Add Zalo, Telegram, Messenger, WhatsApp, Discord, Slack or any website.')}
          </p>
          <button
            type="button"
            onClick={() => openModal('serviceCatalog', null)}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2
              text-xs font-semibold text-white hover:bg-blue-500"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('Add your first app')}</span>
          </button>
        </div>
      );
    }

    if (effectiveLayout === 'single' || !splitService) {
      return (
        <div className="relative h-full w-full shrink-0" data-testid="primary-pane">
          {renderPaneContent(primaryService)}
        </div>
      );
    }

    if (effectiveLayout === '2-row') {
      return (
        <div className="flex h-full w-full flex-col">
          <div
            style={{ height: `${primaryRatio * 100}%` }}
            className="relative w-full shrink-0"
            data-testid="primary-pane"
          >
            {renderPane(primaryService, 'primary')}
          </div>
          <SplitDivider
            axis="vertical"
            accent="violet"
            ariaLabel={t('Resize split pane')}
            testId="split-view-divider"
            onDoubleClick={() => resetSplitRatio('primary')}
            ratioLabel={dragTarget === 'primary' ? formatRatio(primaryRatio) : null}
            active={dragTarget === 'primary'}
            onMouseDown={(event) => startDragResize(event, 'vertical', 'primary')}
            onKeyDown={(event) => {
              if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
                setSplitRatio(primaryRatio - 0.05);
              } else if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
                setSplitRatio(primaryRatio + 0.05);
              }
            }}
          />
          <div className="relative w-full flex-1" data-testid="split-pane">
            {renderPane(splitService, 'secondary')}
          </div>
        </div>
      );
    }

    if (effectiveLayout === '3-col' && tertiaryService) {
      const firstPct = Math.min(60, Math.max(20, (primaryRatio * 200) / 3));
      const remPct = 100 - firstPct;
      const secondPct = remPct * secondaryRatio;
      return (
        <>
          <div
            style={{ width: `${firstPct}%` }}
            className="relative h-full shrink-0"
            data-testid="primary-pane"
          >
            {renderPane(primaryService, 'primary')}
          </div>
          <SplitDivider
            axis="horizontal"
            accent="violet"
            ariaLabel={t('Resize split pane')}
            testId="split-view-divider"
            onDoubleClick={() => resetSplitRatio('primary')}
            ratioLabel={dragTarget === 'primary' ? formatRatio(primaryRatio) : null}
            active={dragTarget === 'primary'}
            onMouseDown={(event) => startDragResize(event, 'horizontal', 'primary')}
            onKeyDown={(event) => {
              if (event.key === 'ArrowLeft') setSplitRatio(primaryRatio - 0.05);
              if (event.key === 'ArrowRight') setSplitRatio(primaryRatio + 0.05);
            }}
          />
          <div
            style={{ width: `${secondPct}%` }}
            className="relative h-full shrink-0"
            data-testid="split-pane"
          >
            {renderPane(splitService, 'secondary')}
          </div>
          <SplitDivider
            axis="horizontal"
            accent="emerald"
            ariaLabel={t('Resize third pane')}
            testId="secondary-split-divider"
            onDoubleClick={() => resetSplitRatio('secondary')}
            ratioLabel={dragTarget === 'secondary' ? formatRatio(secondaryRatio) : null}
            active={dragTarget === 'secondary'}
            onMouseDown={(event) => startDragResize(event, 'horizontal', 'secondary')}
            onKeyDown={(event) => {
              if (event.key === 'ArrowLeft') setSecondarySplitRatio(secondaryRatio - 0.05);
              if (event.key === 'ArrowRight') setSecondarySplitRatio(secondaryRatio + 0.05);
            }}
          />
          <div className="relative h-full flex-1" data-testid="tertiary-pane">
            {renderPane(tertiaryService, 'tertiary')}
          </div>
        </>
      );
    }

    if (effectiveLayout === 'main-left-2' && tertiaryService) {
      return (
        <>
          <div
            style={{ width: `${primaryRatio * 100}%` }}
            className="relative h-full shrink-0"
            data-testid="primary-pane"
          >
            {renderPane(primaryService, 'primary')}
          </div>
          <SplitDivider
            axis="horizontal"
            accent="violet"
            ariaLabel={t('Resize split pane')}
            testId="split-view-divider"
            onDoubleClick={() => resetSplitRatio('primary')}
            ratioLabel={dragTarget === 'primary' ? formatRatio(primaryRatio) : null}
            active={dragTarget === 'primary'}
            onMouseDown={(event) => startDragResize(event, 'horizontal', 'primary')}
            onKeyDown={(event) => {
              if (event.key === 'ArrowLeft') setSplitRatio(primaryRatio - 0.05);
              if (event.key === 'ArrowRight') setSplitRatio(primaryRatio + 0.05);
            }}
          />
          <div className="flex h-full flex-1 flex-col">
            <div
              style={{ height: `${secondaryRatio * 100}%` }}
              className="relative w-full shrink-0"
              data-testid="split-pane"
            >
              {renderPane(splitService, 'secondary')}
            </div>
            <SplitDivider
              axis="vertical"
              accent="emerald"
              ariaLabel={t('Resize stacked pane')}
              testId="secondary-split-divider"
              onDoubleClick={() => resetSplitRatio('secondary')}
              ratioLabel={dragTarget === 'secondary' ? formatRatio(secondaryRatio) : null}
              active={dragTarget === 'secondary'}
              onMouseDown={(event) => startDragResize(event, 'vertical', 'secondary')}
              onKeyDown={(event) => {
                if (event.key === 'ArrowUp') setSecondarySplitRatio(secondaryRatio - 0.05);
                if (event.key === 'ArrowDown') setSecondarySplitRatio(secondaryRatio + 0.05);
              }}
            />
            <div className="relative w-full flex-1" data-testid="tertiary-pane">
              {renderPane(tertiaryService, 'tertiary')}
            </div>
          </div>
        </>
      );
    }

    if (effectiveLayout === 'main-right-2' && tertiaryService) {
      return (
        <>
          <div
            style={{ width: `${(1 - primaryRatio) * 100}%` }}
            className="flex h-full shrink-0 flex-col"
          >
            <div
              style={{ height: `${secondaryRatio * 100}%` }}
              className="relative w-full shrink-0"
              data-testid="split-pane"
            >
              {renderPane(splitService, 'secondary')}
            </div>
            <SplitDivider
              axis="vertical"
              accent="emerald"
              ariaLabel={t('Resize stacked pane')}
              testId="secondary-split-divider"
              onDoubleClick={() => resetSplitRatio('secondary')}
              ratioLabel={dragTarget === 'secondary' ? formatRatio(secondaryRatio) : null}
              active={dragTarget === 'secondary'}
              onMouseDown={(event) => startDragResize(event, 'vertical', 'secondary')}
              onKeyDown={(event) => {
                if (event.key === 'ArrowUp') setSecondarySplitRatio(secondaryRatio - 0.05);
                if (event.key === 'ArrowDown') setSecondarySplitRatio(secondaryRatio + 0.05);
              }}
            />
            <div className="relative w-full flex-1" data-testid="tertiary-pane">
              {renderPane(tertiaryService, 'tertiary')}
            </div>
          </div>
          <SplitDivider
            axis="horizontal"
            accent="violet"
            ariaLabel={t('Resize split pane')}
            testId="split-view-divider"
            onDoubleClick={() => resetSplitRatio('primary')}
            ratioLabel={dragTarget === 'primary' ? formatRatio(primaryRatio) : null}
            active={dragTarget === 'primary'}
            onMouseDown={(event) => startDragResize(event, 'horizontal', 'primary', true)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowLeft') setSplitRatio(primaryRatio + 0.05);
              if (event.key === 'ArrowRight') setSplitRatio(primaryRatio - 0.05);
            }}
          />
          <div className="relative h-full flex-1" data-testid="primary-pane">
            {renderPane(primaryService, 'primary')}
          </div>
        </>
      );
    }

    if (effectiveLayout === '2-top-1-bottom' && tertiaryService) {
      return (
        <div className="flex h-full w-full flex-col">
          <div style={{ height: `${primaryRatio * 100}%` }} className="flex w-full shrink-0">
            <div
              style={{ width: `${secondaryRatio * 100}%` }}
              className="relative h-full shrink-0"
              data-testid="primary-pane"
            >
              {renderPane(primaryService, 'primary')}
            </div>
            <SplitDivider
              axis="horizontal"
              accent="emerald"
              ariaLabel={t('Resize upper panes')}
              testId="secondary-split-divider"
              onDoubleClick={() => resetSplitRatio('secondary')}
              ratioLabel={dragTarget === 'secondary' ? formatRatio(secondaryRatio) : null}
              active={dragTarget === 'secondary'}
              onMouseDown={(event) => startDragResize(event, 'horizontal', 'secondary')}
              onKeyDown={(event) => {
                if (event.key === 'ArrowLeft') setSecondarySplitRatio(secondaryRatio - 0.05);
                if (event.key === 'ArrowRight') setSecondarySplitRatio(secondaryRatio + 0.05);
              }}
            />
            <div className="relative h-full flex-1" data-testid="split-pane">
              {renderPane(splitService, 'secondary')}
            </div>
          </div>
          <SplitDivider
            axis="vertical"
            accent="violet"
            ariaLabel={t('Resize top and bottom rows')}
            testId="split-view-divider"
            onDoubleClick={() => resetSplitRatio('primary')}
            ratioLabel={dragTarget === 'primary' ? formatRatio(primaryRatio) : null}
            active={dragTarget === 'primary'}
            onMouseDown={(event) => startDragResize(event, 'vertical', 'primary')}
            onKeyDown={(event) => {
              if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
                setSplitRatio(primaryRatio - 0.05);
              } else if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
                setSplitRatio(primaryRatio + 0.05);
              }
            }}
          />
          <div className="relative w-full flex-1" data-testid="tertiary-pane">
            {renderPane(tertiaryService, 'tertiary')}
          </div>
        </div>
      );
    }

    // Default 2-col layout
    return (
      <>
        <div
          style={{ width: `${primaryRatio * 100}%` }}
          className="relative h-full shrink-0"
          data-testid="primary-pane"
        >
          {renderPane(primaryService, 'primary')}
        </div>
        <SplitDivider
          axis="horizontal"
          accent="violet"
          ariaLabel={t('Resize split pane')}
          testId="split-view-divider"
          onDoubleClick={() => resetSplitRatio('primary')}
          ratioLabel={dragTarget === 'primary' ? formatRatio(primaryRatio) : null}
          active={dragTarget === 'primary'}
          onMouseDown={(event) => startDragResize(event, 'horizontal', 'primary')}
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft') {
              setSplitRatio(primaryRatio - 0.05);
            } else if (event.key === 'ArrowRight') {
              setSplitRatio(primaryRatio + 0.05);
            }
          }}
        />
        <div className="relative h-full flex-1" data-testid="split-pane">
          {renderPane(splitService, 'secondary')}
        </div>
      </>
    );
  };

  return (
    <main
      id="chat-viewport"
      ref={containerRef}
      data-testid="chat-viewport"
      className="relative flex flex-1 overflow-hidden bg-slate-50 dark:bg-slate-950"
    >
      {renderPanes()}
      <PaneDropZones layout={isMultiPane ? 'multi' : 'single'} />
      {dragAxis && (
        <div
          aria-hidden="true"
          data-testid="split-drag-shield"
          className={`fixed inset-0 z-50 bg-transparent ${
            dragAxis === 'horizontal' ? 'cursor-col-resize' : 'cursor-row-resize'
          }`}
        />
      )}
    </main>
  );
}
