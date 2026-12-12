import type { BrowserWindow, MenuItemConstructorOptions } from 'electron';
import { buildApplicationMenu } from '../app-menu';

const mockOpenExternal = jest.fn<Promise<void>, unknown[]>(() => Promise.resolve());
let capturedTemplate: MenuItemConstructorOptions[] = [];

jest.mock('electron', () => ({
  Menu: {
    buildFromTemplate: jest.fn((template: MenuItemConstructorOptions[]) => {
      capturedTemplate = template;
      return { items: template };
    }),
  },
  app: {
    getVersion: () => '1.0.0',
  },
  shell: {
    openExternal: (...args: unknown[]) => mockOpenExternal(...args),
  },
}));

describe('buildApplicationMenu', () => {
  beforeEach(() => {
    capturedTemplate = [];
    mockOpenExternal.mockClear();
  });

  it('uses Vietnamese labels when selected', () => {
    buildApplicationMenu({
      language: 'vi',
      getMainWindow: () => null,
      emitCommand: jest.fn(),
      onRepairActiveServiceCache: async () => {},
      onQuit: jest.fn(),
    });
    expect(capturedTemplate.map((item) => item.label)).toEqual([
      'Tệp', 'Chỉnh sửa', 'Hiển thị', 'Cửa sổ', 'Ngôn ngữ', 'Trợ giúp',
    ]);
    const languages = capturedTemplate.find((item) => item.id === 'language')?.submenu;
    expect(languages).toEqual([
      expect.objectContaining({ id: 'language-en', label: 'English', type: 'radio', checked: false }),
      expect.objectContaining({ id: 'language-vi', label: 'Tiếng Việt', type: 'radio', checked: true }),
    ]);
  });

  it('builds a complete application menu with a populated Help submenu', async () => {
    const emitCommand = jest.fn();
    const onRepairActiveServiceCache = jest.fn(() => Promise.resolve());
    const onCheckForUpdates = jest.fn(() => Promise.resolve());
    const onQuit = jest.fn();
    const mockWin = {
      isDestroyed: () => false,
      isMinimized: () => true,
      restore: jest.fn(),
      show: jest.fn(),
      focus: jest.fn(),
    } as unknown as BrowserWindow;

    buildApplicationMenu({
      getMainWindow: () => mockWin,
      emitCommand,
      onRepairActiveServiceCache,
      onCheckForUpdates,
      onQuit,
    });

    const labels = capturedTemplate.map((item) => item.label);
    expect(labels).toEqual(['File', 'Edit', 'View', 'Window', 'Language', 'Help']);
    const languages = capturedTemplate.find((item) => item.id === 'language')?.submenu;
    expect(languages).toEqual([
      expect.objectContaining({ id: 'language-en', type: 'radio', checked: true }),
      expect.objectContaining({ id: 'language-vi', type: 'radio', checked: false }),
    ]);

    const helpMenu = capturedTemplate.find((item) => item.label === 'Help');
    const helpSubmenu = (helpMenu?.submenu ?? []) as MenuItemConstructorOptions[];
    const actionableHelp = helpSubmenu.filter((item) => typeof item.click === 'function');
    expect(actionableHelp.length).toBeGreaterThanOrEqual(6);

    // Trigger Help submenu items
    for (const item of actionableHelp) {
      item.click?.({} as never, undefined as never, {} as never);
    }

    expect(emitCommand).toHaveBeenCalledWith('open-help');
    expect(emitCommand).toHaveBeenCalledWith('toggle-shelf');
    expect(onRepairActiveServiceCache).toHaveBeenCalled();
    expect(onCheckForUpdates).toHaveBeenCalled();
    expect(mockOpenExternal).toHaveBeenCalledWith('https://github.com/tuantran89/oneappchat');
    expect(mockOpenExternal).toHaveBeenCalledWith(
      'https://github.com/tuantran89/oneappchat/issues',
    );
    expect(mockWin.restore).toHaveBeenCalled();
    expect(mockWin.focus).toHaveBeenCalled();

    // Trigger all remaining actionable items across Tệp, Chỉnh sửa, Hiển thị, and Cửa sổ
    const triggerMenuClicks = (menuLabel: string) => {
      const menu = capturedTemplate.find((item) => item.label === menuLabel);
      const submenu = (menu?.submenu ?? []) as MenuItemConstructorOptions[];
      for (const item of submenu) {
        if (typeof item.click === 'function') {
          item.click({} as never, undefined as never, {} as never);
        }
      }
    };

    triggerMenuClicks('File');
    triggerMenuClicks('Edit');
    triggerMenuClicks('View');
    triggerMenuClicks('Window');
    triggerMenuClicks('Language');

    expect(emitCommand).toHaveBeenCalledWith('add-service');
    expect(emitCommand).toHaveBeenCalledWith('open-settings');
    expect(emitCommand).toHaveBeenCalledWith('lock-app');
    expect(emitCommand).toHaveBeenCalledWith('find-in-page');
    expect(emitCommand).toHaveBeenCalledWith('quick-switcher');
    expect(emitCommand).toHaveBeenCalledWith('toggle-split-view');
    expect(emitCommand).toHaveBeenCalledWith('zoom-in');
    expect(emitCommand).toHaveBeenCalledWith('zoom-out');
    expect(emitCommand).toHaveBeenCalledWith('zoom-reset');
    expect(emitCommand).toHaveBeenCalledWith('reload-service');
    expect(emitCommand).toHaveBeenCalledWith('reset-active-session');
    expect(emitCommand).toHaveBeenCalledWith('toggle-dnd');
    expect(emitCommand).toHaveBeenCalledWith('toggle-notifications');
    expect(emitCommand).toHaveBeenCalledWith('toggle-snippets');
    expect(emitCommand).toHaveBeenCalledWith('set-language-en');
    expect(emitCommand).toHaveBeenCalledWith('set-language-vi');
    expect(onQuit).toHaveBeenCalledTimes(1);
  });
});
