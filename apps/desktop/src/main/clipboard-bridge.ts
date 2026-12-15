import crypto from 'crypto';
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pathToFileURL } from 'url';
import {
  ClipboardItem as ElectronClipboardItem,
  NativeImage,
  WebContents,
  clipboard,
  nativeImage,
} from 'electron';
import { BroadcastShelfResult, SharedShelfItem } from '@onechat/shared';
import { focusDraftComposer } from './draft-insertion';

/** Supported image file extensions for dual NativeImage + OS file-drop clipboard copy. */
export const IMAGE_EXTENSIONS: ReadonlySet<string> = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.bmp',
]);

/** Maximum number of items retained in the Shared Shelf before oldest items are pruned. */
export const MAX_SHELF_ITEMS = 50;

/** Maximum age (7 days in ms) for staged temporary shelf files before automatic cleanup. */
export const MAX_STAGED_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** Minimal 16x16 blue PNG data URL used as fallback icon for native file drags. */
const FALLBACK_DRAG_ICON_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAH0lEQVR4nGP8z8BA' +
  'EmBiIA2MGjJqCNUNoBgwKkkjAQAW4AIBm3S2nQAAAABJRU5ErkJggg==';

/** Options when copying an image directly from a service WebContents. */
export interface CopyImageOptions {
  pinToShelf?: boolean;
  forwardToWc?: WebContents | null;
  sourceServiceId?: string | null;
  sourceName?: string;
}

/** Result returned by `ClipboardBridge.copyImageFromView`. */
export interface CopyImageResult {
  ok: boolean;
  item?: SharedShelfItem;
}

/** Optional source metadata when adding a file to the Shared Shelf. */
export interface AddFileOptions {
  sourceServiceId?: string | null;
  sourceName?: string;
  kind?: 'photo' | 'file';
  fileName?: string;
  mimeType?: string;
}

/**
 * Checks whether a file path has a recognized image extension.
 *
 * @param filePath - File name or absolute path.
 * @returns True if the file extension is a supported image format.
 */
export function isImageExtension(filePath: string): boolean {
  return IMAGE_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

/**
 * Returns a best-effort MIME type string based on file extension.
 *
 * @param filePath - File name or absolute path.
 * @returns MIME type string.
 */
export function guessMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  const mimeMap: Record<string, string> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.bmp': 'image/bmp',
    '.pdf': 'application/pdf',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    '.zip': 'application/zip',
    '.txt': 'text/plain',
    '.csv': 'text/csv',
    '.json': 'application/json',
    '.mp4': 'video/mp4',
    '.mp3': 'audio/mpeg',
  };
  return mimeMap[ext] ?? 'application/octet-stream';
}

/**
 * Builds a Windows `CF_HDROP` binary buffer containing a 20-byte `DROPFILES` header
 * (`pFiles = 20`, `fWide = 1`) followed by UTF-16LE null-separated absolute file paths
 * and a double-null terminator (`\0\0`).
 *
 * @param filePaths - One or more local file paths.
 * @returns Binary Buffer suitable for `clipboard.writeBuffer('CF_HDROP', buf)`.
 */
export function buildWindowsCfHdropBuffer(filePaths: string[]): Buffer {
  if (filePaths.length === 0) {
    throw new Error('At least one file path is required to build a CF_HDROP buffer.');
  }

  const header = Buffer.alloc(20, 0);
  // DROPFILES.pFiles = byte offset to file list (20 bytes)
  header.writeUInt32LE(20, 0);
  // DROPFILES.pt.x = 0, pt.y = 0, fNC = 0 (already zeroed)
  // DROPFILES.fWide = 1 (UTF-16LE Unicode paths)
  header.writeUInt32LE(1, 16);

  const normalizedPaths = filePaths.map((p) => path.resolve(p));
  const body = Buffer.from(`${normalizedPaths.join('\0')}\0\0`, 'utf16le');
  return Buffer.concat([header, body]);
}

/**
 * Escapes XML special characters for safe embedding in a macOS plist document.
 *
 * @param value - Raw string value.
 * @returns XML-escaped string.
 */
