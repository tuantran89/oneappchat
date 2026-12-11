import {
  AppConfigSchema,
  BUILT_IN_RECIPES,
  BackupPayloadSchema,
  BroadcastShelfResultSchema,
  DesktopLoginQrSnapshotSchema,
  IPC_CHANNELS,
  LanPairingPayloadSchema,
  LanUploadPayloadSchema,
  LocalSearchEntityTypeSchema,
  LocalSearchHitSchema,
  NATIVE_ANDROID_PACKAGES,
  NativeChatMessageSchema,
  NativeChatThreadSchema,
  NativeConnectorIdSchema,
  NativeConnectorStatusSchema,
  NotificationRecordSchema,
  OriginPermissionRecordSchema,
  ProxyConfigSchema,
  SERVICE_CATALOG,
  ServiceInstanceSchema,
  SessionProfileSchema,
  SharedShelfItemSchema,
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
    it('exposes all eight built-in recipes including Microsoft Teams in SERVICE_CATALOG', () => {
      expect(SERVICE_CATALOG).toHaveLength(8);
      const ids = SERVICE_CATALOG.map((recipe) => recipe.id);
      expect(ids).toEqual([
        'zalo',
        'telegram',
        'messenger',
        'whatsapp',
        'teams',
        'discord',
        'slack',
        'custom',
      ]);
      for (const recipe of SERVICE_CATALOG) {
        expect(isSafeHttpUrl(recipe.defaultUrl)).toBe(true);
        expect(recipe.stripElectronFromUA).toBe(true);
      }

      expect(
        resolveEffectiveRecipe({
          recipeId: 'custom',
          url: 'https://teams.cloud.microsoft/v2/',
        }),
      ).toBe(BUILT_IN_RECIPES.teams);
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
      expect(defaults.settings.autoCheckUpdates).toBe(false);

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
      expect(TileLayoutPresetSchema.safeParse('4-grid').success).toBe(false);

      const defaultCfg = createDefaultConfig();
      expect(defaultCfg.settings.internalUrlRoutingEnabled).toBe(true);
      expect(defaultCfg.settings.globalCaptureEnabled).toBe(false);
      expect(defaultCfg.settings.globalCaptureHotkey).toBe('CommandOrControl+Shift+A');
      expect(
        AppConfigSchema.safeParse({
          ...defaultCfg,
          profiles: [{ id: 'p1', name: 'Default' }],
          workspaces: [
            {
              ...defaultCfg.workspaces[0],
              tileLayout: 'main-right-2',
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
      expect(IPC_CHANNELS.CONNECTORS_STATUS).toBe('onechat:connectors:status');
      expect(IPC_CHANNELS.CONNECTORS_CONNECT_TELEGRAM).toBe('onechat:connectors:connect-telegram');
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
        }).success,
      ).toBe(true);

      expect(
        TelegramConnectorConfigInputSchema.safeParse({
          botToken: '123456:ABC',
          apiBaseUrl: 'https://api.telegram.org',
          linkedServiceId: 'svc-telegram-work',
        }).success,
      ).toBe(true);
      expect(
        TelegramConnectorConfigInputSchema.safeParse({
          apiBaseUrl: 'ftp://not-http.local',
        }).success,
      ).toBe(false);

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
  });
});
