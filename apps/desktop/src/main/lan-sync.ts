import crypto from 'crypto';
import fs from 'fs';
import https from 'https';
import type { IncomingMessage, ServerResponse } from 'http';
import type { AddressInfo, Socket } from 'net';
import os from 'os';
import path from 'path';
import QRCode from 'qrcode';
import {
  DesktopLoginQrSnapshot,
  LanPairingPayload,
  LanPairingPayloadSchema,
  LanRemoteShelfItem,
  LanSyncStatus,
  LanUploadPayloadSchema,
  SharedShelfItem,
  isPrivateLanHost,
} from '@onechat/shared';
import { ClipboardBridge } from './clipboard-bridge';
import { ConfigStore } from './config-store';

/** Default lifetime (30 minutes) for a LAN QR pairing token. */
export const DEFAULT_PAIRING_TTL_MS = 30 * 60 * 1000;

/** Maximum file size (25 MB) served over `GET /api/lan/shelf/:id` or decoded on upload. */
export const MAX_SHELF_TRANSFER_BYTES = 25 * 1024 * 1024;

/** Maximum raw JSON request body size (38 MB) accepted on `POST /api/lan/upload`. */
export const MAX_UPLOAD_BODY_BYTES = 38 * 1024 * 1024;

/** Generated self-signed ECDSA P-256 TLS credentials and SHA-256 DER fingerprint. */
export interface GeneratedLanCertificate {
  keyPem: string;
  certPem: string;
  certFingerprintSha256: string;
}

/** Configuration options for `LanSyncServer`. */
export interface LanSyncServerOptions {
  userDataDir: string;
  configStore: ConfigStore;
  clipboardBridge: ClipboardBridge;
  captureLoginQr?: (serviceId: string) => Promise<DesktopLoginQrSnapshot>;
  onStatusChanged?: (status: LanSyncStatus) => void;
  bindHost?: string;
  hostsOverride?: string[];
  ttlMs?: number;
}

const PAYLOAD_TOO_LARGE_ERROR_NAME = 'PayloadTooLargeError';

function createPayloadTooLargeError(message: string): Error {
  const err = new Error(message);
  err.name = PAYLOAD_TOO_LARGE_ERROR_NAME;
  return err;
}

/**
 * Encodes a non-negative byte length in ASN.1 DER definite-length form.
 *
 * @param length - Content byte length.
 * @returns DER length bytes.
 */
function encodeDerLength(length: number): Buffer {
  if (length < 0x80) {
    return Buffer.from([length]);
  }
  const bytes: number[] = [];
  let remaining = length;
  while (remaining > 0) {
    bytes.unshift(remaining % 256);
    remaining = Math.floor(remaining / 256);
  }
  return Buffer.from([0x80 + bytes.length, ...bytes]);
}

/**
 * Wraps a DER tag and payload buffer into an ASN.1 TLV triple.
 *
 * @param tag - ASN.1 tag byte.
 * @param content - Inner DER payload bytes.
 * @returns Complete DER TLV buffer.
 */
function encodeDerTlv(tag: number, content: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), encodeDerLength(content.length), content]);
}

/**
 * Encodes an ASN.1 `SEQUENCE` (`0x30`) from ordered DER items.
 *
 * @param items - Ordered child DER buffers.
 * @returns DER `SEQUENCE` buffer.
 */
function encodeDerSequence(items: Buffer[]): Buffer {
  return encodeDerTlv(0x30, Buffer.concat(items));
}

/**
 * Encodes an ASN.1 `SET` (`0x31`) from child DER items.
 *
 * @param items - Child DER buffers.
 * @returns DER `SET` buffer.
 */
function encodeDerSet(items: Buffer[]): Buffer {
  return encodeDerTlv(0x31, Buffer.concat(items));
}

