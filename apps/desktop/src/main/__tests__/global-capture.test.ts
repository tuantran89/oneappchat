import fs from 'fs';
import os from 'os';
import path from 'path';
import type { WebContents } from 'electron';
import { ClipboardBridge } from '../clipboard-bridge';
import {
  DEFAULT_GLOBAL_CAPTURE_HOTKEY,
  GlobalCaptureManager,
  GlobalShortcutAdapter,
} from '../global-capture';

const mockExecFileSync = jest.fn();
jest.mock('child_process', () => ({
  execFileSync: (...args: unknown[]) => mockExecFileSync(...args),
}));

const mockClipboardWrite = jest.fn<Promise<void>, [unknown[]]>(() => Promise.resolve());
const mockClipboardRead = jest.fn();
const mockClipboardReadText = jest.fn();
const mockCreateFromPath = jest.fn();
const mockCreateFromDataURL = jest.fn();
const mockCreateFromBuffer = jest.fn();
const mockCreateEmpty = jest.fn();

jest.mock('electron', () => ({
  ClipboardItem: jest
    .fn()
    .mockImplementation((items: Record<string, Blob>) => ({
      items,
      types: Object.keys(items),
      getType: async (type: string) => items[type],
    })),
  clipboard: {
    write: (items: unknown[]) => mockClipboardWrite(items),
    read: () => mockClipboardRead(),
    readText: () => mockClipboardReadText(),
  },
  nativeImage: {
    createFromPath: (...args: unknown[]) => mockCreateFromPath(...args),
    createFromDataURL: (...args: unknown[]) => mockCreateFromDataURL(...args),
    createFromBuffer: (...args: unknown[]) => mockCreateFromBuffer(...args),
    createEmpty: () => mockCreateEmpty(),
  },
  globalShortcut: {
    register: jest.fn(() => true),
    unregister: jest.fn(),
  },
}));

function createMockNativeImage(empty = false) {
  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return {
    isEmpty: () => empty,
    toPNG: () => pngBytes,
    toDataURL: () => 'data:image/png;base64,iVBORw0KGgo=',
    resize: () => ({
      isEmpty: () => empty,
      toDataURL: () => 'data:image/png;base64,iVBORw0KGgo=',
    }),
  };
}

function createMockClipboardItems(hasImage = true) {
  if (!hasImage) {
    return [];
  }
  const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const blob = new Blob([pngBytes], { type: 'image/png' });
  return [{ types: ['image/png'], getType: async () => blob }];
}

