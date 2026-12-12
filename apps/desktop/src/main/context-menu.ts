import {
  ContextMenuParams,
  Menu,
  MenuItemConstructorOptions,
  WebContents,
  clipboard,
  shell,
} from 'electron';
import { isSafeHttpUrl } from '@onechat/shared';

/** Dependencies required to build and handle a service WebContents context menu. */
export interface ContextMenuDeps {
  getLanguage?: () => 'en' | 'vi';
  hasSplitPane: () => boolean;
  onCopyPhoto: (x: number, y: number) => void;
  onSendPhotoToSplit: (x: number, y: number) => void;
  onPinPhotoToShelf: (x: number, y: number) => void;
  openExternal?: (url: string) => void;
  copyText?: (text: string) => void;
}

/**
 * Builds an Electron `MenuItemConstructorOptions[]` template for a service WebContents
 * right-click event, including Cross-Chat Photo actions, safe link actions, spellcheck
 * suggestions, and standard clipboard editing commands.
 *
 * @param wc - Target WebContents where the context menu was invoked.
 * @param params - Electron context-menu event parameters.
 * @param deps - Action callbacks for cross-chat bridge and external links.
 * @returns Array of menu item definitions.
 */
export function buildContextMenuTemplate(
  wc: WebContents,
  params: ContextMenuParams,
  deps: ContextMenuDeps,
): MenuItemConstructorOptions[] {
  const t = (en: string, vi: string): string => deps.getLanguage?.() === 'vi' ? vi : en;
  const template: MenuItemConstructorOptions[] = [];
  const openExternal =
    deps.openExternal ??
    ((url: string) => {
      shell.openExternal(url).catch(() => {});
    });
  const copyText =
    deps.copyText ??
    ((text: string) => {
      clipboard.writeText(text);
    });

  if (params.mediaType === 'image') {
    template.push(
      {
        label: t('Copy Photo', 'Sao chép ảnh'),
        click: () => deps.onCopyPhoto(params.x, params.y),
      },
      {
        label: t('Send Photo to Split Pane', 'Gửi ảnh sang khung bên cạnh'),
        enabled: deps.hasSplitPane(),
        click: () => deps.onSendPhotoToSplit(params.x, params.y),
      },
      {
        label: t('Pin Photo to Shared Shelf', 'Ghim ảnh vào kệ tệp'),
        click: () => deps.onPinPhotoToShelf(params.x, params.y),
      },
    );
  }

  if (params.linkURL && isSafeHttpUrl(params.linkURL)) {
    if (template.length > 0) {
      template.push({ type: 'separator' });
    }
    template.push(
      {
        label: t('Open Link in Default Browser', 'Mở liên kết trong trình duyệt'),
        click: () => openExternal(params.linkURL),
      },
      {
        label: t('Copy Link', 'Sao chép liên kết'),
        click: () => copyText(params.linkURL),
      },
    );
  }

  if (params.misspelledWord && params.dictionarySuggestions.length > 0) {
    if (template.length > 0) {
      template.push({ type: 'separator' });
    }
    params.dictionarySuggestions.slice(0, 5).forEach((suggestion) => {
      template.push({
        label: suggestion,
        click: () => wc.replaceMisspelling(suggestion),
      });
    });
  }

  const hasSelection = Boolean(params.selectionText && params.selectionText.length > 0);
  if (params.isEditable || hasSelection) {
    if (template.length > 0) {
      template.push({ type: 'separator' });
    }

    if (params.isEditable) {
      template.push({
        label: t('Cut', 'Cắt'),
        enabled: hasSelection,
        click: () => wc.cut(),
      });
    }

    if (hasSelection || params.isEditable) {
      template.push({
        label: t('Copy', 'Sao chép'),
        enabled: hasSelection,
        click: () => wc.copy(),
      });
    }

    if (params.isEditable) {
      template.push(
        {
          label: t('Paste', 'Dán'),
          click: () => wc.paste(),
        },
        {
          label: t('Paste as Plain Text', 'Dán dưới dạng văn bản thuần'),
          click: () => wc.pasteAndMatchStyle(),
        },
      );
    }

    template.push({
      label: t('Select All', 'Chọn tất cả'),
      click: () => wc.selectAll(),
    });
  }

  return template;
}

/**
 * Attaches the OneChatApp context-menu handler to a service WebContents.
 *
 * @param wc - Target Electron WebContents.
 * @param deps - Callbacks for image forwarding, shelf pinning, and link opening.
 * @returns Cleanup function to detach the listener.
 */
export function attachContextMenu(wc: WebContents, deps: ContextMenuDeps): () => void {
  const listener = (_event: Electron.Event, params: ContextMenuParams): void => {
    const template = buildContextMenuTemplate(wc, params, deps);
    if (template.length === 0) {
      return;
    }
    const menu = Menu.buildFromTemplate(template);
    menu.popup();
  };

  wc.on('context-menu', listener);
  return () => {
    if (!wc.isDestroyed()) {
      wc.removeListener('context-menu', listener);
    }
  };
}