/**
 * Encodes an unsigned positive big-endian integer buffer as an ASN.1 `INTEGER` (`0x02`).
 *
 * @param rawBytes - Unsigned big-endian integer bytes.
 * @returns DER `INTEGER` buffer.
 */
function encodeDerPositiveInteger(rawBytes: Buffer): Buffer {
  let offset = 0;
  while (offset < rawBytes.length - 1 && rawBytes[offset] === 0) {
    offset += 1;
  }
  const trimmed = rawBytes.subarray(offset);
  const body = trimmed[0] >= 0x80 ? Buffer.concat([Buffer.from([0x00]), trimmed]) : trimmed;
  return encodeDerTlv(0x02, body);
}

/**
 * Encodes a byte buffer as an ASN.1 `BIT STRING` (`0x03`) with zero unused trailing bits.
 *
 * @param payload - Bit-string content bytes.
 * @returns DER `BIT STRING` buffer.
 */
function encodeDerBitString(payload: Buffer): Buffer {
  return encodeDerTlv(0x03, Buffer.concat([Buffer.from([0x00]), payload]));
}

/**
 * Encodes a dotted decimal OID string (such as `'1.2.840.10045.4.3.2'`) into DER `OID` (`0x06`).
 *
 * @param oid - Dotted object identifier string.
 * @returns DER `OBJECT IDENTIFIER` buffer.
 */
function encodeDerOid(oid: string): Buffer {
  const arcs = oid.split('.').map((part) => Number.parseInt(part, 10));
  if (arcs.length < 2 || arcs.some((n) => !Number.isInteger(n) || n < 0)) {
    throw new Error(`Invalid ASN.1 OID: ${oid}`);
  }
  const encoded: number[] = [40 * arcs[0] + arcs[1]];
  for (let i = 2; i < arcs.length; i++) {
    let value = arcs[i];
    if (value === 0) {
      encoded.push(0);
      continue;
    }
    const subBytes: number[] = [];
    while (value > 0) {
      subBytes.unshift(value % 128);
      value = Math.floor(value / 128);
    }
    for (let j = 0; j < subBytes.length - 1; j++) {
      subBytes[j] += 0x80;
    }
    encoded.push(...subBytes);
  }
  return encodeDerTlv(0x06, Buffer.from(encoded));
}

/**
 * Formats a `Date` as an X.509 ASN.1 `UTCTime` (`0x17`, years < 2050)
 * or `GeneralizedTime` (`0x18`).
 *
 * @param date - UTC timestamp.
 * @returns DER time element.
 */
function encodeDerX509Time(date: Date): Buffer {
  const pad2 = (n: number): string => String(n).padStart(2, '0');
  const year = date.getUTCFullYear();
  const month = pad2(date.getUTCMonth() + 1);
  const day = pad2(date.getUTCDate());
  const hours = pad2(date.getUTCHours());
  const minutes = pad2(date.getUTCMinutes());
  const seconds = pad2(date.getUTCSeconds());

  if (year < 2050) {
    const yy = pad2(year % 100);
    return encodeDerTlv(
      0x17,
      Buffer.from(`${yy}${month}${day}${hours}${minutes}${seconds}Z`, 'ascii'),
    );
  }
  return encodeDerTlv(
    0x18,
    Buffer.from(`${year}${month}${day}${hours}${minutes}${seconds}Z`, 'ascii'),
  );
}

/**
 * Encodes an X.509 `Name` (`RDNSequence`) containing a single `CN=<commonName>` attribute.
 *
 * @param commonName - Common Name string.
 * @returns DER-encoded `Name`.
 */
function encodeDerCommonName(commonName: string): Buffer {
  const cnOid = encodeDerOid('2.5.4.3');
  const cnValue = encodeDerTlv(0x0c, Buffer.from(commonName, 'utf8'));
  const attrTypeAndValue = encodeDerSequence([cnOid, cnValue]);
  return encodeDerSequence([encodeDerSet([attrTypeAndValue])]);
}

