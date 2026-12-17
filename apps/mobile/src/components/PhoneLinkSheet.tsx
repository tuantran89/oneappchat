import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Columns2,
  ExternalLink,
  KeyRound,
  Link2,
  Phone,
  QrCode,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { resolveEffectiveRecipe, type RecipeId } from '@onechat/shared';
import { renderRichText, translateMessage, useMobileT } from '../lib/i18n';
import {
  getActiveMobileWorkspace,
  getMobileWorkspaceServices,
  useMobileStore,
} from '../stores/useMobileStore';

function supportsLiveQrPreview(recipeId: RecipeId): boolean {
  return (
    recipeId === 'telegram' ||
    recipeId === 'discord' ||
    recipeId === 'zalo' ||
    recipeId === 'whatsapp'
  );
}

/**
 * Touch bottom sheet explaining and executing Same-Phone Native App Account Linking
 * (live verified QR preview + 1-tap deep-link for Telegram/Discord, auto-cleaning
 * Gallery QR handoff for Zalo, in-sheet phone number -> 8-char code pairing for
 * WhatsApp, and honest 2FA / Authenticator guidance for Teams/Messenger/Slack).
 */
export function PhoneLinkSheet(): React.ReactElement {
  const config = useMobileStore((s) => s.config);
  const installedApps = useMobileStore((s) => s.installedApps);
  const authenticatedMap = useMobileStore((s) => s.authenticatedMap);
  const phoneLinkPreview = useMobileStore((s) => s.phoneLinkPreview);
  const phoneLinkBusy = useMobileStore((s) => s.phoneLinkBusy);
  const lastPhoneLinkOutcome = useMobileStore((s) => s.lastPhoneLinkOutcome);

  const closeSheet = useMobileStore((s) => s.closeSheet);
  const previewActiveServiceLoginQr = useMobileStore((s) => s.previewActiveServiceLoginQr);
  const submitWhatsAppPairingPhone = useMobileStore((s) => s.submitWhatsAppPairingPhone);
  const linkActiveServiceWithPhoneApp = useMobileStore((s) => s.linkActiveServiceWithPhoneApp);
  const switchActiveServiceLoginMethod = useMobileStore((s) => s.switchActiveServiceLoginMethod);
  const openNativePhoneApp = useMobileStore((s) => s.openNativePhoneApp);
  const language = useMobileStore((s) => s.language);
  const t = useMobileT();

  const [whatsappPhone, setWhatsappPhone] = useState('');

  const activeWs = getActiveMobileWorkspace(config);
  const wsServices = activeWs ? getMobileWorkspaceServices(config, activeWs.id) : [];
  const activeService =
    wsServices.find((svc) => svc.id === activeWs?.activeServiceId) ?? wsServices[0] ?? null;

  const effectiveRecipe = activeService ? resolveEffectiveRecipe(activeService) : null;
  const detectedApp = effectiveRecipe
    ? (installedApps.find((app) => app.recipeId === effectiveRecipe.id) ?? null)
    : null;
  const isInstalled = Boolean(detectedApp?.installed);
  const displayAppName = detectedApp?.appName ?? effectiveRecipe?.name ?? t('Native App');

  const activePreview =
    activeService && phoneLinkPreview?.serviceId === activeService.id ? phoneLinkPreview : null;
  const isAuthenticated = Boolean(
    activeService && (authenticatedMap[activeService.id] || activePreview?.authenticated),
  );

  const activeServiceId = activeService?.id ?? null;
  const recipeId = effectiveRecipe?.id ?? null;

  useEffect(() => {
    if (!activeServiceId || !recipeId || isAuthenticated) {
      return;
    }
    if (supportsLiveQrPreview(recipeId)) {
      previewActiveServiceLoginQr().catch(() => {});
    }
  }, [activeServiceId, recipeId, isAuthenticated, previewActiveServiceLoginQr]);

  const handleWhatsAppSubmit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    await submitWhatsAppPairingPhone(whatsappPhone);
  };

  const isTelegram = recipeId === 'telegram';
  const isInstantQrRecipe = isTelegram || recipeId === 'discord';
  const isZalo = recipeId === 'zalo';
  const isWhatsApp = recipeId === 'whatsapp';
  const isTeams = recipeId === 'teams';
  const isDirectLoginRecipe = !isInstantQrRecipe && !isZalo && !isWhatsApp;

  const instantPrimaryIdleLabel = isTelegram
    ? t('⚡ 1-Tap Confirm in Telegram App (QR Deep-Link)')
    : t('⚡ 1-Tap Link Account into OneChatApp');
  const instantPrimaryLabel = phoneLinkBusy
    ? t('Verifying QR & Linking...')
    : instantPrimaryIdleLabel;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('Link Phone Account')}
      data-testid="sheet-phone-link"
      className="fixed inset-0 z-50 flex flex-col justify-end bg-slate-950/60 backdrop-blur-xs"
    >
      <button
        type="button"
        aria-label={t('Close phone link sheet')}
        onClick={() => closeSheet()}
        className="flex-1 cursor-default bg-transparent"
      />

      <div
        className="safe-bottom relative max-h-[88vh] w-full overflow-hidden rounded-t-3xl border-t
          border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        {/* Header */}
        <div
          className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5
            dark:border-slate-800"
        >
          <div className="flex items-center gap-2">
            <Link2 className="h-4 w-4 text-emerald-500" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {t('Link Account into OneChatApp')}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {t('Sign into OneChatApp using the messenger already logged in on this phone.')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => closeSheet()}
            aria-label={t('Close phone link sheet')}
            data-testid="btn-close-phone-link"
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[74vh] space-y-3.5 overflow-y-auto p-4 text-xs">
          {!activeService || !effectiveRecipe ? (
            <div
              data-testid="phone-link-empty"
              className="rounded-2xl border border-dashed border-slate-300 p-5 text-center
                text-slate-500 dark:border-slate-700 dark:text-slate-400"
            >
              {t('Add or select a messaging service first to link it with an installed phone app.')}
            </div>
          ) : (
            <>
              {/* Active Service & Detection Status */}
              <div
                className="flex items-center justify-between gap-2 rounded-2xl border
                  border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl
                      text-xs font-bold text-white shadow-sm"
                    style={{ backgroundColor: effectiveRecipe.accentColor }}
                  >
                    {effectiveRecipe.shortCode}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-slate-900 dark:text-slate-100">
                      {activeService.name}
                    </p>
                    <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {detectedApp ? detectedApp.packageName : effectiveRecipe.name}
                    </p>
                  </div>
                </div>

                {isInstalled ? (
                  <span
                    data-testid="phone-link-installed-badge"
                    className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15
                      px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>{t('Installed on this phone ✓ ({app})', { app: displayAppName })}</span>
                  </span>
                ) : (
                  <span
                    data-testid="phone-link-not-installed-badge"
                    className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/15
                      px-2.5 py-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300"
                  >
                    <ShieldAlert className="h-3.5 w-3.5" />
                    <span>{t('App not detected on phone')}</span>
                  </span>
                )}
              </div>

              {/* Authenticated Banner */}
              {isAuthenticated ? (
                <div
                  data-testid="phone-link-authenticated-banner"
                  className="space-y-2.5 rounded-2xl border border-emerald-500/40 bg-emerald-500/15
                    p-4 text-center"
                >
                  <div
                    className="inline-flex items-center gap-1.5 text-sm font-bold
                      text-emerald-700 dark:text-emerald-300"
                  >
                    <ShieldCheck className="h-5 w-5" />
                    <span>{t('✓ Account Linked & Signed In Inside OneChatApp')}</span>
                  </div>
                  <p className="text-[11px] text-emerald-800/90 dark:text-emerald-200/90">
                    {t(
                      '{name} is already active inside OneChatApp. You can return to your chats right away.',
                      { name: activeService.name },
                    )}
                  </p>
                  <button
                    type="button"
                    onClick={() => closeSheet()}
                    data-testid="btn-phone-link-return-chat"
                    className="w-full rounded-xl bg-emerald-600 px-4 py-2.5 font-semibold text-white
                      shadow active:scale-95"
                  >
                    {t('Return to Chat')}
                  </button>
                </div>
              ) : (
                <>
                  {/* Telegram & Discord: Verified Live QR + 1-Tap Deep Link */}
                  {isInstantQrRecipe && (
                    <div
                      className="space-y-3 rounded-2xl border border-slate-200 p-3
                        dark:border-slate-800"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="font-semibold text-slate-900 dark:text-slate-100">
                            {t('{app} Live Login QR', { app: displayAppName })}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {activePreview?.decodedValidDeepLink
                              ? t('Ready for 1-Tap Link ✓')
                              : t('Waiting for login QR code inside WebView')}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={phoneLinkBusy || Boolean(activePreview?.loading)}
                          onClick={() => previewActiveServiceLoginQr()}
                          data-testid="btn-refresh-phone-qr"
                          className="inline-flex items-center gap-1 rounded-xl border
                            border-slate-300 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold
                            text-slate-700 active:scale-95 disabled:opacity-50 dark:border-slate-700
                            dark:bg-slate-800 dark:text-slate-200"
                        >
                          <RefreshCw
                            className={`h-3 w-3 ${activePreview?.loading ? 'animate-spin' : ''}`}
                          />
                          <span>{t('Refresh QR')}</span>
                        </button>
                      </div>

                      <div className="flex flex-col items-center gap-2 rounded-xl bg-slate-50 p-3 dark:bg-slate-950/60">
                        {activePreview?.qrImageDataUrl ? (
                          <img
                            src={activePreview.qrImageDataUrl}
                            alt={t('Live {app} login QR', { app: displayAppName })}
                            data-testid="phone-link-live-qr-preview"
                            className="h-32 w-32 rounded-xl border border-slate-200 bg-white p-1.5
                              object-contain shadow-sm dark:border-slate-700"
                          />
                        ) : (
                          <div
                            className="flex h-32 w-32 flex-col items-center justify-center gap-1.5
                              rounded-xl border border-dashed border-slate-300 text-center
                              text-[11px] text-slate-500 dark:border-slate-700 dark:text-slate-400"
                          >
                            <QrCode className="h-6 w-6 opacity-60" />
                            <span>
                              {activePreview?.loading
                                ? t('Capturing QR...')
                                : t('QR not ready yet')}
                            </span>
                          </div>
                        )}
                        <span
                          data-testid="phone-link-qr-status"
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                            activePreview?.decodedValidDeepLink
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          {activePreview?.decodedValidDeepLink
                            ? t('Ready for 1-Tap Link ✓')
                            : t('Tap Refresh QR once QR appears in chat')}
                        </span>
                      </div>

                      <button
                        type="button"
                        disabled={phoneLinkBusy}
                        onClick={() => linkActiveServiceWithPhoneApp('auto')}
                        data-testid="btn-phone-link-primary"
                        className="flex w-full items-center justify-center gap-2 rounded-2xl
                          bg-emerald-600 px-4 py-3 text-center font-semibold text-white shadow
                          active:scale-95 disabled:opacity-50"
                      >
                        <Sparkles className="h-4 w-4 shrink-0" />
                        <span>{instantPrimaryLabel}</span>
                      </button>

                      {isTelegram && (
                        <button
                          type="button"
                          disabled={phoneLinkBusy}
                          onClick={() => switchActiveServiceLoginMethod('phone')}
                          data-testid="btn-telegram-phone-code"
                          className="flex w-full items-center justify-center gap-2 rounded-xl border
                            border-blue-500/35 bg-blue-500/10 px-3 py-2.5 text-center font-semibold
                            text-blue-700 active:scale-95 disabled:opacity-50 dark:text-blue-300"
                        >
                          <Phone className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            {t(
                              '📲 Sign In by Phone Number (Get 5-Digit Code in Telegram Notification)',
                            )}
                          </span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* Zalo: Live QR Preview + 1-Tap Deep Link + Gallery Backup */}
                  {isZalo && (
                    <div
                      className="space-y-3 rounded-2xl border border-slate-200 p-3
                        dark:border-slate-800"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="font-semibold text-slate-900 dark:text-slate-100">
                            {t('Zalo Web Live Login QR')}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {activePreview?.decodedValidDeepLink
                              ? t('Ready for 1-Tap Link ✓ (Gallery backup included)')
                              : t('Opens Zalo directly & saves QR to Gallery as backup (2m).')}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={phoneLinkBusy || Boolean(activePreview?.loading)}
                          onClick={() => previewActiveServiceLoginQr()}
                          data-testid="btn-refresh-phone-qr"
                          className="inline-flex items-center gap-1 rounded-xl border
                            border-slate-300 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold
                            text-slate-700 active:scale-95 disabled:opacity-50 dark:border-slate-700
                            dark:bg-slate-800 dark:text-slate-200"
                        >
                          <RefreshCw
                            className={`h-3 w-3 ${activePreview?.loading ? 'animate-spin' : ''}`}
                          />
                          <span>{t('Refresh QR')}</span>
                        </button>
                      </div>

                      <div className="flex flex-col items-center gap-2 rounded-xl bg-slate-50 p-3 dark:bg-slate-950/60">
                        {activePreview?.qrImageDataUrl ? (
                          <img
                            src={activePreview.qrImageDataUrl}
                            alt={t('Live Zalo Web login QR')}
                            data-testid="phone-link-live-qr-preview"
                            className="h-36 w-36 rounded-xl border border-slate-200 bg-white p-1.5
                              object-contain shadow-sm dark:border-slate-700"
                          />
                        ) : (
                          <div
                            className="flex h-36 w-36 flex-col items-center justify-center gap-1.5
                              rounded-xl border border-dashed border-slate-300 text-center
                              text-[11px] text-slate-500 dark:border-slate-700 dark:text-slate-400"
                          >
                            <QrCode className="h-6 w-6 opacity-60" />
                            <span>
                              {activePreview?.loading
                                ? t('Capturing Zalo QR...')
                                : t('Waiting for QR')}
                            </span>
                          </div>
                        )}
                        <span
                          data-testid="phone-link-qr-status"
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                            activePreview?.decodedValidDeepLink
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'bg-blue-500/15 text-blue-700 dark:text-blue-300'
                          }`}
                        >
                          {activePreview?.decodedValidDeepLink
                            ? t('Ready for 1-Tap Link ✓')
                            : t('QR ready — Gallery scan backup enabled')}
                        </span>
                      </div>

                      <button
                        type="button"
                        disabled={phoneLinkBusy}
                        onClick={() => linkActiveServiceWithPhoneApp('auto')}
                        data-testid="btn-phone-link-primary"
                        className="flex w-full items-center justify-center gap-2 rounded-2xl
                          bg-emerald-600 px-4 py-3 text-center font-semibold text-white shadow
                          active:scale-95 disabled:opacity-50"
                      >
                        <Sparkles className="h-4 w-4 shrink-0" />
                        <span>
                          {phoneLinkBusy
                            ? t('Linking via Zalo...')
                            : t('📲 Open Zalo Confirm / Save QR #1 to Gallery')}
                        </span>
                      </button>

                      <div
                        data-testid="phone-link-zalo-tip"
                        className="space-y-1.5 rounded-xl border border-blue-500/25 bg-blue-500/10
                          px-3 py-2.5 text-[11px] leading-relaxed text-blue-900 dark:text-blue-200"
                      >
                        <p>
                          {t(
                            'OneChatApp sends the login QR directly to Zalo AND saves it as the #1 newest photo in Gallery (with a top notification reminder).',
                          )}
                        </p>
                        <p>
                          {renderRichText(
                            t(
                              'If Zalo opens its main screen instead of the confirm dialog: tap [QR icon] (top-right in Zalo) → **Chọn ảnh có sẵn** (pick 1st QR photo) → **Đăng nhập**, then tap the OneChatApp notification to return!',
                            ),
                          )}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => closeSheet()}
                        data-testid="btn-zalo-continue-in-app"
                        className="flex w-full items-center justify-center gap-1.5 rounded-xl border
                          border-slate-300 bg-slate-50 px-3 py-2.5 font-semibold text-slate-700
                          active:scale-95 dark:border-slate-700 dark:bg-slate-800
                          dark:text-slate-200"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                        <span>{t('Continue with Phone & Password Inside OneChatApp')}</span>
                      </button>

                      <button
                        type="button"
                        disabled={phoneLinkBusy}
                        onClick={() => linkActiveServiceWithPhoneApp('split-screen')}
                        data-testid="btn-phone-link-split"
                        className="flex w-full items-center justify-center gap-1.5 rounded-xl border
                          border-indigo-500/30 bg-indigo-500/10 px-3 py-2.5 font-semibold
                          text-indigo-700 active:scale-95 disabled:opacity-50 dark:text-indigo-300"
                      >
                        <Columns2 className="h-3.5 w-3.5" />
                        <span>{t('Save QR & Open Zalo in Split-Screen')}</span>
                      </button>
                    </div>
                  )}

                  {/* WhatsApp: 1-Tap QR Deep Link + In-Sheet Phone Number -> 8-Char Code */}
                  {isWhatsApp && (
                    <div className="space-y-3">
                      <div
                        className="space-y-3 rounded-2xl border border-slate-200 p-3
                          dark:border-slate-800"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <p className="font-semibold text-slate-900 dark:text-slate-100">
                              {t('WhatsApp Live Login QR')}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              {activePreview?.decodedValidDeepLink
                                ? t('Ready for 1-Tap Link ✓')
                                : t('Captures wa.me linked-devices deep link from WhatsApp Web.')}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={phoneLinkBusy || Boolean(activePreview?.loading)}
                            onClick={() => previewActiveServiceLoginQr()}
                            data-testid="btn-refresh-phone-qr"
                            className="inline-flex items-center gap-1 rounded-xl border
                              border-slate-300 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold
                              text-slate-700 active:scale-95 disabled:opacity-50
                              dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                          >
                            <RefreshCw
                              className={`h-3 w-3 ${activePreview?.loading ? 'animate-spin' : ''}`}
                            />
                            <span>{t('Refresh QR')}</span>
                          </button>
                        </div>

                        <div className="flex flex-col items-center gap-2 rounded-xl bg-slate-50 p-3 dark:bg-slate-950/60">
                          {activePreview?.qrImageDataUrl ? (
                            <img
                              src={activePreview.qrImageDataUrl}
                              alt={t('Live WhatsApp Web login QR')}
                              data-testid="phone-link-live-qr-preview"
                              className="h-32 w-32 rounded-xl border border-slate-200 bg-white p-1.5
                                object-contain shadow-sm dark:border-slate-700"
                            />
                          ) : (
                            <div
                              className="flex h-32 w-32 flex-col items-center justify-center gap-1.5
                                rounded-xl border border-dashed border-slate-300 text-center
                                text-[11px] text-slate-500 dark:border-slate-700
                                dark:text-slate-400"
                            >
                              <QrCode className="h-6 w-6 opacity-60" />
                              <span>
                                {activePreview?.loading
                                  ? t('Capturing QR...')
                                  : t('Waiting for QR')}
                              </span>
                            </div>
                          )}
                          <span
                            data-testid="phone-link-qr-status"
                            className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                              activePreview?.decodedValidDeepLink
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                            }`}
                          >
                            {activePreview?.decodedValidDeepLink
                              ? t('Ready for 1-Tap Link ✓')
                              : t('Tap Refresh QR or use 8-Char Phone Code below')}
                          </span>
                        </div>

                        <button
                          type="button"
                          disabled={phoneLinkBusy}
                          onClick={() => linkActiveServiceWithPhoneApp('auto')}
                          data-testid="btn-phone-link-primary"
                          className="flex w-full items-center justify-center gap-2 rounded-2xl
                            bg-emerald-600 px-4 py-3 text-center font-semibold text-white shadow
                            active:scale-95 disabled:opacity-50"
                        >
                          <Sparkles className="h-4 w-4 shrink-0" />
                          <span>
                            {phoneLinkBusy
                              ? t('Verifying QR & Linking...')
                              : t('⚡ 1-Tap Link via WhatsApp App')}
                          </span>
                        </button>
                      </div>

                      <div
                        className="space-y-3 rounded-2xl border border-slate-200 p-3
                          dark:border-slate-800"
                      >
                        <div>
                          <p className="font-semibold text-slate-900 dark:text-slate-100">
                            {t('Or Link with Phone Number (8-Char Code)')}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {t(
                              'Enter your WhatsApp number below to generate an 8-character code directly inside OneChatApp without needing a second camera.',
                            )}
                          </p>
                        </div>

                        <form
                          onSubmit={(event) => handleWhatsAppSubmit(event)}
                          className="space-y-2"
                        >
                          <label htmlFor="whatsapp-phone-input" className="block">
                            <span className="sr-only">
                              {t('WhatsApp phone number with country code')}
                            </span>
                            <div className="relative">
                              <Phone
                                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5
                                  -translate-y-1/2 text-slate-400"
                              />
                              <input
                                id="whatsapp-phone-input"
                                type="tel"
                                value={whatsappPhone}
                                onChange={(event) => setWhatsappPhone(event.target.value)}
                                placeholder="+84 912 345 678"
                                data-testid="input-whatsapp-phone"
                                className="w-full rounded-xl border border-slate-300 bg-slate-50
                                  py-2.5 pl-9 pr-3 text-xs text-slate-900 focus:border-emerald-500
                                  focus:outline-none dark:border-slate-700 dark:bg-slate-950
                                  dark:text-slate-100"
                              />
                            </div>
                          </label>

                          <button
                            type="submit"
                            disabled={phoneLinkBusy}
                            data-testid="btn-whatsapp-get-code"
                            className="flex w-full items-center justify-center gap-2 rounded-2xl
                              bg-slate-900 px-4 py-2.5 font-semibold text-white shadow
                              active:scale-95 disabled:opacity-50 dark:bg-emerald-700"
                          >
                            <KeyRound className="h-4 w-4 shrink-0" />
                            <span>
                              {phoneLinkBusy
                                ? t('Generating Code...')
                                : t('Generate 8-Char Link Code')}
                            </span>
                          </button>
                        </form>

                        {lastPhoneLinkOutcome?.pairingCode && (
                          <div
                            className="space-y-2.5 rounded-2xl border border-emerald-500/40
                              bg-emerald-500/10 p-3 text-center"
                          >
                            <p className="text-[11px] font-medium text-emerald-800 dark:text-emerald-200">
                              {t('Enter this code in WhatsApp → Linked Devices:')}
                            </p>
                            <div
                              data-testid="whatsapp-pairing-code"
                              className="inline-flex items-center gap-2 rounded-xl border
                                border-emerald-500/50 bg-white px-4 py-2 font-mono text-lg font-bold
                                tracking-[0.2em] text-slate-900 shadow-xs dark:bg-slate-950
                                dark:text-emerald-300"
                            >
                              <KeyRound className="h-4 w-4 text-emerald-500" />
                              <span>{lastPhoneLinkOutcome.pairingCode}</span>
                            </div>
                            <button
                              type="button"
                              disabled={phoneLinkBusy}
                              onClick={() => openNativePhoneApp('whatsapp', false)}
                              data-testid="btn-whatsapp-open-confirm"
                              className="flex w-full items-center justify-center gap-1.5 rounded-xl
                                bg-emerald-700 px-3 py-2.5 font-semibold text-white shadow
                                active:scale-95 disabled:opacity-50"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                              <span>{t('Open WhatsApp to Confirm Code')}</span>
                            </button>
                          </div>
                        )}

                        <button
                          type="button"
                          disabled={phoneLinkBusy}
                          onClick={() => linkActiveServiceWithPhoneApp('split-screen')}
                          data-testid="btn-phone-link-whatsapp-qr"
                          className="flex w-full items-center justify-center gap-2 rounded-xl border
                            border-emerald-500/30 bg-emerald-500/10 px-3 py-2 font-semibold
                            text-emerald-700 active:scale-95 disabled:opacity-50
                            dark:text-emerald-300"
                        >
                          <QrCode className="h-3.5 w-3.5" />
                          <span>{t('Capture QR & Split-Screen')}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Teams / Messenger / Slack / Custom: Direct In-App Sign-In + 2FA Helper */}
                  {isDirectLoginRecipe && (
                    <div
                      data-testid="phone-link-2fa-guide"
                      className="space-y-2.5 rounded-2xl border border-slate-200 p-3
                        dark:border-slate-800"
                    >
                      <div className="space-y-1.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                        <p>
                          {renderRichText(
                            t(
                              '**Step 1:** Close this sheet and enter your email/phone on the sign-in screen inside OneChatApp.',
                            ),
                          )}
                        </p>
                        <p>
                          {renderRichText(
                            t(
                              '**Step 2:** When prompted for 2FA / Authenticator approval, tap below (or tap your push notification) to approve, then return to OneChatApp.',
                            ),
                          )}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => closeSheet()}
                        data-testid="btn-phone-link-primary"
                        className="flex w-full items-center justify-center gap-2 rounded-2xl
                          bg-emerald-600 px-4 py-3 text-center font-semibold text-white shadow
                          active:scale-95"
                      >
                        <CheckCircle2 className="h-4 w-4 shrink-0" />
                        <span>{t('Continue Sign-In Inside OneChatApp')}</span>
                      </button>

                      <button
                        type="button"
                        disabled={phoneLinkBusy}
                        onClick={() => linkActiveServiceWithPhoneApp('auto')}
                        data-testid="btn-phone-link-approve-2fa"
                        className="flex w-full items-center justify-center gap-2 rounded-xl border
                          border-blue-500/30 bg-blue-500/10 px-3 py-2.5 font-semibold text-blue-700
                          active:scale-95 disabled:opacity-50 dark:text-blue-300"
                      >
                        <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          {isTeams
                            ? t('Open Microsoft Authenticator')
                            : t('Open Authenticator / Native App to Approve 2FA')}
                        </span>
                      </button>

                      {isTeams && (
                        <button
                          type="button"
                          disabled={phoneLinkBusy}
                          onClick={() => switchActiveServiceLoginMethod('teams-com')}
                          data-testid="btn-teams-fallback-domain"
                          className="flex w-full items-center justify-center gap-2 rounded-xl border
                            border-amber-500/35 bg-amber-500/10 px-3 py-2.5 text-center
                            font-semibold text-amber-800 active:scale-95 disabled:opacity-50
                            dark:text-amber-200"
                        >
                          <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                          <span>{t('🔄 Webpage Not Loading? Switch to teams.microsoft.com')}</span>
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}

              {/* Outcome Banner */}
              {lastPhoneLinkOutcome && (
                <div
                  data-testid="phone-link-outcome"
                  className={`space-y-2.5 rounded-2xl border p-3 ${
                    lastPhoneLinkOutcome.ok
                      ? 'border-emerald-500/30 bg-emerald-500/10'
                      : 'border-rose-500/30 bg-rose-500/10'
                  }`}
                >
                  <p
                    data-testid="phone-link-outcome-message"
                    className={`font-medium ${
                      lastPhoneLinkOutcome.ok
                        ? 'text-emerald-800 dark:text-emerald-200'
                        : 'text-rose-700 dark:text-rose-300'
                    }`}
                  >
                    {translateMessage(language, lastPhoneLinkOutcome.message)}
                  </p>

                  {lastPhoneLinkOutcome.qrImageDataUrl && (
                    <div className="flex justify-center pt-1">
                      <img
                        src={lastPhoneLinkOutcome.qrImageDataUrl}
                        alt={t('Captured login QR preview')}
                        data-testid="phone-link-qr-preview"
                        className="h-32 w-32 rounded-2xl border border-slate-200 bg-white p-2
                          object-contain shadow-sm dark:border-slate-700"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Other Actions (Clearly separated from Account Linking) */}
              <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  {t('Other Actions')}
                </p>
                <div className={isZalo ? 'grid grid-cols-1 gap-2' : 'grid grid-cols-2 gap-2'}>
                  {!isZalo && (
                    <button
                      type="button"
                      disabled={phoneLinkBusy}
                      onClick={() => linkActiveServiceWithPhoneApp('split-screen')}
                      data-testid="btn-phone-link-split"
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border
                        border-slate-300 bg-slate-50 px-3 py-2.5 font-semibold text-slate-700
                        active:scale-95 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800
                        dark:text-slate-200"
                    >
                      <Columns2 className="h-3.5 w-3.5 text-indigo-500" />
                      <span>{t('Open in Split-Screen')}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={phoneLinkBusy}
                    onClick={() => openNativePhoneApp(effectiveRecipe.id, false)}
                    data-testid="btn-open-native-app"
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border
                      border-slate-300 bg-slate-50 px-3 py-2.5 font-semibold text-slate-700
                      active:scale-95 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800
                      dark:text-slate-200"
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-blue-500" />
                    <span>{t('Open Installed Native App')}</span>
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
