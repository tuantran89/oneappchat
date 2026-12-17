import React from 'react';
import { Play } from 'lucide-react';
import { NOTIFICATION_SOUND_IDS, type NotificationSoundId } from '@onechat/shared';
import { useTranslation, type TranslationKey } from '../lib/i18n';
import { playNotificationSound } from '../lib/sounds';
import { isDndCurrentlyActive } from '../lib/utils';
import { useAppStore } from '../stores/useAppStore';
import { ServiceIcon } from './ServiceIcon';

const SOUND_LABELS: Record<NotificationSoundId, TranslationKey> = {
  default: 'Windows default',
  chime: 'Chime',
  pop: 'Pop',
  ding: 'Ding',
  soft: 'Soft',
  none: 'Silent',
};

/** Account colors offered for telling several accounts of the same app apart. */
export const ACCOUNT_COLORS = [
  '#ef4444',
  '#f59e0b',
  '#22c55e',
  '#06b6d4',
  '#3b82f6',
  '#8b5cf6',
  '#ec4899',
];

/**
 * Settings → Notifications: Do Not Disturb, taskbar badge/flash, reconnect behaviour, and a
 * per-app list for notification sound, mute and account color.
 */
export function NotificationSettingsPanel(): React.ReactElement {
  const t = useTranslation();
  const config = useAppStore((s) => s.config);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const updateService = useAppStore((s) => s.updateService);
  const toggleServiceMute = useAppStore((s) => s.toggleServiceMute);
  const setTimedDnd = useAppStore((s) => s.setTimedDnd);
  const dndActive = isDndCurrentlyActive(config.settings);
  const workspaceById = new Map(config.workspaces.map((ws) => [ws.id, ws]));
  const services = [...config.services].sort((a, b) => {
    const wa = workspaceById.get(a.workspaceId)?.order ?? 0;
    const wb = workspaceById.get(b.workspaceId)?.order ?? 0;
    return wa !== wb ? wa - wb : a.order - b.order;
  });

  const toggleRow = (
    id: string,
    label: TranslationKey,
    hint: TranslationKey,
    checked: boolean,
    onChange: (value: boolean) => void,
  ): React.ReactElement => (
    <label htmlFor={id} className="flex cursor-pointer items-start justify-between gap-3">
      <span>
        <span className="block">{t(label)}</span>
        <span className="block text-[11px] text-slate-500 dark:text-slate-400">{t(hint)}</span>
      </span>
      <input
        id={id}
        data-testid={id}
        type="checkbox"
        className="mt-0.5"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );

  return (
    <div className="space-y-4" data-testid="settings-notifications-panel">
      <div>
        <p className="mb-2 font-semibold text-slate-800 dark:text-slate-100">
          {t('Do Not Disturb')}
        </p>
        <div className="grid grid-cols-4 gap-2">
          {(
            [
              { id: 'off', label: 'Off' },
              { id: '30m', label: '30 minutes' },
              { id: '1h', label: '1 hour' },
              { id: 'tomorrow', label: 'Until tomorrow' },
            ] as const
          ).map((preset) => {
            const active = preset.id === 'off' ? !dndActive : false;
            return (
              <button
                key={preset.id}
                type="button"
                data-testid={`dnd-preset-${preset.id}`}
                onClick={() => setTimedDnd(preset.id)}
                className={`rounded-xl border px-2 py-1.5 font-medium transition ${
                  active
                    ? 'border-blue-500 bg-blue-500/15 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 hover:border-slate-300 dark:border-slate-700'
                }`}
              >
                {t(preset.label)}
              </button>
            );
          })}
        </div>
        {dndActive && (
          <p className="mt-1.5 text-[11px] text-amber-600 dark:text-amber-300">
            {t('Do Not Disturb is on.')}
          </p>
        )}
      </div>

      <div className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
        {toggleRow(
          'setting-taskbar-badge',
          'Show unread count on the taskbar icon',
          'A red number appears on the OneChatApp taskbar button.',
          config.settings.taskbarBadgeEnabled !== false,
          (value) => updateSettings({ taskbarBadgeEnabled: value }),
        )}
        {toggleRow(
          'setting-flash-taskbar',
          'Flash the taskbar on new messages',
          'Only while OneChatApp is in the background.',
          config.settings.flashOnNewMessage !== false,
          (value) => updateSettings({ flashOnNewMessage: value }),
        )}
        {toggleRow(
          'setting-auto-reload',
          'Reload apps automatically after reconnecting',
          'Apps that failed while offline reload when the internet comes back.',
          config.settings.autoReloadOnReconnect !== false,
          (value) => updateSettings({ autoReloadOnReconnect: value }),
        )}
      </div>

      <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
        <p className="font-semibold text-slate-800 dark:text-slate-100">
          {t('Per-app sound and color')}
        </p>
        <p className="mb-2 text-[11px] text-slate-500 dark:text-slate-400">
          {t(
            'Give each account its own sound and color so you know who is messaging without looking.',
          )}
        </p>
        <div className="space-y-1.5">
          {services.map((service) => {
            const ws = workspaceById.get(service.workspaceId);
            const sound = service.notificationSound ?? 'default';
            return (
              <div
                key={service.id}
                data-testid={`notif-row-${service.id}`}
                className="flex items-center gap-2 rounded-xl border border-slate-200 px-2.5 py-1.5 dark:border-slate-800"
              >
                <ServiceIcon service={service} className="h-6 w-6 rounded-md text-[9px]" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{service.name}</p>
                  <p className="truncate text-[10px] text-slate-500">
                    {ws ? `${ws.icon} ${ws.name}` : ''}
                  </p>
                </div>
                <div
                  className="flex items-center gap-0.5"
                  role="radiogroup"
                  aria-label={t('Account color')}
                >
                  {ACCOUNT_COLORS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      role="radio"
                      aria-checked={service.accentColor === color}
                      aria-label={color}
                      onClick={() =>
                        updateService(service.id, {
                          accentColor: service.accentColor === color ? undefined : color,
                        })
                      }
                      className={`h-3.5 w-3.5 rounded-full transition ${
                        service.accentColor === color
                          ? 'ring-2 ring-offset-1 ring-slate-500 dark:ring-offset-slate-900'
                          : ''
                      }`}
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </div>
                <select
                  aria-label={`${t('Notification sound')} · ${service.name}`}
                  data-testid={`notif-sound-${service.id}`}
                  value={sound}
                  onChange={(event) =>
                    updateService(service.id, {
                      notificationSound: event.target.value as NotificationSoundId,
                    })
                  }
                  className="rounded-lg border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                >
                  {NOTIFICATION_SOUND_IDS.map((id) => (
                    <option key={id} value={id}>
                      {t(SOUND_LABELS[id])}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  aria-label={t('Preview sound')}
                  title={t('Preview sound')}
                  disabled={sound === 'default' || sound === 'none'}
                  onClick={() => playNotificationSound(sound)}
                  className="flex h-6 w-6 items-center justify-center rounded text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-800"
                >
                  <Play className="h-3 w-3" />
                </button>
                <span
                  className="flex items-center gap-1 text-[10px] text-slate-500"
                  title={t('Mute notifications for this app')}
                >
                  <input
                    type="checkbox"
                    checked={!service.isMuted}
                    onChange={() => toggleServiceMute(service.id)}
                    aria-label={`${t('Notifications')} · ${service.name}`}
                  />
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
