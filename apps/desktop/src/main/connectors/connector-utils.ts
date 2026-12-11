import type { NativeConnectorId, NativeConnectorStatus } from '@onechat/shared';

/**
 * Creates a clean initial `NativeConnectorStatus` snapshot in the `disconnected` state.
 *
 * @param connectorId - Target native connector identifier.
 * @returns Initial disconnected status snapshot.
 */
export function createInitialConnectorStatus(
  connectorId: NativeConnectorId,
): NativeConnectorStatus {
  return {
    connectorId,
    state: 'disconnected',
    accountLabel: null,
    username: null,
    linkedServiceId: null,
    lastSyncAt: null,
    error: null,
    authStep: 'none',
  };
}

/**
 * Waits for `delayMs` milliseconds, resolving immediately if `signal` aborts.
 *
 * @param delayMs - Backoff or poll interval duration in milliseconds.
 * @param signal - AbortSignal cancelling the sleep.
 */
export function abortableDelay(delayMs: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted || delayMs <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let timer: NodeJS.Timeout;
    const onAbort = (): void => {
      clearTimeout(timer);
      resolve();
    };
    timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, delayMs);
    if (typeof timer.unref === 'function') {
      timer.unref();
    }
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Scrubs all non-empty sensitive token strings from an arbitrary message before surfacing it.
 *
 * @param message - Raw error or diagnostic string.
 * @param secrets - Sensitive credential strings to redact.
 * @returns Redacted message string.
 */
export function redactSecrets(
  message: string,
  secrets: ReadonlyArray<string | null | undefined>,
): string {
  let sanitized = message;
  secrets.forEach((secret) => {
    if (secret && secret.length > 0) {
      sanitized = sanitized.split(secret).join('[REDACTED]');
    }
  });
  return sanitized;
}

/**
 * Strips HTML markup from rich message bodies (such as Microsoft Teams HTML messages)
 * while preserving readable plain text.
 *
 * @param raw - Raw plain text or HTML string.
 * @returns Normalized plain-text string.
 */
export function stripHtmlToText(raw: string | undefined | null): string {
  if (!raw) {
    return '';
  }
  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/**
 * Normalizes a Unix epoch seconds/milliseconds or ISO date input into an ISO-8601 string.
 *
 * @param rawDate - Optional timestamp value.
 * @returns Valid ISO-8601 timestamp string.
 */
export function toIsoTimestamp(rawDate: string | number | undefined | null): string {
  if (typeof rawDate === 'number' && Number.isFinite(rawDate)) {
    const ms = rawDate < 1_000_000_000_000 ? rawDate * 1000 : rawDate;
    return new Date(ms).toISOString();
  }
  if (typeof rawDate === 'string' && rawDate.trim().length > 0) {
    const numeric = Number(rawDate);
    if (Number.isFinite(numeric) && /^\d+(\.\d+)?$/.test(rawDate.trim())) {
      const ms = numeric < 1_000_000_000_000 ? numeric * 1000 : numeric;
      return new Date(ms).toISOString();
    }
    const parsed = Date.parse(rawDate);
    if (!Number.isNaN(parsed)) {
      return new Date(parsed).toISOString();
    }
  }
  return new Date().toISOString();
}

/** Options controlling the shared abortable delta-polling loop. */
export interface PollLoopOptions {
  signal: AbortSignal;
  pollIntervalMs: number;
  errorBaseDelayMs: number;
  errorMaxDelayMs: number;
  task: (signal: AbortSignal) => Promise<void>;
}

/**
 * Runs an abortable periodic polling task with exponential backoff on transient failures.
 *
 * @param options - Polling schedule, abort signal, and async iteration task.
 */
export async function runAbortablePollLoop(options: PollLoopOptions): Promise<void> {
  const { signal, pollIntervalMs, errorBaseDelayMs, errorMaxDelayMs, task } = options;
  let consecutiveErrors = 0;

  while (!signal.aborted) {
    // eslint-disable-next-line no-await-in-loop
    await abortableDelay(pollIntervalMs, signal);
    if (signal.aborted) {
      break;
    }

    try {
      // eslint-disable-next-line no-await-in-loop
      await task(signal);
      consecutiveErrors = 0;
    } catch {
      if (signal.aborted) {
        break;
      }
      consecutiveErrors += 1;
      const backoff = Math.min(errorMaxDelayMs, errorBaseDelayMs * 2 ** (consecutiveErrors - 1));
      // eslint-disable-next-line no-await-in-loop
      await abortableDelay(backoff, signal);
    }
  }
}
