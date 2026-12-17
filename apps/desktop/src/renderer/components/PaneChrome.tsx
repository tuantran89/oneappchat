import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  LogOut,
  Maximize2,
  Moon,
  RefreshCw,
  WifiOff,
  X,
} from 'lucide-react';
import type { ServiceInstance, ServiceLoadFailureInfo, ServiceLoadPhaseId } from '@onechat/shared';
import { getBridge } from '../lib/bridge';
import { useTranslation, type TranslationKey } from '../lib/i18n';
import type { PaneSlot } from '../lib/panes';
import { useAppStore } from '../stores/useAppStore';
import { ServiceIcon } from './ServiceIcon';

/** Height (px) of the per-pane header shown in split layouts; native views start below it. */
export const PANE_HEADER_HEIGHT = 28;

const PHASE_PROGRESS: Record<ServiceLoadPhaseId, number> = {
  start: 18,
  navigated: 50,
  'dom-ready': 82,
  done: 100,
};

/**
 * Maps the latest page-load phase to a progress percentage, or null when nothing is loading.
 *
 * @param loading - Whether the service is currently loading.
 * @param phase - Latest reported load phase.
 * @returns Progress percent (0–100) or null when idle.
 */
export function resolveLoadProgress(
  loading: boolean,
  phase: ServiceLoadPhaseId | undefined,
): number | null {
  if (!loading) {
    return phase && phase !== 'done' ? PHASE_PROGRESS[phase] : null;
  }
  return PHASE_PROGRESS[phase ?? 'start'] === 100 ? 95 : PHASE_PROGRESS[phase ?? 'start'];
}

/**
 * Thin page-load progress bar driven by real `did-start-loading → did-navigate → dom-ready → stop`
 * events; it fills to 100% then fades out.
 */
export function PaneProgressBar({
  serviceId,
  className = '',
}: {
  serviceId: string;
  className?: string;
}): React.ReactElement | null {
  const loading = useAppStore((s) => Boolean(s.loadingServiceIds[serviceId]));
  const phase = useAppStore((s) => s.serviceLoadPhases[serviceId]);
  const [visible, setVisible] = useState(loading);
  const progress = resolveLoadProgress(loading, phase);

  useEffect(() => {
    if (loading) {
      setVisible(true);
      return undefined;
    }
    const timer = window.setTimeout(() => setVisible(false), 450);
    return () => window.clearTimeout(timer);
  }, [loading]);

  if (!visible) {
    return null;
  }
  return (
    <div
      className={`pointer-events-none absolute inset-x-0 bottom-0 h-0.5 overflow-hidden ${className}`}
      role="progressbar"
      aria-label="Loading"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={loading ? (progress ?? 0) : 100}
      data-testid={`pane-progress-${serviceId}`}
    >
      <div
        className="pane-progress-bar h-full rounded-r-full bg-blue-500"
        style={{ width: `${loading ? (progress ?? 10) : 100}%`, opacity: loading ? 1 : 0 }}
      />
    </div>
  );
}

interface PaneHeaderProps {
  service: ServiceInstance;
  slot: PaneSlot;
  focused: boolean;
}

/**
 * Compact header above each pane in split layouts: shows which app is in the pane, highlights the
 * focused pane (the one toolbar actions apply to), and offers per-pane quick actions.
 */
