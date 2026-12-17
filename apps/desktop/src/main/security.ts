import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  BrowserWindow,
  DesktopCapturerSource,
  DownloadItem,
  Session,
  WebContents,
  dialog,
  shell,
} from 'electron';
import {
  COMMON_SSO_AUTH_HOSTS,
  DownloadRecord,
  SensitivePermissionType,
  isSafeHttpUrl,
} from '@onechat/shared';
import {
  PermissionStore,
  SENSITIVE_PERMISSIONS,
  isSensitivePermission,
  normalizePermissionOrigin,
} from './permission-store';

/** Baseline non-sensitive Chromium permissions auto-allowed for HTTPS service origins. */
export const BASELINE_SERVICE_PERMISSIONS: ReadonlySet<string> = new Set([
  'notifications',
  'fullscreen',
  'clipboard-sanitized-write',
  'mediaKeySystem',
  'storage-access',
  'top-level-storage-access',
  'speaker-selection',
  'screen-wake-lock',
  'persistent-storage',
]);

/** Full allowlist of Chromium permissions recognized for HTTPS origins (baseline + gated). */
export const ALLOWED_SERVICE_PERMISSIONS: ReadonlySet<string> = new Set([
  ...Array.from(BASELINE_SERVICE_PERMISSIONS),
  ...Array.from(SENSITIVE_PERMISSIONS),
]);

/** User decision returned from a sensitive permission confirmation prompt. */
export type PermissionPromptChoice = 'allow-remember' | 'allow-once' | 'deny-remember';

/** Context passed to the interactive sensitive permission prompt handler. */
export interface PermissionPromptRequest {
  origin: string;
  permission: SensitivePermissionType;
  serviceName: string;
}

/** Injectable handler prompting the user when a sensitive permission has no saved decision. */
export type PermissionPromptHandler = (
  info: PermissionPromptRequest,
) => Promise<PermissionPromptChoice>;

const PERMISSION_LABELS: Record<SensitivePermissionType, { en: string; vi: string }> = {
  media: { en: 'Camera & Microphone', vi: 'Máy ảnh và micrô' },
  'clipboard-read': { en: 'Clipboard Read Access', vi: 'Quyền đọc khay nhớ tạm' },
  'display-capture': { en: 'Screen Sharing / Display Capture', vi: 'Quyền chia sẻ màn hình' },
};

/**
 * Builds the default Electron `dialog.showMessageBox` prompt for sensitive permissions.
 *
 * @param getParentWindow - Optional callback returning the parent BrowserWindow.
 * @param getLanguage - Current OneChat display language.
 * @returns Async PermissionPromptHandler resolving to the user's choice.
 */
export function createDefaultPermissionPrompt(
  getParentWindow?: () => BrowserWindow | null,
  getLanguage?: () => 'en' | 'vi',
): PermissionPromptHandler {
  return async (info: PermissionPromptRequest): Promise<PermissionPromptChoice> => {
    const parent = getParentWindow?.();
    const language = getLanguage?.() ?? 'en';
    const label = PERMISSION_LABELS[info.permission]?.[language] ?? info.permission;
    const site = `${info.serviceName} (${info.origin})`;
    const t = (en: string, vi: string): string => (language === 'vi' ? vi : en);
    const messageOptions = {
      type: 'question' as const,
      title: t('Permission Request', 'Yêu cầu cấp quyền'),
      message: t(`${site} is requesting ${label}.`, `${site} yêu cầu ${label}.`),
      detail: t(
        'Choose whether to allow or deny this permission for this site.',
        'Chọn cho phép hoặc từ chối quyền này cho trang web.',
      ),
      buttons: [
        t('Allow & Remember', 'Cho phép và ghi nhớ'),
        t('Allow Once', 'Cho phép một lần'),
        t('Deny & Remember', 'Từ chối và ghi nhớ'),
      ],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
    };

    const result =
      parent && !parent.isDestroyed()
        ? await dialog.showMessageBox(parent, messageOptions)
        : await dialog.showMessageBox(messageOptions);

    if (result.response === 0) {
      return 'allow-remember';
    }
    if (result.response === 1) {
      return 'allow-once';
    }
    return 'deny-remember';
  };
}

