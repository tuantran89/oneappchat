import type { BadgeCount, RecipeId } from './index';

const MAX_BADGE_COUNT = 9999;

/**
 * DOM scoping and attribute filter metadata used by service preloads to observe
 * unread badge changes without attaching broad characterData observers to the full page.
 */
export interface RecipeBadgeTarget {
  containerSelectors: readonly string[];
  badgeSelectors: readonly string[];
  attributes: readonly string[];
}

const OBSERVED_BADGE_ATTRIBUTES: readonly string[] = [
  'class',
  'aria-label',
  'data-testid',
  'data-tid',
  'data-icon',
  'data-id',
  'data-qa',
  'data-inp',
  'data-onechat-unread',
];

/**
 * Per-recipe DOM container, unread badge, and observed attribute selectors.
 */
export const RECIPE_BADGE_TARGETS: Record<RecipeId, RecipeBadgeTarget> = {
  zalo: {
    containerSelectors: [
      '#conversationListId',
      '#sidebarNav',
      '[data-id="div_Main_TabMsg"]',
      '[role="navigation"]',
    ],
    badgeSelectors: [
      '[data-id*="unread"]',
      '.conv-unread',
      '.unread-count',
      '[class*="badge-unread"]',
    ],
    attributes: OBSERVED_BADGE_ATTRIBUTES,
  },
  telegram: {
    containerSelectors: ['#LeftColumn', '#column-left', '.chatlist-top', '.chat-list'],
    badgeSelectors: ['.Badge.unread', '.dialog-subtitle-badge-unread', '.unread-count'],
    attributes: OBSERVED_BADGE_ATTRIBUTES,
  },
  messenger: {
    containerSelectors: [
      '[role="navigation"]',
      '[aria-label*="Chats" i]',
      '[data-testid="mwthreadlist-item-list"]',
    ],
    badgeSelectors: [
      '[data-testid*="unread"]',
      '[aria-label*="unread message" i]',
      '[aria-label*="unread chat" i]',
    ],
    attributes: OBSERVED_BADGE_ATTRIBUTES,
  },
  whatsapp: {
    containerSelectors: ['#pane-side', '#side', '[aria-label*="Chat list" i]'],
    badgeSelectors: [
      '[data-testid="icon-unread-count"]',
      'span[aria-label*="unread message" i]',
      '[data-testid="muted"]',
      '[data-icon="muted"]',
    ],
    attributes: OBSERVED_BADGE_ATTRIBUTES,
  },
  discord: {
    containerSelectors: [
      'nav[aria-label*="Servers" i]',
      'nav[aria-label*="Channels" i]',
      '[class*="sidebar"]',
    ],
    badgeSelectors: [
      '[class*="numberBadge"]',
      '[class*="unreadImportant"]',
      '[class*="modeUnread"]',
    ],
    attributes: OBSERVED_BADGE_ATTRIBUTES,
  },
  slack: {
    containerSelectors: [
      '.p-channel_sidebar',
      '[data-qa="channel_sidebar"]',
      '[role="navigation"]',
    ],
    badgeSelectors: [
      '.p-channel_sidebar__badge',
      '[data-qa="channel_sidebar_badge"]',
      '.p-channel_sidebar__channel--unread',
      '[data-qa="channel_sidebar_name_unread"]',
    ],
    attributes: OBSERVED_BADGE_ATTRIBUTES,
  },
  teams: {
    containerSelectors: ['[data-tid="app-bar"]', '[data-tid="chat-list"]', '[role="navigation"]'],
    badgeSelectors: [
      '[data-tid="app-bar-badge"]',
      '[data-tid*="unread-badge"]',
      '[class*="unread-badge"]',
      '[aria-label*="unread" i][role="status"]',
      '[data-tid*="chat-list-item"][aria-label*="unread" i]',
      '[data-inp*="unread"]',
    ],
    attributes: OBSERVED_BADGE_ATTRIBUTES,
  },
  instagram: {
    containerSelectors: ['[role="navigation"]', '[aria-label*="Direct" i]', 'main'],
    badgeSelectors: [
      'a[href*="/direct/"] [aria-label]',
      '[data-testid*="unread"]',
      '[aria-label*="unread" i]',
    ],
    attributes: OBSERVED_BADGE_ATTRIBUTES,
  },
  'zalo-oa': {
    containerSelectors: [
      '#conversationListId',
      '#sidebarNav',
      '[data-id="div_Main_TabMsg"]',
      '[role="navigation"]',
    ],
    badgeSelectors: [
      '[data-id*="unread"]',
      '.conv-unread',
      '.unread-count',
      '[class*="badge-unread"]',
    ],
    attributes: OBSERVED_BADGE_ATTRIBUTES,
  },
  gmail: {
    containerSelectors: ['[role="navigation"]', '.ain', '.TK'],
    badgeSelectors: ['.bsU', '[aria-label*="unread" i]'],
    attributes: OBSERVED_BADGE_ATTRIBUTES,
  },
  outlook: {
    containerSelectors: ['[role="navigation"]', '[aria-label*="Folders" i]', 'aside'],
    badgeSelectors: [
      '[class*="unreadCount"]',
      '[aria-label*="unread" i]',
      'span[title*="unread" i]',
    ],
    attributes: OBSERVED_BADGE_ATTRIBUTES,
  },
  'google-calendar': {
    containerSelectors: ['[role="banner"]', '[role="navigation"]', 'aside'],
    badgeSelectors: ['[data-onechat-unread]', '[aria-label*="unread" i]'],
    attributes: OBSERVED_BADGE_ATTRIBUTES,
  },
  'google-meet': {
    containerSelectors: ['[role="main"]', '[role="navigation"]', 'aside'],
    badgeSelectors: [
      '[data-onechat-unread]',
      '[aria-label*="waiting" i]',
      '[aria-label*="unread" i]',
    ],
    attributes: OBSERVED_BADGE_ATTRIBUTES,
  },
  'google-drive': {
    containerSelectors: ['[role="navigation"]', '[role="main"]', 'aside'],
    badgeSelectors: [
      '[data-onechat-unread]',
      '[data-testid*="unread"]',
      '[aria-label*="unread" i]',
    ],
    attributes: OBSERVED_BADGE_ATTRIBUTES,
  },
  onedrive: {
    containerSelectors: ['[role="navigation"]', '[role="main"]', 'aside'],
    badgeSelectors: ['[data-onechat-unread]', '[class*="unread"]', '[aria-label*="unread" i]'],
    attributes: OBSERVED_BADGE_ATTRIBUTES,
  },
  custom: {
    containerSelectors: ['nav', '[role="navigation"]', 'aside'],
    badgeSelectors: ['[data-onechat-unread]'],
    attributes: OBSERVED_BADGE_ATTRIBUTES,
  },
};

