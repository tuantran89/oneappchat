/** @jest-environment jsdom */
import { WebContents } from 'electron';
import { SharedShelfItem } from '@onechat/shared';
import { focusDraftComposer, insertDraftFile, insertDraftText } from '../draft-insertion';

describe('draft text insertion', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    jest
      .spyOn(HTMLElement.prototype, 'getClientRects')
      .mockReturnValue([{}] as unknown as DOMRectList);
  });
  afterEach(() => jest.restoreAllMocks());

  function target(insert: (text: string) => void): WebContents {
    document.execCommand = jest.fn((_command, _ui, value) => {
      insert(value ?? '');
      return true;
    });
    return {
      focus: jest.fn(),
      insertText: jest.fn(async (text: string) => insert(text)),
      // This executes the generated browser script in the test DOM.
      // eslint-disable-next-line no-eval
      executeJavaScript: jest.fn(async (script: string) => window.eval(script)),
    } as unknown as WebContents;
  }

  it('preserves the draft and confirms insertion', async () => {
    document.body.innerHTML = '<textarea aria-label="Message">draft </textarea>';
    const input = document.querySelector('textarea')!;
    const wc = target((text) => {
      input.value += text;
    });
    expect(await insertDraftText(wc, 'hello', window.location.origin)).toBe(true);
    expect(input.value).toBe('draft hello');
    expect(await insertDraftText(wc, 'secret', 'https://untrusted.example')).toBe(false);
    expect(input.value).toBe('draft hello');
  });

  it('rejects search and does not claim success if the page ignores insertion', async () => {
    document.body.innerHTML = '<textarea aria-label="Search messages"></textarea>';
    const wc = target(() => {});
    expect(await insertDraftText(wc, 'hello', window.location.origin)).toBe(false);
    expect(document.execCommand).not.toHaveBeenCalled();
    document.body.innerHTML = '<textarea aria-label="Message">draft</textarea>';
    expect(await insertDraftText(wc, 'hello', window.location.origin)).toBe(false);
  });
  it.each(['report.pdf', 'photo.png'])(
    'pastes %s through the native command and verifies its preview',
    async (name) => {
      document.body.innerHTML =
        '<main role="main"><textarea aria-label="Message">existing</textarea></main>';
      const item = { fileName: name } as SharedShelfItem;
      const wc = target(() => {});
      wc.getURL = jest.fn(() => window.location.href);
      wc.paste = jest.fn(() => {
        const attachment = document.createElement('div');
        attachment.dataset.testid = 'attachment-preview';
        document.querySelector('main')!.append(attachment);
      });
      const copy = jest.fn(() => true);
      expect(await insertDraftFile(wc, item, window.location.origin, copy)).toBe(true);
      expect(copy).toHaveBeenCalledTimes(1);
      expect(wc.paste).toHaveBeenCalledTimes(1);
      expect(document.querySelector('textarea')!.value).toBe('existing');
    },
  );

  it('never copies a file into a different origin', async () => {
    document.body.innerHTML = '<textarea aria-label="Message"></textarea>';
    const wc = target(() => {});
    const copy = jest.fn(() => true);
    expect(
      await insertDraftFile(
        wc,
        { fileName: 'secret.pdf' } as SharedShelfItem,
        'https://elsewhere.example',
        copy,
      ),
    ).toBe(false);
    expect(copy).not.toHaveBeenCalled();
  });

  it('matches Zalo, Telegram, and WhatsApp composers and detects portal attachment modals', async () => {
    document.body.innerHTML =
      '<div id="richInput" contenteditable="true"></div><div id="portal"></div>';
    const rich = document.getElementById('richInput') as HTMLDivElement;
    const wc = target((text) => {
      rich.innerText = `${rich.innerText ?? ''}${text}`;
    });
    wc.isDestroyed = jest.fn(() => false);
    wc.getURL = jest.fn(() => window.location.href);
    wc.paste = jest.fn(() => {
      const modalImg = document.createElement('img');
      modalImg.src = 'blob:https://chat.zalo.me/photo-1';
      document.getElementById('portal')!.append(modalImg);
    });

    expect(await focusDraftComposer(wc)).toBe(true);
    expect(await insertDraftText(wc, 'xin chao', window.location.origin)).toBe(true);
    expect(
      await insertDraftFile(
        wc,
        { fileName: 'photo.png' } as SharedShelfItem,
        window.location.origin,
        () => true,
      ),
    ).toBe(true);

    // Telegram Web A & WhatsApp aria-placeholder composers
    document.body.innerHTML = '<div id="editable-message-text" contenteditable="true"></div>';
    expect(await focusDraftComposer(wc)).toBe(true);

    document.body.innerHTML =
      '<div contenteditable="true" aria-placeholder="Type a message"></div>';
    expect(await focusDraftComposer(wc)).toBe(true);

    // Graceful failure paths: empty text, destroyed wc, missing composer, thrown script, copy false
    expect(await insertDraftText(wc, '', window.location.origin)).toBe(false);
    const destroyedWc = {
      isDestroyed: () => true,
      focus: jest.fn(),
      executeJavaScript: jest.fn(),
    } as unknown as WebContents;
    expect(await focusDraftComposer(destroyedWc)).toBe(false);

    document.body.innerHTML = '<div>no input here</div>';
    expect(await focusDraftComposer(wc)).toBe(false);

    const throwingWc = {
      isDestroyed: () => false,
      focus: jest.fn(),
      executeJavaScript: jest.fn().mockRejectedValue(new Error('IPC error')),
    } as unknown as WebContents;
    expect(await focusDraftComposer(throwingWc)).toBe(false);
    expect(await insertDraftText(throwingWc, 'hi', window.location.origin)).toBe(false);
    expect(
      await insertDraftFile(
        throwingWc,
        { fileName: 'a.pdf' } as SharedShelfItem,
        window.location.origin,
        () => true,
      ),
    ).toBe(false);

    document.body.innerHTML = '<textarea aria-label="Message"></textarea>';
    expect(
      await insertDraftFile(
        wc,
        { fileName: 'a.pdf' } as SharedShelfItem,
        window.location.origin,
        () => false,
      ),
    ).toBe(false);
  });
});
