import crypto from 'crypto';
import { BrowserWindow, WebContents, WebContentsView, nativeTheme, session } from 'electron';
import {
  AppConfig,
  COMMON_SSO_AUTH_HOSTS,
  DesktopLoginQrSnapshot,
  DownloadRecord,
  FindInPageOptions,
  FindInPageResult,
  HibernationMap,
  InternalUrlRoutedPayload,
  MediaStateMap,
  ServiceInstance,
  ServiceLoadFailureInfo,
  ServiceLoadPhaseId,
  ShortcutCommand,
  TileLayoutPreset,
  ViewportBounds,
  isSafeHttpUrl,
  resolveEffectiveProxy,
  resolveEffectiveRecipe,
  resolveServicePartition,
} from '@onechat/shared';
import { ClipboardBridge } from './clipboard-bridge';
import { insertDraftFile, insertDraftText } from './draft-insertion';
import {
  buildCompactPaneAdaptationScript,
  isNativeResponsiveRecipe,
  shouldUseCompactPane,
} from './compact-css';
import { attachContextMenu } from './context-menu';
import type { PermissionStore } from './permission-store';
import type { ProxyManager } from './proxy-manager';
import {
  DisplayMediaRequestHandler,
  PermissionPromptHandler,
  attachWebContentsGuards,
  configureSessionSecurity,
  isAllowedInternalNavigation,
  sanitizeUserAgent,
} from './security';
import { attachShortcutListener } from './shortcuts';
import { matchInternalServiceForUrl } from './url-router';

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

/** Calculated bounds for up to 3 tiled panes inside the viewport. */
export interface TileBoundsResult {
  primary: ViewportBounds;
  secondary: ViewportBounds | null;
  tertiary: ViewportBounds | null;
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
  onInternalUrlRouted?: (payload: InternalUrlRoutedPayload) => void;
  onServiceLoadFailureChanged?: (
    serviceId: string,
    failed: boolean,
    reason?: ServiceLoadFailureReason,
  ) => void;
  onServiceLoadingChanged?: (serviceId: string, loading: boolean) => void;
  /** Fires as a page load advances so the shell can show a real progress bar. */
  onServiceLoadPhaseChanged?: (serviceId: string, phase: ServiceLoadPhase) => void;
  /** Fires when the user clicks or types inside a service pane (its webContents gains focus). */
  onServiceFocused?: (serviceId: string) => void;
  /** Fires when a service page announces favicons so the shell can cache a real app icon. */
  onServiceFaviconUpdated?: (serviceId: string, faviconUrls: string[], partition: string) => void;
  permissionStore?: PermissionStore;
  promptPermission?: PermissionPromptHandler;
  onDisplayMediaRequest?: DisplayMediaRequestHandler;
  proxyManager?: ProxyManager;
}

/** Coarse page-load stages reported to the shell renderer. */
export type ServiceLoadPhase = ServiceLoadPhaseId;

/** Classified reason a service page failed to load. */
export type ServiceLoadFailureReason = ServiceLoadFailureInfo;

/**
 * Maps a Chromium net error code (negative) or HTTP status (positive) to a user-facing reason kind.
 *
 * @param code - `did-fail-load` errorCode or HTTP status code.
 * @param description - Raw Chromium error description (e.g. `ERR_INTERNET_DISCONNECTED`).
 * @returns Classified failure reason.
 */
export function classifyLoadFailure(code: number, description = ''): ServiceLoadFailureReason {
  const desc = description || String(code);
  let kind: ServiceLoadFailureReason['kind'] = 'unknown';
  if (code > 0) {
    kind = 'http';
  } else if (code === -106 || code === -21 || /INTERNET_DISCONNECTED|NETWORK_CHANGED/.test(desc)) {
    kind = 'offline';
  } else if (code === -105 || code === -137 || /NAME_NOT_RESOLVED|NAME_RESOLUTION/.test(desc)) {
    kind = 'dns';
  } else if (code === -7 || code === -118 || /TIMED_OUT/.test(desc)) {
    kind = 'timeout';
  } else if (code === -20 || code === -27 || code === -301 || /BLOCKED/.test(desc)) {
    kind = 'blocked';
  } else if (
    code === -130 ||
    code === -111 ||
    code === -115 ||
    code === -336 ||
    /PROXY|TUNNEL_CONNECTION/.test(desc)
  ) {
    kind = 'proxy';
  } else if ((code <= -200 && code > -300) || /CERT|SSL/.test(desc)) {
    kind = 'certificate';
  }
  return { kind, code, description: desc };
}

