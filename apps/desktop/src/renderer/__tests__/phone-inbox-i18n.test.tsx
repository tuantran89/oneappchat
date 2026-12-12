import '@testing-library/jest-dom';
import { act, render, screen } from '@testing-library/react';
import { createDefaultConfig } from '@onechat/shared';
import { PhoneLinkModal } from '../components/PhoneLinkModal';
import { UnifiedInboxDrawer } from '../components/UnifiedInboxDrawer';
import { useAppStore } from '../stores/useAppStore';

test('phone link and unified inbox switch between English and Vietnamese', () => {
  const config = createDefaultConfig();
  config.settings.language = 'en';
  useAppStore.setState({ config, connectorStatuses: [], nativeThreads: [], nativeMessages: [] });
  render(
    <>
      <PhoneLinkModal />
      <UnifiedInboxDrawer />
    </>,
  );
  expect(screen.getByRole('dialog', { name: 'Link phone account' })).toBeInTheDocument();
  expect(screen.getByLabelText('Unified API inbox')).toBeInTheDocument();
  expect(screen.getByText('Not connected')).toBeInTheDocument();

  act(() =>
    useAppStore.setState({
      config: { ...config, settings: { ...config.settings, language: 'vi' } },
    }),
  );
  expect(screen.getByRole('dialog', { name: 'Liên kết tài khoản điện thoại' })).toBeInTheDocument();
  expect(screen.getByLabelText('Hộp thư API hợp nhất')).toBeInTheDocument();
  expect(screen.getByText('Chưa kết nối')).toBeInTheDocument();
});
