import fs from 'fs';
import os from 'os';
import path from 'path';
import type { WebContents } from 'electron';
import {
  ClipboardBridge,
  MAX_SHELF_ITEMS,
  MAX_STAGED_AGE_MS,
  buildLinuxUriListBuffer,
  buildMacFilenamesPlist,
  buildWindowsCfHdropBuffer,
  guessMimeType,
  isImageExtension,
  writeFileToOsClipboard,
} from '../clipboard-bridge';

const mockExecFileSync = jest.fn();
jest.mock('child_process', () => ({
  execFileSync: (...args: unknown[]) => mockExecFileSync(...args),
}));

const mockClipboardWrite = jest.fn<Promise<void>, [unknown[]]>(() => Promise.resolve());
const mockClipboardRead = jest.fn();
const mockCreateFromPath = jest.fn();
const mockCreateFromDataURL = jest.fn();
const mockCreateFromBuffer = jest.fn();
const mockCreateEmpty = jest.fn();

interface MockClipboardItemLike {
  items: Record<string, Blob>;
  types: string[];
  getType: (type: string) => Promise<Blob>;
}

function createMockClipboardItem(items: Record<string, Blob>): MockClipboardItemLike {
  return {
    items,
    types: Object.keys(items),
    getType: async (type: string) => items[type],
  };
}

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
  },
  nativeImage: {
    createFromPath: (...args: unknown[]) => mockCreateFromPath(...args),
    createFromDataURL: (...args: unknown[]) => mockCreateFromDataURL(...args),
    createFromBuffer: (...args: unknown[]) => mockCreateFromBuffer(...args),
    createEmpty: () => mockCreateEmpty(),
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
  return [createMockClipboardItem({ 'image/png': new Blob([pngBytes], { type: 'image/png' }) })];
}

