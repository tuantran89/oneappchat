import '@testing-library/jest-dom';
import React from 'react';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { createDefaultConfig } from '@onechat/shared';
import { SettingsSheet } from '../components/MobileOverlays';
import {
  detectMobileLanguage,
  format,
  renderRichText,
  translate,
  translateMessage,
  useMobileT,
  vi,
  type MobileTranslationKey,
} from '../lib/i18n';
import { createMemoryMobileEngine, setMobileEngineForTests } from '../lib/mobileBridge';
import { useMobileStore } from '../stores/useMobileStore';

function mockNavigatorLanguages(language: string, languages: string[]): void {
  jest.spyOn(window.navigator, 'language', 'get').mockReturnValue(language);
  jest.spyOn(window.navigator, 'languages', 'get').mockReturnValue(languages);
}

describe('mobile i18n', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    window.localStorage.clear();
    setMobileEngineForTests(null);
    act(() => {
      useMobileStore.setState({ language: 'en' });
    });
  });

  describe('translate', () => {
    it('returns the English key for English', () => {
      expect(translate('en', 'Settings & Security')).toBe('Settings & Security');
      expect(translate(undefined, 'Lock Now')).toBe('Lock Now');
    });

    it('returns the Vietnamese translation for Vietnamese', () => {
      expect(translate('vi', 'Settings & Security')).toBe('Cài đặt & Bảo mật');
      expect(translate('vi', 'Shared Media Shelf')).toBe('Kệ tệp');
      expect(translate('vi', 'Workspaces')).toBe('Bàn làm việc');
    });

    it('falls back to the English key when a translation is missing', () => {
      const missing = 'Not in the dictionary {name}' as MobileTranslationKey;
      expect(translate('vi', missing)).toBe('Not in the dictionary {name}');
      expect(translate('vi', missing, { name: 'Zalo' })).toBe('Not in the dictionary Zalo');
    });

    it('formats {name}-style placeholders in both languages', () => {
      expect(translate('en', 'Added {name}', { name: 'Zalo #2' })).toBe('Added Zalo #2');
      expect(translate('vi', 'Added {name}', { name: 'Zalo #2' })).toBe('Đã thêm Zalo #2');
      expect(translate('vi', 'PC Shared Shelf ({count})', { count: 3 })).toBe('Kệ tệp trên PC (3)');
    });

    it('keeps translations non-empty and placeholder-compatible with their keys', () => {
      const placeholderPattern = /\{(\w+)\}/g;
      Object.entries(vi).forEach(([key, value]) => {
        expect(value.trim()).not.toBe('');
        const keyTokens = (key.match(placeholderPattern) ?? []).sort();
        const valueTokens = (value.match(placeholderPattern) ?? []).sort();
        expect(valueTokens).toEqual(keyTokens);
      });
    });
  });

  describe('format', () => {
    it('replaces known placeholders and keeps unknown ones', () => {
      expect(format('{a} + {b} = {c}', { a: 1, b: 2 })).toBe('1 + 2 = {c}');
      expect(format('No vars {x}')).toBe('No vars {x}');
    });
  });

  describe('translateMessage', () => {
    it('translates exact runtime messages and passes others through', () => {
      expect(translateMessage('vi', 'Snippet saved')).toBe('Đã lưu tin nhắn mẫu');
      expect(translateMessage('vi', 'Some backend error')).toBe('Some backend error');
      expect(translateMessage('en', 'Snippet saved')).toBe('Snippet saved');
    });
  });

  describe('renderRichText', () => {
    it('wraps **bold** segments in <strong>', () => {
      const { container } = render(
        React.createElement('p', null, renderRichText('Tap **Link** then **Done**.')),
      );
      expect(container.querySelectorAll('strong')).toHaveLength(2);
      expect(container).toHaveTextContent('Tap Link then Done.');
    });
  });

  describe('detectMobileLanguage', () => {
    it('detects Vietnamese from navigator.language', () => {
      mockNavigatorLanguages('vi-VN', ['vi-VN', 'en-US']);
      expect(detectMobileLanguage()).toBe('vi');
    });

    it('detects Vietnamese from navigator.languages', () => {
      mockNavigatorLanguages('en-US', ['vi']);
      expect(detectMobileLanguage()).toBe('vi');
    });

    it('defaults to English for other languages', () => {
      mockNavigatorLanguages('en-US', ['en-US', 'fr-FR']);
      expect(detectMobileLanguage()).toBe('en');
      mockNavigatorLanguages('fr-FR', []);
      expect(detectMobileLanguage()).toBe('en');
    });
  });

  describe('store language + useMobileT', () => {
    it('persists setLanguage and re-binds t()', () => {
      const { result } = renderHook(() => useMobileT());
      expect(result.current('Lock Now')).toBe('Lock Now');

      act(() => {
        useMobileStore.getState().setLanguage('vi');
      });

      expect(useMobileStore.getState().language).toBe('vi');
      expect(window.localStorage.getItem('onechat.mobile.language')).toBe('vi');
      expect(result.current('Lock Now')).toBe('Khóa ngay');
    });

    it('switches the Settings sheet UI between English and Vietnamese', () => {
      const initialConfig = createDefaultConfig();
      setMobileEngineForTests(createMemoryMobileEngine({ initialConfig }));
      act(() => {
        useMobileStore.setState({ config: initialConfig, activeSheet: 'settings', language: 'en' });
      });

      render(React.createElement(SettingsSheet));
      expect(screen.getByText('Settings & Security')).toBeInTheDocument();
      expect(screen.getByTestId('btn-language-en')).toHaveAttribute('aria-checked', 'true');

      fireEvent.click(screen.getByTestId('btn-language-vi'));

      expect(screen.getByText('Cài đặt & Bảo mật')).toBeInTheDocument();
      expect(screen.getByText('Ngôn ngữ')).toBeInTheDocument();
      expect(screen.getByTestId('btn-language-vi')).toHaveAttribute('aria-checked', 'true');

      fireEvent.click(screen.getByTestId('btn-language-en'));
      expect(screen.getByText('Settings & Security')).toBeInTheDocument();
    });
  });
});
