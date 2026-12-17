import type { DesktopCapturerSource } from 'electron';
import type { DisplayMediaPickerRequest } from '@onechat/shared';
import { DisplayMediaManager } from '../display-media';

function createMockSource(id: string, name: string, withIcon = false): DesktopCapturerSource {
  return {
    id,
    name,
    display_id: id.startsWith('screen:') ? '1' : '',
    thumbnail: {
      isEmpty: () => false,
      toDataURL: () => `data:image/png;base64,${id}`,
    },
    appIcon: withIcon
      ? {
          isEmpty: () => false,
          toDataURL: () => 'data:image/png;base64,icon',
        }
      : {
          isEmpty: () => true,
          toDataURL: () => '',
        },
  } as unknown as DesktopCapturerSource;
}

describe('DisplayMediaManager', () => {
  it('sorts screens before windows, resolves selected source with Windows loopback audio, and handles cancel', async () => {
    const winSource = createMockSource('window:42:0', 'VS Code', true);
    const screenSource = createMockSource('screen:1:0', 'Entire Screen 1', false);
    const getSources = jest.fn(async () => [winSource, screenSource]);
    const requests: DisplayMediaPickerRequest[] = [];

    const manager = new DisplayMediaManager({
      onPickerRequest: (payload) => requests.push(payload),
      getSources,
      platform: 'win32',
    });

    const selectionPromise = manager.requestSource({
      origin: 'https://teams.cloud.microsoft',
      serviceName: 'Microsoft Teams',
      videoRequested: true,
      audioRequested: true,
    });

    await new Promise((resolve) => {
      setImmediate(resolve);
    });

    expect(requests).toHaveLength(1);
    expect(requests[0].supportsSystemAudio).toBe(true);
    expect(requests[0].sources.map((s) => s.id)).toEqual(['screen:1:0', 'window:42:0']);
    expect(requests[0].sources[1].appIconDataUrl).toBe('data:image/png;base64,icon');

    // Unknown requestId is rejected without settling pending promise
    expect(
      manager.resolveRequest({ requestId: 'wrong-id', sourceId: 'screen:1:0', shareAudio: true }),
    ).toBe(false);

    // Valid selection resolves with video + loopback audio on Windows
    expect(
      manager.resolveRequest({
        requestId: requests[0].requestId,
        sourceId: 'screen:1:0',
        shareAudio: true,
      }),
    ).toBe(true);
    const result = await selectionPromise;
    expect(result).toEqual({
      video: screenSource,
      audio: 'loopback',
    });

    // Cancellation settles with null
    const cancelPromise = manager.requestSource({
      origin: 'https://meet.google.com',
      serviceName: 'Google Meet',
      videoRequested: true,
      audioRequested: false,
    });
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
    expect(
      manager.resolveRequest({
        requestId: requests[1].requestId,
        sourceId: null,
        shareAudio: false,
      }),
    ).toBe(true);
    expect(await cancelPromise).toBeNull();
  });

  it('handles non-Windows audio omission, empty/error sources, videoRequested=false, cancelPending, and timeout', async () => {
    const screenSource = createMockSource('screen:1:0', 'Display 1');
    const requests: DisplayMediaPickerRequest[] = [];
    const manager = new DisplayMediaManager({
      onPickerRequest: (payload) => requests.push(payload),
      getSources: jest.fn(async () => [screenSource]),
      platform: 'linux',
      timeoutMs: 30,
    });

    // videoRequested=false immediately returns null
    expect(
      await manager.requestSource({
        origin: 'https://teams.cloud.microsoft',
        serviceName: 'Teams',
        videoRequested: false,
        audioRequested: true,
      }),
    ).toBeNull();

    // Non-Windows ignores shareAudio loopback
    const linuxPromise = manager.requestSource({
      origin: 'https://teams.cloud.microsoft',
      serviceName: 'Teams',
      videoRequested: true,
      audioRequested: true,
    });
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
    expect(requests[0].supportsSystemAudio).toBe(false);
    manager.resolveRequest({
      requestId: requests[0].requestId,
      sourceId: 'screen:1:0',
      shareAudio: true,
    });
    expect(await linuxPromise).toEqual({ video: screenSource, audio: undefined });

    // Unknown sourceId resolves null
    const badSourcePromise = manager.requestSource({
      origin: 'https://teams.cloud.microsoft',
      serviceName: 'Teams',
      videoRequested: true,
      audioRequested: false,
    });
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
    manager.resolveRequest({
      requestId: requests[1].requestId,
      sourceId: 'screen:missing',
      shareAudio: false,
    });
    expect(await badSourcePromise).toBeNull();

    // cancelPending settles active request with null
    const pendingToCancel = manager.requestSource({
      origin: 'https://teams.cloud.microsoft',
      serviceName: 'Teams',
      videoRequested: true,
      audioRequested: false,
    });
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
    manager.cancelPending();
    expect(await pendingToCancel).toBeNull();

    // Timeout auto-cancels unanswered picker
    const timeoutPromise = manager.requestSource({
      origin: 'https://teams.cloud.microsoft',
      serviceName: 'Teams',
      videoRequested: true,
      audioRequested: false,
    });
    expect(await timeoutPromise).toBeNull();

    // getSources throwing or returning empty resolves null cleanly
    const failingManager = new DisplayMediaManager({
      onPickerRequest: jest.fn(),
      getSources: jest.fn(async () => {
        throw new Error('capturer unavailable');
      }),
    });
    expect(
      await failingManager.requestSource({
        origin: 'https://teams.cloud.microsoft',
        serviceName: 'Teams',
        videoRequested: true,
        audioRequested: false,
      }),
    ).toBeNull();
  });
});
