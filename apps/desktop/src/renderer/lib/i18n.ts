import { useCallback } from 'react';
import { useAppStore } from '../stores/useAppStore';
import { translate, type TranslationKey } from './translations';

export { type TranslationKey } from './translations';

export function useTranslation(): (key: TranslationKey) => string {
  const language = useAppStore((state) => state.config.settings.language);
  return useCallback((key: TranslationKey) => translate(language, key), [language]);
}
