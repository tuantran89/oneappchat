import { ipcRenderer } from 'electron';
import type { IpcRenderer } from 'electron';
import type {
  BadgeCount,
  IPC_CHANNELS,
  RecipeBadgeTarget,
  RecipeId,
  ServiceBadgePayload,
  ServiceNotificationPayload,
} from '@onechat/shared';
import { RECIPE_BADGE_TARGETS, detectBadgeCount } from './recipes/detectors';

const SERVICE_BADGE_CHANNEL: typeof IPC_CHANNELS.SERVICE_BADGE = 'service:badge';
const SERVICE_NOTIFICATION_CHANNEL: typeof IPC_CHANNELS.SERVICE_NOTIFICATION =
  'service:notification';

const SERVICE_ID_PREFIX = '--onechat-service-id=';
const RECIPE_ID_PREFIX = '--onechat-recipe-id=';
const NOTIF_NONCE_PREFIX = '--onechat-notif-nonce=';

const BADGE_THROTTLE_MS = 400;
export const BADGE_POLL_INTERVAL_MS = 5000;
export const BADGE_HIDDEN_POLL_INTERVAL_MS = 15000;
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
 * Resolves the DOM badge observation target metadata for a recipe ID.
 *
 * @param recipeId - Target recipe identifier.
 * @returns Matching `RecipeBadgeTarget`, falling back to `custom`.
 */
export function resolveBadgeTarget(recipeId: string): RecipeBadgeTarget {
  if (Object.prototype.hasOwnProperty.call(RECIPE_BADGE_TARGETS, recipeId)) {
    return RECIPE_BADGE_TARGETS[recipeId as RecipeId];
  }
  return RECIPE_BADGE_TARGETS.custom;
}

/**
 * Safely runs `doc.querySelector(selector)` without throwing on partial/mock documents.
 *
 * @param doc - Target Document.
 * @param selector - CSS selector.
 * @returns First matching Element or `null`.
 */
function safeQuerySelector(doc: Document | null | undefined, selector: string): Element | null {
  if (!doc || typeof doc.querySelector !== 'function') {
    return null;
  }
  try {
    return doc.querySelector(selector);
  } catch {
    return null;
  }
}

/**
 * Checks whether a DOM node matches or contains any unread badge selector.
 *
 * @param node - Candidate DOM node from a MutationRecord.
 * @param badgeSelectors - Recipe unread badge CSS selectors.
 * @returns True if the node or its ancestor/descendant matches a badge selector.
 */
function nodeMatchesBadgeSelector(
  node: Node | null | undefined,
  badgeSelectors: readonly string[],
): boolean {
  if (!node) {
    return false;
  }
  const el =
    node.nodeType === 1
      ? (node as Element)
      : ((node as { parentElement?: Element | null }).parentElement ?? null);
  if (!el) {
    return false;
  }

  for (const selector of badgeSelectors) {
    try {
      if (typeof el.matches === 'function' && el.matches(selector)) {
        return true;
      }
      if (typeof el.closest === 'function' && el.closest(selector)) {
        return true;
      }
      if (typeof el.querySelector === 'function' && el.querySelector(selector)) {
        return true;
      }
    } catch {
      // Ignore unsupported selectors on synthetic nodes.
    }
  }
  return false;
}

/**
 * Filters `MutationRecord[]` to determine whether badge re-detection should be scheduled.
 * Synthetic callbacks passing an empty list return `true` to support deterministic unit tests.
 *
 * @param mutations - Mutation records delivered by `MutationObserver`.
 * @param badgeSelectors - Recipe unread badge CSS selectors.
 * @returns True if at least one mutation relates to a badge element (or list is empty).
 */