function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Builds a macOS `NSFilenamesPboardType` XML property list buffer for clipboard file paste.
 *
 * @param filePaths - One or more local file paths.
 * @returns UTF-8 Buffer containing the XML plist array of file paths.
 */
export function buildMacFilenamesPlist(filePaths: string[]): Buffer {
  if (filePaths.length === 0) {
    throw new Error('At least one file path is required to build an NSFilenamesPboardType plist.');
  }

  const entries = filePaths
    .map((p) => `  <string>${escapeXml(path.resolve(p))}</string>`)
    .join('\n');
  const plist = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<array>',
    entries,
    '</array>',
    '</plist>',
  ].join('\n');
  return Buffer.from(plist, 'utf8');
}

/**
 * Builds a Linux `text/uri-list` buffer (`file://` URIs separated by CRLF).
 *
 * @param filePaths - One or more local file paths.
 * @returns UTF-8 Buffer formatted as `text/uri-list`.
 */
export function buildLinuxUriListBuffer(filePaths: string[]): Buffer {
  if (filePaths.length === 0) {
    throw new Error('At least one file path is required to build a text/uri-list buffer.');
  }

  const uris = filePaths.map((p) => pathToFileURL(path.resolve(p)).toString());
  return Buffer.from(`${uris.join('\r\n')}\r\n`, 'utf8');
}

/**
 * Writes a local file to the OS clipboard so `Ctrl+V` / `Cmd+V` in web chat apps
 * pastes either an inline photo or a file attachment via `ClipboardEvent.clipboardData.files`.
 *
 * - For image extensions (`.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.bmp`), writes BOTH
 *   `NativeImage` (`clipboard.writeImage`) AND the platform file-drop buffer.
 * - For non-image files (`.pdf`, `.xlsx`, `.docx`, `.zip`, etc.), writes the platform
 *   file-drop buffer (`CF_HDROP` on win32, `NSFilenamesPboardType` on darwin,
 *   `text/uri-list` on linux).
 *
 * Zero plain-text clipboard logging is ever performed.
 *
 * @param filePath - Absolute or relative path to an existing local file.
 * @param platform - Target OS platform (defaults to `process.platform`).
 */
/**
 * Reads an image from the OS clipboard using Electron 45's async `clipboard.read()` API.
 * Strictly inspects `image/*` MIME types and NEVER reads plain-text clipboard entries.
 */
async function readClipboardImage(): Promise<NativeImage> {
  try {
    const items = await clipboard.read();
    for (const item of items) {
      const imageType = item.types.find((type) => type.startsWith('image/'));
      if (imageType) {
        // eslint-disable-next-line no-await-in-loop
        const payload = await item.getType(imageType);
        if (payload && typeof (payload as Blob).arrayBuffer === 'function') {
          // eslint-disable-next-line no-await-in-loop
          const buffer = Buffer.from(await (payload as Blob).arrayBuffer());
          if (buffer.length > 0) {
            const img = nativeImage.createFromBuffer(buffer);
            if (!img.isEmpty()) {
              return img;
            }
          }
        }
      }
    }
  } catch {
    // Return empty NativeImage if clipboard cannot be read or holds no image.
  }
  return typeof nativeImage.createEmpty === 'function'
    ? nativeImage.createEmpty()
    : ({ isEmpty: () => true } as unknown as NativeImage);
}