/** Resolved WebRTC display media selection returned to Electron's display media handler. */
export interface DisplayMediaHandlerSelection {
  video: DesktopCapturerSource;
  audio?: 'loopback';
}

/** Injectable async handler selecting a screen/window source for `getDisplayMedia()`. */
export type DisplayMediaRequestHandler = (request: {
  origin: string;
  serviceName: string;
  videoRequested: boolean;
  audioRequested: boolean;
}) => Promise<DisplayMediaHandlerSelection | null>;

/** Options for configuring an isolated service Electron Session. */
export interface SessionSecurityOptions {
  serviceId: string;
  serviceName: string;
  stripElectronFromUA: boolean;
  downloadsDir?: string;
  getAutoSubfolderDownloads: () => boolean;
  onDownloadUpdated?: (record: DownloadRecord) => void;
  onDownloadCompleted?: (record: DownloadRecord, serviceName: string) => void;
  permissionStore?: PermissionStore;
  promptPermission?: PermissionPromptHandler;
  onDisplayMediaRequest?: DisplayMediaRequestHandler;
}

/** Options for attaching navigation and popup guards to a service WebContents. */
export interface WebContentsGuardOptions {
  serviceUrl: string;
  allowedAuthHosts: string[];
  partition: string;
  stripElectronFromUA?: boolean;
  onRouteExternalUrl?: (url: string) => boolean;
}

/**
 * Builds a canonical pure Google Chrome User-Agent string by stripping `Electron/<ver>`,
 * `OneChatApp/<ver>`, `@onechat/<pkg>/<ver>`, and `; wv` tokens so web apps such as
 * WhatsApp Web, Messenger, Zalo, and Google SSO never trigger legacy browser gates.
 *
 * @param userAgent - Original Chromium/Electron user agent string.
 * @returns Sanitized canonical Chrome user agent string.
 */
export function sanitizeUserAgent(userAgent: string): string {
  const cleaned = userAgent
    .replace(/\s*Electron\/\S+/gi, '')
    .replace(/\s*OneChatApp\/\S+/gi, '')
    .replace(/\s*@onechat\/\S+/gi, '')
    .replace(/;\s*wv\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  const platformMatch = cleaned.match(/^Mozilla\/5\.0\s*(\([^)]+\))/i);
  const chromeMatch = cleaned.match(/Chrome\/(\d+)(?:\.(\d+\.\d+\.\d+))?/i);
  if (platformMatch && chromeMatch) {
    const major = Number.parseInt(chromeMatch[1], 10);
    const safeMajor = Number.isFinite(major) && major >= 120 ? major : 131;
    const fullVer =
      Number.isFinite(major) && major >= 120 && chromeMatch[2]
        ? `${major}.${chromeMatch[2]}`
        : `${safeMajor}.0.0.0`;
    return `Mozilla/5.0 ${platformMatch[1]} AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${fullVer} Safari/537.36`;
  }

  return cleaned;
}

/**
 * Extracts the Chrome major version and Sec-CH-UA-Platform label from a User-Agent string.
 *
 * @param sanitizedUa - Sanitized Chrome User-Agent string.
 * @returns Major version string and Client Hints platform name.
 */
export function extractChromeClientHints(sanitizedUa: string): {
  major: string;
  platform: string;
} {
  const majorMatch = sanitizedUa.match(/Chrome\/(\d+)/i);
  const majorNum = majorMatch ? Number.parseInt(majorMatch[1], 10) : 131;
  const major = String(Number.isFinite(majorNum) && majorNum >= 120 ? majorNum : 131);

  let platform = 'Windows';
  if (/Macintosh|Mac OS X/i.test(sanitizedUa)) {
    platform = 'macOS';
  } else if (/Linux/i.test(sanitizedUa) && !/Windows/i.test(sanitizedUa)) {
    platform = 'Linux';
  }

  return { major, platform };
}