/**
 * Encodes X.509 v3 `BasicConstraints (CA:FALSE)` and IPv4 `SubjectAltName` extensions.
 *
 * @param ipv4Hosts - IPv4 literal strings to embed in `SubjectAltName`.
 * @returns `[3] EXPLICIT Extensions` DER buffer.
 */
function encodeDerV3Extensions(ipv4Hosts: string[]): Buffer {
  const basicConstraintsExt = encodeDerSequence([
    encodeDerOid('2.5.29.19'),
    encodeDerTlv(0x04, encodeDerSequence([])),
  ]);

  const uniqueIps = Array.from(new Set(['127.0.0.1', ...ipv4Hosts])).filter(isPrivateLanHost);
  const generalNames = uniqueIps.map((ip) => {
    const octets = ip.split('.').map((part) => Number.parseInt(part, 10));
    // GeneralName choice iPAddress [7] IMPLICIT OCTET STRING (tag 0x87)
    return encodeDerTlv(0x87, Buffer.from(octets));
  });

  const sanExt = encodeDerSequence([
    encodeDerOid('2.5.29.17'),
    encodeDerTlv(0x04, encodeDerSequence(generalNames)),
  ]);

  return encodeDerTlv(0xa3, encodeDerSequence([basicConstraintsExt, sanExt]));
}

/**
 * Generates a pure-TypeScript self-signed X.509 v3 ECDSA P-256 TLS certificate and private key,
 * verifies it with Node's `crypto.X509Certificate`, and computes its SHA-256 fingerprint.
 *
 * @param hosts - Private LAN IPv4 addresses included in the certificate SAN extension.
 * @param nowMs - Current epoch milliseconds (injectable for deterministic testing).
 * @returns PEM private key, PEM certificate, and 64-char lowercase hex SHA-256 fingerprint.
 */
export function generateSelfSignedLanCert(
  hosts: string[] = ['127.0.0.1'],
  nowMs: number = Date.now(),
): GeneratedLanCertificate {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
  });
  const spkiDer = Buffer.from(publicKey.export({ type: 'spki', format: 'der' }));

  const versionDer = encodeDerTlv(0xa0, encodeDerPositiveInteger(Buffer.from([0x02])));
  const serialBytes = crypto.randomBytes(16);
  serialBytes[0] = (serialBytes[0] % 0x7f) + 1;
  const serialDer = encodeDerPositiveInteger(serialBytes);

  // RFC 5758 Section 3.2: ecdsa-with-SHA256 AlgorithmIdentifier omits parameters.
  const sigAlgDer = encodeDerSequence([encodeDerOid('1.2.840.10045.4.3.2')]);
  const dnDer = encodeDerCommonName('OneChatApp-LAN');

  const notBefore = new Date(nowMs - 5 * 60 * 1000);
  const notAfter = new Date(nowMs + 365 * 24 * 60 * 60 * 1000);
  const validityDer = encodeDerSequence([
    encodeDerX509Time(notBefore),
    encodeDerX509Time(notAfter),
  ]);
  const extensionsDer = encodeDerV3Extensions(hosts);

  const tbsDer = encodeDerSequence([
    versionDer,
    serialDer,
    sigAlgDer,
    dnDer,
    validityDer,
    dnDer,
    spkiDer,
    extensionsDer,
  ]);

  const signatureDer = crypto.sign('sha256', tbsDer, {
    key: privateKey,
    dsaEncoding: 'der',
  });
  const certDer = encodeDerSequence([tbsDer, sigAlgDer, encodeDerBitString(signatureDer)]);

  const base64Lines = certDer.toString('base64').match(/.{1,64}/g) ?? [];
  const certPem = [
    '-----BEGIN CERTIFICATE-----',
    ...base64Lines,
    '-----END CERTIFICATE-----',
    '',
  ].join('\n');
  const keyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

  const x509 = new crypto.X509Certificate(certPem);
  if (!x509.verify(publicKey)) {
    throw new Error('Generated X.509 LAN certificate failed self-signature verification.');
  }

  const certFingerprintSha256 = crypto
    .createHash('sha256')
    .update(x509.raw)
    .digest('hex')
    .toLowerCase();

  return {
    keyPem,
    certPem,
    certFingerprintSha256,
  };
}