/**
 * Clamp and sanitize a numeric unread count to a non-negative integer.
 *
 * @param value - Raw candidate number.
 * @returns Finite non-negative integer bounded by MAX_BADGE_COUNT.
 */
function sanitizeCount(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return Math.min(Math.floor(value), MAX_BADGE_COUNT);
}

/**
 * Extract the first positive integer from a badge label such as `"12"`, `"99+"`, or `"5 unread"`.
 *
 * @param raw - Raw string from a DOM node or aria-label.
 * @returns Parsed non-negative integer, or 0 if no number is found.
 */
export function parsePositiveInt(raw: string | null | undefined): number {
  if (!raw || typeof raw !== 'string') {
    return 0;
  }
  const match = raw.match(/\d+/);
  if (!match) {
    return 0;
  }
  return sanitizeCount(Number.parseInt(match[0], 10));
}

/**
 * Parse unread counts embedded in a page title such as `"(3) Zalo"`, `"[12] Chat"`, or `"(99+)"`.
 *
 * @param title - Document title string.
 * @returns Parsed direct unread count from title brackets/parentheses.
 */
export function parseTitleBadgeCount(title: string | null | undefined): number {
  if (!title || typeof title !== 'string') {
    return 0;
  }
  const match = title.match(/[([](?:\s*)(\d+)\+?(?:\s*)[)\]]/);
  if (!match) {
    return 0;
  }
  return sanitizeCount(Number.parseInt(match[1], 10));
}

