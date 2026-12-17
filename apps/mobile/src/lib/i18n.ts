import { useCallback } from 'react';
import { useMobileStore } from '../stores/useMobileStore';
import {
  translate,
  type MobileTranslate,
  type MobileTranslationKey,
  type TranslationVars,
} from './i18nCore';

export {
  detectMobileLanguage,
  format,
  renderRichText,
  translate,
  translateMessage,
  vi,
  type MobileLanguage,
  type MobileTranslate,
  type MobileTranslationKey,
  type TranslationVars,
} from './i18nCore';

/**
 * React hook returning `t(key, vars?)` bound to the mobile store's current language.
 * Re-renders consumers when the language changes via `useMobileStore().setLanguage()`.
 */
export function useMobileT(): MobileTranslate {
  const language = useMobileStore((s) => s.language);
  return useCallback(
    (key: MobileTranslationKey, vars?: TranslationVars) => translate(language, key, vars),
    [language],
  );
}
