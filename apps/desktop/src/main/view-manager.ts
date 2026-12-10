import crypto from 'crypto';
import { BrowserWindow, WebContents, WebContentsView, session } from 'electron';
import {
  AppConfig,
  DownloadRecord,
  FindInPageOptions,
  FindInPageResult,
  HibernationMap,
  MediaStateMap,
  ServiceInstance,
  ShortcutCommand,
  ViewportBounds,
  isSafeHttpUrl,
  resolveEffectiveRecipe,
} from '@onechat/shared';
import { ClipboardBridge } from './clipboard-bridge';
import { attachContextMenu } from './context-menu';
import { attachWebContentsGuards, configureSessionSecurity, sanitizeUserAgent } from './security';
import { attachShortcutListener } from './shortcuts';

/** Pixel width of the draggable divider between left and right split panes. */
export const SPLIT_DIVIDER_PX = 4;

/** Minimum allowed left-pane ratio in Split View. */
export const MIN_SPLIT_RATIO = 0.2;

/** Maximum allowed left-pane ratio in Split View. */
export const MAX_SPLIT_RATIO = 0.8;

/** Calculated bounds for primary and optional secondary split panes. */
export interface PaneBoundsResult {
  primary: ViewportBounds;
  secondary: ViewportBounds | null;
}

/** Configuration options for creating a ViewManager instance. */
export interface ViewManagerOptions {
  mainWindow: BrowserWindow;
  servicePreloadPath: string;
  getConfig: () => AppConfig;
  clipboardBridge: ClipboardBridge;
  downloadsDir?: string;
  onHibernationChanged?: (hibernated: HibernationMap) => void;
  onMediaStateChanged?: (media: MediaStateMap) => void;
  onDownloadUpdated?: (record: DownloadRecord) => void;
  onShortcutCommand?: (command: ShortcutCommand) => void;
}

interface ManagedView {
  serviceId: string;
  view: WebContentsView;
  notifNonce: string;
  customCssKey: string | null;
  lastActiveAt: number;
  detachContextMenu: () => void;
  detachShortcuts: () => void;
}

/**
 * Clamps a numeric value into `[min, max]`.
 *
 * @param value - Input number.
 * @param min - Lower bound.
 * @param max - Upper bound.
 * @returns Clamped value.
 */
function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Computes exact integer pixel bounds for primary and optional secondary split panes
 * inside the renderer's `#chat-viewport`, reserving a 4px divider gap when split is active.
 *
 * @param viewport - Renderer `#chat-viewport` bounds in window coordinates.
 * @param splitRatio - Left-pane ratio in `[0.2, 0.8]`.
 * @param hasSplit - Whether 2-pane Split View is currently active.
 * @returns Primary and optional secondary pane bounds.
 */
export function calculatePaneBounds(
  viewport: ViewportBounds,
  splitRatio: number,
  hasSplit: boolean,
): PaneBoundsResult {
  const x = Math.max(0, Math.round(viewport.x));
  const y = Math.max(0, Math.round(viewport.y));
  const width = Math.max(0, Math.round(viewport.width));
  const height = Math.max(0, Math.round(viewport.height));

  if (!hasSplit) {
    return {
      primary: {
        x,
        y,
        width,
        height,
      },
      secondary: null,
    };
  }

  const ratio = clamp(splitRatio, MIN_SPLIT_RATIO, MAX_SPLIT_RATIO);
  const usableWidth = Math.max(0, width - SPLIT_DIVIDER_PX);
  const leftWidth = Math.round(usableWidth * ratio);
  const rightWidth = Math.max(0, usableWidth - leftWidth);

  return {
    primary: {
      x,
      y,
      width: leftWidth,
      height,
    },
    secondary: {
      x: x + leftWidth + SPLIT_DIVIDER_PX,
      y,
      width: rightWidth,
      height,
    },
  };
}

/**
 * Builds the main-world JavaScript shim injected on `dom-ready` that intercepts
 * `window.Notification` and forwards notifications via `window.postMessage` with a
 * per-view random nonce, without displaying duplicate browser toast notifications.
 *
 * @param nonce - Secret per-service-view nonce shared with the service preload script.
 * @returns JavaScript source string safe for `webContents.executeJavaScript`.
 */