/**
 * Sanitizes a service display name for safe use as a subfolder under Downloads/OneChat.
 *
 * @param name - Raw service display name.
 * @returns Filesystem-safe folder name.
 */
export function sanitizeFolderName(name: string): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*]/g, '_')
    .replace(/\.\.+/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length > 0 ? cleaned.slice(0, 64) : 'Service';
}

/**
 * Checks whether a hostname matches an allowlisted host directly or as a subdomain.
 *
 * @param candidateHost - Lowercase target hostname.
 * @param allowedHost - Lowercase allowed hostname.
 * @returns True if exact match or subdomain match.
 */
function hostMatches(candidateHost: string, allowedHost: string): boolean {
  const normalizedCandidate = candidateHost.toLowerCase();
  const normalizedAllowed = allowedHost.toLowerCase();
  return (
    normalizedCandidate === normalizedAllowed ||
    normalizedCandidate.endsWith(`.${normalizedAllowed}`)
  );
}

/**
 * Determines whether a target URL is permitted for in-app navigation or auth popups
 * for a given service. Allows only `https:` or `http:` URLs whose host matches the
 * service host or an explicitly allowlisted authentication host.
 *
 * @param targetUrl - Candidate navigation URL.
 * @param serviceUrl - Base URL configured for the service.
 * @param allowedAuthHosts - Additional SSO / OAuth hosts allowed for this service.
 * @returns True when the URL is allowed inside the service or an auth popup.
 */
export function isAllowedInternalNavigation(
  targetUrl: string,
  serviceUrl: string,
  allowedAuthHosts: string[],
): boolean {
  if (!isSafeHttpUrl(targetUrl)) {
    return false;
  }

  try {
    const target = new URL(targetUrl);
    if (target.protocol !== 'https:' && target.protocol !== 'http:') {
      return false;
    }

    const serviceHost = isSafeHttpUrl(serviceUrl) ? new URL(serviceUrl).hostname : '';
    if (serviceHost && hostMatches(target.hostname, serviceHost)) {
      return true;
    }

    const combinedHosts = [...allowedAuthHosts, ...COMMON_SSO_AUTH_HOSTS];
    return combinedHosts.some((host) => {
      const trimmed = host.trim();
      return trimmed.length > 0 && hostMatches(target.hostname, trimmed);
    });
  } catch {
    return false;
  }
}

/**
 * Heuristic check for OAuth / OIDC / SAML / Federated Enterprise SSO popup URLs so
 * custom corporate identity providers (`sso.company.com/oauth2/authorize`, ADFS, etc.)
 * remain inside the service's isolated session popup rather than opening an external browser.
 *
 * @param targetUrl - Candidate popup URL.
 * @returns True if the URL path or query parameters match standard OAuth/SSO endpoints.
 */
export function isLikelyOAuthPopupUrl(targetUrl: string): boolean {
  if (!isSafeHttpUrl(targetUrl)) {
    return false;
  }
  try {
    const parsed = new URL(targetUrl);
    if (parsed.protocol !== 'https:') {
      return false;
    }
    const pathAndQuery = `${parsed.pathname}${parsed.search}`.toLowerCase();
    return (
      /\/(oauth2?|authorize|saml2?|adfs|signin|login|sso|auth)\b/.test(
        parsed.pathname.toLowerCase(),
      ) ||
      /[?&](client_id|response_type|samlrequest|id_token_hint|redirect_uri)=/.test(pathAndQuery)
    );
  } catch {
    return false;
  }
}

/**
 * Checks whether a permission request origin uses HTTPS.
 *
 * @param originOrUrl - Requesting origin or URL string.
 * @returns True when the origin protocol is `https:`.
 */
