import { EventEmitter } from 'events';
import type { ContextMenuParams, WebContents } from 'electron';
import { attachContextMenu, buildContextMenuTemplate } from '../context-menu';

const mockPopup = jest.fn();
const mockBuildFromTemplate = jest.fn<{ popup: jest.Mock }, unknown[]>(() => ({
  popup: mockPopup,
}));
const mockWriteText = jest.fn();
const mockOpenExternal = jest.fn<Promise<void>, unknown[]>(() => Promise.resolve());

jest.mock('electron', () => ({
  Menu: {
    buildFromTemplate: (...args: unknown[]) => mockBuildFromTemplate(...args),
  },
  clipboard: {
    writeText: (...args: unknown[]) => mockWriteText(...args),
  },
  shell: {
    openExternal: (...args: unknown[]) => mockOpenExternal(...args),
  },
}));

function makeParams(overrides: Partial<ContextMenuParams> = {}): ContextMenuParams {
  return {
    x: 40,
    y: 80,
    mediaType: 'none',
    linkURL: '',
    misspelledWord: '',
    dictionarySuggestions: [],
    isEditable: false,
    selectionText: '',
    ...overrides,
  } as ContextMenuParams;
}

describe('context-menu module', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('builds image actions with Send Photo to Split Pane enabled/disabled accurately', () => {
    const wc = {
      replaceMisspelling: jest.fn(),
      cut: jest.fn(),
      copy: jest.fn(),
      paste: jest.fn(),
      pasteAndMatchStyle: jest.fn(),
      selectAll: jest.fn(),
    } as unknown as WebContents;

    const onCopyPhoto = jest.fn();
    const onSendPhotoToSplit = jest.fn();
    const onPinPhotoToShelf = jest.fn();

    const templateNoSplit = buildContextMenuTemplate(
      wc,
      makeParams({ mediaType: 'image', x: 15, y: 25 }),
      {
        hasSplitPane: () => false,
        onCopyPhoto,
        onSendPhotoToSplit,
        onPinPhotoToShelf,
      },
    );

    const labels = templateNoSplit.map((item) => item.label);
    expect(labels).toEqual(['Copy Photo', 'Send Photo to Split Pane', 'Pin Photo to Shared Shelf']);
    expect(templateNoSplit[1].enabled).toBe(false);

    templateNoSplit[0].click?.({} as never, undefined, {} as never);
    templateNoSplit[2].click?.({} as never, undefined, {} as never);
    expect(onCopyPhoto).toHaveBeenCalledWith(15, 25);
    expect(onPinPhotoToShelf).toHaveBeenCalledWith(15, 25);

    const templateWithSplit = buildContextMenuTemplate(
      wc,
      makeParams({ mediaType: 'image', x: 50, y: 60 }),
      {
        hasSplitPane: () => true,
        onCopyPhoto,
        onSendPhotoToSplit,
        onPinPhotoToShelf,
      },
    );
    expect(templateWithSplit[1].enabled).toBe(true);
    templateWithSplit[1].click?.({} as never, undefined, {} as never);
    expect(onSendPhotoToSplit).toHaveBeenCalledWith(50, 60);
  });

  it('builds safe link, spellcheck, and editable text actions while ignoring unsafe URLs', () => {
    const wc = {
      replaceMisspelling: jest.fn(),
      cut: jest.fn(),
      copy: jest.fn(),
      paste: jest.fn(),
      pasteAndMatchStyle: jest.fn(),
      selectAll: jest.fn(),
    } as unknown as WebContents;

    const template = buildContextMenuTemplate(
      wc,
      makeParams({
        mediaType: 'image',
        linkURL: 'https://example.com/doc',
        misspelledWord: 'helo',
        dictionarySuggestions: ['hello', 'help'],
        isEditable: true,
        selectionText: 'helo',
      }),
      {
        hasSplitPane: () => false,
        onCopyPhoto: jest.fn(),
        onSendPhotoToSplit: jest.fn(),
        onPinPhotoToShelf: jest.fn(),
      },
    );

    const findItem = (label: string) => template.find((item) => item.label === label);
    findItem('Open Link in Default Browser')?.click?.({} as never, undefined, {} as never);
    findItem('Copy Link')?.click?.({} as never, undefined, {} as never);
    findItem('hello')?.click?.({} as never, undefined, {} as never);
    findItem('Cut')?.click?.({} as never, undefined, {} as never);
    findItem('Copy')?.click?.({} as never, undefined, {} as never);
    findItem('Paste')?.click?.({} as never, undefined, {} as never);
    findItem('Paste as Plain Text')?.click?.({} as never, undefined, {} as never);
    findItem('Select All')?.click?.({} as never, undefined, {} as never);

    expect(mockOpenExternal).toHaveBeenCalledWith('https://example.com/doc');
    expect(mockWriteText).toHaveBeenCalledWith('https://example.com/doc');
    expect(wc.replaceMisspelling).toHaveBeenCalledWith('hello');
    expect(wc.cut).toHaveBeenCalled();
    expect(wc.copy).toHaveBeenCalled();
    expect(wc.paste).toHaveBeenCalled();
    expect(wc.pasteAndMatchStyle).toHaveBeenCalled();
    expect(wc.selectAll).toHaveBeenCalled();

    const unsafeUrl = ['javascript', ':alert(1)'].join('');
    const unsafeTemplate = buildContextMenuTemplate(wc, makeParams({ linkURL: unsafeUrl }), {
      hasSplitPane: () => false,
      onCopyPhoto: jest.fn(),
      onSendPhotoToSplit: jest.fn(),
      onPinPhotoToShelf: jest.fn(),
    });
    expect(unsafeTemplate).toHaveLength(0);
  });

  it('attaches context-menu listener, skips empty menus, and detaches cleanly', () => {
    const emitter = new EventEmitter();
    const wc = Object.assign(emitter, {
      isDestroyed: () => false,
    }) as unknown as WebContents;

    const detach = attachContextMenu(wc, {
      hasSplitPane: () => false,
      onCopyPhoto: jest.fn(),
      onSendPhotoToSplit: jest.fn(),
      onPinPhotoToShelf: jest.fn(),
    });

    // Empty menu does not popup
    emitter.emit('context-menu', {}, makeParams());
    expect(mockPopup).not.toHaveBeenCalled();

    emitter.emit('context-menu', {}, makeParams({ mediaType: 'image' }));
    expect(mockBuildFromTemplate).toHaveBeenCalledTimes(1);
    expect(mockPopup).toHaveBeenCalledTimes(1);

    detach();
    expect(emitter.listenerCount('context-menu')).toBe(0);
  });
});