/**
 * Discovers private LAN and Tailscale IPv4 addresses from OS network interfaces,
 * preferring direct RFC-1918 LAN addresses ahead of Tailscale CGNAT and falling back
 * to `['127.0.0.1']` when offline or inside isolated test runners.
 *
 * @param interfaces - Network interface dictionary from `os.networkInterfaces()`.
 * @returns Non-empty list of private IPv4 addresses.
 */
export function discoverPrivateLanHosts(
  interfaces: NodeJS.Dict<os.NetworkInterfaceInfo[]> = os.networkInterfaces(),
): string[] {
  const rfc1918: string[] = [];
  const tailscale: string[] = [];

  Object.values(interfaces).forEach((entries) => {
    if (!entries) {
      return;
    }
    entries.forEach((entry) => {
      const isIpv4 = entry.family === 'IPv4' || (entry.family as unknown) === 4;
      if (!isIpv4 || entry.internal) {
        return;
      }
      const addr = entry.address.trim();
      if (!isPrivateLanHost(addr) || addr.startsWith('127.')) {
        return;
      }
      if (addr.startsWith('100.')) {
        if (!tailscale.includes(addr)) {
          tailscale.push(addr);
        }
      } else if (!rfc1918.includes(addr)) {
        rfc1918.push(addr);
      }
    });
  });

  const combined = [...rfc1918, ...tailscale];
  return combined.length > 0 ? combined : ['127.0.0.1'];
}

/**
 * Maps an internal `SharedShelfItem` to a network-safe `LanRemoteShelfItem`
 * (omitting local desktop filesystem paths).
 *
 * @param item - Local SharedShelfItem.
 * @returns Network-safe remote shelf item descriptor.
 */
function toRemoteShelfItem(item: SharedShelfItem): LanRemoteShelfItem {
  const remote: LanRemoteShelfItem = {
    id: item.id,
    kind: item.kind,
    fileName: item.fileName,
    mimeType: item.mimeType,
    sizeBytes: item.sizeBytes,
    sourceName: item.sourceName,
    createdAt: item.createdAt,
  };
  if (item.thumbnailDataUrl) {
    remote.thumbnailDataUrl = item.thumbnailDataUrl;
  }
  return remote;
}

/**
 * Sanitizes an uploaded basename against Windows/POSIX reserved characters.
 *
 * @param rawName - Validated basename from `LanUploadPayload`.
 * @returns Filesystem-safe basename.
 */
function sanitizeUploadFileName(rawName: string): string {
  const base = path.basename(rawName.trim());
  const chars = Array.from(base).map((ch) => {
    const code = ch.charCodeAt(0);
    if (code < 32 || '<>:"/\\|?*'.includes(ch)) {
      return '_';
    }
    return ch;
  });
  const cleaned = chars.join('').trim();
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return 'upload.bin';
  }
  return cleaned;
}

/**
 * Writes a JSON HTTP response with no-store caching headers (without wildcard CORS headers).
 *
 * @param res - Node HTTP ServerResponse.
 * @param statusCode - HTTP status code.
 * @param payload - Serializable JSON body.
 */
function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(body.length),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

/**
 * Reads a UTF-8 request body up to `maxBytes`, rejecting with `PayloadTooLargeError` if exceeded.
 *
 * @param req - Node HTTP IncomingMessage.
 * @param maxBytes - Maximum allowed body byte count.
 * @returns Complete UTF-8 body string.
 */
