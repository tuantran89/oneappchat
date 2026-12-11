import React, { useState } from 'react';
import { ExternalLink, Inbox, Lock, PlugZap, Send, Unplug, X } from 'lucide-react';
import { useAppStore } from '../stores/useAppStore';
import { formatShortTime } from '../lib/utils';

/**
 * 330px slide-over drawer hosting the Unified Native Inbox (Telegram Hybrid Connector)
 * with OS DPAPI encrypted token setup, thread & message stream, quick-reply composer,
 * and 1-click WebView fallback for full Telegram features.
 */
export function UnifiedInboxDrawer(): React.ReactElement {
  const config = useAppStore((s) => s.config);
  const connectorStatuses = useAppStore((s) => s.connectorStatuses);
  const nativeThreads = useAppStore((s) => s.nativeThreads);
  const activeNativeChatId = useAppStore((s) => s.activeNativeChatId);
  const nativeMessages = useAppStore((s) => s.nativeMessages);
  const closeDrawer = useAppStore((s) => s.closeDrawer);
  const selectService = useAppStore((s) => s.selectService);
  const openModal = useAppStore((s) => s.openModal);
  const connectTelegramNative = useAppStore((s) => s.connectTelegramNative);
  const disconnectNativeConnector = useAppStore((s) => s.disconnectNativeConnector);
  const selectNativeThread = useAppStore((s) => s.selectNativeThread);
  const sendNativeReply = useAppStore((s) => s.sendNativeReply);

  const [tokenInput, setTokenInput] = useState('');
  const [replyText, setReplyText] = useState('');
  const [isConnecting, setIsConnecting] = useState(false);
  const [isSending, setIsSending] = useState(false);

  const telegramStatus = connectorStatuses.find((entry) => entry.connectorId === 'telegram');
  const isConnected = telegramStatus?.state === 'connected';
  const telegramService = config.services.find((svc) => svc.recipeId === 'telegram') ?? null;
  const activeThread = nativeThreads.find((thread) => thread.chatId === activeNativeChatId) ?? null;

  const handleOpenWebView = (): void => {
    if (telegramService) {
      selectService(telegramService.id, false);
      closeDrawer();
      return;
    }
    openModal('serviceCatalog', null);
  };

  const handleConnect = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!tokenInput.trim() || isConnecting) {
      return;
    }
    setIsConnecting(true);
    try {
      const status = await connectTelegramNative({
        botToken: tokenInput.trim(),
        linkedServiceId: telegramService?.id ?? null,
      });
      if (status.state === 'connected') {
        setTokenInput('');
      }
    } finally {
      setIsConnecting(false);
    }
  };

  const handleDisconnect = async (): Promise<void> => {
    setIsConnecting(true);
    try {
      await disconnectNativeConnector('telegram');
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
      const ok = await sendNativeReply(activeNativeChatId, replyText);
      if (ok) {
        setReplyText('');
      }
    } finally {
      setIsSending(false);
    }
  };

  return (
    <aside
      className="flex w-[330px] shrink-0 flex-col border-l border-slate-200 bg-white
        dark:border-slate-800 dark:bg-slate-900"
      aria-label="Unified Native Inbox"
      data-testid="drawer-native-inbox"
    >
      {/* Header */}
      <div
        className="flex items-center justify-between border-b border-slate-200 px-3 py-2.5
          dark:border-slate-800"
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <Inbox className="h-4 w-4 shrink-0 text-sky-500" />
          <h2 className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
            Telegram Hybrid Inbox
          </h2>
          <span
            data-testid="native-connector-status-badge"
            className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
              isConnected
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
            }`}
          >
            {isConnected ? 'Connected' : 'Disconnected'}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleOpenWebView}
            title="Switch to full Telegram WebView"
            data-testid="btn-native-open-webview"
            className="inline-flex items-center gap-1 rounded-md bg-sky-500/15 px-2 py-1 text-[10px]
              font-semibold text-sky-700 hover:bg-sky-500/25 dark:text-sky-300"
          >
            <ExternalLink className="h-3 w-3" />
            <span>Open WebView</span>
          </button>
          <button
            type="button"
            onClick={closeDrawer}
            aria-label="Close Unified Native Inbox"
            className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Connection Setup Card */}
      <div
        className="border-b border-slate-200 bg-slate-50/70 p-2.5 text-xs dark:border-slate-800
          dark:bg-slate-950/60"
        data-testid="telegram-connector-form"
      >
        <div className="mb-2 flex items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400">
          <Lock className="h-3 w-3 shrink-0 text-emerald-500" />
          <span>Encrypted locally with Windows DPAPI / OS Keychain. Never saved in plaintext.</span>
        </div>

        {isConnected ? (
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate font-semibold text-slate-800 dark:text-slate-100">
                {telegramStatus?.accountLabel ?? 'Telegram Connected'}
              </p>
              {telegramStatus?.username && (
                <p className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                  {`@${telegramStatus.username}`}
                </p>
              )}
            </div>
            <button
              type="button"
              disabled={isConnecting}
              onClick={() => {
                handleDisconnect();
              }}
              data-testid="btn-disconnect-telegram"
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-rose-600/15 px-2.5
                py-1.5 text-[11px] font-medium text-rose-700 hover:bg-rose-600/25
                disabled:opacity-50 dark:text-rose-300"
            >
              <Unplug className="h-3.5 w-3.5" />
              <span>Disconnect</span>
            </button>
          </div>
        ) : (
          <form onSubmit={handleConnect} className="space-y-2">
            <input
              type="password"
              value={tokenInput}
              onChange={(event) => setTokenInput(event.target.value)}
              placeholder="Telegram Bot Token (e.g. 123456:ABC...)"
              aria-label="Telegram Bot Token"
              data-testid="input-telegram-token"
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs
                focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
            />
            {telegramStatus?.error && (
              <p className="text-[10px] text-rose-600 dark:text-rose-400">{telegramStatus.error}</p>
            )}
            <button
              type="submit"
              disabled={isConnecting || !tokenInput.trim()}
              data-testid="btn-connect-telegram"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg
                bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white transition
                hover:bg-sky-500 disabled:opacity-50"
            >
              <PlugZap className="h-3.5 w-3.5" />
              <span>Connect Telegram</span>
            </button>
          </form>
        )}
      </div>

      {/* Threads List */}
      <div className="max-h-44 space-y-1 overflow-y-auto border-b border-slate-200 p-2 dark:border-slate-800">
        <p className="px-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
          {`Conversations (${nativeThreads.length})`}
        </p>
        {nativeThreads.length === 0 ? (
          <p className="py-4 text-center text-[11px] text-slate-500 dark:text-slate-400">
            {isConnected
              ? 'Waiting for Telegram messages...'
              : 'Connect Telegram above to sync native threads.'}
          </p>
        ) : (
          nativeThreads.map((thread) => {
            const isActive = thread.chatId === activeNativeChatId;
            return (
              <button
                key={thread.chatId}
                type="button"
                onClick={() => selectNativeThread(thread.chatId)}
                data-testid={`native-thread-${thread.chatId}`}
                className={`flex w-full items-start justify-between rounded-xl border px-2.5 py-2
                  text-left text-xs transition ${
                    isActive
                      ? 'border-sky-500/60 bg-sky-500/10 dark:bg-sky-500/15'
                      : 'border-transparent hover:bg-slate-100 dark:hover:bg-slate-800/70'
                  }`}
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-slate-800 dark:text-slate-100">
                    {thread.title}
                  </p>
                  <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                    {thread.lastMessagePreview}
                  </p>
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
            Select a conversation to view messages and send quick replies.
          </div>
        ) : (
          <>
            {activeThread && (
              <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                {activeThread.title}
              </p>
            )}
            {nativeMessages.length === 0 ? (
              <p className="py-6 text-center text-[11px] text-slate-500 dark:text-slate-400">
                No messages yet in this thread.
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
          disabled={!activeNativeChatId || !isConnected}
          placeholder={activeNativeChatId ? 'Type a quick reply...' : 'Select a thread to reply...'}
          aria-label="Quick reply message"
          data-testid="input-native-reply"
          className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs
            focus:border-sky-500 focus:outline-none disabled:opacity-50 dark:border-slate-700
            dark:bg-slate-950"
        />
        <button
          type="submit"
          disabled={!activeNativeChatId || !isConnected || !replyText.trim() || isSending}
          data-testid="btn-send-native-reply"
          className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-1.5 text-xs
            font-semibold text-white transition hover:bg-sky-500 disabled:opacity-50"
        >
          <Send className="h-3.5 w-3.5" />
          <span>Send</span>
        </button>
      </form>
    </aside>
  );
}