/**
 * Safely query elements from a Document without throwing on invalid selectors or null nodes.
 *
 * @param doc - Target DOM Document.
 * @param selector - CSS selector string.
 * @returns Array of matched elements, or empty array on failure.
 */
function safeQueryAll(doc: Document | null | undefined, selector: string): Element[] {
  if (!doc || typeof doc.querySelectorAll !== 'function') {
    return [];
  }
  try {
    return Array.from(doc.querySelectorAll(selector));
  } catch {
    return [];
  }
}

/**
 * Sum numeric counts parsed from element text content or `aria-label` attributes.
 *
 * @param elements - Matched DOM elements.
 * @param countDotAsOne - Whether matched elements without digits count as 1 unread item.
 * @returns Aggregated non-negative unread count.
 */
function sumElementCounts(elements: Element[], countDotAsOne = false): number {
  let total = 0;
  for (const el of elements) {
    const textCount = parsePositiveInt(el.textContent);
    if (textCount > 0) {
      total += textCount;
      continue;
    }
    const ariaCount = parsePositiveInt(el.getAttribute('aria-label'));
    if (ariaCount > 0) {
      total += ariaCount;
      continue;
    }
    if (countDotAsOne) {
      total += 1;
    }
  }
  return sanitizeCount(total);
}

/**
 * Detect unread counts for Zalo Web (`https://chat.zalo.me`).
 */
export function detectZaloBadge(doc: Document, title: string): BadgeCount {
  const titleDirect = parseTitleBadgeCount(title);
  const directNodes = safeQueryAll(
    doc,
    '[data-id*="unread"]:not([class*="muted"]), .conv-unread:not(.muted), .unread-count:not(.muted), [class*="badge-unread"]:not([class*="muted"])',
  );
  const mutedNodes = safeQueryAll(
    doc,
    '[data-id*="unread"][class*="muted"], .conv-unread.muted, [class*="muted"][class*="unread"]',
  );

  const domDirect = sumElementCounts(directNodes);
  const indirect = sumElementCounts(mutedNodes, true);
  return {
    direct: Math.max(titleDirect, domDirect),
    indirect,
  };
}

/**
 * Detect unread counts for Telegram Web (Web A and Web K).
 */
export function detectTelegramBadge(doc: Document, title: string): BadgeCount {
  const titleDirect = parseTitleBadgeCount(title);
  const activeNodes = safeQueryAll(
    doc,
    '.Badge.unread:not(.muted), .dialog-subtitle-badge-unread:not(.is-muted), .unread-count:not(.muted)',
  );
  const mutedNodes = safeQueryAll(
    doc,
    '.Badge.unread.muted, .dialog-subtitle-badge-unread.is-muted, .unread-count.muted',
  );

  const domDirect = sumElementCounts(activeNodes);
  const indirect = sumElementCounts(mutedNodes, true);
  return {
    direct: Math.max(titleDirect, domDirect),
    indirect,
  };
}

/**
 * Detect unread counts for Facebook Messenger Web.
 */
export function detectMessengerBadge(doc: Document, title: string): BadgeCount {
  const titleDirect = parseTitleBadgeCount(title);
  const unreadNodes = safeQueryAll(
    doc,
    '[data-testid*="unread"], [aria-label*="unread message" i], [aria-label*="unread chat" i]',
  );
  const domDirect = sumElementCounts(unreadNodes, true);
  return {
    direct: Math.max(titleDirect, domDirect),
    indirect: 0,
  };
}

/**
 * Detect unread counts for WhatsApp Web.
 */