function readRequestBody(req: IncomingMessage, maxBytes: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let aborted = false;

    req.on('data', (chunk: Buffer | string) => {
      if (aborted) {
        return;
      }
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8');
      totalBytes += buf.length;
      if (totalBytes > maxBytes) {
        aborted = true;
        req.resume();
        reject(createPayloadTooLargeError('Upload payload exceeds maximum allowed size.'));
        return;
      }
      chunks.push(buf);
    });

    req.on('end', () => {
      if (!aborted) {
        resolve(Buffer.concat(chunks).toString('utf8'));
      }
    });

    req.on('error', (err) => {
      if (!aborted) {
        aborted = true;
        reject(err);
      }
    });
  });
}

/**
 * Normalizes a socket remote address by stripping IPv4-mapped IPv6 prefixes (`::ffff:`).
 *
 * @param remoteAddress - Raw remote address from `req.socket.remoteAddress`.
 * @returns Clean client address string.
 */
function normalizeClientAddress(remoteAddress: string | undefined): string {
  if (!remoteAddress) {
    return 'unknown';
  }
  return remoteAddress.startsWith('::ffff:') ? remoteAddress.slice(7) : remoteAddress;
}

/**
 * Returns a clean device hostname bounded to 100 characters.
 *
 * @returns Hostname string for QR pairing metadata.
 */
function resolveDeviceName(): string {
  const raw = os.hostname().trim();
  return (raw.length > 0 ? raw : 'OneChat-Desktop').slice(0, 100);
}

/**
 * Ephemeral local HTTPS server enabling zero-cloud QR-code pairing, workspace/service
 * config sync, and bidirectional Shared Shelf media transfer with Android OneChatApp.
 */
export class LanSyncServer {
  private readonly userDataDir: string;

  private readonly configStore: ConfigStore;

  private readonly clipboardBridge: ClipboardBridge;

  private readonly captureLoginQr?: (serviceId: string) => Promise<DesktopLoginQrSnapshot>;

  private readonly onStatusChanged?: (status: LanSyncStatus) => void;

  private readonly bindHost: string;

  private readonly hostsOverride?: string[];

  private readonly ttlMs: number;

  private server: https.Server | null = null;

  private readonly sockets = new Set<Socket>();

  private readonly pairedClients = new Set<string>();

  private port: number | null = null;

  private hosts: string[] = [];

  private token: string | null = null;

  private expiresAt: string | null = null;

  private pairingPayload: LanPairingPayload | null = null;

  private qrSvg: string | null = null;

  /**
   * Creates a new `LanSyncServer` instance.
   *
   * @param options - Dependencies and optional bind/TTL overrides.
   */
  constructor(options: LanSyncServerOptions) {
    this.userDataDir = options.userDataDir;
    this.configStore = options.configStore;
    this.clipboardBridge = options.clipboardBridge;
    this.captureLoginQr = options.captureLoginQr;
    this.onStatusChanged = options.onStatusChanged;
    this.bindHost = options.bindHost ?? '0.0.0.0';
    this.hostsOverride = options.hostsOverride;
    this.ttlMs = options.ttlMs ?? DEFAULT_PAIRING_TTL_MS;
  }