describe('GlobalCaptureManager and ClipboardBridge multi-chat broadcast', () => {
  let tmpDir: string;

  beforeEach(() => {
    jest.clearAllMocks();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onechat-capture-test-'));
    mockCreateFromPath.mockReturnValue(createMockNativeImage(false));
    mockCreateFromDataURL.mockReturnValue(createMockNativeImage(false));
    mockCreateFromBuffer.mockReturnValue(createMockNativeImage(false));
    mockCreateEmpty.mockReturnValue(createMockNativeImage(true));
    mockClipboardRead.mockResolvedValue(createMockClipboardItems(true));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('captures clipboard PNG media onto the Shared Shelf without EVER calling clipboard.readText()', async () => {
    const onChange = jest.fn();
    const bridge = new ClipboardBridge(tmpDir, onChange);

    const item = await bridge.captureClipboardMedia();
    expect(item).not.toBeNull();
    expect(item?.kind).toBe('photo');
    expect(item?.mimeType).toBe('image/png');
    expect(item?.sourceName).toBe('Global Capture');
    expect(fs.existsSync(item!.filePath)).toBe(true);
    expect(mockClipboardReadText).not.toHaveBeenCalled();
    expect(onChange).toHaveBeenCalledTimes(1);

    // Empty clipboard image returns null without reading text
    mockClipboardRead.mockResolvedValueOnce(createMockClipboardItems(false));
    expect(await bridge.captureClipboardMedia()).toBeNull();
    expect(mockClipboardReadText).not.toHaveBeenCalled();
  });

  it('broadcasts a shelf item once to clipboard and pastes to all active target WebContents', async () => {
    const bridge = new ClipboardBridge(tmpDir);
    const staged = (await bridge.captureClipboardMedia())!;

    const wcA = {
      focus: jest.fn(),
      paste: jest.fn(),
      isDestroyed: () => false,
    } as unknown as WebContents;
    const wcB = {
      focus: jest.fn(),
      paste: jest.fn(),
      isDestroyed: () => false,
    } as unknown as WebContents;
    const wcDestroyed = {
      focus: jest.fn(),
      paste: jest.fn(),
      isDestroyed: () => true,
    } as unknown as WebContents;

    const wcMap: Record<string, WebContents | null> = {
      'svc-a': wcA,
      'svc-b': wcB,
      'svc-dead': wcDestroyed,
      'svc-hibernated': null,
    };

    jest.clearAllMocks();
    const result = bridge.broadcastItemToServices(
      staged.id,
      ['svc-a', 'svc-b', 'svc-a', 'svc-dead', 'svc-hibernated'],
      (id) => wcMap[id] ?? null,
      'win32',
    );

    expect(result.ok).toBe(true);
    expect(result.deliveredServiceIds).toEqual(['svc-a', 'svc-b']);
    expect(result.failedServiceIds).toEqual(['svc-dead', 'svc-hibernated']);
    // Clipboard written only ONCE for the whole multi-service broadcast
    expect(mockExecFileSync).toHaveBeenCalledTimes(1);
    expect(wcA.focus).toHaveBeenCalledTimes(1);
    expect(wcA.paste).toHaveBeenCalledTimes(1);
    expect(wcB.focus).toHaveBeenCalledTimes(1);
    expect(wcB.paste).toHaveBeenCalledTimes(1);
    expect(wcDestroyed.paste).not.toHaveBeenCalled();

    // Edge cases: empty service list, missing item, all targets unavailable
    expect(bridge.broadcastItemToServices(staged.id, [], () => null).ok).toBe(false);
    expect(bridge.broadcastItemToServices('missing-id', ['svc-a'], () => wcA)).toEqual({
      ok: false,
      deliveredServiceIds: [],
      failedServiceIds: ['svc-a'],
      error: 'Shelf item not found or file is missing.',
    });
    expect(bridge.broadcastItemToServices(staged.id, ['svc-hibernated'], () => null)).toEqual({
      ok: false,
      deliveredServiceIds: [],
      failedServiceIds: ['svc-hibernated'],
      error: 'None of the selected services are currently active or loaded.',
    });
  });

  it('syncs global shortcut registration, invokes capture + window restore, and handles conflicts safely', async () => {
    const bridge = new ClipboardBridge(tmpDir);
    const onCaptured = jest.fn();
    const restoreWindow = jest.fn();
    const registeredCallbacks = new Map<string, () => void>();

    const shortcutApi: GlobalShortcutAdapter = {
      register: jest.fn((accelerator: string, cb: () => void) => {
        if (accelerator === 'CONFLICT') {
          return false;
        }
        if (accelerator === 'INVALID_THROW') {
          throw new Error('Invalid accelerator');
        }
        registeredCallbacks.set(accelerator, cb);
        return true;
      }),
      unregister: jest.fn((accelerator: string) => {
        registeredCallbacks.delete(accelerator);
      }),
    };

    const manager = new GlobalCaptureManager({
      clipboardBridge: bridge,
      onCaptured,
      restoreWindow,
      shortcutApi,
    });

    // Disabled by default
    expect(manager.syncWithSettings({ globalCaptureEnabled: false })).toBe(false);
    expect(manager.getActiveHotkey()).toBeNull();

    // Enable with default hotkey
    expect(manager.syncWithSettings({ globalCaptureEnabled: true })).toBe(true);
    expect(manager.getActiveHotkey()).toBe(DEFAULT_GLOBAL_CAPTURE_HOTKEY);
    expect(shortcutApi.register).toHaveBeenCalledWith(
      DEFAULT_GLOBAL_CAPTURE_HOTKEY,
      expect.any(Function),
    );

    // Fire registered OS hotkey -> captures clipboard image, restores window, emits event
    registeredCallbacks.get(DEFAULT_GLOBAL_CAPTURE_HOTKEY)?.();
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
    expect(restoreWindow).toHaveBeenCalledTimes(1);
    expect(onCaptured).toHaveBeenCalledTimes(1);

    // Empty clipboard -> does not restore window or fire onCaptured
    mockClipboardRead.mockResolvedValueOnce(createMockClipboardItems(false));
    expect(await manager.triggerCapture()).toBeNull();
    expect(restoreWindow).toHaveBeenCalledTimes(1);

    // Switching hotkey unregisters the previous one first
    expect(
      manager.syncWithSettings({
        globalCaptureEnabled: true,
        globalCaptureHotkey: 'CommandOrControl+Alt+M',
      }),
    ).toBe(true);
    expect(shortcutApi.unregister).toHaveBeenCalledWith(DEFAULT_GLOBAL_CAPTURE_HOTKEY);
    expect(manager.getActiveHotkey()).toBe('CommandOrControl+Alt+M');

    // OS conflict, thrown invalid accelerator, and blank hotkey fail safely
    expect(
      manager.syncWithSettings({ globalCaptureEnabled: true, globalCaptureHotkey: 'CONFLICT' }),
    ).toBe(false);
    expect(manager.getActiveHotkey()).toBeNull();

    expect(
      manager.syncWithSettings({
        globalCaptureEnabled: true,
        globalCaptureHotkey: 'INVALID_THROW',
      }),
    ).toBe(false);
    expect(manager.getActiveHotkey()).toBeNull();

    expect(
      manager.syncWithSettings({ globalCaptureEnabled: true, globalCaptureHotkey: '   ' }),
    ).toBe(false);

    // Re-register then dispose
    expect(
      manager.syncWithSettings({
        globalCaptureEnabled: true,
        globalCaptureHotkey: 'CommandOrControl+Shift+B',
      }),
    ).toBe(true);
    manager.dispose();
    expect(shortcutApi.unregister).toHaveBeenCalledWith('CommandOrControl+Shift+B');
    expect(manager.getActiveHotkey()).toBeNull();
  });
});
