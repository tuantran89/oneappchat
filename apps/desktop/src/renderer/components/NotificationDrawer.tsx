import React, { useState } from 'react';
import { Bell, CheckCheck, Inbox, Trash2, X } from 'lucide-react';
import { useTranslation } from '../lib/i18n';
import { useAppStore } from '../stores/useAppStore';
import { formatShortTime } from '../lib/utils';
import { UnifiedInboxDrawer } from './UnifiedInboxDrawer';

/**
 * Floating Esc- and outside-click-dismissible notification & API inbox panel (`z-40`)
 * with two header tabs: "Thông báo" and "Hộp thư API". Does not push or narrow ChatViewport.
 */
export function NotificationDrawer(): React.ReactElement {
  const t = useTranslation();
  const activeDrawer = useAppStore((s) => s.activeDrawer);
  const notifications = useAppStore((s) => s.notifications);
  const nativeThreads = useAppStore((s) => s.nativeThreads);
  const closeDrawer = useAppStore((s) => s.closeDrawer);
  const setActiveDrawerTab = useAppStore((s) => s.setActiveDrawerTab);
  const markAllNotificationsRead = useAppStore((s) => s.markAllNotificationsRead);
  const clearNotifications = useAppStore((s) => s.clearNotifications);
  const jumpToNotification = useAppStore((s) => s.jumpToNotification);

  const [unreadOnly, setUnreadOnly] = useState(false);

  const isInboxTab = activeDrawer === 'nativeInbox';
  const visibleItems = unreadOnly ? notifications.filter((item) => !item.read) : notifications;
  const unreadNotifCount = notifications.filter((item) => !item.read).length;
  const nativeUnreadCount = nativeThreads.reduce((sum, thread) => sum + thread.unreadCount, 0);

  return (
    <>
      <button
        type="button"
        aria-label={t('Close notification drawer')}
        onClick={closeDrawer}
        className="fixed inset-0 z-30 cursor-default bg-transparent"
      />
      <aside
        className="fixed bottom-8 right-3 top-[80px] z-40 flex w-[348px] flex-col overflow-hidden
          rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700
          dark:bg-slate-900"
        aria-label={t('Notifications and API inbox')}
        data-testid="drawer-notifications"
      >
        {/* Header with 2 Tabs */}
        <div className="flex items-center justify-between border-b border-slate-200 px-2.5 py-2 dark:border-slate-800">
          <div className="flex items-center gap-1" role="tablist" aria-label={t('Notification tabs')}>
            <button
              type="button"
              role="tab"
              aria-selected={!isInboxTab}
              onClick={() => setActiveDrawerTab('notifications')}
              data-testid="tab-drawer-notifications"
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs
                font-semibold transition ${
                  !isInboxTab
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
            >
              <Bell className="h-3.5 w-3.5" />
              <span>{t('Notifications')}</span>
              {unreadNotifCount > 0 && (
                <span className="rounded-full bg-rose-500 px-1.5 text-[10px] font-bold text-white">
                  {unreadNotifCount}
                </span>
              )}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={isInboxTab}
              onClick={() => setActiveDrawerTab('nativeInbox')}
              data-testid="tab-drawer-native-inbox"
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs
                font-semibold transition ${
                  isInboxTab
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
            >
              <Inbox className="h-3.5 w-3.5" />
              <span>{t('API inbox')}</span>
              {nativeUnreadCount > 0 && (
                <span className="rounded-full bg-sky-500 px-1.5 text-[10px] font-bold text-white">
                  {nativeUnreadCount}
                </span>
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={closeDrawer}
            aria-label={t('Close notifications')}
            data-testid="btn-close-notifications"
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {isInboxTab ? (
          <UnifiedInboxDrawer embedded />
        ) : (
          <>
            {/* Filter & Bulk Actions */}
            <div className="flex items-center justify-between border-b border-slate-200 px-3 py-1.5 text-[11px] dark:border-slate-800">
              <label
                htmlFor="notif-unread-only"
                className="flex cursor-pointer items-center gap-1.5"
              >
                <input
                  id="notif-unread-only"
                  type="checkbox"
                  checked={unreadOnly}
                  onChange={(event) => setUnreadOnly(event.target.checked)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span className="text-slate-600 dark:text-slate-300">{t('Unread only')}</span>
              </label>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => markAllNotificationsRead()}
                  title={t('Mark all as read')}
                  data-testid="btn-notif-mark-read"
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-blue-600
                    hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/50"
                >
                  <CheckCheck className="h-3 w-3" />
                  <span>{t('Mark all as read')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => clearNotifications()}
                  title={t('Clear all notifications')}
                  data-testid="btn-notif-clear"
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-rose-600
                    hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/50"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>{t('Clear all')}</span>
                </button>
              </div>
            </div>

            <div className="flex-1 space-y-1.5 overflow-y-auto p-2.5">
              {visibleItems.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  {t(unreadOnly ? 'No unread notifications.' : 'No recent notifications.')}
                </div>
              ) : (
                visibleItems.map((record) => (
                  <button
                    key={record.id}
                    type="button"
                    onClick={() => {
                      jumpToNotification(record);
                      closeDrawer();
                    }}
                    data-testid={`notif-item-${record.id}`}
                    className={`w-full rounded-xl border p-2.5 text-left text-xs transition ${
                      record.read
                        ? 'border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/40'
                        : 'border-blue-500/30 bg-blue-500/5 hover:bg-blue-500/10 dark:bg-blue-500/10'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[10px] font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-400">
                        {record.serviceName}
                      </span>
                      <span className="shrink-0 text-[10px] text-slate-400">
                        {formatShortTime(record.timestamp)}
                      </span>
                    </div>
                    <p className="mt-1 truncate font-semibold text-slate-800 dark:text-slate-100">
                      {record.title}
                    </p>
                    <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-600 dark:text-slate-300">
                      {record.body}
                    </p>
                  </button>
                ))
              )}
            </div>
          </>
        )}
      </aside>
    </>
  );
}
