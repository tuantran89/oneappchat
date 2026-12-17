import React, { useEffect, useMemo, useState } from 'react';
import { AppWindow, Monitor, Volume2, X } from 'lucide-react';
import { useTranslation } from '../lib/i18n';
import { useAppStore } from '../stores/useAppStore';

type PickerTab = 'screen' | 'window';

/**
 * Interactive Chrome-style Screen & Window Picker modal triggered when any embedded
 * service (Microsoft Teams, Google Meet, Discord, Slack, Zalo, etc.) invokes
 * `navigator.mediaDevices.getDisplayMedia()`. Runs above suspended native WebContentsViews
 * and supports Windows system loopback audio sharing.
 */
export function DisplayMediaPickerModal(): React.ReactElement | null {
  const t = useTranslation();
  const request = useAppStore((s) => s.displayMediaRequest);
  const respondDisplayMediaPicker = useAppStore((s) => s.respondDisplayMediaPicker);

  const screens = useMemo(
    () => (request ? request.sources.filter((src) => src.kind === 'screen') : []),
    [request],
  );
  const windows = useMemo(
    () => (request ? request.sources.filter((src) => src.kind === 'window') : []),
    [request],
  );

  const [tab, setTab] = useState<PickerTab>('screen');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [shareAudio, setShareAudio] = useState<boolean>(false);

  useEffect(() => {
    if (!request) {
      return;
    }
    const defaultTab: PickerTab = screens.length > 0 ? 'screen' : 'window';
    const defaultList = defaultTab === 'screen' ? screens : windows;
    setTab(defaultTab);
    setSelectedId(defaultList[0]?.id ?? null);
    setShareAudio(Boolean(request.supportsSystemAudio && request.audioRequested));
  }, [request, screens, windows]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        respondDisplayMediaPicker(null, false).catch(() => {});
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [respondDisplayMediaPicker]);

  if (!request) {
    return null;
  }

  const visibleSources = tab === 'screen' ? screens : windows;

  const handleTabChange = (nextTab: PickerTab): void => {
    setTab(nextTab);
    const nextList = nextTab === 'screen' ? screens : windows;
    if (!nextList.some((src) => src.id === selectedId)) {
      setSelectedId(nextList[0]?.id ?? null);
    }
  };

  const handleConfirm = (sourceId: string | null = selectedId): void => {
    if (!sourceId) {
      return;
    }
    respondDisplayMediaPicker(sourceId, shareAudio).catch(() => {});
  };

  const handleCancel = (): void => {
    respondDisplayMediaPicker(null, false).catch(() => {});
  };

  return (
    <div
      className="animate-backdrop-in fixed inset-0 z-50 flex items-center justify-center
        bg-slate-950/65 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={t('Choose what to share')}
      data-testid="modal-display-media-picker"
    >
      <button
        type="button"
        aria-label={t('Cancel')}
        onClick={handleCancel}
        className="fixed inset-0 cursor-default bg-transparent"
      />
      <div
        className="animate-modal-in relative z-10 flex max-h-[86vh] w-full max-w-2xl flex-col
          overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl
          dark:border-slate-700 dark:bg-slate-900"
      >
        {/* Header */}
        <div
          className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5
            dark:border-slate-800"
        >
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
              {t('Choose what to share')}
            </h2>
            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              {`${request.serviceName} (${request.origin})`}
            </p>
          </div>
          <button
            type="button"
            onClick={handleCancel}
            aria-label={t('Cancel')}
            data-testid="btn-display-media-close"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Screen vs Window Tabs */}
        <div
          className="flex items-center gap-1.5 border-b border-slate-200 px-5 py-2.5 text-xs
            dark:border-slate-800"
          role="tablist"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'screen'}
            onClick={() => handleTabChange('screen')}
            data-testid="tab-share-screen"
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium
              transition ${
                tab === 'screen'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
          >
            <Monitor className="h-3.5 w-3.5" />
            <span>{t('Entire screen')}</span>
            <span className="rounded-full bg-black/15 px-1.5 text-[10px]">{screens.length}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={tab === 'window'}
            onClick={() => handleTabChange('window')}
            data-testid="tab-share-window"
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium
              transition ${
                tab === 'window'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
          >
            <AppWindow className="h-3.5 w-3.5" />
            <span>{t('Window')}</span>
            <span className="rounded-full bg-black/15 px-1.5 text-[10px]">{windows.length}</span>
          </button>
        </div>

        {/* Source Thumbnail Grid */}
        <div className="flex-1 overflow-y-auto p-4">
          {visibleSources.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              {t('No screens or windows available.')}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {visibleSources.map((source) => {
                const isSelected = source.id === selectedId;
                return (
                  <button
                    key={source.id}
                    type="button"
                    onClick={() => setSelectedId(source.id)}
                    onDoubleClick={() => handleConfirm(source.id)}
                    data-testid={`display-source-${source.id}`}
                    className={`group flex flex-col overflow-hidden rounded-xl border p-2 text-left
                      transition ${
                        isSelected
                          ? 'border-blue-500 bg-blue-500/10 ring-2 ring-blue-500/40'
                          : 'border-slate-200 bg-slate-50/70 hover:border-blue-400 dark:border-slate-800 dark:bg-slate-950/60'
                      }`}
                  >
                    <div
                      className="flex aspect-video w-full items-center justify-center overflow-hidden
                        rounded-lg bg-slate-900"
                    >
                      {source.thumbnailDataUrl ? (
                        <img
                          src={source.thumbnailDataUrl}
                          alt={source.name}
                          className="h-full w-full object-contain"
                        />
                      ) : (
                        <Monitor className="h-6 w-6 text-slate-500" />
                      )}
                    </div>
                    <div className="mt-2 flex items-center gap-1.5">
                      {source.appIconDataUrl && (
                        <img
                          src={source.appIconDataUrl}
                          alt=""
                          aria-hidden="true"
                          className="h-3.5 w-3.5 shrink-0 rounded-sm"
                        />
                      )}
                      <span
                        className="truncate text-[11px] font-medium text-slate-700
                          dark:text-slate-200"
                        title={source.name}
                      >
                        {source.name}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer: System Audio Toggle + Cancel / Share */}
        <div
          className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200
            px-5 py-3 text-xs dark:border-slate-800"
        >
          {request.supportsSystemAudio ? (
            <label
              htmlFor="toggle-share-system-audio"
              className="flex cursor-pointer items-center gap-2 text-slate-700 dark:text-slate-200"
            >
              <input
                id="toggle-share-system-audio"
                type="checkbox"
                checked={shareAudio}
                onChange={(event) => setShareAudio(event.target.checked)}
                data-testid="toggle-share-system-audio"
              />
              <Volume2 className="h-3.5 w-3.5 text-slate-500" />
              <span>{t('Share system audio')}</span>
            </label>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCancel}
              data-testid="btn-display-media-cancel"
              className="rounded-lg border border-slate-300 px-3.5 py-1.5 font-medium
                text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200
                dark:hover:bg-slate-800"
            >
              {t('Cancel')}
            </button>
            <button
              type="button"
              disabled={!selectedId}
              onClick={() => handleConfirm()}
              data-testid="btn-display-media-share"
              className="rounded-lg bg-blue-600 px-4 py-1.5 font-semibold text-white transition
                hover:bg-blue-500 disabled:opacity-50"
            >
              {t('Share')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
