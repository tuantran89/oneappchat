import { BrowserWindow, Menu, MenuItemConstructorOptions, app, shell } from 'electron';
import type { ShortcutCommand } from '@onechat/shared';

/** Dependencies required to build the native OneChatApp desktop application menu. */
export interface AppMenuOptions {
  language?: 'en' | 'vi';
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
  const t = (en: string, vi: string): string => (options.language === 'vi' ? vi : en);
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
      label: t('File', 'Tệp'),
      submenu: [
        {
          label: t('Add app...', 'Thêm ứng dụng...'),
          click: () => {
            focusMain();
            options.emitCommand('add-service');
          },
        },
        {
          label: t('Shared shelf & Android sync', 'Kệ tệp & Đồng bộ Android'),
          accelerator: 'CmdOrCtrl+Shift+S',
          click: () => {
            focusMain();
            options.emitCommand('toggle-shelf');
          },
        },
        { type: 'separator' },
        {
          label: t('Settings...', 'Cài đặt...'),
          accelerator: 'CmdOrCtrl+,',
          click: () => {
            focusMain();
            options.emitCommand('open-settings');
          },
        },
        {
          label: t('Lock OneChatApp', 'Khóa OneChatApp'),
          accelerator: 'CmdOrCtrl+Shift+L',
          click: () => {
            focusMain();
            options.emitCommand('lock-app');
          },
        },
        { type: 'separator' },
        {
          label: t('Quit OneChatApp', 'Thoát OneChatApp'),
          accelerator: process.platform === 'darwin' ? 'Cmd+Q' : 'Alt+F4',
          click: () => options.onQuit(),
        },
      ],
    },
    {
      label: t('Edit', 'Chỉnh sửa'),
      submenu: [
        { role: 'undo', label: t('Undo', 'Hoàn tác') },
        { role: 'redo', label: t('Redo', 'Làm lại') },
        { type: 'separator' },
        { role: 'cut', label: t('Cut', 'Cắt') },
        { role: 'copy', label: t('Copy', 'Sao chép') },
        { role: 'paste', label: t('Paste', 'Dán') },
        { role: 'selectAll', label: t('Select all', 'Chọn tất cả') },
        { type: 'separator' },
        {
          label: t('Find in conversation...', 'Tìm trong cuộc trò chuyện...'),
          accelerator: 'CmdOrCtrl+F',
          click: () => {
            focusMain();
            options.emitCommand('find-in-page');
          },
        },
      ],
    },
    {
      label: t('View', 'Hiển thị'),
      submenu: [
        {
          label: t('Quick switch app...', 'Chuyển nhanh ứng dụng...'),
          accelerator: 'CmdOrCtrl+K',
          click: () => {
            focusMain();
            options.emitCommand('quick-switcher');
          },
        },
        {
          label: t('Toggle split view', 'Bật/tắt chia đôi khung chat'),
          accelerator: 'CmdOrCtrl+\\',
          click: () => {
            focusMain();
            options.emitCommand('toggle-split-view');
          },
        },
        { type: 'separator' },
        {
          label: t('Zoom in', 'Phóng to'),
          accelerator: 'CmdOrCtrl+=',
          click: () => {
            focusMain();
            options.emitCommand('zoom-in');
          },
        },
        {
          label: t('Zoom out', 'Thu nhỏ'),
          accelerator: 'CmdOrCtrl+-',
          click: () => {
            focusMain();
            options.emitCommand('zoom-out');
          },
        },
        {
          label: t('Actual size (100%)', 'Kích thước gốc (100%)'),
          accelerator: 'CmdOrCtrl+0',
          click: () => {
            focusMain();
            options.emitCommand('zoom-reset');
          },
        },
        { type: 'separator' },
        {
          label: t('Reload active app', 'Tải lại ứng dụng đang mở'),
          accelerator: 'CmdOrCtrl+R',
          click: () => {
            focusMain();
            options.emitCommand('reload-service');
          },
        },
        {
          label: t('Repair app cache', 'Sửa lỗi bộ nhớ đệm ứng dụng'),
          click: () => {
            focusMain();
            options.onRepairActiveServiceCache().catch(() => {});
          },
        },
        {
          label: t('Reset session (sign out)', 'Đặt lại phiên đăng nhập (Đăng xuất)'),
          click: () => {
            focusMain();
            options.emitCommand('reset-active-session');
          },
        },
        { type: 'separator' },
        { role: 'togglefullscreen', label: t('Full screen', 'Toàn màn hình') },
      ],
    },
    {
      label: t('Window', 'Cửa sổ'),
      submenu: [
        { role: 'minimize', label: t('Minimize', 'Thu nhỏ xuống thanh tác vụ') },
        {
          label: t('Do not disturb', 'Không làm phiền'),
          accelerator: 'CmdOrCtrl+Shift+M',
          click: () => {
            focusMain();
            options.emitCommand('toggle-dnd');
          },
        },
        {
          label: t('Notification history', 'Lịch sử thông báo'),
          accelerator: 'CmdOrCtrl+Shift+N',
          click: () => {
            focusMain();
            options.emitCommand('toggle-notifications');
          },
        },
        {
          label: t('Quick replies', 'Mẫu câu trả lời nhanh'),
          accelerator: 'CmdOrCtrl+Shift+P',
          click: () => {
            focusMain();
            options.emitCommand('toggle-snippets');
          },
        },
        {
          label: t('Search messages', 'Tìm tin nhắn'),
          accelerator: 'CmdOrCtrl+Shift+F',
          click: () => {
            focusMain();
            options.emitCommand('search-messages');
          },
        },
        { type: 'separator' },
        { role: 'close', label: t('Close window', 'Đóng cửa sổ') },
      ],
    },
    {
      id: 'language',
      label: t('Language', 'Ngôn ngữ'),
      submenu: [
        {
          id: 'language-en',
          label: 'English',
          type: 'radio',
          checked: options.language !== 'vi',
          click: () => {
            focusMain();
            options.emitCommand('set-language-en');
          },
        },
        {
          id: 'language-vi',
          label: 'Tiếng Việt',
          type: 'radio',
          checked: options.language === 'vi',
          click: () => {
            focusMain();
            options.emitCommand('set-language-vi');
          },
        },
      ],
    },
    {
      label: t('Help', 'Trợ giúp'),
      submenu: [
        {
          label: t('Shortcuts & quick guide', 'Phím tắt & Hướng dẫn nhanh'),
          accelerator: 'F1',
          click: () => {
            focusMain();
            options.emitCommand('open-help');
          },
        },
        {
          label: t(
            'Pair Android device (LAN QR sync)...',
            'Ghép nối thiết bị Android (Đồng bộ QR LAN)...',
          ),
          click: () => {
            focusMain();
            options.emitCommand('toggle-shelf');
          },
        },
        {
          label: t('Repair WhatsApp / app cache', 'Sửa lỗi WhatsApp / Bộ nhớ đệm ứng dụng'),
          click: () => {
            focusMain();
            options.onRepairActiveServiceCache().catch(() => {});
          },
        },
        { type: 'separator' },
        {
          label: t('OneChatApp documentation (GitHub)', 'Tài liệu OneChatApp (GitHub)'),
          click: () => {
            shell.openExternal(REPO_URL).catch(() => {});
          },
        },
        {
          label: t('Report an issue / feedback...', 'Báo lỗi / Góp ý...'),
          click: () => {
            shell.openExternal(ISSUES_URL).catch(() => {});
          },
        },
        {
          label: t('Check for updates...', 'Kiểm tra cập nhật...'),
          click: () => {
            focusMain();
            options.onCheckForUpdates?.().catch(() => {});
          },
        },
        { type: 'separator' },
        {
          label: `${t('About', 'Giới thiệu')} OneChatApp v${app.getVersion() || '1.0.0'}`,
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
