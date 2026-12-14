import React, { useCallback, useEffect, useRef } from 'react';
import { BedDouble, Plus, Sparkles } from 'lucide-react';
import {
  getRecipe,
  type ServiceInstance,
  type TileLayoutPreset,
  type ViewportBounds,
} from '@onechat/shared';
import { useTranslation } from '../lib/i18n';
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

  const config = useAppStore((s) => s.config);
  const sleepingIds = useAppStore((s) => s.sleepingIds);
  const serviceMetrics = useAppStore((s) => s.serviceMetrics);
  const serviceLoadErrors = useAppStore((s) => s.serviceLoadErrors);
  const reloadService = useAppStore((s) => s.reloadService);
  const viewPreviews = useAppStore((s) => s.viewPreviews);
  const activeDrawer = useAppStore((s) => s.activeDrawer);
  const findBarOpen = useAppStore((s) => s.findBarOpen);
  const syncViewportBounds = useAppStore((s) => s.syncViewportBounds);
  const setSplitRatio = useAppStore((s) => s.setSplitRatio);
  const setSecondarySplitRatio = useAppStore((s) => s.setSecondarySplitRatio);
  const wakeService = useAppStore((s) => s.wakeService);
  const openModal = useAppStore((s) => s.openModal);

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

  const publishBounds = useCallback((): void => {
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
    syncViewportBounds(bounds.primary, bounds.secondary, bounds.tertiary);
  }, [
    syncViewportBounds,
    effectiveLayout,
    primaryService,
    splitService,
    tertiaryService,
    primaryRatio,
    secondaryRatio,
  ]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) {
      return undefined;
    }
    publishBounds();

    const handleResize = (): void => publishBounds();
    const handleVisibilityChange = (): void => {
      if (!document.hidden) {
        publishBounds();
        if (typeof window.requestAnimationFrame === 'function') {
          window.requestAnimationFrame(() => publishBounds());
        }
      }
    };
    window.addEventListener('resize', handleResize);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(() => publishBounds());
      observer.observe(el);
      return () => {
        observer.disconnect();
        window.removeEventListener('resize', handleResize);
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      };
    }

    return () => {
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [
    publishBounds,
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

    const handleMouseMove = (moveEvent: MouseEvent): void => {
      if (!draggingRef.current || !containerRef.current) {
        return;
      }
      const rect = containerRef.current.getBoundingClientRect();
      if (axis === 'horizontal') {
        if (rect.width <= 0) return;
        const raw = (moveEvent.clientX - rect.left) / rect.width;
        const ratio = invert ? 1 - raw : raw;
        if (target === 'primary') {
          setSplitRatio(ratio);
        } else {
          setSecondarySplitRatio(ratio);
        }
      } else {
        if (rect.height <= 0) return;
        const ratio = (moveEvent.clientY - rect.top) / rect.height;
        if (target === 'primary') {
          setSplitRatio(ratio);
        } else {
          setSecondarySplitRatio(ratio);
        }
      }
    };

    const handleMouseUp = (): void => {
      draggingRef.current = false;
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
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
      return (
        <div
          className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center"
          role="status"
          data-testid={`service-load-error-${service.id}`}
        >
          <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
            {`${service.name} ${t('could not load.')}`}
          </p>
          <button
            type="button"
            onClick={() => reloadService(service.id)}
            className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
          >
            {t('Reload')}
          </button>
        </div>
      );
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
    return null;
  };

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
            {renderPaneContent(primaryService)}
          </div>
          <button
            type="button"
            aria-label={t('Resize split pane')}
            data-testid="split-view-divider"
            onMouseDown={(event) => startDragResize(event, 'vertical', 'primary')}
            onKeyDown={(event) => {
              if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
                setSplitRatio(primaryRatio - 0.05);
              } else if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
                setSplitRatio(primaryRatio + 0.05);
              }
            }}
            className="z-10 h-1 w-full shrink-0 cursor-row-resize bg-slate-300 p-0 transition
              hover:bg-violet-500 focus:bg-violet-500 focus:outline-none dark:bg-slate-700"
          />
          <div className="relative w-full flex-1" data-testid="split-pane">
            {renderPaneContent(splitService)}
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
            {renderPaneContent(primaryService)}
          </div>
          <button
            type="button"
            aria-label={t('Resize split pane')}
            data-testid="split-view-divider"
            onMouseDown={(event) => startDragResize(event, 'horizontal', 'primary')}
            onKeyDown={(event) => {
              if (event.key === 'ArrowLeft') setSplitRatio(primaryRatio - 0.05);
              if (event.key === 'ArrowRight') setSplitRatio(primaryRatio + 0.05);
            }}
            className="z-10 h-full w-1 shrink-0 cursor-col-resize bg-slate-300 p-0 transition
              hover:bg-violet-500 focus:bg-violet-500 focus:outline-none dark:bg-slate-700"
          />
          <div
            style={{ width: `${secondPct}%` }}
            className="relative h-full shrink-0"
            data-testid="split-pane"
          >
            {renderPaneContent(splitService)}
          </div>
          <button
            type="button"
            aria-label={t('Resize third pane')}
            data-testid="secondary-split-divider"
            onMouseDown={(event) => startDragResize(event, 'horizontal', 'secondary')}
            onKeyDown={(event) => {
              if (event.key === 'ArrowLeft') setSecondarySplitRatio(secondaryRatio - 0.05);
              if (event.key === 'ArrowRight') setSecondarySplitRatio(secondaryRatio + 0.05);
            }}
            className="z-10 h-full w-1 shrink-0 cursor-col-resize bg-slate-300 p-0 transition
              hover:bg-emerald-500 focus:bg-emerald-500 focus:outline-none dark:bg-slate-700"
          />
          <div className="relative h-full flex-1" data-testid="tertiary-pane">
            {renderPaneContent(tertiaryService)}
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
            {renderPaneContent(primaryService)}
          </div>
          <button
            type="button"
            aria-label={t('Resize split pane')}
            data-testid="split-view-divider"
            onMouseDown={(event) => startDragResize(event, 'horizontal', 'primary')}
            onKeyDown={(event) => {
              if (event.key === 'ArrowLeft') setSplitRatio(primaryRatio - 0.05);
              if (event.key === 'ArrowRight') setSplitRatio(primaryRatio + 0.05);
            }}
            className="z-10 h-full w-1 shrink-0 cursor-col-resize bg-slate-300 p-0 transition
              hover:bg-violet-500 focus:bg-violet-500 focus:outline-none dark:bg-slate-700"
          />
          <div className="flex h-full flex-1 flex-col">
            <div
              style={{ height: `${secondaryRatio * 100}%` }}
              className="relative w-full shrink-0"
              data-testid="split-pane"
            >
              {renderPaneContent(splitService)}
            </div>
            <button
              type="button"
              aria-label={t('Resize stacked pane')}
              data-testid="secondary-split-divider"
              onMouseDown={(event) => startDragResize(event, 'vertical', 'secondary')}
              onKeyDown={(event) => {
                if (event.key === 'ArrowUp') setSecondarySplitRatio(secondaryRatio - 0.05);
                if (event.key === 'ArrowDown') setSecondarySplitRatio(secondaryRatio + 0.05);
              }}
              className="z-10 h-1 w-full shrink-0 cursor-row-resize bg-slate-300 p-0 transition
                hover:bg-emerald-500 focus:bg-emerald-500 focus:outline-none dark:bg-slate-700"
            />
            <div className="relative w-full flex-1" data-testid="tertiary-pane">
              {renderPaneContent(tertiaryService)}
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
              {renderPaneContent(splitService)}
            </div>
            <button
              type="button"
              aria-label={t('Resize stacked pane')}
              data-testid="secondary-split-divider"
              onMouseDown={(event) => startDragResize(event, 'vertical', 'secondary')}
              onKeyDown={(event) => {
                if (event.key === 'ArrowUp') setSecondarySplitRatio(secondaryRatio - 0.05);
                if (event.key === 'ArrowDown') setSecondarySplitRatio(secondaryRatio + 0.05);
              }}
              className="z-10 h-1 w-full shrink-0 cursor-row-resize bg-slate-300 p-0 transition
                hover:bg-emerald-500 focus:bg-emerald-500 focus:outline-none dark:bg-slate-700"
            />
            <div className="relative w-full flex-1" data-testid="tertiary-pane">
              {renderPaneContent(tertiaryService)}
            </div>
          </div>
          <button
            type="button"
            aria-label={t('Resize split pane')}
            data-testid="split-view-divider"
            onMouseDown={(event) => startDragResize(event, 'horizontal', 'primary', true)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowLeft') setSplitRatio(primaryRatio + 0.05);
              if (event.key === 'ArrowRight') setSplitRatio(primaryRatio - 0.05);
            }}
            className="z-10 h-full w-1 shrink-0 cursor-col-resize bg-slate-300 p-0 transition
              hover:bg-violet-500 focus:bg-violet-500 focus:outline-none dark:bg-slate-700"
          />
          <div className="relative h-full flex-1" data-testid="primary-pane">
            {renderPaneContent(primaryService)}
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
              {renderPaneContent(primaryService)}
            </div>
            <button
              type="button"
              aria-label={t('Resize upper panes')}
              data-testid="secondary-split-divider"
              onMouseDown={(event) => startDragResize(event, 'horizontal', 'secondary')}
              onKeyDown={(event) => {
                if (event.key === 'ArrowLeft') setSecondarySplitRatio(secondaryRatio - 0.05);
                if (event.key === 'ArrowRight') setSecondarySplitRatio(secondaryRatio + 0.05);
              }}
              className="z-10 h-full w-1 shrink-0 cursor-col-resize bg-slate-300 p-0 transition
                hover:bg-emerald-500 focus:bg-emerald-500 focus:outline-none dark:bg-slate-700"
            />
            <div className="relative h-full flex-1" data-testid="split-pane">
              {renderPaneContent(splitService)}
            </div>
          </div>
          <button
            type="button"
            aria-label={t('Resize top and bottom rows')}
            data-testid="split-view-divider"
            onMouseDown={(event) => startDragResize(event, 'vertical', 'primary')}
            onKeyDown={(event) => {
              if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
                setSplitRatio(primaryRatio - 0.05);
              } else if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
                setSplitRatio(primaryRatio + 0.05);
              }
            }}
            className="z-10 h-1 w-full shrink-0 cursor-row-resize bg-slate-300 p-0 transition
              hover:bg-violet-500 focus:bg-violet-500 focus:outline-none dark:bg-slate-700"
          />
          <div className="relative w-full flex-1" data-testid="tertiary-pane">
            {renderPaneContent(tertiaryService)}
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
          {renderPaneContent(primaryService)}
        </div>
        <button
          type="button"
          aria-label={t('Resize split pane')}
          data-testid="split-view-divider"
          onMouseDown={(event) => startDragResize(event, 'horizontal', 'primary')}
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft') {
              setSplitRatio(primaryRatio - 0.05);
            } else if (event.key === 'ArrowRight') {
              setSplitRatio(primaryRatio + 0.05);
            }
          }}
          className="z-10 h-full w-1 shrink-0 cursor-col-resize bg-slate-300 p-0 transition
            hover:bg-violet-500 focus:bg-violet-500 focus:outline-none dark:bg-slate-700"
        />
        <div className="relative h-full flex-1" data-testid="split-pane">
          {renderPaneContent(splitService)}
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
    </main>
  );
}