  /**
   * Starts the HTTPS LAN Sync server on an ephemeral port with a freshly generated
   * ECDSA P-256 certificate, 24-byte bearer token, and QR pairing SVG.
   *
   * @returns Current active `LanSyncStatus`.
   */
  public async start(): Promise<LanSyncStatus> {
    if (this.server && !this.isExpired()) {
      return this.getStatus();
    }
    if (this.server) {
      await this.stop();
    }

    const hosts =
      this.hostsOverride && this.hostsOverride.length > 0
        ? [...this.hostsOverride]
        : discoverPrivateLanHosts();
    const cert = generateSelfSignedLanCert(hosts);
    const token = crypto.randomBytes(24).toString('hex');
    const expiresAt = new Date(Date.now() + this.ttlMs).toISOString();
    const deviceName = resolveDeviceName();

    const httpsServer = https.createServer(
      {
        key: cert.keyPem,
        cert: cert.certPem,
      },
      (req, res) => {
        this.handleRequest(req, res).catch(() => {
          if (!res.headersSent) {
            sendJson(res, 500, { ok: false, error: 'Internal LAN sync server error' });
          }
        });
      },
    );

    httpsServer.on('connection', (socket: Socket) => {
      this.sockets.add(socket);
      socket.on('close', () => {
        this.sockets.delete(socket);
      });
    });

    const boundPort = await new Promise<number>((resolve, reject) => {
      httpsServer.once('error', reject);
      httpsServer.listen(0, this.bindHost, () => {
        httpsServer.removeListener('error', reject);
        const addr = httpsServer.address() as AddressInfo | null;
        if (!addr || typeof addr.port !== 'number') {
          reject(new Error('Failed to resolve ephemeral LAN HTTPS port.'));
          return;
        }
        resolve(addr.port);
      });
    });

    const pairingPayload = LanPairingPayloadSchema.parse({
      format: 'onechat-lan-pair',
      version: 1,
      host: hosts[0],
      hosts,
      port: boundPort,
      token,
      certFingerprintSha256: cert.certFingerprintSha256,
      deviceName,
      expiresAt,
    });

    const qrSvg = await QRCode.toString(JSON.stringify(pairingPayload), {
      type: 'svg',
      margin: 1,
      width: 180,
    });

    this.server = httpsServer;
    this.port = boundPort;
    this.hosts = hosts;
    this.token = token;
    this.expiresAt = expiresAt;
    this.pairingPayload = pairingPayload;
    this.qrSvg = qrSvg;
    this.pairedClients.clear();

    this.emitStatusChanged();
    return this.getStatus();
  }

  /**
   * Stops the active HTTPS LAN Sync server, closes open sockets, and clears pairing credentials.
   *
   * @returns Stopped `LanSyncStatus`.
   */
  public async stop(): Promise<LanSyncStatus> {
    const activeServer = this.server;
    this.server = null;
    this.port = null;
    this.hosts = [];
    this.token = null;
    this.expiresAt = null;
    this.pairingPayload = null;
    this.qrSvg = null;
    this.pairedClients.clear();

    if (activeServer) {
      this.sockets.forEach((socket) => {
        socket.destroy();
      });
      this.sockets.clear();

      await new Promise<void>((resolve) => {
        activeServer.close(() => resolve());
      });
      this.emitStatusChanged();
    }

    return this.getStatus();
  }

  /**
   * Returns a detached snapshot of the current LAN Sync server status.
   *
   * @returns Current `LanSyncStatus`.
   */
  public getStatus(): LanSyncStatus {
    const running = Boolean(this.server);
    return {
      running,
      port: running ? this.port : null,
      hosts: running ? [...this.hosts] : [],
      pairingPayload:
        running && this.pairingPayload
          ? {
              ...this.pairingPayload,
              hosts: [...this.pairingPayload.hosts],
            }
          : null,
      qrSvg: running ? this.qrSvg : null,
      pairedClientsCount: running ? this.pairedClients.size : 0,
      expiresAt: running ? this.expiresAt : null,
    };
  }

  /** Checks whether the current pairing token has expired. */
  private isExpired(): boolean {
    if (!this.expiresAt) {
      return true;
    }
    const expiryMs = Date.parse(this.expiresAt);
    return Number.isNaN(expiryMs) || Date.now() > expiryMs;
  }

  /** Verifies constant-time Bearer token match and pairing window validity. */
  private isAuthorized(req: IncomingMessage): boolean {
    if (!this.token || this.isExpired()) {
      return false;
    }
    const header = req.headers.authorization;
    if (typeof header !== 'string') {
      return false;
    }
    const match = header.match(/^Bearer\s+(\S+)$/i);
    if (!match) {
      return false;
    }
    const providedBuf = Buffer.from(match[1], 'utf8');
    const expectedBuf = Buffer.from(this.token, 'utf8');
    if (providedBuf.length !== expectedBuf.length) {
      return false;
    }
    return crypto.timingSafeEqual(providedBuf, expectedBuf);
  }

