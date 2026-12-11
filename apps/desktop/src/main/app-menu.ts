import { BrowserWindow, Menu, MenuItemConstructorOptions, app, shell } from 'electron';
import type { ShortcutCommand } from '@onechat/shared';

/** Dependencies required to build the native OneChatApp desktop application menu. */
export interface AppMenuOptions {
  getMainWindow: () => BrowserWindow | null;
  emitCommand: (command: ShortcutCommand) => void;
  onRepairActiveServiceCache: () => Promise<void>;
  onCheckForUpdates?: () => Promise<void>;
  onQuit: () => void;
}

const REPO_URL = 'https://github.com/tuantran89/oneappchat';
const ISSUES_URL = 'https://github.com/tuantran89/oneappchat/issues';

/**
 * Builds and returns the native Windows/macOS/Linux Electron Application Menu,
 * replacing Electron's default empty `Help` menu with actionable shortcuts,
 * LAN QR Sync, active service cache repair, documentation links, and About guide.
 *
 * @param options - Callbacks wired to the main window and active ViewManager.
 * @returns Configured Electron Menu instance.
 */
export function buildApplicationMenu(options: AppMenuOptions): Menu {
  const focusMain = (): void => {
    const win = options.getMainWindow();
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) {
        win.restore();
      }
      win.show();
      win.focus();
    }
  };

  const template: MenuItemConstructorOptions[] = [
    {
      label: 'File',
      submenu: [
        {
          label: 'Add Chat Service...',
          click: () => {
            focusMain();
            options.emitCommand('add-service');
          },
        },
        {
          label: 'Shared Media Shelf & Android LAN Sync',
          accelerator: 'CmdOrCtrl+Shift+S',
          click: () => {
            focusMain();
            options.emitCommand('toggle-shelf');
          },
        },
        { type: 'separator' },
        {
          label: 'Settings...',
          accelerator: 'CmdOrCtrl+,',
          click: () => {
            focusMain();
            options.emitCommand('open-settings');
          },
        },
        {
          label: 'Lock OneChatApp',
          accelerator: 'CmdOrCtrl+Shift+L',
          click: () => {
            focusMain();
            options.emitCommand('lock-app');
          },
        },
        { type: 'separator' },
        {
          label: 'Quit OneChatApp',
          accelerator: process.platform === 'darwin' ? 'Cmd+Q' : 'Alt+F4',
          click: () => options.onQuit(),
        },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
        { type: 'separator' },
        {
          label: 'Find in Active Chat...',
          accelerator: 'CmdOrCtrl+F',
          click: () => {
            focusMain();
            options.emitCommand('find-in-page');
          },
        },
      ],
    },
    {
      label: 'View',
      submenu: [
        {
          label: 'Quick Switcher...',
          accelerator: 'CmdOrCtrl+K',
          click: () => {
            focusMain();
            options.emitCommand('quick-switcher');
          },
        },
        {
          label: 'Toggle 2-Pane Split View',
          accelerator: 'CmdOrCtrl+\\',
          click: () => {
            focusMain();
            options.emitCommand('toggle-split-view');
          },
        },
        { type: 'separator' },
        {
          label: 'Reload Active Chat',
          accelerator: 'CmdOrCtrl+R',
          click: () => {
            focusMain();
            options.emitCommand('reload-service');
          },
        },
        {
          label: 'Repair Active Chat Cache & Service Workers',
          click: () => {
            focusMain();
            options.onRepairActiveServiceCache().catch(() => {});
          },
        },
        {
          label: 'Reset Active Chat Session (Sign Out)',
          click: () => {
            focusMain();
            options.emitCommand('reset-active-session');
          },
        },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        {
          label: 'Toggle Global Do Not Disturb',
          accelerator: 'CmdOrCtrl+Shift+M',
          click: () => {
            focusMain();
            options.emitCommand('toggle-dnd');
          },
        },
        {
          label: 'Notification History',
          accelerator: 'CmdOrCtrl+Shift+N',
          click: () => {
            focusMain();
            options.emitCommand('toggle-notifications');
          },
        },
        {
          label: 'Quick Snippets',
          accelerator: 'CmdOrCtrl+Shift+P',
          click: () => {
            focusMain();
            options.emitCommand('toggle-snippets');
          },
        },
        { type: 'separator' },
        { role: 'close' },
      ],
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'Keyboard Shortcuts & Quick Guide',
          accelerator: 'F1',
          click: () => {
            focusMain();
            options.emitCommand('open-help');
          },
        },
        {
          label: 'Pair Android Device (LAN QR Sync)...',
          click: () => {
            focusMain();
            options.emitCommand('toggle-shelf');
          },
        },
        {
          label: 'Repair WhatsApp / Active Service Cache',
          click: () => {
            focusMain();
            options.onRepairActiveServiceCache().catch(() => {});
          },
        },
        { type: 'separator' },
        {
          label: 'OneChatApp Documentation (GitHub)',
          click: () => {
            shell.openExternal(REPO_URL).catch(() => {});
          },
        },
        {
          label: 'Report an Issue...',
          click: () => {
            shell.openExternal(ISSUES_URL).catch(() => {});
          },
        },
        {
          label: 'Check for Updates...',
          click: () => {
            focusMain();
            options.onCheckForUpdates?.().catch(() => {});
          },
        },
        { type: 'separator' },
        {
          label: `About OneChatApp v${app.getVersion() || '1.0.0'}`,
          click: () => {
            focusMain();
            options.emitCommand('open-help');
          },
        },
      ],
    },
  ];

  return Menu.buildFromTemplate(template);
}
