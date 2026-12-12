import {
  AppConfig,
  COMMON_SSO_AUTH_HOSTS,
  RecipeId,
  ServiceInstance,
  isFacebookMessagesUrl,
  isSafeHttpUrl,
} from '@onechat/shared';
import { isLikelyOAuthPopupUrl } from './security';

/** Primary web host aliases per built-in messaging recipe for cross-service URL routing. */
const RECIPE_ROUTING_HOST_ALIASES: Record<Exclude<RecipeId, 'custom'>, readonly string[]> = {
  zalo: ['chat.zalo.me'],
  telegram: ['web.telegram.org'],
  messenger: ['messenger.com', 'www.messenger.com'],
  whatsapp: ['web.whatsapp.com'],
  instagram: ['www.instagram.com', 'instagram.com'],
  'zalo-oa': ['oa.zalo.me'],
  gmail: ['mail.google.com'],
  outlook: ['outlook.office.com', 'outlook.live.com', 'outlook.cloud.microsoft'],
  'google-calendar': ['calendar.google.com'],
  'google-meet': ['meet.google.com'],
  teams: ['teams.cloud.microsoft', 'teams.microsoft.com', 'teams.live.com'],
  'google-drive': ['drive.google.com', 'docs.google.com'],
  onedrive: ['onedrive.live.com', 'onedrive.com'],
  discord: ['discord.com', 'discordapp.com'],
  slack: ['app.slack.com', 'slack.com'],
};

/**
 * Checks whether a candidate hostname matches an expected hostname directly or as a subdomain.
 *
 * @param candidateHost - Lowercase target hostname.
 * @param baseHost - Lowercase base hostname.
 * @returns True on exact or subdomain match.
 */
function hostMatches(candidateHost: string, baseHost: string): boolean {
  const normalizedCandidate = candidateHost.toLowerCase();
  const normalizedBase = baseHost.toLowerCase();
  return (
    normalizedCandidate === normalizedBase || normalizedCandidate.endsWith(`.${normalizedBase}`)
  );
}

/**
 * Strips an optional leading `www.` prefix from a lowercase hostname.
 *
 * @param host - Lowercase hostname.
 * @returns Hostname without leading `www.`.
 */
function stripWww(host: string): string {
  return host.startsWith('www.') ? host.slice(4) : host;
}

/**
 * Normalizes a URL pathname by stripping trailing slashes while keeping `'/'` for root paths.
 *
 * @param pathname - URL pathname string.
 * @returns Normalized lowercase pathname.
 */
function normalizePath(pathname: string): string {
  const lowered = pathname.toLowerCase();
  if (lowered.length <= 1) {
    return '/';
  }
  return lowered.replace(/\/+$/, '') || '/';
}

/**
 * Detects download or desktop-app promotional URLs that should open in the external browser
 * rather than being routed into an existing messaging service tab.
 *
 * @param parsedUrl - Parsed target URL.
 * @returns True if the URL is a known download/promo trap.
 */
function isDownloadOrPromoTrap(parsedUrl: URL): boolean {
  const host = parsedUrl.hostname.toLowerCase();
  const path = parsedUrl.pathname.toLowerCase();

  if (/(?:^|\/)downloads?(?:\/|$)/i.test(path)) {
    return true;
  }

  if ((host === 'zalo.me' || host === 'www.zalo.me') && /^\/pc(?:\/|$)/i.test(path)) {
    return true;
  }

  return false;
}

interface CandidateMatch {
  service: ServiceInstance;
  inActiveWorkspace: boolean;
  isExactHost: boolean;
  pathPrefixLength: number;
}

/**
 * Attempts to match an outbound HTTP(S) link against another configured service in `AppConfig`
 * so links between services (e.g. a Slack message linking to a Teams meeting or custom wiki)
 * open directly inside OneChatApp instead of launching an external browser.
 *
 * Never intercepts SSO identity providers, OAuth/SAML popups, download/promo pages, the
 * originating service itself, or services with `disableInternalRouting: true`.
 *
 * @param targetUrl - Candidate outbound URL.
 * @param config - Current AppConfig.
 * @param sourceServiceId - Optional originating service ID to skip self-routing.
 * @returns Best matching ServiceInstance (preferring the active workspace), or `null`.
 */
