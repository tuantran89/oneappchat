import { BrowserWindow, Menu, Tray, app, nativeImage } from 'electron';

/** 16x16 PNG data URL for the default OneChatApp tray icon (indigo badge). */
const TRAY_ICON_NORMAL_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAKklEQVR4nGP8z8DA' +
  'wMDAxMDAwMDw////fzTJwMDAwMDAgGwBqYZA3QCKAQB/pQgR+8N1eAAAAABJRU5ErkJggg==';

/** 16x16 PNG data URL for the unread-alert tray icon (coral accent). */
const TRAY_ICON_UNREAD_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAKklEQVR4nGP8z8DA' +
  'wMDw////f4b///8zMDAwMDAwMDCgWoBmCNUNoBgAAP/YCRFz7zT7AAAAAElFTkSuQmCC';

/** Options and callbacks for TrayManager. */
export interface TrayManagerOptions {
  mainWindow: BrowserWindow;
  language?: 'en' | 'vi';
  onToggleDnd: () => void;
  onLockApp: () => void;
  onQuit: () => void;
}

/**
 * Manages the system tray icon, unread count tooltip, minimize-to-tray window restore,
 * and OS launch-on-startup settings.
 */
export class TrayManager {
  private readonly mainWindow: BrowserWindow;

  private readonly onToggleDnd: () => void;

  private readonly onLockApp: () => void;

  private readonly onQuit: () => void;

  private tray: Tray | null = null;

  private unreadCount = 0;

  private language: 'en' | 'vi';

  /**
   * Creates a new TrayManager bound to the main BrowserWindow.
   *
   * @param options - Main window reference and tray menu callbacks.
   */
  constructor(options: TrayManagerOptions) {
    this.mainWindow = options.mainWindow;
    this.language = options.language ?? 'en';
    this.onToggleDnd = options.onToggleDnd;
    this.onLockApp = options.onLockApp;
    this.onQuit = options.onQuit;
  }

  /**
   * Initializes the native system tray icon and context menu.
   */
  public init(): void {
    if (this.tray) {
      return;
    }

    const icon = nativeImage.createFromDataURL(TRAY_ICON_NORMAL_DATA_URL);
    this.tray = new Tray(icon);
    this.tray.setToolTip('OneChatApp');

    const restoreWindow = (): void => {
      if (this.mainWindow.isDestroyed()) {
        return;
      }
      if (this.mainWindow.isMinimized()) {
        this.mainWindow.restore();
      }
      this.mainWindow.show();
      this.mainWindow.focus();
    };

    this.refreshMenu();
    this.tray.on('click', restoreWindow);
    this.tray.on('double-click', restoreWindow);
  }

  public setLanguage(language: 'en' | 'vi' | undefined): void {
    this.language = language ?? 'en';
    this.refreshMenu();
    this.updateUnreadCount(this.unreadCount);
  }

  private refreshMenu(): void {
    if (!this.tray) return;
    const restoreWindow = (): void => {
      if (this.mainWindow.isDestroyed()) return;
      if (this.mainWindow.isMinimized()) this.mainWindow.restore();
      this.mainWindow.show();
      this.mainWindow.focus();
    };
    const t = (en: string, vi: string): string => this.language === 'vi' ? vi : en;
    const menu = Menu.buildFromTemplate([
      {
        label: t('Open OneChatApp', 'Mở OneChatApp'),
        click: restoreWindow,
      },
      { type: 'separator' },
      {
        label: t('Do not disturb', 'Không làm phiền'),
        click: () => this.onToggleDnd(),
      },
      {
        label: t('Lock OneChatApp', 'Khóa OneChatApp'),
        click: () => this.onLockApp(),
      },
      { type: 'separator' },
      {
        label: t('Quit OneChatApp', 'Thoát OneChatApp'),
        click: () => this.onQuit(),
      },
    ]);

    this.tray.setContextMenu(menu);
  }

  /**
   * Updates the tray tooltip and icon to reflect the aggregated direct unread count.
   *
   * @param count - Total direct unread message count across services.
   */
  public updateUnreadCount(count: number): void {
    this.unreadCount = Math.max(0, Math.floor(count));
    if (!this.tray) {
      return;
    }

    const tooltip =
      this.unreadCount > 0 ? `OneChatApp (${this.unreadCount} ${this.language === 'vi' ? 'tin chưa đọc' : 'unread'})` : 'OneChatApp';
    this.tray.setToolTip(tooltip);

    const dataUrl = this.unreadCount > 0 ? TRAY_ICON_UNREAD_DATA_URL : TRAY_ICON_NORMAL_DATA_URL;
    this.tray.setImage(nativeImage.createFromDataURL(dataUrl));
  }

  /**
   * Configures OS login-item launch on startup safely.
   *
   * @param enabled - Whether OneChatApp should launch on OS login.
   */
  public static applyLaunchOnStartup(enabled: boolean): void {
    try {
      if (typeof app.setLoginItemSettings === 'function') {
        app.setLoginItemSettings({ openAtLogin: enabled });
      }
    } catch {
      // Unsupported on some headless/Linux test environments.
    }
  }

  /** Destroys the tray icon if initialized. */
  public destroy(): void {
    if (this.tray) {
      this.tray.destroy();
      this.tray = null;
    }
  }
}
