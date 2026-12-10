import React, { useState } from 'react';
import { Bell, CheckCheck, Trash2, X } from 'lucide-react';
import { useAppStore } from '../stores/useAppStore';
import { formatShortTime } from '../lib/utils';

/**
 * 290px slide-over drawer displaying chronological chat notifications across
 * all services with unread filtering and click-to-jump navigation.
 */
export function NotificationDrawer(): React.ReactElement {
  const notifications = useAppStore((s) => s.notifications);
  const closeDrawer = useAppStore((s) => s.closeDrawer);
  const markAllNotificationsRead = useAppStore((s) => s.markAllNotificationsRead);
  const clearNotifications = useAppStore((s) => s.clearNotifications);
  const jumpToNotification = useAppStore((s) => s.jumpToNotification);

  const [unreadOnly, setUnreadOnly] = useState(false);

  const visibleItems = unreadOnly ? notifications.filter((item) => !item.read) : notifications;

  return (
    <aside
      className="flex w-[290px] shrink-0 flex-col border-l border-slate-200 bg-white
        dark:border-slate-800 dark:bg-slate-900"
      aria-label="Notification History"
      data-testid="drawer-notifications"
    >
      <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2.5 dark:border-slate-800">
        <div className="flex items-center gap-1.5">
          <Bell className="h-4 w-4 text-rose-500" />
          <h2 className="text-xs font-semibold text-slate-800 dark:text-slate-100">
            Notifications
          </h2>
        </div>
        <button
          type="button"
          onClick={closeDrawer}
          aria-label="Close Notifications"
          className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Filter & Bulk Actions */}
      <div className="flex items-center justify-between border-b border-slate-200 px-3 py-1.5 text-[11px] dark:border-slate-800">
        <label htmlFor="notif-unread-only" className="flex cursor-pointer items-center gap-1.5">
          <input
            id="notif-unread-only"
            type="checkbox"
            checked={unreadOnly}
            onChange={(event) => setUnreadOnly(event.target.checked)}
            className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
          />
          <span className="text-slate-600 dark:text-slate-300">Unread only</span>
        </label>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => markAllNotificationsRead()}
            title="Mark all read"
            data-testid="btn-notif-mark-read"
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-blue-600
              hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/50"
          >
            <CheckCheck className="h-3 w-3" />
            <span>Read all</span>
          </button>
          <button
            type="button"
            onClick={() => clearNotifications()}
            title="Clear all notifications"
            data-testid="btn-notif-clear"
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-rose-600
              hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/50"
          >
            <Trash2 className="h-3 w-3" />
            <span>Clear</span>
          </button>
        </div>
      </div>

      <div className="flex-1 space-y-1.5 overflow-y-auto p-2.5">
        {visibleItems.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
            {unreadOnly ? 'No unread notifications.' : 'All caught up! No recent notifications.'}
          </div>
        ) : (
          visibleItems.map((record) => (
            <button
              key={record.id}
              type="button"
              onClick={() => jumpToNotification(record)}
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
    </aside>
  );
}