export function buildNotificationShimScript(nonce: string): string {
  const safeNonce = JSON.stringify(nonce);
  return `(function() {
  if (window.__onechatNotifShimInstalled) { return; }
  window.__onechatNotifShimInstalled = true;
  var NONCE = ${safeNonce};
  function OneChatNotification(title, options) {
    this.title = String(title || '');
    this.body = options && options.body ? String(options.body) : '';
    this.icon = options && options.icon ? String(options.icon) : '';
    this.tag = options && options.tag ? String(options.tag) : '';
    this.onclick = null;
    this.onclose = null;
    this.onerror = null;
    this.onshow = null;
    try {
      window.postMessage({
        type: 'onechat:notification',
        nonce: NONCE,
        __onechatNotifNonce: NONCE,
        title: this.title,
        body: this.body,
        tag: this.tag
      }, '*');
    } catch (_) {}
  }
  OneChatNotification.prototype.close = function() {};
  OneChatNotification.permission = 'granted';
  OneChatNotification.requestPermission = function(cb) {
    if (typeof cb === 'function') { try { cb('granted'); } catch (_) {} }
    return Promise.resolve('granted');
  };
  try {
    Object.defineProperty(window, 'Notification', {
      configurable: true,
      writable: true,
      value: OneChatNotification
    });
  } catch (_) {
    window.Notification = OneChatNotification;
  }
})();`;
}

/**
 * Builds an idempotent script injected into WhatsApp Web views to detect if a stale
 * Service Worker cached the legacy `"WhatsApp works with Google Chrome 100+"` browser-gate
 * screen. If detected, unregisters all Service Workers and clears CacheStorage so the main
 * process can reload cleanly without losing IndexedDB/cookie login state.
 *
 * @returns JavaScript expression resolving to `true` when stale browser-gate cache was purged.
 */
export function buildWhatsAppGateHealerScript(): string {
  return `(async function() {
  try {
    if (navigator.userAgentData && !window.__onechatUaDataPatched) {
      window.__onechatUaDataPatched = true;
      var chromeMatch = navigator.userAgent.match(/Chrome\\/(\\d+)/);
      var major = chromeMatch ? chromeMatch[1] : '131';
      var fullVer = (navigator.userAgent.match(/Chrome\\/([\\d.]+)/) || [])[1] || (major + '.0.0.0');
      var brands = [
        { brand: 'Google Chrome', version: major },
        { brand: 'Chromium', version: major },
        { brand: 'Not_A Brand', version: '24' }
      ];
      var uaData = {
        brands: brands,
        mobile: false,
        platform: 'Windows',
        getHighEntropyValues: function() {
          return Promise.resolve({
            brands: brands,
            fullVersionList: [
              { brand: 'Google Chrome', version: fullVer },
              { brand: 'Chromium', version: fullVer },
              { brand: 'Not_A Brand', version: '24.0.0.0' }
            ],
            mobile: false,
            platform: 'Windows',
            platformVersion: '15.0.0',
            architecture: 'x86',
            bitness: '64',
            model: '',
            uaFullVersion: fullVer
          });
        },
        toJSON: function() {
          return { brands: brands, mobile: false, platform: 'Windows' };
        }
      };
      try {
        Object.defineProperty(navigator, 'userAgentData', {
          get: function() { return uaData; },
          configurable: true
        });
      } catch (_) {}
    }
    if (!location.hostname || !location.hostname.toLowerCase().endsWith('whatsapp.com')) {
      return false;
    }
    var hasActiveUi = Boolean(
      document.querySelector('#pane-side, #side, canvas, [data-ref], [data-testid="qrcode"]')
    );
    if (hasActiveUi) {
      return false;
    }
    var bodyText = (document.body && document.body.innerText) ? document.body.innerText : '';
    var hasChromeLink = Boolean(document.querySelector('a[href*="google.com/chrome"]'));
    var isBrowserGate =
      hasChromeLink ||
      /(works with|requires|update)\\s+Google\\s+Chrome/i.test(bodyText) ||
      /Chrome\\s+\\d{2,3}\\+/i.test(bodyText);
    if (!isBrowserGate) {
      return false;
    }
    if (navigator.serviceWorker && typeof navigator.serviceWorker.getRegistrations === 'function') {
      var regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map(function(r) { return r.unregister(); }));
    }
    if (typeof caches !== 'undefined' && typeof caches.keys === 'function') {
      var keys = await caches.keys();
      await Promise.all(keys.map(function(k) { return caches.delete(k); }));
    }
    return true;
  } catch (_) {
    return false;
  }
})();`;
}

/**
 * Manages the lifecycle, session isolation, split-view layout, modal z-order suspension,
 * hibernation, audio mute, zoom, custom CSS, and find-in-page state of all service
 * `WebContentsView` instances.
 */
export class ViewManager {
  private readonly mainWindow: BrowserWindow;

  private readonly servicePreloadPath: string;

  private readonly getConfig: () => AppConfig;

  private readonly clipboardBridge: ClipboardBridge;

  private readonly downloadsDir?: string;

  private readonly onHibernationChanged?: (hibernated: HibernationMap) => void;

  private readonly onMediaStateChanged?: (media: MediaStateMap) => void;

  private readonly onDownloadUpdated?: (record: DownloadRecord) => void;

  private readonly onShortcutCommand?: (command: ShortcutCommand) => void;

  private readonly views = new Map<string, ManagedView>();

  private readonly attachedIds = new Set<string>();