  /** Tracks newly authenticated client IPs and notifies listeners on first contact. */
  private recordAuthenticatedClient(req: IncomingMessage): void {
    const clientAddr = normalizeClientAddress(req.socket.remoteAddress);
    if (!this.pairedClients.has(clientAddr)) {
      this.pairedClients.add(clientAddr);
      this.emitStatusChanged();
    }
  }

  /** Dispatches status snapshot to optional status listener. */
  private emitStatusChanged(): void {
    this.onStatusChanged?.(this.getStatus());
  }

  /** Handles incoming HTTPS requests across all `/api/lan/*` endpoints. */
  private async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const rawOrigin = Array.isArray(req.headers.origin)
      ? req.headers.origin.join(',')
      : req.headers.origin;
    if (typeof rawOrigin === 'string' && rawOrigin.trim().length > 0) {
      sendJson(res, 403, { ok: false, error: 'Cross-origin browser requests are not allowed' });
      return;
    }

    const method = (req.method ?? 'GET').toUpperCase();
    if (method === 'OPTIONS') {
      res.writeHead(204, {
        'Cache-Control': 'no-store',
      });
      res.end();
      return;
    }

    if (!this.isAuthorized(req)) {
      sendJson(res, 401, { ok: false, error: 'Unauthorized or expired pairing token' });
      return;
    }

    this.recordAuthenticatedClient(req);

    const parsedUrl = new URL(req.url ?? '/', 'https://localhost');
    const { pathname } = parsedUrl;

    if (method === 'GET' && pathname === '/api/lan/ping') {
      const config = this.configStore.getSanitized();
      const shelfItems = this.clipboardBridge.list();
      sendJson(res, 200, {
        ok: true,
        deviceName: resolveDeviceName(),
        shelfCount: shelfItems.length,
        workspacesCount: config.workspaces.length,
      });
      return;
    }

    if (method === 'GET' && pathname === '/api/lan/config') {
      sendJson(res, 200, {
        ok: true,
        config: this.configStore.getSanitized(),
      });
      return;
    }

    if (method === 'GET' && pathname === '/api/lan/shelf') {
      const items = this.clipboardBridge.list().map(toRemoteShelfItem);
      sendJson(res, 200, { ok: true, items });
      return;
    }

    const shelfItemMatch = pathname.match(/^\/api\/lan\/shelf\/([^/]+)$/);
    if (method === 'GET' && shelfItemMatch) {
      let itemId: string;
      try {
        itemId = decodeURIComponent(shelfItemMatch[1]);
      } catch {
        sendJson(res, 400, { ok: false, error: 'Malformed shelf item ID' });
        return;
      }
      await this.handleDownloadShelfItem(itemId, res);
      return;
    }

    if (method === 'GET' && pathname.startsWith('/api/lan/login-qr/')) {
      const rawServiceId = pathname.slice('/api/lan/login-qr/'.length);
      if (!rawServiceId || rawServiceId.includes('/')) {
        sendJson(res, 404, { ok: false, error: 'Service ID is required for login QR capture' });
        return;
      }
      let serviceId: string;
      try {
        serviceId = decodeURIComponent(rawServiceId).trim();
      } catch {
        sendJson(res, 400, { ok: false, error: 'Malformed service ID' });
        return;
      }
      if (!serviceId) {
        sendJson(res, 404, { ok: false, error: 'Service ID is required for login QR capture' });
        return;
      }
      if (!this.captureLoginQr) {
        sendJson(res, 501, {
          ok: false,
          error: 'Desktop login QR relay is not configured on this host',
        });
        return;
      }
      const snapshot = await this.captureLoginQr(serviceId);
      sendJson(res, 200, snapshot);
      return;
    }

