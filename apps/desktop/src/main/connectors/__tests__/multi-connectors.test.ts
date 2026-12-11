import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import type { AddressInfo } from 'net';
import os from 'os';
import path from 'path';
import type { NativeChatMessage } from '@onechat/shared';
import { SqliteSearchStore } from '../../search/sqlite-store';
import { CredentialVault, SecretProtector } from '../credential-vault';
import { DiscordNativeConnector } from '../discord-connector';
import { GoogleNativeConnector } from '../google-connector';
import { MicrosoftGraphConnector } from '../microsoft-graph-connector';
import {
  OAUTH_SUCCESS_HTML,
  defaultLoopbackAuthRunner,
  exchangeOAuthCode,
  generatePkcePair,
  refreshOAuthToken,
} from '../oauth-loopback';
import { createDefaultConnectorRegistry } from '../registry';
import { SlackNativeConnector } from '../slack-connector';

jest.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: jest.fn(),
    decryptString: jest.fn(),
  },
  shell: {
    openExternal: jest.fn(async () => {}),
  },
}));

/** Deterministic reversible SecretProtector for unit tests. */
function createTestProtector(): SecretProtector {
  return {
    isEncryptionAvailable: () => true,
    encryptString: (plainText: string) => Buffer.from(plainText, 'utf8').reverse(),
    decryptString: (encrypted: Buffer) => Buffer.from(encrypted).reverse().toString('utf8'),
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
      setTimeout(resolve, 20);
    });
  }
}