  private readonly sleepingIds = new Set<string>();

  private readonly activeAudioIds = new Set<string>();

  private readonly healedBrowserGateIds = new Set<string>();

  private activePrimaryId: string | null = null;

  private activeSecondaryId: string | null = null;

  private splitRatio = 0.5;

  private viewport: ViewportBounds = {
    x: 68,
    y: 70,
    width: 1000,
    height: 700,
  };

  private explicitSecondaryBounds: ViewportBounds | null = null;

  private overlayActive = false;

  private forceHidden = false;

  /**
   * Creates a new ViewManager attached to the primary desktop shell BrowserWindow.
   *
   * @param options - Dependencies and event callbacks.
   */
  constructor(options: ViewManagerOptions) {
    this.mainWindow = options.mainWindow;
    this.servicePreloadPath = options.servicePreloadPath;
    this.getConfig = options.getConfig;
    this.clipboardBridge = options.clipboardBridge;
    this.downloadsDir = options.downloadsDir;
    this.onHibernationChanged = options.onHibernationChanged;
    this.onMediaStateChanged = options.onMediaStateChanged;
    this.onDownloadUpdated = options.onDownloadUpdated;
    this.onShortcutCommand = options.onShortcutCommand;
  }

  /**
   * Updates viewport bounds reported by the renderer's `ResizeObserver`.
   * Accepts either a single `#chat-viewport` rectangle (automatically split via
   * `calculatePaneBounds` when Split View is active) or explicit primary + secondary rects.
   *
   * @param primary - Primary pane or combined viewport bounds (or null to hide).
   * @param secondary - Optional explicit secondary split-pane bounds.
   */
  public setBounds(primary: ViewportBounds | null, secondary: ViewportBounds | null = null): void {
    if (!primary) {
      this.viewport = {
        x: 0,
        y: 0,
        width: 0,
        height: 0,
      };
      this.explicitSecondaryBounds = null;
      this.layoutViews();
      return;
    }

    this.viewport = {
      x: primary.x,
      y: primary.y,
      width: primary.width,
      height: primary.height,
    };
    this.explicitSecondaryBounds = secondary
      ? {
          x: secondary.x,
          y: secondary.y,
          width: secondary.width,
          height: secondary.height,
        }
      : null;
    this.layoutViews();
  }

  /**
   * Suspends or restores all native `WebContentsView`s so React modals, Quick Switcher,
   * Lock Screen, and Privacy Blur never sit beneath native Electron webviews.
   *
   * @param active - True when any modal/overlay is open in the renderer.
   */
  public setOverlayActive(active: boolean): void {
    this.overlayActive = active;
    this.layoutViews();
  }

  /**
   * Forces all native `WebContentsView`s hidden (used by App Lock and Privacy Blur).
   *
   * @param hidden - True to force-hide all service views.
   */
  public setForceHidden(hidden: boolean): void {
    this.forceHidden = hidden;
    this.layoutViews();
  }

  /**
   * Activates primary and optional secondary split-pane services and updates layout.
   * Services currently in `sleepingIds` remain hibernated so the renderer can display
   * its "Service is Hibernating — Wake Now" card until `wake()` is invoked.
   *
   * @param primaryId - Service ID for the primary (left/full) pane.
   * @param secondaryId - Optional service ID for the right split pane.
   * @param splitRatio - Optional left-pane split ratio.
   */
  public activate(
    primaryId: string | null,
    secondaryId: string | null = null,
    splitRatio?: number,
  ): void {
    this.activePrimaryId = primaryId;
    this.activeSecondaryId = secondaryId && secondaryId !== primaryId ? secondaryId : null;

    if (typeof splitRatio === 'number' && Number.isFinite(splitRatio)) {
      this.splitRatio = clamp(splitRatio, MIN_SPLIT_RATIO, MAX_SPLIT_RATIO);
    } else {
      const config = this.getConfig();
      const activeWs = config.workspaces.find((w) => w.id === config.activeWorkspaceId);
      if (activeWs) {
        this.splitRatio = clamp(activeWs.splitRatio, MIN_SPLIT_RATIO, MAX_SPLIT_RATIO);
      }
    }

    const now = Date.now();
    const visibleIds = [this.activePrimaryId, this.activeSecondaryId].filter((id): id is string =>
      Boolean(id),
    );

    visibleIds.forEach((serviceId) => {
      if (this.sleepingIds.has(serviceId)) {
        return;
      }
      const managed = this.ensureViewForServiceId(serviceId);
      if (managed) {
        managed.lastActiveAt = now;
      }
    });

    this.layoutViews();
  }