export function PaneHeader({ service, slot, focused }: PaneHeaderProps): React.ReactElement {
  const t = useTranslation();
  const badge = useAppStore((s) => s.badges[service.id]);
  const isSleeping = useAppStore((s) => s.sleepingIds.includes(service.id));
  const setFocusedPane = useAppStore((s) => s.setFocusedPane);
  const reloadService = useAppStore((s) => s.reloadService);
  const hibernateService = useAppStore((s) => s.hibernateService);
  const assignServiceToPane = useAppStore((s) => s.assignServiceToPane);
  const setSplitService = useAppStore((s) => s.setSplitService);
  const setTertiaryService = useAppStore((s) => s.setTertiaryService);
  const slotLabel: Record<PaneSlot, TranslationKey> = {
    primary: 'Main pane',
    secondary: 'Pane 2',
    tertiary: 'Pane 3',
  };

  const closePane = (): void => {
    if (slot === 'tertiary') {
      setTertiaryService(null);
    } else if (slot === 'secondary') {
      setSplitService(null);
    }
  };

  const iconButton =
    'flex h-5 w-5 items-center justify-center rounded text-slate-500 transition hover:bg-slate-200 ' +
    'hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-100';

  return (
    <div
      role="button"
      tabIndex={0}
      onMouseDown={() => setFocusedPane(service.id)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          setFocusedPane(service.id);
        }
      }}
      aria-pressed={focused}
      aria-label={`${service.name} · ${t(slotLabel[slot])}`}
      data-testid={`pane-header-${slot}`}
      data-focused={focused ? 'true' : 'false'}
      style={{ height: PANE_HEADER_HEIGHT }}
      className={`group relative flex shrink-0 cursor-default items-center gap-1.5 border-b px-2 text-xs
        transition-colors duration-150 ${
          focused
            ? 'border-blue-500/60 bg-blue-50 text-slate-900 dark:border-blue-400/50 dark:bg-blue-500/10 dark:text-white'
            : 'border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70'
        }`}
    >
      <span
        aria-hidden="true"
        className={`absolute inset-x-0 top-0 h-0.5 transition-opacity ${
          focused ? 'bg-blue-500 opacity-100' : 'opacity-0'
        }`}
      />
      <ServiceIcon service={service} className="h-4 w-4 rounded text-[7px]" />
      <span className={`min-w-0 truncate ${focused ? 'font-semibold' : 'font-medium'}`}>
        {service.name}
      </span>
      {badge && badge.direct > 0 && (
        <span className="rounded-full bg-red-500 px-1.5 text-[10px] font-bold leading-4 text-white">
          {badge.direct > 99 ? '99+' : badge.direct}
        </span>
      )}
      {isSleeping && (
        <span className="text-[10px] text-slate-400 dark:text-slate-500">{t('Sleeping')}</span>
      )}

      <div
        className={`ml-auto flex items-center gap-0.5 transition-opacity ${
          focused
            ? 'opacity-100'
            : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
        }`}
      >
        <button
          type="button"
          title={t('Reload')}
          aria-label={t('Reload')}
          onClick={(event) => {
            event.stopPropagation();
            reloadService(service.id);
          }}
          className={iconButton}
        >
          <RefreshCw className="h-3 w-3" />
        </button>
        {!isSleeping && (
          <button
            type="button"
            title={t('Put to sleep')}
            aria-label={t('Put to sleep')}
            onClick={(event) => {
              event.stopPropagation();
              hibernateService(service.id);
            }}
            className={iconButton}
          >
            <Moon className="h-3 w-3" />
          </button>
        )}
        {slot !== 'primary' && (
          <button
            type="button"
            title={t('Make main pane')}
            aria-label={t('Make main pane')}
            data-testid={`pane-make-main-${slot}`}
            onClick={(event) => {
              event.stopPropagation();
              assignServiceToPane(service.id, 'primary');
            }}
            className={iconButton}
          >
            <Maximize2 className="h-3 w-3" />
          </button>
        )}
        {slot !== 'primary' && (
          <button
            type="button"
            title={t('Close pane')}
            aria-label={t('Close pane')}
            data-testid={`pane-close-${slot}`}
            onClick={(event) => {
              event.stopPropagation();
              closePane();
            }}
            className={iconButton}
          >
            <X className="h-3 w-3" />
          </button>
        )}
      </div>
      <PaneProgressBar serviceId={service.id} />
    </div>
  );
}

const FAILURE_MESSAGES: Record<ServiceLoadFailureInfo['kind'], TranslationKey> = {
  offline: 'No internet connection.',
  dns: 'Could not reach the server. Check your internet connection or DNS.',
  timeout: 'The connection timed out.',
  blocked: 'The page was blocked by a firewall, antivirus or network filter.',
  proxy: "The proxy server is not responding. Check this app's proxy settings.",
  certificate: "The site's security certificate could not be verified.",
  http: 'The server returned an error.',
  crash: 'The page stopped responding several times.',
  unknown: 'Something went wrong while loading.',
};

/**
 * Error card shown in place of a service page that failed to load, explaining why and offering
 * recovery actions (reload, open in browser, sign out and start over).
 */
