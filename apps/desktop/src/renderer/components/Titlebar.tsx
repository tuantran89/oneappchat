import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Download, Moon, Plus, RefreshCw, Search, VolumeX } from 'lucide-react';
import { isWorkspaceInQuietHours } from '@onechat/shared';
import { APP_ICON_DATA_URL } from '../lib/app-icon';
import { useTranslation } from '../lib/i18n';
import { getActiveWorkspace, useAppStore } from '../stores/useAppStore';
import { computeWorkspaceBadges, isDndCurrentlyActive } from '../lib/utils';
import { WorkspacePopover } from './WorkspacePopover';

/**
 * 38px desktop titlebar displaying app identity, horizontal workspace tabs
 * with inline creation & right-click/caret customization popover, emergency DND pill,
 * and Ctrl+K quick switcher button.
 */
export function Titlebar(): React.ReactElement {
  const t = useTranslation();
  const config = useAppStore((s) => s.config);
  const badges = useAppStore((s) => s.badges);
  const updaterStatus = useAppStore((s) => s.updaterStatus);
  const workspacePopoverId = useAppStore((s) => s.workspacePopoverId);
  const isAddWorkspaceOpen = useAppStore((s) => s.isAddWorkspaceOpen);

  const switchWorkspace = useAppStore((s) => s.switchWorkspace);
  const addWorkspace = useAppStore((s) => s.addWorkspace);
  const openModal = useAppStore((s) => s.openModal);
  const openSettingsTab = useAppStore((s) => s.openSettingsTab);
  const toggleGlobalDnd = useAppStore((s) => s.toggleGlobalDnd);
  const setWorkspacePopoverId = useAppStore((s) => s.setWorkspacePopoverId);
  const setAddWorkspaceOpen = useAppStore((s) => s.setAddWorkspaceOpen);
  const reorderWorkspaces = useAppStore((s) => s.reorderWorkspaces);
  const [draggingWsId, setDraggingWsId] = useState<string | null>(null);
  const [dropTargetWsId, setDropTargetWsId] = useState<string | null>(null);

  const [popoverLeftPx, setPopoverLeftPx] = useState(140);
  const [addLeftPx, setAddLeftPx] = useState(260);
  const [newWsIcon, setNewWsIcon] = useState('💼');
  const [newWsName, setNewWsName] = useState('');
  const newWsInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isAddWorkspaceOpen) {
      newWsInputRef.current?.focus();
    }
  }, [isAddWorkspaceOpen]);

  const activeWorkspace = getActiveWorkspace(config);
  const orderedWorkspaces = [...config.workspaces].sort((a, b) => a.order - b.order);
  const dndActive = isDndCurrentlyActive(config.settings);

  const handleOpenWorkspacePopover = (event: React.MouseEvent, workspaceId: string): void => {
    event.preventDefault();
    event.stopPropagation();
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    setPopoverLeftPx(Math.round(rect.left));
    setWorkspacePopoverId(workspacePopoverId === workspaceId ? null : workspaceId);
  };

  const handleOpenAddWorkspace = (event: React.MouseEvent): void => {
    event.stopPropagation();
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    setAddLeftPx(Math.max(8, Math.min(Math.round(rect.left), window.innerWidth - 280)));
    setAddWorkspaceOpen(!isAddWorkspaceOpen);
  };

  const handleCreateWorkspace = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!newWsName.trim()) {
      return;
    }
    await addWorkspace(newWsName.trim(), newWsIcon.trim() || '💼');
    setNewWsName('');
    setNewWsIcon('💼');
    setAddWorkspaceOpen(false);
  };

  return (
    <header
      className="app-drag-region relative flex h-[38px] shrink-0 items-center justify-between gap-2
        border-b border-slate-200 bg-slate-100/95 px-2.5 text-xs text-slate-700
        dark:border-slate-800 dark:bg-slate-950/95 dark:text-slate-200"
      data-testid="app-titlebar"
    >
      {/* Left: App Brand + Horizontal Workspace Tabs */}
      <div className="app-no-drag flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
        <div className="mr-1 flex shrink-0 items-center gap-1.5 font-semibold tracking-tight">
          <img src={APP_ICON_DATA_URL} alt="OneChatApp" className="h-5 w-5 rounded-md shadow-sm" />
          <span className="hidden sm:inline">OneChat</span>
        </div>

        <nav className="flex items-center gap-1" aria-label={t('Workspaces')}>
          {orderedWorkspaces.map((ws) => {
            const isActive = activeWorkspace?.id === ws.id;
            const isQuiet = isWorkspaceInQuietHours(ws);
            const hideWsBadges = isQuiet && ws.workSchedule?.hideBadges !== false;
            const wsBadge = hideWsBadges
              ? { direct: 0, indirect: 0 }
              : computeWorkspaceBadges(ws.id, config.services, badges);

            return (
              <div
                key={ws.id}
                className={`relative flex shrink-0 items-center rounded-lg transition ${
                  dropTargetWsId === ws.id && draggingWsId !== ws.id
                    ? 'ring-2 ring-blue-500/60'
                    : ''
                } ${draggingWsId === ws.id ? 'opacity-50' : ''}`}
                onDragOver={(event) => {
                  if (!draggingWsId) {
                    return;
                  }
                  event.preventDefault();
                  if (dropTargetWsId !== ws.id) {
                    setDropTargetWsId(ws.id);
                  }
                }}
                onDragLeave={() =>
                  setDropTargetWsId((current) => (current === ws.id ? null : current))
                }
                onDrop={(event) => {
                  event.preventDefault();
                  const fromId = draggingWsId;
                  setDraggingWsId(null);
                  setDropTargetWsId(null);
                  if (!fromId || fromId === ws.id) {
                    return;
                  }
                  const ids = orderedWorkspaces
                    .map((item) => item.id)
                    .filter((id) => id !== fromId);
                  ids.splice(ids.indexOf(ws.id), 0, fromId);
                  reorderWorkspaces(ids);
                }}
              >
                <button
                  type="button"
                  draggable
                  onDragStart={(event) => {
                    event.dataTransfer.setData('application/x-onechat-workspace', ws.id);
                    setDraggingWsId(ws.id);
                  }}
                  onDragEnd={() => {
                    setDraggingWsId(null);
                    setDropTargetWsId(null);
                  }}
                  title={t('Drag to reorder workspaces · Right-click: Options')}
                  onClick={() => switchWorkspace(ws.id)}
                  onContextMenu={(event) => handleOpenWorkspacePopover(event, ws.id)}
                  aria-current={isActive ? 'page' : undefined}
                  aria-label={`${t('Workspace')} ${ws.name}`}
                  data-testid={`workspace-btn-${ws.id}`}
                  className={`flex h-7 items-center gap-1.5 rounded-lg px-2 text-xs font-medium
                    transition ${
                      isActive
                        ? 'bg-white text-blue-700 shadow-sm ring-1 ring-blue-500/40 dark:bg-slate-800 dark:text-blue-300'
                        : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800/70'
                    }`}
                >
                  <span aria-hidden="true">{ws.icon}</span>
                  <span className="max-w-[110px] truncate">{ws.name}</span>

                  {isQuiet && (
                    <span
                      data-testid={`ws-quiet-indicator-${ws.id}`}
                      title={t('Quiet hours')}
                      className="text-[10px] leading-none"
                    >
                      🌙
                    </span>
                  )}

                  {ws.isMuted && (
                    <VolumeX className="h-3 w-3 text-amber-500" aria-label={t('Workspace muted')} />
                  )}

                  {wsBadge.direct > 0 && (
                    <span
                      data-testid={`ws-badge-direct-${ws.id}`}
                      className="flex h-4 min-w-[16px] items-center justify-center rounded-full
                        bg-rose-500 px-1 text-[10px] font-bold text-white"
                    >
                      {wsBadge.direct > 99 ? '99+' : wsBadge.direct}
                    </span>
                  )}

                  {wsBadge.direct === 0 && wsBadge.indirect > 0 && (
                    <span
                      data-testid={`ws-badge-indirect-${ws.id}`}
                      className="h-2 w-2 rounded-full bg-sky-500"
                    />
                  )}
                </button>

                {isActive && (
                  <button
                    type="button"
                    onClick={(event) => handleOpenWorkspacePopover(event, ws.id)}
                    aria-label={`${t('Customize')} ${ws.name}`}
                    data-testid={`workspace-options-btn-${ws.id}`}
                    className="-ml-1 flex h-7 items-center rounded-r-lg px-1 text-slate-400
                      hover:text-blue-600 dark:hover:text-blue-300"
                  >
                    <ChevronDown className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          })}

          <button
            type="button"
            onClick={handleOpenAddWorkspace}
            title={t('Add a new workspace')}
            aria-label={t('Add workspace')}
            data-testid="btn-add-workspace"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border
              border-dashed border-slate-300 text-slate-500 transition hover:border-blue-500
              hover:bg-blue-500/10 hover:text-blue-600 dark:border-slate-700 dark:text-slate-400"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </nav>
      </div>

      {/* Right: Emergency DND Pill & Ctrl+K Search Trigger */}
      <div className="app-no-drag flex shrink-0 items-center gap-2">
        {dndActive && (
          <button
            type="button"
            onClick={() => toggleGlobalDnd()}
            className="flex h-6 items-center gap-1 rounded-full bg-amber-500/15 px-2.5
              text-[11px] font-medium text-amber-700 hover:bg-amber-500/25
              dark:text-amber-300"
            title={t('Click to turn off Do Not Disturb')}
            data-testid="titlebar-dnd-badge"
          >
            <Moon className="h-3 w-3" />
            <span>{t('Do Not Disturb · Off')}</span>
          </button>
        )}

        {updaterStatus &&
          (updaterStatus.state === 'available' ||
            updaterStatus.state === 'downloading' ||
            updaterStatus.state === 'downloaded') && (
            <button
              type="button"
              onClick={() => openSettingsTab('general')}
              data-testid="btn-titlebar-update"
              className={`flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-[11px]
                font-semibold text-white shadow-sm transition ${
                  updaterStatus.state === 'downloaded'
                    ? 'bg-emerald-600 hover:bg-emerald-500'
                    : 'bg-blue-600 hover:bg-blue-500'
                }`}
            >
              {updaterStatus.state === 'downloading' ? (
                <RefreshCw className="h-3 w-3 animate-spin" />
              ) : (
                <Download className="h-3 w-3" />
              )}
              <span>
                {updaterStatus.state === 'available' &&
                  `${t('Update')} v${updaterStatus.availableVersion ?? ''}`}
                {updaterStatus.state === 'downloading' &&
                  `${t('Updating')} ${Math.round(updaterStatus.progressPercent ?? 0)}%`}
                {updaterStatus.state === 'downloaded' && t('Restart & install')}
              </span>
            </button>
          )}

        <button
          type="button"
          onClick={() => openModal('quickSwitcher')}
          className="flex h-7 w-56 items-center justify-between rounded-md border
            border-slate-300/80 bg-white/80 px-2.5 text-[11px] text-slate-500
            transition hover:border-blue-400 hover:text-slate-800
            dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400
            dark:hover:border-blue-500 dark:hover:text-slate-200"
          data-testid="btn-quick-switcher"
        >
          <span className="flex items-center gap-1.5 truncate">
            <Search className="h-3 w-3 shrink-0" />
            <span className="truncate">{t('Search or type a command...')}</span>
          </span>
          <kbd
            className="ml-1 shrink-0 rounded border border-slate-300 bg-slate-100 px-1 py-0.2
              font-mono text-[10px] dark:border-slate-700 dark:bg-slate-800"
          >
            Ctrl+K
          </kbd>
        </button>
      </div>

      {/* Inline Add Workspace Popover */}
      {isAddWorkspaceOpen && (
        <>
          <button
            type="button"
            aria-label={t('Close add workspace')}
            onClick={() => setAddWorkspaceOpen(false)}
            className="fixed inset-0 z-40 cursor-default bg-transparent"
          />
          <form
            onSubmit={handleCreateWorkspace}
            data-testid="add-workspace-popover"
            style={{ left: `${addLeftPx}px`, top: '42px' }}
            className="app-no-drag fixed z-50 flex w-64 items-center gap-1.5 rounded-xl border
              border-slate-200 bg-white p-2 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
          >
            <input
              type="text"
              value={newWsIcon}
              onChange={(event) => setNewWsIcon(event.target.value)}
              aria-label={t('New workspace icon')}
              data-testid="input-new-workspace-icon"
              className="w-10 rounded-lg border border-slate-300 bg-white px-1.5 py-1.5
                text-center text-xs dark:border-slate-700 dark:bg-slate-950"
            />
            <input
              ref={newWsInputRef}
              type="text"
              value={newWsName}
              onChange={(event) => setNewWsName(event.target.value)}
              placeholder={t('Workspace name...')}
              aria-label={t('New workspace name')}
              data-testid="input-new-workspace-name"
              className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5
                text-xs focus:border-blue-500 focus:outline-none dark:border-slate-700
                dark:bg-slate-950"
            />
            <button
              type="submit"
              data-testid="btn-confirm-add-workspace"
              className="shrink-0 rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-semibold
                text-white hover:bg-blue-500"
            >
              {t('Add')}
            </button>
          </form>
        </>
      )}

      {/* Workspace Options Popover */}
      {workspacePopoverId && (
        <WorkspacePopover
          workspaceId={workspacePopoverId}
          anchorLeftPx={popoverLeftPx}
          onClose={() => setWorkspacePopoverId(null)}
        />
      )}
    </header>
  );
}