  /**
   * Reloads a service view, optionally bypassing the HTTP cache.
   *
   * @param serviceId - Target service ID.
   * @param ignoreCache - When true, performs a hard reload ignoring cache.
   * @returns True if the service view existed and was reloaded.
   */
  public reload(serviceId: string, ignoreCache = false): boolean {
    const managed = this.views.get(serviceId);
    if (!managed || managed.view.webContents.isDestroyed()) {
      return false;
    }

    if (ignoreCache) {
      managed.view.webContents.reloadIgnoringCache();
    } else {
      managed.view.webContents.reload();
    }
    return true;
  }

  /**
   * Clears all isolated session storage (`persist:service_<id>`) for a service and reloads it.
   *
   * @param serviceId - Target service ID.
   * @returns Promise resolving to true when storage was cleared.
   */
  public async resetSession(serviceId: string): Promise<boolean> {
    const partition = `persist:service_${serviceId}`;
    const serviceSession = session.fromPartition(partition);
    await serviceSession.clearStorageData();

    const managed = this.views.get(serviceId);
    const service = this.findService(serviceId);
    if (managed && !managed.view.webContents.isDestroyed() && service) {
      if (isSafeHttpUrl(service.url)) {
        await managed.view.webContents.loadURL(service.url);
      } else {
        managed.view.webContents.reloadIgnoringCache();
      }
    }
    return true;
  }

  /**
   * Hibernates a service by destroying its `WebContentsView` to free RAM while preserving
   * its `persist:service_<id>` cookies and local storage on disk.
   *
   * @param serviceId - Target service ID.
   * @returns True if the service was marked hibernated.
   */
  public hibernate(serviceId: string): boolean {
    if (!this.findService(serviceId) && !this.views.has(serviceId)) {
      return false;
    }

    this.sleepingIds.add(serviceId);
    const hadAudio = this.activeAudioIds.delete(serviceId);
    if (hadAudio) {
      this.emitMediaState();
    }

    this.destroyView(serviceId);
    this.emitHibernationState();
    this.layoutViews();
    return true;
  }

  /**
   * Wakes a hibernated service, recreating its `WebContentsView` if it is currently active.
   *
   * @param serviceId - Target service ID.
   * @returns True if the service exists and was woken.
   */
  public wake(serviceId: string): boolean {
    const service = this.findService(serviceId);
    if (!service) {
      return false;
    }

    const wasSleeping = this.sleepingIds.delete(serviceId);
    if (wasSleeping) {
      this.emitHibernationState();
    }

    const managed = this.ensureViewForServiceId(serviceId);
    if (managed) {
      managed.lastActiveAt = Date.now();
    }
    this.layoutViews();
    return true;
  }

  /**
   * Sets the zoom factor for a service WebContents (clamped to 0.5–2.5).
   *
   * @param serviceId - Target service ID.
   * @param zoomFactor - Desired zoom factor (e.g. 1.0 = 100%).
   * @returns True if applied to a loaded view.
   */
  public setZoom(serviceId: string, zoomFactor: number): boolean {
    const managed = this.views.get(serviceId);
    if (!managed || managed.view.webContents.isDestroyed()) {
      return false;
    }

    const clamped = clamp(zoomFactor, 0.5, 2.5);
    managed.view.webContents.setZoomFactor(clamped);
    return true;
  }

  /**
   * Applies audio muting to a service WebContents and notifies media listeners.
   *
   * @param serviceId - Target service ID.
   * @param muted - Whether audio should be muted.
   * @returns True if applied to a loaded view.
   */
  public setAudioMuted(serviceId: string, muted: boolean): boolean {
    const managed = this.views.get(serviceId);
    if (!managed || managed.view.webContents.isDestroyed()) {
      return false;
    }

    managed.view.webContents.setAudioMuted(muted);
    this.emitMediaState();
    return true;
  }

  /**
   * Injects or replaces per-service Custom CSS inside a loaded service WebContents.
   *
   * @param serviceId - Target service ID.
   * @param css - CSS stylesheet string (empty string removes existing injected CSS).
   * @returns Promise resolving to true if applied.
   */
  public async setCustomCss(serviceId: string, css: string): Promise<boolean> {
    const managed = this.views.get(serviceId);
    if (!managed || managed.view.webContents.isDestroyed()) {
      return false;
    }

    if (managed.customCssKey) {
      try {
        await managed.view.webContents.removeInsertedCSS(managed.customCssKey);
      } catch {
        // Ignore if page navigated and invalidated the previous CSS key.
      }
      managed.customCssKey = null;
    }

    const trimmed = css.trim();
    if (trimmed.length > 0) {
      managed.customCssKey = await managed.view.webContents.insertCSS(trimmed);
    }
    return true;
  }