describe('Multi-Provider Native Connectors & OAuth PKCE Loopback', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onechat-multi-connectors-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('creates default 5-provider registry with Telegram, Slack, Discord, Microsoft Graph, and Google', async () => {
    const searchStore = new SqliteSearchStore(':memory:');
    const vault = new CredentialVault(tmpDir, createTestProtector());

    const registry = createDefaultConnectorRegistry({
      vault,
      searchStore,
    });

    const statuses = registry.getStatuses();
    expect(statuses.map((s) => s.connectorId)).toEqual([
      'telegram',
      'slack',
      'discord',
      'microsoft-graph',
      'google',
    ]);
    expect(statuses.every((s) => s.state === 'disconnected')).toBe(true);

    await registry.disposeAll();
    searchStore.close();
  });

  it('connects SlackNativeConnector, ingests channels & DMs, polls deltas, sends replies, and redacts tokens', async () => {
    const botToken = 'xoxb-slack-secret-token';
    const userToken = 'xoxp-user-secret-token';
    let historyCalls = 0;
    const postedMessages: Array<{ channel: string; text: string }> = [];

    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
      const auth = req.headers.authorization;
      if (auth !== `Bearer ${botToken}` && auth !== `Bearer ${userToken}`) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: `invalid_auth:${auth ?? ''}` }));
        return;
      }

      if (reqUrl.pathname === '/auth.test') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            ok: true,
            team: 'OneChat Workspace',
            user: 'lan_bot',
            user_id: 'U_SELF',
          }),
        );
        return;
      }

      if (reqUrl.pathname === '/conversations.list') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            ok: true,
            channels: [
              { id: 'C001', name: 'engineering' },
              { id: 'D002', is_im: true, user: 'U_ALICE' },
            ],
          }),
        );
        return;
      }

      if (reqUrl.pathname === '/conversations.history') {
        const channelId = reqUrl.searchParams.get('channel');
        historyCalls += 1;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        if (channelId === 'C001') {
          const messages =
            historyCalls <= 2
              ? [
                  {
                    ts: '1765368000.000100',
                    text: 'Triển khai bản dựng mới xong chưa?',
                    user: 'U_BOB',
                    username: 'Bob',
                  },
                ]
              : [
                  {
                    ts: '1765368050.000200',
                    text: 'Đã pass hết unit test!',
                    user: 'U_BOB',
                    username: 'Bob',
                  },
                ];
          res.end(JSON.stringify({ ok: true, messages }));
          return;
        }
        res.end(JSON.stringify({ ok: true, messages: [] }));
        return;
      }

      if (reqUrl.pathname === '/chat.postMessage' && req.method === 'POST') {
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => chunks.push(chunk));
        req.on('end', () => {
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
            channel: string;
            text: string;
          };
          postedMessages.push(body);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, ts: '1765368090.000300', channel: body.channel }));
        });
        return;
      }

      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const { port } = server.address() as AddressInfo;
    const apiBaseUrl = `http://127.0.0.1:${port}`;

    const searchStore = new SqliteSearchStore(':memory:');
    const vault = new CredentialVault(tmpDir, createTestProtector());
    const received: NativeChatMessage[] = [];
    const connector = new SlackNativeConnector({
      vault,
      searchStore,
      apiBaseUrl,
      pollIntervalMs: 40,
      callbacks: {
        onMessage: (msg) => received.push(msg),
      },
    });

    try {
      // Invalid token fails and scrubs secret from error
      const bad = await connector.connect({ token: 'xoxb-bad-leak-check' });
      expect(bad.state).toBe('error');
      expect(bad.error).not.toContain('xoxb-bad-leak-check');

      // Valid bot token connects, syncs initial history, and polls delta
      const okStatus = await connector.connect({
        token: botToken,
        appToken: 'xapp-1-demo',
        linkedServiceId: 'svc-slack-1',
      });
      expect(okStatus.state).toBe('connected');
      expect(okStatus.accountLabel).toBe('lan_bot (OneChat Workspace)');
      expect(okStatus.username).toBe('@lan_bot');

      await waitForCondition(() => received.length >= 2);
      expect(searchStore.search('unit test').some((h) => h.entityType === 'message')).toBe(true);

      const sendRes = await connector.sendMessage('C001', 'Tuyệt vời!');
      expect(sendRes).toEqual({ ok: true });
      expect(postedMessages).toEqual([{ channel: 'C001', text: 'Tuyệt vời!' }]);

      // Reconnect from vault using stored xoxb/xoxp token
      await connector.dispose();
      const restored = await connector.reconnectFromVault();
      expect(restored.state).toBe('connected');

      // Also verify xoxp- user token support
      const userStatus = await connector.connect({ token: userToken });
      expect(userStatus.state).toBe('connected');

      await connector.disconnect();
      expect(vault.hasSecret('slack')).toBe(false);
    } finally {
      await connector.dispose();
      searchStore.close();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    }
  });

  it('enforces official Discord Bot tokens only (rejects non-bot user accounts) and syncs/replies to text channels', async () => {
    const validBotToken = 'MTIzNDU2.discord.bot.secret';
    const userAccountToken = 'user-personal-token-should-fail';
    const sentPayloads: Array<{ channelId: string; content: string }> = [];

    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
      const auth = req.headers.authorization;

      if (reqUrl.pathname === '/users/@me') {
        if (auth === `Bot ${userAccountToken}`) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ id: '99', username: 'personal_user', bot: false }));
          return;
        }
        if (auth === `Bot ${validBotToken}`) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              id: '555',
              username: 'onechat_discord_bot',
              global_name: 'OneChat Discord Bot',
              bot: true,
            }),
          );
          return;
        }
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: '401: Unauthorized' }));
        return;
      }

      if (auth !== `Bot ${validBotToken}`) {
        res.writeHead(401);
        res.end();
        return;
      }

      if (reqUrl.pathname === '/users/@me/guilds') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify([{ id: 'G1', name: 'OneChat Guild' }]));
        return;
      }

      if (reqUrl.pathname === '/guilds/G1/channels') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify([
            { id: 'CH_TEXT', name: 'general', type: 0 },
            { id: 'CH_VOICE', name: 'voice', type: 2 },
          ]),
        );
        return;
      }

      if (reqUrl.pathname === '/channels/CH_TEXT/messages' && req.method === 'GET') {
        const after = reqUrl.searchParams.get('after');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        if (!after) {
          res.end(
            JSON.stringify([
              {
                id: '1002',
                content: 'Chào buổi sáng team!',
                timestamp: '2026-12-11T08:00:00.000Z',
                author: { id: '200', username: 'alice', global_name: 'Alice' },
              },
            ]),
          );
          return;
        }
        res.end(JSON.stringify([]));
        return;
      }

      if (reqUrl.pathname === '/channels/CH_TEXT/messages' && req.method === 'POST') {
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => chunks.push(chunk));
        req.on('end', () => {
          const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
            content: string;
          };
          sentPayloads.push({ channelId: 'CH_TEXT', content: parsed.content });
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              id: '1003',
              content: parsed.content,
              timestamp: '2026-12-11T08:01:00.000Z',
            }),
          );
        });
        return;
      }

      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const { port } = server.address() as AddressInfo;
    const apiBaseUrl = `http://127.0.0.1:${port}`;

    const searchStore = new SqliteSearchStore(':memory:');
    const vault = new CredentialVault(tmpDir, createTestProtector());
    const connector = new DiscordNativeConnector({
      vault,
      searchStore,
      apiBaseUrl,
      pollIntervalMs: 50,
    });

    try {
      // Non-bot token rejected cleanly
      const rejectedUser = await connector.connect({ botToken: userAccountToken });
      expect(rejectedUser.state).toBe('error');
      expect(rejectedUser.error).toMatch(/official Discord Bot tokens are supported/i);
      expect(rejectedUser.error).not.toContain(userAccountToken);
      expect(vault.hasSecret('discord')).toBe(false);

      // Official bot token connects, discovers text channel (ignoring voice channel), and syncs
      const connected = await connector.connect({
        botToken: `Bot ${validBotToken}`,
        linkedServiceId: 'svc-discord-1',
      });
      expect(connected.state).toBe('connected');
      expect(connected.accountLabel).toBe('OneChat Discord Bot');
      expect(connected.username).toBe('@onechat_discord_bot');

      const messages = searchStore.listNativeMessages('discord', 'CH_TEXT', 10);
      expect(messages).toHaveLength(1);
      expect(messages[0].text).toBe('Chào buổi sáng team!');

      const sendRes = await connector.sendMessage('CH_TEXT', 'Xin chào Alice!');
      expect(sendRes).toEqual({ ok: true });
      expect(sentPayloads).toEqual([{ channelId: 'CH_TEXT', content: 'Xin chào Alice!' }]);

      await connector.dispose();
      const reconnected = await connector.reconnectFromVault();
      expect(reconnected.state).toBe('connected');

      await connector.disconnect();
      expect(vault.hasSecret('discord')).toBe(false);
    } finally {
      await connector.dispose();
      searchStore.close();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    }
  });

  it('runs PKCE S256 loopback OAuth flow with strict CSRF state validation and Vietnamese success page', async () => {
    const pkce = generatePkcePair();
    expect(pkce.codeChallengeMethod).toBe('S256');
    const expectedChallenge = crypto
      .createHash('sha256')
      .update(pkce.codeVerifier)
      .digest('base64url');
    expect(pkce.codeChallenge).toBe(expectedChallenge);
    expect(OAUTH_SUCCESS_HTML).toContain(
      'Đăng nhập thành công — Bạn có thể đóng tab này và quay lại OneChatApp',
    );

    // 1. Valid callback with favicon noise first
    const result = await defaultLoopbackAuthRunner({
      timeoutMs: 3000,
      buildAuthorizeUrl: ({ redirectUri, state, codeChallenge }) =>
        `https://auth.example/authorize?redirect_uri=${encodeURIComponent(redirectUri)}&state=${state}&code_challenge=${codeChallenge}`,
      openExternalUrl: async (url) => {
        const parsed = new URL(url);
        const redirectUri = parsed.searchParams.get('redirect_uri')!;
        const state = parsed.searchParams.get('state')!;
        const base = new URL(redirectUri);

        // Unrelated path returns 404 without terminating listener
        const faviconRes = await fetch(`${base.origin}/favicon.ico`);
        expect(faviconRes.status).toBe(404);

        const cbRes = await fetch(`${redirectUri}?code=auth-code-99&state=${state}`);
        expect(cbRes.status).toBe(200);
        const html = await cbRes.text();
        expect(html).toContain(
          'Đăng nhập thành công — Bạn có thể đóng tab này và quay lại OneChatApp',
        );
      },
    });
    expect(result.code).toBe('auth-code-99');
    expect(result.codeVerifier.length).toBeGreaterThan(20);

    // 2. CSRF state mismatch fails closed
    await expect(
      defaultLoopbackAuthRunner({
        timeoutMs: 3000,
        buildAuthorizeUrl: ({ redirectUri }) =>
          `https://auth.example/authorize?redirect_uri=${encodeURIComponent(redirectUri)}`,
        openExternalUrl: async (url) => {
          const parsed = new URL(url);
          const redirectUri = parsed.searchParams.get('redirect_uri')!;
          const res = await fetch(`${redirectUri}?code=evil-code&state=wrong-state`);
          expect(res.status).toBe(400);
        },
      }),
    ).rejects.toThrow(/state mismatch/i);

    // 3. Token exchange and refresh helpers
    const mockFetch: typeof fetch = jest.fn(async (_input, init) => {
      const bodyStr = String(init?.body ?? '');
      if (bodyStr.includes('grant_type=authorization_code')) {
        return new Response(
          JSON.stringify({
            access_token: 'acc-1',
            refresh_token: 'ref-1',
            expires_in: 3600,
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          access_token: 'acc-2',
          refresh_token: 'ref-2',
          expires_in: 3600,
        }),
        { status: 200 },
      );
    }) as typeof fetch;

    const exchanged = await exchangeOAuthCode({
      tokenUrl: 'https://oauth.example/token',
      clientId: 'cid',
      code: 'auth-code-99',
      redirectUri: 'http://127.0.0.1:1234/oauth/callback',
      codeVerifier: 'verifier',
      fetchImpl: mockFetch,
    });
    expect(exchanged.accessToken).toBe('acc-1');

    const refreshed = await refreshOAuthToken({
      tokenUrl: 'https://oauth.example/token',
      clientId: 'cid',
      refreshToken: 'ref-1',
      fetchImpl: mockFetch,
    });
    expect(refreshed.accessToken).toBe('acc-2');
  });

  it('connects MicrosoftGraphConnector via PKCE, syncs Teams & Outlook, refreshes tokens, and sends replies', async () => {
    let currentAccessToken = 'ms-access-v1';
    const teamsReplies: Array<{ chatId: string; text: string }> = [];
    const outlookReplies: Array<{ msgId: string; comment: string }> = [];

    const mockFetch: typeof fetch = jest.fn(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();

      if (url.endsWith('/oauth2/v2.0/token')) {
        const body = String(init?.body ?? '');
        if (body.includes('grant_type=refresh_token')) {
          currentAccessToken = 'ms-access-v2';
        }
        return new Response(
          JSON.stringify({
            access_token: currentAccessToken,
            refresh_token: 'ms-refresh-v1',
            expires_in: 3600,
          }),
          { status: 200 },
        );
      }

      const authHeader = (init?.headers as Record<string, string>)?.Authorization;
      if (authHeader !== `Bearer ${currentAccessToken}`) {
        return new Response(JSON.stringify({ error: 'InvalidAuthenticationToken' }), {
          status: 401,
        });
      }

      if (url.endsWith('/me')) {
        return new Response(
          JSON.stringify({
            id: 'ms-user-1',
            displayName: 'Tuan Pham',
            mail: 'tuan@contoso.com',
          }),
          { status: 200 },
        );
      }

      if (url.includes('/me/chats?$top=15')) {
        return new Response(
          JSON.stringify({
            value: [{ id: '19:chat-alpha', topic: 'Product Sync', chatType: 'group' }],
          }),
          { status: 200 },
        );
      }

      if (url.includes('/me/chats/19%3Achat-alpha/messages') && init?.method === 'GET') {
        return new Response(
          JSON.stringify({
            value: [
              {
                id: 't-msg-1',
                createdDateTime: '2026-12-11T09:00:00.000Z',
                from: { user: { id: 'ms-other', displayName: 'Hoa Le' } },
                body: { contentType: 'html', content: '<p>Xem giúp mình slide nhé!</p>' },
              },
            ],
          }),
          { status: 200 },
        );
      }

      if (url.includes('/me/chats/19%3Achat-alpha/messages') && init?.method === 'POST') {
        const parsed = JSON.parse(String(init.body)) as { body: { content: string } };
        teamsReplies.push({ chatId: '19:chat-alpha', text: parsed.body.content });
        return new Response(JSON.stringify({ id: 't-msg-out' }), { status: 201 });
      }

      if (url.includes('/me/mailFolders/inbox/messages')) {
        return new Response(
          JSON.stringify({
            value: [
              {
                id: 'mail-77',
                subject: 'Hợp đồng Q4',
                bodyPreview: 'Vui lòng ký trước thứ 6.',
                receivedDateTime: '2026-12-11T09:15:00.000Z',
                from: { emailAddress: { name: 'HR Team', address: 'hr@contoso.com' } },
              },
            ],
          }),
          { status: 200 },
        );
      }

      if (url.includes('/me/messages/mail-77/reply') && init?.method === 'POST') {
        const parsed = JSON.parse(String(init.body)) as { comment: string };
        outlookReplies.push({ msgId: 'mail-77', comment: parsed.comment });
        return new Response(null, { status: 202 });
      }

      return new Response('Not found', { status: 404 });
    }) as typeof fetch;

    const searchStore = new SqliteSearchStore(':memory:');
    const vault = new CredentialVault(tmpDir, createTestProtector());

    const connector = new MicrosoftGraphConnector({
      vault,
      searchStore,
      fetchImpl: mockFetch,
      pollIntervalMs: 60_000,
      loopbackAuthRunner: async ({ buildAuthorizeUrl }) => {
        const authUrl = buildAuthorizeUrl({
          redirectUri: 'http://127.0.0.1:41000/oauth/callback',
          state: 'ms-state-1',
          codeChallenge: 'challenge',
          codeChallengeMethod: 'S256',
        });
        expect(authUrl).toContain('login.microsoftonline.com/contoso-tenant/oauth2/v2.0/authorize');
        return {
          code: 'ms-auth-code',
          state: 'ms-state-1',
          redirectUri: 'http://127.0.0.1:41000/oauth/callback',
          codeVerifier: 'verifier',
        };
      },
    });

    try {
      const status = await connector.connect({
        clientId: 'ms-client-id',
        tenantId: 'contoso-tenant',
        linkedServiceId: 'svc-teams-1',
      });
      expect(status.state).toBe('connected');
      expect(status.accountLabel).toBe('Tuan Pham');
      expect(status.username).toBe('tuan@contoso.com');
      expect(vault.hasSecret('microsoft-graph')).toBe(true);

      const teamsMsgs = searchStore.listNativeMessages('microsoft-graph', 'teams:19:chat-alpha');
      expect(teamsMsgs[0].text).toBe('Xem giúp mình slide nhé!');

      const mailMsgs = searchStore.listNativeMessages('microsoft-graph', 'outlook:mail-77');
      expect(mailMsgs[0].text).toBe('Vui lòng ký trước thứ 6.');

      expect(await connector.sendMessage('teams:19:chat-alpha', 'Mình đã xem!')).toEqual({
        ok: true,
      });
      expect(await connector.sendMessage('outlook:mail-77', 'Đã ký và gửi lại.')).toEqual({
        ok: true,
      });
      expect(teamsReplies).toEqual([{ chatId: '19:chat-alpha', text: 'Mình đã xem!' }]);
      expect(outlookReplies).toEqual([{ msgId: 'mail-77', comment: 'Đã ký và gửi lại.' }]);

      // Force expired token in vault -> reconnectFromVault triggers refresh_token automatically
      const stored = vault.readSecret<{
        clientId: string;
        tenantId: string;
        accessToken: string;
        refreshToken: string;
        expiresAt: number;
        linkedServiceId: string | null;
      }>('microsoft-graph')!;
      vault.saveSecret('microsoft-graph', { ...stored, expiresAt: Date.now() - 10_000 });
      await connector.dispose();

      const refreshedStatus = await connector.reconnectFromVault();
      expect(refreshedStatus.state).toBe('connected');
      expect(currentAccessToken).toBe('ms-access-v2');

      await connector.disconnect();
      expect(vault.hasSecret('microsoft-graph')).toBe(false);
    } finally {
      await connector.dispose();
      searchStore.close();
    }
  });

  it('connects GoogleNativeConnector, syncs Gmail (gracefully handling 403 on Google Chat) & sends RFC 2822 replies', async () => {
    const sentGmailBodies: Array<{ raw: string; threadId: string }> = [];
    const sentGchatBodies: Array<{ text: string }> = [];
    let chatSpacesForbidden = true;

    const mockFetch: typeof fetch = jest.fn(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();

      if (url.includes('oauth2.googleapis.com/token')) {
        return new Response(
          JSON.stringify({
            access_token: 'gg-access-1',
            refresh_token: 'gg-refresh-1',
            expires_in: 3600,
          }),
          { status: 200 },
        );
      }

      if (url.includes('/userinfo')) {
        return new Response(JSON.stringify({ email: 'an.nguyen@gmail.com', name: 'An Nguyen' }), {
          status: 200,
        });
      }

      if (url.includes('/gmail/v1/users/me/messages?q=')) {
        return new Response(JSON.stringify({ messages: [{ id: 'gm-1', threadId: 'th-100' }] }), {
          status: 200,
        });
      }

      if (url.includes('/gmail/v1/users/me/messages/gm-1')) {
        return new Response(
          JSON.stringify({
            id: 'gm-1',
            threadId: 'th-100',
            snippet: 'Lịch phỏng vấn lúc 10h sáng mai.',
            internalDate: '1765368000000',
            payload: {
              headers: [
                { name: 'Subject', value: 'Lịch phỏng vấn' },
                { name: 'From', value: 'Recruiter <hr@company.vn>' },
                { name: 'Message-ID', value: '<msg1@company.vn>' },
              ],
            },
          }),
          { status: 200 },
        );
      }

      if (url.includes('/gmail/v1/users/me/messages/send') && init?.method === 'POST') {
        const parsed = JSON.parse(String(init.body)) as { raw: string; threadId: string };
        sentGmailBodies.push(parsed);
        return new Response(JSON.stringify({ id: 'gm-sent-1' }), { status: 200 });
      }

      if (url.includes('/v1/spaces?pageSize=15')) {
        if (chatSpacesForbidden) {
          return new Response(JSON.stringify({ error: { code: 403 } }), { status: 403 });
        }
        return new Response(
          JSON.stringify({ spaces: [{ name: 'spaces/AAA1', displayName: 'Launch Room' }] }),
          { status: 200 },
        );
      }

      if (url.includes('/v1/spaces/AAA1/messages') && init?.method === 'GET') {
        return new Response(
          JSON.stringify({
            messages: [
              {
                name: 'spaces/AAA1/messages/m1',
                text: 'Sẵn sàng release!',
                createTime: '2026-12-11T10:00:00.000Z',
                sender: { displayName: 'Khanh' },
              },
            ],
          }),
          { status: 200 },
        );
      }

      if (url.includes('/v1/spaces/AAA1/messages') && init?.method === 'POST') {
        const parsed = JSON.parse(String(init.body)) as { text: string };
        sentGchatBodies.push(parsed);
        return new Response(JSON.stringify({ name: 'spaces/AAA1/messages/m2' }), { status: 200 });
      }

      return new Response('Not found', { status: 404 });
    }) as typeof fetch;

    const searchStore = new SqliteSearchStore(':memory:');
    const vault = new CredentialVault(tmpDir, createTestProtector());
    const connector = new GoogleNativeConnector({
      vault,
      searchStore,
      fetchImpl: mockFetch,
      pollIntervalMs: 60_000,
      loopbackAuthRunner: async ({ buildAuthorizeUrl }) => {
        const authUrl = buildAuthorizeUrl({
          redirectUri: 'http://127.0.0.1:42000/oauth/callback',
          state: 'gg-state-1',
          codeChallenge: 'challenge',
          codeChallengeMethod: 'S256',
        });
        expect(authUrl).toContain('accounts.google.com/o/oauth2/v2/auth');
        return {
          code: 'gg-code-1',
          state: 'gg-state-1',
          redirectUri: 'http://127.0.0.1:42000/oauth/callback',
          codeVerifier: 'verifier',
        };
      },
    });

    try {
      // Personal Gmail account where Google Chat API returns 403 still connects & syncs Gmail
      const personalStatus = await connector.connect({
        clientId: 'gg-client-id',
        clientSecret: 'gg-client-secret',
        linkedServiceId: 'svc-gmail-1',
      });
      expect(personalStatus.state).toBe('connected');
      expect(personalStatus.accountLabel).toBe('An Nguyen');
      expect(personalStatus.username).toBe('an.nguyen@gmail.com');

      const gmailMsgs = searchStore.listNativeMessages('google', 'gmail:th-100');
      expect(gmailMsgs).toHaveLength(1);
      expect(gmailMsgs[0].text).toBe('Lịch phỏng vấn lúc 10h sáng mai.');

      const replyRes = await connector.sendMessage('gmail:th-100', 'Em xác nhận tham gia ạ!');
      expect(replyRes).toEqual({ ok: true });
      expect(sentGmailBodies).toHaveLength(1);
      expect(sentGmailBodies[0].threadId).toBe('th-100');
      const decodedRfc2822 = Buffer.from(sentGmailBodies[0].raw, 'base64url').toString('utf8');
      expect(decodedRfc2822).toContain('To: hr@company.vn');
      expect(decodedRfc2822).toContain('Subject: Re: Lịch phỏng vấn');
      expect(decodedRfc2822).toContain('In-Reply-To: <msg1@company.vn>');

      // Workspace account with Google Chat enabled syncs spaces + sends gchat messages
      chatSpacesForbidden = false;
      await connector.dispose();
      const wsStatus = await connector.reconnectFromVault();
      expect(wsStatus.state).toBe('connected');

      const gchatMsgs = searchStore.listNativeMessages('google', 'gchat:spaces/AAA1');
      expect(gchatMsgs[0].text).toBe('Sẵn sàng release!');
      expect(await connector.sendMessage('gchat:spaces/AAA1', 'Go live!')).toEqual({ ok: true });
      expect(sentGchatBodies).toEqual([{ text: 'Go live!' }]);

      await connector.disconnect();
      expect(vault.hasSecret('google')).toBe(false);
    } finally {
      await connector.dispose();
      searchStore.close();
    }
  });

  it('covers OAuth timeout/abort/error callbacks and connector validation, explicit channels, and 401 refresh edge cases', async () => {
    const searchStore = new SqliteSearchStore(':memory:');
    const vault = new CredentialVault(tmpDir, createTestProtector());

    // OAuth loopback: provider error callback, missing code, timeout, and AbortSignal
    await expect(
      defaultLoopbackAuthRunner({
        timeoutMs: 3000,
        buildAuthorizeUrl: ({ redirectUri }) =>
          `https://auth.example/a?redirect_uri=${encodeURIComponent(redirectUri)}`,
        openExternalUrl: async (url) => {
          const redirectUri = new URL(url).searchParams.get('redirect_uri')!;
          await fetch(`${redirectUri}?error=access_denied&error_description=User+cancelled`);
        },
      }),
    ).rejects.toThrow(/access_denied/i);

    await expect(
      defaultLoopbackAuthRunner({
        timeoutMs: 3000,
        buildAuthorizeUrl: ({ redirectUri, state }) =>
          `https://auth.example/a?redirect_uri=${encodeURIComponent(redirectUri)}&state=${state}`,
        openExternalUrl: async (url) => {
          const parsed = new URL(url);
          const redirectUri = parsed.searchParams.get('redirect_uri')!;
          const state = parsed.searchParams.get('state')!;
          await fetch(`${redirectUri}?state=${state}`);
        },
      }),
    ).rejects.toThrow(/Missing authorization code/i);

    await expect(
      defaultLoopbackAuthRunner({
        timeoutMs: 50,
        buildAuthorizeUrl: ({ redirectUri }) => redirectUri,
        openExternalUrl: async () => {},
      }),
    ).rejects.toThrow(/timed out/i);

    const abortController = new AbortController();
    abortController.abort();
    await expect(
      defaultLoopbackAuthRunner({
        signal: abortController.signal,
        buildAuthorizeUrl: ({ redirectUri }) => redirectUri,
        openExternalUrl: async () => {},
      }),
    ).rejects.toThrow(/cancelled/i);

    // Token endpoint error redacts clientSecret
    const failFetch: typeof fetch = jest.fn(
      async () =>
        new Response(
          JSON.stringify({ error: 'invalid_client', error_description: 'bad secret-xyz' }),
          {
            status: 400,
          },
        ),
    ) as typeof fetch;
    await expect(
      exchangeOAuthCode({
        tokenUrl: 'https://oauth.example/token',
        clientId: 'cid',
        clientSecret: 'secret-xyz',
        code: 'c',
        redirectUri: 'http://127.0.0.1:1/cb',
        codeVerifier: 'v',
        fetchImpl: failFetch,
      }),
    ).rejects.toThrow(/bad \[REDACTED\]/);

    // Slack validation + disconnected sendMessage guards
    const slack = new SlackNativeConnector({ vault, searchStore });
    expect((await slack.connect({})).state).toBe('error');
    expect((await slack.connect({ token: 'bad token' })).state).toBe('error');
    expect((await slack.sendMessage('', '')).ok).toBe(false);
    expect((await slack.sendMessage('C1', 'hi')).ok).toBe(false);
    expect((await slack.reconnectFromVault()).state).toBe('error');

    // Discord explicit channelIds, attachment fallback, and disconnected guards
    const discordFetch: typeof fetch = jest.fn(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/users/@me')) {
        return new Response(JSON.stringify({ id: 'bot-1', username: 'b', bot: true }), {
          status: 200,
        });
      }
      if (url.endsWith('/channels/CH99')) {
        return new Response(JSON.stringify({ id: 'CH99', name: 'alerts' }), { status: 200 });
      }
      if (url.includes('/channels/CH99/messages')) {
        return new Response(
          JSON.stringify([
            {
              id: 'm10',
              content: '',
              attachments: [{ filename: 'report.pdf' }],
              author: { id: 'u1', username: 'sender' },
              timestamp: '2026-12-11T07:00:00.000Z',
            },
          ]),
          { status: 200 },
        );
      }
      return new Response('', { status: 404 });
    }) as typeof fetch;

    const discord = new DiscordNativeConnector({
      vault,
      searchStore,
      fetchImpl: discordFetch,
      pollIntervalMs: 60_000,
    });
    expect((await discord.connect({})).state).toBe('error');
    expect((await discord.connect({ botToken: 'bad token' })).state).toBe('error');
    const dcOk = await discord.connect({ botToken: 'valid-dc-bot', channelIds: ['CH99'] });
    expect(dcOk.state).toBe('connected');
    expect(searchStore.listNativeMessages('discord', 'CH99')[0].text).toBe(
      '[Attachment: report.pdf]',
    );
    expect((await discord.sendMessage('', 'x')).ok).toBe(false);
    await discord.dispose();

    // Microsoft Graph: missing clientId, 403 on Teams /me/chats, 401 refresh, invalid chatId prefix
    const msFetch: typeof fetch = jest.fn(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/token')) {
        return new Response(
          JSON.stringify({ access_token: 'ms-new', refresh_token: 'ms-ref', expires_in: 3600 }),
          { status: 200 },
        );
      }
      const auth = (init?.headers as Record<string, string>)?.Authorization;
      if (url.endsWith('/me') && auth === 'Bearer ms-old') {
        return new Response('Unauthorized', { status: 401 });
      }
      if (url.endsWith('/me')) {
        return new Response(JSON.stringify({ id: 'u', userPrincipalName: 'u@live.com' }), {
          status: 200,
        });
      }
      if (url.includes('/me/chats')) {
        return new Response('Forbidden', { status: 403 });
      }
      if (url.includes('/me/mailFolders/inbox/messages')) {
        return new Response(JSON.stringify({ value: [] }), { status: 200 });
      }
      return new Response('', { status: 404 });
    }) as typeof fetch;

    const ms = new MicrosoftGraphConnector({
      vault,
      searchStore,
      fetchImpl: msFetch,
      pollIntervalMs: 60_000,
      loopbackAuthRunner: async () => ({
        code: 'c',
        state: 's',
        redirectUri: 'http://127.0.0.1:1/cb',
        codeVerifier: 'v',
      }),
    });
    expect((await ms.connect({})).state).toBe('error');
    expect((await ms.sendMessage('teams:1', 'hi')).ok).toBe(false);
    vault.saveSecret('microsoft-graph', {
      clientId: 'cid',
      tenantId: 'common',
      accessToken: 'ms-old',
      refreshToken: 'ms-ref',
      expiresAt: Date.now() + 600_000,
      linkedServiceId: null,
    });
    const msReconnect = await ms.reconnectFromVault();
    expect(msReconnect.state).toBe('connected');
    expect((await ms.sendMessage('invalid:123', 'hi')).ok).toBe(false);
    await ms.dispose();

    // Google: missing clientId, invalid chatId prefix, 401 refresh
    const ggFetch: typeof fetch = jest.fn(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('token')) {
        return new Response(
          JSON.stringify({ access_token: 'gg-new', refresh_token: 'gg-ref', expires_in: 3600 }),
          { status: 200 },
        );
      }
      const auth = (init?.headers as Record<string, string>)?.Authorization;
      if (url.includes('userinfo') && auth === 'Bearer gg-old') {
        return new Response('Unauthorized', { status: 401 });
      }
      if (url.includes('userinfo')) {
        return new Response(JSON.stringify({ email: 'u@gmail.com' }), { status: 200 });
      }
      if (url.includes('gmail/v1')) {
        return new Response(JSON.stringify({ messages: [] }), { status: 200 });
      }
      if (url.includes('chat.googleapis.com')) {
        return new Response('Not Found', { status: 404 });
      }
      return new Response('', { status: 404 });
    }) as typeof fetch;

    const gg = new GoogleNativeConnector({
      vault,
      searchStore,
      fetchImpl: ggFetch,
      pollIntervalMs: 60_000,
    });
    expect((await gg.connect({})).state).toBe('error');
    expect((await gg.sendMessage('gmail:1', 'hi')).ok).toBe(false);
    vault.saveSecret('google', {
      clientId: 'cid',
      accessToken: 'gg-old',
      refreshToken: 'gg-ref',
      expiresAt: Date.now() + 600_000,
      linkedServiceId: null,
    });
    const ggReconnect = await gg.reconnectFromVault();
    expect(ggReconnect.state).toBe('connected');
    expect((await gg.sendMessage('unknown:1', 'hi')).ok).toBe(false);
    await gg.dispose();

    searchStore.close();
  });
});
