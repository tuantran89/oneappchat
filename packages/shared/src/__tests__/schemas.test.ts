import {
  AppConfigSchema,
  BUILT_IN_RECIPES,
  BackupPayloadSchema,
  IPC_CHANNELS,
  LanPairingPayloadSchema,
  LanUploadPayloadSchema,
  SERVICE_CATALOG,
  ServiceInstanceSchema,
  SharedShelfItemSchema,
  SnippetSchema,
  ViewportBoundsSchema,
  WorkspaceSchema,
  createDefaultConfig,
  detectBadgeCount,
  getRecipe,
  isPrivateLanHost,
  isSafeHttpUrl,
  parsePositiveInt,
  parseTitleBadgeCount,
  resolveEffectiveRecipe,
  resolveMobileDisplayMode,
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
  });
});