  /**
   * Executes Chromium find-in-page on a service WebContents and resolves match counts.
   *
   * @param serviceId - Target service ID.
   * @param text - Search query string.
   * @param options - Optional direction/case/findNext flags.
   * @returns Match count and active ordinal.
   */
  public async findInPage(
    serviceId: string,
    text: string,
    options: FindInPageOptions = {},
  ): Promise<FindInPageResult> {
    const managed = this.views.get(serviceId);
    if (!managed || managed.view.webContents.isDestroyed()) {
      return { activeMatchOrdinal: 0, matches: 0 };
    }

    const trimmed = text.trim();
    const wc = managed.view.webContents;
    if (!trimmed) {
      wc.stopFindInPage('clearSelection');
      return { activeMatchOrdinal: 0, matches: 0 };
    }

    return new Promise<FindInPageResult>((resolve) => {
      let settled = false;
      const finish = (result: FindInPageResult): void => {
        if (settled) {
          return;
        }
        settled = true;
        resolve(result);
      };

      const timeout = setTimeout(() => {
        finish({ activeMatchOrdinal: 0, matches: 0 });
      }, 250);
      if (typeof timeout.unref === 'function') {
        timeout.unref();
      }

      wc.once('found-in-page', (_event, result) => {
        clearTimeout(timeout);
        finish({
          activeMatchOrdinal: result.activeMatchOrdinal ?? 0,
          matches: result.matches ?? 0,
        });
      });

      wc.findInPage(trimmed, {
        forward: options.forward ?? true,
        findNext: options.findNext ?? false,
        matchCase: options.matchCase ?? false,
      });
    });
  }

  /**
   * Clears find-in-page highlights on a service WebContents.
   *
   * @param serviceId - Target service ID.
   * @returns True if cleared.
   */
  public stopFindInPage(serviceId: string): boolean {
    const managed = this.views.get(serviceId);
    if (!managed || managed.view.webContents.isDestroyed()) {
      return false;
    }

    managed.view.webContents.stopFindInPage('clearSelection');
    return true;
  }

  /**
   * Focuses a service WebContents and inserts canned snippet text into its active input.
   *
   * @param serviceId - Target service ID.
   * @param text - Text snippet to insert.
   * @returns Promise resolving to true if inserted.
   */
  public async insertText(serviceId: string, text: string): Promise<boolean> {
    const managed = this.views.get(serviceId);
    if (!managed || managed.view.webContents.isDestroyed()) {
      return false;
    }

    managed.view.webContents.focus();
    await managed.view.webContents.insertText(text);
    return true;
  }

  /**
   * Synchronizes loaded views with an updated AppConfig (audio mute coupling, zoom,
   * split ratio, custom CSS, and removal of deleted services).
   *
   * @param config - Latest AppConfig.
   */
  public syncWithConfig(config: AppConfig): void {
    const validIds = new Set(config.services.map((s) => s.id));
    const workspaceMuteMap = new Map(config.workspaces.map((w) => [w.id, w.isMuted]));

    Array.from(this.views.keys()).forEach((serviceId) => {
      if (!validIds.has(serviceId)) {
        this.removeService(serviceId);
      }
    });

    const activeWs = config.workspaces.find((w) => w.id === config.activeWorkspaceId);
    if (activeWs) {
      this.splitRatio = clamp(activeWs.splitRatio, MIN_SPLIT_RATIO, MAX_SPLIT_RATIO);
    }

    config.services.forEach((service) => {
      const managed = this.views.get(service.id);
      if (!managed || managed.view.webContents.isDestroyed()) {
        return;
      }

      const workspaceMuted = workspaceMuteMap.get(service.workspaceId) ?? false;
      const effectiveMuted = Boolean(service.isMuted || service.audioMuted || workspaceMuted);
      managed.view.webContents.setAudioMuted(effectiveMuted);
      managed.view.webContents.setZoomFactor(clamp(service.zoomFactor, 0.5, 2.5));
      this.setCustomCss(service.id, service.customCss).catch(() => {});
    });

    this.emitMediaState();
    this.layoutViews();
  }

  /**
   * Destroys and removes a deleted service from all internal maps and purges its
   * isolated `persist:service_<id>` session storage on disk.
   *
   * @param serviceId - Service ID to remove.
   */
  public removeService(serviceId: string): void {
    this.destroyView(serviceId);
    const hadSleep = this.sleepingIds.delete(serviceId);
    const hadAudio = this.activeAudioIds.delete(serviceId);
    this.healedBrowserGateIds.delete(serviceId);

    try {
      const serviceSession = session.fromPartition(`persist:service_${serviceId}`);
      if (typeof serviceSession?.clearStorageData === 'function') {
        serviceSession.clearStorageData().catch(() => {});
      }
    } catch {
      // Non-fatal in mocked unit test environments without a backing partition store.
    }

    if (this.activePrimaryId === serviceId) {
      this.activePrimaryId = null;
    }
    if (this.activeSecondaryId === serviceId) {
      this.activeSecondaryId = null;
    }

    if (hadSleep) {
      this.emitHibernationState();
    }
    if (hadAudio) {
      this.emitMediaState();
    }
    this.layoutViews();
  }

