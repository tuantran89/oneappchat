import React, { useEffect, useState } from 'react';
import { Clock, Trash2, Volume2, VolumeX, X } from 'lucide-react';
import {
  isWorkspaceInQuietHours,
  type TileLayoutPreset,
  type WorkspaceFocusOverride,
  type WorkspaceSchedule,
} from '@onechat/shared';
import { useTranslation } from '../lib/i18n';
import { resolveEffectiveTileLayout, useAppStore } from '../stores/useAppStore';

const WEEKDAY_LABELS_VI = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'] as const;

const DEFAULT_WORK_SCHEDULE: WorkspaceSchedule = {
  enabled: false,
  days: [1, 2, 3, 4, 5],
  startTime: '09:00',
  endTime: '18:00',
  suppressNotifications: true,
  hideBadges: true,
};

interface WorkspacePopoverProps {
  workspaceId: string;
  anchorLeftPx: number;
  onClose: () => void;
}

/**
 * Floating edit-in-place popover anchored below a titlebar workspace tab.
 * Manages workspace name/icon, mute state, quiet-hours schedule, tile layout, and deletion.
 */
export function WorkspacePopover({
  workspaceId,
  anchorLeftPx,
  onClose,
}: WorkspacePopoverProps): React.ReactElement | null {
  const t = useTranslation();
  const config = useAppStore((s) => s.config);
  const renameWorkspace = useAppStore((s) => s.renameWorkspace);
  const toggleWorkspaceMute = useAppStore((s) => s.toggleWorkspaceMute);
  const updateWorkspaceSchedule = useAppStore((s) => s.updateWorkspaceSchedule);
  const setWorkspaceFocusOverride = useAppStore((s) => s.setWorkspaceFocusOverride);
  const setTileLayout = useAppStore((s) => s.setTileLayout);
  const deleteWorkspace = useAppStore((s) => s.deleteWorkspace);

  const workspace = config.workspaces.find((ws) => ws.id === workspaceId) ?? null;

  const [nameInput, setNameInput] = useState(workspace?.name ?? '');
  const [iconInput, setIconInput] = useState(workspace?.icon ?? '💼');
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (workspace) {
      setNameInput(workspace.name);
      setIconInput(workspace.icon);
      setConfirmDelete(false);
    }
  }, [workspace]);

  if (!workspace) {
    return null;
  }

  const schedule: WorkspaceSchedule = {
    ...DEFAULT_WORK_SCHEDULE,
    ...(workspace.workSchedule ?? {}),
  };
  const focusOverride: WorkspaceFocusOverride = workspace.focusOverride ?? 'auto';
  const quietNow = isWorkspaceInQuietHours(workspace);
  const currentLayout = resolveEffectiveTileLayout(workspace);
  const canDelete = config.workspaces.length > 1;

  const patchSchedule = (patch: Partial<WorkspaceSchedule>): void => {
    updateWorkspaceSchedule(workspace.id, { ...schedule, ...patch });
  };

  const toggleDay = (dayIdx: number): void => {
    const exists = schedule.days.includes(dayIdx);
    const nextDays = exists
      ? schedule.days.filter((d) => d !== dayIdx)
      : [...schedule.days, dayIdx].sort((a, b) => a - b);
    patchSchedule({ days: nextDays });
  };

  const handleSaveIdentity = (event?: React.FormEvent): void => {
    event?.preventDefault();
    if (!nameInput.trim()) {
      return;
    }
    renameWorkspace(workspace.id, nameInput.trim(), iconInput.trim() || workspace.icon);
  };

  const clampedLeft = Math.max(8, Math.min(anchorLeftPx, window.innerWidth - 340));

  const layoutOptions: ReadonlyArray<{
    id: TileLayoutPreset;
    label: string;
    renderIcon: () => React.ReactElement;
  }> = [
    {
      id: 'single',
      label: t('One column'),
      renderIcon: () => <div className="h-5 w-7 rounded border border-current bg-current/15" />,
    },
    {
      id: '2-col',
      label: t('Two columns'),
      renderIcon: () => (
        <div className="grid h-5 w-7 grid-cols-2 gap-0.5">
          <div className="rounded-sm border border-current bg-current/15" />
          <div className="rounded-sm border border-current bg-current/15" />
        </div>
      ),
    },
    {
      id: '3-col',
      label: t('Three columns'),
      renderIcon: () => (
        <div className="grid h-5 w-7 grid-cols-3 gap-0.5">
          <div className="rounded-sm border border-current bg-current/15" />
          <div className="rounded-sm border border-current bg-current/15" />
          <div className="rounded-sm border border-current bg-current/15" />
        </div>
      ),
    },
    {
      id: '2-top-1-bottom',
      label: t('2 above 1 below'),
      renderIcon: () => (
        <div className="grid h-5 w-7 grid-rows-2 gap-0.5">
          <div className="grid grid-cols-2 gap-0.5">
            <div className="rounded-sm border border-current bg-current/15" />
            <div className="rounded-sm border border-current bg-current/15" />
          </div>
          <div className="rounded-sm border border-current bg-current/15" />
        </div>
      ),
    },
  ];

  return (
    <>
      <button
        type="button"
        aria-label={t('Close workspace settings')}
        onClick={onClose}
        className="fixed inset-0 z-40 cursor-default bg-transparent"
      />
      <div
        role="dialog"
        aria-label={`${t('Customize')} ${workspace.name}`}
        data-testid="workspace-popover"
        style={{ left: `${clampedLeft}px`, top: '42px' }}
        className="animate-popover-in fixed z-50 w-[328px] space-y-3 rounded-2xl border
          border-slate-200 bg-white
          p-3.5 text-xs shadow-2xl dark:border-slate-700 dark:bg-slate-900"
      >
        <div className="flex items-center justify-between border-b border-slate-200 pb-2 dark:border-slate-800">
          <span className="font-semibold text-slate-800 dark:text-slate-100">
            {t('Customize workspace')}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('Close')}
            className="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Tên & Biểu tượng */}
        <form onSubmit={handleSaveIdentity} className="space-y-1.5">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {t('Name & icon')}
          </p>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={iconInput}
              onChange={(event) => setIconInput(event.target.value)}
              onBlur={() => handleSaveIdentity()}
              aria-label={t('Workspace icon')}
              data-testid="input-ws-popover-icon"
              className="w-11 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-center
                dark:border-slate-700 dark:bg-slate-950"
            />
            <input
              type="text"
              value={nameInput}
              onChange={(event) => setNameInput(event.target.value)}
              onBlur={() => handleSaveIdentity()}
              aria-label={t('Workspace name')}
              data-testid="input-ws-popover-name"
              className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5
                text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700
                dark:bg-slate-950 dark:text-slate-100"
            />
            <button
              type="submit"
              data-testid="btn-ws-popover-save"
              className="rounded-lg bg-blue-600 px-2.5 py-1.5 font-medium text-white
                hover:bg-blue-500"
            >
              {t('Save')}
            </button>
          </div>
        </form>

        {/* Tắt tiếng bàn làm việc */}
        <button
          type="button"
          onClick={() => toggleWorkspaceMute(workspace.id)}
          data-testid="btn-workspace-mute"
          className={`flex w-full items-center justify-between rounded-xl border px-3 py-2
            font-medium transition ${
              workspace.isMuted
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-800/60'
            }`}
        >
          <span className="flex items-center gap-2">
            {workspace.isMuted ? (
              <VolumeX className="h-3.5 w-3.5" />
            ) : (
              <Volume2 className="h-3.5 w-3.5" />
            )}
            <span>{t('Mute workspace')}</span>
          </span>
          <span className="text-[11px]">
            {workspace.isMuted ? t('Currently muted') : t('Currently active')}
          </span>
        </button>

        {/* Giờ yên */}
        <div
          className="space-y-2 rounded-xl border border-slate-200 p-2.5 dark:border-slate-800"
          data-testid="ws-quiet-hours-section"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-100">
              <Clock className="h-3.5 w-3.5 text-violet-500" />
              <span>{t('Quiet schedule')}</span>
              {quietNow && (
                <span className="rounded-full bg-indigo-500/15 px-1.5 py-0.5 text-[10px] text-indigo-600 dark:text-indigo-300">
                  {t('Quiet now')}
                </span>
              )}
            </div>
            <label
              htmlFor={`ws-quiet-toggle-${workspace.id}`}
              className="flex cursor-pointer items-center gap-1.5 text-[11px]"
            >
              <span>{t('Schedule')}</span>
              <input
                id={`ws-quiet-toggle-${workspace.id}`}
                type="checkbox"
                data-testid={`toggle-work-hours-${workspace.id}`}
                checked={schedule.enabled}
                onChange={(event) => patchSchedule({ enabled: event.target.checked })}
              />
            </label>
          </div>

          <select
            aria-label={`${t('Focus mode for')} ${workspace.name}`}
            data-testid={`select-focus-override-${workspace.id}`}
            value={focusOverride}
            onChange={(event) =>
              setWorkspaceFocusOverride(workspace.id, event.target.value as WorkspaceFocusOverride)
            }
            className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px]
              dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="auto">{t('Automatic by schedule')}</option>
            <option value="force-active">{t('Always active')}</option>
            <option value="force-quiet">{t('Always quiet')}</option>
          </select>

          <div className="flex flex-wrap gap-1">
            {(config.settings.language === 'vi'
              ? WEEKDAY_LABELS_VI
              : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
            ).map((label, dayIdx) => {
              const selected = schedule.days.includes(dayIdx);
              return (
                <button
                  key={label}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => toggleDay(dayIdx)}
                  data-testid={`work-day-${workspace.id}-${dayIdx}`}
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-medium transition ${
                    selected
                      ? 'border-violet-500 bg-violet-500/15 text-violet-700 dark:text-violet-300'
                      : 'border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <label htmlFor={`ws-start-${workspace.id}`} className="flex items-center gap-1.5">
              <span className="text-slate-500">{t('From')}</span>
              <input
                id={`ws-start-${workspace.id}`}
                type="time"
                value={schedule.startTime}
                onChange={(event) => patchSchedule({ startTime: event.target.value })}
                data-testid={`input-work-start-${workspace.id}`}
                className="flex-1 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px]
                  dark:border-slate-700 dark:bg-slate-950"
              />
            </label>
            <label htmlFor={`ws-end-${workspace.id}`} className="flex items-center gap-1.5">
              <span className="text-slate-500">{t('To')}</span>
              <input
                id={`ws-end-${workspace.id}`}
                type="time"
                value={schedule.endTime}
                onChange={(event) => patchSchedule({ endTime: event.target.value })}
                data-testid={`input-work-end-${workspace.id}`}
                className="flex-1 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px]
                  dark:border-slate-700 dark:bg-slate-950"
              />
            </label>
          </div>

          <div className="flex items-center gap-3 text-[11px]">
            <label
              htmlFor={`ws-suppress-${workspace.id}`}
              className="flex cursor-pointer items-center gap-1"
            >
              <input
                id={`ws-suppress-${workspace.id}`}
                type="checkbox"
                checked={schedule.suppressNotifications}
                onChange={(event) => patchSchedule({ suppressNotifications: event.target.checked })}
              />
              <span>{t('Block notifications')}</span>
            </label>
            <label
              htmlFor={`ws-hide-badges-${workspace.id}`}
              className="flex cursor-pointer items-center gap-1"
            >
              <input
                id={`ws-hide-badges-${workspace.id}`}
                type="checkbox"
                checked={schedule.hideBadges}
                onChange={(event) => patchSchedule({ hideBadges: event.target.checked })}
              />
              <span>{t('Hide unread counts')}</span>
            </label>
          </div>
        </div>

        {/* Bố cục khung */}
        <div className="space-y-1.5">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {t('Pane layout')}
          </p>
          <div className="grid grid-cols-4 gap-1.5">
            {layoutOptions.map((option) => {
              const active = currentLayout === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setTileLayout(option.id, workspace.id)}
                  data-testid={`ws-layout-${option.id}`}
                  className={`flex flex-col items-center gap-1 rounded-xl border p-1.5
                    text-[10px] font-medium transition ${
                      active
                        ? 'border-blue-500 bg-blue-500/10 text-blue-600 dark:text-blue-300'
                        : 'border-slate-200 text-slate-600 hover:border-slate-300 dark:border-slate-800 dark:text-slate-300'
                    }`}
                >
                  {option.renderIcon()}
                  <span className="truncate">{option.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Xóa bàn làm việc */}
        <div className="border-t border-slate-200 pt-2 dark:border-slate-800">
          {confirmDelete ? (
            <div
              className="flex items-center justify-between gap-2 rounded-xl bg-rose-500/10 px-2.5 py-2"
              data-testid="ws-delete-confirm-box"
            >
              <span className="truncate font-semibold text-rose-700 dark:text-rose-300">
                {`${t('Delete')} ${workspace.name}?`}
              </span>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={async () => {
                    await deleteWorkspace(workspace.id);
                    onClose();
                  }}
                  data-testid="btn-confirm-delete-workspace"
                  className="rounded-lg bg-rose-600 px-2.5 py-1 font-semibold text-white
                    hover:bg-rose-500"
                >
                  {t('Delete')}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="rounded-lg border border-slate-300 px-2 py-1 text-slate-600
                    hover:bg-white dark:border-slate-700 dark:text-slate-300"
                >
                  {t('Cancel')}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={!canDelete}
              onClick={() => setConfirmDelete(true)}
              data-testid="btn-delete-workspace"
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border
                border-rose-500/30 px-3 py-1.5 font-medium text-rose-600 transition
                hover:bg-rose-500/10 disabled:cursor-not-allowed disabled:opacity-40
                dark:text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{t('Delete workspace')}</span>
            </button>
          )}
        </div>
      </div>
    </>
  );
}
