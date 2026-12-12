import { createDefaultConfig } from '@onechat/shared';
import { matchInternalServiceForUrl } from '../url-router';

describe('url-router matchInternalServiceForUrl', () => {
  it('routes Facebook conversations to Messenger while leaving Facebook and login links alone', () => {
    const config = createDefaultConfig();
    const inbox = 'https://www.facebook.com/messages';
    expect(matchInternalServiceForUrl(inbox, config)?.id).toBe('svc-messenger-personal');
    expect(matchInternalServiceForUrl(`${inbox}/t/123`, config)?.id).toBe('svc-messenger-personal');
    expect(matchInternalServiceForUrl(`${inbox}-other`, config)).toBeNull();
    expect(matchInternalServiceForUrl('https://www.facebook.com/login.php', config)).toBeNull();
    expect(matchInternalServiceForUrl('https://www.facebook.com/', config)).toBeNull();
    expect(matchInternalServiceForUrl('https://other.facebook.com/messages', config)).toBeNull();
  });

  it('returns null when internalUrlRoutingEnabled is false or URL is unsafe', () => {
    const config = createDefaultConfig();
    config.settings.internalUrlRoutingEnabled = false;
    expect(matchInternalServiceForUrl('https://chat.zalo.me/thread/1', config)).toBeNull();

    config.settings.internalUrlRoutingEnabled = true;
    const jsScheme = ['javascript', ':alert(1)'].join('');
    expect(matchInternalServiceForUrl(jsScheme, config)).toBeNull();
    expect(matchInternalServiceForUrl('file:///C:/test.txt', config)).toBeNull();
  });

  it('never intercepts SSO auth hosts, OAuth/SAML popups, or download/promo traps', () => {
    const config = createDefaultConfig();
    config.services.push({
      id: 'svc-slack-work',
      workspaceId: 'ws-work',
      recipeId: 'slack',
      name: 'Slack',
      url: 'https://app.slack.com/client',
      customCss: '',
      isMuted: false,
      audioMuted: false,
      zoomFactor: 1,
      hibernationMinutes: 30,
      order: 3,
      createdAt: new Date().toISOString(),
    });

    expect(
      matchInternalServiceForUrl(
        'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
        config,
      ),
    ).toBeNull();
    expect(
      matchInternalServiceForUrl('https://accounts.google.com/o/oauth2/auth', config),
    ).toBeNull();
    expect(
      matchInternalServiceForUrl(
        'https://teams.microsoft.com/oauth2/authorize?client_id=abc',
        config,
      ),
    ).toBeNull();
    expect(matchInternalServiceForUrl('https://slack.com/downloads/windows', config)).toBeNull();
    expect(matchInternalServiceForUrl('https://app.slack.com/download', config)).toBeNull();
    expect(matchInternalServiceForUrl('https://zalo.me/pc', config)).toBeNull();
    expect(matchInternalServiceForUrl('https://www.zalo.me/pc/download', config)).toBeNull();
  });

  it('matches built-in recipe services, skips sourceServiceId & disableInternalRouting, and prefers active workspace', () => {
    const config = createDefaultConfig();
    config.activeWorkspaceId = 'ws-work';
    config.services.push({
      id: 'svc-zalo-personal',
      workspaceId: 'ws-personal',
      recipeId: 'zalo',
      name: 'Zalo Personal',
      url: 'https://chat.zalo.me',
      customCss: '',
      isMuted: false,
      audioMuted: false,
      zoomFactor: 1,
      hibernationMinutes: 30,
      order: 1,
      createdAt: new Date().toISOString(),
    });

    // Prefers active workspace Zalo over personal Zalo
    const matchedActive = matchInternalServiceForUrl(
      'https://chat.zalo.me/c/999',
      config,
      'svc-telegram-work',
    );
    expect(matchedActive?.id).toBe('svc-zalo-work');

    // Switching active workspace prefers personal Zalo
    config.activeWorkspaceId = 'ws-personal';
    const matchedPersonal = matchInternalServiceForUrl(
      'https://chat.zalo.me/c/999',
      config,
      'svc-telegram-work',
    );
    expect(matchedPersonal?.id).toBe('svc-zalo-personal');

    // Skips sourceServiceId (self-routing) and falls back to the other Zalo instance
    const crossAccount = matchInternalServiceForUrl(
      'https://chat.zalo.me/c/999',
      config,
      'svc-zalo-personal',
    );
    expect(crossAccount?.id).toBe('svc-zalo-work');

    // Respects disableInternalRouting flag
    const workZalo = config.services.find((s) => s.id === 'svc-zalo-work');
    if (workZalo) {
      workZalo.disableInternalRouting = true;
    }
    expect(
      matchInternalServiceForUrl('https://chat.zalo.me/c/999', config, 'svc-zalo-personal'),
    ).toBeNull();

    // Matches recipe alias (teams.microsoft.com -> teams.cloud.microsoft service)
    const matchedTeams = matchInternalServiceForUrl(
      'https://teams.microsoft.com/l/meetup-join/19%3ameeting',
      config,
      'svc-zalo-work',
    );
    expect(matchedTeams?.id).toBe('svc-teams-work');
  });

  it('matches custom services by hostname and non-root path prefix with longest-prefix preference', () => {
    const config = createDefaultConfig();
    const now = new Date().toISOString();
    config.services.push(
      {
        id: 'svc-custom-root',
        workspaceId: 'ws-work',
        recipeId: 'custom',
        name: 'Intranet',
        url: 'https://corp.example.com/',
        customCss: '',
        isMuted: false,
        audioMuted: false,
        zoomFactor: 1,
        hibernationMinutes: 30,
        order: 10,
        createdAt: now,
      },
      {
        id: 'svc-custom-wiki',
        workspaceId: 'ws-work',
        recipeId: 'custom',
        name: 'Corp Wiki',
        url: 'https://corp.example.com/wiki',
        customCss: '',
        isMuted: false,
        audioMuted: false,
        zoomFactor: 1,
        hibernationMinutes: 30,
        order: 11,
        createdAt: now,
      },
      {
        id: 'svc-custom-jira',
        workspaceId: 'ws-personal',
        recipeId: 'custom',
        name: 'Jira',
        url: 'https://tracker.example.com/jira/',
        customCss: '',
        isMuted: false,
        audioMuted: false,
        zoomFactor: 1,
        hibernationMinutes: 30,
        order: 12,
        createdAt: now,
      },
    );

    // Longest matching prefix wins (/wiki over /)
    expect(matchInternalServiceForUrl('https://corp.example.com/wiki/onboarding', config)?.id).toBe(
      'svc-custom-wiki',
    );

    // Non-matching path falls back to root custom app
    expect(matchInternalServiceForUrl('https://corp.example.com/news', config)?.id).toBe(
      'svc-custom-root',
    );

    // Path prefix must match segment boundary (/jira-other does not match /jira)
    expect(
      matchInternalServiceForUrl('https://tracker.example.com/jira/browse/OC-1', config)?.id,
    ).toBe('svc-custom-jira');
    expect(
      matchInternalServiceForUrl('https://tracker.example.com/jira-other/1', config),
    ).toBeNull();
    expect(matchInternalServiceForUrl('https://unrelated.example.com/page', config)).toBeNull();
  });

  it('routes links across all 8 new productivity/messaging recipes while excluding SSO and downloads', () => {
    const config = createDefaultConfig();
    const now = new Date().toISOString();
    const base = {
      workspaceId: 'ws-work',
      customCss: '',
      isMuted: false,
      audioMuted: false,
      zoomFactor: 1,
      hibernationMinutes: 30,
      createdAt: now,
    };

    config.services.push(
      {
        ...base,
        id: 'svc-ig',
        recipeId: 'instagram',
        name: 'Instagram',
        url: 'https://www.instagram.com/direct/inbox/',
        order: 20,
      },
      {
        ...base,
        id: 'svc-zalo-oa',
        recipeId: 'zalo-oa',
        name: 'Zalo OA',
        url: 'https://oa.zalo.me/chatv2',
        order: 21,
      },
      {
        ...base,
        id: 'svc-gmail',
        recipeId: 'gmail',
        name: 'Gmail',
        url: 'https://mail.google.com',
        order: 22,
      },
      {
        ...base,
        id: 'svc-outlook',
        recipeId: 'outlook',
        name: 'Outlook',
        url: 'https://outlook.office.com/mail/',
        order: 23,
      },
      {
        ...base,
        id: 'svc-gcal',
        recipeId: 'google-calendar',
        name: 'Google Calendar',
        url: 'https://calendar.google.com',
        order: 24,
      },
      {
        ...base,
        id: 'svc-gmeet',
        recipeId: 'google-meet',
        name: 'Google Meet',
        url: 'https://meet.google.com',
        order: 25,
      },
      {
        ...base,
        id: 'svc-gdrive',
        recipeId: 'google-drive',
        name: 'Google Drive',
        url: 'https://drive.google.com',
        order: 26,
      },
      {
        ...base,
        id: 'svc-onedrive',
        recipeId: 'onedrive',
        name: 'OneDrive',
        url: 'https://onedrive.live.com',
        order: 27,
      },
    );

    expect(
      matchInternalServiceForUrl(
        'https://www.instagram.com/direct/t/12345/',
        config,
        'svc-zalo-work',
      )?.id,
    ).toBe('svc-ig');
    expect(
      matchInternalServiceForUrl('https://oa.zalo.me/manage/chat', config, 'svc-zalo-work')?.id,
    ).toBe('svc-zalo-oa');
    expect(
      matchInternalServiceForUrl(
        'https://mail.google.com/mail/u/0/#inbox/abc',
        config,
        'svc-zalo-work',
      )?.id,
    ).toBe('svc-gmail');
    expect(
      matchInternalServiceForUrl('https://outlook.live.com/mail/0/inbox', config, 'svc-zalo-work')
        ?.id,
    ).toBe('svc-outlook');
    expect(
      matchInternalServiceForUrl(
        'https://calendar.google.com/calendar/r/eventedit',
        config,
        'svc-zalo-work',
      )?.id,
    ).toBe('svc-gcal');
    expect(
      matchInternalServiceForUrl('https://meet.google.com/abc-defg-hij', config, 'svc-zalo-work')
        ?.id,
    ).toBe('svc-gmeet');
    expect(
      matchInternalServiceForUrl(
        'https://docs.google.com/document/d/123/edit',
        config,
        'svc-zalo-work',
      )?.id,
    ).toBe('svc-gdrive');
    expect(
      matchInternalServiceForUrl('https://onedrive.com/?id=folder', config, 'svc-zalo-work')?.id,
    ).toBe('svc-onedrive');

    // Never intercept SSO, OAuth popups, or downloads
    expect(
      matchInternalServiceForUrl('https://accounts.google.com/signin/oauth', config, 'svc-gmail'),
    ).toBeNull();
    expect(
      matchInternalServiceForUrl(
        'https://login.microsoftonline.com/common/oauth2',
        config,
        'svc-outlook',
      ),
    ).toBeNull();
    expect(
      matchInternalServiceForUrl('https://drive.google.com/oauth2/authorize?client_id=1', config),
    ).toBeNull();
    expect(
      matchInternalServiceForUrl('https://onedrive.live.com/downloads/client', config),
    ).toBeNull();
  });
});
