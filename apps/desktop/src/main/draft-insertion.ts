import { WebContents } from 'electron';
import { SharedShelfItem } from '@onechat/shared';

// Prefer a visible chat composer (including Zalo, Telegram, WhatsApp, Discord, Slack, and Teams).
// Never target search, login, password, subject, or recipient inputs.
const FIND_COMPOSER_EXPR = `(() => {
  const visible = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
  const blockedRe =
    /(search|find|recipient|email|password|subject|title|login|sign.?in|tìm kiếm|tìm |mật khẩu|đăng nhập)/i;
  const composerLabelRe =
    /(message|chat|reply|compose|type a|write a|tin nhắn|nhắn tin|trả lời|nhập @|soạn)/i;
  const knownSelector = [
    '#richInput',
    '#editable-message-text',
    '.input-message-input',
    '[data-tab="10"][contenteditable="true"]',
    '[data-slate-editor="true"]',
    '.ql-editor[contenteditable="true"]',
    '[data-tid="ckeditor"] [contenteditable="true"]',
    '[data-tid="ckeditor"]',
  ].join(', ');
  const getLabel = (el) =>
    [
      el.getAttribute('aria-label'),
      el.getAttribute('aria-placeholder'),
      el.getAttribute('data-placeholder'),
      el.getAttribute('placeholder'),
      el.getAttribute('data-testid'),
      el.id,
      typeof el.className === 'string' ? el.className : '',
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
  const isEditableCandidate = (el) =>
    visible(el) &&
    !el.closest('[hidden], [aria-hidden="true"], [role="search"], form[action*="login"], form[action*="signin"]') &&
    !el.matches('[disabled], [readonly]') &&
    !blockedRe.test(getLabel(el));
  const editableNodes = [
    ...document.querySelectorAll('[contenteditable="true"], textarea, [role="textbox"]'),
  ].filter(isEditableCandidate);
  const matched = editableNodes.filter(
    (el) => composerLabelRe.test(getLabel(el)) || el.matches(knownSelector),
  );
  const activeMatched = matched.find(
    (el) => el === document.activeElement || el.contains(document.activeElement),
  );
  if (activeMatched) return activeMatched;
  if (matched.length >= 1) return matched[matched.length - 1];
  const activeEditable = editableNodes.find(
    (el) => el === document.activeElement || el.contains(document.activeElement),
  );
  return activeEditable || null;
})()`;

const PREVIEW_SELECTOR = [
  'img[src^="blob:"]',
  'img[src^="data:"]',
  'canvas',
  '[data-testid*="attachment"]',
  '[data-testid*="preview"]',
  '[class*="attach" i]',
  '[class*="media-preview" i]',
].join(', ');

/**
 * Best-effort focuses a visible chat composer inside a target service WebContents
 * (never focusing search or login inputs) before pasting media across services.
 *
 * @param wc - Destination service WebContents.
 * @returns Promise resolving to true when a composer element was focused.
 */
export async function focusDraftComposer(wc: WebContents): Promise<boolean> {
  if (wc.isDestroyed() || typeof wc.executeJavaScript !== 'function') {
    return false;
  }
  try {
    return Boolean(
      await wc.executeJavaScript(`(() => {
        const el = ${FIND_COMPOSER_EXPR};
        if (!el) return false;
        el.focus();
        return true;
      })()`),
    );
  } catch {
    return false;
  }
}

export async function insertDraftText(
  wc: WebContents,
  text: string,
  origin: string,
): Promise<boolean> {
  if (!text) return false;
  try {
    wc.focus();
    return Boolean(
      await wc.executeJavaScript(`(() => {
      if (location.origin !== ${JSON.stringify(origin)}) return false;
      const el = ${FIND_COMPOSER_EXPR}; if (!el) return false;
      el.focus();
      const before = el.value ?? el.innerText ?? '';
      const inserted = document.execCommand('insertText', false, ${JSON.stringify(text)});
      const after = el.value ?? el.innerText ?? '';
      return inserted && after !== before && after.includes(${JSON.stringify(text)});
    })()`),
    );
  } catch {
    return false;
  }
}

export async function insertDraftFile(
  wc: WebContents,
  item: SharedShelfItem,
  origin: string,
  copy: () => boolean,
): Promise<boolean> {
  try {
    wc.focus();
    const before = await wc.executeJavaScript(`(() => {
      if (location.origin !== ${JSON.stringify(origin)}) return null;
      const el = ${FIND_COMPOSER_EXPR}; if (!el) return null;
      el.focus();
      const root = document.body || el.closest('[role="main"]') || document.documentElement;
      const name = ${JSON.stringify(item.fileName)};
      return {
        names: (root.innerText || '').split(name).length,
        previews: root.querySelectorAll(${JSON.stringify(PREVIEW_SELECTOR)}).length,
      };
    })()`);
    if (!before || !copy() || new URL(wc.getURL()).origin !== origin) return false;
    wc.paste();
    return Boolean(
      await wc.executeJavaScript(`(async () => {
      const name = ${JSON.stringify(item.fileName)};
      const selector = ${JSON.stringify(PREVIEW_SELECTOR)};
      for (let attempt = 0; attempt < 10; attempt += 1) {
        if (location.origin !== ${JSON.stringify(origin)}) return false;
        const root = document.body || document.documentElement;
        const names = (root.innerText || '').split(name).length;
        const previews = root.querySelectorAll(selector).length;
        if (names > ${JSON.stringify(before.names)} || previews > ${JSON.stringify(before.previews)}) {
          return true;
        }
        await new Promise((resolve) => setTimeout(resolve, 120));
      }
      return false;
    })()`),
    );
  } catch {
    return false;
  }
}
