import React, { useMemo, useState } from 'react';
import { Check, Columns2, Command, Paperclip, Sparkles } from 'lucide-react';
import { BUILT_IN_RECIPES, type RecipeId } from '@onechat/shared';
import { useTranslation, type TranslationKey } from '../lib/i18n';
import { useAppStore } from '../stores/useAppStore';

/** Popular apps offered on the first-run picker, in display order. */
export const ONBOARDING_RECIPES: RecipeId[] = [
  'zalo',
  'messenger',
  'telegram',
  'whatsapp',
  'zalo-oa',
  'instagram',
  'gmail',
  'outlook',
  'teams',
  'slack',
  'discord',
  'google-calendar',
];

type Step = 'language' | 'apps' | 'tips';

const STEPS: Step[] = ['language', 'apps', 'tips'];

const TIPS: Array<{ icon: React.ReactNode; title: TranslationKey; body: TranslationKey }> = [
  {
    icon: <Command className="h-4 w-4" />,
    title: 'Jump anywhere with Ctrl+K',
    body: 'Search apps, workspaces, snippets and files, or run a command.',
  },
  {
    icon: <Columns2 className="h-4 w-4" />,
    title: 'Chat side by side',
    body: 'Shift+click an app, middle-click it, or drag it onto the chat area to open two or three apps at once.',
  },
  {
    icon: <Paperclip className="h-4 w-4" />,
    title: 'Share files between chats',
    body: 'Right-click a photo to pin it to the Shared shelf, then drop it into any other chat.',
  },
];

/**
 * First-run welcome flow: pick the UI language, choose which apps to add, and learn three
 * key shortcuts. Shown once on a brand-new install (settings.onboardingCompleted === false).
 */
export function OnboardingModal(): React.ReactElement {
  const t = useTranslation();
  const config = useAppStore((s) => s.config);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const completeOnboarding = useAppStore((s) => s.completeOnboarding);
  const closeModal = useAppStore((s) => s.closeModal);
  const language = config.settings.language ?? 'en';
  const [step, setStep] = useState<Step>('language');
  const existing = useMemo(
    () =>
      new Set(
        config.services
          .filter((svc) => svc.workspaceId === config.activeWorkspaceId)
          .map((svc) => svc.recipeId),
      ),
    [config.services, config.activeWorkspaceId],
  );
  const [selected, setSelected] = useState<Set<RecipeId>>(() => new Set());
  const stepIndex = STEPS.indexOf(step);

  const finish = async (recipeIds: RecipeId[]): Promise<void> => {
    await completeOnboarding({ language, recipeIds });
    closeModal();
  };

  const toggle = (recipeId: RecipeId): void => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(recipeId)) {
        next.delete(recipeId);
      } else {
        next.add(recipeId);
      }
      return next;
    });
  };

  return (
    <div
      className="animate-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
      data-testid="onboarding-modal"
    >
      <div className="animate-modal-in w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-blue-500" aria-hidden="true" />
            <h2
              id="onboarding-title"
              className="text-sm font-semibold text-slate-900 dark:text-white"
            >
              {t('Welcome to OneChatApp')}
            </h2>
          </div>
          <div className="flex items-center gap-1" aria-hidden="true">
            {STEPS.map((item, index) => (
              <span
                key={item}
                className={`h-1.5 rounded-full transition-all ${
                  index === stepIndex ? 'w-5 bg-blue-500' : 'w-1.5 bg-slate-300 dark:bg-slate-700'
                }`}
              />
            ))}
          </div>
        </div>

        <div className="min-h-[220px] px-5 py-4">
          {step === 'language' && (
            <div className="animate-fade-in space-y-4" data-testid="onboarding-step-language">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {t('All your chats in one window. First, choose your language.')}
              </p>
              <div className="grid grid-cols-2 gap-3">
                {(
                  [
                    { id: 'vi', label: 'Tiếng Việt', code: 'VI', hint: 'Giao diện tiếng Việt' },
                    { id: 'en', label: 'English', code: 'EN', hint: 'English interface' },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    data-testid={`onboarding-language-${option.id}`}
                    onClick={() => updateSettings({ language: option.id })}
                    aria-pressed={language === option.id}
                    className={`flex items-center gap-3 rounded-xl border-2 px-4 py-3 text-left text-sm font-semibold transition ${
                      language === option.id
                        ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-200'
                        : 'border-slate-200 text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${
                        language === option.id
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {option.code}
                    </span>
                    <span>
                      <span className="block">{option.label}</span>
                      <span className="block text-[11px] font-normal text-slate-500 dark:text-slate-400">
                        {option.hint}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {step === 'apps' && (
            <div className="animate-fade-in space-y-3" data-testid="onboarding-step-apps">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {t('Which apps do you use? You can add more later.')}
              </p>
              <div className="grid grid-cols-3 gap-2">
                {ONBOARDING_RECIPES.map((recipeId) => {
                  const recipe = BUILT_IN_RECIPES[recipeId];
                  const already = existing.has(recipeId);
                  const checked = already || selected.has(recipeId);
                  return (
                    <button
                      key={recipeId}
                      type="button"
                      disabled={already}
                      onClick={() => toggle(recipeId)}
                      aria-pressed={checked}
                      data-testid={`onboarding-app-${recipeId}`}
                      title={already ? t('Already added') : recipe.name}
                      className={`relative flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-xs font-medium transition ${
                        checked
                          ? 'border-blue-500 bg-blue-50 text-slate-900 dark:bg-blue-500/10 dark:text-white'
                          : 'border-slate-200 text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:text-slate-200'
                      } ${already ? 'cursor-default opacity-70' : ''}`}
                    >
                      <span
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[10px] font-bold text-white"
                        style={{ backgroundColor: recipe.accentColor }}
                        aria-hidden="true"
                      >
                        {recipe.shortCode}
                      </span>
                      <span className="truncate">{recipe.name}</span>
                      {checked && (
                        <Check className="absolute right-1.5 top-1.5 h-3 w-3 text-blue-600 dark:text-blue-300" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 'tips' && (
            <div className="animate-fade-in space-y-3" data-testid="onboarding-step-tips">
              {TIPS.map((tip) => (
                <div
                  key={tip.title}
                  className="flex gap-3 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60"
                >
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white">
                    {tip.icon}
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">
                      {t(tip.title)}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{t(tip.body)}</p>
                  </div>
                </div>
              ))}
              <p className="text-[11px] text-slate-400">
                {t('Press F1 anytime to see every shortcut.')}
              </p>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3 dark:border-slate-800">
          <button
            type="button"
            data-testid="onboarding-skip"
            onClick={() => finish([])}
            className="text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100"
          >
            {t('Skip')}
          </button>
          <div className="flex gap-2">
            {stepIndex > 0 && (
              <button
                type="button"
                onClick={() => setStep(STEPS[stepIndex - 1])}
                className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                {t('Back')}
              </button>
            )}
            {step !== 'tips' ? (
              <button
                type="button"
                data-testid="onboarding-next"
                onClick={() => setStep(STEPS[stepIndex + 1])}
                className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-500"
              >
                {t('Next')}
              </button>
            ) : (
              <button
                type="button"
                data-testid="onboarding-finish"
                onClick={() => finish([...selected])}
                className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-500"
              >
                {t('Get started')}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
