import React, { useState } from 'react';
import {
  Bell,
  ChevronDown,
  Columns2,
  FolderOpen,
  HelpCircle,
  Link2,
  Lock,
  MessageSquareText,
  Moon,
  MoreVertical,
  PanelLeft,
  Pencil,
  QrCode,
  RefreshCw,
  Search,
  Settings,
  Smartphone,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { resolveEffectiveRecipe, resolveMobileDisplayMode } from '@onechat/shared';
import { useMobileT } from '../lib/i18n';
import { computeWorkspaceBadges, getDisplayModeLabel } from '../lib/mobileUtils';
import {
  getActiveMobileWorkspace,
  getMobileWorkspaceServices,
  useMobileStore,
} from '../stores/useMobileStore';

/**
 * Touch-optimized top bar for phones and foldables. Provides quick access to
 * workspace switching, `ProfileStore` status, Focus/Desktop/Responsive WebView
 * display mode cycling, Focus chat-list toggle, Shared Media Shelf, PC LAN Sync,
 * Snippets, and overflow service controls.
 */
export function MobileHeader(): React.ReactElement {
  const config = useMobileStore((s) => s.config);
  const runtimeInfo = useMobileStore((s) => s.runtimeInfo);
  const badges = useMobileStore((s) => s.badges);
  const hibernatedMap = useMobileStore((s) => s.hibernatedMap);
  const notifications = useMobileStore((s) => s.notifications);
  const shelfItems = useMobileStore((s) => s.shelfItems);
  const armedShelfItemId = useMobileStore((s) => s.armedShelfItemId);
  const showFocusChatList = useMobileStore((s) => s.showFocusChatList);
  const lanConnected = useMobileStore((s) => s.lanSession.connected);
  const installedApps = useMobileStore((s) => s.installedApps);
  const overflowMenuOpen = useMobileStore((s) => s.overflowMenuOpen);

  const toggleSheet = useMobileStore((s) => s.toggleSheet);
  const openSheet = useMobileStore((s) => s.openSheet);
  const setOverflowMenuOpen = useMobileStore((s) => s.setOverflowMenuOpen);
  const cycleActiveServiceDisplayMode = useMobileStore((s) => s.cycleActiveServiceDisplayMode);
  const toggleFocusChatList = useMobileStore((s) => s.toggleFocusChatList);
  const toggleSplitView = useMobileStore((s) => s.toggleSplitView);
  const openFindBar = useMobileStore((s) => s.openFindBar);
  const reloadActiveService = useMobileStore((s) => s.reloadActiveService);
  const toggleServiceHibernation = useMobileStore((s) => s.toggleServiceHibernation);
  const toggleServiceMute = useMobileStore((s) => s.toggleServiceMute);
  const deleteService = useMobileStore((s) => s.deleteService);
  const lockNow = useMobileStore((s) => s.lockNow);
  const t = useMobileT();

  const [confirmRemove, setConfirmRemove] = useState(false);

  const activeWorkspace = getActiveMobileWorkspace(config);
  const wsServices = activeWorkspace ? getMobileWorkspaceServices(config, activeWorkspace.id) : [];
  const activeService =
    wsServices.find((svc) => svc.id === activeWorkspace?.activeServiceId) ?? null;

  const resolvedMode = activeService
    ? resolveMobileDisplayMode(activeService)
    : 'mobile-responsive';
  const modeLabel = t(getDisplayModeLabel(resolvedMode));
  const effectiveRecipe = activeService ? resolveEffectiveRecipe(activeService) : null;
  const nativeAppInstalled = Boolean(
    effectiveRecipe &&
    installedApps.some((app) => app.recipeId === effectiveRecipe.id && app.installed),
  );
  const isSleeping = activeService ? Boolean(hibernatedMap[activeService.id]) : false;
  const unreadNotifs = notifications.filter((item) => !item.read).length;

  const otherWorkspacesUnread = config.workspaces
    .filter((ws) => ws.id !== activeWorkspace?.id)
    .some((ws) => {
      const count = computeWorkspaceBadges(ws.id, config.services, badges);
      return count.direct > 0 || count.indirect > 0;
    });

  let profileSubtitle = t('Workspace Ready');
  if (activeService) {
    profileSubtitle = runtimeInfo.multiProfileSupported
      ? t('ProfileStore • Isolated')
      : t('Single WebView Profile');
  }

  return (
    <header
      data-testid="mobile-header"
      className="safe-top relative z-30 border-b border-slate-200 bg-white/95 backdrop-blur
        dark:border-slate-800 dark:bg-slate-900/95"
    >
      <div className="flex items-center justify-between gap-1.5 px-2.5 py-2">
        {/* Left: Workspace Pill + Active Service Identity */}
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => toggleSheet('workspaces')}
            aria-label={t('Switch workspace')}
            data-testid="btn-workspace-pill"
            className="relative inline-flex shrink-0 items-center gap-1 rounded-full border
              border-slate-200 bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-800
              active:scale-95 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            <span>{activeWorkspace?.icon ?? '💬'}</span>
            <span className="max-w-[72px] truncate">{activeWorkspace?.name ?? t('Chats')}</span>
            <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
            {otherWorkspacesUnread && (
              <span
                data-testid="other-workspace-unread-dot"
                className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-rose-500
                  ring-2 ring-white dark:ring-slate-900"
              />
            )}
          </button>

          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
              {activeService ? activeService.name : t('No Active Service')}
            </div>
            <div
              data-testid="profile-isolation-subtitle"
              className="truncate text-[10px] font-medium text-slate-500 dark:text-slate-400"
            >
              {profileSubtitle}
            </div>
          </div>
        </div>

        {/* Right: Mode Controls + Shelf + LAN Sync + Snippets + Overflow */}
        <div className="flex shrink-0 items-center gap-1">
          {activeService && (
            <button
              type="button"
              onClick={() => cycleActiveServiceDisplayMode()}
              aria-label={t('Display mode: {mode}. Tap to switch mode', { mode: modeLabel })}
              data-testid="btn-display-mode"
              className="inline-flex items-center gap-1 rounded-lg border border-blue-500/30
                bg-blue-500/10 px-2 py-1.5 text-[11px] font-semibold text-blue-700
                active:scale-95 dark:text-blue-300"
            >
              <Smartphone className="h-3.5 w-3.5" />
              <span>{modeLabel}</span>
            </button>
          )}

          {activeService && (
            <button
              type="button"
              onClick={() => toggleSheet('phonelink')}
              aria-label={t('Link installed phone app account')}
              data-testid="btn-phone-link"
              className="relative inline-flex items-center gap-1 rounded-lg border
                border-emerald-500/30 bg-emerald-500/10 px-2 py-1.5 text-[11px] font-semibold
                text-emerald-700 active:scale-95 dark:text-emerald-300"
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>{t('Link')}</span>
              {nativeAppInstalled && (
                <span
                  data-testid="phone-link-installed-dot"
                  className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-emerald-500
                    ring-2 ring-white dark:ring-slate-900"
                />
              )}
            </button>
          )}

          {activeService && resolvedMode === 'desktop-focus' && (
            <button
              type="button"
              onClick={() => toggleFocusChatList()}
              aria-pressed={showFocusChatList}
              aria-label={t('Toggle Focus chat list sidebar')}
              data-testid="btn-focus-chats"
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5
                text-[11px] font-semibold active:scale-95 ${
                  showFocusChatList
                    ? 'border-indigo-500 bg-indigo-600 text-white'
                    : 'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                }`}
            >
              <PanelLeft className="h-3.5 w-3.5" />
              <span>{t('Chats')}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => toggleSheet('shelf')}
            aria-label={t('Open Shared Media Shelf')}
            data-testid="btn-open-shelf"
            className="relative inline-flex h-8 w-8 items-center justify-center rounded-lg
              text-slate-700 hover:bg-slate-100 active:scale-95 dark:text-slate-200
              dark:hover:bg-slate-800"
          >
            <FolderOpen className="h-4 w-4" />
            {shelfItems.length > 0 && (
              <span
                data-testid="shelf-count-pill"
                className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center
                  justify-center rounded-full bg-blue-600 px-1 text-[9px] font-bold text-white"
              >
                {shelfItems.length}
              </span>
            )}
            {armedShelfItemId && (
              <span
                data-testid="shelf-armed-dot"
                className="absolute bottom-0.5 right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-500
                  ring-2 ring-white dark:ring-slate-900"
              />
            )}
          </button>

          <button
            type="button"
            onClick={() => toggleSheet('lansync')}
            aria-label={t('Open PC LAN QR Sync')}
            data-testid="btn-open-lansync"
            className="relative inline-flex h-8 w-8 items-center justify-center rounded-lg
              text-slate-700 hover:bg-slate-100 active:scale-95 dark:text-slate-200
              dark:hover:bg-slate-800"
          >
            <QrCode className="h-4 w-4" />
            {lanConnected && (
              <span
                data-testid="lan-connected-dot"
                className="absolute right-1 top-1 h-2 w-2 rounded-full bg-emerald-500"
              />
            )}
          </button>

          <button
            type="button"
            onClick={() => toggleSheet('snippets')}
            aria-label={t('Open Quick Snippets')}
            data-testid="btn-open-snippets"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-700
              hover:bg-slate-100 active:scale-95 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <MessageSquareText className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              setConfirmRemove(false);
              setOverflowMenuOpen(!overflowMenuOpen);
            }}
            aria-label={t('More actions')}
            aria-expanded={overflowMenuOpen}
            data-testid="btn-overflow-menu"
            className="relative inline-flex h-8 w-8 items-center justify-center rounded-lg
              text-slate-700 hover:bg-slate-100 active:scale-95 dark:text-slate-200
              dark:hover:bg-slate-800"
          >
            <MoreVertical className="h-4 w-4" />
            {unreadNotifs > 0 && (
              <span
                className="absolute right-1 top-1 h-2 w-2 rounded-full bg-rose-500"
                data-testid="overflow-unread-dot"
              />
            )}
          </button>
        </div>
      </div>

      {/* Overflow Touch Action Menu */}
      {overflowMenuOpen && (
        <>
          <button
            type="button"
            aria-label={t('Close actions menu')}
            onClick={() => setOverflowMenuOpen(false)}
            className="fixed inset-0 z-40 cursor-default bg-slate-950/25"
          />
          <div
            role="menu"
            aria-label={t('Service and app actions')}
            data-testid="mobile-overflow-menu"
            className="absolute right-2.5 top-full z-50 mt-1 w-56 overflow-hidden rounded-2xl
              border border-slate-200 bg-white p-1.5 text-xs shadow-2xl dark:border-slate-700
              dark:bg-slate-900"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => toggleSplitView()}
              data-testid="menu-split-view"
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left
                font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200
                dark:hover:bg-slate-800"
            >
              <Columns2 className="h-4 w-4 text-violet-500" />
              <span>
                {activeWorkspace?.splitServiceId ? t('Exit Split View') : t('Split View')}
              </span>
            </button>

            {activeService && (
              <>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => openFindBar()}
                  data-testid="menu-find-in-page"
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left
                    font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200
                    dark:hover:bg-slate-800"
                >
                  <Search className="h-4 w-4 text-blue-500" />
                  <span>{t('Find in Page')}</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => reloadActiveService(false)}
                  data-testid="menu-reload-service"
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left
                    font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200
                    dark:hover:bg-slate-800"
                >
                  <RefreshCw className="h-4 w-4 text-sky-500" />
                  <span>{t('Reload Service')}</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => toggleServiceHibernation(activeService.id)}
                  data-testid="menu-hibernate-service"
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left
                    font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200
                    dark:hover:bg-slate-800"
                >
                  <Moon className="h-4 w-4 text-amber-500" />
                  <span>{isSleeping ? t('Wake Service') : t('Hibernate Service')}</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => toggleServiceMute(activeService.id)}
                  data-testid="menu-mute-service"
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left
                    font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200
                    dark:hover:bg-slate-800"
                >
                  {activeService.isMuted ? (
                    <Volume2 className="h-4 w-4 text-emerald-500" />
                  ) : (
                    <VolumeX className="h-4 w-4 text-rose-500" />
                  )}
                  <span>{activeService.isMuted ? t('Unmute Service') : t('Mute Service')}</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => openSheet('catalog', activeService.id)}
                  data-testid="menu-edit-service"
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left
                    font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200
                    dark:hover:bg-slate-800"
                >
                  <Pencil className="h-4 w-4 text-slate-400" />
                  <span>{t('Edit Service')}</span>
                </button>

                {confirmRemove ? (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={async () => {
                      setConfirmRemove(false);
                      await deleteService(activeService.id);
                      await setOverflowMenuOpen(false);
                    }}
                    data-testid="menu-confirm-remove-service"
                    className="flex w-full items-center gap-2.5 rounded-xl bg-rose-600 px-3 py-2
                      text-left font-semibold text-white"
                  >
                    <Trash2 className="h-4 w-4" />
                    <span>{t('Confirm Remove {name}?', { name: activeService.name })}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => setConfirmRemove(true)}
                    data-testid="menu-remove-service"
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left
                      font-medium text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
                  >
                    <Trash2 className="h-4 w-4" />
                    <span>{t('Remove Service')}</span>
                  </button>
                )}
              </>
            )}

            <div className="my-1 border-t border-slate-200 dark:border-slate-800" />

            <button
              type="button"
              role="menuitem"
              onClick={() => openSheet('notifications')}
              data-testid="menu-notifications"
              className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left
                font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200
                dark:hover:bg-slate-800"
            >
              <span className="flex items-center gap-2.5">
                <Bell className="h-4 w-4 text-indigo-500" />
                <span>{t('Notifications')}</span>
              </span>
              {unreadNotifs > 0 && (
                <span
                  className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold
                    text-white"
                >
                  {unreadNotifs}
                </span>
              )}
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => openSheet('help')}
              data-testid="menu-help"
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left
                font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200
                dark:hover:bg-slate-800"
            >
              <HelpCircle className="h-4 w-4 text-sky-500" />
              <span>{t('Help & Quick Guide')}</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => openSheet('settings')}
              data-testid="menu-settings"
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left
                font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200
                dark:hover:bg-slate-800"
            >
              <Settings className="h-4 w-4 text-slate-500" />
              <span>{t('Settings & Security')}</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => lockNow()}
              data-testid="menu-lock-now"
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left
                font-medium text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
            >
              <Lock className="h-4 w-4" />
              <span>{t('Lock Now')}</span>
            </button>
          </div>
        </>
      )}
    </header>
  );
}