interface ManagedView {
  serviceId: string;
  /** True once a main-frame load failed during the current navigation cycle. */
  failedThisLoad?: boolean;
  partition: string;
  view: WebContentsView;
  notifNonce: string;
  customCssKey: string | null;
  appliedCompact?: 'en' | 'vi' | false;
  loadFailed?: boolean;
  loading?: boolean;
  crashed?: boolean;
  lastPaneWidth?: number;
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

function boundsEqual(a: ViewportBounds | undefined, b: ViewportBounds): boolean {
  return Boolean(a && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height);
}

function resolveSurfaceBackgroundColor(theme: AppConfig['settings']['theme']): string {
  if (theme === 'dark') {
    return '#0c1017';
  }
  if (theme === 'light') {
    return '#f4f6fa';
  }
  const shouldUseDark = Boolean(nativeTheme && nativeTheme.shouldUseDarkColors);
  return shouldUseDark ? '#0c1017' : '#f4f6fa';
}

/**
 * Computes exact integer pixel bounds for 1-to-3 tiled panes across all supported
 * `TileLayoutPreset` modes, reserving `SPLIT_DIVIDER_PX` (4px) between adjacent panes.
 *
 * @param viewport - Renderer `#chat-viewport` bounds in window coordinates.
 * @param layout - Active tile layout preset (`single`, `2-col`, `2-row`, `3-col`,
 *   `main-left-2`, `main-right-2`, or `2-top-1-bottom`).
 * @param primaryRatio - Primary split ratio in `[0.2, 0.8]`.
 * @param secondaryRatio - Secondary split ratio in `[0.2, 0.8]` (defaults to `0.5`).
 * @returns Non-overlapping integer bounds for primary, secondary, and tertiary panes.
 */
export function calculateTileBounds(
  viewport: ViewportBounds,
  layout: TileLayoutPreset,
  primaryRatio: number,
  secondaryRatio = 0.5,
): TileBoundsResult {
  const x = Math.max(0, Math.round(viewport.x));
  const y = Math.max(0, Math.round(viewport.y));
  const width = Math.max(0, Math.round(viewport.width));
  const height = Math.max(0, Math.round(viewport.height));

  if (layout === 'single') {
    return {
      primary: {
        x,
        y,
        width,
        height,
      },
      secondary: null,
      tertiary: null,
    };
  }

  const r1 = clamp(primaryRatio, MIN_SPLIT_RATIO, MAX_SPLIT_RATIO);
  const r2 = clamp(secondaryRatio, MIN_SPLIT_RATIO, MAX_SPLIT_RATIO);

  if (layout === '2-col') {
    const usableW = Math.max(0, width - SPLIT_DIVIDER_PX);
    const leftW = Math.round(usableW * r1);
    const rightW = Math.max(0, usableW - leftW);
    return {
      primary: {
        x,
        y,
        width: leftW,
        height,
      },
      secondary: {
        x: x + leftW + SPLIT_DIVIDER_PX,
        y,
        width: rightW,
        height,
      },
      tertiary: null,
    };
  }

  if (layout === '2-row') {
    const usableH = Math.max(0, height - SPLIT_DIVIDER_PX);
    const topH = Math.round(usableH * r1);
    const bottomH = Math.max(0, usableH - topH);
    return {
      primary: {
        x,
        y,
        width,
        height: topH,
      },
      secondary: {
        x,
        y: y + topH + SPLIT_DIVIDER_PX,
        width,
        height: bottomH,
      },
      tertiary: null,
    };
  }

  if (layout === '3-col') {
    const usableW = Math.max(0, width - SPLIT_DIVIDER_PX * 2);
    const w1 = Math.round(usableW * r1);
    const remainingW = Math.max(0, usableW - w1);
    const w2 = Math.round(remainingW * r2);
    const w3 = Math.max(0, remainingW - w2);
    return {
      primary: {
        x,
        y,
        width: w1,
        height,
      },
      secondary: {
        x: x + w1 + SPLIT_DIVIDER_PX,
        y,
        width: w2,
        height,
      },
      tertiary: {
        x: x + w1 + SPLIT_DIVIDER_PX + w2 + SPLIT_DIVIDER_PX,
        y,
        width: w3,
        height,
      },
    };
  }

  const usableW = Math.max(0, width - SPLIT_DIVIDER_PX);
  const usableH = Math.max(0, height - SPLIT_DIVIDER_PX);
  const topH = Math.round(usableH * r2);
  const bottomH = Math.max(0, usableH - topH);

  if (layout === 'main-left-2') {
    const mainW = Math.round(usableW * r1);
    const sideW = Math.max(0, usableW - mainW);
    const sideX = x + mainW + SPLIT_DIVIDER_PX;
    return {
      primary: {
        x,
        y,
        width: mainW,
        height,
      },
      secondary: {
        x: sideX,
        y,
        width: sideW,
        height: topH,
      },
      tertiary: {
        x: sideX,
        y: y + topH + SPLIT_DIVIDER_PX,
        width: sideW,
        height: bottomH,
      },
    };
  }

  if (layout === '2-top-1-bottom') {
    const leftW = Math.round(usableW * r1);
    const rightW = Math.max(0, usableW - leftW);
    return {
      primary: {
        x,
        y,
        width: leftW,
        height: topH,
      },
      secondary: {
        x: x + leftW + SPLIT_DIVIDER_PX,
        y,
        width: rightW,
        height: topH,
      },
      tertiary: {
        x,
        y: y + topH + SPLIT_DIVIDER_PX,
        width,
        height: bottomH,
      },
    };
  }

  // 'main-right-2': stacked secondary/tertiary on left, primary full-height on right.
  const mainW = Math.round(usableW * r1);
  const sideW = Math.max(0, usableW - mainW);
  return {
    primary: {
      x: x + sideW + SPLIT_DIVIDER_PX,
      y,
      width: mainW,
      height,
    },
    secondary: {
      x,
      y,
      width: sideW,
      height: topH,
    },
    tertiary: {
      x,
      y: y + topH + SPLIT_DIVIDER_PX,
      width: sideW,
      height: bottomH,
    },
  };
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
  const result = calculateTileBounds(viewport, hasSplit ? '2-col' : 'single', splitRatio);
  return {
    primary: result.primary,
    secondary: result.secondary,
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

interface LoginQrInspectionResult {
  rect?: { x: number; y: number; width: number; height: number };
  directDataUrl?: string;
  pairingCode?: string;
  pageUrl?: string;
}

/**
 * Builds a defensive main-world script that locates any visible square-ish login QR element
 * (`canvas`, `img`, `svg`, `[data-ref]`, `[class*="qr" i]`) and any WhatsApp 8-character
 * phone-linking pairing code inside a service view.
 *
 * @returns JavaScript expression resolving to a `LoginQrInspectionResult`.
 */
export function buildLoginQrInspectionScript(): string {
  return `(function() {
  try {
    var result = { pageUrl: typeof location !== 'undefined' ? location.href : undefined };
    var selectors = [
      'canvas',
      'img[src^="data:image"]',
      'img[class*="qr" i]',
      '[data-ref] canvas',
      '[data-ref]',
      '[data-testid*="qr" i]',
      '[class*="qr" i]',
      'svg'
    ];
    var seen = [];
    var candidates = [];

    for (var s = 0; s < selectors.length; s += 1) {
      var list = document.querySelectorAll(selectors[s]);
      for (var i = 0; i < list.length; i += 1) {
        var el = list[i];
        if (seen.indexOf(el) !== -1) { continue; }
        seen.push(el);
        var tag = (el.tagName || '').toLowerCase();
        var cls = typeof el.className === 'string' ? el.className : '';
        var testId = el.getAttribute ? (el.getAttribute('data-testid') || '') : '';
        var hasQrHint = /qr/i.test(cls) || /qr/i.test(testId) ||
          Boolean(el.getAttribute && el.getAttribute('data-ref')) ||
          Boolean(el.closest && el.closest('[data-ref], [class*="qr" i], [data-testid*="qr" i]'));

        var rect = typeof el.getBoundingClientRect === 'function'
          ? el.getBoundingClientRect()
          : { left: 0, top: 0, width: 0, height: 0 };
        var style = typeof getComputedStyle === 'function' ? getComputedStyle(el) : null;
        var hidden = style && (
          style.display === 'none' ||
          style.visibility === 'hidden' ||
          style.opacity === '0'
        );

        var w = rect.width;
        var h = rect.height;
        var isVisibleRect = !hidden && w >= 80 && h >= 80 && w <= 900 && h <= 900;
        var ratio = isVisibleRect ? Math.min(w, h) / Math.max(w, h) : 0;

        var directDataUrl = undefined;
        if (tag === 'canvas' && el.width >= 80 && el.height >= 80) {
          var cRatio = Math.min(el.width, el.height) / Math.max(el.width, el.height);
          if (cRatio >= 0.72) {
            try {
              var png = el.toDataURL('image/png');
              if (typeof png === 'string' && png.indexOf('data:image/') === 0 && png.length > 100) {
                directDataUrl = png;
              }
            } catch (_) {}
          }
        } else if (tag === 'img' && typeof el.src === 'string' && el.src.indexOf('data:image/') === 0) {
          var nw = el.naturalWidth || w;
          var nh = el.naturalHeight || h;
          if (nw >= 80 && nh >= 80) {
            var iRatio = Math.min(nw, nh) / Math.max(nw, nh);
            if (iRatio >= 0.72) {
              directDataUrl = el.src;
            }
          }
        }

        if ((isVisibleRect && ratio >= 0.72) || directDataUrl) {
          var score = 0;
          if (hasQrHint) { score += 40; }
          if (tag === 'canvas') { score += 30; }
          else if (tag === 'img') { score += 28; }
          else if (tag === 'svg') { score += 15; }
          if (directDataUrl) { score += 25; }
          if (isVisibleRect) { score += 10; }
          if (w >= 140 && w <= 420) { score += 10; }
          candidates.push({
            score: score,
            rect: isVisibleRect
              ? {
                  x: Math.max(0, Math.floor(rect.left - 12)),
                  y: Math.max(0, Math.floor(rect.top - 12)),
                  width: Math.ceil(w + 24),
                  height: Math.ceil(h + 24)
                }
              : undefined,
            directDataUrl: directDataUrl
          });
        }
      }
    }

    candidates.sort(function(a, b) { return b.score - a.score; });
    if (candidates.length > 0) {
      if (candidates[0].rect) {
        result.rect = candidates[0].rect;
      }
      if (candidates[0].directDataUrl) {
        result.directDataUrl = candidates[0].directDataUrl;
      }
    }

    var linkCodeEl = document.querySelector('[data-link-code], [data-testid*="link-code" i]');
    if (linkCodeEl) {
      var attrCode = linkCodeEl.getAttribute('data-link-code') || linkCodeEl.textContent || '';
      var cleanedAttr = attrCode.replace(/[^A-Za-z0-9-]/g, '').trim();
      if (cleanedAttr.length >= 8 && cleanedAttr.length <= 16) {
        result.pairingCode = cleanedAttr;
      }
    }

    if (!result.pairingCode && document.body && document.body.innerText) {
      var bodyText = document.body.innerText;
      if (/(?:link with phone|enter code|linking code|pairing code|whatsapp)/i.test(bodyText)) {
        var codeMatch = bodyText.match(/\\b([A-Z0-9]{4}-[A-Z0-9]{4})\\b/);
        if (codeMatch && codeMatch[1]) {
          result.pairingCode = codeMatch[1];
        }
      }
    }

    return result;
  } catch (_) {
    return {};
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

  private readonly onInternalUrlRouted?: (payload: InternalUrlRoutedPayload) => void;

  private readonly onServiceLoadFailureChanged?: (
    serviceId: string,
    failed: boolean,
    reason?: ServiceLoadFailureReason,
  ) => void;

  private readonly onServiceLoadingChanged?: (serviceId: string, loading: boolean) => void;

  private readonly onServiceLoadPhaseChanged?: (serviceId: string, phase: ServiceLoadPhase) => void;

  private readonly onServiceFocused?: (serviceId: string) => void;

  private readonly onServiceFaviconUpdated?: (
    serviceId: string,
    faviconUrls: string[],
    partition: string,
  ) => void;

  /** Service ids visible in any pane after the previous `activate()` call. */
  private previouslyVisibleIds = new Set<string>();

  private readonly permissionStore?: PermissionStore;

  private readonly promptPermission?: PermissionPromptHandler;

  private readonly onDisplayMediaRequest?: DisplayMediaRequestHandler;

  private readonly proxyManager?: ProxyManager;

  private readonly views = new Map<string, ManagedView>();

  private readonly lastAppliedBounds = new Map<string, ViewportBounds>();

  private readonly attachedIds = new Set<string>();

  private readonly sleepingIds = new Set<string>();

  /** True until the renderer has been told which apps were put to sleep at startup. */
  private startupSleepPending = false;

  private readonly activeAudioIds = new Set<string>();

  private readonly healedBrowserGateIds = new Set<string>();

  private readonly crashRecoveryHistory = new Map<string, number[]>();

  private restoreRepaintTimer: NodeJS.Timeout | null = null;

  private activePrimaryId: string | null = null;

  private activeSecondaryId: string | null = null;

  private activeTertiaryId: string | null = null;

  private tileLayout: TileLayoutPreset = 'single';

  private splitRatio = 0.5;

  private secondarySplitRatio = 0.5;

  private viewport: ViewportBounds = {
    x: 68,
    y: 70,
    width: 1000,
    height: 700,
  };

  private explicitSecondaryBounds: ViewportBounds | null = null;

  private explicitTertiaryBounds: ViewportBounds | null = null;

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
    this.onInternalUrlRouted = options.onInternalUrlRouted;
    this.onServiceLoadFailureChanged = options.onServiceLoadFailureChanged;
    this.onServiceLoadingChanged = options.onServiceLoadingChanged;
    this.onServiceLoadPhaseChanged = options.onServiceLoadPhaseChanged;
    this.onServiceFocused = options.onServiceFocused;
    this.onServiceFaviconUpdated = options.onServiceFaviconUpdated;
    this.permissionStore = options.permissionStore;
    this.promptPermission = options.promptPermission;
    this.onDisplayMediaRequest = options.onDisplayMediaRequest;
    this.proxyManager = options.proxyManager;
  }

  /**
   * Updates viewport bounds reported by the renderer's `ResizeObserver`.
   * Accepts either a single `#chat-viewport` rectangle (automatically split via
   * `calculateTileBounds` when tiling is active) or explicit primary/secondary/tertiary rects.
   *
   * @param primary - Primary pane or combined viewport bounds (or null to hide).
   * @param secondary - Optional explicit secondary split-pane bounds.
   * @param tertiary - Optional explicit tertiary tile-pane bounds.
   */
  public setBounds(
    primary: ViewportBounds | null,
    secondary: ViewportBounds | null = null,
    tertiary: ViewportBounds | null = null,
  ): void {
    if (!primary) {
      this.viewport = {
        x: 0,
        y: 0,
        width: 0,
        height: 0,
      };
      this.explicitSecondaryBounds = null;
      this.explicitTertiaryBounds = null;
      this.layoutViews();
      return;
    }

    if ((primary.width <= 0 || primary.height <= 0) && this.isWindowHiddenOrMinimized()) {
      // Preserve last valid bounds while minimized/hidden on Windows so restoring
      // from taskbar does not clobber pane rects or detach native child views.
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
    this.explicitTertiaryBounds = tertiary
      ? {
          x: tertiary.x,
          y: tertiary.y,
          width: tertiary.width,
          height: tertiary.height,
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
    if (!active && !this.forceHidden) {
      this.invalidateActiveViews();
    }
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
   * Recovers crashed active panes and forces a Chromium Viz compositor repaint
   * after the window is restored from taskbar/tray, system sleep, or a GPU reset.
   */
  public handleWindowRestored(): void {
    if (this.mainWindow.isDestroyed() || this.overlayActive || this.forceHidden) {
      return;
    }

    this.getVisibleNonSleepingIds().forEach((serviceId) => {
      const managed = this.views.get(serviceId);
      if (managed && ViewManager.isManagedViewCrashed(managed)) {
        this.recoverCrashedView(serviceId);
      }
    });

    this.layoutViews();
    this.invalidateActiveViews();

    if (this.restoreRepaintTimer) {
      clearTimeout(this.restoreRepaintTimer);
    }
    this.restoreRepaintTimer = setTimeout(() => {
      this.restoreRepaintTimer = null;
      if (
        this.mainWindow.isDestroyed() ||
        this.overlayActive ||
        this.forceHidden ||
        this.isWindowHiddenOrMinimized()
      ) {
        return;
      }
      this.nudgeAndInvalidateActiveViews();
    }, 120);
    if (typeof this.restoreRepaintTimer.unref === 'function') {
      this.restoreRepaintTimer.unref();
    }
  }

  /**
   * Applies the persisted `startupLoadMode` before the renderer activates its first workspace:
   * marks every app that should not load at startup as sleeping. Call once, right after creation.
   */
  public applyStartupLoadMode(): void {
    const config = this.getConfig();
    const mode = config.settings.startupLoadMode ?? 'visible';
    if (mode === 'visible') {
      return;
    }
    const activeWs = config.workspaces.find((w) => w.id === config.activeWorkspaceId);
    const awakeId = mode === 'main' ? activeWs?.activeServiceId : null;
    config.services.forEach((service) => {
      if (service.id !== awakeId) {
        this.sleepingIds.add(service.id);
      }
    });
    // Treat the restored panes as already shown, so the first activate() does not auto-wake them.
    this.previouslyVisibleIds = new Set(
      [activeWs?.activeServiceId, activeWs?.splitServiceId, activeWs?.tertiaryServiceId].filter(
        (id): id is string => Boolean(id),
      ),
    );
    this.startupSleepPending = this.sleepingIds.size > 0;
  }

  /**
   * Activates primary and optional secondary/tertiary tiled services and updates layout.
   * Services currently in `sleepingIds` remain hibernated so the renderer can display
   * its "Service is Hibernating — Wake Now" card until `wake()` is invoked.
   *
   * @param primaryId - Service ID for the primary pane.
   * @param secondaryId - Optional service ID for the secondary pane.
   * @param tertiaryIdOrSplitRatio - Optional tertiary pane ID (or legacy numeric splitRatio).
   * @param splitRatio - Optional primary split ratio override.
   */
  public activate(
    primaryId: string | null,
    secondaryId: string | null = null,
    tertiaryIdOrSplitRatio?: string | number | null,
    splitRatio?: number,
  ): void {
    const resolvedTertiary =
      typeof tertiaryIdOrSplitRatio === 'string' ? tertiaryIdOrSplitRatio : null;
    const explicitRatio =
      typeof tertiaryIdOrSplitRatio === 'number' ? tertiaryIdOrSplitRatio : splitRatio;

    this.activePrimaryId = primaryId;
    this.activeSecondaryId = secondaryId && secondaryId !== primaryId ? secondaryId : null;
    this.activeTertiaryId =
      resolvedTertiary &&
      resolvedTertiary !== primaryId &&
      resolvedTertiary !== this.activeSecondaryId
        ? resolvedTertiary
        : null;

    const config = this.getConfig();
    const activeWs = config.workspaces.find((w) => w.id === config.activeWorkspaceId);
    if (typeof explicitRatio === 'number' && Number.isFinite(explicitRatio)) {
      this.splitRatio = clamp(explicitRatio, MIN_SPLIT_RATIO, MAX_SPLIT_RATIO);
    } else if (activeWs) {
      this.splitRatio = clamp(activeWs.splitRatio, MIN_SPLIT_RATIO, MAX_SPLIT_RATIO);
    }

    if (activeWs) {
      this.secondarySplitRatio = clamp(
        activeWs.secondarySplitRatio ?? 0.5,
        MIN_SPLIT_RATIO,
        MAX_SPLIT_RATIO,
      );
      this.tileLayout = activeWs.tileLayout ?? 'single';
    }

    const now = Date.now();
    const visibleIds = [this.activePrimaryId, this.activeSecondaryId, this.activeTertiaryId].filter(
      (id): id is string => Boolean(id),
    );

    // A sleeping app that is newly placed into a visible pane wakes automatically, so users never
    // stare at a "sleeping" card in a pane they just chose. A pane the user explicitly put to sleep
    // while it was already visible stays asleep until it is shown again or woken manually.
    let wokeAny = false;
    visibleIds.forEach((serviceId) => {
      if (!this.previouslyVisibleIds.has(serviceId) && this.sleepingIds.delete(serviceId)) {
        wokeAny = true;
      }
    });
    // Idle time counts from when an app leaves the screen, not from when it was opened.
    this.previouslyVisibleIds.forEach((serviceId) => {
      const managed = this.views.get(serviceId);
      if (managed) {
        managed.lastActiveAt = now;
      }
    });
    this.previouslyVisibleIds = new Set(visibleIds);
    if (wokeAny || this.startupSleepPending) {
      this.startupSleepPending = false;
      this.emitHibernationState();
    }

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
    if (!this.overlayActive && !this.forceHidden && this.activePrimaryId) {
      const primaryWc = this.getWebContents(this.activePrimaryId);
      if (primaryWc && typeof primaryWc.focus === 'function') {
        primaryWc.focus();
      }
    }
  }

  /**
   * Brings keyboard focus to a specific currently-visible service pane (primary, secondary,
   * or tertiary) and invalidates visible panes so split views never stay blank after restore.
   *
   * @param serviceId - Target service ID to focus.
   */
  public focusService(serviceId: string): void {
    if (this.mainWindow.isDestroyed() || this.overlayActive || this.forceHidden) {
      return;
    }
    this.invalidateActiveViews();
    const wc = this.getWebContents(serviceId);
    if (wc && !wc.isDestroyed() && typeof wc.focus === 'function') {
      wc.focus();
    }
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
    if (!managed || !managed.view.webContents || managed.view.webContents.isDestroyed()) {
      return false;
    }

    if (ViewManager.isManagedViewCrashed(managed)) {
      this.crashRecoveryHistory.delete(serviceId);
      this.destroyView(serviceId);
      this.ensureViewForServiceId(serviceId);
      this.layoutViews();
      return true;
    }

    if (managed.loadFailed) {
      const service = this.findService(serviceId);
      if (!service || !isSafeHttpUrl(service.url)) {
        return false;
      }
      managed.view.webContents.loadURL(service.url).catch(() => {});
    } else if (ignoreCache) {
      managed.view.webContents.reloadIgnoringCache();
    } else {
      managed.view.webContents.reload();
    }
    return true;
  }

  /**
   * Clears all isolated session storage for a service's resolved partition and reloads it.
   *
   * @param serviceId - Target service ID.
   * @returns Promise resolving to true when storage was cleared.
   */
  public async resetSession(serviceId: string): Promise<boolean> {
    const managed = this.views.get(serviceId);
    const service = this.findService(serviceId);
    let partition = `persist:service_${serviceId}`;
    if (managed) {
      partition = managed.partition;
    } else if (service) {
      partition = resolveServicePartition(service);
    }
    const serviceSession = session.fromPartition(partition);
    await serviceSession.clearStorageData();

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

    this.crashRecoveryHistory.delete(serviceId);
    const wasSleeping = this.sleepingIds.delete(serviceId);
    if (wasSleeping) {
      this.emitHibernationState();
    }
    this.onServiceLoadFailureChanged?.(serviceId, false);

    const managed = this.ensureViewForServiceId(serviceId);
    if (managed) {
      managed.lastActiveAt = Date.now();
      managed.loadFailed = false;
      managed.crashed = false;
    }
    this.layoutViews();

    const wc = managed?.view.webContents;
    if (!this.overlayActive && !this.forceHidden && wc && !wc.isDestroyed()) {
      if (this.attachedIds.has(serviceId)) {
        if (typeof wc.invalidate === 'function') {
          wc.invalidate();
        }
        if (typeof wc.focus === 'function') {
          wc.focus();
        }
      }
    }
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
    if (!managed || !managed.view.webContents || managed.view.webContents.isDestroyed()) {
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
    if (!managed || !managed.view.webContents || managed.view.webContents.isDestroyed()) {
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
    if (!managed || !managed.view.webContents || managed.view.webContents.isDestroyed()) {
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
    if (!managed || !managed.view.webContents || managed.view.webContents.isDestroyed()) {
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
    const wc = this.getVisibleDraftTarget(serviceId);
    const origin = this.getDraftOrigin(serviceId, wc);
    return wc && origin ? insertDraftText(wc, text, origin) : false;
  }

  private getVisibleDraftTarget(serviceId: string): WebContents | null {
    if (this.overlayActive || this.forceHidden || !this.attachedIds.has(serviceId)) return null;
    if (![this.activePrimaryId, this.activeSecondaryId, this.activeTertiaryId].includes(serviceId))
      return null;
    return this.getWebContents(serviceId);
  }

  private getDraftOrigin(serviceId: string, wc: WebContents | null): string | null {
    const service = this.findService(serviceId);
    if (!wc || !service) return null;
    try {
      const liveUrl = wc.getURL();
      const parsedLive = new URL(liveUrl);
      if (parsedLive.origin === 'null' || !isSafeHttpUrl(liveUrl)) {
        return null;
      }
      const liveHost = parsedLive.hostname.toLowerCase();
      const isAuthHost = [
        ...COMMON_SSO_AUTH_HOSTS,
        'id.zalo.me',
        'accounts.zalo.me',
        'login.facebook.com',
        'oauth.telegram.org',
      ].some((authHost) => liveHost === authHost || liveHost.endsWith(`.${authHost}`));
      if (isAuthHost) {
        return null;
      }
      const recipe = resolveEffectiveRecipe(service);
      if (isAllowedInternalNavigation(liveUrl, service.url, recipe.allowedAuthHosts)) {
        return parsedLive.origin;
      }
      return null;
    } catch {
      return null;
    }
  }

  public async insertShelfItem(serviceId: string, itemId: string): Promise<boolean> {
    const wc = this.getVisibleDraftTarget(serviceId);
    const item = this.clipboardBridge.list().find((entry) => entry.id === itemId);
    const origin = this.getDraftOrigin(serviceId, wc);
    return wc && item && origin
      ? insertDraftFile(wc, item, origin, () => this.clipboardBridge.copyItemToClipboard(itemId))
      : false;
  }

  /**
   * Captures a live login QR code image and/or phone-linking pairing code from a service's
   * `WebContentsView`, waking or creating the view if needed so Android LAN Relay or the
   * Desktop `PhoneLinkModal` can approve login cleanly.
   *
   * @param serviceId - Target service ID.
   * @returns Schema-valid `DesktopLoginQrSnapshot`.
   */
  public async captureServiceLoginQr(serviceId: string): Promise<DesktopLoginQrSnapshot> {
    const capturedAt = new Date().toISOString();
    const service = this.findService(serviceId);
    if (!service) {
      return {
        ok: false,
        serviceId,
        recipeId: 'custom',
        serviceName: 'Unknown',
        capturedAt,
        error: 'Service not found.',
      };
    }

    const recipe = resolveEffectiveRecipe(service);
    const serviceName = (service.name.trim() || recipe.name).slice(0, 100);

    if (this.sleepingIds.has(serviceId)) {
      this.wake(serviceId);
    }

    const managed = this.ensureViewForServiceId(serviceId);
    if (!managed || managed.view.webContents.isDestroyed()) {
      return {
        ok: false,
        serviceId: service.id,
        recipeId: recipe.id,
        serviceName,
        capturedAt,
        error: 'Service view is unavailable.',
      };
    }

    const wc = managed.view.webContents;
    let inspected: LoginQrInspectionResult = {};
    try {
      const raw = await wc.executeJavaScript(buildLoginQrInspectionScript());
      if (raw && typeof raw === 'object') {
        inspected = raw as LoginQrInspectionResult;
      }
    } catch {
      // Proceed to capturePage fallback when script execution is unavailable.
    }

    const rawDirectUrl =
      typeof inspected.directDataUrl === 'string' ? inspected.directDataUrl.trim() : '';
    const isRasterDataUrl =
      rawDirectUrl.startsWith('data:image/') &&
      !rawDirectUrl.startsWith('data:image/svg') &&
      rawDirectUrl.length <= 12_000_000;

    let qrImageDataUrl: string | undefined = isRasterDataUrl ? rawDirectUrl : undefined;

    if (!qrImageDataUrl && typeof wc.capturePage === 'function') {
      const candidateRect = inspected.rect;
      if (
        candidateRect &&
        Number.isFinite(candidateRect.x) &&
        Number.isFinite(candidateRect.y) &&
        Number.isFinite(candidateRect.width) &&
        Number.isFinite(candidateRect.height) &&
        candidateRect.width > 0 &&
        candidateRect.height > 0
      ) {
        const clampedRect = {
          x: Math.max(0, Math.round(candidateRect.x)),
          y: Math.max(0, Math.round(candidateRect.y)),
          width: Math.max(1, Math.round(candidateRect.width)),
          height: Math.max(1, Math.round(candidateRect.height)),
        };
        try {
          const cropped = await wc.capturePage(clampedRect);
          if (cropped && !cropped.isEmpty()) {
            const pngBase64 = cropped.toPNG().toString('base64');
            if (pngBase64.length > 0) {
              qrImageDataUrl = `data:image/png;base64,${pngBase64}`;
            }
          }
        } catch {
          // Fall back to full viewport capture below.
        }
      }

      if (!qrImageDataUrl) {
        try {
          const fullCapture = await wc.capturePage();
          if (fullCapture && !fullCapture.isEmpty()) {
            const pngBase64 = fullCapture.toPNG().toString('base64');
            if (pngBase64.length > 0) {
              qrImageDataUrl = `data:image/png;base64,${pngBase64}`;
            }
          }
        } catch {
          // Non-fatal if native surface is not yet painted.
        }
      }
    }

    if (
      !qrImageDataUrl &&
      rawDirectUrl.startsWith('data:image/') &&
      rawDirectUrl.length <= 12_000_000
    ) {
      qrImageDataUrl = rawDirectUrl;
    }

    const rawPairingCode =
      typeof inspected.pairingCode === 'string' ? inspected.pairingCode.trim() : '';
    const pairingCode =
      rawPairingCode.length > 0 && rawPairingCode.length <= 32 ? rawPairingCode : undefined;

    let rawPageUrl: string = service.url;
    if (typeof inspected.pageUrl === 'string' && inspected.pageUrl.trim().length > 0) {
      rawPageUrl = inspected.pageUrl.trim();
    } else if (typeof wc.getURL === 'function') {
      rawPageUrl = wc.getURL();
    }
    const pageUrl = isSafeHttpUrl(rawPageUrl) ? rawPageUrl : undefined;

    if (!qrImageDataUrl && !pairingCode) {
      return {
        ok: false,
        serviceId: service.id,
        recipeId: recipe.id,
        serviceName,
        ...(pageUrl ? { pageUrl } : {}),
        capturedAt,
        error: 'No visible login QR code or pairing code found yet. Refresh once the page loads.',
      };
    }

    return {
      ok: true,
      serviceId: service.id,
      recipeId: recipe.id,
      serviceName,
      ...(qrImageDataUrl ? { qrImageDataUrl } : {}),
      ...(pairingCode ? { pairingCode } : {}),
      ...(pageUrl ? { pageUrl } : {}),
      capturedAt,
    };
  }

  /**
   * Captures PNG data-URL preview snapshots of all currently active, visible,
   * non-sleeping service views for floating overlay frozen-frame backdrops.
   *
   * @returns Map of active service IDs to base64 PNG data URLs (`{}` on mock/error or lock).
   */
  public async captureActivePreviews(): Promise<Record<string, string>> {
    if (this.forceHidden) {
      return {};
    }

    const activeIds = [this.activePrimaryId, this.activeSecondaryId, this.activeTertiaryId].filter(
      (id, index, arr): id is string =>
        Boolean(id) && arr.indexOf(id) === index && !this.sleepingIds.has(id as string),
    );

    const previews: Record<string, string> = {};
    await Promise.all(
      activeIds.map(async (serviceId) => {
        const managed = this.views.get(serviceId);
        if (!managed) {
          return;
        }
        const wc = managed.view.webContents;
        if (!wc || wc.isDestroyed() || typeof wc.capturePage !== 'function') {
          return;
        }
        try {
          const image = await wc.capturePage();
          if (image && typeof image.isEmpty === 'function' && !image.isEmpty()) {
            if (typeof image.toJPEG === 'function') {
              const jpegBase64 = image.toJPEG(75).toString('base64');
              if (jpegBase64.length > 0) {
                previews[serviceId] = `data:image/jpeg;base64,${jpegBase64}`;
              }
            } else if (typeof image.toPNG === 'function') {
              const pngBase64 = image.toPNG().toString('base64');
              if (pngBase64.length > 0) {
                previews[serviceId] = `data:image/png;base64,${pngBase64}`;
              }
            }
          }
        } catch {
          // Defensively ignore preview capture errors on unready/mock views.
        }
      }),
    );

    return previews;
  }

  /**
   * Synchronizes loaded views with an updated AppConfig (audio mute coupling, zoom,
   * tile layout/split ratios, custom CSS, partition migrations, proxy settings, and
   * removal of deleted services).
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
      this.secondarySplitRatio = clamp(
        activeWs.secondarySplitRatio ?? 0.5,
        MIN_SPLIT_RATIO,
        MAX_SPLIT_RATIO,
      );
      this.tileLayout = activeWs.tileLayout ?? 'single';
    }

    const surfaceBgColor = resolveSurfaceBackgroundColor(config.settings.theme);

    config.services.forEach((service) => {
      const managed = this.views.get(service.id);
      const wc = managed?.view.webContents;
      if (!managed || !wc || wc.isDestroyed()) {
        return;
      }

      if (typeof managed.view.setBackgroundColor === 'function') {
        managed.view.setBackgroundColor(surfaceBgColor);
      }

      const nextPartition = resolveServicePartition(service);
      if (managed.partition !== nextPartition) {
        // Recreate the view on the new session partition without wiping old partition storage.
        this.destroyView(service.id);
        this.ensureViewForServiceId(service.id);
        return;
      }

      const workspaceMuted = workspaceMuteMap.get(service.workspaceId) ?? false;
      const effectiveMuted = Boolean(service.isMuted || service.audioMuted || workspaceMuted);
      managed.view.webContents.setAudioMuted(effectiveMuted);
      managed.view.webContents.setZoomFactor(clamp(service.zoomFactor, 0.5, 2.5));
      this.setCustomCss(service.id, service.customCss).catch(() => {});

      const paneWidth = managed.lastPaneWidth ?? this.viewport.width;
      if (paneWidth > 0 || service.desktopPaneMode === 'compact' || managed.appliedCompact) {
        this.applyCompactPaneAdaptation(service.id, paneWidth);
      }

      const effectiveProxy = resolveEffectiveProxy(service, config.profiles);
      if (this.proxyManager) {
        const serviceSession = session.fromPartition(managed.partition);
        this.proxyManager.applyToSession(serviceSession, effectiveProxy).catch(() => {});
      }
    });

    this.emitMediaState();
    this.layoutViews();
  }

  /**
   * Destroys and removes a deleted service from all internal maps and purges its
   * session storage on disk only if no other configured service shares that partition.
   *
   * @param serviceId - Service ID to remove.
   */
  public removeService(serviceId: string): void {
    const existingManaged = this.views.get(serviceId);
    const existingService = this.findService(serviceId);
    let targetPartition = `persist:service_${serviceId}`;
    if (existingManaged) {
      targetPartition = existingManaged.partition;
    } else if (existingService) {
      targetPartition = resolveServicePartition(existingService);
    }

    this.destroyView(serviceId);
    const hadSleep = this.sleepingIds.delete(serviceId);
    const hadAudio = this.activeAudioIds.delete(serviceId);
    this.healedBrowserGateIds.delete(serviceId);

    const partitionStillInUse = this.getConfig().services.some(
      (svc) => svc.id !== serviceId && resolveServicePartition(svc) === targetPartition,
    );

    if (!partitionStillInUse) {
      try {
        const serviceSession = session.fromPartition(targetPartition);
        if (typeof serviceSession?.clearStorageData === 'function') {
          serviceSession.clearStorageData().catch(() => {});
        }
      } catch {
        // Non-fatal in mocked unit test environments without a backing partition store.
      }
    }

    if (this.activePrimaryId === serviceId) {
      this.activePrimaryId = null;
    }
    if (this.activeSecondaryId === serviceId) {
      this.activeSecondaryId = null;
    }
    if (this.activeTertiaryId === serviceId) {
      this.activeTertiaryId = null;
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
    if (!managed || !managed.view.webContents || managed.view.webContents.isDestroyed()) {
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
    const activeIds = [this.activePrimaryId, this.activeSecondaryId, this.activeTertiaryId].filter(
      (id): id is string => Boolean(id),
    );
    if (activeIds.length < 2 || !activeIds.includes(sourceServiceId)) {
      return null;
    }

    const otherId = activeIds.find((id) => id !== sourceServiceId && !this.sleepingIds.has(id));
    if (!otherId) {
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
   * Returns currently visible service IDs (primary, optional secondary, and tertiary panes).
   *
   * @returns Array of active service IDs.
   */
  public getActiveServiceIds(): string[] {
    return [this.activePrimaryId, this.activeSecondaryId, this.activeTertiaryId].filter(
      (id): id is string => Boolean(id),
    );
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
        wc && !wc.isDestroyed() && typeof wc.isAudioMuted === 'function'
          ? wc.isAudioMuted()
          : false;
      map[serviceId] = {
        isAudible: this.activeAudioIds.has(serviceId),
        isMuted,
      };
    });
    return map;
  }

  /**
   * Returns a map of live non-destroyed service IDs to their OS renderer process IDs.
   *
   * @returns Record mapping `serviceId` to OS process ID (`pid`).
   */
  public getLoadedProcessIds(): Record<string, number> {
    const pids: Record<string, number> = {};
    this.views.forEach((managed, serviceId) => {
      const wc = managed.view.webContents;
      if (wc && !wc.isDestroyed() && typeof wc.getOSProcessId === 'function') {
        const pid = wc.getOSProcessId();
        if (typeof pid === 'number' && Number.isFinite(pid) && pid > 0) {
          pids[serviceId] = pid;
        }
      }
    });
    return pids;
  }

  /** Destroys all managed views on application shutdown. */
  public destroyAll(): void {
    if (this.restoreRepaintTimer) {
      clearTimeout(this.restoreRepaintTimer);
      this.restoreRepaintTimer = null;
    }
    Array.from(this.views.keys()).forEach((serviceId) => {
      this.destroyView(serviceId);
    });
    this.attachedIds.clear();
  }

  private isWindowHiddenOrMinimized(): boolean {
    if (this.mainWindow.isDestroyed()) {
      return true;
    }
    const minimized =
      typeof this.mainWindow.isMinimized === 'function' && this.mainWindow.isMinimized();
    const hidden = typeof this.mainWindow.isVisible === 'function' && !this.mainWindow.isVisible();
    return minimized || hidden;
  }

  private static isManagedViewCrashed(managed: ManagedView): boolean {
    const wc = managed.view.webContents;
    if (!wc) {
      return true;
    }
    return Boolean(managed.crashed || (typeof wc.isCrashed === 'function' && wc.isCrashed()));
  }

  private getVisibleNonSleepingIds(): string[] {
    return [this.activePrimaryId, this.activeSecondaryId, this.activeTertiaryId].filter(
      (id): id is string => typeof id === 'string' && id.length > 0 && !this.sleepingIds.has(id),
    );
  }

  /**
   * Recovers a crashed service view while bounding automatic restarts to 2 per 60s
   * to avoid infinite crash loops; beyond the budget, surfaces the Reload fallback card.
   */
  private recoverCrashedView(serviceId: string): boolean {
    const now = Date.now();
    const recent = (this.crashRecoveryHistory.get(serviceId) ?? []).filter(
      (ts) => now - ts < 60_000,
    );
    if (recent.length >= 2) {
      const managed = this.views.get(serviceId);
      if (managed) {
        this.setLoadFailure(managed, true, {
          kind: 'crash',
          code: 0,
          description: 'RENDERER_CRASHED',
        });
      }
      return false;
    }
    this.crashRecoveryHistory.set(serviceId, [...recent, now]);
    this.destroyView(serviceId);
    this.ensureViewForServiceId(serviceId);
    this.layoutViews();
    return true;
  }

  private invalidateActiveViews(): void {
    this.getVisibleNonSleepingIds().forEach((serviceId) => {
      const managed = this.views.get(serviceId);
      const wc = managed?.view.webContents;
      if (wc && !wc.isDestroyed() && typeof wc.invalidate === 'function') {
        wc.invalidate();
      }
    });
  }

  private nudgeAndInvalidateActiveViews(): void {
    this.layoutViews();
    this.getVisibleNonSleepingIds().forEach((serviceId) => {
      const managed = this.views.get(serviceId);
      if (!managed || managed.loadFailed || !this.attachedIds.has(serviceId)) {
        return;
      }
      const wc = managed.view.webContents;
      if (wc.isDestroyed()) {
        return;
      }
      if (typeof managed.view.getBounds === 'function') {
        const current = managed.view.getBounds();
        if (current && current.width > 1 && current.height > 1) {
          managed.view.setBounds({
            ...current,
            width: current.width - 1,
          });
          managed.view.setBounds(current);
        }
      }
      if (typeof wc.invalidate === 'function') {
        wc.invalidate();
      }
    });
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
    const existingWc = existing?.view.webContents;
    if (existing && existingWc && !existingWc.isDestroyed()) {
      if (!ViewManager.isManagedViewCrashed(existing)) {
        return existing;
      }
      this.destroyView(serviceId);
    } else if (existing) {
      this.destroyView(serviceId);
    }

    const service = this.findService(serviceId);
    if (!service) {
      return null;
    }

    const config = this.getConfig();
    const recipe = resolveEffectiveRecipe(service);
    const workspace = config.workspaces.find((w) => w.id === service.workspaceId);
    const partition = resolveServicePartition(service);
    const notifNonce = crypto.randomBytes(16).toString('hex');

    const serviceSession = session.fromPartition(partition);
    if (this.proxyManager) {
      const effectiveProxy = resolveEffectiveProxy(service, config.profiles);
      this.proxyManager.applyToSession(serviceSession, effectiveProxy).catch(() => {});
    }
    configureSessionSecurity(serviceSession, {
      serviceId: service.id,
      serviceName: service.name,
      stripElectronFromUA: recipe.stripElectronFromUA,
      downloadsDir: this.downloadsDir,
      getAutoSubfolderDownloads: () => this.getConfig().settings.autoSubfolderDownloads,
      permissionStore: this.permissionStore,
      promptPermission: this.promptPermission,
      onDisplayMediaRequest: this.onDisplayMediaRequest,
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

    if (typeof view.setBackgroundColor === 'function') {
      view.setBackgroundColor(resolveSurfaceBackgroundColor(config.settings.theme));
    }

    const { webContents } = view;
    if (recipe.stripElectronFromUA) {
      webContents.setUserAgent(sanitizeUserAgent(webContents.getUserAgent()));
    }

    attachWebContentsGuards(webContents, {
      serviceUrl: service.url,
      allowedAuthHosts: recipe.allowedAuthHosts,
      partition,
      stripElectronFromUA: recipe.stripElectronFromUA,
      onRouteExternalUrl: (targetUrl: string) => this.tryRouteInternalUrl(targetUrl, service.id),
    });

    const detachContextMenu = attachContextMenu(webContents, {
      getLanguage: () => this.getConfig().settings.language ?? 'en',
      hasSplitPane: () => Boolean(this.getOtherSplitWebContents(service.id)),
      onCopyPhoto: (x, y) => {
        this.clipboardBridge
          .copyImageFromView(webContents, x, y, {
            pinToShelf: false,
            sourceServiceId: service.id,
            sourceName: service.name,
          })
          .catch(() => {});
      },
      onSendPhotoToSplit: (x, y) => {
        const targetWc = this.getOtherSplitWebContents(service.id);
        this.clipboardBridge
          .copyImageFromView(webContents, x, y, {
            pinToShelf: false,
            forwardToWc: targetWc,
            sourceServiceId: service.id,
            sourceName: service.name,
          })
          .catch(() => {});
      },
      onPinPhotoToShelf: (x, y) => {
        this.clipboardBridge
          .copyImageFromView(webContents, x, y, {
            pinToShelf: true,
            sourceServiceId: service.id,
            sourceName: service.name,
          })
          .catch(() => {});
      },
    });

    const detachShortcuts = this.onShortcutCommand
      ? attachShortcutListener(webContents, this.onShortcutCommand)
      : () => {};

    const managed: ManagedView = {
      serviceId: service.id,
      partition,
      view,
      notifNonce,
      customCssKey: null,
      lastActiveAt: Date.now(),
      detachContextMenu,
      detachShortcuts,
    };

    webContents.on('render-process-gone', (_event, details) => {
      // Ignore stale events from a previously hibernated/destroyed WebContents.
      if (this.views.get(service.id) !== managed) {
        return;
      }
      if (details?.reason === 'clean-exit') {
        return;
      }
      managed.crashed = true;
      const isVisiblePane =
        !this.sleepingIds.has(service.id) &&
        [this.activePrimaryId, this.activeSecondaryId, this.activeTertiaryId].includes(service.id);
      if (!isVisiblePane) {
        this.destroyView(service.id);
        return;
      }
      if (this.isWindowHiddenOrMinimized()) {
        return;
      }
      this.recoverCrashedView(service.id);
    });

    webContents.on('did-start-loading', () => {
      managed.failedThisLoad = false;
      this.setLoadingState(managed, true);
      this.onServiceLoadPhaseChanged?.(service.id, 'start');
    });

    webContents.on('did-stop-loading', () => {
      this.setLoadingState(managed, false);
      this.onServiceLoadPhaseChanged?.(service.id, 'done');
      if (!managed.failedThisLoad && recipe.id !== 'messenger') {
        this.setLoadFailure(managed, false);
      }
    });

    webContents.on('did-navigate', () => {
      this.onServiceLoadPhaseChanged?.(service.id, 'navigated');
    });

    webContents.on('dom-ready', () => {
      this.onServiceLoadPhaseChanged?.(service.id, 'dom-ready');
    });

    webContents.on('did-fail-load', (_event, errorCode, errorDescription, _url, isMainFrame) => {
      if (!isMainFrame) {
        return;
      }
      this.setLoadingState(managed, false);
      // -3 (ERR_ABORTED) fires for user-cancelled / superseded navigations and is not an error.
      if (errorCode !== -3 && recipe.id !== 'messenger') {
        managed.failedThisLoad = true;
        this.setLoadFailure(managed, true, classifyLoadFailure(errorCode, errorDescription));
      }
    });

    webContents.on('focus', () => {
      if (this.views.get(service.id) === managed) {
        this.onServiceFocused?.(service.id);
      }
    });

    webContents.on('page-favicon-updated', (_event, favicons) => {
      const urls = Array.isArray(favicons)
        ? favicons.filter((url): url is string => typeof url === 'string')
        : [];
      if (urls.length > 0) {
        this.onServiceFaviconUpdated?.(service.id, urls, managed.partition);
      }
    });

    webContents.on('did-finish-load', () => {
      this.setLoadingState(managed, false);
      if (
        this.views.get(service.id) === managed &&
        this.attachedIds.has(service.id) &&
        !this.overlayActive &&
        !this.forceHidden &&
        !webContents.isDestroyed() &&
        typeof webContents.invalidate === 'function'
      ) {
        webContents.invalidate();
      }
    });

    if (recipe.id === 'messenger') {
      webContents.on('did-fail-load', (_event, errorCode, errorDescription, _url, isMainFrame) => {
        if (isMainFrame && errorCode !== -3) {
          this.setLoadFailure(managed, true, classifyLoadFailure(errorCode, errorDescription));
        }
      });
      webContents.on('did-navigate', (_event, _url, statusCode) => {
        if (statusCode >= 0) {
          this.setLoadFailure(
            managed,
            statusCode >= 400,
            statusCode >= 400 ? classifyLoadFailure(statusCode, `HTTP ${statusCode}`) : undefined,
          );
        }
      });
    }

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
      this.setLoadingState(managed, false);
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
      const paneWidth = managed.lastPaneWidth ?? this.viewport.width;
      this.applyCompactPaneAdaptation(service.id, paneWidth, true);
    });

    this.views.set(service.id, managed);

    if (isSafeHttpUrl(service.url)) {
      this.setLoadingState(managed, true);
      webContents.loadURL(service.url).catch(() => {});
    }

    return managed;
  }

  /**
   * Attempts to route an outbound HTTP(S) URL to another configured OneChat service,
   * waking and loading the target view and firing `onInternalUrlRouted`.
   *
   * @param targetUrl - Candidate outbound URL.
   * @param sourceServiceId - Originating service ID.
   * @returns True when the URL was routed internally and external browser launch should be skipped.
   */
  private tryRouteInternalUrl(targetUrl: string, sourceServiceId: string): boolean {
    const targetSvc = matchInternalServiceForUrl(targetUrl, this.getConfig(), sourceServiceId);
    if (!targetSvc) {
      return false;
    }

    if (this.sleepingIds.has(targetSvc.id)) {
      this.wake(targetSvc.id);
    }

    const managed = this.ensureViewForServiceId(targetSvc.id);
    if (managed && !managed.view.webContents.isDestroyed()) {
      managed.lastActiveAt = Date.now();
      managed.view.webContents.loadURL(targetUrl).catch(() => {});
    }

    this.onInternalUrlRouted?.({
      targetServiceId: targetSvc.id,
      targetWorkspaceId: targetSvc.workspaceId,
      url: targetUrl,
    });
    return true;
  }

  /** Applies visibility, z-order overlay suspension, and 1-to-3 pane tile bounds to all views. */
  private layoutViews(): void {
    if (this.mainWindow.isDestroyed()) {
      return;
    }

    const { contentView } = this.mainWindow;
    const hideAll = this.overlayActive || this.forceHidden;

    if (hideAll) {
      this.views.forEach((managed, serviceId) => {
        managed.view.setVisible(false);
        if (this.attachedIds.has(serviceId)) {
          contentView.removeChildView(managed.view);
          this.attachedIds.delete(serviceId);
        }
      });
      return;
    }

    const hasSecondary = Boolean(this.activePrimaryId && this.activeSecondaryId);
    const hasTertiary = Boolean(hasSecondary && this.activeTertiaryId);
    let primary: ViewportBounds;
    let secondary: ViewportBounds | null;
    let tertiary: ViewportBounds | null;

    if (hasSecondary && this.explicitSecondaryBounds) {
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
      tertiary =
        hasTertiary && this.explicitTertiaryBounds
          ? {
              x: Math.max(0, Math.round(this.explicitTertiaryBounds.x)),
              y: Math.max(0, Math.round(this.explicitTertiaryBounds.y)),
              width: Math.max(0, Math.round(this.explicitTertiaryBounds.width)),
              height: Math.max(0, Math.round(this.explicitTertiaryBounds.height)),
            }
          : null;
    } else {
      const config = this.getConfig();
      const activeWs = config.workspaces.find((w) => w.id === config.activeWorkspaceId);
      const preferredLayout = activeWs?.tileLayout ?? this.tileLayout;
      let effectiveLayout: TileLayoutPreset = 'single';

      if (hasTertiary) {
        effectiveLayout =
          preferredLayout === '3-col' ||
          preferredLayout === 'main-left-2' ||
          preferredLayout === 'main-right-2' ||
          preferredLayout === '2-top-1-bottom'
            ? preferredLayout
            : '3-col';
      } else if (hasSecondary) {
        effectiveLayout = preferredLayout === '2-row' ? '2-row' : '2-col';
      }

      const computed = calculateTileBounds(
        this.viewport,
        effectiveLayout,
        this.splitRatio,
        this.secondarySplitRatio,
      );
      primary = computed.primary;
      secondary = computed.secondary;
      tertiary = computed.tertiary;
    }

    const visibleBounds = new Map<string, ViewportBounds>();
    if (this.activePrimaryId && !this.sleepingIds.has(this.activePrimaryId)) {
      visibleBounds.set(this.activePrimaryId, primary);
    }
    if (this.activeSecondaryId && secondary && !this.sleepingIds.has(this.activeSecondaryId)) {
      visibleBounds.set(this.activeSecondaryId, secondary);
    }
    if (this.activeTertiaryId && tertiary && !this.sleepingIds.has(this.activeTertiaryId)) {
      visibleBounds.set(this.activeTertiaryId, tertiary);
    }

    this.views.forEach((managed, serviceId) => {
      const targetBounds = visibleBounds.get(serviceId);
      if (
        !managed.loadFailed &&
        targetBounds &&
        targetBounds.width > 0 &&
        targetBounds.height > 0
      ) {
        const wasAttached = this.attachedIds.has(serviceId);
        if (!wasAttached) {
          contentView.addChildView(managed.view);
          this.attachedIds.add(serviceId);
        }
        if (!wasAttached || !boundsEqual(this.lastAppliedBounds.get(serviceId), targetBounds)) {
          managed.view.setBounds(targetBounds);
          this.lastAppliedBounds.set(serviceId, { ...targetBounds });
        }
        managed.view.setVisible(true);
        this.applyCompactPaneAdaptation(serviceId, targetBounds.width);
      } else {
        managed.view.setVisible(false);
        if (this.attachedIds.has(serviceId)) {
          contentView.removeChildView(managed.view);
          this.attachedIds.delete(serviceId);
        }
      }
    });
  }

  private setLoadFailure(
    managed: ManagedView,
    failed: boolean,
    reason?: ServiceLoadFailureReason,
  ): void {
    const current = this.views.get(managed.serviceId);
    if (current !== managed || Boolean(current.loadFailed) === failed) {
      return;
    }
    current.loadFailed = failed;
    this.layoutViews();
    if (failed) {
      this.onServiceLoadFailureChanged?.(current.serviceId, true, reason);
    } else {
      this.onServiceLoadFailureChanged?.(current.serviceId, false);
    }
  }

  /**
   * Reloads every service whose last main-frame load failed (used when the network comes back).
   *
   * @returns Ids of the services that were asked to reload.
   */
  public reloadFailedServices(): string[] {
    const reloaded: string[] = [];
    this.views.forEach((managed, serviceId) => {
      if (managed.loadFailed && this.reload(serviceId)) {
        reloaded.push(serviceId);
      }
    });
    return reloaded;
  }

  private setLoadingState(managed: ManagedView, loading: boolean): void {
    const current = this.views.get(managed.serviceId);
    if (current !== managed || Boolean(current.loading) === loading) {
      return;
    }
    current.loading = loading;
    this.onServiceLoadingChanged?.(current.serviceId, loading);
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
    this.lastAppliedBounds.delete(serviceId);
    this.views.delete(serviceId);
    if (managed.loadFailed) {
      this.onServiceLoadFailureChanged?.(serviceId, false);
    }
    if (managed.loading) {
      this.onServiceLoadingChanged?.(serviceId, false);
    }

    const wc = managed.view.webContents;
    if (wc && !wc.isDestroyed()) {
      wc.close();
    }
  }

  /** Evaluates and applies or clears `<700px` compact pane adaptation in-place. */
  private applyCompactPaneAdaptation(serviceId: string, paneWidth: number, force = false): void {
    const managed = this.views.get(serviceId);
    if (!managed) {
      return;
    }
    managed.lastPaneWidth = paneWidth;
    const wc = managed.view.webContents;
    if (!wc || wc.isDestroyed()) {
      return;
    }
    const config = this.getConfig();
    const service = config.services.find((entry) => entry.id === serviceId);
    if (!service) {
      return;
    }
    const recipe = resolveEffectiveRecipe(service);
    const shouldCompact =
      !isNativeResponsiveRecipe(recipe.id) &&
      shouldUseCompactPane(paneWidth, service.desktopPaneMode);
    const language = config.settings.language ?? 'en';
    const compactState = shouldCompact && language;
    if (!force && managed.appliedCompact === compactState) {
      return;
    }
    managed.appliedCompact = compactState;
    wc.executeJavaScript(
      buildCompactPaneAdaptationScript(recipe.id, shouldCompact, language),
    ).catch(() => {});
  }

  /** Looks up a ServiceInstance by ID from the live AppConfig. */
  private findService(serviceId: string): ServiceInstance | undefined {
    return this.getConfig().services.find((service) => service.id === serviceId);
  }
}