export function matchInternalServiceForUrl(
  targetUrl: string,
  config: AppConfig,
  sourceServiceId?: string,
): ServiceInstance | null {
  if (config.settings.internalUrlRoutingEnabled === false) {
    return null;
  }

  if (!isSafeHttpUrl(targetUrl)) {
    return null;
  }

  let target: URL;
  try {
    target = new URL(targetUrl);
  } catch {
    return null;
  }

  const targetHost = target.hostname.toLowerCase();
  const targetPath = normalizePath(target.pathname);

  if (COMMON_SSO_AUTH_HOSTS.some((ssoHost) => hostMatches(targetHost, ssoHost))) {
    return null;
  }

  if (isLikelyOAuthPopupUrl(targetUrl)) {
    return null;
  }

  if (isDownloadOrPromoTrap(target)) {
    return null;
  }

  const matches: CandidateMatch[] = [];

  config.services.forEach((service) => {
    if (service.id === sourceServiceId || service.disableInternalRouting) {
      return;
    }
    if (!isSafeHttpUrl(service.url)) {
      return;
    }

    let svcUrl: URL;
    try {
      svcUrl = new URL(service.url);
    } catch {
      return;
    }

    const svcHost = svcUrl.hostname.toLowerCase();
    const svcPath = normalizePath(svcUrl.pathname);

    if (service.recipeId === 'custom') {
      if (targetHost !== svcHost) {
        return;
      }
      if (svcPath !== '/') {
        const prefixMatches = targetPath === svcPath || targetPath.startsWith(`${svcPath}/`);
        if (!prefixMatches) {
          return;
        }
      }
      matches.push({
        service,
        inActiveWorkspace: service.workspaceId === config.activeWorkspaceId,
        isExactHost: true,
        pathPrefixLength: svcPath === '/' ? 0 : svcPath.length,
      });
      return;
    }

    if (
      service.recipeId === 'messenger' &&
      (targetHost === 'facebook.com' || targetHost.endsWith('.facebook.com'))
    ) {
      if (isFacebookMessagesUrl(target)) {
        matches.push({
          service,
          inActiveWorkspace: service.workspaceId === config.activeWorkspaceId,
          isExactHost: stripWww(targetHost) === stripWww(svcHost),
          pathPrefixLength: 0,
        });
      }
      return;
    }

    const exactHostMatch = targetHost === svcHost || stripWww(targetHost) === stripWww(svcHost);
    const subdomainMatch = !exactHostMatch && hostMatches(targetHost, stripWww(svcHost));
    const aliasHosts = RECIPE_ROUTING_HOST_ALIASES[service.recipeId] ?? [];
    const aliasMatch =
      !exactHostMatch &&
      !subdomainMatch &&
      aliasHosts.some((alias) => hostMatches(targetHost, alias));

    if (!exactHostMatch && !subdomainMatch && !aliasMatch) {
      return;
    }

    matches.push({
      service,
      inActiveWorkspace: service.workspaceId === config.activeWorkspaceId,
      isExactHost: exactHostMatch,
      pathPrefixLength: 0,
    });
  });

  if (matches.length === 0) {
    return null;
  }

  matches.sort((a, b) => {
    if (a.inActiveWorkspace !== b.inActiveWorkspace) {
      return a.inActiveWorkspace ? -1 : 1;
    }
    if (a.isExactHost !== b.isExactHost) {
      return a.isExactHost ? -1 : 1;
    }
    if (a.pathPrefixLength !== b.pathPrefixLength) {
      return b.pathPrefixLength - a.pathPrefixLength;
    }
    return a.service.order - b.service.order;
  });

  return matches[0].service;
}