  /**
   * Validates that an IPC sender WebContents ID matches the live view for `serviceId`.
   *
   * @param senderId - `event.sender.id` from Electron IPC.
   * @param serviceId - Claimed service ID.
   * @returns True when the sender owns the claimed service view.
   */
  public isSenderForService(senderId: number, serviceId: string): boolean {
    const managed = this.views.get(serviceId);
    if (!managed || managed.view.webContents.isDestroyed()) {
      return false;
    }
    return managed.view.webContents.id === senderId;
  }

  /**
   * Validates the per-view notification shim nonce reported by a service preload script.
   *
   * @param serviceId - Reporting service ID.
   * @param nonce - Nonce string from `window.postMessage`.
   * @returns True if the nonce matches the live view's expected nonce.
   */
  public validateNotificationNonce(serviceId: string, nonce: string): boolean {
    const managed = this.views.get(serviceId);
    if (!managed || !nonce) {
      return false;
    }
    return managed.notifNonce === nonce;
  }

  /**
   * Returns the live WebContents for a service, or null if hibernated/unloaded.
   *
   * @param serviceId - Service ID.
   * @returns Live WebContents or null.
   */
  public getWebContents(serviceId: string): WebContents | null {
    const managed = this.views.get(serviceId);
    if (!managed || managed.view.webContents.isDestroyed()) {
      return null;
    }
    return managed.view.webContents;
  }

  /**
   * Returns the opposite split-pane WebContents relative to `sourceServiceId`, or null
   * if Split View is inactive or the other pane is hibernated.
   *
   * @param sourceServiceId - Originating pane's service ID.
   * @returns Target split-pane WebContents or null.
   */
  public getOtherSplitWebContents(sourceServiceId: string): WebContents | null {
    if (!this.activePrimaryId || !this.activeSecondaryId) {
      return null;
    }

    let otherId: string | null = null;
    if (sourceServiceId === this.activePrimaryId) {
      otherId = this.activeSecondaryId;
    } else if (sourceServiceId === this.activeSecondaryId) {
      otherId = this.activePrimaryId;
    }

    if (!otherId || this.sleepingIds.has(otherId)) {
      return null;
    }
    return this.getWebContents(otherId);
  }

  /**
   * Returns whether a service currently has a live (non-hibernated) WebContentsView.
   *
   * @param serviceId - Service ID.
   * @returns True when loaded in memory.
   */
  public isLoaded(serviceId: string): boolean {
    return this.views.has(serviceId);
  }

  /**
   * Returns the last active timestamp (ms) for a loaded service, or null if unloaded.
   *
   * @param serviceId - Service ID.
   * @returns Timestamp in ms or null.
   */
  public getLastActiveAt(serviceId: string): number | null {
    return this.views.get(serviceId)?.lastActiveAt ?? null;
  }

  /**
   * Returns currently visible service IDs (primary and optional secondary split pane).
   *
   * @returns Array of active service IDs.
   */
  public getActiveServiceIds(): string[] {
    return [this.activePrimaryId, this.activeSecondaryId].filter((id): id is string => Boolean(id));
  }

  /**
   * Returns all currently hibernated service IDs.
   *
   * @returns Array of sleeping service IDs.
   */
  public getSleepingIds(): string[] {
    return Array.from(this.sleepingIds);
  }

  /**
   * Returns the current HibernationMap (`{ [serviceId]: true }`) for IPC broadcast.
   *
   * @returns HibernationMap object.
   */
  public getHibernationMap(): HibernationMap {
    const map: HibernationMap = {};
    this.sleepingIds.forEach((id) => {
      map[id] = true;
    });
    return map;
  }

  /**
   * Returns all service IDs currently playing audio or in an active call.
   *
   * @returns Array of service IDs with active audio playback.
   */
  public getActiveAudioIds(): string[] {
    return Array.from(this.activeAudioIds);
  }

  /**
   * Returns the current MediaStateMap (`{ [serviceId]: { isAudible, isMuted } }`).
   *
   * @returns MediaStateMap object.
   */
  public getMediaStateMap(): MediaStateMap {
    const map: MediaStateMap = {};
    this.views.forEach((managed, serviceId) => {
      const wc = managed.view.webContents;
      const isMuted =
        !wc.isDestroyed() && typeof wc.isAudioMuted === 'function' ? wc.isAudioMuted() : false;
      map[serviceId] = {
        isAudible: this.activeAudioIds.has(serviceId),
        isMuted,
      };
    });
    return map;
  }

  /** Destroys all managed views on application shutdown. */
  public destroyAll(): void {
    Array.from(this.views.keys()).forEach((serviceId) => {
      this.destroyView(serviceId);
    });
    this.attachedIds.clear();
  }

  /** Emits the latest HibernationMap to subscribers. */
  private emitHibernationState(): void {
    this.onHibernationChanged?.(this.getHibernationMap());
  }