export function isHttpsOrigin(originOrUrl: string | undefined): boolean {
  if (!originOrUrl) {
    return false;
  }
  try {
    return new URL(originOrUrl).protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Resolves a non-colliding save path in `Downloads/OneChat/<ServiceName>/`.
 *
 * @param downloadsDir - Base user downloads directory.
 * @param serviceName - Display name of the originating service.
 * @param rawFilename - Suggested filename from Chromium DownloadItem.
 * @returns Full target file path.
 */
function resolveAutoSubfolderSavePath(
  downloadsDir: string,
  serviceName: string,
  rawFilename: string,
): string {
  const safeSubfolder = sanitizeFolderName(serviceName);
  const targetDir = path.join(downloadsDir, 'OneChat', safeSubfolder);
  fs.mkdirSync(targetDir, { recursive: true });

  const baseName = path.basename(rawFilename || 'download');
  const ext = path.extname(baseName);
  const stem = ext ? baseName.slice(0, -ext.length) : baseName;

  let candidate = path.join(targetDir, baseName);
  let counter = 1;
  while (fs.existsSync(candidate) && counter < 1000) {
    candidate = path.join(targetDir, `${stem} (${counter})${ext}`);
    counter += 1;
  }

  return candidate;
}

/**
 * Maps Electron DownloadItem states to the shared `DownloadRecord['state']` union.
 *
 * @param state - Raw Electron download state string.
 * @returns Normalized download state.
 */
function mapDownloadState(state: string): DownloadRecord['state'] {
  if (state === 'completed') {
    return 'completed';
  }
  if (state === 'cancelled') {
    return 'cancelled';
  }
  if (state === 'interrupted') {
    return 'interrupted';
  }
  return 'progressing';
}

/** Tracks which sessions already have download/permission guards installed. */
const configuredSessions = new WeakSet<Session>();

/** Tracks which sessions already have User-Agent and Sec-CH-UA header normalization installed. */
const headerConfiguredSessions = new WeakSet<Session>();

/**
 * Configures strict permission handlers, sanitized User-Agent + Sec-CH-UA Client Hints,
 * and download tracking on an isolated per-service Electron Session.
 *
 * @param sess - Target Electron Session (`persist:service_<id>`).
 * @param options - Security and download callback options.
 */
export function configureSessionSecurity(sess: Session, options: SessionSecurityOptions): void {
  if (options.stripElectronFromUA) {
    const sanitized = sanitizeUserAgent(sess.getUserAgent());
    sess.setUserAgent(sanitized);

    if (
      !headerConfiguredSessions.has(sess) &&
      sess.webRequest &&
      typeof sess.webRequest.onBeforeSendHeaders === 'function'
    ) {
      headerConfiguredSessions.add(sess);
      const { major, platform } = extractChromeClientHints(sanitized);
      const secChUa = `"Google Chrome";v="${major}", "Chromium";v="${major}", "Not_A Brand";v="24"`;

      sess.webRequest.onBeforeSendHeaders((details, callback) => {
        const requestHeaders = { ...details.requestHeaders };
        requestHeaders['User-Agent'] = sanitized;
        requestHeaders['Sec-CH-UA'] = secChUa;
        requestHeaders['Sec-CH-UA-Mobile'] = '?0';
        requestHeaders['Sec-CH-UA-Platform'] = `"${platform}"`;
        callback({ requestHeaders });
      });
    }
  }

  const pendingPrompts = new Map<string, Promise<boolean>>();
  const sessionMediaAllowedOrigins = new Set<string>();

  sess.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const extraDetails = details as
      { requestingUrl?: string; embeddingOrigin?: string; securityOrigin?: string } | undefined;
    const candidateOrigin =
      extraDetails?.requestingUrl ||
      extraDetails?.securityOrigin ||
      extraDetails?.embeddingOrigin ||
      webContents?.getURL();
    const origin = normalizePermissionOrigin(candidateOrigin);
    if (!origin) {
      callback(false);
      return;
    }

    if (BASELINE_SERVICE_PERMISSIONS.has(permission)) {
      callback(true);
      return;
    }

    if (!isSensitivePermission(permission)) {
      callback(false);
      return;
    }

    const savedDecision = options.permissionStore?.getDecision(origin, permission);
    if (savedDecision === 'allow') {
      callback(true);
      return;
    }
    if (savedDecision === 'deny') {
      callback(false);
      return;
    }

    if (!options.promptPermission) {
      callback(false);
      return;
    }

    const promptKey = `${origin}|${permission}`;
    let promptPromise = pendingPrompts.get(promptKey);
    if (!promptPromise) {
      promptPromise = options
        .promptPermission({
          origin,
          permission,
          serviceName: options.serviceName,
        })
        .then((choice) => {
          if (choice === 'allow-remember') {
            options.permissionStore?.setDecision(origin, permission, 'allow');
            return true;
          }
          if (choice === 'allow-once') {
            if (permission === 'media') {
              sessionMediaAllowedOrigins.add(origin);
            }
            return true;
          }
          options.permissionStore?.setDecision(origin, permission, 'deny');
          return false;
        })
        .catch(() => false)
        .finally(() => {
          pendingPrompts.delete(promptKey);
        });
      pendingPrompts.set(promptKey, promptPromise);
    }

    promptPromise.then((allowed) => callback(allowed)).catch(() => callback(false));
  });

  if (typeof sess.setPermissionCheckHandler === 'function') {
    sess.setPermissionCheckHandler((webContents, permission, requestingOrigin, details) => {
      const extraDetails = details as
        { embeddingOrigin?: string; securityOrigin?: string } | undefined;
      const candidateOrigin =
        requestingOrigin ||
        extraDetails?.securityOrigin ||
        extraDetails?.embeddingOrigin ||
        webContents?.getURL();
      const origin = normalizePermissionOrigin(candidateOrigin);
      if (!origin) {
        return false;
      }
      if (BASELINE_SERVICE_PERMISSIONS.has(permission)) {
        return true;
      }
      if (isSensitivePermission(permission)) {
        if (options.permissionStore?.getDecision(origin, permission) === 'allow') {
          return true;
        }
        return permission === 'media' && sessionMediaAllowedOrigins.has(origin);
      }
      return false;
    });
  }

  if (
    typeof sess.setDisplayMediaRequestHandler === 'function' &&
    options.onDisplayMediaRequest
  ) {
    const handleDisplayMedia = options.onDisplayMediaRequest;
    sess.setDisplayMediaRequestHandler((request, callback) => {
      const candidateOrigin = request.securityOrigin || request.frame?.url;
      const origin = normalizePermissionOrigin(candidateOrigin);
      if (!origin) {
        callback({});
        return;
      }

      const savedDecision = options.permissionStore?.getDecision(origin, 'display-capture');
      if (savedDecision === 'deny') {
        callback({});
        return;
      }

      handleDisplayMedia({
        origin,
        serviceName: options.serviceName,
        videoRequested: Boolean(request.videoRequested),
        audioRequested: Boolean(request.audioRequested),
      })
        .then((selection) => {
          if (!selection) {
            callback({});
            return;
          }
          callback({
            video: selection.video,
            audio: selection.audio,
          });
        })
        .catch(() => {
          callback({});
        });
    });
  }

  if (configuredSessions.has(sess)) {
    return;
  }
  configuredSessions.add(sess);

  sess.on('will-download', (_event, item: DownloadItem) => {
    const id = crypto.randomUUID();
    const fileName = path.basename(item.getFilename() || 'download');

    if (options.getAutoSubfolderDownloads() && options.downloadsDir) {
      const savePath = resolveAutoSubfolderSavePath(
        options.downloadsDir,
        options.serviceName,
        fileName,
      );
      item.setSavePath(savePath);
    }

    const buildRecord = (state: DownloadRecord['state']): DownloadRecord => ({
      id,
      serviceId: options.serviceId,
      fileName: path.basename(item.getSavePath() || fileName),
      filePath: item.getSavePath() || fileName,
      receivedBytes: item.getReceivedBytes(),
      totalBytes: item.getTotalBytes(),
      state,
      updatedAt: new Date().toISOString(),
    });

    options.onDownloadUpdated?.(buildRecord('progressing'));

    item.on('updated', (_updateEvent, state) => {
      options.onDownloadUpdated?.(buildRecord(mapDownloadState(state)));
    });

    item.once('done', (_doneEvent, state) => {
      const normalized = mapDownloadState(state);
      const record = buildRecord(normalized);
      options.onDownloadUpdated?.(record);
      if (normalized === 'completed' && record.filePath) {
        options.onDownloadCompleted?.(record, options.serviceName);
      }
    });
  });
}

