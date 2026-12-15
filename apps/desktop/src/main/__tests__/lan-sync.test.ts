import crypto from 'crypto';
import fs from 'fs';
import https from 'https';
import os from 'os';
import path from 'path';
import type { TLSSocket } from 'tls';
import {
  AppConfig,
  DesktopLoginQrSnapshot,
  DesktopLoginQrSnapshotSchema,
  LanRemoteShelfItem,
  LanSyncStatus,
} from '@onechat/shared';
import { ClipboardBridge } from '../clipboard-bridge';
import { ConfigStore } from '../config-store';
import {
  LanSyncServer,
  MAX_SHELF_TRANSFER_BYTES,
  discoverPrivateLanHosts,
  generateSelfSignedLanCert,
} from '../lan-sync';

jest.mock('electron', () => ({
  ClipboardItem: jest
    .fn()
    .mockImplementation((items: Record<string, Blob>) => ({
      items,
      types: Object.keys(items),
      getType: async (type: string) => items[type],
    })),
  clipboard: {
    write: jest.fn(async () => undefined),
    read: jest.fn(async () => []),
  },
  nativeImage: {
    createFromPath: jest.fn(() => ({
      isEmpty: () => false,
      toPNG: () => Buffer.from([0x89, 0x50, 0x4e, 0x47]),
      resize: () => ({
        isEmpty: () => false,
        toDataURL: () => 'data:image/png;base64,iVBORw0KGgo=',
      }),
    })),
    createFromDataURL: jest.fn(() => ({ isEmpty: () => false })),
    createFromBuffer: jest.fn(() => ({ isEmpty: () => true })),
    createEmpty: jest.fn(() => ({ isEmpty: () => true })),
  },
}));

interface JsonHttpResponse<T = Record<string, unknown>> {
  statusCode: number;
  headers: Record<string, string | string[] | undefined>;
  body: T;
  peerFingerprintSha256: string;
}

/**
 * Performs a real HTTPS request against the local `LanSyncServer` and captures the
 * TLS socket's raw DER peer certificate SHA-256 fingerprint.
 */
function requestLanHttps<T = Record<string, unknown>>(options: {
  port: number;
  method?: 'GET' | 'POST' | 'OPTIONS';
  path: string;
  token?: string;
  origin?: string;
  rawBody?: string;
}): Promise<JsonHttpResponse<T>> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = {};
    if (options.token !== undefined) {
      headers.Authorization = `Bearer ${options.token}`;
    }
    if (options.origin !== undefined) {
      headers.Origin = options.origin;
    }
    if (options.rawBody !== undefined) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = String(Buffer.byteLength(options.rawBody, 'utf8'));
    }

    const req = https.request(
      {
        hostname: '127.0.0.1',
        port: options.port,
        path: options.path,
        method: options.method ?? 'GET',
        headers,
        rejectUnauthorized: false,
        agent: false,
      },
      (res) => {
        const tlsSocket = res.socket as TLSSocket;
        const peerCert = tlsSocket.getPeerCertificate();
        const peerFingerprintSha256 = peerCert?.raw
          ? crypto.createHash('sha256').update(peerCert.raw).digest('hex').toLowerCase()
          : '';

        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          const parsed = text.length > 0 ? (JSON.parse(text) as T) : ({} as T);
          resolve({
            statusCode: res.statusCode ?? 0,
            headers: res.headers,
            body: parsed,
            peerFingerprintSha256,
          });
        });
      },
    );

    req.on('error', reject);
    if (options.rawBody !== undefined) {
      req.write(options.rawBody);
    }
    req.end();
  });
}

