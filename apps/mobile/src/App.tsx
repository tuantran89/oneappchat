import React, { useEffect } from 'react';
import { BottomServiceDock } from './components/BottomServiceDock';
import { MobileCatalogModal } from './components/MobileCatalogModal';
import { MobileHeader } from './components/MobileHeader';
import { MobileLanSyncSheet } from './components/MobileLanSyncSheet';
import {
  HelpSheet,
  MobileLockScreen,
  NotificationsSheet,
  SettingsSheet,
  SnippetsSheet,
  WorkspaceSheet,
} from './components/MobileOverlays';
import { MobileShelfSheet } from './components/MobileShelfSheet';
import { MobileViewportStage } from './components/MobileViewportStage';
import { PhoneLinkSheet } from './components/PhoneLinkSheet';
import { translateMessage } from './lib/i18n';
import { isNativeMobilePlatform } from './lib/mobileBridge';
import { useMobileStore } from './stores/useMobileStore';

/**
 * Root mobile and foldable shell component for OneChatApp (`io.onechatapp.mobile`).
 * Coordinates native Capacitor `OneChatEngine` initialization, dark/light theme sync,
 * transparent native WebView stage mode, bottom sheets, LAN QR Sync, and PIN/biometric lock.
 */
export function App(): React.ReactElement {
  const init = useMobileStore((s) => s.init);
  const theme = useMobileStore((s) => s.config.settings.theme);
  const activeSheet = useMobileStore((s) => s.activeSheet);
  const isLocked = useMobileStore((s) => s.isLocked);
  const toastMessage = useMobileStore((s) => s.toastMessage);
  const showToast = useMobileStore((s) => s.showToast);
  const language = useMobileStore((s) => s.language);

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
    const root = document.documentElement;
    root.classList.toggle('native-webview-active', isNativeMobilePlatform());
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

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

  useEffect(() => {
    if (!toastMessage) {
      return undefined;
    }
    const timer = window.setTimeout(() => showToast(null), 2800);
    return () => window.clearTimeout(timer);
  }, [toastMessage, showToast]);

  return (
    <div
      data-testid="mobile-app-shell"
      className="mobile-shell-root flex h-screen w-screen flex-col overflow-hidden bg-slate-50
        text-slate-900 dark:bg-slate-950 dark:text-slate-100"
    >
      <MobileHeader />
      <MobileViewportStage />
      <BottomServiceDock />

      {/* Bottom Sheets & Modals */}
      {activeSheet === 'shelf' && <MobileShelfSheet />}
      {activeSheet === 'lansync' && <MobileLanSyncSheet />}
      {activeSheet === 'phonelink' && <PhoneLinkSheet />}
      {activeSheet === 'catalog' && <MobileCatalogModal />}
      {activeSheet === 'workspaces' && <WorkspaceSheet />}
      {activeSheet === 'snippets' && <SnippetsSheet />}
      {activeSheet === 'notifications' && <NotificationsSheet />}
      {activeSheet === 'settings' && <SettingsSheet />}
      {activeSheet === 'help' && <HelpSheet />}

      {/* Transient Toast Pill */}
      {toastMessage && (
        <div
          role="status"
          data-testid="mobile-toast"
          className="fixed bottom-20 left-1/2 z-50 max-w-[90vw] -translate-x-1/2 truncate
            rounded-full bg-slate-900/95 px-4 py-1.5 text-xs font-medium text-white shadow-lg
            dark:bg-slate-100 dark:text-slate-900"
        >
          {translateMessage(language, toastMessage)}
        </div>
      )}

      {/* Full-Screen Security Lock */}
      {isLocked && <MobileLockScreen />}
    </div>
  );
}