export function hasRelevantBadgeMutation(
  mutations: readonly MutationRecord[],
  badgeSelectors: readonly string[],
): boolean {
  if (mutations.length === 0) {
    return true;
  }
  for (const record of mutations) {
    if (nodeMatchesBadgeSelector(record.target, badgeSelectors)) {
      return true;
    }
    if (record.addedNodes) {
      for (let i = 0; i < record.addedNodes.length; i += 1) {
        if (nodeMatchesBadgeSelector(record.addedNodes[i], badgeSelectors)) {
          return true;
        }
      }
    }
    if (record.removedNodes) {
      for (let i = 0; i < record.removedNodes.length; i += 1) {
        if (nodeMatchesBadgeSelector(record.removedNodes[i], badgeSelectors)) {
          return true;
        }
      }
    }
  }
  return false;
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
 * Initialize scoped throttled badge detection, visibility-aware adaptive polling,
 * lightweight `<title>` observation, and nonce-gated notification forwarding.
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
  hiddenPollIntervalMs?: number;
  throttleMs?: number;
}): () => void {
  const { args } = options;
  const targetWindow = options.win ?? window;
  const targetDoc = options.doc ?? document;
  const ipc = options.ipc ?? ipcRenderer;
  const visiblePollIntervalMs = options.pollIntervalMs ?? BADGE_POLL_INTERVAL_MS;
  const hiddenPollIntervalMs = options.hiddenPollIntervalMs ?? BADGE_HIDDEN_POLL_INTERVAL_MS;
  const throttleMs = options.throttleMs ?? BADGE_THROTTLE_MS;

  if (!args.serviceId) {
    return () => {};
  }

  const badgeTarget = resolveBadgeTarget(args.recipeId);
  let lastEmitted: BadgeCount | null = null;
  let throttleTimer: ReturnType<typeof setTimeout> | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let badgeObserver: MutationObserver | null = null;
  let titleObserver: MutationObserver | null = null;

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

  const startPollTimer = (): void => {
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    const intervalMs = targetDoc.hidden === true ? hiddenPollIntervalMs : visiblePollIntervalMs;
    pollTimer = setInterval(() => {
      emitBadgeIfChanged();
    }, intervalMs);
  };

  const attachTitleObserver = (): void => {
    if (typeof MutationObserver === 'undefined') {
      return;
    }
    const titleEl = safeQuerySelector(targetDoc, 'title');
    if (titleEl) {
      titleObserver = new MutationObserver(() => {
        scheduleEmit();
      });
      titleObserver.observe(titleEl, {
        childList: true,
        characterData: true,
        subtree: true,
      });
      return;
    }

    if (targetDoc.head) {
      titleObserver = new MutationObserver(() => {
        const createdTitle = safeQuerySelector(targetDoc, 'title');
        if (createdTitle && titleObserver) {
          titleObserver.disconnect();
          titleObserver.observe(createdTitle, {
            childList: true,
            characterData: true,
            subtree: true,
          });
        }
        scheduleEmit();
      });
      titleObserver.observe(targetDoc.head, {
        childList: true,
        subtree: false,
      });
    }
  };

  const resolveContainerRoot = (): Node | null => {
    for (const selector of badgeTarget.containerSelectors) {
      const matched = safeQuerySelector(targetDoc, selector);
      if (matched) {
        return matched;
      }
    }
    return targetDoc.body ?? targetDoc.documentElement ?? null;
  };

  const startObservers = (): void => {
    emitBadgeIfChanged();
    attachTitleObserver();

    if (typeof MutationObserver !== 'undefined') {
      const containerRoot = resolveContainerRoot();
      if (containerRoot) {
        badgeObserver = new MutationObserver((mutations) => {
          if (hasRelevantBadgeMutation(mutations, badgeTarget.badgeSelectors)) {
            scheduleEmit();
          }
        });
        badgeObserver.observe(containerRoot, {
          subtree: true,
          childList: true,
          characterData: false,
          attributes: true,
          attributeFilter: [...badgeTarget.attributes],
        });
      }
    }

    startPollTimer();
  };

  const onVisibilityChange = (): void => {
    startPollTimer();
    if (targetDoc.hidden !== true) {
      emitBadgeIfChanged();
    }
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
  if (typeof targetDoc.addEventListener === 'function') {
    targetDoc.addEventListener('visibilitychange', onVisibilityChange);
  }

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
    if (typeof targetDoc.removeEventListener === 'function') {
      targetDoc.removeEventListener('visibilitychange', onVisibilityChange);
    }
    if (badgeObserver) {
      badgeObserver.disconnect();
      badgeObserver = null;
    }
    if (titleObserver) {
      titleObserver.disconnect();
      titleObserver = null;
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