describe('LanSyncServer and pure-TS X.509 ECDSA certificate generator', () => {
  let tmpDir: string;
  let activeServer: LanSyncServer | null = null;

  beforeEach(() => {
    jest.clearAllMocks();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onechat-lan-sync-test-'));
  });

  afterEach(async () => {
    if (activeServer) {
      await activeServer.stop();
      activeServer = null;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('generates valid self-signed ECDSA P-256 X.509 v3 certificates (UTCTime and GeneralizedTime)', () => {
    const cert = generateSelfSignedLanCert(['192.168.1.55', '100.90.10.5']);
    expect(cert.certPem).toContain('-----BEGIN CERTIFICATE-----');
    expect(cert.keyPem).toContain('-----BEGIN PRIVATE KEY-----');
    expect(cert.certFingerprintSha256).toMatch(/^[a-f0-9]{64}$/);

    const parsed = new crypto.X509Certificate(cert.certPem);
    expect(parsed.subject).toContain('CN=OneChatApp-LAN');
    expect(parsed.issuer).toContain('CN=OneChatApp-LAN');
    expect(parsed.subjectAltName).toContain('IP Address:192.168.1.55');
    expect(parsed.subjectAltName).toContain('IP Address:127.0.0.1');
    expect(parsed.verify(parsed.publicKey)).toBe(true);

    const expectedFp = crypto.createHash('sha256').update(parsed.raw).digest('hex').toLowerCase();
    expect(cert.certFingerprintSha256).toBe(expectedFp);

    // Verify GeneralizedTime branch for years >= 2050 per RFC 5280
    const futureCert = generateSelfSignedLanCert(['127.0.0.1'], Date.UTC(2051, 0, 15));
    const futureParsed = new crypto.X509Certificate(futureCert.certPem);
    expect(futureParsed.verify(futureParsed.publicKey)).toBe(true);
  });

  it('discovers private RFC-1918 and Tailscale IPv4 hosts and falls back to 127.0.0.1 offline', () => {
    const discovered = discoverPrivateLanHosts({
      lo: [
        {
          address: '127.0.0.1',
          netmask: '255.0.0.0',
          family: 'IPv4',
          mac: '00:00:00:00:00:00',
          internal: true,
          cidr: '127.0.0.1/8',
        },
      ],
      tailscale0: [
        {
          address: '100.85.12.9',
          netmask: '255.192.0.0',
          family: 'IPv4',
          mac: '00:00:00:00:00:01',
          internal: false,
          cidr: '100.85.12.9/10',
        },
      ],
      wlan0: [
        {
          address: '192.168.1.42',
          netmask: '255.255.255.0',
          family: 'IPv4',
          mac: '00:00:00:00:00:02',
          internal: false,
          cidr: '192.168.1.42/24',
        },
        {
          address: '8.8.8.8',
          netmask: '255.255.255.0',
          family: 'IPv4',
          mac: '00:00:00:00:00:02',
          internal: false,
          cidr: '8.8.8.8/24',
        },
      ],
      emptyIface: undefined,
    });

    expect(discovered).toEqual(['192.168.1.42', '100.85.12.9']);
    expect(discoverPrivateLanHosts({})).toEqual(['127.0.0.1']);
  });

  it('serves authenticated HTTPS endpoints, pins TLS cert fingerprint, transfers shelf files, and stops', async () => {
    const configStore = new ConfigStore(tmpDir);
    configStore.setPin('9876');

    const shelfEvents: number[] = [];
    const clipboardBridge = new ClipboardBridge(tmpDir, (items) => {
      shelfEvents.push(items.length);
    });

    const samplePath = path.join(tmpDir, 'notes.txt');
    fs.writeFileSync(samplePath, 'Hello from Desktop Shared Shelf!', 'utf8');
    const localItem = clipboardBridge.addFile(samplePath, { sourceName: 'Desktop Test' });

    const statusEvents: LanSyncStatus[] = [];
    const captureLoginQr = jest.fn(async (serviceId: string): Promise<DesktopLoginQrSnapshot> => ({
      ok: true,
      serviceId,
      recipeId: 'telegram',
      serviceName: 'Telegram',
      qrImageDataUrl:
        'data:image/png;base64,' +
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkWPjfDwAEfQHzbpFsPDAAAAAElFTkSuQmCC',
      pageUrl: 'https://web.telegram.org/a/',
      capturedAt: new Date().toISOString(),
    }));
    activeServer = new LanSyncServer({
      userDataDir: tmpDir,
      configStore,
      clipboardBridge,
      captureLoginQr,
      bindHost: '127.0.0.1',
      hostsOverride: ['127.0.0.1'],
      onStatusChanged: (st) => statusEvents.push(st),
    });

    expect(activeServer.getStatus().running).toBe(false);

    const started = await activeServer.start();
    expect(started.running).toBe(true);
    expect(started.port).toBeGreaterThan(0);
    expect(started.qrSvg).toContain('<svg');
    expect(started.pairingPayload).not.toBeNull();

    // Calling start() again while active is idempotent
    const startedAgain = await activeServer.start();
    expect(startedAgain.port).toBe(started.port);

    const port = started.port!;
    const { token, certFingerprintSha256 } = started.pairingPayload!;

    // CORS OPTIONS preflight works without token
    const preflight = await requestLanHttps({
      port,
      method: 'OPTIONS',
      path: '/api/lan/ping',
    });
    expect(preflight.statusCode).toBe(204);
    expect(preflight.peerFingerprintSha256).toBe(certFingerprintSha256);

    // 401 unauthorized rejection for missing, malformed, and wrong tokens
    const noTokenRes = await requestLanHttps({ port, path: '/api/lan/ping' });
    expect(noTokenRes.statusCode).toBe(401);
    expect(noTokenRes.peerFingerprintSha256).toBe(certFingerprintSha256);

    const wrongLenRes = await requestLanHttps({
      port,
      path: '/api/lan/ping',
      token: 'short',
    });
    expect(wrongLenRes.statusCode).toBe(401);

    const wrongSameLenToken = token[0] === 'a' ? `b${token.slice(1)}` : `a${token.slice(1)}`;
    const wrongTokenRes = await requestLanHttps({
      port,
      path: '/api/lan/ping',
      token: wrongSameLenToken,
    });
    expect(wrongTokenRes.statusCode).toBe(401);
    expect(activeServer.getStatus().pairedClientsCount).toBe(0);

    // GET /api/lan/ping
    const pingRes = await requestLanHttps<{
      ok: boolean;
      deviceName: string;
      shelfCount: number;
      workspacesCount: number;
    }>({
      port,
      path: '/api/lan/ping',
      token,
    });
    expect(pingRes.statusCode).toBe(200);
    expect(pingRes.peerFingerprintSha256).toBe(certFingerprintSha256);
    expect(pingRes.body.ok).toBe(true);
    expect(pingRes.body.shelfCount).toBe(1);
    expect(pingRes.body.workspacesCount).toBeGreaterThanOrEqual(1);
    expect(activeServer.getStatus().pairedClientsCount).toBe(1);

    // GET /api/lan/config -> sanitized without lockHash / lockSalt
    const configRes = await requestLanHttps<{ ok: boolean; config: AppConfig }>({
      port,
      path: '/api/lan/config',
      token,
    });
    expect(configRes.statusCode).toBe(200);
    expect(configRes.body.ok).toBe(true);
    expect(configRes.body.config.settings.lockHash).toBeUndefined();
    expect(configRes.body.config.settings.lockSalt).toBeUndefined();

    // GET /api/lan/shelf
    const shelfRes = await requestLanHttps<{ ok: boolean; items: LanRemoteShelfItem[] }>({
      port,
      path: '/api/lan/shelf',
      token,
    });
    expect(shelfRes.statusCode).toBe(200);
    expect(shelfRes.body.items).toHaveLength(1);
    expect(shelfRes.body.items[0].id).toBe(localItem.id);
    expect((shelfRes.body.items[0] as unknown as { filePath?: string }).filePath).toBeUndefined();

    // GET /api/lan/shelf/:id (200 + 404)
    const itemRes = await requestLanHttps<{
      ok: boolean;
      item: LanRemoteShelfItem;
      dataBase64: string;
    }>({
      port,
      path: `/api/lan/shelf/${encodeURIComponent(localItem.id)}`,
      token,
    });
    expect(itemRes.statusCode).toBe(200);
    expect(Buffer.from(itemRes.body.dataBase64, 'base64').toString('utf8')).toBe(
      'Hello from Desktop Shared Shelf!',
    );

    const missingItemRes = await requestLanHttps({
      port,
      path: '/api/lan/shelf/non-existent-id',
      token,
    });
    expect(missingItemRes.statusCode).toBe(404);

    // Oversized item returns 413
    jest.spyOn(clipboardBridge, 'list').mockReturnValueOnce([
      {
        ...localItem,
        id: 'oversized-id',
        sizeBytes: MAX_SHELF_TRANSFER_BYTES + 1024,
      },
    ]);
    const oversizedRes = await requestLanHttps({
      port,
      path: '/api/lan/shelf/oversized-id',
      token,
    });
    expect(oversizedRes.statusCode).toBe(413);

    // POST /api/lan/upload (200 valid upload + 400 path traversal / malformed rejections)
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const uploadRes = await requestLanHttps<{ ok: boolean; item: LanRemoteShelfItem }>({
      port,
      method: 'POST',
      path: '/api/lan/upload',
      token,
      rawBody: JSON.stringify({
        fileName: 'camera-shot.png',
        mimeType: 'image/png',
        dataBase64: pngBytes.toString('base64'),
      }),
    });
    expect(uploadRes.statusCode).toBe(200);
    expect(uploadRes.body.ok).toBe(true);
    expect(uploadRes.body.item.fileName).toBe('camera-shot.png');
    expect(uploadRes.body.item.sourceName).toBe('Android LAN');
    expect(clipboardBridge.list()).toHaveLength(2);
    expect(shelfEvents[shelfEvents.length - 1]).toBe(2);

    const traversalRes = await requestLanHttps({
      port,
      method: 'POST',
      path: '/api/lan/upload',
      token,
      rawBody: JSON.stringify({
        fileName: '../escape.exe',
        mimeType: 'application/octet-stream',
        dataBase64: pngBytes.toString('base64'),
      }),
    });
    expect(traversalRes.statusCode).toBe(400);

    const badJsonRes = await requestLanHttps({
      port,
      method: 'POST',
      path: '/api/lan/upload',
      token,
      rawBody: '{not-valid-json',
    });
    expect(badJsonRes.statusCode).toBe(400);

    const badBase64Res = await requestLanHttps({
      port,
      method: 'POST',
      path: '/api/lan/upload',
      token,
      rawBody: JSON.stringify({
        fileName: 'bad.bin',
        mimeType: 'application/octet-stream',
        dataBase64: '***not-base64***',
      }),
    });
    expect(badBase64Res.statusCode).toBe(400);

    // GET /api/lan/login-qr/:serviceId (401 unauthorized + 200 valid snapshot + 400/404 guards)
    const unauthQrRes = await requestLanHttps({
      port,
      path: '/api/lan/login-qr/svc-telegram-work',
    });
    expect(unauthQrRes.statusCode).toBe(401);

    const qrRes = await requestLanHttps<DesktopLoginQrSnapshot>({
      port,
      path: `/api/lan/login-qr/${encodeURIComponent('svc-telegram-work')}`,
      token,
    });
    expect(qrRes.statusCode).toBe(200);
    expect(captureLoginQr).toHaveBeenCalledWith('svc-telegram-work');
    expect(DesktopLoginQrSnapshotSchema.parse(qrRes.body)).toMatchObject({
      ok: true,
      serviceId: 'svc-telegram-work',
      recipeId: 'telegram',
      serviceName: 'Telegram',
    });

    const emptyQrIdRes = await requestLanHttps({
      port,
      path: '/api/lan/login-qr/',
      token,
    });
    expect(emptyQrIdRes.statusCode).toBe(404);

    const malformedQrIdRes = await requestLanHttps({
      port,
      path: '/api/lan/login-qr/%E0%A4%A',
      token,
    });
    expect(malformedQrIdRes.statusCode).toBe(400);

    // Unknown route returns 404
    const unknownRouteRes = await requestLanHttps({
      port,
      path: '/api/lan/does-not-exist',
      token,
    });
    expect(unknownRouteRes.statusCode).toBe(404);

    // stop() closes HTTPS listener and resets status
    const stopped = await activeServer.stop();
    expect(stopped.running).toBe(false);
    expect(stopped.port).toBeNull();
    expect(stopped.pairingPayload).toBeNull();
    expect(statusEvents.length).toBeGreaterThanOrEqual(3);

    await expect(
      requestLanHttps({
        port,
        path: '/api/lan/ping',
        token,
      }),
    ).rejects.toThrow();
    activeServer = null;
  });

  it('rejects expired pairing tokens with 401 and rotates credentials on restart', async () => {
    const configStore = new ConfigStore(tmpDir);
    const clipboardBridge = new ClipboardBridge(tmpDir);

    activeServer = new LanSyncServer({
      userDataDir: tmpDir,
      configStore,
      clipboardBridge,
      bindHost: '127.0.0.1',
      hostsOverride: ['127.0.0.1'],
      ttlMs: -5_000,
    });

    const expiredStart = await activeServer.start();
    const expiredRes = await requestLanHttps({
      port: expiredStart.port!,
      path: '/api/lan/ping',
      token: expiredStart.pairingPayload!.token,
    });
    expect(expiredRes.statusCode).toBe(401);

    // Calling start() when expired restarts and rotates token
    const rotated = await activeServer.start();
    expect(rotated.pairingPayload!.token).not.toBe(expiredStart.pairingPayload!.token);
  });

  it('returns 501 for /api/lan/login-qr/:serviceId when captureLoginQr callback is omitted', async () => {
    const configStore = new ConfigStore(tmpDir);
    const clipboardBridge = new ClipboardBridge(tmpDir);

    activeServer = new LanSyncServer({
      userDataDir: tmpDir,
      configStore,
      clipboardBridge,
      bindHost: '127.0.0.1',
      hostsOverride: ['127.0.0.1'],
    });

    const started = await activeServer.start();
    const res = await requestLanHttps({
      port: started.port!,
      path: '/api/lan/login-qr/svc-zalo-work',
      token: started.pairingPayload!.token,
    });
    expect(res.statusCode).toBe(501);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('rejects cross-origin browser requests with 403 and omits wildcard CORS headers', async () => {
    const configStore = new ConfigStore(tmpDir);
    const clipboardBridge = new ClipboardBridge(tmpDir);

    activeServer = new LanSyncServer({
      userDataDir: tmpDir,
      configStore,
      clipboardBridge,
      bindHost: '127.0.0.1',
      hostsOverride: ['127.0.0.1'],
    });

    const started = await activeServer.start();
    const port = started.port!;
    const { token } = started.pairingPayload!;

    const crossOriginGet = await requestLanHttps({
      port,
      path: '/api/lan/ping',
      token,
      origin: 'https://evil.example.com',
    });
    expect(crossOriginGet.statusCode).toBe(403);
    expect(crossOriginGet.body).toEqual({
      ok: false,
      error: 'Cross-origin browser requests are not allowed',
    });
    expect(crossOriginGet.headers['access-control-allow-origin']).toBeUndefined();

    const crossOriginOptions = await requestLanHttps({
      port,
      method: 'OPTIONS',
      path: '/api/lan/ping',
      origin: 'https://evil.example.com',
    });
    expect(crossOriginOptions.statusCode).toBe(403);
    expect(crossOriginOptions.headers['access-control-allow-origin']).toBeUndefined();

    const plainOptions = await requestLanHttps({
      port,
      method: 'OPTIONS',
      path: '/api/lan/ping',
    });
    expect(plainOptions.statusCode).toBe(204);
    expect(plainOptions.headers['access-control-allow-origin']).toBeUndefined();
  });
});