describe('clipboard-bridge module', () => {
  let tmpDir: string;
  let downloadsDir: string;

  beforeEach(() => {
    jest.clearAllMocks();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onechat-shelf-test-'));
    downloadsDir = path.join(tmpDir, 'user-downloads');
    fs.mkdirSync(downloadsDir, { recursive: true });
    mockCreateFromPath.mockReturnValue(createMockNativeImage(false));
    mockCreateFromDataURL.mockReturnValue(createMockNativeImage(false));
    mockCreateFromBuffer.mockReturnValue(createMockNativeImage(false));
    mockCreateEmpty.mockReturnValue(createMockNativeImage(true));
    mockClipboardRead.mockResolvedValue(createMockClipboardItems(true));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('builds exact Windows CF_HDROP buffer with 20-byte DROPFILES header and UTF-16LE paths', () => {
    const fileA = path.join(downloadsDir, 'invoice.pdf');
    const fileB = path.join(downloadsDir, 'photo.png');
    const buf = buildWindowsCfHdropBuffer([fileA, fileB]);

    expect(buf.readUInt32LE(0)).toBe(20);
    expect(buf.readInt32LE(4)).toBe(0);
    expect(buf.readInt32LE(8)).toBe(0);
    expect(buf.readUInt32LE(12)).toBe(0);
    expect(buf.readUInt32LE(16)).toBe(1);

    const body = buf.subarray(20).toString('utf16le');
    expect(body).toBe(`${path.resolve(fileA)}\0${path.resolve(fileB)}\0\0`);
    expect(buf.subarray(buf.length - 4).equals(Buffer.from([0, 0, 0, 0]))).toBe(true);

    expect(() => buildWindowsCfHdropBuffer([])).toThrow();
  });

  it('builds macOS NSFilenamesPboardType plist and Linux text/uri-list buffers', () => {
    const specialPath = path.join(downloadsDir, 'A & B <test>.pdf');
    const macBuf = buildMacFilenamesPlist([specialPath]);
    const macText = macBuf.toString('utf8');
    expect(macText).toContain('<plist version="1.0">');
    expect(macText).toContain('&amp;');
    expect(macText).toContain('&lt;test&gt;');
    expect(() => buildMacFilenamesPlist([])).toThrow();

    const linuxBuf = buildLinuxUriListBuffer([specialPath]);
    const linuxText = linuxBuf.toString('utf8');
    expect(linuxText.startsWith('file://')).toBe(true);
    expect(linuxText.endsWith('\r\n')).toBe(true);
    expect(() => buildLinuxUriListBuffer([])).toThrow();
  });

  it('writes BOTH NativeImage and platform buffer for images, and ONLY file buffer for non-images', () => {
    const imgPath = path.join(downloadsDir, 'shot.png');
    const pdfPath = path.join(downloadsDir, 'report.pdf');
    fs.writeFileSync(imgPath, Buffer.from([1, 2, 3]));
    fs.writeFileSync(pdfPath, Buffer.from('PDF'));

    expect(isImageExtension(imgPath)).toBe(true);
    expect(isImageExtension(pdfPath)).toBe(false);
    expect(guessMimeType(imgPath)).toBe('image/png');
    expect(guessMimeType(pdfPath)).toBe('application/pdf');
    expect(guessMimeType('unknown.xyz')).toBe('application/octet-stream');

    writeFileToOsClipboard(imgPath, 'win32');
    expect(mockExecFileSync).toHaveBeenCalledWith(
      'powershell.exe',
      expect.arrayContaining(['-STA']),
      expect.objectContaining({
        env: expect.objectContaining({
          ONECHAT_CLIPBOARD_FILE: imgPath,
          ONECHAT_CLIPBOARD_IMAGE: '1',
        }),
      }),
    );

    jest.clearAllMocks();
    writeFileToOsClipboard(pdfPath, 'win32');
    expect(mockClipboardWrite).not.toHaveBeenCalled();
    expect(mockExecFileSync).toHaveBeenCalledWith(
      'powershell.exe',
      expect.arrayContaining(['-STA']),
      expect.objectContaining({
        env: expect.objectContaining({
          ONECHAT_CLIPBOARD_FILE: pdfPath,
          ONECHAT_CLIPBOARD_IMAGE: '0',
        }),
      }),
    );

    jest.clearAllMocks();
    writeFileToOsClipboard(imgPath, 'darwin');
    expect(mockClipboardWrite).toHaveBeenCalledTimes(1);
    const darwinImgItem = (mockClipboardWrite.mock.calls[0][0] as MockClipboardItemLike[])[0];
    expect(darwinImgItem.types).toContain('image/png');
    expect(darwinImgItem.types).toContain(
      'electron application/osclipboard;format="NSFilenamesPboardType"',
    );

    jest.clearAllMocks();
    writeFileToOsClipboard(pdfPath, 'darwin');
    expect(mockClipboardWrite).toHaveBeenCalledTimes(1);
    const darwinPdfItem = (mockClipboardWrite.mock.calls[0][0] as MockClipboardItemLike[])[0];
    expect(darwinPdfItem.types).not.toContain('image/png');
    expect(darwinPdfItem.types).toContain(
      'electron application/osclipboard;format="NSFilenamesPboardType"',
    );

    jest.clearAllMocks();
    writeFileToOsClipboard(pdfPath, 'linux');
    expect(mockClipboardWrite).toHaveBeenCalledTimes(1);
    const linuxPdfItem = (mockClipboardWrite.mock.calls[0][0] as MockClipboardItemLike[])[0];
    expect(linuxPdfItem.types).toContain('text/uri-list');

    expect(() => writeFileToOsClipboard(path.join(downloadsDir, 'nope.pdf'), 'win32')).toThrow();
  });

  it('transcodes .webp images to a temporary PNG bitmap on Windows while keeping the original file in CF_HDROP', () => {
    const webpPath = path.join(downloadsDir, 'sticker.webp');
    fs.writeFileSync(webpPath, Buffer.from([1, 2, 3]));
    let seenBitmapPath = '';
    mockExecFileSync.mockImplementationOnce(
      (_cmd: string, _args: string[], opts: { env: Record<string, string> }) => {
        seenBitmapPath = opts.env.ONECHAT_CLIPBOARD_IMAGE_FILE;
        expect(opts.env.ONECHAT_CLIPBOARD_FILE).toBe(webpPath);
        expect(opts.env.ONECHAT_CLIPBOARD_IMAGE).toBe('1');
        expect(seenBitmapPath.endsWith('.png')).toBe(true);
        expect(fs.existsSync(seenBitmapPath)).toBe(true);
      },
    );

    writeFileToOsClipboard(webpPath, 'win32');
    expect(mockExecFileSync).toHaveBeenCalledTimes(1);
    expect(fs.existsSync(seenBitmapPath)).toBe(false);

    // Fallback when nativeImage cannot decode WebP: still sends CF_HDROP without crashing
    mockExecFileSync.mockClear();
    mockCreateFromPath.mockReturnValueOnce(createMockNativeImage(true));
    writeFileToOsClipboard(webpPath, 'win32');
    expect(mockExecFileSync).toHaveBeenCalledTimes(1);
  });

  it('copies image from view asynchronously, waits for copyImageAt, pins PNG to shelf, and focuses + pastes in split pane', async () => {
    const onChange = jest.fn();
    const bridge = new ClipboardBridge(tmpDir, onChange);
    expect(bridge.getStagedDir()).toContain('shared-shelf');

    // Simulate Chromium async copyImageAt: clipboard starts empty, then populates on poll #2
    mockClipboardRead
      .mockResolvedValueOnce(createMockClipboardItems(false))
      .mockResolvedValueOnce(createMockClipboardItems(false))
      .mockResolvedValue(createMockClipboardItems(true));

    const sourceWc = {
      copyImageAt: jest.fn(),
      isDestroyed: () => false,
    } as unknown as WebContents;

    const targetWc = {
      focus: jest.fn(),
      paste: jest.fn(),
      executeJavaScript: jest.fn(async () => true),
      isDestroyed: () => false,
    } as unknown as WebContents;

    const result = await bridge.copyImageFromView(sourceWc, 120, 240, {
      pinToShelf: true,
      forwardToWc: targetWc,
      sourceServiceId: 'svc-zalo',
      sourceName: 'Zalo',
    });

    expect(sourceWc.copyImageAt).toHaveBeenCalledWith(120, 240);
    expect(targetWc.focus).toHaveBeenCalledTimes(1);
    expect(targetWc.executeJavaScript).toHaveBeenCalledTimes(1);
    expect(targetWc.paste).toHaveBeenCalledTimes(1);
    expect(result.ok).toBe(true);
    expect(result.item).toBeDefined();
    expect(result.item?.kind).toBe('photo');
    expect(result.item?.thumbnailDataUrl).toMatch(/^data:image\//);
    expect(fs.existsSync(result.item!.filePath)).toBe(true);
    expect(onChange).toHaveBeenCalled();

    // Re-instantiating loads persisted manifest cleanly
    const reloadedBridge = new ClipboardBridge(tmpDir);
    expect(reloadedBridge.list()).toHaveLength(1);

    // When clipboard image stays empty, copyImageFromView resolves ok: false cleanly
    mockClipboardRead.mockResolvedValue(createMockClipboardItems(false));
    const emptyResult = await bridge.copyImageFromView(sourceWc, 10, 10, { pinToShelf: true });
    expect(emptyResult.ok).toBe(false);
    expect(emptyResult.item).toBeUndefined();
  });

  it('handles CRUD, edge cases, native drag, and NEVER deletes user Downloads files', async () => {
    const bridge = new ClipboardBridge(tmpDir);
    const userDownload = path.join(downloadsDir, 'contract.xlsx');
    const userPhoto = path.join(downloadsDir, 'pic.jpg');
    fs.writeFileSync(userDownload, 'spreadsheet-bytes');
    fs.writeFileSync(userPhoto, 'jpg-bytes');

    expect(() => bridge.addFile(path.join(downloadsDir, 'missing.bin'))).toThrow();

    const added = bridge.addLocalFiles(
      [userDownload, userPhoto, path.join(downloadsDir, 'missing.txt')],
      { sourceServiceId: 'svc-slack', sourceName: 'Slack' },
    );
    expect(added).toHaveLength(2);
    const [dlItem, photoItem] = added;
    expect(dlItem.kind).toBe('file');
    expect(photoItem.kind).toBe('photo');

    const sourceWc = { copyImageAt: jest.fn(), isDestroyed: () => false } as unknown as WebContents;
    const pinned = (await bridge.copyImageFromView(sourceWc, 10, 20, { pinToShelf: true })).item!;
    expect(fs.existsSync(pinned.filePath)).toBe(true);

    // Paste item to live & destroyed webContents
    const targetWc = {
      focus: jest.fn(),
      paste: jest.fn(),
      isDestroyed: () => false,
    } as unknown as WebContents;
    const destroyedWc = {
      focus: jest.fn(),
      paste: jest.fn(),
      isDestroyed: () => true,
    } as unknown as WebContents;
    expect(bridge.pasteItemToWebContents(dlItem.id, targetWc, 'win32')).toBe(true);
    expect(bridge.pasteItemToWebContents(dlItem.id, destroyedWc, 'win32')).toBe(false);
    expect(bridge.pasteItemToWebContents('non-existent', targetWc, 'win32')).toBe(false);
    expect(bridge.copyItemToClipboard('non-existent', 'win32')).toBe(false);

    // Native drag for non-image, image with empty icon fallback, and unknown id
    const senderWc = { startDrag: jest.fn(), isDestroyed: () => false } as unknown as WebContents;
    expect(bridge.startNativeDrag(senderWc, dlItem.id)).toBe(true);
    mockCreateFromPath.mockReturnValueOnce(createMockNativeImage(true));
    expect(bridge.startNativeDrag(senderWc, photoItem.id)).toBe(true);
    expect(bridge.startNativeDrag(senderWc, 'unknown-id')).toBe(false);

    // Remove user download item -> file on disk MUST survive!
    expect(bridge.removeItem(dlItem.id)).toBe(true);
    expect(bridge.removeItem('does-not-exist')).toBe(false);
    expect(fs.existsSync(userDownload)).toBe(true);

    // Remove staged photo -> staged file MUST be cleaned up!
    expect(bridge.removeItem(pinned.id)).toBe(true);
    expect(fs.existsSync(pinned.filePath)).toBe(false);

    // Clear with both user file & staged file
    bridge.addFile(userDownload);
    const pinned2 = (await bridge.copyImageFromView(sourceWc, 1, 1, { pinToShelf: true })).item!;
    bridge.clear();
    expect(bridge.list()).toHaveLength(0);
    expect(fs.existsSync(userDownload)).toBe(true);
    expect(fs.existsSync(pinned2.filePath)).toBe(false);
  });

  it('auto-prunes missing files, staged files older than 7 days, and enforces 50-item cap', async () => {
    const bridge = new ClipboardBridge(tmpDir);
    const sourceWc = { copyImageAt: jest.fn(), isDestroyed: () => false } as unknown as WebContents;

    // Add 55 local files to exceed MAX_SHELF_ITEMS
    for (let i = 0; i < MAX_SHELF_ITEMS + 5; i += 1) {
      const f = path.join(downloadsDir, `file-${i}.txt`);
      fs.writeFileSync(f, `data-${i}`);
      bridge.addFile(f);
    }
    expect(bridge.list()).toHaveLength(MAX_SHELF_ITEMS);

    // Delete one tracked file from disk -> prune removes it
    const firstFile = bridge.list()[0].filePath;
    fs.unlinkSync(firstFile);
    bridge.prune();
    expect(bridge.list().some((i) => i.filePath === firstFile)).toBe(false);

    // Pin a staged photo, then prune with future clock (+8 days)
    const staged = (await bridge.copyImageFromView(sourceWc, 5, 5, { pinToShelf: true })).item!;
    expect(fs.existsSync(staged.filePath)).toBe(true);

    bridge.prune(Date.now() + MAX_STAGED_AGE_MS + 60_000);
    expect(fs.existsSync(staged.filePath)).toBe(false);
    expect(bridge.list().some((i) => i.id === staged.id)).toBe(false);

    // Corrupt manifest falls back gracefully on construction
    fs.writeFileSync(path.join(bridge.getStagedDir(), 'shelf-manifest.json'), '{bad', 'utf8');
    const corruptBridge = new ClipboardBridge(tmpDir);
    expect(corruptBridge.list()).toEqual([]);
  });
});
