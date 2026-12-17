import React, { useEffect } from 'react';
import { Titlebar } from './components/Titlebar';
import { Sidebar } from './components/Sidebar';
import { ContextToolbar } from './components/ContextToolbar';
import { ChatViewport } from './components/ChatViewport';
import { DownloadStatusBar } from './components/DownloadStatusBar';
import { SharedShelfDrawer } from './components/SharedShelfDrawer';
import { NotificationDrawer } from './components/NotificationDrawer';
import { SnippetsDrawer } from './components/SnippetsDrawer';
import { QuickSwitcher } from './components/QuickSwitcher';
import { ServiceCatalogModal } from './components/ServiceCatalogModal';
import { SettingsModal } from './components/SettingsModal';
import { HelpModal } from './components/HelpModal';
import { PhoneLinkModal } from './components/PhoneLinkModal';
import { BroadcastMediaModal } from './components/BroadcastMediaModal';
import { DisplayMediaPickerModal } from './components/DisplayMediaPickerModal';
import { AppLockScreen, PrivacyBlurCover } from './components/PrivacyOverlays';
import { OfflineBanner } from './components/OfflineBanner';
import { MessageSearchModal } from './components/MessageSearchModal';
import { OnboardingModal } from './components/OnboardingModal';
import { Presence } from './components/Presence';
import { useAppStore } from './stores/useAppStore';

/**
 * Root desktop shell component for OneChatApp. Coordinates theme classes,
 * global keyboard shortcuts, WebContentsView modal z-order suspension,
 * side drawers, and security overlays.
 */
