import fs from 'fs';
import http from 'http';
import type { AddressInfo } from 'net';
import os from 'os';
import path from 'path';
import type { NativeChatMessage, NativeConnectorStatus } from '@onechat/shared';
import { SqliteSearchStore } from '../../search/sqlite-store';
import { CredentialVault, SecretProtector } from '../credential-vault';
import { ConnectorRegistry } from '../registry';
import { TelegramMtprotoTransport, TelegramNativeConnector } from '../telegram-connector';
import {
  GramJsClientAdapter,
  GramJsMessageEvent,
  GramJsMtprotoTransport,
} from '../telegram-mtproto';

jest.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: jest.fn(),
    decryptString: jest.fn(),
  },
}));

const mockTelegramInvoke = jest.fn(async () => ({}));
const mockTelegramConnect = jest.fn(async () => {});
const mockTelegramDisconnect = jest.fn(async () => {});
const mockTelegramDestroy = jest.fn(async () => {});
const mockTelegramIsAuthorized = jest.fn(async () => true);
const mockTelegramGetMe = jest.fn(async () => ({
  id: { toString: () => '101' },
  firstName: 'Gram',
  lastName: 'User',
  username: 'gram_user',
}));
const mockTelegramSendCode = jest.fn(async () => ({
  phoneCodeHash: 'gram-hash',
  isCodeViaApp: true,
}));
const mockTelegramSignInWithPassword = jest.fn(async () => ({}));
const mockTelegramGetDialogs = jest.fn(async () => [
  {
    id: { toString: () => '3001' },
    title: 'Dev Chat',
    message: { id: 88, message: 'Dialog sync test', date: 1765368000, out: false },
    entity: { firstName: 'Dev', lastName: 'Friend' },
  },
]);
const mockTelegramSendMessage = jest.fn(async () => ({ id: 89, date: 1765368010 }));
const mockTelegramHandlers: Array<(event: unknown) => Promise<void>> = [];

jest.mock('telegram', () => ({
  Api: {
    auth: {
      SignIn: jest.fn((args: unknown) => ({ ...((args as object) ?? {}), _type: 'SignIn' })),
    },
  },
  sessions: {
    StringSession: jest.fn((session?: string) => ({
      save: () => session || 'saved-gram-session',
    })),
  },
  TelegramClient: jest.fn(() => ({
    connect: mockTelegramConnect,
    disconnect: mockTelegramDisconnect,
    destroy: mockTelegramDestroy,
    isUserAuthorized: mockTelegramIsAuthorized,
    getMe: mockTelegramGetMe,
    sendCode: mockTelegramSendCode,
    invoke: mockTelegramInvoke,
    signInWithPassword: mockTelegramSignInWithPassword,
    getDialogs: mockTelegramGetDialogs,
    sendMessage: mockTelegramSendMessage,
    addEventHandler: jest.fn((cb: (event: unknown) => Promise<void>) => {
      mockTelegramHandlers.push(cb);
    }),
    removeEventHandler: jest.fn(),
  })),
}));

jest.mock('telegram/events', () => ({
  NewMessage: jest.fn(() => ({})),
}));

/** Deterministic reversible SecretProtector for unit tests (never stores plaintext on disk). */
function createTestProtector(available = true): SecretProtector {
  return {
    isEncryptionAvailable: () => available,
    encryptString: (plainText: string) => {
      const buf = Buffer.from(plainText, 'utf8');
      for (let i = 0; i < buf.length; i += 1) {
        buf[i] = (buf[i] + 17) % 256;
      }
      return buf;
    },
    decryptString: (encrypted: Buffer) => {
      const copy = Buffer.from(encrypted);
      for (let i = 0; i < copy.length; i += 1) {
        copy[i] = (copy[i] + 256 - 17) % 256;
      }
      return copy.toString('utf8');
    },
  };
}

/** Polls a predicate until truthy or timeout expires. */
async function waitForCondition(predicate: () => boolean, timeoutMs = 3000): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('Timed out waiting for condition.');
    }
    // eslint-disable-next-line no-await-in-loop
    await new Promise((resolve) => {
      setTimeout(resolve, 25);
    });
  }
}