    if (method === 'POST' && pathname === '/api/lan/upload') {
      await this.handleUploadToShelf(req, res);
      return;
    }

    sendJson(res, 404, { ok: false, error: 'LAN endpoint not found' });
  }

  /** Serves base64-encoded bytes for a single Shared Shelf item up to 25 MB. */
  private async handleDownloadShelfItem(itemId: string, res: ServerResponse): Promise<void> {
    const item = this.clipboardBridge.list().find((entry) => entry.id === itemId);
    if (!item || !fs.existsSync(item.filePath)) {
      sendJson(res, 404, { ok: false, error: 'Shelf item not found' });
      return;
    }

    const stat = await fs.promises.stat(item.filePath);
    if (stat.size > MAX_SHELF_TRANSFER_BYTES || item.sizeBytes > MAX_SHELF_TRANSFER_BYTES) {
      sendJson(res, 413, { ok: false, error: 'Shelf item exceeds 25 MB LAN transfer limit' });
      return;
    }

    const bytes = await fs.promises.readFile(item.filePath);
    sendJson(res, 200, {
      ok: true,
      item: toRemoteShelfItem(item),
      dataBase64: bytes.toString('base64'),
    });
  }

  /** Validates and stages an uploaded file/photo from Android onto the Desktop Shared Shelf. */
  private async handleUploadToShelf(req: IncomingMessage, res: ServerResponse): Promise<void> {
    let rawBody: string;
    try {
      rawBody = await readRequestBody(req, MAX_UPLOAD_BODY_BYTES);
    } catch (error) {
      if (error instanceof Error && error.name === PAYLOAD_TOO_LARGE_ERROR_NAME) {
        sendJson(res, 413, { ok: false, error: 'Upload payload exceeds 38 MB limit' });
        return;
      }
      throw error;
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawBody);
    } catch {
      sendJson(res, 400, { ok: false, error: 'Upload request body must be valid JSON' });
      return;
    }

    const validated = LanUploadPayloadSchema.safeParse(parsedJson);
    if (!validated.success) {
      sendJson(res, 400, {
        ok: false,
        error: validated.error.issues[0]?.message ?? 'Invalid LAN upload payload',
      });
      return;
    }

    const payload = validated.data;
    if (!/^[A-Za-z0-9+/=\s]+$/.test(payload.dataBase64)) {
      sendJson(res, 400, { ok: false, error: 'Invalid base64 encoding in dataBase64' });
      return;
    }

    const decoded = Buffer.from(payload.dataBase64, 'base64');
    if (decoded.length === 0) {
      sendJson(res, 400, { ok: false, error: 'Decoded upload payload cannot be empty' });
      return;
    }
    if (decoded.length > MAX_SHELF_TRANSFER_BYTES) {
      sendJson(res, 413, { ok: false, error: 'Decoded file exceeds 25 MB LAN transfer limit' });
      return;
    }

    const uploadDir = path.resolve(this.userDataDir, 'lan-uploads');
    await fs.promises.mkdir(uploadDir, { recursive: true });

    const safeBaseName = sanitizeUploadFileName(payload.fileName);
    const savedPath = path.resolve(uploadDir, `${Date.now()}-${safeBaseName}`);
    if (path.dirname(savedPath) !== uploadDir) {
      sendJson(res, 400, { ok: false, error: 'Invalid upload destination path' });
      return;
    }

    await fs.promises.writeFile(savedPath, decoded);
    const addedItem = this.clipboardBridge.addFile(savedPath, {
      fileName: safeBaseName,
      mimeType: payload.mimeType,
      sourceName: payload.sourceName ?? 'Android LAN',
    });

    sendJson(res, 200, {
      ok: true,
      item: toRemoteShelfItem(addedItem),
    });
  }
}
