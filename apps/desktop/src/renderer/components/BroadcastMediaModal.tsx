import React, { useEffect, useState } from 'react';
import { FileText, Image as ImageIcon, Send, Share2, X } from 'lucide-react';
import { resolveEffectiveRecipe } from '@onechat/shared';
import { useTranslation } from '../lib/i18n';
import { useAppStore } from '../stores/useAppStore';
import { formatBytes } from '../lib/utils';

/**
 * Modal for broadcasting a staged Shared Shelf photo or file to multiple configured
 * chat services in a single workflow.
 */
export function BroadcastMediaModal(): React.ReactElement | null {
  const t = useTranslation();
  const config = useAppStore((s) => s.config);
  const item = useAppStore((s) => s.broadcastShelfItem);
  const closeModal = useAppStore((s) => s.closeModal);
  const broadcastMediaToServices = useAppStore((s) => s.broadcastMediaToServices);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isSending, setIsSending] = useState(false);

  useEffect(() => {
    setSelectedIds([]);
  }, [item?.id]);

  useEffect(() => {
    const onEscape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        closeModal();
      }
    };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [closeModal]);

  if (!item) {
    return null;
  }

  const workspaceMap = new Map(config.workspaces.map((ws) => [ws.id, ws]));

  const toggleTarget = (serviceId: string): void => {
    setSelectedIds((prev) =>
      prev.includes(serviceId) ? prev.filter((id) => id !== serviceId) : [...prev, serviceId],
    );
  };

  const handleConfirm = async (): Promise<void> => {
    if (selectedIds.length === 0 || isSending) {
      return;
    }
    setIsSending(true);
    try {
      await broadcastMediaToServices(item.id, selectedIds);
      closeModal();
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div
      className="animate-backdrop-in fixed inset-0 z-50 flex items-center justify-center
        bg-slate-950/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={t('Add file to multiple drafts')}
      data-testid="modal-broadcast-media"
    >
      <button
        type="button"
        aria-label={t('Close')}
        onClick={closeModal}
        className="fixed inset-0 cursor-default bg-transparent"
      />
      <div
        className="animate-modal-in relative z-10 flex w-full max-w-md flex-col overflow-hidden
          rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700
          dark:bg-slate-900"
      >
        {/* Header */}
        <div
          className="flex items-center justify-between border-b border-slate-200 px-4 py-3
            dark:border-slate-800"
        >
          <div className="flex items-center gap-2">
            <Share2 className="h-4 w-4 text-blue-500" />
            <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
              {t('Add file to multiple drafts')}
            </h2>
          </div>
          <button
            type="button"
            onClick={closeModal}
            aria-label={t('Close')}
            data-testid="btn-close-broadcast"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Media Preview */}
        <div className="border-b border-slate-200 p-4 dark:border-slate-800">
          <div
            className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50
              p-2.5 dark:border-slate-800 dark:bg-slate-950/70"
          >
            {item.thumbnailDataUrl ? (
              <img
                src={item.thumbnailDataUrl}
                alt={item.fileName}
                className="h-14 w-14 shrink-0 rounded-lg border border-slate-200 object-cover
                  dark:border-slate-700"
              />
            ) : (
              <div
                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg
                  bg-slate-200/80 dark:bg-slate-800"
              >
                {item.kind === 'photo' ? (
                  <ImageIcon className="h-6 w-6 text-blue-500" />
                ) : (
                  <FileText className="h-6 w-6 text-indigo-500" />
                )}
              </div>
            )}
            <div className="min-w-0 flex-1 text-xs">
              <p className="truncate font-semibold text-slate-800 dark:text-slate-100">
                {item.fileName}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                {`${item.sourceName} · ${formatBytes(item.sizeBytes)}`}
              </p>
            </div>
          </div>
        </div>

        {/* Target Services Multi-Select */}
        <div className="max-h-64 space-y-1.5 overflow-y-auto p-4 text-xs">
          <p className="mb-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {t('Select conversations for this file:')}
          </p>
          {config.services.map((svc) => {
            const ws = workspaceMap.get(svc.workspaceId);
            const recipe = resolveEffectiveRecipe(svc);
            const checked = selectedIds.includes(svc.id);
            return (
              <label
                key={svc.id}
                htmlFor={`broadcast-target-${svc.id}`}
                className={`flex cursor-pointer items-center justify-between rounded-xl border px-3
                  py-2 transition ${
                    checked
                      ? 'border-blue-500 bg-blue-500/10 dark:bg-blue-500/15'
                      : 'border-slate-200 hover:border-slate-300 dark:border-slate-800'
                  }`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <input
                    id={`broadcast-target-${svc.id}`}
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleTarget(svc.id)}
                    data-testid={`broadcast-target-${svc.id}`}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: recipe.accentColor }}
                  />
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-slate-800 dark:text-slate-100">
                      {svc.name}
                    </p>
                    <p className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                      {ws ? `${ws.icon} ${ws.name} · ${recipe.name}` : recipe.name}
                    </p>
                  </div>
                </div>
              </label>
            );
          })}
        </div>

        {/* Footer Actions */}
        <div
          className="flex items-center justify-between border-t border-slate-200 px-4 py-3
            text-xs dark:border-slate-800"
        >
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            {`${t('Selected')}: ${selectedIds.length}`}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={closeModal}
              className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium text-slate-700
                hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200
                dark:hover:bg-slate-800"
            >
              {t('Cancel')}
            </button>
            <button
              type="button"
              disabled={selectedIds.length === 0 || isSending}
              onClick={() => handleConfirm()}
              data-testid="btn-confirm-broadcast"
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5
                font-semibold text-white transition hover:bg-blue-500 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{t('Add to selected drafts')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