export function detectWhatsappBadge(doc: Document, title: string): BadgeCount {
  const titleDirect = parseTitleBadgeCount(title);
  const unreadNodes = safeQueryAll(
    doc,
    '[data-testid="icon-unread-count"], span[aria-label*="unread message" i]',
  );

  let directDom = 0;
  let indirectDom = 0;

  for (const el of unreadNodes) {
    const count =
      parsePositiveInt(el.textContent) || parsePositiveInt(el.getAttribute('aria-label'));
    const container = el.closest('[role="listitem"], [data-testid="cell-frame-container"]');
    const isMuted = Boolean(
      container && container.querySelector('[data-testid="muted"], [data-icon="muted"]'),
    );
    if (isMuted) {
      indirectDom += count > 0 ? count : 1;
    } else {
      directDom += count;
    }
  }

  return {
    direct: Math.max(titleDirect, sanitizeCount(directDom)),
    indirect: sanitizeCount(indirectDom),
  };
}

/**
 * Detect mention (`direct`) and unread channel (`indirect`) counts for Discord Web.
 */
export function detectDiscordBadge(doc: Document, title: string): BadgeCount {
  const titleDirect = parseTitleBadgeCount(title);
  const hasTitleDot = /^\s*[•●]/.test(title || '');
  const mentionNodes = safeQueryAll(doc, '[class*="numberBadge"]');
  const unreadChannelNodes = safeQueryAll(doc, '[class*="unreadImportant"], [class*="modeUnread"]');

  const domMentions = sumElementCounts(mentionNodes);
  const domIndirect = unreadChannelNodes.length;
  const indirect = Math.max(hasTitleDot ? 1 : 0, sanitizeCount(domIndirect));

  return {
    direct: Math.max(titleDirect, domMentions),
    indirect,
  };
}

/**
 * Detect mention (`direct`) and unread channel (`indirect`) counts for Slack Web.
 */
export function detectSlackBadge(doc: Document, title: string): BadgeCount {
  const titleDirect = parseTitleBadgeCount(title);
  const hasTitleIndirect = /^\s*[*!•]/.test(title || '');
  const mentionNodes = safeQueryAll(
    doc,
    '.p-channel_sidebar__badge, [data-qa="channel_sidebar_badge"]',
  );
  const unreadNodes = safeQueryAll(
    doc,
    '.p-channel_sidebar__channel--unread, [data-qa="channel_sidebar_name_unread"]',
  );

  const domDirect = sumElementCounts(mentionNodes);
  const domIndirect = unreadNodes.length;

  return {
    direct: Math.max(titleDirect, domDirect),
    indirect: Math.max(hasTitleIndirect ? 1 : 0, sanitizeCount(domIndirect)),
  };
}

/**
 * Detect unread and mention counts for Microsoft Teams Web (`teams.cloud.microsoft`).
 */
export function detectTeamsBadge(doc: Document, title: string): BadgeCount {
  const titleDirect = parseTitleBadgeCount(title);
  const badgeNodes = safeQueryAll(
    doc,
    '[data-tid="app-bar-badge"], [data-tid*="unread-badge"], [class*="unread-badge"], [aria-label*="unread" i][role="status"]',
  );
  const unreadItems = safeQueryAll(
    doc,
    '[data-tid*="chat-list-item"][aria-label*="unread" i], [data-inp*="unread"]',
  );

  const domDirect = sumElementCounts(badgeNodes);
  const domIndirect = unreadItems.length;

  return {
    direct: Math.max(titleDirect, domDirect),
    indirect: domDirect === 0 ? sanitizeCount(domIndirect) : 0,
  };
}

/**
 * Detect unread counts for Instagram Direct (`https://www.instagram.com/direct/inbox/`).
 */
export function detectInstagramBadge(doc: Document, title: string): BadgeCount {
  const titleDirect = parseTitleBadgeCount(title);
  const unreadNodes = safeQueryAll(
    doc,
    'a[href*="/direct/"] [aria-label], [data-testid*="unread"], [aria-label*="unread" i]',
  );
  const domDirect = sumElementCounts(unreadNodes);
  return {
    direct: Math.max(titleDirect, domDirect),
    indirect: 0,
  };
}

