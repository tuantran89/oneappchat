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
  Mic,
  Moon,
  MoreHorizontal,
  Paperclip,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings,
  Sliders,
  Sun,
  Trash2,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import {
  isWorkspaceInQuietHours,
  resolveEffectiveRecipe,
  type ServiceInstance,
} from '@onechat/shared';
import { getActiveWorkspace, getWorkspaceServices, useAppStore } from '../stores/useAppStore';
import { computeWorkspaceBadges, isDndCurrentlyActive } from '../lib/utils';

/**
 * 68px left navigation rail housing workspace switchers, ordered service icons
 * with unread/audio/sleep/split badges, context action menu, and bottom utility stack.
 */
export function Sidebar(): React.ReactElement {
  const config = useAppStore((s) => s.config);
  const badges = useAppStore((s) => s.badges);
  const sleepingIds = useAppStore((s) => s.sleepingIds);
  const serviceMetrics = useAppStore((s) => s.serviceMetrics);
  const activeAudioIds = useAppStore((s) => s.activeAudioIds);
  const shelfItems = useAppStore((s) => s.shelfItems);
  const notifications = useAppStore((s) => s.notifications);
  const connectorStatuses = useAppStore((s) => s.connectorStatuses);
  const nativeThreads = useAppStore((s) => s.nativeThreads);
  const activeDrawer = useAppStore((s) => s.activeDrawer);
  const isPrivacyBlurred = useAppStore((s) => s.isPrivacyBlurred);
  const menuServiceId = useAppStore((s) => s.contextMenuServiceId);

  const switchWorkspace = useAppStore((s) => s.switchWorkspace);
  const toggleWorkspaceMute = useAppStore((s) => s.toggleWorkspaceMute);
  const selectService = useAppStore((s) => s.selectService);
  const reloadService = useAppStore((s) => s.reloadService);
  const resetServiceSession = useAppStore((s) => s.resetServiceSession);
  const hibernateService = useAppStore((s) => s.hibernateService);
  const wakeService = useAppStore((s) => s.wakeService);
  const toggleServiceMute = useAppStore((s) => s.toggleServiceMute);
  const deleteService = useAppStore((s) => s.deleteService);
  const toggleDrawer = useAppStore((s) => s.toggleDrawer);
  const openModal = useAppStore((s) => s.openModal);
  const setMenuServiceId = useAppStore((s) => s.setContextMenuServiceId);
  const toggleGlobalDnd = useAppStore((s) => s.toggleGlobalDnd);
  const togglePrivacyBlur = useAppStore((s) => s.togglePrivacyBlur);
  const lockApp = useAppStore((s) => s.lockApp);

  const [menuTopPx, setMenuTopPx] = useState<number>(96);

  useEffect(() => {
    if (!menuServiceId) {
      return undefined;
    }
    const handleGlobalClick = (): void => setMenuServiceId(null);
    window.addEventListener('click', handleGlobalClick);
    return () => window.removeEventListener('click', handleGlobalClick);
  }, [menuServiceId, setMenuServiceId]);

  const activeWorkspace = getActiveWorkspace(config);
  const activeWsQuiet = activeWorkspace ? isWorkspaceInQuietHours(activeWorkspace) : false;
  const hideActiveWsBadges = activeWsQuiet && activeWorkspace?.workSchedule?.hideBadges !== false;
  const orderedWorkspaces = [...config.workspaces].sort((a, b) => a.order - b.order);
  const services = activeWorkspace ? getWorkspaceServices(config, activeWorkspace.id) : [];
  const unreadNotifCount = notifications.filter((item) => !item.read).length;
  const isTelegramNativeConnected = connectorStatuses.some(
    (entry) => entry.connectorId === 'telegram' && entry.state === 'connected',
  );
  const nativeUnreadCount = nativeThreads.reduce((sum, thread) => sum + thread.unreadCount, 0);
  const dndActive = isDndCurrentlyActive(config.settings);

  const handleServiceClick = (event: React.MouseEvent, service: ServiceInstance): void => {
    selectService(service.id, event.shiftKey);
  };

  const handleOpenContextMenu = (event: React.MouseEvent, serviceId: string): void => {
    event.preventDefault();
    event.stopPropagation();
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const maxTop = Math.max(24, window.innerHeight - 330);
    setMenuTopPx(Math.min(Math.max(16, Math.round(rect.top)), maxTop));
    setMenuServiceId(menuServiceId === serviceId ? null : serviceId);
  };

  const menuService = services.find((svc) => svc.id === menuServiceId) ?? null;

  return (
    <aside
      className="relative flex w-[68px] shrink-0 flex-col items-center justify-between border-r
        border-slate-200 bg-slate-100/80 py-2 dark:border-slate-800 dark:bg-slate-900/95"
      aria-label="Workspaces and Services"
      data-testid="app-sidebar"
    >
      {/* Top: Workspace Switcher */}
      <div className="flex w-full flex-col items-center gap-1.5 border-b border-slate-200/80 pb-2 dark:border-slate-800">
        {orderedWorkspaces.map((ws) => {
          const isActive = activeWorkspace?.id === ws.id;
          const isQuiet = isWorkspaceInQuietHours(ws);
          const hideWsBadges = isQuiet && ws.workSchedule?.hideBadges !== false;
          const wsBadge = hideWsBadges
            ? { direct: 0, indirect: 0 }
            : computeWorkspaceBadges(ws.id, config.services, badges);
          return (
            <div key={ws.id} className="group relative flex w-full items-center justify-center">
              <button
                type="button"
                onClick={() => switchWorkspace(ws.id)}
                title={`${ws.name}${ws.isMuted ? ' (Muted)' : ''}${isQuiet ? ' (Quiet Hours)' : ''}`}
                aria-label={`Workspace ${ws.name}`}
                data-testid={`workspace-btn-${ws.id}`}
                className={`relative flex h-9 w-11 items-center justify-center rounded-xl text-base
                  transition ${
                    isActive
                      ? 'bg-blue-600/15 text-blue-600 ring-2 ring-blue-500/70 dark:bg-blue-500/20 dark:text-blue-300'
                      : 'bg-white/70 text-slate-600 hover:bg-slate-200/70 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-700'
                  }`}
              >
                <span aria-hidden="true">{ws.icon}</span>
                {isQuiet && (
                  <span
                    data-testid={`ws-quiet-indicator-${ws.id}`}
                    title="Workspace in quiet hours"
                    className="absolute -bottom-1 -left-1 text-[10px] leading-none"
                  >
                    🌙
                  </span>
                )}
                {wsBadge.direct > 0 && (
                  <span
                    data-testid={`ws-badge-direct-${ws.id}`}
                    className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center
                      justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white"
                  >
                    {wsBadge.direct > 99 ? '99+' : wsBadge.direct}
                  </span>
                )}
                {wsBadge.direct === 0 && wsBadge.indirect > 0 && (
                  <span
                    data-testid={`ws-badge-indirect-${ws.id}`}
                    className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-blue-500"
                  />
                )}
                {ws.isMuted && (
                  <span
                    className="absolute -bottom-1 -right-1 rounded-full bg-slate-700 p-0.5
                      text-white"
                    title="Workspace muted"
                  >
                    <VolumeX className="h-2.5 w-2.5" />
                  </span>
                )}
              </button>
            </div>
          );
        })}

        {activeWorkspace && (
          <button
            type="button"
            onClick={() => toggleWorkspaceMute(activeWorkspace.id)}
            title={
              activeWorkspace.isMuted
                ? `Unmute ${activeWorkspace.name}`
                : `Mute ${activeWorkspace.name}`
            }
            aria-label={
              activeWorkspace.isMuted ? 'Unmute active workspace' : 'Mute active workspace'
            }
            data-testid="btn-workspace-mute"
            className={`mt-0.5 flex h-6 w-10 items-center justify-center rounded-md text-[10px]
              transition ${
                activeWorkspace.isMuted
                  ? 'bg-amber-500/20 text-amber-600 dark:text-amber-300'
                  : 'text-slate-500 hover:bg-slate-200 dark:text-slate-400 dark:hover:bg-slate-800'
              }`}
          >
            {activeWorkspace.isMuted ? (
              <VolumeX className="h-3.5 w-3.5" />
            ) : (
              <Volume2 className="h-3.5 w-3.5" />
            )}
          </button>
        )}
      </div>

      {/* Middle: Ordered Service Icons */}
      <nav
        className="flex w-full flex-1 flex-col items-center gap-2 overflow-y-auto py-2"
        aria-label="Chat services"
      >
        {services.map((service) => {
          const recipe = resolveEffectiveRecipe(service);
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
            ramTooltipSuffix = ` · Freed ${Math.round(metric.lastKnownMemoryMb)} MB`;
          } else if (!isSleeping && metric && metric.memoryMb > 0) {
            ramTooltipSuffix = ` · ${Math.round(metric.memoryMb)} MB`;
          }

          return (
            <div
              key={service.id}
              className="group relative flex w-full items-center justify-center"
            >
              {/* Left active indicator pill */}
              {isPrimary && (
                <span
                  className="absolute left-0 h-7 w-1 rounded-r-full bg-blue-500"
                  aria-hidden="true"
                />
              )}

              <button
                type="button"
                onClick={(event) => handleServiceClick(event, service)}
                onContextMenu={(event) => handleOpenContextMenu(event, service.id)}
                title={
                  `${service.name}${ramTooltipSuffix} ` +
                  '(Click: Open, Shift+Click: Split Pane, Right-Click: Options)'
                }
                aria-label={service.name}
                data-testid={`service-icon-${service.id}`}
                style={{ backgroundColor: recipe.accentColor }}
                className={`relative flex h-11 w-11 items-center justify-center rounded-xl
                  text-xs font-bold text-white shadow-sm transition hover:brightness-110 ${
                    isPrimary ? 'ring-2 ring-blue-500 ring-offset-2 dark:ring-offset-slate-900' : ''
                  } ${
                    isSplit ? 'ring-2 ring-violet-500 ring-offset-2 dark:ring-offset-slate-900' : ''
                  } ${isSleeping ? 'opacity-45 grayscale-[35%]' : ''}`}
              >
                <span>{recipe.shortCode}</span>

                {/* Right split pane badge */}
                {isSplit && (
                  <span
                    className="absolute -left-1 -top-1 flex h-4 w-4 items-center justify-center
                      rounded-full bg-violet-600 text-[9px] font-bold text-white shadow"
                    title="Right split pane"
                  >
                    R
                  </span>
                )}

                {/* Tertiary pane badge */}
                {isTertiary && (
                  <span
                    className="absolute -left-1 -top-1 flex h-4 w-4 items-center justify-center
                      rounded-full bg-emerald-600 text-[9px] font-bold text-white shadow"
                    title="Third tiled pane"
                  >
                    3
                  </span>
                )}

                {/* Direct unread count badge */}
                {badge && badge.direct > 0 && (
                  <span
                    className="absolute -right-1.5 -top-1.5 flex h-4 min-w-[16px] items-center
                      justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white
                      shadow"
                  >
                    {badge.direct > 99 ? '99+' : badge.direct}
                  </span>
                )}

                {/* Indirect unread dot */}
                {badge && badge.direct === 0 && badge.indirect > 0 && (
                  <span
                    className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-sky-400
                      ring-2 ring-white dark:ring-slate-900"
                  />
                )}

                {/* Pulsing active audio / call badge */}
                {hasAudio && (
                  <span
                    className="absolute -bottom-1 -left-1 flex h-4 w-4 animate-pulse items-center
                      justify-center rounded-full bg-emerald-500 text-white shadow"
                    title="Active audio or call"
                  >
                    <Mic className="h-2.5 w-2.5" />
                  </span>
                )}

                {/* Muted badge */}
                {isMuted && (
                  <span
                    className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center
                      rounded-full bg-slate-800 text-slate-200 shadow"
                    title="Muted"
                  >
                    <VolumeX className="h-2.5 w-2.5" />
                  </span>
                )}
              </button>

              {/* Subtle popover trigger for keyboard/non-right-click access */}
              <button
                type="button"
                onClick={(event) => handleOpenContextMenu(event, service.id)}
                aria-label={`Service options for ${service.name}`}
                data-testid={`service-menu-trigger-${service.id}`}
                className="absolute right-0.5 top-0 flex h-4 w-4 items-center justify-center
                  rounded bg-slate-900/70 text-white opacity-0 transition hover:bg-slate-900
                  group-hover:opacity-100 focus:opacity-100"
              >
                <MoreHorizontal className="h-3 w-3" />
              </button>
            </div>
          );
        })}

        {/* Add Service button */}
        <button
          type="button"
          onClick={() => openModal('serviceCatalog', null)}
          title="Add Chat Service"
          aria-label="Add Chat Service"
          data-testid="btn-add-service"
          className="flex h-11 w-11 items-center justify-center rounded-xl border border-dashed
            border-slate-400/80 text-slate-500 transition hover:border-blue-500 hover:bg-blue-500/10
            hover:text-blue-600 dark:border-slate-600 dark:text-slate-400
            dark:hover:border-blue-400 dark:hover:text-blue-300"
        >
          <Plus className="h-5 w-5" />
        </button>
      </nav>

      {/* Bottom Utility Stack */}
      <div className="flex w-full flex-col items-center gap-1 border-t border-slate-200/80 pt-2 dark:border-slate-800">
        <button
          type="button"
          onClick={() => toggleDrawer('nativeInbox')}
          title="Unified Native Inbox (Telegram Hybrid)"
          aria-label="Unified Native Inbox"
          data-testid="btn-drawer-native-inbox"
          className={`relative flex h-9 w-11 items-center justify-center rounded-lg transition ${
            activeDrawer === 'nativeInbox'
              ? 'bg-sky-600 text-white'
              : 'text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800'
          }`}
        >
          <Inbox className="h-4 w-4" />
          {nativeUnreadCount > 0 && (
            <span
              className="absolute right-1 top-0.5 flex h-4 min-w-[14px] items-center
                justify-center rounded-full bg-sky-500 px-1 text-[9px] font-bold text-white"
            >
              {nativeUnreadCount > 99 ? '99+' : nativeUnreadCount}
            </span>
          )}
          {nativeUnreadCount === 0 && isTelegramNativeConnected && (
            <span
              className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-emerald-500"
              title="Telegram native connector online"
            />
          )}
        </button>

        <button
          type="button"
          onClick={() => toggleDrawer('shelf')}
          title="Shared Files & Photos Shelf"
          aria-label="Shared Files & Photos Shelf"
          data-testid="btn-drawer-shelf"
          className={`relative flex h-9 w-11 items-center justify-center rounded-lg transition ${
            activeDrawer === 'shelf'
              ? 'bg-blue-600 text-white'
              : 'text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800'
          }`}
        >
          <Paperclip className="h-4 w-4" />
          {shelfItems.length > 0 && (
            <span
              className="absolute right-1 top-0.5 flex h-4 min-w-[14px] items-center
                justify-center rounded-full bg-blue-500 px-1 text-[9px] font-bold text-white"
            >
              {shelfItems.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => toggleDrawer('notifications')}
          title="Notification History"
          aria-label="Notification History"
          data-testid="btn-drawer-notifications"
          className={`relative flex h-9 w-11 items-center justify-center rounded-lg transition ${
            activeDrawer === 'notifications'
              ? 'bg-blue-600 text-white'
              : 'text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800'
          }`}
        >
          <Bell className="h-4 w-4" />
          {unreadNotifCount > 0 && (
            <span
              className="absolute right-1 top-0.5 flex h-4 min-w-[14px] items-center
                justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white"
            >
              {unreadNotifCount > 99 ? '99+' : unreadNotifCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => toggleDrawer('snippets')}
          title="Quick Snippets"
          aria-label="Quick Snippets"
          data-testid="btn-drawer-snippets"
          className={`flex h-9 w-11 items-center justify-center rounded-lg transition ${
            activeDrawer === 'snippets'
              ? 'bg-blue-600 text-white'
              : 'text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800'
          }`}
        >
          <Zap className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => toggleGlobalDnd()}
          title="Toggle Global Do Not Disturb (Ctrl+Shift+M)"
          aria-label="Toggle Global Do Not Disturb"
          data-testid="btn-toggle-dnd"
          className={`flex h-9 w-11 items-center justify-center rounded-lg transition ${
            dndActive
              ? 'bg-amber-500/20 text-amber-600 dark:text-amber-300'
              : 'text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800'
          }`}
        >
          <Moon className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={togglePrivacyBlur}
          title="Privacy Blur Screen (Ctrl+Shift+B)"
          aria-label="Privacy Blur"
          data-testid="btn-privacy-blur"
          className={`flex h-9 w-11 items-center justify-center rounded-lg transition ${
            isPrivacyBlurred
              ? 'bg-violet-600 text-white'
              : 'text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800'
          }`}
        >
          {isPrivacyBlurred ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>

        <button
          type="button"
          onClick={() => lockApp()}
          title="Lock App (Ctrl+Shift+L)"
          aria-label="Lock App"
          data-testid="btn-lock-app"
          className="flex h-9 w-11 items-center justify-center rounded-lg text-slate-600
            transition hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <Lock className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => openModal('help', null)}
          title="Help & Keyboard Shortcuts (F1)"
          aria-label="Help and Keyboard Shortcuts"
          data-testid="btn-sidebar-help"
          className="flex h-9 w-11 items-center justify-center rounded-lg text-slate-600
            transition hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <HelpCircle className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => openModal('settings', null)}
          title="Settings"
          aria-label="Settings"
          data-testid="btn-settings"
          className="flex h-9 w-11 items-center justify-center rounded-lg text-slate-600
            transition hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <Settings className="h-4 w-4" />
        </button>
      </div>

      {/* Service Quick Action Popover Menu */}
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
          style={{ top: `${menuTopPx}px` }}
          className="fixed left-[72px] z-50 w-52 rounded-xl border border-slate-200
            bg-white p-1.5 text-xs shadow-2xl dark:border-slate-700 dark:bg-slate-900"
        >
          <div className="border-b border-slate-200 px-2.5 py-1.5 font-semibold dark:border-slate-800">
            {menuService.name}
          </div>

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
            <span>Open in Split Pane</span>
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
            <span>Reload</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              reloadService(menuService.id, true);
              setMenuServiceId(null);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left
              hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Hard Reload</span>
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
            <span>Reset Session</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              if (sleepingIds.includes(menuService.id)) {
                wakeService(menuService.id);
              } else {
                hibernateService(menuService.id);
              }
              setMenuServiceId(null);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left
              hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {sleepingIds.includes(menuService.id) ? (
              <>
                <Sun className="h-3.5 w-3.5 text-emerald-500" />
                <span>Wake Service</span>
              </>
            ) : (
              <>
                <BedDouble className="h-3.5 w-3.5 text-sky-500" />
                <span>Sleep Service</span>
              </>
            )}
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
                <span>Unmute Service</span>
              </>
            ) : (
              <>
                <VolumeX className="h-3.5 w-3.5" />
                <span>Mute Service</span>
              </>
            )}
          </button>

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
            <span>Edit / Custom CSS</span>
          </button>

          <div className="my-1 border-t border-slate-200 dark:border-slate-800" />

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              deleteService(menuService.id);
              setMenuServiceId(null);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left
              text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Delete Service</span>
          </button>
        </div>
      )}
    </aside>
  );
}
