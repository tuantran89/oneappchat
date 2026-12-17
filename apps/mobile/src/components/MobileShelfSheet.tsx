import React from 'react';
import {
  Check,
  Copy,
  FileText,
  FolderPlus,
  Image as ImageIcon,
  Paperclip,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { useMobileT } from '../lib/i18n';
import { formatBytes } from '../lib/mobileUtils';
import { useMobileStore } from '../stores/useMobileStore';

/**
 * Shared Media Shelf bottom sheet for Android. Lets users stage photos and files
 * across isolated WebView profiles, arm an item for 1-tap `onShowFileChooser`
 * attachment inside any chat, copy to Android clipboard, or invoke the Android
 * system Share Sheet.
 */
export function MobileShelfSheet(): React.ReactElement {
  const shelfItems = useMobileStore((s) => s.shelfItems);
  const armedShelfItemId = useMobileStore((s) => s.armedShelfItemId);
  const closeSheet = useMobileStore((s) => s.closeSheet);
  const pickFilesToShelf = useMobileStore((s) => s.pickFilesToShelf);
  const toggleArmShelfItem = useMobileStore((s) => s.toggleArmShelfItem);
  const copyShelfItem = useMobileStore((s) => s.copyShelfItem);
  const shareShelfItem = useMobileStore((s) => s.shareShelfItem);
  const removeShelfItem = useMobileStore((s) => s.removeShelfItem);
  const clearShelf = useMobileStore((s) => s.clearShelf);
  const t = useMobileT();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('Shared Media Shelf')}
      data-testid="sheet-shelf"
      className="fixed inset-0 z-50 flex flex-col justify-end bg-slate-950/60 backdrop-blur-xs"
    >
      <button
        type="button"
        aria-label={t('Close Shared Media Shelf')}
        onClick={() => closeSheet()}
        className="flex-1 cursor-default bg-transparent"
      />

      <div
        className="safe-bottom relative max-h-[82vh] w-full overflow-hidden rounded-t-3xl border-t
          border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        {/* Header */}
        <div
          className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5
            dark:border-slate-800"
        >
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t('Shared Media Shelf')}
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {t('Stage files once and attach into Zalo, Telegram, Messenger, or Slack.')}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => pickFilesToShelf()}
              data-testid="btn-shelf-pick"
              className="inline-flex items-center gap-1 rounded-xl bg-blue-600 px-3 py-1.5 text-xs
                font-semibold text-white active:scale-95"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              <span>{t('Pick Files')}</span>
            </button>
            {shelfItems.length > 0 && (
              <button
                type="button"
                onClick={() => clearShelf()}
                data-testid="btn-shelf-clear"
                className="rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs font-medium
                  text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300
                  dark:hover:bg-slate-800"
              >
                {t('Clear')}
              </button>
            )}
            <button
              type="button"
              onClick={() => closeSheet()}
              aria-label={t('Close shelf sheet')}
              data-testid="btn-close-shelf"
              className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Armed Notice */}
        {armedShelfItemId && (
          <div
            data-testid="shelf-armed-notice"
            className="flex items-center gap-2 border-b border-emerald-500/30 bg-emerald-500/15
              px-4 py-2 text-xs font-medium text-emerald-800 dark:text-emerald-200"
          >
            <Paperclip className="h-3.5 w-3.5 shrink-0" />
            <span>{t('Armed: Tap 📎 inside any chat to attach immediately')}</span>
          </div>
        )}

        {/* Shelf List */}
        <div className="max-h-[60vh] space-y-2.5 overflow-y-auto p-4">
          {shelfItems.length === 0 ? (
            <div
              data-testid="shelf-empty-state"
              className="rounded-2xl border border-dashed border-slate-300 p-8 text-center
                dark:border-slate-700"
            >
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                {t('Your Shared Media Shelf is empty')}
              </p>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {t('Tap Pick Files or pull items from your PC over LAN Sync.')}
              </p>
            </div>
          ) : (
            shelfItems.map((item) => {
              const isArmed = item.id === armedShelfItemId;
              return (
                <div
                  key={item.id}
                  data-testid={`shelf-item-${item.id}`}
                  className={`rounded-2xl border p-3 transition ${
                    isArmed
                      ? 'border-emerald-500 bg-emerald-500/10'
                      : 'border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950/60'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    {item.thumbnailDataUrl ? (
                      <img
                        src={item.thumbnailDataUrl}
                        alt={item.fileName}
                        className="h-11 w-11 shrink-0 rounded-xl object-cover"
                      />
                    ) : (
                      <div
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl
                          bg-blue-500/15 text-blue-600 dark:text-blue-400"
                      >
                        {item.kind === 'photo' ? (
                          <ImageIcon className="h-5 w-5" />
                        ) : (
                          <FileText className="h-5 w-5" />
                        )}
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {item.fileName}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {`${formatBytes(item.sizeBytes)} • ${item.sourceName}`}
                      </p>
                    </div>
                  </div>

                  {isArmed && (
                    <p className="mt-2 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                      {t('Armed: Tap 📎 inside any chat to attach immediately')}
                    </p>
                  )}

                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => toggleArmShelfItem(item.id)}
                      data-testid={`btn-arm-shelf-${item.id}`}
                      className={`inline-flex flex-1 items-center justify-center gap-1 rounded-xl
                        px-3 py-1.5 text-xs font-semibold active:scale-95 ${
                          isArmed
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-100'
                        }`}
                    >
                      {isArmed ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          <span>{t('Armed (Disarm)')}</span>
                        </>
                      ) : (
                        <>
                          <Paperclip className="h-3.5 w-3.5" />
                          <span>{t('Arm 1-Tap Attach')}</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => copyShelfItem(item.id)}
                      aria-label={t('Copy {name}', { name: item.fileName })}
                      data-testid={`btn-copy-shelf-${item.id}`}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-300
                        px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700
                        dark:text-slate-200"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>{t('Copy')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => shareShelfItem(item.id)}
                      aria-label={t('Share {name}', { name: item.fileName })}
                      data-testid={`btn-share-shelf-${item.id}`}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-300
                        px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700
                        dark:text-slate-200"
                    >
                      <Share2 className="h-3.5 w-3.5" />
                      <span>{t('Share')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => removeShelfItem(item.id)}
                      aria-label={t('Remove {name}', { name: item.fileName })}
                      data-testid={`btn-remove-shelf-${item.id}`}
                      className="inline-flex items-center justify-center rounded-xl border
                        border-rose-500/30 p-1.5 text-rose-600 hover:bg-rose-500/10
                        dark:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