/**
 * Detect unread counts for Zalo Official Account (`https://oa.zalo.me/chatv2`).
 */
export function detectZaloOaBadge(doc: Document, title: string): BadgeCount {
  return detectZaloBadge(doc, title);
}

/**
 * Detect unread inbox counts for Gmail Web (`https://mail.google.com`).
 * Supports title patterns like `"Inbox (3) - user@gmail.com - Gmail"`, `.bsU`, and aria-labels.
 */
export function detectGmailBadge(doc: Document, title: string): BadgeCount {
  const titleDirect = parseTitleBadgeCount(title);
  const bsuNodes = safeQueryAll(doc, '.bsU');
  const bsuCount = sumElementCounts(bsuNodes);
  if (bsuCount > 0) {
    return {
      direct: Math.max(titleDirect, bsuCount),
      indirect: 0,
    };
  }
  const ariaNodes = safeQueryAll(doc, '[aria-label*="unread" i]');
  const ariaCount = sumElementCounts(ariaNodes);
  return {
    direct: Math.max(titleDirect, ariaCount),
    indirect: 0,
  };
}

/**
 * Detect unread counts for Microsoft Outlook Web (`https://outlook.office.com/mail/`).
 */
export function detectOutlookBadge(doc: Document, title: string): BadgeCount {
  const titleDirect = parseTitleBadgeCount(title);
  const countNodes = safeQueryAll(
    doc,
    '[class*="unreadCount"], [aria-label*="unread" i], span[title*="unread" i]',
  );
  const domDirect = sumElementCounts(countNodes);
  return {
    direct: Math.max(titleDirect, domDirect),
    indirect: 0,
  };
}

/**
 * Detect reminder/unread indicators for Google Calendar (`https://calendar.google.com`).
 */
export function detectGoogleCalendarBadge(doc: Document, title: string): BadgeCount {
  const titleDirect = parseTitleBadgeCount(title);
  const customNodes = safeQueryAll(doc, '[data-onechat-unread]');
  const attrDirect = customNodes.reduce(
    (sum, el) => sum + parsePositiveInt(el.getAttribute('data-onechat-unread')),
    0,
  );
  const ariaNodes = safeQueryAll(doc, '[aria-label*="unread" i]');
  const domDirect = Math.max(sanitizeCount(attrDirect), sumElementCounts(ariaNodes));
  return {
    direct: Math.max(titleDirect, domDirect),
    indirect: 0,
  };
}

/**
 * Detect participant/chat badge indicators for Google Meet (`https://meet.google.com`).
 */
export function detectGoogleMeetBadge(doc: Document, title: string): BadgeCount {
  const titleDirect = parseTitleBadgeCount(title);
  const unreadNodes = safeQueryAll(
    doc,
    '[data-onechat-unread], [aria-label*="waiting" i], [aria-label*="unread" i]',
  );
  const attrDirect = unreadNodes.reduce((sum, el) => {
    const customVal = parsePositiveInt(el.getAttribute('data-onechat-unread'));
    if (customVal > 0) {
      return sum + customVal;
    }
    return sum + parsePositiveInt(el.getAttribute('aria-label'));
  }, 0);
  return {
    direct: Math.max(titleDirect, sanitizeCount(attrDirect)),
    indirect: 0,
  };
}

/**
 * Detect activity/notification counts for Google Drive (`https://drive.google.com`).
 */
export function detectGoogleDriveBadge(doc: Document, title: string): BadgeCount {
  const titleDirect = parseTitleBadgeCount(title);
  const unreadNodes = safeQueryAll(
    doc,
    '[data-onechat-unread], [data-testid*="unread"], [aria-label*="unread" i]',
  );
  const customDirect = unreadNodes.reduce((sum, el) => {
    const customVal = parsePositiveInt(el.getAttribute('data-onechat-unread'));
    if (customVal > 0) {
      return sum + customVal;
    }
    return sum + parsePositiveInt(el.textContent) + parsePositiveInt(el.getAttribute('aria-label'));
  }, 0);
  return {
    direct: Math.max(titleDirect, sanitizeCount(customDirect)),
    indirect: 0,
  };
}

