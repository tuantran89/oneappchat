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
      label: 'Tệp',
      submenu: [
        {
          label: 'Thêm ứng dụng...',
          click: () => {
            focusMain();
            options.emitCommand('add-service');
          },
        },
        {
          label: 'Kệ tệp & Đồng bộ Android',
          accelerator: 'CmdOrCtrl+Shift+S',
          click: () => {
            focusMain();
            options.emitCommand('toggle-shelf');
          },
        },
        { type: 'separator' },
        {
          label: 'Cài đặt...',
          accelerator: 'CmdOrCtrl+,',
          click: () => {
            focusMain();
            options.emitCommand('open-settings');
          },
        },
        {
          label: 'Khóa OneChatApp',
          accelerator: 'CmdOrCtrl+Shift+L',
          click: () => {
            focusMain();
            options.emitCommand('lock-app');
          },
        },
        { type: 'separator' },
        {
          label: 'Thoát OneChatApp',
          accelerator: process.platform === 'darwin' ? 'Cmd+Q' : 'Alt+F4',
          click: () => options.onQuit(),
        },
      ],
    },
    {
      label: 'Chỉnh sửa',
      submenu: [
        { role: 'undo', label: 'Hoàn tác' },
        { role: 'redo', label: 'Làm lại' },
        { type: 'separator' },
        { role: 'cut', label: 'Cắt' },
        { role: 'copy', label: 'Sao chép' },
        { role: 'paste', label: 'Dán' },
        { role: 'selectAll', label: 'Chọn tất cả' },
        { type: 'separator' },
        {
          label: 'Tìm trong cuộc trò chuyện...',
          accelerator: 'CmdOrCtrl+F',
          click: () => {
            focusMain();
            options.emitCommand('find-in-page');
          },
        },
      ],
    },
    {
      label: 'Hiển thị',
      submenu: [
        {
          label: 'Chuyển nhanh ứng dụng...',
          accelerator: 'CmdOrCtrl+K',
          click: () => {
            focusMain();
            options.emitCommand('quick-switcher');
          },
        },
        {
          label: 'Bật/tắt chia đôi khung chat',
          accelerator: 'CmdOrCtrl+\\',
          click: () => {
            focusMain();
            options.emitCommand('toggle-split-view');
          },
        },
        { type: 'separator' },
        {
          label: 'Phóng to',
          accelerator: 'CmdOrCtrl+=',
          click: () => {
            focusMain();
            options.emitCommand('zoom-in');
          },
        },
        {
          label: 'Thu nhỏ',
          accelerator: 'CmdOrCtrl+-',
          click: () => {
            focusMain();
            options.emitCommand('zoom-out');
          },
        },
        {
          label: 'Kích thước gốc (100%)',
          accelerator: 'CmdOrCtrl+0',
          click: () => {
            focusMain();
            options.emitCommand('zoom-reset');
          },
        },
        { type: 'separator' },
        {
          label: 'Tải lại ứng dụng đang mở',
          accelerator: 'CmdOrCtrl+R',
          click: () => {
            focusMain();
            options.emitCommand('reload-service');
          },
        },
        {
          label: 'Sửa lỗi bộ nhớ đệm ứng dụng',
          click: () => {
            focusMain();
            options.onRepairActiveServiceCache().catch(() => {});
          },
        },
        {
          label: 'Đặt lại phiên đăng nhập (Đăng xuất)',
          click: () => {
            focusMain();
            options.emitCommand('reset-active-session');
          },
        },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Toàn màn hình' },
      ],
    },
    {
      label: 'Cửa sổ',
      submenu: [
        { role: 'minimize', label: 'Thu nhỏ xuống thanh tác vụ' },
        {
          label: 'Không làm phiền',
          accelerator: 'CmdOrCtrl+Shift+M',
          click: () => {
            focusMain();
            options.emitCommand('toggle-dnd');
          },
        },
        {
          label: 'Lịch sử thông báo',
          accelerator: 'CmdOrCtrl+Shift+N',
          click: () => {
            focusMain();
            options.emitCommand('toggle-notifications');
          },
        },
        {
          label: 'Mẫu câu trả lời nhanh',
          accelerator: 'CmdOrCtrl+Shift+P',
          click: () => {
            focusMain();
            options.emitCommand('toggle-snippets');
          },
        },
        { type: 'separator' },
        { role: 'close', label: 'Đóng cửa sổ' },
      ],
    },
    {
      label: 'Trợ giúp',
      submenu: [
        {
          label: 'Phím tắt & Hướng dẫn nhanh',
          accelerator: 'F1',
          click: () => {
            focusMain();
            options.emitCommand('open-help');
          },
        },
        {
          label: 'Ghép nối thiết bị Android (Đồng bộ QR LAN)...',
          click: () => {
            focusMain();
            options.emitCommand('toggle-shelf');
          },
        },
        {
          label: 'Sửa lỗi WhatsApp / Bộ nhớ đệm ứng dụng',
          click: () => {
            focusMain();
            options.onRepairActiveServiceCache().catch(() => {});
          },
        },
        { type: 'separator' },
        {
          label: 'Tài liệu OneChatApp (GitHub)',
          click: () => {
            shell.openExternal(REPO_URL).catch(() => {});
          },
        },
        {
          label: 'Báo lỗi / Góp ý...',
          click: () => {
            shell.openExternal(ISSUES_URL).catch(() => {});
          },
        },
        {
          label: 'Kiểm tra cập nhật...',
          click: () => {
            focusMain();
            options.onCheckForUpdates?.().catch(() => {});
          },
        },
        { type: 'separator' },
        {
          label: `Giới thiệu OneChatApp v${app.getVersion() || '1.0.0'}`,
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
