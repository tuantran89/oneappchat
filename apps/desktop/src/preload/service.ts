import { ipcRenderer } from 'electron';
import type { IpcRenderer } from 'electron';
import type {
  BadgeCount,
  IPC_CHANNELS,
  ServiceBadgePayload,
  ServiceNotificationPayload,
} from '@onechat/shared';
import { detectBadgeCount } from './recipes/detectors';

const SERVICE_BADGE_CHANNEL: typeof IPC_CHANNELS.SERVICE_BADGE = 'service:badge';
const SERVICE_NOTIFICATION_CHANNEL: typeof IPC_CHANNELS.SERVICE_NOTIFICATION =
  'service:notification';

const SERVICE_ID_PREFIX = '--onechat-service-id=';
const RECIPE_ID_PREFIX = '--onechat-recipe-id=';
const NOTIF_NONCE_PREFIX = '--onechat-notif-nonce=';

const BADGE_THROTTLE_MS = 400;
const BADGE_POLL_INTERVAL_MS = 1500;
const MAX_NOTIF_TITLE_LEN = 200;
const MAX_NOTIF_BODY_LEN = 500;
const MAX_NOTIF_TAG_LEN = 128;

const LEGACY_NONCE_KEY = '__onechatNotifNonce';

/**
 * Message `type` constant posted by the main-world Notification shim to this preload.
 */
export const SERVICE_NOTIFICATION_MESSAGE_TYPE = 'onechat:notification';

/**
 * Parsed runtime parameters injected by main process via `additionalArguments`.
 */
export interface ServicePreloadArgs {
  serviceId: string;
  recipeId: string;
  notifNonce: string;
}

/**
 * Parse OneChatApp service preload arguments from `process.argv`.
 *
 * @param argv - Process argument vector.
 * @returns Extracted serviceId, recipeId (defaulting to `'custom'`), and notifNonce.
 */
export function parseServicePreloadArgs(argv: readonly string[]): ServicePreloadArgs {
  let serviceId = '';
  let recipeId = 'custom';
  let notifNonce = '';

  for (const arg of argv) {
    if (arg.startsWith(SERVICE_ID_PREFIX)) {
      serviceId = arg.slice(SERVICE_ID_PREFIX.length).trim();
    } else if (arg.startsWith(RECIPE_ID_PREFIX)) {
      const value = arg.slice(RECIPE_ID_PREFIX.length).trim();
      if (value.length > 0) {
        recipeId = value;
      }
    } else if (arg.startsWith(NOTIF_NONCE_PREFIX)) {
      notifNonce = arg.slice(NOTIF_NONCE_PREFIX.length).trim();
    }
  }

  return { serviceId, recipeId, notifNonce };
}

/**
 * Validate and sanitize a `window.postMessage` payload from the main-world Notification shim.
 *
 * @param event - Incoming MessageEvent on window.
 * @param expectedWindow - Expected `window` reference to reject cross-frame spoofing.
 * @param expectedNonce - Per-view cryptographic nonce injected by the main process.
 * @param serviceId - Owning service instance ID.
 * @returns Sanitized notification payload or `null` if invalid/unauthorized.
 */
export function extractValidatedNotification(
  event: MessageEvent,
  expectedWindow: Window,
  expectedNonce: string,
  serviceId: string,
): ServiceNotificationPayload | null {
  if (!expectedNonce || !serviceId) {
    return null;
  }
  if (event.source !== expectedWindow) {
    return null;
  }
  const { data } = event;
  if (!data || typeof data !== 'object') {
    return null;
  }
  const record = data as Record<string, unknown>;
  const hasTypedEnvelope =
    record.type === SERVICE_NOTIFICATION_MESSAGE_TYPE &&
    typeof record.nonce === 'string' &&
    record.nonce === expectedNonce;
  const hasLegacyNonce =
    typeof record[LEGACY_NONCE_KEY] === 'string' && record[LEGACY_NONCE_KEY] === expectedNonce;

  if (!hasTypedEnvelope && !hasLegacyNonce) {
    return null;
  }
  const rawTitle = typeof record.title === 'string' ? record.title.trim() : '';
  if (rawTitle.length === 0) {
    return null;
  }
  const rawBody = typeof record.body === 'string' ? record.body.trim() : '';
  const rawTag = typeof record.tag === 'string' ? record.tag.trim() : undefined;

  return {
    serviceId,
    title: rawTitle.slice(0, MAX_NOTIF_TITLE_LEN),
    body: rawBody.slice(0, MAX_NOTIF_BODY_LEN),
    tag: rawTag ? rawTag.slice(0, MAX_NOTIF_TAG_LEN) : undefined,
  };
}