/**
 * Detect activity/notification counts for Microsoft OneDrive (`https://onedrive.live.com`).
 */
export function detectOnedriveBadge(doc: Document, title: string): BadgeCount {
  const titleDirect = parseTitleBadgeCount(title);
  const unreadNodes = safeQueryAll(
    doc,
    '[data-onechat-unread], [class*="unread"], [aria-label*="unread" i]',
  );
  const customDirect = unreadNodes.reduce((sum, el) => {
    const customVal = parsePositiveInt(el.getAttribute('data-onechat-unread'));
    if (customVal > 0) {
      return sum + customVal;
    }
    return sum + parsePositiveInt(el.textContent) + parsePositiveInt(el.getAttribute('aria-label'));
  }, 0);
  return {
    direct: Math.max(titleDirect, sanitizeCount(customDirect)),
    indirect: 0,
  };
}

/**
 * Detect unread counts for custom web apps via title conventions or data attributes.
 */
export function detectCustomBadge(doc: Document, title: string): BadgeCount {
  const titleDirect = parseTitleBadgeCount(title);
  const hasTitleMarker = /^\s*[*•●]/.test(title || '');
  const customNodes = safeQueryAll(doc, '[data-onechat-unread]');
  const attrDirect = customNodes.reduce(
    (sum, el) => sum + parsePositiveInt(el.getAttribute('data-onechat-unread')),
    0,
  );

  return {
    direct: Math.max(titleDirect, sanitizeCount(attrDirect)),
    indirect: hasTitleMarker ? 1 : 0,
  };
}

/**
 * Dispatch unread badge detection to the recipe detector with defensive error isolation.
 *
 * @param recipeId - Service recipe identifier.
 * @param doc - Target DOM Document.
 * @param title - Optional title override (defaults to `doc.title`).
 * @returns Sanitized BadgeCount with non-negative `direct` and `indirect` values.
 */
export function detectBadgeCount(
  recipeId: RecipeId | string,
  doc: Document,
  title?: string,
): BadgeCount {
  try {
    const resolvedTitle = typeof title === 'string' ? title : (doc?.title ?? '');
    switch (recipeId) {
      case 'zalo':
        return detectZaloBadge(doc, resolvedTitle);
      case 'telegram':
        return detectTelegramBadge(doc, resolvedTitle);
      case 'messenger':
        return detectMessengerBadge(doc, resolvedTitle);
      case 'whatsapp':
        return detectWhatsappBadge(doc, resolvedTitle);
      case 'discord':
        return detectDiscordBadge(doc, resolvedTitle);
      case 'slack':
        return detectSlackBadge(doc, resolvedTitle);
      case 'teams':
        return detectTeamsBadge(doc, resolvedTitle);
      case 'instagram':
        return detectInstagramBadge(doc, resolvedTitle);
      case 'zalo-oa':
        return detectZaloOaBadge(doc, resolvedTitle);
      case 'gmail':
        return detectGmailBadge(doc, resolvedTitle);
      case 'outlook':
        return detectOutlookBadge(doc, resolvedTitle);
      case 'google-calendar':
        return detectGoogleCalendarBadge(doc, resolvedTitle);
      case 'google-meet':
        return detectGoogleMeetBadge(doc, resolvedTitle);
      case 'google-drive':
        return detectGoogleDriveBadge(doc, resolvedTitle);
      case 'onedrive':
        return detectOnedriveBadge(doc, resolvedTitle);
      case 'custom':
      default:
        return detectCustomBadge(doc, resolvedTitle);
    }
  } catch {
    return { direct: 0, indirect: 0 };
  }
}
