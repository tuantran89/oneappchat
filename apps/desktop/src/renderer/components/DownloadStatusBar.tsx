import React from 'react';
import { Download, ExternalLink, FolderOpen, ShieldCheck } from 'lucide-react';
import { resolveServicePartition } from '@onechat/shared';
import { useTranslation, type TranslationKey } from '../lib/i18n';
import { getActiveWorkspace, useAppStore } from '../stores/useAppStore';
import { formatBytes } from '../lib/utils';

const DOWNLOAD_STATE_LABELS: Record<'completed' | 'cancelled' | 'interrupted', TranslationKey> = {
  completed: 'Download complete',
  cancelled: 'Download cancelled',
  interrupted: 'Download interrupted',
};

/**
 * Compact 24px footer bar showing active session isolation partition and
 * latest download progress with Mở tệp / Mở thư mục actions.
 */
export function DownloadStatusBar(): React.ReactElement {
  const t = useTranslation();
  const config = useAppStore((s) => s.config);
  const downloads = useAppStore((s) => s.downloads);
  const openDownload = useAppStore((s) => s.openDownload);
  const showDownloadInFolder = useAppStore((s) => s.showDownloadInFolder);

  const targetServiceId = useAppStore((s) => s.getTargetServiceId());
  const metrics = useAppStore((s) => s.serviceMetrics);
  const activeWorkspace = getActiveWorkspace(config);
  const activeService = targetServiceId
    ? (config.services.find((svc) => svc.id === targetServiceId) ?? null)
    : null;
  const partitionLabel = activeService ? resolveServicePartition(activeService) : 'persist:none';
  let sessionLabel: string = t('Private session');
  if (activeService?.profileMode === 'workspace-shared') {
    sessionLabel = `${t('Shared with workspace')}${activeWorkspace ? ` · ${activeWorkspace.name}` : ''}`;
  } else if (activeService?.profileMode === 'custom-profile' && activeService.profileId) {
    const profile = config.profiles?.find((item) => item.id === activeService.profileId);
    sessionLabel = `${t('Shared profile')} · ${profile?.name ?? activeService.profileId}`;
  }
  const ramMb = activeService ? (metrics[activeService.id]?.memoryMb ?? 0) : 0;

  const latestDownload = downloads[0] ?? null;
  const progressPct =
    latestDownload && latestDownload.totalBytes > 0
      ? Math.min(100, Math.round((latestDownload.receivedBytes / latestDownload.totalBytes) * 100))
      : 0;

  return (
    <footer
      className="flex h-[24px] shrink-0 items-center justify-between border-t border-slate-200
        bg-slate-100/90 px-3 text-[11px] text-slate-600
        dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400"
      data-testid="download-status-bar"
    >
      <div className="flex items-center gap-1.5 truncate">
        <ShieldCheck className="h-3 w-3 shrink-0 text-emerald-500" />
        <span
          className="truncate text-[10px]"
          data-testid="partition-label"
          title={`${t('Sign-in data is stored separately for this app')} (${partitionLabel})`}
        >
          {activeService ? `${activeService.name} · ${sessionLabel}` : t('No app selected')}
          {ramMb > 0 ? ` · ${Math.round(ramMb)} MB RAM` : ''}
        </span>
      </div>

      {latestDownload ? (
        <div className="flex items-center gap-2" data-testid="latest-download-info">
          <Download className="h-3 w-3 text-blue-500" />
          <span className="max-w-[180px] truncate font-medium text-slate-700 dark:text-slate-200">
            {latestDownload.fileName}
          </span>
          <span className="text-[10px] text-slate-500">
            {latestDownload.state === 'progressing'
              ? `${progressPct}% (${formatBytes(latestDownload.receivedBytes)})`
              : `${t(DOWNLOAD_STATE_LABELS[latestDownload.state])} · ${formatBytes(latestDownload.totalBytes)}`}
          </span>
          {latestDownload.state === 'completed' && (
            <>
              <button
                type="button"
                onClick={() => openDownload(latestDownload.id)}
                className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px]
                  font-medium text-blue-600 hover:bg-blue-500/10 dark:text-blue-400"
              >
                <ExternalLink className="h-2.5 w-2.5" />
                <span>{t('Open file')}</span>
              </button>
              <button
                type="button"
                onClick={() => showDownloadInFolder(latestDownload.id)}
                className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px]
                  font-medium text-slate-600 hover:bg-slate-200 dark:text-slate-300
                  dark:hover:bg-slate-800"
              >
                <FolderOpen className="h-2.5 w-2.5" />
                <span>{t('Open folder')}</span>
              </button>
            </>
          )}
        </div>
      ) : (
        <span className="text-[10px] text-slate-400 dark:text-slate-500">{t('Ready')}</span>
      )}
    </footer>
  );
}
