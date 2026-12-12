import { createHash } from 'crypto';
import { PortableUpdater } from '../portable-updater';

jest.mock('electron', () => ({ app: { quit: jest.fn() } }));

describe('portable updater', () => {
  const originalFetch = global.fetch;
  const name = 'OneChatApp-Portable-1.3.0-x64.exe';
  const bytes = Buffer.from('portable update');
  const digest = createHash('sha256').update(bytes).digest('hex');
  const asset = (assetName: string) => ({
    name: assetName, browser_download_url: `https://github.com/releases/${assetName}`,
  });
  const release = (assets: unknown[]) => ({
    tag_name: 'v1.3.0', draft: false, prerelease: false, assets,
  });
  const response = (value: unknown) => ({
    ok: true, json: async () => value, text: async () => value,
    body: { getReader: () => { let sent = false; return { read: async () => {
      if (sent) return { done: true }; sent = true; return { done: false, value: bytes };
    } }; } } });
  afterEach(() => { global.fetch = originalFetch; });

  it('requires the exact versioned portable executable and checksum', async () => {
    global.fetch = jest.fn().mockResolvedValue(response(release([asset('OneChatApp-Setup-1.3.0-x64.exe')])));
    const updater = new PortableUpdater('C:\\OneChatApp.exe', '1.2.0');
    await expect(updater.check()).rejects.toThrow('missing');
    await expect(updater.download()).rejects.toThrow('Check for an update first');
  });

  it('checks and verifies the portable download before allowing installation', async () => {
    global.fetch = jest.fn()
      .mockResolvedValueOnce(response(release([asset(name), asset('SHA256SUMS.txt')])))
      .mockResolvedValueOnce(response(`${digest}  ${name}\n`))
      .mockResolvedValueOnce(response(null));
    const updater = new PortableUpdater('C:\\OneChatApp.exe', '1.2.0');
    await expect(updater.check()).resolves.toBe('1.3.0');
    await expect(updater.download()).resolves.toBeUndefined();
  });

  it('rejects a checksum mismatch', async () => {
    global.fetch = jest.fn()
      .mockResolvedValueOnce(response(release([asset(name), asset('SHA256SUMS.txt')])))
      .mockResolvedValueOnce(response(`${'0'.repeat(64)}  ${name}\n`))
      .mockResolvedValueOnce(response(null));
    const updater = new PortableUpdater('C:\\OneChatApp.exe', '1.2.0');
    await updater.check();
    await expect(updater.download()).rejects.toThrow('checksum mismatch');
    await expect(updater.install(jest.fn())).rejects.toThrow('Download the update first');
  });
});