describe('CredentialVault, TelegramNativeConnector, and ConnectorRegistry', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onechat-telegram-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('encrypts secrets in CredentialVault and fails closed when OS encryption is unavailable', () => {
    const vault = new CredentialVault(tmpDir, createTestProtector(true));
    expect(vault.isAvailable()).toBe(true);
    expect(vault.hasSecret('telegram')).toBe(false);
    expect(vault.readSecret('telegram')).toBeNull();

    vault.saveSecret('telegram', { botToken: '123456:SECRET_TOKEN' });
    expect(vault.hasSecret('telegram')).toBe(true);

    // Ensure raw file on disk does NOT contain plaintext secret
    const rawDisk = fs.readFileSync(path.join(tmpDir, 'connector-secrets.enc.json'), 'utf8');
    expect(rawDisk).not.toContain('SECRET_TOKEN');

    expect(vault.readSecret<{ botToken: string }>('telegram')).toEqual({
      botToken: '123456:SECRET_TOKEN',
    });

    vault.deleteSecret('telegram');
    expect(vault.hasSecret('telegram')).toBe(false);
    vault.deleteSecret('nonexistent'); // No-op

    // Fail-closed safety when OS encryption is unavailable
    const unavailableVault = new CredentialVault(tmpDir, createTestProtector(false));
    expect(unavailableVault.isAvailable()).toBe(false);
    expect(() => unavailableVault.saveSecret('telegram', { botToken: 'x' })).toThrow(
      /OS credential encryption is unavailable/i,
    );
    expect(unavailableVault.readSecret('telegram')).toBeNull();

    // Corrupt vault file handled gracefully
    fs.writeFileSync(path.join(tmpDir, 'connector-secrets.enc.json'), '{not-valid-json', 'utf8');
    expect(vault.readSecret('telegram')).toBeNull();
  });

  it('connects to local mock Telegram Bot API, polls updates into SQLite FTS5, sends replies, and reconnects from vault', async () => {
    const validToken = '999000:TEST_BOT_TOKEN';
    let updatesServed = false;
    const sentPayloads: Array<{ chat_id: string; text: string }> = [];

    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (reqUrl.pathname === `/bot${validToken}/getMe`) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            ok: true,
            result: {
              id: 42,
              first_name: 'OneChat',
              last_name: 'Assistant',
              username: 'onechat_bot',
            },
          }),
        );
        return;
      }

      if (reqUrl.pathname === `/bot${validToken}/getUpdates`) {
        if (!updatesServed) {
          updatesServed = true;
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              ok: true,
              result: [
                {
                  update_id: 500,
                  message: {
                    message_id: 10,
                    date: 1765368000,
                    text: 'Báo cáo tiến độ đã sẵn sàng!',
                    from: { id: 7, first_name: 'Lan', last_name: 'Tran' },
                    chat: { id: -10077, title: 'Design Review' },
                  },
                },
              ],
            }),
          );
          return;
        }

        // Subsequent long-poll waits briefly so AbortController cancel is exercised
        const timer = setTimeout(() => {
          if (!res.writableEnded) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true, result: [] }));
          }
        }, 150);
        req.on('close', () => clearTimeout(timer));
        return;
      }

      if (reqUrl.pathname === `/bot${validToken}/sendMessage` && req.method === 'POST') {
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => chunks.push(chunk));
        req.on('end', () => {
          const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
            chat_id: string;
            text: string;
          };
          sentPayloads.push(parsed);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              ok: true,
              result: {
                message_id: 11,
                date: 1765368060,
                text: parsed.text,
                chat: { id: Number(parsed.chat_id), title: 'Design Review' },
              },
            }),
          );
        });
        return;
      }

      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, description: 'Unauthorized' }));
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const { port } = server.address() as AddressInfo;
    const apiBaseUrl = `http://127.0.0.1:${port}`;

    const searchStore = new SqliteSearchStore(tmpDir);
    const vault = new CredentialVault(tmpDir, createTestProtector(true));
    const statuses: NativeConnectorStatus[] = [];
    const receivedMessages: NativeChatMessage[] = [];

    const connector = new TelegramNativeConnector({
      vault,
      searchStore,
      pollTimeoutSeconds: 1,
      pollErrorBaseDelayMs: 20,
      pollErrorMaxDelayMs: 60,
      callbacks: {
        onStatusChanged: (status) => statuses.push(status),
        onMessage: (msg) => receivedMessages.push(msg),
      },
    });

    const registry = new ConnectorRegistry(searchStore);
    registry.register(connector);

    try {
      // Invalid token fails cleanly and never leaks token in error text
      const badStatus = await registry.connectTelegram({
        botToken: 'bad:SECRET_LEAK_CHECK',
        apiBaseUrl,
      });
      expect(badStatus.state).toBe('error');
      expect(badStatus.error).not.toContain('SECRET_LEAK_CHECK');

      // Valid connect succeeds and starts polling
      const connected = await registry.connectTelegram({
        botToken: validToken,
        apiBaseUrl,
        linkedServiceId: 'svc-telegram-work',
      });
      expect(connected.state).toBe('connected');
      expect(connected.accountLabel).toBe('OneChat Assistant');
      expect(connected.username).toBe('@onechat_bot');
      expect(connected.linkedServiceId).toBe('svc-telegram-work');
      expect(vault.hasSecret('telegram')).toBe(true);

      // Wait for polled message to arrive in SQLite FTS5
      await waitForCondition(() => receivedMessages.length >= 1);
      expect(receivedMessages[0].chatTitle).toBe('Design Review');
      expect(receivedMessages[0].senderName).toBe('Lan Tran');
      expect(receivedMessages[0].outgoing).toBe(false);

      // Searchable via SQLite FTS5 (diacritic-insensitive)
      const ftsHits = searchStore.search('bao cao tien');
      expect(ftsHits.some((hit) => hit.entityType === 'message')).toBe(true);

      // Send native reply via registry
      const sendRes = await registry.sendMessage('telegram', '-10077', 'Cảm ơn Lan!');
      expect(sendRes).toEqual({ ok: true });
      expect(sentPayloads).toEqual([{ chat_id: '-10077', text: 'Cảm ơn Lan!' }]);

      // Verify threads & chronological messages
      const threads = registry.listThreads('telegram');
      expect(threads).toHaveLength(1);
      expect(threads[0].chatId).toBe('-10077');
      const messages = registry.listMessages('telegram', '-10077', 20);
      expect(messages).toHaveLength(2);
      expect(messages[1].outgoing).toBe(true);
      expect(messages[1].text).toBe('Cảm ơn Lan!');

      // Dispose keeps vault credentials intact so a new connector can reconnectFromVault()
      await registry.disposeAll();
      expect(vault.hasSecret('telegram')).toBe(true);

      const secondConnector = new TelegramNativeConnector({
        vault,
        searchStore,
        pollTimeoutSeconds: 1,
      });
      const secondRegistry = new ConnectorRegistry(searchStore);
      secondRegistry.register(secondConnector);

      const reconnected = await secondRegistry.reconnectAllFromVault();
      expect(reconnected[0].state).toBe('connected');
      expect(secondRegistry.getStatuses()[0].username).toBe('@onechat_bot');

      // Explicit disconnect clears vault credentials
      const disconnected = await secondRegistry.disconnect('telegram');
      expect(disconnected.state).toBe('disconnected');
      expect(vault.hasSecret('telegram')).toBe(false);

      // Sending while disconnected fails cleanly
      const blockedSend = await secondRegistry.sendMessage('telegram', '-10077', 'hello');
      expect(blockedSend.ok).toBe(false);
    } finally {
      await registry.disposeAll();
      searchStore.close();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    }
  });

  it('handles validation errors, optional MTProto transport hook, and unregistered registry connectors', async () => {
    const searchStore = new SqliteSearchStore(':memory:');
    const vault = new CredentialVault(tmpDir, createTestProtector(true));

    const emptyRegistry = new ConnectorRegistry(searchStore);
    expect((await emptyRegistry.connectTelegram({ botToken: 'x' })).state).toBe('error');
    expect((await emptyRegistry.disconnect('telegram')).state).toBe('disconnected');
    expect((await emptyRegistry.sendMessage('telegram', '1', 'hi')).ok).toBe(false);

    const mtprotoTransport: TelegramMtprotoTransport = {
      connect: jest.fn(async () => ({ accountLabel: 'User MTProto', username: '@user_mt' })),
      disconnect: jest.fn(async () => {}),
      sendMessage: jest.fn(async () => ({ ok: true })),
    };

    const connector = new TelegramNativeConnector({
      vault,
      searchStore,
      mtprotoTransport,
    });

    // Missing botToken without apiId/apiHash returns error
    const missingToken = await connector.connect({});
    expect(missingToken.state).toBe('error');

    // Invalid URL fails schema validation
    const invalidUrl = await connector.connect({ apiBaseUrl: 'ftp://invalid.local' });
    expect(invalidUrl.state).toBe('error');

    // Connect via pluggable MTProto transport hook
    const mtStatus = await connector.connect({
      apiId: 12345,
      apiHash: 'hash-abc',
      sessionString: 'session-xyz',
    });
    expect(mtStatus.state).toBe('connected');
    expect(mtStatus.username).toBe('@user_mt');
    expect(await connector.sendMessage('123', 'Ping via MTProto')).toEqual({ ok: true });
    expect(await connector.sendMessage('', '')).toEqual({
      ok: false,
      error: 'chatId and non-empty text are required.',
    });

    const disconnected = await connector.disconnect();
    expect(disconnected.state).toBe('disconnected');
    expect(mtprotoTransport.disconnect).toHaveBeenCalledTimes(1);

    searchStore.close();
  });

  it('supports GramJsMtprotoTransport interactive phone + code + 2FA login, dialog sync, live events, and vault reconnect', async () => {
    const searchStore = new SqliteSearchStore(':memory:');
    const vault = new CredentialVault(tmpDir, createTestProtector(true));
    const receivedMessages: NativeChatMessage[] = [];
    const messageSink: { emit?: (event: GramJsMessageEvent) => void } = {};
    let isAuthorized = false;
    let savedSession = '';

    const mockAdapter: GramJsClientAdapter = {
      connect: jest.fn(async () => {}),
      disconnect: jest.fn(async () => {}),
      isUserAuthorized: jest.fn(async () => isAuthorized),
      getMe: jest.fn(async () => ({
        id: '777',
        firstName: 'Minh',
        lastName: 'Nguyen',
        username: 'minh_user',
      })),
      sendCode: jest.fn(async () => ({ phoneCodeHash: 'hash-001', isCodeViaApp: true })),
      signInWithCode: jest.fn(async ({ phoneCode }) => {
        if (phoneCode === '11111') {
          const err = new Error('SESSION_PASSWORD_NEEDED') as Error & { errorMessage: string };
          err.errorMessage = 'SESSION_PASSWORD_NEEDED';
          throw err;
        }
        isAuthorized = true;
        savedSession = 'exported-mtproto-session-v1';
        return {};
      }),
      signInWithPassword: jest.fn(async ({ password }) => {
        if (password !== 'secret-2fa') {
          throw new Error('PASSWORD_HASH_INVALID');
        }
        isAuthorized = true;
        savedSession = 'exported-mtproto-session-2fa';
        return {};
      }),
      getDialogs: jest.fn(async () => [
        {
          chatId: '9001',
          chatTitle: 'Ban Than',
          lastMessageId: 42,
          lastMessageText: 'Tối nay đi cà phê không?',
          lastMessageDate: 1765368000,
          senderName: 'Ban Than',
          outgoing: false,
        },
      ]),
      sendMessage: jest.fn(async () => ({ id: 43, date: 1765368060 })),
      saveSession: jest.fn(() => savedSession),
      onNewMessage: jest.fn((handler) => {
        messageSink.emit = handler;
        return () => {
          messageSink.emit = undefined;
        };
      }),
    };

    const transport = new GramJsMtprotoTransport({
      createClient: jest.fn(({ sessionString }) => {
        if (sessionString === 'exported-mtproto-session-2fa') {
          isAuthorized = true;
          savedSession = sessionString;
        }
        return mockAdapter;
      }),
    });

    const connector = new TelegramNativeConnector({
      vault,
      searchStore,
      mtprotoTransport: transport,
      callbacks: {
        onMessage: (msg) => receivedMessages.push(msg),
      },
    });
    const registry = new ConnectorRegistry(searchStore);
    registry.register(connector);

    // Non-supporting connector returns clean error on submitAuthStep
    const missingConnectorStep = await registry.submitAuthStep('slack', { code: '123' });
    expect(missingConnectorStep.state).toBe('error');

    // Step 1: start phoneNumber login -> awaits OTP code
    const codeStep = await registry.connect('telegram', {
      mode: 'mtproto',
      apiId: 998877,
      apiHash: 'api-hash-secret',
      phoneNumber: '+84901234567',
      linkedServiceId: 'svc-tg-personal',
    });
    expect(codeStep.state).toBe('connecting');
    expect(codeStep.authStep).toBe('telegram-code');

    // Step 2: submit code triggering SESSION_PASSWORD_NEEDED -> awaits 2FA password
    const pwdStep = await registry.submitAuthStep('telegram', { code: '11111' });
    expect(pwdStep.state).toBe('connecting');
    expect(pwdStep.authStep).toBe('telegram-password');

    // Step 3: wrong password fails cleanly and redacts password & apiHash
    const badPwd = await registry.submitAuthStep('telegram', { password: 'wrong-pass-leak' });
    expect(badPwd.state).toBe('error');
    expect(badPwd.error).not.toContain('wrong-pass-leak');
    expect(badPwd.error).not.toContain('api-hash-secret');

    // Step 4: valid 2FA password completes login, saves sessionString, and syncs dialogs
    const connected = await registry.submitAuthStep('telegram', { password: 'secret-2fa' });
    expect(connected.state).toBe('connected');
    expect(connected.authStep).toBe('none');
    expect(connected.accountLabel).toBe('Minh Nguyen');
    expect(connected.username).toBe('@minh_user');
    expect(vault.hasSecret('telegram')).toBe(true);

    expect(receivedMessages.some((m) => m.chatId === '9001')).toBe(true);
    expect(searchStore.search('ca phe').some((h) => h.entityType === 'message')).toBe(true);

    // Live incoming MTProto message flows into SQLite + callback
    messageSink.emit?.({
      chatId: '9001',
      chatTitle: 'Ban Than',
      senderName: 'Ban Than',
      messageId: 44,
      text: 'Ok 7h nhé!',
      date: 1765368120,
      outgoing: false,
    });
    expect(registry.listMessages('telegram', '9001', 10).map((m) => m.text)).toContain(
      'Ok 7h nhé!',
    );

    // Outgoing reply via MTProto
    const sendRes = await registry.sendMessage('telegram', '9001', 'Chốt đơn!');
    expect(sendRes).toEqual({ ok: true });
    expect(registry.listMessages('telegram', '9001', 10).some((m) => m.outgoing)).toBe(true);

    await registry.disposeAll();

    // Reconnect from vault using env vars for API credentials & stored sessionString
    process.env.ONECHAT_TELEGRAM_API_ID = '998877';
    process.env.ONECHAT_TELEGRAM_API_HASH = 'api-hash-secret';
    try {
      const reconnected = await connector.reconnectFromVault();
      expect(reconnected.state).toBe('connected');
      expect(reconnected.username).toBe('@minh_user');
    } finally {
      delete process.env.ONECHAT_TELEGRAM_API_ID;
      delete process.env.ONECHAT_TELEGRAM_API_HASH;
    }

    await connector.disconnect();
    expect(vault.hasSecret('telegram')).toBe(false);
    searchStore.close();
  });

  it('exercises default GramJS client adapter, direct code login, and MTProto error guards', async () => {
    const searchStore = new SqliteSearchStore(':memory:');
    const vault = new CredentialVault(tmpDir, createTestProtector(true));
    const received: NativeChatMessage[] = [];

    const transport = new GramJsMtprotoTransport();
    const connector = new TelegramNativeConnector({
      vault,
      searchStore,
      mtprotoTransport: transport,
      callbacks: { onMessage: (msg) => received.push(msg) },
    });

    // Missing apiId/apiHash fails cleanly
    const missingApi = await connector.connect({ mode: 'mtproto', phoneNumber: '+84909999999' });
    expect(missingApi.state).toBe('error');

    // Authorized session connects via default GramJS adapter & syncs dialogs
    const ok = await connector.connect({
      mode: 'mtproto',
      apiId: 123456,
      apiHash: 'gram-hash-secret',
      sessionString: 'existing-gram-session',
    });
    expect(ok.state).toBe('connected');
    expect(ok.username).toBe('@gram_user');
    expect(received.some((m) => m.text === 'Dialog sync test')).toBe(true);

    // Emit live GramJS NewMessage event through default adapter callback
    await mockTelegramHandlers[0]?.({
      chatId: { toString: () => '3001' },
      message: {
        id: 90,
        message: 'Live GramJS event',
        date: 1765368020,
        out: false,
        getSender: async () => ({ username: 'alice_tg' }),
      },
      getChat: async () => ({ title: 'Dev Chat' }),
    });
    expect(received.some((m) => m.text === 'Live GramJS event')).toBe(true);

    // Send message via default GramJS adapter
    expect(await connector.sendMessage('3001', 'Reply via GramJS')).toEqual({ ok: true });
    expect(await connector.sendMessage('', 'x')).toEqual({
      ok: false,
      error: 'chatId and non-empty text are required.',
    });
    await connector.disconnect();

    // Test interactive code-only login (without 2FA) + missing phoneNumber guard
    mockTelegramIsAuthorized.mockResolvedValueOnce(false);
    await expect(transport.connect({ apiId: 123456, apiHash: 'gram-hash-secret' })).rejects.toThrow(
      /sessionString or a phoneNumber/i,
    );

    mockTelegramIsAuthorized.mockResolvedValueOnce(false);
    const step1 = await connector.connect({
      mode: 'mtproto',
      apiId: 123456,
      apiHash: 'gram-hash-secret',
      phoneNumber: '+84901112233',
    });
    expect(step1.state).toBe('connecting');
    expect(step1.authStep).toBe('telegram-code');

    // Whitespace-only code fails schema validation cleanly
    const invalidStep = await connector.submitAuthStep({ code: '   ' });
    expect(invalidStep.state).toBe('error');

    // Empty object keeps step at telegram-code with prompt error
    const emptyCode = await connector.submitAuthStep({});
    expect(emptyCode.state).toBe('connecting');
    expect(emptyCode.authStep).toBe('telegram-code');

    const step2 = await connector.submitAuthStep({ code: '54321' });
    expect(step2.state).toBe('connected');
    expect(mockTelegramInvoke).toHaveBeenCalled();

    // Send failure & empty-text failure on transport
    mockTelegramSendMessage.mockRejectedValueOnce(new Error('PEER_ID_INVALID'));
    expect((await connector.sendMessage('3001', 'fail test')).ok).toBe(false);
    expect(await transport.sendMessage('', 'hi')).toEqual({
      ok: false,
      error: 'chatId and non-empty text are required.',
    });

    await connector.dispose();
    // Unregistered connector submitAuthStep
    const bareRegistry = new ConnectorRegistry(searchStore);
    expect((await bareRegistry.submitAuthStep('telegram', { code: '123' })).state).toBe('error');
    expect((await bareRegistry.connect('slack', {})).state).toBe('error');

    searchStore.close();
  });
});