/**
 * Initialize throttled badge detection, fallback polling, and nonce-gated notification forwarding.
 *
 * @param options - Runtime configuration and injectable dependencies for testing.
 * @returns Cleanup callback that stops observers, timers, and message listeners.
 */
export function initServicePreload(options: {
  args: ServicePreloadArgs;
  win?: Window;
  doc?: Document;
  ipc?: Pick<IpcRenderer, 'send'>;
  pollIntervalMs?: number;
  throttleMs?: number;
}): () => void {
  const { args } = options;
  const targetWindow = options.win ?? window;
  const targetDoc = options.doc ?? document;
  const ipc = options.ipc ?? ipcRenderer;
  const pollIntervalMs = options.pollIntervalMs ?? BADGE_POLL_INTERVAL_MS;
  const throttleMs = options.throttleMs ?? BADGE_THROTTLE_MS;

  if (!args.serviceId) {
    return () => {};
  }

  let lastEmitted: BadgeCount | null = null;
  let throttleTimer: ReturnType<typeof setTimeout> | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let observer: MutationObserver | null = null;

  const emitBadgeIfChanged = (): void => {
    const next = detectBadgeCount(args.recipeId, targetDoc, targetDoc.title);
    if (
      lastEmitted &&
      lastEmitted.direct === next.direct &&
      lastEmitted.indirect === next.indirect
    ) {
      return;
    }
    lastEmitted = next;
    const payload: ServiceBadgePayload = {
      serviceId: args.serviceId,
      direct: next.direct,
      indirect: next.indirect,
    };
    ipc.send(SERVICE_BADGE_CHANNEL, payload);
  };

  const scheduleEmit = (): void => {
    if (throttleTimer !== null) {
      return;
    }
    throttleTimer = setTimeout(() => {
      throttleTimer = null;
      emitBadgeIfChanged();
    }, throttleMs);
  };

  const startObservers = (): void => {
    emitBadgeIfChanged();

    if (typeof MutationObserver !== 'undefined') {
      observer = new MutationObserver(() => {
        scheduleEmit();
      });
      const rootTarget = targetDoc.documentElement ?? targetDoc.body;
      if (rootTarget) {
        observer.observe(rootTarget, {
          subtree: true,
          childList: true,
          characterData: true,
          attributes: true,
          attributeFilter: ['class', 'aria-label', 'data-onechat-unread'],
        });
      }
    }

    pollTimer = setInterval(() => {
      emitBadgeIfChanged();
    }, pollIntervalMs);
  };

  const onMessage = (event: MessageEvent): void => {
    const payload = extractValidatedNotification(
      event,
      targetWindow,
      args.notifNonce,
      args.serviceId,
    );
    if (payload) {
      ipc.send(SERVICE_NOTIFICATION_CHANNEL, payload);
    }
  };

  targetWindow.addEventListener('message', onMessage);

  const onDomReady = (): void => {
    startObservers();
  };

  if (targetDoc.readyState === 'loading') {
    targetWindow.addEventListener('DOMContentLoaded', onDomReady, { once: true });
  } else {
    startObservers();
  }

  const cleanup = (): void => {
    targetWindow.removeEventListener('message', onMessage);
    targetWindow.removeEventListener('DOMContentLoaded', onDomReady);
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (throttleTimer !== null) {
      clearTimeout(throttleTimer);
      throttleTimer = null;
    }
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  targetWindow.addEventListener('beforeunload', cleanup, { once: true });
  return cleanup;
}

if (
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  typeof window !== 'undefined'
) {
  const parsedArgs = parseServicePreloadArgs(process.argv);
  if (parsedArgs.serviceId) {
    initServicePreload({ args: parsedArgs });
  }
}
