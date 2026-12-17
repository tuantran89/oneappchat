import {
  resolveLanguageFromLocales,
  ServiceInstanceSchema as ServiceInstanceSchemaForUx,
  AppConfigSchema,
  BUILT_IN_RECIPES,
  BackupPayloadSchema,
  BroadcastShelfResultSchema,
  ConnectorAuthStepInputSchema,
  DESKTOP_SHORTCUT_TABLE,
  DesktopLoginQrSnapshotSchema,
  DesktopPaneModeSchema,
  DiscordConnectorConfigInputSchema,
  GoogleConnectorConfigInputSchema,
  IPC_CHANNELS,
  LanPairingPayloadSchema,
  LanUploadPayloadSchema,
  LocalSearchEntityTypeSchema,
  LocalSearchHitSchema,
  MicrosoftGraphConnectorConfigInputSchema,
  NATIVE_ANDROID_PACKAGES,
  NativeChatMessageSchema,
  NativeChatThreadSchema,
  NativeConnectorIdSchema,
  NativeConnectorStatusSchema,
  NotificationRecordSchema,
  OriginPermissionRecordSchema,
  ProxyConfigSchema,
  RecipeCategoryIdSchema,
  SERVICE_CATALOG,
  SERVICE_CATALOG_GROUPS,
  ServiceInstanceSchema,
  SessionProfileSchema,
  SharedShelfItemSchema,
  SlackConnectorConfigInputSchema,
  SmartHibernationSettingsSchema,
  SnippetSchema,
  TelegramConnectorConfigInputSchema,
  TileLayoutPresetSchema,
  ViewportBoundsSchema,
  WorkspaceFocusOverrideSchema,
  WorkspaceScheduleSchema,
  WorkspaceSchema,
  createDefaultConfig,
  detectBadgeCount,
  focusServiceInWorkspace,
  getRecipe,
  isAllowedNativeAuthDeepLink,
  isPrivateLanHost,
  isSafeHttpUrl,
  isWorkspaceInQuietHours,
  parsePositiveInt,
  parseTitleBadgeCount,
  resolveEffectiveProxy,
  resolveEffectiveRecipe,
  resolveMobileDisplayMode,
  resolveServicePartition,
} from '../index';

