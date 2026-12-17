import React, { useCallback, useEffect, useRef } from 'react';
import {
  BedDouble,
  ChevronDown,
  ChevronUp,
  Paperclip,
  Plus,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import {
  resolveEffectiveRecipe,
  resolveMobileDisplayMode,
  type ServiceInstance,
} from '@onechat/shared';
import { useMobileT } from '../lib/i18n';
import { isNativeMobilePlatform } from '../lib/mobileBridge';
import { getDisplayModeLabel } from '../lib/mobileUtils';
import {
  getActiveMobileWorkspace,
  getMobileWorkspaceServices,
  useMobileStore,
} from '../stores/useMobileStore';

interface HibernationWakeCardProps {
  service: ServiceInstance;
  onWake: (serviceId: string) => void;
}

function HibernationWakeCard({ service, onWake }: HibernationWakeCardProps): React.ReactElement {
  const recipe = resolveEffectiveRecipe(service);
  const t = useMobileT();
  return (
    <div
      data-testid={`hibernation-card-${service.id}`}
      className="flex h-full w-full flex-col items-center justify-center bg-slate-50/95 p-6
        text-center dark:bg-slate-950/95"
    >
      <div
        className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl text-white shadow-md"
        style={{ backgroundColor: recipe.accentColor }}
      >
        <BedDouble className="h-7 w-7" />
      </div>
      <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
        {t('{name} is Hibernating', { name: service.name })}
      </h2>
      <p className="mt-1 max-w-xs text-xs text-slate-500 dark:text-slate-400">
        {t('WebView instance suspended to conserve mobile RAM and battery.')}
      </p>
      <button
        type="button"
        onClick={() => onWake(service.id)}
        data-testid={`btn-wake-${service.id}`}
        className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs
          font-semibold text-white shadow active:scale-95"
      >
        <Sparkles className="h-3.5 w-3.5" />
        <span>{t('Wake Service')}</span>
      </button>
    </div>
  );
}

interface WebPreviewPaneProps {
  service: ServiceInstance;
  showFocusChatList: boolean;
  multiProfileSupported: boolean;
}

function WebPreviewPane({
  service,
  showFocusChatList,
  multiProfileSupported,
}: WebPreviewPaneProps): React.ReactElement {
  const recipe = resolveEffectiveRecipe(service);
  const resolvedMode = resolveMobileDisplayMode(service);
  const t = useMobileT();
  const modeLabel = t(getDisplayModeLabel(resolvedMode));

  return (
    <div
      data-testid={`preview-card-${service.id}`}
      className="flex h-full w-full flex-col items-center justify-center p-5 text-center"
    >
      <div
        className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl text-base font-bold
          text-white shadow-lg"
        style={{ backgroundColor: recipe.accentColor }}
      >
        {recipe.shortCode}
      </div>
      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{service.name}</h3>
      <p className="mt-0.5 max-w-xs truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
        {service.url}
      </p>
      <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5 text-[11px]">
        <span
          className="rounded-full bg-blue-500/10 px-2.5 py-1 font-semibold text-blue-700
            dark:text-blue-300"
        >
          {t('{mode} Mode', { mode: modeLabel })}
        </span>
        {resolvedMode === 'desktop-focus' && (
          <span
            className="rounded-full bg-indigo-500/10 px-2.5 py-1 font-medium text-indigo-700
              dark:text-indigo-300"
          >
            {showFocusChatList ? t('Chat Sidebar Visible') : t('Conversation Focused')}
          </span>
        )}
        <span
          className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-1
            font-medium text-emerald-700 dark:text-emerald-300"
        >
          <ShieldCheck className="h-3 w-3" />
          <span>{multiProfileSupported ? `profile_${service.id}` : 'default_profile'}</span>
        </span>
      </div>
    </div>
  );
}

/**
 * Center WebView stage container for Android phones, tablets, and foldables.
 * Measures exact DIP viewport rectangles via `getBoundingClientRect()` and
 * `ResizeObserver` for native `ServiceWebViewPool` FrameLayout positioning,
 * renders an inline Find-in-Page bar, armed shelf banner, split-view divider,
 * and hibernated wake cards.
 */
export function MobileViewportStage(): React.ReactElement {
  const stageRef = useRef<HTMLElement | null>(null);
  const draggingRef = useRef(false);

  const config = useMobileStore((s) => s.config);
  const runtimeInfo = useMobileStore((s) => s.runtimeInfo);
  const hibernatedMap = useMobileStore((s) => s.hibernatedMap);
  const shelfItems = useMobileStore((s) => s.shelfItems);
  const armedShelfItemId = useMobileStore((s) => s.armedShelfItemId);
  const showFocusChatList = useMobileStore((s) => s.showFocusChatList);
  const findBarOpen = useMobileStore((s) => s.findBarOpen);
  const findQuery = useMobileStore((s) => s.findQuery);
  const imeBottomInset = useMobileStore((s) => s.imeBottomInset);
  const activeSheet = useMobileStore((s) => s.activeSheet);
  const overflowMenuOpen = useMobileStore((s) => s.overflowMenuOpen);
  const isLocked = useMobileStore((s) => s.isLocked);

  const syncViewportBounds = useMobileStore((s) => s.syncViewportBounds);
  const setSplitRatio = useMobileStore((s) => s.setSplitRatio);
  const wakeService = useMobileStore((s) => s.wakeService);
  const openSheet = useMobileStore((s) => s.openSheet);
  const setFindQuery = useMobileStore((s) => s.setFindQuery);
  const findNext = useMobileStore((s) => s.findNext);
  const closeFindBar = useMobileStore((s) => s.closeFindBar);
  const toggleArmShelfItem = useMobileStore((s) => s.toggleArmShelfItem);
  const t = useMobileT();

  const activeWorkspace = getActiveMobileWorkspace(config);
  const wsServices = activeWorkspace ? getMobileWorkspaceServices(config, activeWorkspace.id) : [];
  const primaryService =
    wsServices.find((svc) => svc.id === activeWorkspace?.activeServiceId) ?? null;
  const splitService = wsServices.find((svc) => svc.id === activeWorkspace?.splitServiceId) ?? null;
  const splitRatio = activeWorkspace?.splitRatio ?? 0.5;
  const armedItem = shelfItems.find((item) => item.id === armedShelfItemId) ?? null;
  const isNative = isNativeMobilePlatform();

  const publishBounds = useCallback((): void => {
    const el = stageRef.current;
    if (!el) {
      return;
    }
    const rect = el.getBoundingClientRect();
    const x = Math.round(rect.x);
    const y = Math.round(rect.y);
    const width = Math.max(0, Math.round(rect.width));
    const height = Math.max(0, Math.round(rect.height) - Math.max(0, Math.round(imeBottomInset)));

    if (!primaryService) {
      syncViewportBounds(null, null);
      return;
    }

    if (splitService) {
      const dividerWidth = 6;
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
  }, [syncViewportBounds, primaryService, splitService, splitRatio, imeBottomInset]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) {
      return undefined;
    }
    publishBounds();

    const onResize = (): void => publishBounds();
    window.addEventListener('resize', onResize);

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(() => publishBounds());
      observer.observe(el);
      return () => {
        observer.disconnect();
        window.removeEventListener('resize', onResize);
      };
    }

    return () => {
      window.removeEventListener('resize', onResize);
    };
  }, [
    publishBounds,
    findBarOpen,
    armedShelfItemId,
    activeSheet,
    overflowMenuOpen,
    isLocked,
    splitService?.id,
  ]);

  const handleDividerPointerDown = (event: React.PointerEvent): void => {
    event.preventDefault();
    draggingRef.current = true;

    const onMove = (moveEvent: PointerEvent): void => {
      if (!draggingRef.current || !stageRef.current) {
        return;
      }
      const rect = stageRef.current.getBoundingClientRect();
      if (rect.width <= 0) {
        return;
      }
      const ratio = (moveEvent.clientX - rect.left) / rect.width;
      setSplitRatio(ratio);
    };

    const onUp = (): void => {
      draggingRef.current = false;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const primarySleeping = primaryService ? Boolean(hibernatedMap[primaryService.id]) : false;
  const splitSleeping = splitService ? Boolean(hibernatedMap[splitService.id]) : false;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Armed 1-Tap Shelf Attachment Banner */}
      {armedItem && (
        <div
          data-testid="armed-shelf-banner"
          className="flex items-center justify-between gap-2 border-b border-emerald-500/30
            bg-emerald-500/15 px-3 py-1.5 text-[11px] font-medium text-emerald-800
            dark:text-emerald-200"
        >
          <div className="flex min-w-0 items-center gap-1.5">
            <Paperclip className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">
              {t('Armed ({name}): Tap 📎 inside any chat to attach immediately', {
                name: armedItem.fileName,
              })}
            </span>
          </div>
          <button
            type="button"
            onClick={() => toggleArmShelfItem(armedItem.id)}
            data-testid="btn-banner-disarm"
            className="shrink-0 rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold
              text-white"
          >
            {t('Disarm')}
          </button>
        </div>
      )}

      {/* Inline Find-in-Page Bar */}
      {findBarOpen && (
        <div
          data-testid="mobile-find-bar"
          className="flex items-center gap-1.5 border-b border-slate-200 bg-white px-2.5 py-1.5
            dark:border-slate-800 dark:bg-slate-900"
        >
          <input
            type="text"
            value={findQuery}
            onChange={(event) => setFindQuery(event.target.value)}
            placeholder={t('Find in chat...')}
            aria-label={t('Find in active chat')}
            data-testid="input-find-in-page"
            className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1
              text-xs text-slate-900 focus:border-blue-500 focus:outline-none
              dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          <button
            type="button"
            onClick={() => findNext(false)}
            aria-label={t('Previous match')}
            data-testid="btn-find-prev"
            className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300
              dark:hover:bg-slate-800"
          >
            <ChevronUp className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => findNext(true)}
            aria-label={t('Next match')}
            data-testid="btn-find-next"
            className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300
              dark:hover:bg-slate-800"
          >
            <ChevronDown className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => closeFindBar()}
            aria-label={t('Close find bar')}
            data-testid="btn-close-find"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400
              dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Measured Native / Preview WebView Viewport Stage */}
      <main
        ref={stageRef}
        data-testid="mobile-viewport-stage"
        className="mobile-viewport-stage relative flex min-h-0 flex-1 overflow-hidden bg-slate-50
          dark:bg-slate-950"
      >
        {!primaryService ? (
          <div
            data-testid="mobile-empty-workspace"
            className="flex h-full w-full flex-col items-center justify-center p-8 text-center"
          >
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
              {t('No services in this workspace yet')}
            </p>
            <p className="mt-1 max-w-xs text-xs text-slate-500 dark:text-slate-400">
              {t('Add Zalo, Telegram, Messenger, WhatsApp, Discord, Slack, or a custom HTTPS URL.')}
            </p>
            <button
              type="button"
              onClick={() => openSheet('catalog', null)}
              data-testid="btn-empty-add-service"
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2
                text-xs font-semibold text-white shadow active:scale-95"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('Add First Service')}</span>
            </button>
          </div>
        ) : (
          <>
            <div
              style={{ width: splitService ? `${splitRatio * 100}%` : '100%' }}
              data-testid="mobile-primary-pane"
              className="relative h-full shrink-0"
            >
              {primarySleeping && (
                <HibernationWakeCard service={primaryService} onWake={(id) => wakeService(id)} />
              )}
              {!primarySleeping && !isNative && (
                <WebPreviewPane
                  service={primaryService}
                  showFocusChatList={showFocusChatList}
                  multiProfileSupported={runtimeInfo.multiProfileSupported}
                />
              )}
            </div>

            {splitService && (
              <button
                type="button"
                aria-label={t('Resize split view panes')}
                data-testid="mobile-split-divider"
                onPointerDown={handleDividerPointerDown}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowLeft') {
                    setSplitRatio(splitRatio - 0.05);
                  } else if (event.key === 'ArrowRight') {
                    setSplitRatio(splitRatio + 0.05);
                  }
                }}
                className="z-10 h-full w-1.5 shrink-0 touch-none bg-slate-300 p-0
                  hover:bg-violet-500 focus:bg-violet-500 focus:outline-none dark:bg-slate-700"
              />
            )}

            {splitService && (
              <div data-testid="mobile-split-pane" className="relative h-full flex-1">
                {splitSleeping && (
                  <HibernationWakeCard service={splitService} onWake={(id) => wakeService(id)} />
                )}
                {!splitSleeping && !isNative && (
                  <WebPreviewPane
                    service={splitService}
                    showFocusChatList={false}
                    multiProfileSupported={runtimeInfo.multiProfileSupported}
                  />
                )}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