export function PaneErrorCard({ service }: { service: ServiceInstance }): React.ReactElement {
  const t = useTranslation();
  const reason = useAppStore((s) => s.serviceLoadErrorReasons[service.id]);
  const isOffline = useAppStore((s) => s.isOffline);
  const reloadService = useAppStore((s) => s.reloadService);
  const resetServiceSession = useAppStore((s) => s.resetServiceSession);
  const [confirmReset, setConfirmReset] = useState(false);
  const kind: ServiceLoadFailureInfo['kind'] = isOffline ? 'offline' : (reason?.kind ?? 'unknown');
  const Icon = kind === 'offline' ? WifiOff : AlertTriangle;

  return (
    <div
      className="animate-fade-in flex h-full flex-col items-center justify-center gap-3 p-6 text-center"
      role="status"
      data-testid={`service-load-error-${service.id}`}
    >
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300">
        <Icon className="h-6 w-6" aria-hidden="true" />
      </div>
      <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
        {`${service.name} ${t('could not load.')}`}
      </p>
      <p
        className="max-w-sm text-xs text-slate-500 dark:text-slate-400"
        data-testid={`service-load-error-reason-${service.id}`}
      >
        {t(FAILURE_MESSAGES[kind])}
        {reason && kind !== 'offline' && reason.description && (
          <span className="mt-1 block font-mono text-[10px] text-slate-400 dark:text-slate-500">
            {kind === 'http' ? `HTTP ${reason.code}` : reason.description}
          </span>
        )}
      </p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          onClick={() => reloadService(service.id)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          {t('Reload')}
        </button>
        <button
          type="button"
          onClick={() => getBridge().views.openInBrowser?.(service.id)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          {t('Open in browser')}
        </button>
        {confirmReset ? (
          <span className="inline-flex items-center gap-1 rounded-lg bg-red-50 px-2 py-1 text-xs text-red-700 dark:bg-red-500/10 dark:text-red-300">
            {t('Sign out and clear this app’s data?')}
            <button
              type="button"
              onClick={() => {
                setConfirmReset(false);
                resetServiceSession(service.id);
              }}
              className="rounded px-1.5 py-0.5 font-semibold hover:bg-red-100 dark:hover:bg-red-500/20"
            >
              {t('Yes')}
            </button>
            <button
              type="button"
              onClick={() => setConfirmReset(false)}
              className="rounded px-1.5 py-0.5 hover:bg-red-100 dark:hover:bg-red-500/20"
            >
              {t('Cancel')}
            </button>
          </span>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmReset(true)}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-red-600 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            {t('Clear session & sign in again')}
          </button>
        )}
      </div>
    </div>
  );
}

interface PaneDropZonesProps {
  layout: 'single' | 'multi';
}

/**
 * Drop targets shown over the viewport while an app is dragged from the sidebar: drop on the left
 * half to open it as the main pane, on the right half to open it side by side.
 */
export function PaneDropZones({ layout }: PaneDropZonesProps): React.ReactElement | null {
  const t = useTranslation();
  const draggingServiceId = useAppStore((s) => s.draggingServiceId);
  const assignServiceToPane = useAppStore((s) => s.assignServiceToPane);
  const setDraggingService = useAppStore((s) => s.setDraggingService);
  const [hover, setHover] = useState<PaneSlot | null>(null);

  if (!draggingServiceId) {
    return null;
  }

  const zones: Array<{ slot: PaneSlot; label: TranslationKey }> = [
    { slot: 'primary', label: 'Open here' },
    { slot: 'secondary', label: layout === 'single' ? 'Open side by side' : 'Show in pane 2' },
  ];

  return (
    <div
      className="animate-fade-in absolute inset-0 z-30 flex gap-2 bg-slate-900/10 p-3 backdrop-blur-[1px]"
      data-testid="pane-drop-zones"
    >
      {zones.map((zone) => (
        <div
          key={zone.slot}
          data-testid={`pane-drop-${zone.slot}`}
          onDragOver={(event) => {
            event.preventDefault();
            setHover(zone.slot);
          }}
          onDragLeave={() => setHover((current) => (current === zone.slot ? null : current))}
          onDrop={(event) => {
            event.preventDefault();
            setHover(null);
            const serviceId = draggingServiceId;
            setDraggingService(null);
            assignServiceToPane(serviceId, zone.slot);
          }}
          className={`flex flex-1 items-center justify-center rounded-xl border-2 border-dashed text-sm font-semibold transition ${
            hover === zone.slot
              ? 'border-blue-500 bg-blue-500/15 text-blue-700 dark:text-blue-200'
              : 'border-slate-400/60 bg-white/40 text-slate-600 dark:bg-slate-900/40 dark:text-slate-300'
          }`}
        >
          {t(zone.label)}
        </div>
      ))}
    </div>
  );
}