export function writeFileToOsClipboard(
  filePath: string,
  platform: NodeJS.Platform = process.platform,
): void {
  const absPath = path.resolve(filePath);
  if (!fs.existsSync(absPath)) {
    throw new Error(`File does not exist: ${absPath}`);
  }

  if (platform === 'win32') {
    // Electron's writeBuffer registers a custom format named CF_HDROP instead of
    // the standard Windows file-drop format. SetFileDropList creates the real one.
    const isImage = isImageExtension(absPath);
    let imageBitmapPath = absPath;
    let tempBitmapPath: string | null = null;

    if (isImage && path.extname(absPath).toLowerCase() === '.webp') {
      // Windows Forms GDI+ (System.Drawing.Image) cannot decode WebP files;
      // transcode to a temporary PNG via Chromium nativeImage so SetImage succeeds.
      const decoded = nativeImage.createFromPath(absPath);
      if (!decoded.isEmpty()) {
        tempBitmapPath = path.join(os.tmpdir(), `onechat-clip-${crypto.randomUUID()}.png`);
        fs.writeFileSync(tempBitmapPath, decoded.toPNG());
        imageBitmapPath = tempBitmapPath;
      }
    }

    const script = [
      'Add-Type -AssemblyName System.Windows.Forms',
      '$files = New-Object System.Collections.Specialized.StringCollection',
      '[void]$files.Add($env:ONECHAT_CLIPBOARD_FILE)',
      '$data = New-Object System.Windows.Forms.DataObject',
      '$data.SetFileDropList($files)',
      'if ($env:ONECHAT_CLIPBOARD_IMAGE -eq "1") { try { Add-Type -AssemblyName System.Drawing; $imgPath = if ($env:ONECHAT_CLIPBOARD_IMAGE_FILE) { $env:ONECHAT_CLIPBOARD_IMAGE_FILE } else { $env:ONECHAT_CLIPBOARD_FILE }; $image = [System.Drawing.Image]::FromFile($imgPath); $data.SetImage($image) } catch {} }',
      '[System.Windows.Forms.Clipboard]::SetDataObject($data, $true)',
      'if ($image) { $image.Dispose() }',
    ].join('; ');

    try {
      execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-Command', script], {
        env: {
          ...process.env,
          ONECHAT_CLIPBOARD_FILE: absPath,
          ONECHAT_CLIPBOARD_IMAGE: isImage ? '1' : '0',
          ONECHAT_CLIPBOARD_IMAGE_FILE: imageBitmapPath,
        },
        windowsHide: true,
        timeout: 5000,
        stdio: 'ignore',
      });
    } finally {
      if (tempBitmapPath && fs.existsSync(tempBitmapPath)) {
        try {
          fs.unlinkSync(tempBitmapPath);
        } catch {
          // Best-effort cleanup of temporary PNG bitmap.
        }
      }
    }
    return;
  }

  const entries: Record<string, Blob> = {};
  if (isImageExtension(absPath)) {
    const img = nativeImage.createFromPath(absPath);
    if (!img.isEmpty()) {
      entries['image/png'] = new Blob([new Uint8Array(img.toPNG())], { type: 'image/png' });
    }
  }

  if (platform === 'darwin') {
    entries['electron application/osclipboard;format="NSFilenamesPboardType"'] = new Blob([
      new Uint8Array(buildMacFilenamesPlist([absPath])),
    ]);
  } else {
    entries['text/uri-list'] = new Blob([new Uint8Array(buildLinuxUriListBuffer([absPath]))], {
      type: 'text/uri-list',
    });
  }

  clipboard.write([new ElectronClipboardItem(entries)]).catch(() => {});
}

/**
 * Checks whether `candidatePath` is strictly inside `rootDir` (path-traversal safe).
 *
 * @param rootDir - Base directory boundary.
 * @param candidatePath - Path to verify.
 * @returns True if `candidatePath` resides inside `rootDir`.
 */
