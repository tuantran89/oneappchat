import { isSafeHttpUrl } from '@onechat/shared';

/** Largest favicon (bytes) cached into the config as a data URL. */
export const MAX_FAVICON_BYTES = 64 * 1024;

const ALLOWED_TYPES = new Set([
  'image/png',
  'image/x-icon',
  'image/vnd.microsoft.icon',
  'image/svg+xml',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

/** Minimal fetch signature (Electron `session.fetch` or global `fetch`). */
export type FaviconFetcher = (url: string) => Promise<{
  ok: boolean;
  headers: { get: (name: string) => string | null };
  arrayBuffer: () => Promise<ArrayBuffer>;
}>;

/**
 * Orders favicon candidates so crisp PNG/SVG icons are tried before legacy `.ico` files.
 *
 * @param urls - Favicon URLs announced by the page.
 * @returns Safe http(s) URLs sorted by preference, de-duplicated.
 */
export function rankFaviconUrls(urls: string[]): string[] {
  const score = (url: string): number => {
    const lower = url.toLowerCase();
    if (lower.includes('.svg')) return 0;
    if (lower.includes('.png')) return 1;
    if (lower.includes('.ico')) return 3;
    return 2;
  };
  return [...new Set(urls.filter((url) => isSafeHttpUrl(url)))].sort((a, b) => score(a) - score(b));
}

/**
 * Downloads the first usable favicon and returns it as a base64 data URL.
 *
 * @param urls - Favicon URLs announced by the page.
 * @param fetcher - Session-bound fetch so cookies/proxy of the service partition apply.
 * @returns Image data URL, or null when no candidate is a small, valid image.
 */
export async function fetchFaviconDataUrl(
  urls: string[],
  fetcher: FaviconFetcher,
): Promise<string | null> {
  for (const url of rankFaviconUrls(urls).slice(0, 4)) {
    try {
      // eslint-disable-next-line no-await-in-loop
      const response = await fetcher(url);
      if (!response.ok) {
        continue;
      }
      const type = (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
      if (!ALLOWED_TYPES.has(type)) {
        continue;
      }
      // eslint-disable-next-line no-await-in-loop
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length === 0 || buffer.length > MAX_FAVICON_BYTES) {
        continue;
      }
      return `data:${type};base64,${buffer.toString('base64')}`;
    } catch {
      // Try the next candidate; favicons are purely cosmetic.
    }
  }
  return null;
}
