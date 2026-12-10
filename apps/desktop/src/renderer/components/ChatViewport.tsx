import React, { useCallback, useEffect, useRef } from 'react';
import { BedDouble, Plus, Sparkles } from 'lucide-react';
import { getRecipe, type ServiceInstance } from '@onechat/shared';
import { getActiveWorkspace, getWorkspaceServices, useAppStore } from '../stores/useAppStore';

interface HibernationCardProps {
  service: ServiceInstance;
  onWake: (serviceId: string) => void;
}

function HibernationCard({ service, onWake }: HibernationCardProps): React.ReactElement {
  const recipe = getRecipe(service.recipeId);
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
        {`${service.name} is Hibernating`}
      </h2>
      <p className="mt-1 max-w-xs text-xs text-slate-500 dark:text-slate-400">
        This chat service was put to sleep to save ~185 MB of RAM while idle.
      </p>
      <button
        type="button"
        onClick={() => onWake(service.id)}
        data-testid={`btn-wake-${service.id}`}
        className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2
          text-xs font-semibold text-white shadow transition hover:bg-blue-500"
      >
        <Sparkles className="h-3.5 w-3.5" />
        <span>Wake Now</span>
      </button>
    </div>
  );
}

/**
 * Center chat viewport container. Observes its bounding box via ResizeObserver
 * to position native Electron WebContentsViews, renders the 4px draggable
 * SplitViewDivider when split mode is active, and displays hibernation cards.
 */
export function ChatViewport(): React.ReactElement {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  const config = useAppStore((s) => s.config);
  const sleepingIds = useAppStore((s) => s.sleepingIds);
  const activeDrawer = useAppStore((s) => s.activeDrawer);
  const findBarOpen = useAppStore((s) => s.findBarOpen);
  const syncViewportBounds = useAppStore((s) => s.syncViewportBounds);
  const setSplitRatio = useAppStore((s) => s.setSplitRatio);
  const wakeService = useAppStore((s) => s.wakeService);
  const openModal = useAppStore((s) => s.openModal);

  const activeWorkspace = getActiveWorkspace(config);
  const wsServices = activeWorkspace ? getWorkspaceServices(config, activeWorkspace.id) : [];
  const primaryService =
    wsServices.find((svc) => svc.id === activeWorkspace?.activeServiceId) ?? null;
  const splitService = wsServices.find((svc) => svc.id === activeWorkspace?.splitServiceId) ?? null;
  const splitRatio = activeWorkspace?.splitRatio ?? 0.5;

  const publishBounds = useCallback((): void => {
    const el = containerRef.current;
    if (!el) {
      return;
    }
    const rect = el.getBoundingClientRect();
    const x = Math.round(rect.x);
    const y = Math.round(rect.y);
    const width = Math.max(0, Math.round(rect.width));
    const height = Math.max(0, Math.round(rect.height));

    if (!primaryService) {
      syncViewportBounds(null, null);
      return;
    }

    if (splitService) {
      const dividerWidth = 4;
      const primaryWidth = Math.max(0, Math.round(width * splitRatio) - dividerWidth / 2);
      const secondaryX = x + primaryWidth + dividerWidth;
      const secondaryWidth = Math.max(0, width - primaryWidth - dividerWidth);
      syncViewportBounds(
        { x, y, width: primaryWidth, height },
        { x: secondaryX, y, width: secondaryWidth, height },
      );
      return;
    }

    syncViewportBounds({ x, y, width, height }, null);
  }, [syncViewportBounds, primaryService, splitService, splitRatio]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) {
      return undefined;
    }
    publishBounds();

    const handleResize = (): void => publishBounds();
    window.addEventListener('resize', handleResize);

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(() => publishBounds());
      observer.observe(el);
      return () => {
        observer.disconnect();
        window.removeEventListener('resize', handleResize);
      };
    }

    return () => {
      window.removeEventListener('resize', handleResize);
    };
  }, [publishBounds, activeDrawer, findBarOpen, splitService?.id]);

  const handleDividerMouseDown = (event: React.MouseEvent): void => {
    event.preventDefault();
    draggingRef.current = true;

    const handleMouseMove = (moveEvent: MouseEvent): void => {
      if (!draggingRef.current || !containerRef.current) {
        return;
      }
      const rect = containerRef.current.getBoundingClientRect();
      if (rect.width <= 0) {
        return;
      }
      const nextRatio = (moveEvent.clientX - rect.left) / rect.width;
      setSplitRatio(nextRatio);
    };

    const handleMouseUp = (): void => {
      draggingRef.current = false;
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  const primarySleeping = primaryService ? sleepingIds.includes(primaryService.id) : false;
  const splitSleeping = splitService ? sleepingIds.includes(splitService.id) : false;

  return (
    <main
      id="chat-viewport"
      ref={containerRef}
      data-testid="chat-viewport"
      className="relative flex flex-1 overflow-hidden bg-slate-50 dark:bg-slate-950"
    >
      {!primaryService ? (
        <div
          className="flex h-full w-full flex-col items-center justify-center p-8 text-center"
          data-testid="empty-workspace-state"
        >
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            No services in this workspace yet
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Add Zalo, Telegram, Messenger, WhatsApp, Discord, Slack, or any custom web app.
          </p>
          <button
            type="button"
            onClick={() => openModal('serviceCatalog', null)}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2
              text-xs font-semibold text-white hover:bg-blue-500"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add First Service</span>
          </button>
        </div>
      ) : (
        <>
          {/* Primary Pane */}
          <div
            style={{ width: splitService ? `${splitRatio * 100}%` : '100%' }}
            className="relative h-full shrink-0"
            data-testid="primary-pane"
          >
            {primarySleeping && (
              <HibernationCard service={primaryService} onWake={(id) => wakeService(id)} />
            )}
          </div>

          {/* 4px Draggable Split View Divider */}
          {splitService && (
            <button
              type="button"
              aria-label="Resize split view panes"
              data-testid="split-view-divider"
              onMouseDown={handleDividerMouseDown}
              onKeyDown={(event) => {
                if (event.key === 'ArrowLeft') {
                  setSplitRatio(splitRatio - 0.05);
                } else if (event.key === 'ArrowRight') {
                  setSplitRatio(splitRatio + 0.05);
                }
              }}
              className="z-10 h-full w-1 shrink-0 cursor-col-resize bg-slate-300 p-0 transition
                hover:bg-violet-500 focus:bg-violet-500 focus:outline-none dark:bg-slate-700"
            />
          )}

          {/* Right Split Pane */}
          {splitService && (
            <div className="relative h-full flex-1" data-testid="split-pane">
              {splitSleeping && (
                <HibernationCard service={splitService} onWake={(id) => wakeService(id)} />
              )}
            </div>
          )}
        </>
      )}
    </main>
  );
}
