import React, { useState } from 'react';
import { ExternalLink, Lock, PlugZap, Send, Unplug } from 'lucide-react';
import type { NativeConnectorId, RecipeId } from '@onechat/shared';
import { useExtraTranslation } from '../lib/extra-i18n';
import { useAppStore } from '../stores/useAppStore';
import { formatShortTime } from '../lib/utils';

interface ProviderMeta {
  id: NativeConnectorId;
  label: string;
  shortCode: string;
  badgeColor: string;
  recipeIds: readonly RecipeId[];
}

const PROVIDERS: readonly ProviderMeta[] = [
  {
    id: 'telegram',
    label: 'Telegram',
    shortCode: 'TG',
    badgeColor: '#229ED9',
    recipeIds: ['telegram'],
  },
  {
    id: 'slack',
    label: 'Slack',
    shortCode: 'SL',
    badgeColor: '#611F69',
    recipeIds: ['slack'],
  },
  {
    id: 'discord',
    label: 'Discord',
    shortCode: 'DC',
    badgeColor: '#5865F2',
    recipeIds: ['discord'],
  },
  {
    id: 'microsoft-graph',
    label: 'Microsoft',
    shortCode: 'MS',
    badgeColor: '#5B5FC7',
    recipeIds: ['teams', 'outlook'],
  },
  {
    id: 'google',
    label: 'Google',
    shortCode: 'GG',
    badgeColor: '#EA4335',
    recipeIds: ['gmail'],
  },
];

function getProviderMeta(id: NativeConnectorId): ProviderMeta {
  return PROVIDERS.find((p) => p.id === id) ?? PROVIDERS[0];
}

interface UnifiedInboxDrawerProps {
  embedded?: boolean;
}

/**
 * Multi-provider Unified API Inbox supporting Telegram (Bot Token or MTProto + OTP/2FA),
 * Slack, Discord, Microsoft Graph (Teams & Outlook), and Google (Gmail & Chat),
 * with cross-account thread aggregation, quick replies, and a WebView fallback.
 */
