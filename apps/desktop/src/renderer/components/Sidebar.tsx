import React, { useEffect, useState } from 'react';
import {
  BedDouble,
  Bell,
  Columns2,
  Eye,
  EyeOff,
  HelpCircle,
  Inbox,
  Lock,
  MessageSquareText,
  Moon,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Paperclip,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings,
  Sliders,
  Sun,
  Trash2,
  UserCheck,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import {
  isWorkspaceInQuietHours,
  type ServiceInstance,
  type ServiceProfileMode,
} from '@onechat/shared';
import { ServiceIcon } from './ServiceIcon';
import { useTranslation } from '../lib/i18n';
import { getActiveWorkspace, getWorkspaceServices, useAppStore } from '../stores/useAppStore';
import { isDndCurrentlyActive } from '../lib/utils';

/**
 * Collapsible left service navigation rail (200px expanded, 64px collapsed)
 * displaying ordered services for the active workspace with drag-to-reorder,
 * clean status indicators, right-click service management, and a 3-button + overflow footer.
 */
export function Sidebar(): React.ReactElement {
  const t = useTranslation();
  const config = useAppStore((s) => s.config);
  const badges = useAppStore((s) => s.badges);
  const sleepingIds = useAppStore((s) => s.sleepingIds);
  const serviceMetrics = useAppStore((s) => s.serviceMetrics);
  const activeAudioIds = useAppStore((s) => s.activeAudioIds);
  const shelfItems = useAppStore((s) => s.shelfItems);
  const notifications = useAppStore((s) => s.notifications);
  const nativeThreads = useAppStore((s) => s.nativeThreads);
  const activeDrawer = useAppStore((s) => s.activeDrawer);
  const isPrivacyBlurred = useAppStore((s) => s.isPrivacyBlurred);
  const menuServiceId = useAppStore((s) => s.contextMenuServiceId);
  const isSidebarMoreOpen = useAppStore((s) => s.isSidebarMoreOpen);

  const selectService = useAppStore((s) => s.selectService);
  const reorderWorkspaceServices = useAppStore((s) => s.reorderWorkspaceServices);
  const updateService = useAppStore((s) => s.updateService);
  const reloadService = useAppStore((s) => s.reloadService);
  const resetServiceSession = useAppStore((s) => s.resetServiceSession);
  const hibernateService = useAppStore((s) => s.hibernateService);
  const wakeService = useAppStore((s) => s.wakeService);
  const toggleServiceMute = useAppStore((s) => s.toggleServiceMute);
  const deleteService = useAppStore((s) => s.deleteService);
  const toggleSidebarCollapsed = useAppStore((s) => s.toggleSidebarCollapsed);
  const toggleDrawer = useAppStore((s) => s.toggleDrawer);
  const setActiveDrawerTab = useAppStore((s) => s.setActiveDrawerTab);
  const openModal = useAppStore((s) => s.openModal);
  const setMenuServiceId = useAppStore((s) => s.setContextMenuServiceId);
  const setSidebarMoreOpen = useAppStore((s) => s.setSidebarMoreOpen);
  const toggleGlobalDnd = useAppStore((s) => s.toggleGlobalDnd);
  const togglePrivacyBlur = useAppStore((s) => s.togglePrivacyBlur);
  const lockApp = useAppStore((s) => s.lockApp);
  const setDraggingService = useAppStore((s) => s.setDraggingService);
  const badgePulseAt = useAppStore((s) => s.badgePulseAt);

  const [menuTopPx, setMenuTopPx] = useState<number>(96);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [draggedServiceId, setDraggedServiceId] = useState<string | null>(null);
  const [dragOverServiceId, setDragOverServiceId] = useState<string | null>(null);

  useEffect(() => {
    if (!menuServiceId) {
      setConfirmDeleteId(null);
      return undefined;
    }
    const handleGlobalClick = (): void => setMenuServiceId(null);
    window.addEventListener('click', handleGlobalClick);
    return () => window.removeEventListener('click', handleGlobalClick);
  }, [menuServiceId, setMenuServiceId]);

  useEffect(() => {
    if (!isSidebarMoreOpen) {
      return undefined;
    }
    const handleGlobalClick = (): void => setSidebarMoreOpen(false);
    window.addEventListener('click', handleGlobalClick);
    return () => window.removeEventListener('click', handleGlobalClick);
  }, [isSidebarMoreOpen, setSidebarMoreOpen]);

  const activeWorkspace = getActiveWorkspace(config);
  const isCollapsed = Boolean(config.settings.sidebarCollapsed);
  const activeWsQuiet = activeWorkspace ? isWorkspaceInQuietHours(activeWorkspace) : false;
  const hideActiveWsBadges = activeWsQuiet && activeWorkspace?.workSchedule?.hideBadges !== false;
  const services = activeWorkspace ? getWorkspaceServices(config, activeWorkspace.id) : [];

  const unreadNotifCount = notifications.filter((item) => !item.read).length;
  const nativeUnreadCount = nativeThreads.reduce((sum, thread) => sum + thread.unreadCount, 0);
  const totalNotifBadge = unreadNotifCount + nativeUnreadCount;
  const dndActive = isDndCurrentlyActive(config.settings);

  const handleServiceClick = (event: React.MouseEvent, service: ServiceInstance): void => {
    selectService(service.id, event.shiftKey);
  };

  const handleOpenContextMenu = (event: React.MouseEvent, serviceId: string): void => {
    event.preventDefault();
    event.stopPropagation();
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const maxTop = Math.max(24, window.innerHeight - 360);
    setMenuTopPx(Math.min(Math.max(16, Math.round(rect.top)), maxTop));
    setConfirmDeleteId(null);
    setMenuServiceId(menuServiceId === serviceId ? null : serviceId);
  };

  const handleDropService = (targetId: string): void => {
    setDragOverServiceId(null);
    if (!activeWorkspace || !draggedServiceId || draggedServiceId === targetId) {
      setDraggedServiceId(null);
      return;
    }
    const ids = services.map((svc) => svc.id);
    const fromIdx = ids.indexOf(draggedServiceId);
    const toIdx = ids.indexOf(targetId);
    if (fromIdx === -1 || toIdx === -1) {
      setDraggedServiceId(null);
      return;
    }
    const nextOrder = [...ids];
    const [moved] = nextOrder.splice(fromIdx, 1);
    nextOrder.splice(toIdx, 0, moved);
    setDraggedServiceId(null);
    setDraggingService(null);
    reorderWorkspaceServices(activeWorkspace.id, nextOrder);
  };

  const menuService = services.find((svc) => svc.id === menuServiceId) ?? null;
  const menuServiceMetric = menuService ? serviceMetrics[menuService.id] : undefined;
  const menuSleepRamLabel =
    menuServiceMetric && menuServiceMetric.memoryMb > 0
      ? ` (${Math.round(menuServiceMetric.memoryMb)} MB)`
      : '';
  const sidebarWidthPx = isCollapsed ? 64 : 200;

  return (
    <aside
      className={`relative flex shrink-0 flex-col justify-between border-r border-slate-200
        bg-slate-100/80 py-2 transition-[width] duration-150 dark:border-slate-800
        dark:bg-slate-900/95 ${isCollapsed ? 'w-[64px]' : 'w-[200px]'}`}
      aria-label={t('Chat apps')}
      data-testid="app-sidebar"
    >
      {/* Top: Collapse Toggle */}
      <div
        className={`flex items-center border-b border-slate-200/80 px-2 pb-1.5
          dark:border-slate-800 ${isCollapsed ? 'justify-center' : 'justify-between'}`}
      >
        {!isCollapsed && (
          <span className="truncate px-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            {activeWorkspace?.name ?? t('Apps')}
          </span>
        )}
        <button
          type="button"
          onClick={() => toggleSidebarCollapsed()}
          title={isCollapsed ? t('Expand sidebar') : t('Collapse sidebar')}
          aria-label={isCollapsed ? t('Expand sidebar') : t('Collapse sidebar')}
          data-testid="btn-toggle-sidebar"
          className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500
            transition hover:bg-slate-200 dark:text-slate-400 dark:hover:bg-slate-800"
        >
          {isCollapsed ? (
            <PanelLeftOpen className="h-4 w-4" />
          ) : (
            <PanelLeftClose className="h-4 w-4" />
          )}
        </button>
      </div>

      {/* Middle: Ordered Service Rows for Active Workspace */}
      <nav
        className="flex w-full flex-1 flex-col gap-1 overflow-y-auto px-2 py-2"
        aria-label={t('App list')}
      >
        {services.map((service) => {
          const isPrimary = activeWorkspace?.activeServiceId === service.id;
          const isSplit = activeWorkspace?.splitServiceId === service.id;
          const isTertiary = activeWorkspace?.tertiaryServiceId === service.id;
          const isSleeping = sleepingIds.includes(service.id);
          const hasAudio = activeAudioIds.includes(service.id);
          const isMuted = service.isMuted || service.audioMuted;
          const badge = hideActiveWsBadges ? undefined : badges[service.id];
          const metric = serviceMetrics[service.id];
          let ramTooltipSuffix = '';
          if (isSleeping && metric && metric.lastKnownMemoryMb > 0) {
            ramTooltipSuffix = ` · ${t('Freed')} ${Math.round(metric.lastKnownMemoryMb)} MB`;
          } else if (!isSleeping && metric && metric.memoryMb > 0) {
            ramTooltipSuffix = ` · ${Math.round(metric.memoryMb)} MB`;
          }

          let stateOpacityClass = '';
          if (isSleeping) {
            stateOpacityClass = 'opacity-40 grayscale';
          } else if (isMuted) {
            stateOpacityClass = 'opacity-60';
          }

          let rowToneClass =
            'text-slate-700 hover:bg-slate-200/70 dark:text-slate-200 dark:hover:bg-slate-800/70';
          if (isPrimary) {
            rowToneClass =
              'bg-blue-600/12 text-blue-700 ring-1 ring-blue-500/40 dark:bg-blue-500/15 dark:text-blue-200';
          } else if (isSplit || isTertiary) {
            rowToneClass =
              'bg-violet-500/10 text-slate-800 ring-1 ring-violet-500/35 dark:text-slate-100';
          }

          const isDraggingThis = draggedServiceId === service.id;
          const isDropTarget =
            dragOverServiceId === service.id && draggedServiceId !== null && !isDraggingThis;

          return (
            <div
              key={service.id}
              draggable
              onDragStart={(event) => {
                setDraggedServiceId(service.id);
                if (event.dataTransfer) {
                  event.dataTransfer.setData('text/plain', service.name);
                }
                // Hides the native views so the chat area becomes a drop target (open in pane).
                setDraggingService(service.id);
              }}
              onDragOver={(event) => {
                event.preventDefault();
                if (draggedServiceId && draggedServiceId !== service.id) {
                  setDragOverServiceId(service.id);
                }
              }}
              onDragLeave={() => {
                if (dragOverServiceId === service.id) {
                  setDragOverServiceId(null);
                }
              }}
              onDrop={() => handleDropService(service.id)}
              onDragEnd={() => {
                setDraggedServiceId(null);
                setDragOverServiceId(null);
                setDraggingService(null);
              }}
              className={`group relative flex w-full items-center transition-opacity duration-150 ${
                isDraggingThis ? 'opacity-45' : ''
              }`}
            >
              {isDropTarget && (
                <span
                  aria-hidden="true"
                  data-testid={`service-drop-indicator-${service.id}`}
                  className="pointer-events-none absolute -top-1 left-1 right-1 z-20 h-0.5
                    rounded-full bg-blue-500 shadow-[0_0_6px_rgba(59,130,246,0.65)]"
                />
              )}
              {isPrimary && (
                <span
                  className="absolute -left-2 h-6 w-1 rounded-r-full bg-blue-500"
                  aria-hidden="true"
                />
              )}

              <button
                type="button"
                onClick={(event) => handleServiceClick(event, service)}
                onMouseDown={(event) => {
                  // Middle-click opens the app side by side, like Shift+click.
                  if (event.button === 1) {
                    event.preventDefault();
                  }
                }}
                onAuxClick={(event) => {
                  if (event.button === 1) {
                    event.preventDefault();
                    selectService(service.id, true);
                  }
                }}
                onContextMenu={(event) => handleOpenContextMenu(event, service.id)}
                title={`${service.name}${isSleeping ? ` · ${t('Sleeping')}` : ''}${ramTooltipSuffix}${
                  isSleeping ? ` · ${t('Click to wake')}` : ''
                } ${t('(Click: Open, Shift+click or middle-click: Side by side, Drag: Pick a pane, Right-click: Options)')}`}
                aria-label={service.name}
                data-testid={`service-icon-${service.id}`}
                className={`relative flex w-full items-center rounded-xl transition ${
                  isCollapsed ? 'h-11 justify-center px-1' : 'h-10 gap-2.5 px-2'
                } ${rowToneClass}`}
              >
                <ServiceIcon
                  key={`icon-${service.id}-${badgePulseAt[service.id] ?? 0}`}
                  service={service}
                  testId={`service-app-icon-${service.id}`}
                  className={`h-8 w-8 rounded-lg text-[11px] transition ${stateOpacityClass} ${
                    badgePulseAt[service.id] && Date.now() - badgePulseAt[service.id] < 3000
                      ? 'animate-badge-nudge'
                      : ''
                  }`}
                >
                  {/* Pulsing green dot for active call/audio */}
                  {hasAudio && (
                    <span
                      data-testid={`service-audio-dot-${service.id}`}
                      className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 animate-pulse
                        rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900"
                    />
                  )}

                  {/* Collapsed-mode unread indicators on icon corner */}
                  {isCollapsed && badge && badge.direct > 0 && (
                    <span
                      className="absolute -right-1.5 -top-1.5 flex h-4 min-w-[16px] items-center
                        justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold
                        text-white shadow"
                    >
                      {badge.direct > 99 ? '99+' : badge.direct}
                    </span>
                  )}
                  {isCollapsed && badge && badge.direct === 0 && badge.indirect > 0 && (
                    <span
                      className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-sky-400
                        ring-2 ring-white dark:ring-slate-900"
                    />
                  )}
                </ServiceIcon>

                {!isCollapsed && (
                  <>
                    <span
                      className={`min-w-0 flex-1 truncate text-left text-xs font-medium ${stateOpacityClass}`}
                    >
                      {service.name}
                    </span>

                    {badge && badge.direct > 0 && (
                      <span className="relative flex shrink-0">
                        {badgePulseAt[service.id] &&
                          Date.now() - badgePulseAt[service.id] < 3000 && (
                            <span
                              key={`ping-${badgePulseAt[service.id]}`}
                              aria-hidden="true"
                              className="animate-badge-ping absolute inset-0 rounded-full bg-rose-400"
                            />
                          )}
                        <span
                          className="relative flex h-4 min-w-[18px] items-center justify-center
                            rounded-full bg-rose-500 px-1.5 text-[10px] font-bold text-white"
                        >
                          {badge.direct > 99 ? '99+' : badge.direct}
                        </span>
                      </span>
                    )}

                    {badge && badge.direct === 0 && badge.indirect > 0 && (
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-sky-400" />
                    )}
                  </>
                )}
              </button>

              {/* Subtle popover trigger for keyboard/non-right-click access */}
              <button
                type="button"
                onClick={(event) => handleOpenContextMenu(event, service.id)}
                aria-label={`${t('Options for')} ${service.name}`}
                data-testid={`service-menu-trigger-${service.id}`}
                className="absolute right-1 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center
                  justify-center rounded bg-slate-900/75 text-white opacity-0 transition
                  hover:bg-slate-900 group-hover:opacity-100 focus:opacity-100"
              >
                <MoreHorizontal className="h-3 w-3" />
              </button>
            </div>
          );
        })}
      </nav>

      {/* Bottom Utility Footer: 3 everyday buttons + overflow menu */}
      <div className="relative flex w-full flex-col gap-1 border-t border-slate-200/80 px-2 pt-2 dark:border-slate-800">
        <button
          type="button"
          onClick={() => openModal('serviceCatalog', null)}
          title={t('Add app')}
          aria-label={t('Add app')}
          data-testid="btn-add-service"
          className={`flex h-9 w-full items-center rounded-lg text-xs font-medium text-slate-700
            transition hover:bg-blue-500/10 hover:text-blue-600 dark:text-slate-200
            dark:hover:text-blue-300 ${isCollapsed ? 'justify-center px-1' : 'gap-2.5 px-2.5'}`}
        >
          <Plus className="h-4 w-4 shrink-0 text-blue-500" />
          {!isCollapsed && <span className="truncate">{t('Add app')}</span>}
        </button>

        <button
          type="button"
          onClick={() => toggleDrawer('shelf')}
          title={t('Shared shelf')}
          aria-label={t('Shared shelf')}
          data-testid="btn-drawer-shelf"
          className={`relative flex h-9 w-full items-center rounded-lg text-xs font-medium
            transition ${isCollapsed ? 'justify-center px-1' : 'justify-between px-2.5'} ${
              activeDrawer === 'shelf'
                ? 'bg-blue-600 text-white'
                : 'text-slate-700 hover:bg-slate-200/80 dark:text-slate-200 dark:hover:bg-slate-800'
            }`}
        >
          <span className="flex items-center gap-2.5">
            <Paperclip className="h-4 w-4 shrink-0" />
            {!isCollapsed && <span>{t('Shared shelf')}</span>}
          </span>
          {shelfItems.length > 0 && (
            <span
              className={`${
                isCollapsed ? 'absolute right-1 top-0.5' : ''
              } flex h-4 min-w-[16px] items-center justify-center rounded-full bg-blue-500
              px-1 text-[10px] font-bold text-white`}
            >
              {shelfItems.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => toggleDrawer('notifications')}
          title={t('Notifications')}
          aria-label={t('Notifications')}
          data-testid="btn-drawer-notifications"
          className={`relative flex h-9 w-full items-center rounded-lg text-xs font-medium
            transition ${isCollapsed ? 'justify-center px-1' : 'justify-between px-2.5'} ${
              activeDrawer === 'notifications' || activeDrawer === 'nativeInbox'
                ? 'bg-blue-600 text-white'
                : 'text-slate-700 hover:bg-slate-200/80 dark:text-slate-200 dark:hover:bg-slate-800'
            }`}
        >
          <span className="flex items-center gap-2.5">
            <Bell className="h-4 w-4 shrink-0" />
            {!isCollapsed && <span>{t('Notifications')}</span>}
          </span>
          {totalNotifBadge > 0 && (
            <span
              className={`${
                isCollapsed ? 'absolute right-1 top-0.5' : ''
              } flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500
              px-1 text-[10px] font-bold text-white`}
            >
              {totalNotifBadge > 99 ? '99+' : totalNotifBadge}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            setSidebarMoreOpen(!isSidebarMoreOpen);
          }}
          title={t('More tools')}
          aria-label={t('More tools')}
          data-testid="btn-sidebar-more"
          className={`flex h-9 w-full items-center rounded-lg text-xs font-medium transition ${
            isCollapsed ? 'justify-center px-1' : 'gap-2.5 px-2.5'
          } ${
            isSidebarMoreOpen
              ? 'bg-slate-200 text-slate-900 dark:bg-slate-800 dark:text-white'
              : 'text-slate-600 hover:bg-slate-200/80 dark:text-slate-300 dark:hover:bg-slate-800'
          }`}
        >
          <MoreHorizontal className="h-4 w-4 shrink-0" />
          {!isCollapsed && <span>{t('More tools')}</span>}
        </button>

        {/* Overflow Floating Menu */}
        {isSidebarMoreOpen && (
          <div
            role="menu"
            tabIndex={-1}
            data-testid="sidebar-more-menu"
            style={{ left: `${sidebarWidthPx + 6}px`, bottom: '12px' }}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                setSidebarMoreOpen(false);
              }
            }}
            className="animate-popover-in fixed z-50 w-64 space-y-0.5 rounded-xl border
              border-slate-200 bg-white p-1.5 text-xs shadow-2xl dark:border-slate-700
              dark:bg-slate-900"
          >
            <button
              type="button"
              role="menuitem"
              data-testid="btn-drawer-snippets"
              onClick={() => {
                setSidebarMoreOpen(false);
                toggleDrawer('snippets');
              }}
              className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left
                hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <span className="flex items-center gap-2">
                <Zap className="h-3.5 w-3.5 text-amber-500" />
                <span>{t('Snippets')}</span>
              </span>
              <span className="text-[10px] text-slate-400">Ctrl+Shift+P</span>
            </button>

            <button
              type="button"
              role="menuitem"
              data-testid="btn-open-message-search"
              onClick={() => {
                setSidebarMoreOpen(false);
                openModal('messageSearch');
              }}
              className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left
                hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <span className="flex items-center gap-2">
                <MessageSquareText className="h-3.5 w-3.5 text-sky-500" />
                <span>{t('Search messages')}</span>
              </span>
              <span className="text-[10px] text-slate-400">Ctrl+Shift+F</span>
            </button>

            <button
              type="button"
              role="menuitem"
              data-testid="btn-drawer-native-inbox"
              onClick={() => {
                setSidebarMoreOpen(false);
                setActiveDrawerTab('nativeInbox');
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left
                hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Inbox className="h-3.5 w-3.5 text-sky-500" />
              <span>{t('API inbox')}</span>
            </button>

            <button
              type="button"
              role="menuitem"
              data-testid="btn-toggle-dnd"
              onClick={() => {
                setSidebarMoreOpen(false);
                toggleGlobalDnd();
              }}
              className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left
                hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <span className="flex items-center gap-2">
                <Moon className={`h-3.5 w-3.5 ${dndActive ? 'text-amber-500' : ''}`} />
                <span>{t('Do Not Disturb')}</span>
              </span>
              <span className="text-[10px] text-slate-400">Ctrl+Shift+M</span>
            </button>

            <button
              type="button"
              role="menuitem"
              data-testid="btn-privacy-blur"
              onClick={() => {
                setSidebarMoreOpen(false);
                togglePrivacyBlur();
              }}
              className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left
                hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <span className="flex items-center gap-2">
                {isPrivacyBlurred ? (
                  <EyeOff className="h-3.5 w-3.5 text-violet-500" />
                ) : (
                  <Eye className="h-3.5 w-3.5" />
                )}
                <span>{t('Blur screen')}</span>
              </span>
              <span className="text-[10px] text-slate-400">Ctrl+Shift+B</span>
            </button>

            <button
              type="button"
              role="menuitem"
              data-testid="btn-lock-app"
              onClick={() => {
                setSidebarMoreOpen(false);
                lockApp();
              }}
              className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left
                hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <span className="flex items-center gap-2">
                <Lock className="h-3.5 w-3.5" />
                <span>{t('Lock app')}</span>
              </span>
              <span className="text-[10px] text-slate-400">Ctrl+Shift+L</span>
            </button>

            <div className="my-1 border-t border-slate-200 dark:border-slate-800" />

            <button
              type="button"
              role="menuitem"
              data-testid="btn-sidebar-help"
              onClick={() => {
                setSidebarMoreOpen(false);
                openModal('help', null);
              }}
              className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left
                hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <span className="flex items-center gap-2">
                <HelpCircle className="h-3.5 w-3.5 text-blue-500" />
                <span>{t('Help & shortcuts')}</span>
              </span>
              <span className="text-[10px] text-slate-400">F1</span>
            </button>

            <button
              type="button"
              role="menuitem"
              data-testid="btn-settings"
              onClick={() => {
                setSidebarMoreOpen(false);
                openModal('settings', null);
              }}
              className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left
                hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <span className="flex items-center gap-2">
                <Settings className="h-3.5 w-3.5" />
                <span>{t('Settings')}</span>
              </span>
              <span className="text-[10px] text-slate-400">Ctrl+,</span>
            </button>
          </div>
        )}
      </div>

      {/* Service Right-Click Context Menu */}
      {menuService && (
        <div
          role="menu"
          data-testid="service-context-menu"
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              setMenuServiceId(null);
            }
          }}
          tabIndex={-1}
          style={{ top: `${menuTopPx}px`, left: `${sidebarWidthPx + 6}px` }}
          className="animate-popover-in fixed z-50 w-60 rounded-xl border border-slate-200 bg-white
            p-1.5 text-xs shadow-2xl dark:border-slate-700 dark:bg-slate-900"
        >
          <div className="border-b border-slate-200 px-2.5 py-1.5 font-semibold dark:border-slate-800">
            {menuService.name}
          </div>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              openModal('serviceCatalog', menuService.id);
              setMenuServiceId(null);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left
              hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Sliders className="h-3.5 w-3.5" />
            <span>{t('Rename / Edit')}</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              toggleServiceMute(menuService.id);
              setMenuServiceId(null);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left
              hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {menuService.isMuted || menuService.audioMuted ? (
              <>
                <Volume2 className="h-3.5 w-3.5" />
                <span>{t('Unmute')}</span>
              </>
            ) : (
              <>
                <VolumeX className="h-3.5 w-3.5" />
                <span>{t('Mute')}</span>
              </>
            )}
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const targetId = menuService.id;
              const wasSleeping = sleepingIds.includes(targetId);
              const isVisibleInWorkspace =
                activeWorkspace?.activeServiceId === targetId ||
                activeWorkspace?.splitServiceId === targetId ||
                activeWorkspace?.tertiaryServiceId === targetId;
              setMenuServiceId(null);
              if (wasSleeping) {
                wakeService(targetId).then(() => {
                  if (!isVisibleInWorkspace) {
                    selectService(targetId, false);
                  }
                });
              } else {
                hibernateService(targetId);
              }
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left
              hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {sleepingIds.includes(menuService.id) ? (
              <>
                <Sun className="h-3.5 w-3.5 text-emerald-500" />
                <span>{t('Wake')}</span>
              </>
            ) : (
              <>
                <BedDouble className="h-3.5 w-3.5 text-sky-500" />
                <span>{`${t('Put to sleep')}${menuSleepRamLabel}`}</span>
              </>
            )}
          </button>

          {/* Phiên đăng nhập */}
          <div className="my-1 border-t border-slate-200 pt-1 dark:border-slate-800">
            <div className="flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-semibold uppercase text-slate-400">
              <UserCheck className="h-3 w-3" />
              <span>{t('Session')}</span>
            </div>
            <div className="grid grid-cols-3 gap-1 px-1.5 pb-1">
              {(
                [
                  { id: 'private', label: t('Private') },
                  { id: 'workspace-shared', label: 'SSO chung' },
                  { id: 'custom-profile', label: t('Profile') },
                ] as ReadonlyArray<{ id: ServiceProfileMode; label: string }>
              ).map((mode) => {
                const isCurrent = (menuService.profileMode ?? 'private') === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => {
                      if (mode.id === 'custom-profile') {
                        openModal('serviceCatalog', menuService.id);
                        setMenuServiceId(null);
                      } else {
                        updateService(menuService.id, { profileMode: mode.id, profileId: null });
                        setMenuServiceId(null);
                      }
                    }}
                    className={`rounded-md px-1.5 py-1 text-[10px] font-medium transition ${
                      isCurrent
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {mode.label}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              updateService(menuService.id, {
                disableInternalRouting: !(menuService.disableInternalRouting === true),
              });
              setMenuServiceId(null);
            }}
            className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left
              hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <span>{t('Open links in app')}</span>
            <span className="text-[10px] font-semibold text-blue-600 dark:text-blue-400">
              {menuService.disableInternalRouting !== true ? t('On') : t('Off')}
            </span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              selectService(menuService.id, true);
              setMenuServiceId(null);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left
              hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Columns2 className="h-3.5 w-3.5 text-violet-500" />
            <span>{t('View side by side')}</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              reloadService(menuService.id, false);
              setMenuServiceId(null);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left
              hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>{t('Reload')}</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              resetServiceSession(menuService.id);
              setMenuServiceId(null);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left
              hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5 text-amber-500" />
            <span>{t('Reset session')}</span>
          </button>

          <div className="my-1 border-t border-slate-200 dark:border-slate-800" />

          {confirmDeleteId === menuService.id ? (
            <div className="flex items-center justify-between gap-1.5 rounded-lg bg-rose-500/10 px-2 py-1.5">
              <span className="truncate font-semibold text-rose-700 dark:text-rose-300">
                {`${t('Delete')} ${menuService.name}?`}
              </span>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  data-testid="btn-confirm-context-delete"
                  onClick={() => {
                    deleteService(menuService.id);
                    setMenuServiceId(null);
                  }}
                  className="rounded bg-rose-600 px-2 py-0.5 font-semibold text-white
                    hover:bg-rose-500"
                >
                  {t('Delete')}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(null)}
                  className="rounded border border-slate-300 px-1.5 py-0.5 text-slate-600
                    dark:border-slate-700 dark:text-slate-300"
                >
                  {t('Cancel')}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              role="menuitem"
              onClick={() => setConfirmDeleteId(menuService.id)}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left
                text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{t('Delete')}</span>
            </button>
          )}
        </div>
      )}
    </aside>
  );
}