  /** Emits the latest MediaStateMap to subscribers. */
  private emitMediaState(): void {
    this.onMediaStateChanged?.(this.getMediaStateMap());
  }

  /**
   * Ensures a `WebContentsView` exists for the given service ID, creating and securing
   * it with an isolated `persist:service_<id>` partition if not yet loaded.
   *
   * @param serviceId - Target service ID.
   * @returns ManagedView record or null if service does not exist in config.
   */
  private ensureViewForServiceId(serviceId: string): ManagedView | null {
    const existing = this.views.get(serviceId);
    if (existing && !existing.view.webContents.isDestroyed()) {
      return existing;
    }

    const service = this.findService(serviceId);
    if (!service) {
      return null;
    }

    const config = this.getConfig();
    const recipe = resolveEffectiveRecipe(service);
    const workspace = config.workspaces.find((w) => w.id === service.workspaceId);
    const partition = `persist:service_${service.id}`;
    const notifNonce = crypto.randomBytes(16).toString('hex');

    const serviceSession = session.fromPartition(partition);
    configureSessionSecurity(serviceSession, {
      serviceId: service.id,
      serviceName: service.name,
      stripElectronFromUA: recipe.stripElectronFromUA,
      downloadsDir: this.downloadsDir,
      getAutoSubfolderDownloads: () => this.getConfig().settings.autoSubfolderDownloads,
      onDownloadUpdated: (record) => {
        this.onDownloadUpdated?.(record);
      },
      onDownloadCompleted: (record, serviceName) => {
        try {
          this.clipboardBridge.addFile(record.filePath, {
            sourceServiceId: record.serviceId,
            sourceName: serviceName,
          });
        } catch {
          // Non-fatal if downloaded file was immediately moved by user.
        }
      },
    });

    const view = new WebContentsView({
      webPreferences: {
        partition,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        spellcheck: config.settings.spellcheckEnabled,
        preload: this.servicePreloadPath,
        additionalArguments: [
          `--onechat-service-id=${service.id}`,
          `--onechat-recipe-id=${recipe.id}`,
          `--onechat-notif-nonce=${notifNonce}`,
        ],
      },
    });

    const { webContents } = view;
    if (recipe.stripElectronFromUA) {
      webContents.setUserAgent(sanitizeUserAgent(webContents.getUserAgent()));
    }

    attachWebContentsGuards(webContents, {
      serviceUrl: service.url,
      allowedAuthHosts: recipe.allowedAuthHosts,
      partition,
      stripElectronFromUA: recipe.stripElectronFromUA,
    });

    const detachContextMenu = attachContextMenu(webContents, {
      hasSplitPane: () => Boolean(this.getOtherSplitWebContents(service.id)),
      onCopyPhoto: (x, y) => {
        this.clipboardBridge.copyImageFromView(webContents, x, y, {
          pinToShelf: false,
          sourceServiceId: service.id,
          sourceName: service.name,
        });
      },
      onSendPhotoToSplit: (x, y) => {
        const targetWc = this.getOtherSplitWebContents(service.id);
        this.clipboardBridge.copyImageFromView(webContents, x, y, {
          pinToShelf: false,
          forwardToWc: targetWc,
          sourceServiceId: service.id,
          sourceName: service.name,
        });
      },
      onPinPhotoToShelf: (x, y) => {
        this.clipboardBridge.copyImageFromView(webContents, x, y, {
          pinToShelf: true,
          sourceServiceId: service.id,
          sourceName: service.name,
        });
      },
    });

    const detachShortcuts = this.onShortcutCommand
      ? attachShortcutListener(webContents, this.onShortcutCommand)
      : () => {};

    const managed: ManagedView = {
      serviceId: service.id,
      view,
      notifNonce,
      customCssKey: null,
      lastActiveAt: Date.now(),
      detachContextMenu,
      detachShortcuts,
    };

    const effectiveMuted = Boolean(service.isMuted || service.audioMuted || workspace?.isMuted);
    webContents.setAudioMuted(effectiveMuted);
    webContents.setZoomFactor(clamp(service.zoomFactor, 0.5, 2.5));

    webContents.on('media-started-playing', () => {
      if (!this.activeAudioIds.has(service.id)) {
        this.activeAudioIds.add(service.id);
        this.emitMediaState();
      }
    });

    webContents.on('media-paused', () => {
      if (this.activeAudioIds.delete(service.id)) {
        this.emitMediaState();
      }
    });

    webContents.on('dom-ready', () => {
      webContents.executeJavaScript(buildNotificationShimScript(notifNonce)).catch(() => {});
      webContents
        .executeJavaScript(buildWhatsAppGateHealerScript())
        .then(async (needsHeal) => {
          if (
            !needsHeal ||
            service.recipeId !== 'whatsapp' ||
            this.healedBrowserGateIds.has(service.id) ||
            webContents.isDestroyed()
          ) {
            return;
          }
          this.healedBrowserGateIds.add(service.id);
          try {
            await serviceSession.clearStorageData({
              storages: ['serviceworkers', 'cachestorage'],
            });
            if (typeof serviceSession.clearCache === 'function') {
              await serviceSession.clearCache();
            }
          } catch {
            // Proceed with hard reload even if partial storage clear fails.
          }
          if (!webContents.isDestroyed()) {
            webContents.reloadIgnoringCache();
          }
        })
        .catch(() => {});
      const latest = this.findService(service.id);
      if (latest) {
        const latestWs = this.getConfig().workspaces.find((w) => w.id === latest.workspaceId);
        webContents.setAudioMuted(
          Boolean(latest.isMuted || latest.audioMuted || latestWs?.isMuted),
        );
        webContents.setZoomFactor(clamp(latest.zoomFactor, 0.5, 2.5));
        if (latest.customCss.trim().length > 0) {
          this.setCustomCss(service.id, latest.customCss).catch(() => {});
        }
      }
    });

    this.views.set(service.id, managed);

    if (isSafeHttpUrl(service.url)) {
      webContents.loadURL(service.url).catch(() => {});
    }

    return managed;
  }

