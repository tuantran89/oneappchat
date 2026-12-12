import { WebContents } from 'electron';
import { SharedShelfItem } from '@onechat/shared';

// Prefer a single visible, message-labelled composer. Never use search, login or recipient fields.
const findComposer = `(() => {
  const visible = el => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
  const candidates = [...document.querySelectorAll('[contenteditable="true"], textarea, [role="textbox"]')]
    .filter(el => visible(el) && !el.closest('[hidden], [aria-hidden="true"]') && !el.matches('[disabled], [readonly]'))
    .filter(el => {
      const label = [el.getAttribute('aria-label'), el.getAttribute('data-placeholder'), el.getAttribute('placeholder'), el.getAttribute('data-testid')].filter(Boolean).join(' ').toLowerCase();
      return !/(search|find|recipient|email|password|subject|title|tìm kiếm|tìm |mật khẩu)/i.test(label) &&
        /(message|chat|reply|compose|tin nhắn|nhắn tin|trả lời)/i.test(label);
    });
  const active = candidates.find(el => el === document.activeElement || el.contains(document.activeElement));
  return active || (candidates.length === 1 ? candidates[0] : null);
})()`;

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
      const el = ${findComposer}; if (!el) return false;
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
      const el = ${findComposer}; if (!el) return null;
      el.focus();
      const root = el.closest('[role="main"]') || document.body;
      const name = ${JSON.stringify(item.fileName)};
      return {
        names: (root.innerText || '').split(name).length,
        previews: root.querySelectorAll('img[src^="blob:"], img[src^="data:"], [data-testid*="attachment"], [data-testid*="preview"]').length,
      };
    })()`);
    if (!before || !copy() || new URL(wc.getURL()).origin !== origin) return false;
    wc.paste();
    return Boolean(
      await wc.executeJavaScript(`(async () => {
      await new Promise(resolve => setTimeout(resolve, 1000));
      if (location.origin !== ${JSON.stringify(origin)}) return false;
      const el = ${findComposer}; if (!el) return false;
      const root = el.closest('[role="main"]') || document.body;
      const names = (root.innerText || '').split(${JSON.stringify(item.fileName)}).length;
      const previews = root.querySelectorAll('img[src^="blob:"], img[src^="data:"], [data-testid*="attachment"], [data-testid*="preview"]').length;
      return names > ${JSON.stringify(before.names)} || previews > ${JSON.stringify(before.previews)};
    })()`),
    );
  } catch {
    return false;
  }
}
