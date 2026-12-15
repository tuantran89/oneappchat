import fs from 'fs';
import os from 'os';
import path from 'path';

const mockRcedit = jest.fn(() => Promise.resolve());
const mockExecFileSync = jest.fn();

jest.mock('rcedit', () => ({
  rcedit: mockRcedit,
}));

jest.mock('child_process', () => ({
  execFileSync: mockExecFileSync,
}));

// eslint-disable-next-line global-require, @typescript-eslint/no-var-requires
const signWin = require('../sign-win.cjs') as {
  afterPack: (context: {
    electronPlatformName: string;
    appOutDir: string;
    packager: {
      appInfo: {
        productFilename: string;
        productName?: string;
        version?: string;
        copyright?: string;
      };
    };
  }) => Promise<void>;
  patchExecutableResources: (
    exePath: string,
    context: {
      packager?: {
        appInfo?: {
          productFilename?: string;
          productName?: string;
          version?: string;
          copyright?: string;
        };
      };
    },
  ) => Promise<void>;
};

describe('sign-win afterPack Windows icon & PE metadata embedding', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onechat-sign-win-'));
    mockRcedit.mockClear();
    mockExecFileSync.mockClear();
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('embeds icon.ico and OneChatApp PE version metadata before signing on Windows', async () => {
    const exePath = path.join(tmpDir, 'OneChatApp.exe');
    fs.writeFileSync(exePath, Buffer.from('MZ'));

    const callOrder: string[] = [];
    mockRcedit.mockImplementationOnce(async () => {
      callOrder.push('rcedit');
    });
    mockExecFileSync.mockImplementation(() => {
      callOrder.push('signtool');
    });

    await signWin.afterPack({
      electronPlatformName: 'win32',
      appOutDir: tmpDir,
      packager: {
        appInfo: {
          productFilename: 'OneChatApp',
          productName: 'OneChatApp',
          version: '1.4.3',
          copyright: 'Copyright © 2026 OneChatApp',
        },
      },
    });

    if (process.platform === 'win32') {
      expect(mockRcedit).toHaveBeenCalledTimes(1);
      expect(mockRcedit).toHaveBeenCalledWith(
        exePath,
        expect.objectContaining({
          icon: expect.stringMatching(/apps[\\/]desktop[\\/]build[\\/]icon\.ico$/),
          'file-version': '1.4.3',
          'product-version': '1.4.3',
          'version-string': expect.objectContaining({
            ProductName: 'OneChatApp',
            FileDescription: 'OneChatApp',
            OriginalFilename: 'OneChatApp.exe',
          }),
        }),
      );
      expect(callOrder[0]).toBe('rcedit');
    } else {
      expect(mockRcedit).not.toHaveBeenCalled();
    }
  });

  it('skips non-win32 afterPack targets cleanly', async () => {
    await signWin.afterPack({
      electronPlatformName: 'darwin',
      appOutDir: tmpDir,
      packager: {
        appInfo: {
          productFilename: 'OneChatApp',
        },
      },
    });

    expect(mockRcedit).not.toHaveBeenCalled();
  });
});