  /** Applies visibility, z-order overlay suspension, and split-pane bounds to all views. */
  private layoutViews(): void {
    if (this.mainWindow.isDestroyed()) {
      return;
    }

    const { contentView } = this.mainWindow;
    const hideAll = this.overlayActive || this.forceHidden;

    if (hideAll) {
      this.views.forEach((managed, serviceId) => {
        managed.view.setVisible(false);
        managed.view.setBounds({
          x: 0,
          y: 0,
          width: 0,
          height: 0,
        });
        if (this.attachedIds.has(serviceId)) {
          contentView.removeChildView(managed.view);
          this.attachedIds.delete(serviceId);
        }
      });
      return;
    }

    const hasSplit = Boolean(this.activePrimaryId && this.activeSecondaryId);
    let primary: ViewportBounds;
    let secondary: ViewportBounds | null;

    if (hasSplit && this.explicitSecondaryBounds) {
      primary = {
        x: Math.max(0, Math.round(this.viewport.x)),
        y: Math.max(0, Math.round(this.viewport.y)),
        width: Math.max(0, Math.round(this.viewport.width)),
        height: Math.max(0, Math.round(this.viewport.height)),
      };
      secondary = {
        x: Math.max(0, Math.round(this.explicitSecondaryBounds.x)),
        y: Math.max(0, Math.round(this.explicitSecondaryBounds.y)),
        width: Math.max(0, Math.round(this.explicitSecondaryBounds.width)),
        height: Math.max(0, Math.round(this.explicitSecondaryBounds.height)),
      };
    } else {
      const computed = calculatePaneBounds(this.viewport, this.splitRatio, hasSplit);
      primary = computed.primary;
      secondary = computed.secondary;
    }

    const visibleBounds = new Map<string, ViewportBounds>();
    if (this.activePrimaryId && !this.sleepingIds.has(this.activePrimaryId)) {
      visibleBounds.set(this.activePrimaryId, primary);
    }
    if (this.activeSecondaryId && secondary && !this.sleepingIds.has(this.activeSecondaryId)) {
      visibleBounds.set(this.activeSecondaryId, secondary);
    }

    this.views.forEach((managed, serviceId) => {
      const targetBounds = visibleBounds.get(serviceId);
      if (targetBounds && targetBounds.width > 0 && targetBounds.height > 0) {
        if (!this.attachedIds.has(serviceId)) {
          contentView.addChildView(managed.view);
          this.attachedIds.add(serviceId);
        }
        managed.view.setBounds(targetBounds);
        managed.view.setVisible(true);
      } else {
        managed.view.setVisible(false);
        managed.view.setBounds({
          x: 0,
          y: 0,
          width: 0,
          height: 0,
        });
        if (this.attachedIds.has(serviceId)) {
          contentView.removeChildView(managed.view);
          this.attachedIds.delete(serviceId);
        }
      }
    });
  }

  /** Detaches and destroys a single service view from memory. */
  private destroyView(serviceId: string): void {
    const managed = this.views.get(serviceId);
    if (!managed) {
      return;
    }

    managed.detachContextMenu();
    managed.detachShortcuts();
    managed.view.setVisible(false);
    if (!this.mainWindow.isDestroyed() && this.attachedIds.has(serviceId)) {
      this.mainWindow.contentView.removeChildView(managed.view);
    }
    this.attachedIds.delete(serviceId);
    this.views.delete(serviceId);

    const wc = managed.view.webContents;
    if (!wc.isDestroyed()) {
      wc.close();
    }
  }

  /** Looks up a ServiceInstance by ID from the live AppConfig. */
  private findService(serviceId: string): ServiceInstance | undefined {
    return this.getConfig().services.find((service) => service.id === serviceId);
  }
}
