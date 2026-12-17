import React from 'react';
import { RefreshCw, WifiOff } from 'lucide-react';
import { useAppStore } from '../stores/useAppStore';
import { getBridge } from '../lib/bridge';
import { useTranslation } from '../lib/i18n';

/**
 * Slim strip shown above the chat viewport while the network is down. It sits in normal flow,
 * so the viewport's ResizeObserver shifts the native service views down instead of covering it.
 * When the connection returns, apps that failed to load are reloaded automatically (setting).
 */
export function OfflineBanner(): React.ReactElement | null {
  const t = useTranslation();
  const isOffline = useAppStore((s) => s.isOffline);
  const failedCount = useAppStore((s) => Object.keys(s.serviceLoadErrors).length);
  const autoReload = useAppStore((s) => s.config.settings.autoReloadOnReconnect !== false);
  const reloadFailed = (): void => {
    getBridge().views.reloadFailed?.();
  };

  if (!isOffline) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="offline-banner"
      className="animate-fade-in flex h-8 shrink-0 items-center gap-2 border-b border-amber-300/60
        bg-amber-50 px-3 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10
        dark:text-amber-200"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span className="truncate font-medium">{t('No internet connection.')}</span>
      <span className="hidden truncate text-amber-800/80 sm:inline dark:text-amber-200/70">
        {autoReload
          ? t('Apps will reload automatically when you are back online.')
          : t('Reload apps manually when you are back online.')}
      </span>
      {failedCount > 0 && (
        <button
          type="button"
          onClick={reloadFailed}
          className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5
            font-semibold hover:bg-amber-100 dark:hover:bg-amber-500/20"
        >
          <RefreshCw className="h-3 w-3" aria-hidden="true" />
          {t('Try again')}
        </button>
      )}
    </div>
  );
}