function isPathInsideDir(rootDir: string, candidatePath: string): boolean {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedCandidate = path.resolve(candidatePath);
  const relative = path.relative(resolvedRoot, resolvedCandidate);
  return relative.length > 0 && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/**
 * Manages staged photos and downloaded/local file references with ZERO plain-text logging.
 */
export class ClipboardBridge {
  private readonly stagedDir: string;

  private readonly manifestPath: string;

  private readonly onChange?: (items: SharedShelfItem[]) => void;

  private items: SharedShelfItem[] = [];

  /**
   * Creates a new ClipboardBridge instance rooted in the app's `userDataDir`.
   *
   * @param userDataDir - Electron userData directory.
   * @param onChange - Optional listener notified whenever shelf contents change.
   */
  constructor(userDataDir: string, onChange?: (items: SharedShelfItem[]) => void) {
    this.stagedDir = path.join(userDataDir, 'shared-shelf');
    this.manifestPath = path.join(this.stagedDir, 'shelf-manifest.json');
    this.onChange = onChange;
    this.loadManifest();
    this.prune();
  }

  /**
   * Returns the absolute path to the temporary staged-photo directory.
   *
   * @returns Staged shelf directory path.
   */
  public getStagedDir(): string {
    return this.stagedDir;
  }

  /**
   * Lists all current Shared Shelf items, newest first.
   *
   * @returns Shallow copy of shelf items.
   */
  public list(): SharedShelfItem[] {
    return this.items.map((item) => ({ ...item }));
  }

  /**
   * Registers an existing local file (e.g., from Downloads or user file drop) on the Shared Shelf.
   *
   * @param filePath - Local path to the file.
   * @param opts - Optional source metadata.
   * @returns Newly created SharedShelfItem.
   */
  public addFile(filePath: string, opts: AddFileOptions = {}): SharedShelfItem {
    const absPath = path.resolve(filePath);
    if (!fs.existsSync(absPath)) {
      throw new Error(`Cannot add missing file to Shared Shelf: ${absPath}`);
    }

    const stat = fs.statSync(absPath);
    const isPhoto = opts.kind === 'photo' || isImageExtension(absPath);
    let thumbnailDataUrl: string | undefined;

    if (isPhoto) {
      const img = nativeImage.createFromPath(absPath);
      if (!img.isEmpty()) {
        thumbnailDataUrl = img.resize({ width: 120 }).toDataURL();
      }
    }

    const item: SharedShelfItem = {
      id: crypto.randomUUID(),
      kind: isPhoto ? 'photo' : 'file',
      fileName: opts.fileName ?? path.basename(absPath),
      filePath: absPath,
      mimeType: opts.mimeType ?? guessMimeType(absPath),
      sizeBytes: stat.size,
      sourceServiceId: opts.sourceServiceId ?? null,
      sourceName: opts.sourceName ?? 'Local File',
      thumbnailDataUrl,
      createdAt: new Date().toISOString(),
    };

    // Deduplicate identical filePath so re-adding moves item to the top cleanly.
    this.items = [item, ...this.items.filter((existing) => existing.filePath !== absPath)];
    this.prune();
    this.saveManifest();
    this.emitChange();
    return { ...item };
  }

  /**
   * Registers multiple local files on the Shared Shelf, skipping any missing paths.
   *
   * @param filePaths - Array of local file paths.
   * @param opts - Optional source metadata.
   * @returns Array of added SharedShelfItems.
   */
  public addLocalFiles(filePaths: string[], opts: AddFileOptions = {}): SharedShelfItem[] {
    const added: SharedShelfItem[] = [];
    filePaths.forEach((filePath) => {
      if (filePath && fs.existsSync(filePath)) {
        try {
          added.push(this.addFile(filePath, opts));
        } catch {
          // Skip unreadable files without aborting the rest of the batch.
        }
      }
    });
    return added;
  }

  /**
   * Waits for Electron's asynchronous `copyImageAt` IPC to commit the image bitmap
   * into the OS clipboard, returning as soon as a non-empty (and updated) image arrives.
   */
  private static async waitForClipboardImage(
    beforePng: Buffer | null,
    maxWaitMs = 600,
  ): Promise<NativeImage> {
    const startMs = Date.now();
    let img = await readClipboardImage();
    let attempts = 0;

    while (Date.now() - startMs < maxWaitMs) {
      if (!img.isEmpty()) {
        const currentPng = img.toPNG();
        if (!beforePng || !currentPng.equals(beforePng) || attempts >= 3) {
          return img;
        }
      }
      attempts += 1;
      // eslint-disable-next-line no-await-in-loop
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 25);
        if (typeof timer.unref === 'function') {
          timer.unref();
        }
      });
      // eslint-disable-next-line no-await-in-loop
      img = await readClipboardImage();
    }

    return img;
  }

  /**
   * Copies a photo directly from a source service WebContents at `(x, y)` using
   * Chromium's asynchronous `copyImageAt`, waits for the bitmap to land on the OS clipboard,
   * optionally pins the PNG bitmap to the Shared Shelf, and optionally focuses the target
   * chat composer and pastes it directly into a split-pane WebContents.
   *
   * @param sourceWc - Service WebContents containing the image.
   * @param x - Horizontal click coordinate inside `sourceWc`.
   * @param y - Vertical click coordinate inside `sourceWc`.
   * @param opts - Pinning and split-pane forwarding options.
   * @returns Promise resolving to outcome object containing `ok` and optional pinned `item`.
   */
  public async copyImageFromView(
    sourceWc: WebContents,
    x: number,
    y: number,
    opts: CopyImageOptions = {},
  ): Promise<CopyImageResult> {
    const beforeImg = await readClipboardImage();
    const beforePng = beforeImg && !beforeImg.isEmpty() ? beforeImg.toPNG() : null;

    sourceWc.copyImageAt(x, y);
    const img = await ClipboardBridge.waitForClipboardImage(beforePng);
    let pinnedItem: SharedShelfItem | undefined;

    if (opts.pinToShelf && !img.isEmpty()) {
      fs.mkdirSync(this.stagedDir, { recursive: true });
      const id = crypto.randomUUID();
      const fileName = `photo-${id.slice(0, 8)}.png`;
      const stagedPath = path.join(this.stagedDir, `${id}.png`);
      const pngBuffer = img.toPNG();
      fs.writeFileSync(stagedPath, pngBuffer);

      const thumbnailDataUrl = img.resize({ width: 120 }).toDataURL();
      pinnedItem = {
        id,
        kind: 'photo',
        fileName,
        filePath: stagedPath,
        mimeType: 'image/png',
        sizeBytes: pngBuffer.length,
        sourceServiceId: opts.sourceServiceId ?? null,
        sourceName: opts.sourceName ?? 'Chat Photo',
        thumbnailDataUrl,
        createdAt: new Date().toISOString(),
      };

      this.items = [pinnedItem, ...this.items];
      this.prune();
      this.saveManifest();
      this.emitChange();
    }

    if (opts.forwardToWc && !opts.forwardToWc.isDestroyed()) {
      opts.forwardToWc.focus();
      await focusDraftComposer(opts.forwardToWc);
      opts.forwardToWc.paste();
    }

    return {
      ok: !img.isEmpty() || Boolean(opts.forwardToWc),
      item: pinnedItem ? { ...pinnedItem } : undefined,
    };
  }

  /**
   * Copies a Shared Shelf item's file or photo into the OS clipboard.
   *
   * @param itemId - ID of the SharedShelfItem.
   * @param platform - Optional platform override for testing.
   * @returns True if the item was found and written to the clipboard.
   */
  public copyItemToClipboard(
    itemId: string,
    platform: NodeJS.Platform = process.platform,
  ): boolean {
    const item = this.items.find((entry) => entry.id === itemId);
    if (!item || !fs.existsSync(item.filePath)) {
      return false;
    }

    writeFileToOsClipboard(item.filePath, platform);
    return true;
  }

  /**
   * Copies a Shared Shelf item to the OS clipboard and triggers `focus()` + `paste()`
   * on the target service WebContents.
   *
   * @param itemId - ID of the SharedShelfItem.
   * @param targetWc - Destination service WebContents.
   * @param platform - Optional platform override for testing.
   * @returns True if pasted successfully.
   */
  public pasteItemToWebContents(
    itemId: string,
    targetWc: WebContents,
    platform: NodeJS.Platform = process.platform,
  ): boolean {
    if (targetWc.isDestroyed()) {
      return false;
    }

    const copied = this.copyItemToClipboard(itemId, platform);
    if (!copied) {
      return false;
    }

    targetWc.focus();
    targetWc.paste();
    return true;
  }

  /**
   * Captures an image currently on the OS clipboard and stages it as a PNG onto the
   * Shared Media Shelf. Strictly inspects `image/*` items via `clipboard.read()` and NEVER
   * reads or logs plain-text clipboard contents (`clipboard.readText()`).
   *
   * @param sourceName - Display label for the captured item's origin.
   * @returns Newly staged SharedShelfItem, or `null` if the clipboard holds no image.
   */
  public async captureClipboardMedia(
    sourceName: string = 'Global Capture',
  ): Promise<SharedShelfItem | null> {
    const img = await readClipboardImage();
    if (!img || img.isEmpty()) {
      return null;
    }

    fs.mkdirSync(this.stagedDir, { recursive: true });
    const id = crypto.randomUUID();
    const fileName = `capture-${id.slice(0, 8)}.png`;
    const stagedPath = path.join(this.stagedDir, `${id}.png`);
    const pngBuffer = img.toPNG();
    fs.writeFileSync(stagedPath, pngBuffer);

    const thumbnailDataUrl = img.resize({ width: 120 }).toDataURL();
    const item: SharedShelfItem = {
      id,
      kind: 'photo',
      fileName,
      filePath: stagedPath,
      mimeType: 'image/png',
      sizeBytes: pngBuffer.length,
      sourceServiceId: null,
      sourceName,
      thumbnailDataUrl,
      createdAt: new Date().toISOString(),
    };

    this.items = [item, ...this.items];
    this.prune();
    this.saveManifest();
    this.emitChange();
    return { ...item };
  }

  /**
   * Copies a Shared Shelf item to the OS clipboard once and broadcasts `focus()` + `paste()`
   * across every specified target service WebContents.
   *
   * @param itemId - ID of the SharedShelfItem to broadcast.
   * @param serviceIds - Ordered list of destination service IDs.
   * @param resolveTargetWc - Resolver mapping a service ID to its live WebContents.
   * @param platform - Optional platform override for testing.
   * @returns Delivery summary detailing succeeded and failed service IDs.
   */
  public broadcastItemToServices(
    itemId: string,
    serviceIds: string[],
    resolveTargetWc: (serviceId: string) => WebContents | null,
    platform: NodeJS.Platform = process.platform,
  ): BroadcastShelfResult {
    const uniqueServiceIds = Array.from(
      new Set(serviceIds.map((id) => id.trim()).filter((id) => id.length > 0)),
    );

    if (uniqueServiceIds.length === 0) {
      return {
        ok: false,
        deliveredServiceIds: [],
        failedServiceIds: [],
        error: 'At least one destination service must be selected.',
      };
    }

    const copied = this.copyItemToClipboard(itemId, platform);
    if (!copied) {
      return {
        ok: false,
        deliveredServiceIds: [],
        failedServiceIds: uniqueServiceIds,
        error: 'Shelf item not found or file is missing.',
      };
    }

    const deliveredServiceIds: string[] = [];
    const failedServiceIds: string[] = [];

    uniqueServiceIds.forEach((serviceId) => {
      const targetWc = resolveTargetWc(serviceId);
      if (!targetWc || targetWc.isDestroyed()) {
        failedServiceIds.push(serviceId);
        return;
      }
      targetWc.focus();
      targetWc.paste();
      deliveredServiceIds.push(serviceId);
    });

    if (deliveredServiceIds.length === 0) {
      return {
        ok: false,
        deliveredServiceIds,
        failedServiceIds,
        error: 'None of the selected services are currently active or loaded.',
      };
    }

    return {
      ok: true,
      deliveredServiceIds,
      failedServiceIds,
    };
  }

  /**
   * Starts a native OS file drag-and-drop operation from the renderer shelf
   * into any Electron chat WebContentsView or external app.
   *
   * @param sender - Renderer WebContents initiating the drag.
   * @param itemId - ID of the SharedShelfItem to drag.
   * @returns True if native drag started.
   */
  public startNativeDrag(sender: WebContents, itemId: string): boolean {
    const item = this.items.find((entry) => entry.id === itemId);
    if (!item || !fs.existsSync(item.filePath) || sender.isDestroyed()) {
      return false;
    }

    let icon = isImageExtension(item.filePath)
      ? nativeImage.createFromPath(item.filePath).resize({ width: 48 })
      : nativeImage.createFromDataURL(FALLBACK_DRAG_ICON_DATA_URL);

    if (icon.isEmpty()) {
      icon = nativeImage.createFromDataURL(FALLBACK_DRAG_ICON_DATA_URL);
    }

    sender.startDrag({
      file: item.filePath,
      icon,
    });
    return true;
  }

  /**
   * Removes an item from the Shared Shelf. Deletes the underlying file ONLY if it is
   * a temporary file inside `shared-shelf` — never deletes user `Downloads` or external files.
   *
   * @param itemId - ID of the item to remove.
   * @returns True if an item was removed.
   */
  public removeItem(itemId: string): boolean {
    const target = this.items.find((entry) => entry.id === itemId);
    if (!target) {
      return false;
    }

    this.items = this.items.filter((entry) => entry.id !== itemId);
    this.deleteStagedFileIfOwned(target.filePath);
    this.saveManifest();
    this.emitChange();
    return true;
  }

  /**
   * Clears all items from the Shared Shelf, deleting ONLY staged temporary files
   * inside `shared-shelf` (never deleting user `Downloads` files).
   */
  public clear(): void {
    const previous = this.items;
    this.items = [];
    previous.forEach((item) => {
      this.deleteStagedFileIfOwned(item.filePath);
    });
    this.saveManifest();
    this.emitChange();
  }

  /**
   * Prunes missing files, staged items older than 7 days, and items beyond the 50-item cap.
   * Never deletes user files outside `stagedDir`.
   *
   * @param nowMs - Current timestamp in milliseconds (injectable for deterministic testing).
   */
  public prune(nowMs: number = Date.now()): void {
    const kept: SharedShelfItem[] = [];
    const evicted: SharedShelfItem[] = [];

    this.items.forEach((item) => {
      if (!fs.existsSync(item.filePath)) {
        evicted.push(item);
        return;
      }

      const isStaged = isPathInsideDir(this.stagedDir, item.filePath);
      const createdMs = Date.parse(item.createdAt);
      const isExpired =
        isStaged && !Number.isNaN(createdMs) && nowMs - createdMs > MAX_STAGED_AGE_MS;

      if (isExpired) {
        evicted.push(item);
        return;
      }

      if (kept.length >= MAX_SHELF_ITEMS) {
        evicted.push(item);
        return;
      }

      kept.push(item);
    });

    evicted.forEach((item) => {
      this.deleteStagedFileIfOwned(item.filePath);
    });

    const changed = kept.length !== this.items.length;
    this.items = kept;
    if (changed) {
      this.saveManifest();
      this.emitChange();
    }
  }

  /**
   * Safely deletes a file ONLY when it lives strictly inside `this.stagedDir`.
   *
   * @param filePath - File path to check and possibly unlink.
   */
  private deleteStagedFileIfOwned(filePath: string): void {
    if (!isPathInsideDir(this.stagedDir, filePath)) {
      return;
    }
    try {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    } catch {
      // Ignore transient unlink errors on locked files.
    }
  }

  /** Loads the persisted shelf manifest from disk if available. */
  private loadManifest(): void {
    if (!fs.existsSync(this.manifestPath)) {
      this.items = [];
      return;
    }
    try {
      const raw = fs.readFileSync(this.manifestPath, 'utf8');
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        this.items = parsed.filter(
          (entry): entry is SharedShelfItem =>
            typeof entry === 'object' &&
            entry !== null &&
            typeof (entry as SharedShelfItem).id === 'string' &&
            typeof (entry as SharedShelfItem).filePath === 'string',
        );
      }
    } catch {
      this.items = [];
    }
  }

  /** Atomically persists the shelf manifest to disk. */
  private saveManifest(): void {
    try {
      fs.mkdirSync(this.stagedDir, { recursive: true });
      const tmpPath = `${this.manifestPath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(this.items, null, 2), 'utf8');
      fs.renameSync(tmpPath, this.manifestPath);
    } catch {
      // Non-fatal persistence error; shelf remains available in memory.
    }
  }

  /** Notifies subscriber with a fresh copy of shelf items. */
  private emitChange(): void {
    this.onChange?.(this.list());
  }
}