export function App(): React.ReactElement {
  const init = useAppStore((s) => s.init);
  const theme = useAppStore((s) => s.config.settings.theme);
  const language = useAppStore((s) => s.config.settings.language ?? 'en');
  const activeDrawer = useAppStore((s) => s.activeDrawer);
  const activeModal = useAppStore((s) => s.activeModal);
  const contextMenuServiceId = useAppStore((s) => s.contextMenuServiceId);
  const workspacePopoverId = useAppStore((s) => s.workspacePopoverId);
  const isAddWorkspaceOpen = useAppStore((s) => s.isAddWorkspaceOpen);
  const isLayoutPopoverOpen = useAppStore((s) => s.isLayoutPopoverOpen);
  const isSidebarMoreOpen = useAppStore((s) => s.isSidebarMoreOpen);
  const isToolbarMoreOpen = useAppStore((s) => s.isToolbarMoreOpen);
  const isLocked = useAppStore((s) => s.isLocked);
  const isPrivacyBlurred = useAppStore((s) => s.isPrivacyBlurred);
  const toastMessage = useAppStore((s) => s.toastMessage);
  const showToast = useAppStore((s) => s.showToast);
  const closeDrawer = useAppStore((s) => s.closeDrawer);
  const closeAllPopovers = useAppStore((s) => s.closeAllPopovers);
  const syncOverlayState = useAppStore((s) => s.syncOverlayState);
  const draggingServiceId = useAppStore((s) => s.draggingServiceId);
  const initialized = useAppStore((s) => s.initialized);
  const onboardingPending = useAppStore((s) => s.config.settings.onboardingCompleted === false);
  const openModal = useAppStore((s) => s.openModal);

  // First run: greet new users with the welcome flow once the config has loaded.
  useEffect(() => {
    if (initialized && onboardingPending && !isLocked && activeModal === null) {
      openModal('onboarding');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialized, onboardingPending, isLocked]);
  const handleShortcutCommand = useAppStore((s) => s.handleShortcutCommand);

  // Initialize IPC listeners & load persisted state
  useEffect(() => {
    let cleanup: (() => void) | undefined;
    let mounted = true;

    init().then((unsub) => {
      if (mounted) {
        cleanup = unsub;
      } else {
        unsub();
      }
    });

    return () => {
      mounted = false;
      cleanup?.();
    };
  }, [init]);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  // Apply Dark / Light / System theme class to document root
  useEffect(() => {
    const root = document.documentElement;
    const applyTheme = (): void => {
      if (theme === 'dark') {
        root.classList.add('dark');
        return;
      }
      if (theme === 'light') {
        root.classList.remove('dark');
        return;
      }
      const prefersDark =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-color-scheme: dark)').matches;
      root.classList.toggle('dark', prefersDark);
    };

    applyTheme();

    if (theme === 'system' && typeof window.matchMedia === 'function') {
      const mql = window.matchMedia('(prefers-color-scheme: dark)');
      mql.addEventListener?.('change', applyTheme);
      return () => mql.removeEventListener?.('change', applyTheme);
    }
    return undefined;
  }, [theme]);

  // Keep native WebContentsView visibility synced whenever overlays toggle
  useEffect(() => {
    syncOverlayState();
  }, [
    activeModal,
    contextMenuServiceId,
    workspacePopoverId,
    isAddWorkspaceOpen,
    isLayoutPopoverOpen,
    isSidebarMoreOpen,
    isToolbarMoreOpen,
    isLocked,
    isPrivacyBlurred,
    draggingServiceId,
    syncOverlayState,
  ]);

  // Auto-dismiss transient toast notifications
  useEffect(() => {
    if (!toastMessage) {
      return undefined;
    }
    const timer = window.setTimeout(() => showToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toastMessage, showToast]);

  // Renderer-side keyboard shortcuts complementing main-process IPC shortcuts
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        if (
          workspacePopoverId ||
          isAddWorkspaceOpen ||
          isLayoutPopoverOpen ||
          isSidebarMoreOpen ||
          isToolbarMoreOpen ||
          contextMenuServiceId
        ) {
          closeAllPopovers();
          return;
        }
        if (
          activeDrawer === 'shelf' ||
          activeDrawer === 'notifications' ||
          activeDrawer === 'snippets' ||
          activeDrawer === 'nativeInbox'
        ) {
          closeDrawer();
          return;
        }
      }

      if (event.key === 'F1') {
        event.preventDefault();
        handleShortcutCommand('open-help');
        return;
      }
      const mod = event.ctrlKey || event.metaKey;
      if (!mod) {
        return;
      }
      const key = event.key.toLowerCase();

      if (key === 'k' && !event.shiftKey) {
        event.preventDefault();
        handleShortcutCommand('quick-switcher');
        return;
      }
      if (key === 'f' && !event.shiftKey) {
        event.preventDefault();
        handleShortcutCommand('find-in-page');
        return;
      }
      if (event.key === '\\' && !event.shiftKey) {
        event.preventDefault();
        handleShortcutCommand('toggle-split-view');
        return;
      }
      if (key === '/' && !event.shiftKey) {
        event.preventDefault();
        handleShortcutCommand('open-help');
        return;
      }
      if (key === ',' && !event.shiftKey) {
        event.preventDefault();
        handleShortcutCommand('open-settings');
        return;
      }
      if ((event.key === '+' || event.key === '=') && !event.shiftKey) {
        event.preventDefault();
        handleShortcutCommand('zoom-in');
        return;
      }
      if (event.key === '-' && !event.shiftKey) {
        event.preventDefault();
        handleShortcutCommand('zoom-out');
        return;
      }
      if (event.key === '0' && !event.shiftKey) {
        event.preventDefault();
        handleShortcutCommand('zoom-reset');
        return;
      }
      if (event.shiftKey && key === 'b') {
        event.preventDefault();
        handleShortcutCommand('toggle-privacy-blur');
        return;
      }
      if (event.shiftKey && key === 'm') {
        event.preventDefault();
        handleShortcutCommand('toggle-dnd');
        return;
      }
      if (event.shiftKey && key === 'l') {
        event.preventDefault();
        handleShortcutCommand('lock-app');
        return;
      }
      if (event.shiftKey && key === 'n') {
        event.preventDefault();
        handleShortcutCommand('toggle-notifications');
        return;
      }
      if (event.shiftKey && key === 'f') {
        event.preventDefault();
        handleShortcutCommand('search-messages');
        return;
      }
      if (event.shiftKey && key === 'p') {
        event.preventDefault();
        handleShortcutCommand('toggle-snippets');
        return;
      }
      if (event.shiftKey && key === 's') {
        event.preventDefault();
        handleShortcutCommand('toggle-shelf');
        return;
      }
      if (!event.shiftKey && /^[1-9]$/.test(key)) {
        event.preventDefault();
        handleShortcutCommand(`switch-service:${Number(key)}`);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeDrawer,
    closeAllPopovers,
    closeDrawer,
    contextMenuServiceId,
    handleShortcutCommand,
    isAddWorkspaceOpen,
    isLayoutPopoverOpen,
    isSidebarMoreOpen,
    isToolbarMoreOpen,
    workspacePopoverId,
  ]);

  const isNotifDrawerOpen = activeDrawer === 'notifications' || activeDrawer === 'nativeInbox';

  return (
    <div
      className="flex h-screen w-screen flex-col overflow-hidden bg-slate-50 text-slate-900
        dark:bg-slate-950 dark:text-slate-100"
      data-testid="onechat-app-shell"
    >
      <Titlebar />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <Sidebar />

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <ContextToolbar />
          <OfflineBanner />

          <div className="flex min-h-0 flex-1 overflow-hidden">
            <ChatViewport />

            <Presence show={activeDrawer === 'shelf'}>{() => <SharedShelfDrawer />}</Presence>
            <Presence show={isNotifDrawerOpen}>{() => <NotificationDrawer />}</Presence>
            <Presence show={activeDrawer === 'snippets'}>{() => <SnippetsDrawer />}</Presence>
          </div>

          <DownloadStatusBar />
        </div>
      </div>

      {/* Transient Toast Banner */}
      <Presence show={Boolean(toastMessage)}>
        {() => (
          <div
            role="status"
            data-testid="app-toast"
            className="animate-toast-in fixed bottom-8 left-1/2 z-40 -translate-x-1/2 rounded-full
              bg-slate-900/95 px-4 py-1.5 text-xs font-medium text-white shadow-lg dark:bg-slate-100
              dark:text-slate-900"
          >
            {toastMessage}
          </div>
        )}
      </Presence>

      {/* Modals & Security Overlays */}
      <Presence show={activeModal === 'quickSwitcher'}>{() => <QuickSwitcher />}</Presence>
      <Presence show={activeModal === 'serviceCatalog'}>{() => <ServiceCatalogModal />}</Presence>
      <Presence show={activeModal === 'settings'}>{() => <SettingsModal />}</Presence>
      <Presence show={activeModal === 'help'}>{() => <HelpModal />}</Presence>
      <Presence show={activeModal === 'phoneLink'}>{() => <PhoneLinkModal />}</Presence>
      <Presence show={activeModal === 'broadcastMedia'}>{() => <BroadcastMediaModal />}</Presence>
      <Presence show={activeModal === 'onboarding'}>{() => <OnboardingModal />}</Presence>
      <Presence show={activeModal === 'messageSearch'}>{() => <MessageSearchModal />}</Presence>
      {activeModal === 'displayMediaPicker' && <DisplayMediaPickerModal />}
      {isPrivacyBlurred && !isLocked && <PrivacyBlurCover />}
      {isLocked && <AppLockScreen />}
    </div>
  );
}
