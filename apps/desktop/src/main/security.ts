import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { DownloadItem, Session, WebContents, shell } from 'electron';
import { DownloadRecord, isSafeHttpUrl } from '@onechat/shared';

/** Explicit allowlist of Chromium permissions permitted for HTTPS service origins. */
export const ALLOWED_SERVICE_PERMISSIONS: ReadonlySet<string> = new Set([
  'media',
  'notifications',
  'fullscreen',
  'clipboard-read',
  'clipboard-sanitized-write',
  'mediaKeySystem',
]);

/** Options for configuring an isolated service Electron Session. */
export interface SessionSecurityOptions {
  serviceId: string;
  serviceName: string;
  stripElectronFromUA: boolean;
  downloadsDir?: string;
  getAutoSubfolderDownloads: () => boolean;
  onDownloadUpdated?: (record: DownloadRecord) => void;
  onDownloadCompleted?: (record: DownloadRecord, serviceName: string) => void;
}

/** Options for attaching navigation and popup guards to a service WebContents. */
export interface WebContentsGuardOptions {
  serviceUrl: string;
  allowedAuthHosts: string[];
  partition: string;
  stripElectronFromUA?: boolean;
}

/**
 * Strips `Electron/<version>` and `OneChatApp/<version>` tokens from a User-Agent string
 * so web apps such as WhatsApp Web, Messenger, and Google SSO do not block login.
 *
 * @param userAgent - Original Chromium/Electron user agent string.
 * @returns Sanitized user agent string.
 */
export function sanitizeUserAgent(userAgent: string): string {
  return userAgent
    .replace(/\s*Electron\/\S+/gi, '')
    .replace(/\s*OneChatApp\/\S+/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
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

    return allowedAuthHosts.some((host) => {
      const trimmed = host.trim();
      return trimmed.length > 0 && hostMatches(target.hostname, trimmed);
    });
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

/**
 * Configures strict permission handlers, sanitized User-Agent, and download tracking
 * on an isolated per-service Electron Session.
 *
 * @param sess - Target Electron Session (`persist:service_<id>`).
 * @param options - Security and download callback options.
 */
export function configureSessionSecurity(sess: Session, options: SessionSecurityOptions): void {
  if (options.stripElectronFromUA) {
    const sanitized = sanitizeUserAgent(sess.getUserAgent());
    sess.setUserAgent(sanitized);
  }

  sess.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const requestingUrl = details?.requestingUrl || webContents.getURL();
    const allowed = ALLOWED_SERVICE_PERMISSIONS.has(permission) && isHttpsOrigin(requestingUrl);
    callback(allowed);
  });

  if (typeof sess.setPermissionCheckHandler === 'function') {
    sess.setPermissionCheckHandler((webContents, permission, requestingOrigin) => {
      const origin = requestingOrigin || webContents?.getURL();
      return ALLOWED_SERVICE_PERMISSIONS.has(permission) && isHttpsOrigin(origin);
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

    if (isAllowedInternalNavigation(url, options.serviceUrl, options.allowedAuthHosts)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 700,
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

  wc.on('will-navigate', (event, url) => {
    if (!isSafeHttpUrl(url)) {
      event.preventDefault();
      return;
    }

    if (!isAllowedInternalNavigation(url, options.serviceUrl, options.allowedAuthHosts)) {
      event.preventDefault();
      shell.openExternal(url).catch(() => {});
    }
  });
}