describe('@onechat/shared contracts and schemas', () => {
  describe('isSafeHttpUrl', () => {
    it('accepts valid http and https URLs', () => {
      expect(isSafeHttpUrl('https://chat.zalo.me')).toBe(true);
      expect(isSafeHttpUrl('https://web.telegram.org/a/?foo=bar#hash')).toBe(true);
      expect(isSafeHttpUrl('http://localhost:3000/chat')).toBe(true);
      expect(isSafeHttpUrl('  https://discord.com/app  ')).toBe(true);
    });

    it('rejects unsafe schemes, empty strings, and malformed inputs', () => {
      const jsScheme = ['javascript', ':alert(1)'].join('');
      expect(isSafeHttpUrl(jsScheme)).toBe(false);
      expect(isSafeHttpUrl('file:///C:/Windows/System32/cmd.exe')).toBe(false);
      expect(isSafeHttpUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
      expect(isSafeHttpUrl('vbscript:msgbox(1)')).toBe(false);
      expect(isSafeHttpUrl('ftp://example.com/file')).toBe(false);
      expect(isSafeHttpUrl('')).toBe(false);
      expect(isSafeHttpUrl('   ')).toBe(false);
      expect(isSafeHttpUrl('not-a-url')).toBe(false);
      expect(isSafeHttpUrl(null as unknown as string)).toBe(false);
    });
  });

  describe('recipes and catalog', () => {
    it('exposes all 16 built-in recipes grouped into 6 categories in SERVICE_CATALOG_GROUPS', () => {
      expect(SERVICE_CATALOG_GROUPS.map((group) => [group.id, group.label])).toEqual([
        ['messaging', 'Nhắn tin'],
        ['email', 'Email'],
        ['calendar-meet', 'Lịch và họp'],
        ['files', 'File'],
        ['teamwork', 'Nhóm làm việc'],
        ['other', 'Khác'],
      ]);
      expect(SERVICE_CATALOG).toHaveLength(16);
      const ids = SERVICE_CATALOG.map((recipe) => recipe.id);
      expect(ids).toEqual([
        'zalo',
        'messenger',
        'telegram',
        'whatsapp',
        'instagram',
        'zalo-oa',
        'gmail',
        'outlook',
        'google-calendar',
        'google-meet',
        'teams',
        'google-drive',
        'onedrive',
        'slack',
        'discord',
        'custom',
      ]);
      expect(BUILT_IN_RECIPES.custom.name).toBe('Custom Web App');
      for (const recipe of SERVICE_CATALOG) {
        expect(isSafeHttpUrl(recipe.defaultUrl)).toBe(true);
        expect(recipe.stripElectronFromUA).toBe(true);
        expect(RecipeCategoryIdSchema.safeParse(recipe.category).success).toBe(true);
        expect(recipe.suggestedNames?.length).toBeGreaterThan(0);
      }

      expect(BUILT_IN_RECIPES.gmail.ssoProvider).toBe('google');
      expect(BUILT_IN_RECIPES['google-calendar'].ssoProvider).toBe('google');
      expect(BUILT_IN_RECIPES['google-meet'].ssoProvider).toBe('google');
      expect(BUILT_IN_RECIPES['google-drive'].ssoProvider).toBe('google');
      expect(BUILT_IN_RECIPES.outlook.ssoProvider).toBe('microsoft');
      expect(BUILT_IN_RECIPES.teams.ssoProvider).toBe('microsoft');
      expect(BUILT_IN_RECIPES.onedrive.ssoProvider).toBe('microsoft');

      expect(Object.keys(NATIVE_ANDROID_PACKAGES)).toHaveLength(15);
      expect(NATIVE_ANDROID_PACKAGES.instagram).toContain('com.instagram.android');
      expect(NATIVE_ANDROID_PACKAGES['zalo-oa']).toContain('com.zing.zalo');
      expect(NATIVE_ANDROID_PACKAGES.gmail).toContain('com.google.android.gm');
      expect(NATIVE_ANDROID_PACKAGES.outlook).toContain('com.microsoft.office.outlook');
      expect(NATIVE_ANDROID_PACKAGES['google-calendar']).toContain('com.google.android.calendar');
      expect(NATIVE_ANDROID_PACKAGES['google-meet']).toContain('com.google.android.apps.tachyon');
      expect(NATIVE_ANDROID_PACKAGES['google-drive']).toContain('com.google.android.apps.docs');
      expect(NATIVE_ANDROID_PACKAGES.onedrive).toContain('com.microsoft.skydrive');

      expect(
        resolveEffectiveRecipe({
          recipeId: 'custom',
          url: 'https://teams.cloud.microsoft/v2/',
        }),
      ).toBe(BUILT_IN_RECIPES.teams);
      expect(
        resolveEffectiveRecipe({ recipeId: 'custom', url: 'https://mail.google.com/mail/u/0/' }),
      ).toBe(BUILT_IN_RECIPES.gmail);
      expect(
        resolveEffectiveRecipe({ recipeId: 'custom', url: 'https://outlook.office.com/mail/' }),
      ).toBe(BUILT_IN_RECIPES.outlook);
      expect(
        resolveEffectiveRecipe({ recipeId: 'custom', url: 'https://calendar.google.com/calendar' }),
      ).toBe(BUILT_IN_RECIPES['google-calendar']);
      expect(
        resolveEffectiveRecipe({ recipeId: 'custom', url: 'https://meet.google.com/abc-defg-hij' }),
      ).toBe(BUILT_IN_RECIPES['google-meet']);
      expect(
        resolveEffectiveRecipe({ recipeId: 'custom', url: 'https://docs.google.com/document/d/1' }),
      ).toBe(BUILT_IN_RECIPES['google-drive']);
      expect(
        resolveEffectiveRecipe({ recipeId: 'custom', url: 'https://onedrive.live.com/?id=root' }),
      ).toBe(BUILT_IN_RECIPES.onedrive);
      expect(resolveEffectiveRecipe({ recipeId: 'custom', url: 'https://oa.zalo.me/chatv2' })).toBe(
        BUILT_IN_RECIPES['zalo-oa'],
      );
      expect(
        resolveEffectiveRecipe({
          recipeId: 'custom',
          url: 'https://www.instagram.com/direct/inbox/',
        }),
      ).toBe(BUILT_IN_RECIPES.instagram);
      expect(
        resolveMobileDisplayMode({
          recipeId: 'custom',
          url: 'https://teams.cloud.microsoft',
          mobileDisplayMode: 'auto',
        }),
      ).toBe('mobile-responsive');
    });

    it('resolves known recipes and safely falls back to custom for unknown or prototype keys', () => {
      expect(getRecipe('zalo')).toBe(BUILT_IN_RECIPES.zalo);
      expect(getRecipe('slack')).toBe(BUILT_IN_RECIPES.slack);
      expect(getRecipe('unknown-service')).toBe(BUILT_IN_RECIPES.custom);
      expect(getRecipe('toString')).toBe(BUILT_IN_RECIPES.custom);
      expect(getRecipe('__proto__')).toBe(BUILT_IN_RECIPES.custom);
    });
  });

  describe('IPC_CHANNELS', () => {
    it('contains unique channel names including service preload channels', () => {
      const values = Object.values(IPC_CHANNELS);
      expect(new Set(values).size).toBe(values.length);
      expect(IPC_CHANNELS.SERVICE_BADGE).toBe('service:badge');
      expect(IPC_CHANNELS.SERVICE_NOTIFICATION).toBe('service:notification');
    });
  });

  describe('createDefaultConfig and AppConfigSchema', () => {
    it('produces a valid fresh AppConfig on every invocation', () => {
      const first = createDefaultConfig();
      const second = createDefaultConfig();

      expect(first).not.toBe(second);
      expect(first.workspaces).not.toBe(second.workspaces);

      const parsed = AppConfigSchema.safeParse(first);
      expect(parsed.success).toBe(true);
      expect(first.version).toBe(1);
      expect(first.workspaces.length).toBeGreaterThanOrEqual(2);
      expect(first.services.length).toBeGreaterThanOrEqual(2);
      expect(first.settings.lanSyncEnabled).toBe(false);
    });

    it('accepts optional lanSyncEnabled boolean states for backwards compatibility', () => {
      const base = createDefaultConfig();
      const withoutLanFlag = {
        ...base,
        settings: { ...base.settings },
      };
      delete withoutLanFlag.settings.lanSyncEnabled;
      expect(AppConfigSchema.safeParse(withoutLanFlag).success).toBe(true);

      expect(
        AppConfigSchema.safeParse({
          ...base,
          settings: { ...base.settings, lanSyncEnabled: true },
        }).success,
      ).toBe(true);

      expect(
        AppConfigSchema.safeParse({
          ...base,
          settings: { ...base.settings, lanSyncEnabled: 'yes' },
        }).success,
      ).toBe(false);
    });

    it('rejects AppConfig with invalid version or empty workspaces', () => {
      const invalidVersion = { ...createDefaultConfig(), version: 2 };
      expect(AppConfigSchema.safeParse(invalidVersion).success).toBe(false);

      const emptyWorkspaces = { ...createDefaultConfig(), workspaces: [] };
      expect(AppConfigSchema.safeParse(emptyWorkspaces).success).toBe(false);
    });
  });

  describe('entity Zod schemas', () => {
    it('validates ServiceInstanceSchema and rejects unsafe URLs or bad zoom', () => {
      const valid = createDefaultConfig().services[0];
      expect(ServiceInstanceSchema.safeParse(valid).success).toBe(true);

      const jsScheme = ['javascript', ':alert(1)'].join('');
      expect(ServiceInstanceSchema.safeParse({ ...valid, url: jsScheme }).success).toBe(false);
      expect(ServiceInstanceSchema.safeParse({ ...valid, zoomFactor: 5 }).success).toBe(false);
      expect(ServiceInstanceSchema.safeParse({ ...valid, zoomFactor: 0.1 }).success).toBe(false);
      expect(ServiceInstanceSchema.safeParse({ ...valid, hibernationMinutes: -5 }).success).toBe(
        false,
      );
    });

    it('validates WorkspaceSchema splitRatio boundaries', () => {
      const valid = createDefaultConfig().workspaces[0];
      expect(WorkspaceSchema.safeParse(valid).success).toBe(true);
      expect(WorkspaceSchema.safeParse({ ...valid, splitRatio: 0.1 }).success).toBe(false);
      expect(WorkspaceSchema.safeParse({ ...valid, splitRatio: 0.9 }).success).toBe(false);
    });

    it('validates SnippetSchema', () => {
      expect(
        SnippetSchema.safeParse({
          id: 'snip-1',
          title: 'Greeting',
          content: 'Hello there!',
          order: 0,
        }).success,
      ).toBe(true);

      expect(
        SnippetSchema.safeParse({
          id: 'snip-1',
          title: '   ',
          content: 'Hello',
          order: 0,
        }).success,
      ).toBe(false);
    });

    it('validates SharedShelfItemSchema', () => {
      expect(
        SharedShelfItemSchema.safeParse({
          id: 'shelf-1',
          kind: 'photo',
          fileName: 'diagram.png',
          filePath: 'C:\\Users\\OS\\Pictures\\diagram.png',
          mimeType: 'image/png',
          sizeBytes: 1024,
          sourceServiceId: 'svc-zalo-work',
          sourceName: 'Zalo',
          thumbnailDataUrl: 'data:image/png;base64,AAAA',
          createdAt: '2026-01-01T00:00:00.000Z',
        }).success,
      ).toBe(true);

      expect(
        SharedShelfItemSchema.safeParse({
          id: 'shelf-2',
          kind: 'file',
          fileName: 'bad.pdf',
          filePath: 'C:\\bad.pdf',
          mimeType: 'application/pdf',
          sizeBytes: -10,
          sourceServiceId: null,
          sourceName: 'Local',
          createdAt: '2026-01-01T00:00:00.000Z',
        }).success,
      ).toBe(false);

      expect(
        SharedShelfItemSchema.safeParse({
          id: 'shelf-3',
          kind: 'photo',
          fileName: 'xss.png',
          filePath: 'C:\\xss.png',
          mimeType: 'image/png',
          sizeBytes: 10,
          sourceServiceId: null,
          sourceName: 'Local',
          thumbnailDataUrl: ['javascript', ':alert(1)'].join(''),
          createdAt: '2026-01-01T00:00:00.000Z',
        }).success,
      ).toBe(false);
    });

    it('validates ViewportBoundsSchema', () => {
      expect(
        ViewportBoundsSchema.safeParse({ x: 64, y: 40, width: 1200, height: 800 }).success,
      ).toBe(true);
      expect(ViewportBoundsSchema.safeParse({ x: 0, y: 0, width: -1, height: 100 }).success).toBe(
        false,
      );
      expect(
        ViewportBoundsSchema.safeParse({ x: Number.NaN, y: 0, width: 100, height: 100 }).success,
      ).toBe(false);
    });

    it('validates BackupPayloadSchema', () => {
      const payload = {
        format: 'onechat-backup' as const,
        version: 1 as const,
        exportedAt: new Date().toISOString(),
        config: createDefaultConfig(),
      };
      expect(BackupPayloadSchema.safeParse(payload).success).toBe(true);

      expect(BackupPayloadSchema.safeParse({ ...payload, format: 'other' }).success).toBe(false);
      expect(BackupPayloadSchema.safeParse({ ...payload, version: 99 }).success).toBe(false);
    });

    it('resolves mobile display modes and validates LAN pairing/upload schemas', () => {
      expect(resolveMobileDisplayMode({ recipeId: 'zalo', mobileDisplayMode: undefined })).toBe(
        'mobile-responsive',
      );
      expect(resolveMobileDisplayMode({ recipeId: 'telegram', mobileDisplayMode: 'auto' })).toBe(
        'mobile-responsive',
      );
      expect(resolveMobileDisplayMode({ recipeId: 'zalo', mobileDisplayMode: 'desktop-pan' })).toBe(
        'desktop-pan',
      );
      expect(
        resolveMobileDisplayMode({ recipeId: 'zalo', mobileDisplayMode: 'desktop-focus' }),
      ).toBe('desktop-focus');

      expect(isPrivateLanHost('192.168.1.25')).toBe(true);
      expect(isPrivateLanHost('10.0.0.8')).toBe(true);
      expect(isPrivateLanHost('172.20.5.4')).toBe(true);
      expect(isPrivateLanHost('100.88.12.3')).toBe(true);

      expect(NATIVE_ANDROID_PACKAGES.zalo).toContain('com.zing.zalo');
      expect(NATIVE_ANDROID_PACKAGES.telegram).toContain('org.telegram.messenger');
      expect(NATIVE_ANDROID_PACKAGES.telegram).toContain('org.telegram.plus');
      expect(NATIVE_ANDROID_PACKAGES.telegram).toContain('tw.nekomimi.nekogram');
      expect(isAllowedNativeAuthDeepLink('tg://login?token=abc123XYZ')).toBe(true);
      expect(isAllowedNativeAuthDeepLink('https://discord.com/ra/tok_123')).toBe(true);
      expect(isAllowedNativeAuthDeepLink('https://zaloapp.com/qr/login?code=1')).toBe(true);
      expect(
        isAllowedNativeAuthDeepLink('http://zaloapp.com/qr/l?tk=zaloqr:v2_sampleToken123'),
      ).toBe(true);
      expect(isAllowedNativeAuthDeepLink('http://zaloapp.com/other')).toBe(false);
      expect(isAllowedNativeAuthDeepLink('https://wa.me/settings/linked_devices#2@tok')).toBe(true);
      expect(isAllowedNativeAuthDeepLink('http://wa.me/settings/linked_devices#2@tok')).toBe(false);
      expect(isAllowedNativeAuthDeepLink('https://wa.me/15551234567')).toBe(false);
      expect(isAllowedNativeAuthDeepLink('https://id.zalo.me/account/loginqr?code=1')).toBe(true);
      expect(isAllowedNativeAuthDeepLink('https://id.zalo.me/qr/token123')).toBe(true);
      expect(isAllowedNativeAuthDeepLink('https://id.zalo.me/account/profile')).toBe(false);
      expect(isAllowedNativeAuthDeepLink('msauth://com.microsoft.teams/callback')).toBe(true);
      expect(isAllowedNativeAuthDeepLink(['javascript', ':alert(1)'].join(''))).toBe(false);
      expect(isAllowedNativeAuthDeepLink('file:///etc/passwd')).toBe(false);
      expect(isAllowedNativeAuthDeepLink('https://evil.example.com/ra/tok')).toBe(false);
      expect(isAllowedNativeAuthDeepLink('')).toBe(false);

      expect(
        DesktopLoginQrSnapshotSchema.safeParse({
          ok: true,
          serviceId: 'svc-telegram-work',
          recipeId: 'telegram',
          serviceName: 'Telegram',
          qrImageDataUrl: 'data:image/png;base64,AAAA',
          pageUrl: 'https://web.telegram.org/a/',
          capturedAt: new Date().toISOString(),
        }).success,
      ).toBe(true);
      expect(
        DesktopLoginQrSnapshotSchema.safeParse({
          ok: true,
          serviceId: 'svc-telegram-work',
          recipeId: 'telegram',
          serviceName: 'Telegram',
          qrImageDataUrl: ['javascript', ':alert(1)'].join(''),
          capturedAt: new Date().toISOString(),
        }).success,
      ).toBe(false);
      expect(isPrivateLanHost('127.0.0.1')).toBe(true);
      expect(isPrivateLanHost('8.8.8.8')).toBe(false);
      expect(isPrivateLanHost('999.1.1.1')).toBe(false);
      expect(isPrivateLanHost('example.com')).toBe(false);
      expect(isPrivateLanHost(null as unknown as string)).toBe(false);

      const validPair = {
        format: 'onechat-lan-pair' as const,
        version: 1 as const,
        host: '192.168.1.25',
        hosts: ['192.168.1.25', '100.88.12.3'],
        port: 49210,
        token: 'a'.repeat(48),
        certFingerprintSha256: 'b'.repeat(64),
        deviceName: 'Windows-PC',
        expiresAt: new Date().toISOString(),
      };
      expect(LanPairingPayloadSchema.safeParse(validPair).success).toBe(true);
      expect(LanPairingPayloadSchema.safeParse({ ...validPair, host: '8.8.8.8' }).success).toBe(
        false,
      );

      expect(
        LanUploadPayloadSchema.safeParse({
          fileName: 'photo.png',
          mimeType: 'image/png',
          dataBase64: 'AAAA',
          sourceName: 'Android',
        }).success,
      ).toBe(true);
      expect(
        LanUploadPayloadSchema.safeParse({
          fileName: '../secret.txt',
          mimeType: 'text/plain',
          dataBase64: 'AAAA',
        }).success,
      ).toBe(false);

      expect(parsePositiveInt('99+')).toBe(99);
      expect(parseTitleBadgeCount('(7) Zalo')).toBe(7);
      expect(detectBadgeCount('custom', {} as Document, '(4) Inbox')).toEqual({
        direct: 4,
        indirect: 0,
      });
    });

    it('validates SmartHibernation, NotificationRecord, OriginPermission, and recipe hibernation defaults', () => {
      expect(BUILT_IN_RECIPES.zalo.defaultHibernationMinutes).toBe(30);
      expect(BUILT_IN_RECIPES.whatsapp.defaultHibernationMinutes).toBe(30);

      const defaults = createDefaultConfig();
      expect(defaults.settings.smartHibernation).toEqual({
        enabled: true,
        defaultIdleMinutes: 30,
        exemptRecipeIds: [],
        exemptServiceIds: [],
        protectUnreadDirect: false,
      });
      expect(defaults.settings.autoCheckUpdates).toBe(true);
      expect(defaults.settings.onboardingCompleted).toBeUndefined();

      expect(
        SmartHibernationSettingsSchema.safeParse({
          enabled: true,
          defaultIdleMinutes: 15,
          exemptRecipeIds: ['zalo'],
          exemptServiceIds: ['svc-zalo-work'],
          protectUnreadDirect: true,
        }).success,
      ).toBe(true);
      expect(
        SmartHibernationSettingsSchema.safeParse({
          enabled: true,
          defaultIdleMinutes: 0,
          exemptRecipeIds: [],
          exemptServiceIds: [],
          protectUnreadDirect: false,
        }).success,
      ).toBe(false);

      expect(
        NotificationRecordSchema.safeParse({
          id: 'notif-1',
          serviceId: 'svc-zalo-work',
          workspaceId: 'ws-work',
          serviceName: 'Zalo',
          title: 'Alice',
          body: 'Hello',
          timestamp: '2026-06-01T10:00:00.000Z',
          read: false,
        }).success,
      ).toBe(true);
      expect(
        NotificationRecordSchema.safeParse({
          id: '',
          serviceId: 'svc-zalo-work',
          workspaceId: 'ws-work',
          serviceName: 'Zalo',
          title: '',
          body: 'Hello',
          timestamp: '',
          read: false,
        }).success,
      ).toBe(false);

      expect(
        OriginPermissionRecordSchema.safeParse({
          origin: 'https://chat.zalo.me',
          permission: 'media',
          decision: 'allow',
          updatedAt: '2026-06-01T10:00:00.000Z',
        }).success,
      ).toBe(true);
      expect(
        OriginPermissionRecordSchema.safeParse({
          origin: ['javascript', ':alert(1)'].join(''),
          permission: 'media',
          decision: 'allow',
          updatedAt: '2026-06-01T10:00:00.000Z',
        }).success,
      ).toBe(false);

      expect(IPC_CHANNELS.METRICS_GET).toBe('onechat:metrics:get');
      expect(IPC_CHANNELS.EVENT_METRICS_UPDATED).toBe('onechat:event:metrics-updated');
      expect(IPC_CHANNELS.PERMISSIONS_LIST).toBe('onechat:permissions:list');
      expect(IPC_CHANNELS.PERMISSIONS_REVOKE).toBe('onechat:permissions:revoke');
      expect(IPC_CHANNELS.PERMISSIONS_CLEAR).toBe('onechat:permissions:clear');
      expect(IPC_CHANNELS.UPDATER_STATUS).toBe('onechat:updater:status');
      expect(IPC_CHANNELS.UPDATER_CHECK).toBe('onechat:updater:check');
      expect(IPC_CHANNELS.UPDATER_DOWNLOAD).toBe('onechat:updater:download');
      expect(IPC_CHANNELS.UPDATER_INSTALL).toBe('onechat:updater:install');
      expect(IPC_CHANNELS.EVENT_UPDATER_STATUS).toBe('onechat:event:updater-status');
      expect(IPC_CHANNELS.PROXY_TEST).toBe('onechat:proxy:test');
      expect(IPC_CHANNELS.EVENT_INTERNAL_URL_ROUTED).toBe('onechat:event:internal-url-routed');
    });
  });

  describe('Phase 2A session profiles, proxy, work hours, and tiling contracts', () => {
    it('resolves service partitions backward-compatibly across private, workspace-shared, and custom-profile modes', () => {
      expect(
        resolveServicePartition({
          id: 'svc-zalo-work',
          workspaceId: 'ws-work',
        }),
      ).toBe('persist:service_svc-zalo-work');

      expect(
        resolveServicePartition({
          id: 'svc-zalo-work',
          workspaceId: 'ws-work',
          profileMode: 'private',
        }),
      ).toBe('persist:service_svc-zalo-work');

      expect(
        resolveServicePartition({
          id: 'svc-zalo-work',
          workspaceId: 'ws-work',
          profileMode: 'workspace-shared',
        }),
      ).toBe('persist:profile_ws_ws-work');

      expect(
        resolveServicePartition({
          id: 'svc-zalo-work',
          workspaceId: 'ws-work',
          profileMode: 'custom-profile',
          profileId: 'prof-agency-1',
        }),
      ).toBe('persist:profile_prof-agency-1');

      // Empty custom profileId safely falls back to private service partition
      expect(
        resolveServicePartition({
          id: 'svc-zalo-work',
          workspaceId: 'ws-work',
          profileMode: 'custom-profile',
          profileId: '   ',
        }),
      ).toBe('persist:service_svc-zalo-work');
    });

    it('resolves effective proxy from custom SessionProfile or service-level config', () => {
      const profileProxy = {
        mode: 'custom' as const,
        protocol: 'socks5' as const,
        host: '10.0.0.2',
        port: 1080,
      };
      const serviceProxy = {
        mode: 'custom' as const,
        protocol: 'http' as const,
        host: '127.0.0.1',
        port: 8080,
      };
      const profiles = [{ id: 'prof-1', name: 'EU VPN', proxy: profileProxy }];

      expect(
        resolveEffectiveProxy(
          { profileMode: 'custom-profile', profileId: 'prof-1', proxy: serviceProxy },
          profiles,
        ),
      ).toEqual(profileProxy);

      expect(
        resolveEffectiveProxy(
          { profileMode: 'custom-profile', profileId: 'missing', proxy: serviceProxy },
          profiles,
        ),
      ).toBeUndefined();

      expect(
        resolveEffectiveProxy({ profileMode: 'private', proxy: serviceProxy }, profiles),
      ).toEqual(serviceProxy);
    });

    it('evaluates workspace quiet hours for overrides, daytime spans, and overnight spans', () => {
      const daytimeSchedule = {
        enabled: true,
        days: [1, 2, 3, 4, 5], // Mon-Fri
        startTime: '08:30',
        endTime: '18:00',
        suppressNotifications: true,
        hideBadges: true,
      };

      // Overrides always win
      expect(
        isWorkspaceInQuietHours(
          { workSchedule: daytimeSchedule, focusOverride: 'force-active' },
          new Date(2026, 5, 7, 23, 0), // Sunday 23:00
        ),
      ).toBe(false);
      expect(
        isWorkspaceInQuietHours(
          { workSchedule: daytimeSchedule, focusOverride: 'force-quiet' },
          new Date(2026, 5, 1, 10, 0), // Monday 10:00
        ),
      ).toBe(true);

      // Disabled schedule -> never quiet
      expect(
        isWorkspaceInQuietHours(
          { workSchedule: { ...daytimeSchedule, enabled: false } },
          new Date(2026, 5, 7, 23, 0),
        ),
      ).toBe(false);

      // Daytime Mon-Fri 08:30-18:00
      expect(
        isWorkspaceInQuietHours({ workSchedule: daytimeSchedule }, new Date(2026, 5, 1, 8, 30)),
      ).toBe(false);
      expect(
        isWorkspaceInQuietHours({ workSchedule: daytimeSchedule }, new Date(2026, 5, 1, 17, 59)),
      ).toBe(false);
      expect(
        isWorkspaceInQuietHours({ workSchedule: daytimeSchedule }, new Date(2026, 5, 1, 18, 0)),
      ).toBe(true);
      expect(
        isWorkspaceInQuietHours({ workSchedule: daytimeSchedule }, new Date(2026, 5, 1, 8, 29)),
      ).toBe(true);
      // Saturday 12:00 -> quiet
      expect(
        isWorkspaceInQuietHours({ workSchedule: daytimeSchedule }, new Date(2026, 5, 6, 12, 0)),
      ).toBe(true);

      // Overnight Mon-Fri 22:00-06:00
      const overnightSchedule = {
        enabled: true,
        days: [1, 2, 3, 4, 5],
        startTime: '22:00',
        endTime: '06:00',
        suppressNotifications: true,
        hideBadges: true,
      };
      // Friday 23:00 -> active
      expect(
        isWorkspaceInQuietHours({ workSchedule: overnightSchedule }, new Date(2026, 5, 5, 23, 0)),
      ).toBe(false);
      // Saturday 03:00 -> still inside Friday's overnight shift -> active
      expect(
        isWorkspaceInQuietHours({ workSchedule: overnightSchedule }, new Date(2026, 5, 6, 3, 0)),
      ).toBe(false);
      // Saturday 07:00 -> outside -> quiet
      expect(
        isWorkspaceInQuietHours({ workSchedule: overnightSchedule }, new Date(2026, 5, 6, 7, 0)),
      ).toBe(true);
      // Monday 03:00 -> previous day is Sunday (not active) -> quiet
      expect(
        isWorkspaceInQuietHours({ workSchedule: overnightSchedule }, new Date(2026, 5, 1, 3, 0)),
      ).toBe(true);
    });

    it('validates ProxyConfig, SessionProfile, WorkspaceSchedule, TileLayoutPreset, and extended AppConfig', () => {
      expect(
        ProxyConfigSchema.safeParse({
          mode: 'custom',
          protocol: 'socks5',
          host: '127.0.0.1',
          port: 1080,
          username: 'u',
          password: 'p',
          bypassList: '<local>,*.internal',
        }).success,
      ).toBe(true);
      expect(
        ProxyConfigSchema.safeParse({
          mode: 'custom',
          protocol: 'http',
          host: 'evil.com;http=bad',
          port: 8080,
        }).success,
      ).toBe(false);
      expect(
        ProxyConfigSchema.safeParse({
          mode: 'custom',
          protocol: 'http',
          host: '127.0.0.1',
          port: 0,
        }).success,
      ).toBe(false);

      expect(
        SessionProfileSchema.safeParse({
          id: 'prof-1',
          name: 'Work Profile',
          color: '#3B82F6',
        }).success,
      ).toBe(true);

      expect(
        WorkspaceScheduleSchema.safeParse({
          enabled: true,
          days: [1, 2, 3, 4, 5],
          startTime: '09:00',
          endTime: '17:30',
          suppressNotifications: true,
          hideBadges: true,
        }).success,
      ).toBe(true);
      expect(
        WorkspaceScheduleSchema.safeParse({
          enabled: true,
          days: [7],
          startTime: '25:00',
          endTime: '17:30',
          suppressNotifications: true,
          hideBadges: true,
        }).success,
      ).toBe(false);

      expect(WorkspaceFocusOverrideSchema.safeParse('force-quiet').success).toBe(true);
      expect(TileLayoutPresetSchema.safeParse('main-left-2').success).toBe(true);
      expect(TileLayoutPresetSchema.safeParse('2-top-1-bottom').success).toBe(true);
      expect(TileLayoutPresetSchema.safeParse('4-grid').success).toBe(false);
      expect(DesktopPaneModeSchema.safeParse('compact').success).toBe(true);
      expect(DesktopPaneModeSchema.safeParse('invalid').success).toBe(false);
      expect(DESKTOP_SHORTCUT_TABLE.length).toBeGreaterThanOrEqual(15);
      expect(DESKTOP_SHORTCUT_TABLE.some((row) => row.keys === 'Ctrl+Shift+M')).toBe(true);
      expect(DESKTOP_SHORTCUT_TABLE.some((row) => row.keys === 'Ctrl+Shift+B')).toBe(true);

      const defaultCfg = createDefaultConfig();
      expect(defaultCfg.settings.internalUrlRoutingEnabled).toBe(true);
      expect(defaultCfg.settings.globalCaptureEnabled).toBe(false);
      expect(defaultCfg.settings.globalCaptureHotkey).toBe('CommandOrControl+Shift+A');
      expect(
        AppConfigSchema.safeParse({
          ...defaultCfg,
          settings: {
            ...defaultCfg.settings,
            sidebarCollapsed: true,
            splitHintDismissed: true,
          },
          services: [
            {
              ...defaultCfg.services[0],
              desktopPaneMode: 'compact',
            },
            ...defaultCfg.services.slice(1),
          ],
          profiles: [{ id: 'p1', name: 'Default' }],
          workspaces: [
            {
              ...defaultCfg.workspaces[0],
              tileLayout: '2-top-1-bottom',
              tertiaryServiceId: 'svc-teams-work',
              secondarySplitRatio: 0.45,
              focusOverride: 'auto',
            },
            defaultCfg.workspaces[1],
          ],
        }).success,
      ).toBe(true);
    });

    it('validates Phase 3 search, broadcast, and native connector schemas and IPC channels', () => {
      expect(IPC_CHANNELS.SEARCH_QUERY).toBe('onechat:search:query');
      expect(IPC_CHANNELS.SHELF_CAPTURE_CLIPBOARD).toBe('onechat:shelf:capture-clipboard');
      expect(IPC_CHANNELS.SHELF_BROADCAST).toBe('onechat:shelf:broadcast');
      expect(IPC_CHANNELS.EVENT_BROADCAST_MEDIA_PROMPT).toBe(
        'onechat:event:broadcast-media-prompt',
      );
      expect(IPC_CHANNELS.VIEWS_CAPTURE_PREVIEW).toBe('onechat:views:capture-preview');
      expect(IPC_CHANNELS.CONNECTORS_STATUS).toBe('onechat:connectors:status');
      expect(IPC_CHANNELS.CONNECTORS_CONNECT_TELEGRAM).toBe('onechat:connectors:connect-telegram');
      expect(IPC_CHANNELS.CONNECTORS_CONNECT).toBe('onechat:connectors:connect');
      expect(IPC_CHANNELS.CONNECTORS_AUTH_STEP).toBe('onechat:connectors:auth-step');
      expect(IPC_CHANNELS.CONNECTORS_DISCONNECT).toBe('onechat:connectors:disconnect');
      expect(IPC_CHANNELS.CONNECTORS_THREADS).toBe('onechat:connectors:threads');
      expect(IPC_CHANNELS.CONNECTORS_MESSAGES).toBe('onechat:connectors:messages');
      expect(IPC_CHANNELS.CONNECTORS_SEND_MESSAGE).toBe('onechat:connectors:send-message');
      expect(IPC_CHANNELS.EVENT_CONNECTOR_STATUS).toBe('onechat:event:connector-status');
      expect(IPC_CHANNELS.EVENT_CONNECTOR_MESSAGE).toBe('onechat:event:connector-message');

      expect(LocalSearchEntityTypeSchema.safeParse('message').success).toBe(true);
      expect(LocalSearchEntityTypeSchema.safeParse('unknown').success).toBe(false);

      expect(
        LocalSearchHitSchema.safeParse({
          entityType: 'notification',
          entityId: 'n-1',
          serviceId: 'svc-zalo-work',
          title: 'Báo cáo tiến độ',
          preview: 'Nội dung tóm tắt',
          sourceLabel: 'Zalo',
          timestamp: '2026-12-11T04:00:00.000Z',
          score: 1.42,
        }).success,
      ).toBe(true);

      expect(
        BroadcastShelfResultSchema.safeParse({
          ok: true,
          deliveredServiceIds: ['svc-1', 'svc-2'],
          failedServiceIds: [],
        }).success,
      ).toBe(true);

      expect(NativeConnectorIdSchema.safeParse('telegram').success).toBe(true);
      expect(NativeConnectorIdSchema.safeParse('slack').success).toBe(true);
      expect(NativeConnectorIdSchema.safeParse('discord').success).toBe(true);
      expect(NativeConnectorIdSchema.safeParse('microsoft-graph').success).toBe(true);
      expect(NativeConnectorIdSchema.safeParse('google').success).toBe(true);
      expect(NativeConnectorIdSchema.safeParse('zalo').success).toBe(false);

      expect(
        NativeConnectorStatusSchema.safeParse({
          connectorId: 'telegram',
          state: 'connected',
          accountLabel: 'OneChat Bot',
          username: '@onechat_bot',
          linkedServiceId: 'svc-telegram-work',
          lastSyncAt: '2026-12-11T04:00:00.000Z',
          error: null,
          authStep: 'telegram-code',
        }).success,
      ).toBe(true);

      expect(
        TelegramConnectorConfigInputSchema.safeParse({
          mode: 'mtproto',
          botToken: '123456:ABC',
          apiBaseUrl: 'https://api.telegram.org',
          linkedServiceId: 'svc-telegram-work',
          phoneNumber: '+84901234567',
          phoneCode: '12345',
          password: '2fa-password',
        }).success,
      ).toBe(true);
      expect(
        TelegramConnectorConfigInputSchema.safeParse({
          apiBaseUrl: 'ftp://not-http.local',
        }).success,
      ).toBe(false);

      expect(
        SlackConnectorConfigInputSchema.safeParse({
          token: 'xoxb-123',
          appToken: 'xapp-123',
          linkedServiceId: 'svc-slack-work',
        }).success,
      ).toBe(true);
      expect(SlackConnectorConfigInputSchema.safeParse({ token: '' }).success).toBe(false);

      expect(
        DiscordConnectorConfigInputSchema.safeParse({
          botToken: 'discord-token',
          channelIds: ['123456789'],
          linkedServiceId: null,
        }).success,
      ).toBe(true);
      expect(DiscordConnectorConfigInputSchema.safeParse({ botToken: '' }).success).toBe(false);

      expect(
        MicrosoftGraphConnectorConfigInputSchema.safeParse({
          clientId: 'ms-client-id',
          tenantId: 'common',
          linkedServiceId: 'svc-outlook',
        }).success,
      ).toBe(true);
      expect(
        GoogleConnectorConfigInputSchema.safeParse({
          clientId: 'google-client-id',
          clientSecret: 'google-secret',
          linkedServiceId: 'svc-gmail',
        }).success,
      ).toBe(true);
      expect(
        ConnectorAuthStepInputSchema.safeParse({
          code: '54321',
          password: 'secret',
        }).success,
      ).toBe(true);

      expect(
        NativeChatThreadSchema.safeParse({
          chatId: '-100123',
          connectorId: 'telegram',
          title: 'Engineering',
          unreadCount: 2,
          lastMessagePreview: 'Release ready',
          lastTimestamp: '2026-12-11T04:00:00.000Z',
        }).success,
      ).toBe(true);

      expect(
        NativeChatMessageSchema.safeParse({
          id: 'tg:-100123:99',
          connectorId: 'telegram',
          chatId: '-100123',
          chatTitle: 'Engineering',
          senderName: 'Alex',
          text: 'Release ready',
          timestamp: '2026-12-11T04:00:00.000Z',
          outgoing: false,
        }).success,
      ).toBe(true);
    });

    it('preserves split and 3-pane layouts in focusServiceInWorkspace', () => {
      const baseWs = createDefaultConfig().workspaces[0];
      const splitWs = {
        ...baseWs,
        activeServiceId: 'svc-teams',
        splitServiceId: 'svc-zalo',
        tertiaryServiceId: null,
        tileLayout: '2-col' as const,
      };

      // Clicking notification for primary pane preserves split sibling
      const focusPrimary = focusServiceInWorkspace(splitWs, 'svc-teams');
      expect(focusPrimary.workspace).toBe(splitWs);
      expect(focusPrimary.primaryId).toBe('svc-teams');
      expect(focusPrimary.secondaryId).toBe('svc-zalo');
      expect(focusPrimary.tertiaryId).toBeNull();

      // Clicking notification for secondary pane preserves split layout without duplicating IDs
      const focusSecondary = focusServiceInWorkspace(splitWs, 'svc-zalo');
      expect(focusSecondary.workspace).toBe(splitWs);
      expect(focusSecondary.primaryId).toBe('svc-teams');
      expect(focusSecondary.secondaryId).toBe('svc-zalo');

      // Clicking notification for a hidden 3rd service swaps primary while keeping split sibling
      const focusHidden = focusServiceInWorkspace(splitWs, 'svc-telegram');
      expect(focusHidden.workspace.activeServiceId).toBe('svc-telegram');
      expect(focusHidden.primaryId).toBe('svc-telegram');
      expect(focusHidden.secondaryId).toBe('svc-zalo');

      // 3-pane layout preserves tertiary pane as well
      const threePaneWs = {
        ...splitWs,
        tertiaryServiceId: 'svc-telegram',
        tileLayout: '2-top-1-bottom' as const,
      };
      const focusTertiary = focusServiceInWorkspace(threePaneWs, 'svc-telegram');
      expect(focusTertiary.workspace).toBe(threePaneWs);
      expect(focusTertiary.tertiaryId).toBe('svc-telegram');
    });
  });

  describe('UX defaults and locale resolution', () => {
    it('resolves Vietnamese from OS locales and falls back to English', () => {
      expect(resolveLanguageFromLocales(['vi-VN', 'en-US'])).toBe('vi');
      expect(resolveLanguageFromLocales(['', null, 'VI'])).toBe('vi');
      expect(resolveLanguageFromLocales(['en-US', 'vi-VN'])).toBe('en');
      expect(resolveLanguageFromLocales([])).toBe('en');
    });

    it('localizes first-run defaults in Vietnamese and enables UX helpers', () => {
      const vi = createDefaultConfig({ language: 'vi', firstRun: true });
      expect(vi.settings.language).toBe('vi');
      expect(vi.workspaces.map((ws) => ws.name)).toEqual(['Công việc', 'Cá nhân']);
      expect(vi.snippets[0].title).toBe('Quay lại ngay');
      expect(vi.settings.onboardingCompleted).toBe(false);
      expect(vi.settings.taskbarBadgeEnabled).toBe(true);
      expect(vi.settings.flashOnNewMessage).toBe(true);
      expect(vi.settings.autoReloadOnReconnect).toBe(true);
      expect(AppConfigSchema.safeParse(vi).success).toBe(true);
    });

    it('validates per-service accent color, icon data URL and notification sound', () => {
      const base = createDefaultConfig().services[0];
      expect(
        ServiceInstanceSchemaForUx.safeParse({
          ...base,
          accentColor: '#22c55e',
          iconDataUrl: 'data:image/png;base64,AAAA',
          notificationSound: 'chime',
        }).success,
      ).toBe(true);
      expect(ServiceInstanceSchemaForUx.safeParse({ ...base, accentColor: 'red' }).success).toBe(
        false,
      );
      expect(
        ServiceInstanceSchemaForUx.safeParse({ ...base, iconDataUrl: 'https://evil.test/x.png' })
          .success,
      ).toBe(false);
      expect(
        ServiceInstanceSchemaForUx.safeParse({ ...base, notificationSound: 'boom' }).success,
      ).toBe(false);
    });
  });
});