/**
 * Attaches popup (`setWindowOpenHandler`) and top-level navigation (`will-navigate`)
 * security guards to a service WebContents.
 *
 * @param wc - Target Electron WebContents.
 * @param options - Service URL, auth host allowlist, and session partition.
 */
export function attachWebContentsGuards(wc: WebContents, options: WebContentsGuardOptions): void {
  const stripUA = options.stripElectronFromUA !== false;

  wc.setWindowOpenHandler(({ url }) => {
    if (!isSafeHttpUrl(url)) {
      return { action: 'deny' };
    }

    const isInternalAllowed = isAllowedInternalNavigation(
      url,
      options.serviceUrl,
      options.allowedAuthHosts,
    );
    const isOAuthPopup = isLikelyOAuthPopupUrl(url);
    if (isInternalAllowed || isOAuthPopup) {
      let isSameServiceHost = false;
      try {
        if (isSafeHttpUrl(options.serviceUrl)) {
          const serviceHost = new URL(options.serviceUrl).hostname;
          const targetHost = new URL(url).hostname;
          isSameServiceHost = hostMatches(targetHost, serviceHost);
        }
      } catch {
        isSameServiceHost = false;
      }
      const isCallOrAppPopout = isSameServiceHost && !isOAuthPopup;
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: isCallOrAppPopout ? 1080 : 540,
          height: 720,
          minWidth: isCallOrAppPopout ? 480 : 380,
          minHeight: isCallOrAppPopout ? 400 : 480,
          autoHideMenuBar: true,
          webPreferences: {
            partition: options.partition,
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false,
          },
        },
      };
    }

    if (options.onRouteExternalUrl?.(url)) {
      return { action: 'deny' };
    }

    shell.openExternal(url).catch(() => {});
    return { action: 'deny' };
  });

  wc.on('did-create-window', (childWindow) => {
    if (stripUA) {
      const childUa = sanitizeUserAgent(childWindow.webContents.getUserAgent());
      childWindow.webContents.setUserAgent(childUa);
    }
    attachWebContentsGuards(childWindow.webContents, options);
  });

  // Allow safe HTTP/HTTPS top-level redirects (including corporate SAML/ADFS/Entra ID SSO
  // redirect chains) inside the isolated service partition while blocking custom/unsafe schemes
  // such as `msteams://`, `javascript:`, or `file://`. Cross-service links matching another
  // configured OneChat service are internally routed instead of navigating the source view.
  wc.on('will-navigate', (event, url) => {
    if (!isSafeHttpUrl(url)) {
      event.preventDefault();
      return;
    }

    if (
      options.onRouteExternalUrl &&
      !isAllowedInternalNavigation(url, options.serviceUrl, options.allowedAuthHosts) &&
      !isLikelyOAuthPopupUrl(url) &&
      options.onRouteExternalUrl(url)
    ) {
      event.preventDefault();
    }
  });
}
