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
    expect(labels).toEqual(['File', 'Edit', 'View', 'Window', 'Help']);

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

    // Trigger File -> Add Chat Service & Quit
    const fileSubmenu = (capturedTemplate[0]?.submenu ?? []) as MenuItemConstructorOptions[];
    fileSubmenu[0]?.click?.({} as never, undefined as never, {} as never);
    expect(emitCommand).toHaveBeenCalledWith('add-service');

    const quitItem = fileSubmenu.find((item) => item.label === 'Quit OneChatApp');
    quitItem?.click?.({} as never, undefined as never, {} as never);
    expect(onQuit).toHaveBeenCalledTimes(1);
  });
});