export function UnifiedInboxDrawer({
  embedded = false,
}: UnifiedInboxDrawerProps): React.ReactElement {
  const tr = useExtraTranslation();
  const config = useAppStore((s) => s.config);
  const connectorStatuses = useAppStore((s) => s.connectorStatuses);
  const nativeThreads = useAppStore((s) => s.nativeThreads);
  const activeNativeChatId = useAppStore((s) => s.activeNativeChatId);
  const activeNativeConnectorId = useAppStore((s) => s.activeNativeConnectorId);
  const nativeMessages = useAppStore((s) => s.nativeMessages);
  const closeDrawer = useAppStore((s) => s.closeDrawer);
  const selectService = useAppStore((s) => s.selectService);
  const openModal = useAppStore((s) => s.openModal);
  const connectNativeConnector = useAppStore((s) => s.connectNativeConnector);
  const submitConnectorAuthStep = useAppStore((s) => s.submitConnectorAuthStep);
  const disconnectNativeConnector = useAppStore((s) => s.disconnectNativeConnector);
  const selectNativeThread = useAppStore((s) => s.selectNativeThread);
  const sendNativeReply = useAppStore((s) => s.sendNativeReply);

  const [selectedProvider, setSelectedProvider] = useState<NativeConnectorId>('telegram');
  const [telegramMode, setTelegramMode] = useState<'bot' | 'mtproto'>('bot');

  // Credential form states
  const [tgBotToken, setTgBotToken] = useState('');
  const [tgApiId, setTgApiId] = useState('');
  const [tgApiHash, setTgApiHash] = useState('');
  const [tgPhone, setTgPhone] = useState('');
  const [tgOtpCode, setTgOtpCode] = useState('');
  const [tg2faPassword, setTg2faPassword] = useState('');

  const [slackToken, setSlackToken] = useState('');
  const [discordToken, setDiscordToken] = useState('');
  const [msClientId, setMsClientId] = useState('');
  const [msTenantId, setMsTenantId] = useState('');
  const [googleClientId, setGoogleClientId] = useState('');
  const [googleClientSecret, setGoogleClientSecret] = useState('');

  const [replyText, setReplyText] = useState('');
  const [isConnecting, setIsConnecting] = useState(false);
  const [isSending, setIsSending] = useState(false);

  const currentStatus = connectorStatuses.find((entry) => entry.connectorId === selectedProvider);
  const isProviderConnected = currentStatus?.state === 'connected';
  const anyConnected = connectorStatuses.some((entry) => entry.state === 'connected');

  const activeThread =
    nativeThreads.find(
      (thread) =>
        thread.chatId === activeNativeChatId &&
        (!activeNativeConnectorId || thread.connectorId === activeNativeConnectorId),
    ) ?? null;

  const findLinkedService = (connectorId: NativeConnectorId) => {
    const meta = getProviderMeta(connectorId);
    const status = connectorStatuses.find((s) => s.connectorId === connectorId);
    if (status?.linkedServiceId) {
      const byId = config.services.find((svc) => svc.id === status.linkedServiceId);
      if (byId) return byId;
    }
    return config.services.find((svc) => meta.recipeIds.includes(svc.recipeId)) ?? null;
  };

  const handleOpenWebView = (): void => {
    const targetProvider = activeThread?.connectorId ?? selectedProvider;
    const svc = findLinkedService(targetProvider);
    if (svc) {
      selectService(svc.id, false);
      closeDrawer();
      return;
    }
    openModal('serviceCatalog', null);
  };

  const handleConnect = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (isConnecting) {
      return;
    }
    const linkedServiceId = findLinkedService(selectedProvider)?.id ?? null;
    setIsConnecting(true);
    try {
      if (selectedProvider === 'telegram') {
        if (telegramMode === 'bot') {
          if (!tgBotToken.trim()) return;
          const res = await connectNativeConnector('telegram', {
            mode: 'bot',
            botToken: tgBotToken.trim(),
            linkedServiceId,
          });
          if (res.state === 'connected') setTgBotToken('');
        } else {
          const parsedApiId = Number.parseInt(tgApiId.trim(), 10);
          if (!parsedApiId || !tgApiHash.trim() || !tgPhone.trim()) return;
          await connectNativeConnector('telegram', {
            mode: 'mtproto',
            apiId: parsedApiId,
            apiHash: tgApiHash.trim(),
            phoneNumber: tgPhone.trim(),
            linkedServiceId,
          });
        }
      } else if (selectedProvider === 'slack') {
        if (!slackToken.trim()) return;
        const res = await connectNativeConnector('slack', {
          token: slackToken.trim(),
          linkedServiceId,
        });
        if (res.state === 'connected') setSlackToken('');
      } else if (selectedProvider === 'discord') {
        if (!discordToken.trim()) return;
        const res = await connectNativeConnector('discord', {
          botToken: discordToken.trim(),
          linkedServiceId,
        });
        if (res.state === 'connected') setDiscordToken('');
      } else if (selectedProvider === 'microsoft-graph') {
        await connectNativeConnector('microsoft-graph', {
          ...(msClientId.trim() ? { clientId: msClientId.trim() } : {}),
          ...(msTenantId.trim() ? { tenantId: msTenantId.trim() } : {}),
          linkedServiceId,
        });
      } else {
        await connectNativeConnector('google', {
          ...(googleClientId.trim() ? { clientId: googleClientId.trim() } : {}),
          ...(googleClientSecret.trim() ? { clientSecret: googleClientSecret.trim() } : {}),
          linkedServiceId,
        });
      }
    } finally {
      setIsConnecting(false);
    }
  };

  const handleSubmitAuthStep = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (isConnecting) return;
    setIsConnecting(true);
    try {
      if (currentStatus?.authStep === 'telegram-code') {
        if (!tgOtpCode.trim()) return;
        const res = await submitConnectorAuthStep('telegram', { code: tgOtpCode.trim() });
        if (res.state === 'connected' || res.authStep === 'telegram-password') {
          setTgOtpCode('');
        }
      } else if (currentStatus?.authStep === 'telegram-password') {
        if (!tg2faPassword) return;
        const res = await submitConnectorAuthStep('telegram', { password: tg2faPassword });
        if (res.state === 'connected') {
          setTg2faPassword('');
        }
      }
    } finally {
      setIsConnecting(false);
    }
  };

  const handleDisconnect = async (): Promise<void> => {
    setIsConnecting(true);
    try {
      await disconnectNativeConnector(selectedProvider);
    } finally {
      setIsConnecting(false);
    }
  };

  const handleSendReply = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!activeNativeChatId || !replyText.trim() || isSending) {
      return;
    }
    setIsSending(true);
    try {
      const ok = await sendNativeReply(
        activeNativeChatId,
        replyText,
        activeThread?.connectorId ?? activeNativeConnectorId ?? undefined,
      );
      if (ok) {
        setReplyText('');
      }
    } finally {
      setIsSending(false);
    }
  };

  const renderProviderBadgeText = (): string => {
    if (currentStatus?.state === 'connected') return tr('Đã kết nối');
    if (currentStatus?.state === 'connecting') return tr('Đang xác thực');
    return tr('Chưa kết nối');
  };

  const isTgOtpStep =
    selectedProvider === 'telegram' &&
    (currentStatus?.authStep === 'telegram-code' ||
      currentStatus?.authStep === 'telegram-password');

  return (
    <div
      className={embedded ? 'flex min-h-0 flex-1 flex-col' : 'flex h-full flex-col'}
      aria-label={tr('Hộp thư API hợp nhất')}
      data-testid="drawer-native-inbox"
    >
      {/* Provider Sub-header & Open WebView */}
      <div className="space-y-2 border-b border-slate-200 bg-slate-50/70 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/60">
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            {PROVIDERS.map((provider) => {
              const st = connectorStatuses.find((s) => s.connectorId === provider.id);
              const connected = st?.state === 'connected';
              const active = selectedProvider === provider.id;
              return (
                <button
                  key={provider.id}
                  type="button"
                  onClick={() => setSelectedProvider(provider.id)}
                  data-testid={`provider-tab-${provider.id}`}
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5
                    text-[10px] font-semibold transition ${
                      active
                        ? 'border-sky-500 bg-sky-500/15 text-sky-700 dark:text-sky-300'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      connected ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'
                    }`}
                  />
                  <span>{provider.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={handleOpenWebView}
            title={tr('Mở giao diện web đầy đủ')}
            data-testid="btn-native-open-webview"
            className="inline-flex shrink-0 items-center gap-1 rounded-md bg-sky-500/15 px-2 py-1
              text-[10px] font-semibold text-sky-700 hover:bg-sky-500/25 dark:text-sky-300"
          >
            <ExternalLink className="h-3 w-3" />
            <span>{tr('Mở WebView')}</span>
          </button>
        </div>

        {/* Status & Security Line */}
        <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400">
          <span className="flex items-center gap-1">
            <Lock className="h-3 w-3 shrink-0 text-emerald-500" />
            <span>{tr('Mã hóa cục bộ bằng Windows DPAPI / OS Keychain.')}</span>
          </span>
          <span
            data-testid="native-connector-status-badge"
            className={`shrink-0 rounded-full px-1.5 py-0.5 font-semibold ${
              isProviderConnected
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
            }`}
          >
            {renderProviderBadgeText()}
          </span>
        </div>

        {/* Connection Form / Connected Account Summary */}
        <div data-testid="connector-form-panel">
          {isProviderConnected && (
            <div className="flex items-center justify-between gap-2 rounded-lg bg-white p-2 dark:bg-slate-900">
              <div className="min-w-0">
                <p className="truncate font-semibold text-slate-800 dark:text-slate-100">
                  {currentStatus?.accountLabel ?? getProviderMeta(selectedProvider).label}
                </p>
                {currentStatus?.username && (
                  <p className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                    {currentStatus.username}
                  </p>
                )}
              </div>
              <button
                type="button"
                disabled={isConnecting}
                onClick={() => handleDisconnect()}
                data-testid={`btn-disconnect-${selectedProvider}`}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-rose-600/15
                  px-2.5 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-600/25
                  disabled:opacity-50 dark:text-rose-300"
              >
                <Unplug className="h-3 w-3" />
                <span>{tr('Ngắt kết nối')}</span>
              </button>
            </div>
          )}

          {!isProviderConnected && isTgOtpStep && (
            <form onSubmit={handleSubmitAuthStep} className="space-y-2">
              {currentStatus?.authStep === 'telegram-code' ? (
                <input
                  type="text"
                  value={tgOtpCode}
                  onChange={(event) => setTgOtpCode(event.target.value)}
                  placeholder={tr('Nhập mã OTP Telegram...')}
                  aria-label={tr('Mã OTP Telegram')}
                  data-testid="input-telegram-otp"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5
                    text-xs focus:border-sky-500 focus:outline-none dark:border-slate-700
                    dark:bg-slate-900"
                />
              ) : (
                <input
                  type="password"
                  value={tg2faPassword}
                  onChange={(event) => setTg2faPassword(event.target.value)}
                  placeholder={tr('Nhập mật khẩu xác thực 2 bước (2FA)...')}
                  aria-label={tr('Mật khẩu 2FA Telegram')}
                  data-testid="input-telegram-2fa"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5
                    text-xs focus:border-sky-500 focus:outline-none dark:border-slate-700
                    dark:bg-slate-900"
                />
              )}
              {currentStatus?.error && (
                <p className="text-[10px] text-rose-600 dark:text-rose-400">
                  {currentStatus.error}
                </p>
              )}
              <button
                type="submit"
                disabled={isConnecting}
                data-testid="btn-submit-telegram-auth-step"
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg
                  bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500"
              >
                <PlugZap className="h-3.5 w-3.5" />
                <span>{tr('Xác nhận đăng nhập')}</span>
              </button>
            </form>
          )}

          {!isProviderConnected && !isTgOtpStep && (
            <form
              onSubmit={handleConnect}
              className="space-y-2"
              data-testid="telegram-connector-form"
            >
              {selectedProvider === 'telegram' && (
                <>
                  <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-200/70 p-0.5 dark:bg-slate-900">
                    <button
                      type="button"
                      onClick={() => setTelegramMode('bot')}
                      data-testid="btn-tg-mode-bot"
                      className={`rounded-md py-1 text-[10px] font-semibold ${
                        telegramMode === 'bot'
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Bot Token
                    </button>
                    <button
                      type="button"
                      onClick={() => setTelegramMode('mtproto')}
                      data-testid="btn-tg-mode-mtproto"
                      className={`rounded-md py-1 text-[10px] font-semibold ${
                        telegramMode === 'mtproto'
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {tr('Tài khoản (MTProto)')}
                    </button>
                  </div>

                  {telegramMode === 'bot' ? (
                    <input
                      type="password"
                      value={tgBotToken}
                      onChange={(event) => setTgBotToken(event.target.value)}
                      placeholder="Telegram Bot Token (vd: 123456:ABC...)"
                      aria-label="Telegram Bot Token"
                      data-testid="input-telegram-token"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5
                        text-xs focus:border-sky-500 focus:outline-none dark:border-slate-700
                        dark:bg-slate-900"
                    />
                  ) : (
                    <div className="space-y-1.5">
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          type="number"
                          value={tgApiId}
                          onChange={(event) => setTgApiId(event.target.value)}
                          placeholder="API ID"
                          aria-label="Telegram API ID"
                          data-testid="input-telegram-api-id"
                          className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs
                            dark:border-slate-700 dark:bg-slate-900"
                        />
                        <input
                          type="password"
                          value={tgApiHash}
                          onChange={(event) => setTgApiHash(event.target.value)}
                          placeholder="API Hash"
                          aria-label="Telegram API Hash"
                          data-testid="input-telegram-api-hash"
                          className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs
                            dark:border-slate-700 dark:bg-slate-900"
                        />
                      </div>
                      <input
                        type="text"
                        value={tgPhone}
                        onChange={(event) => setTgPhone(event.target.value)}
                        placeholder={tr('Số điện thoại (+84...)')}
                        aria-label={tr('Số điện thoại Telegram')}
                        data-testid="input-telegram-phone"
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1
                          text-xs dark:border-slate-700 dark:bg-slate-900"
                      />
                    </div>
                  )}
                </>
              )}

              {selectedProvider === 'slack' && (
                <input
                  type="password"
                  value={slackToken}
                  onChange={(event) => setSlackToken(event.target.value)}
                  placeholder={tr('Slack Token (xoxb-... hoặc xoxp-...)')}
                  aria-label="Slack Token"
                  data-testid="input-slack-token"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5
                    text-xs focus:border-sky-500 focus:outline-none dark:border-slate-700
                    dark:bg-slate-900"
                />
              )}

              {selectedProvider === 'discord' && (
                <input
                  type="password"
                  value={discordToken}
                  onChange={(event) => setDiscordToken(event.target.value)}
                  placeholder="Discord Bot Token"
                  aria-label="Discord Bot Token"
                  data-testid="input-discord-token"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5
                    text-xs focus:border-sky-500 focus:outline-none dark:border-slate-700
                    dark:bg-slate-900"
                />
              )}

              {selectedProvider === 'microsoft-graph' && (
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    value={msClientId}
                    onChange={(event) => setMsClientId(event.target.value)}
                    placeholder={tr('Client ID (tùy chọn)')}
                    aria-label="Microsoft Client ID"
                    data-testid="input-ms-client-id"
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs
                      dark:border-slate-700 dark:bg-slate-900"
                  />
                  <input
                    type="text"
                    value={msTenantId}
                    onChange={(event) => setMsTenantId(event.target.value)}
                    placeholder={tr('Tenant ID (tùy chọn)')}
                    aria-label="Microsoft Tenant ID"
                    data-testid="input-ms-tenant-id"
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs
                      dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
              )}

              {selectedProvider === 'google' && (
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    value={googleClientId}
                    onChange={(event) => setGoogleClientId(event.target.value)}
                    placeholder={tr('Client ID (tùy chọn)')}
                    aria-label="Google Client ID"
                    data-testid="input-google-client-id"
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs
                      dark:border-slate-700 dark:bg-slate-900"
                  />
                  <input
                    type="password"
                    value={googleClientSecret}
                    onChange={(event) => setGoogleClientSecret(event.target.value)}
                    placeholder={tr('Client Secret (tùy chọn)')}
                    aria-label="Google Client Secret"
                    data-testid="input-google-client-secret"
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs
                      dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
              )}

              {currentStatus?.error && (
                <p className="text-[10px] text-rose-600 dark:text-rose-400">
                  {currentStatus.error}
                </p>
              )}

              <button
                type="submit"
                disabled={isConnecting}
                data-testid={`btn-connect-${selectedProvider}`}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg
                  bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white transition
                  hover:bg-sky-500 disabled:opacity-50"
              >
                <PlugZap className="h-3.5 w-3.5" />
                <span>
                  {selectedProvider === 'microsoft-graph' || selectedProvider === 'google'
                    ? `${tr('Đăng nhập OAuth')} ${getProviderMeta(selectedProvider).label}`
                    : `${tr('Kết nối')} ${getProviderMeta(selectedProvider).label}`}
                </span>
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Cross-Account Threads List */}
      <div className="max-h-44 space-y-1 overflow-y-auto border-b border-slate-200 p-2 dark:border-slate-800">
        <p className="px-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
          {`${tr('Hội thoại hợp nhất')} (${nativeThreads.length})`}
        </p>
        {nativeThreads.length === 0 ? (
          <p className="py-4 text-center text-[11px] text-slate-500 dark:text-slate-400">
            {anyConnected
              ? tr('Đang chờ tin nhắn mới từ các tài khoản đã kết nối...')
              : tr('Kết nối một tài khoản ở trên để xem hội thoại.')}
          </p>
        ) : (
          nativeThreads.map((thread) => {
            const isActive =
              thread.chatId === activeNativeChatId &&
              (!activeNativeConnectorId || thread.connectorId === activeNativeConnectorId);
            const meta = getProviderMeta(thread.connectorId);
            return (
              <button
                key={`${thread.connectorId}:${thread.chatId}`}
                type="button"
                onClick={() => selectNativeThread(thread.chatId, thread.connectorId)}
                data-testid={`native-thread-${thread.chatId}`}
                className={`flex w-full items-start justify-between rounded-xl border px-2.5 py-2
                  text-left text-xs transition ${
                    isActive
                      ? 'border-sky-500/60 bg-sky-500/10 dark:bg-sky-500/15'
                      : 'border-transparent hover:bg-slate-100 dark:hover:bg-slate-800/70'
                  }`}
              >
                <div className="flex min-w-0 flex-1 items-start gap-2">
                  <span
                    style={{ backgroundColor: meta.badgeColor }}
                    className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md
                      text-[9px] font-bold text-white"
                    title={meta.label}
                  >
                    {meta.shortCode}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-slate-800 dark:text-slate-100">
                      {thread.title}
                    </p>
                    <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {thread.lastMessagePreview}
                    </p>
                  </div>
                </div>
                <div className="ml-2 flex shrink-0 flex-col items-end gap-1">
                  <span className="text-[10px] text-slate-400">
                    {formatShortTime(thread.lastTimestamp)}
                  </span>
                  {thread.unreadCount > 0 && (
                    <span
                      className="rounded-full bg-sky-600 px-1.5 py-0.2 text-[9px] font-bold
                        text-white"
                    >
                      {thread.unreadCount}
                    </span>
                  )}
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* Active Thread Messages */}
      <div className="flex-1 space-y-2 overflow-y-auto p-2.5 text-xs">
        {!activeNativeChatId ? (
          <div className="py-8 text-center text-[11px] text-slate-500 dark:text-slate-400">
            {tr('Chọn một hội thoại để xem tin nhắn và trả lời nhanh.')}
          </div>
        ) : (
          <>
            {activeThread && (
              <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                {`${getProviderMeta(activeThread.connectorId).label} · ${activeThread.title}`}
              </p>
            )}
            {nativeMessages.length === 0 ? (
              <p className="py-6 text-center text-[11px] text-slate-500 dark:text-slate-400">
                {tr('Chưa có tin nhắn nào trong hội thoại này.')}
              </p>
            ) : (
              nativeMessages.map((msg) => (
                <div
                  key={msg.id}
                  data-testid={`native-msg-${msg.id}`}
                  className={`flex flex-col ${msg.outgoing ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-xl px-2.5 py-1.5 text-[11px] ${
                      msg.outgoing
                        ? 'bg-sky-600 text-white'
                        : 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-100'
                    }`}
                  >
                    {!msg.outgoing && (
                      <p className="mb-0.5 text-[10px] font-semibold text-sky-600 dark:text-sky-400">
                        {msg.senderName}
                      </p>
                    )}
                    <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                    <p
                      className={`mt-0.5 text-right text-[9px] ${
                        msg.outgoing ? 'text-sky-100' : 'text-slate-400'
                      }`}
                    >
                      {formatShortTime(msg.timestamp)}
                    </p>
                  </div>
                </div>
              ))
            )}
          </>
        )}
      </div>

      {/* Quick Reply Composer */}
      <form
        onSubmit={handleSendReply}
        className="flex items-center gap-1.5 border-t border-slate-200 p-2.5 dark:border-slate-800"
      >
        <input
          type="text"
          value={replyText}
          onChange={(event) => setReplyText(event.target.value)}
          disabled={!activeNativeChatId || !anyConnected}
          placeholder={
            activeNativeChatId
              ? tr('Nhập câu trả lời nhanh...')
              : tr('Chọn hội thoại để trả lời...')
          }
          aria-label={tr('Tin nhắn trả lời nhanh')}
          data-testid="input-native-reply"
          className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs
            focus:border-sky-500 focus:outline-none disabled:opacity-50 dark:border-slate-700
            dark:bg-slate-950"
        />
        <button
          type="submit"
          disabled={!activeNativeChatId || !anyConnected || !replyText.trim() || isSending}
          data-testid="btn-send-native-reply"
          className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-1.5 text-xs
            font-semibold text-white transition hover:bg-sky-500 disabled:opacity-50"
        >
          <Send className="h-3.5 w-3.5" />
          <span>{tr('Gửi')}</span>
        </button>
      </form>
    </div>
  );
}
