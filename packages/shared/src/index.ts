import { z } from 'zod';
import { IPC_CHANNELS } from './channels';

export { IPC_CHANNELS };

/**
 * Supported built-in messaging recipe identifiers plus generic custom web apps.
 */
export type RecipeId =
  'zalo' | 'telegram' | 'messenger' | 'whatsapp' | 'discord' | 'slack' | 'custom';

/**
 * Static definition describing how a messaging web app is hosted and configured.
 */
export interface ServiceRecipe {
  id: RecipeId;
  name: string;
  shortCode: string;
  defaultUrl: string;
  accentColor: string;
  allowedAuthHosts: string[];
  stripElectronFromUA: boolean;
  defaultHibernationMinutes: number;
}

/**
 * User-configured instance of a messaging service inside a workspace.
 */
export interface ServiceInstance {
  id: string;
  workspaceId: string;
  recipeId: RecipeId;
  name: string;
  url: string;
  customCss: string;
  isMuted: boolean;
  audioMuted: boolean;
  zoomFactor: number;
  hibernationMinutes: number;
  order: number;
  createdAt: string;
}

/**
 * Logical grouping of messaging services with independent split-view state.
 */
export interface Workspace {
  id: string;
  name: string;
  icon: string;
  isMuted: boolean;
  order: number;
  activeServiceId: string | null;
  splitServiceId: string | null;
  splitRatio: number;
}

/**
 * Unread indicator counts reported by a service instance.
 */
export interface BadgeCount {
  direct: number;
  indirect: number;
}

/**
 * Persisted notification record captured from a service instance.
 */
export interface NotificationRecord {
  id: string;
  serviceId: string;
  workspaceId: string;
  serviceName: string;
  title: string;
  body: string;
  timestamp: string;
  read: boolean;
}

/**
 * File or image stored on the cross-service Shared Media Shelf.
 */
export interface SharedShelfItem {
  id: string;
  kind: 'photo' | 'file';
  fileName: string;
  filePath: string;
  mimeType: string;
  sizeBytes: number;
  sourceServiceId: string | null;
  sourceName: string;
  thumbnailDataUrl?: string;
  createdAt: string;
}

/**
 * Reusable quick-reply text snippet.
 */
export interface Snippet {
  id: string;
  title: string;
  content: string;
  order: number;
}

/**
 * Download progress and history entry tracked across all service partitions.
 */
export interface DownloadRecord {
  id: string;
  serviceId: string | null;
  fileName: string;
  filePath: string;
  receivedBytes: number;
  totalBytes: number;
  state: 'progressing' | 'completed' | 'cancelled' | 'interrupted';
  updatedAt: string;
}

/**
 * Global application settings persisted inside AppConfig.
 */
export interface AppSettings {
  theme: 'system' | 'light' | 'dark';
  globalDnd: boolean;
  dndUntil: string | null;
  minimizeToTray: boolean;
  launchOnStartup: boolean;
  spellcheckEnabled: boolean;
  autoSubfolderDownloads: boolean;
  appLockEnabled: boolean;
  lockHash?: string;
  lockSalt?: string;
  autoLockMinutes: number;
}

/**
 * Root persisted configuration schema for OneChatApp.
 */
export interface AppConfig {
  version: 1;
  activeWorkspaceId: string;
  workspaces: Workspace[];
  services: ServiceInstance[];
  snippets: Snippet[];
  settings: AppSettings;
}

/**
 * Screen rectangle in DIP coordinates used to position a WebContentsView.
 */
export interface ViewportBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Exported backup file envelope validated on import.
 */
export interface BackupPayload {
  format: 'onechat-backup';
  version: 1;
  exportedAt: string;
  config: AppConfig;
}

/**
 * Live audio playback and mute state reported for a service WebContents.
 */
export interface ServiceMediaState {
  isAudible: boolean;
  isMuted: boolean;
}

/**
 * Keyboard shortcut commands dispatched from the main process to the shell renderer.
 */
export type ShortcutCommand =
  | 'quick-switcher'
  | 'find-in-page'
  | 'toggle-shelf'
  | 'toggle-notifications'
  | 'toggle-snippets'
  | 'toggle-split-view'
  | 'toggle-dnd'
  | 'reload-service'
  | 'lock-app'
  | 'open-settings'
  | 'next-service'
  | 'prev-service';

/**
 * Map of service IDs to unread badge counts.
 */
export type BadgeMap = Record<string, BadgeCount>;

/**
 * Map of service IDs to hibernation flags (`true` means hibernated).
 */
export type HibernationMap = Record<string, boolean>;

/**
 * Map of service IDs to current media state.
 */
export type MediaStateMap = Record<string, ServiceMediaState>;

/**
 * Options passed to Electron's in-page search API.
 */
export interface FindInPageOptions {
  forward?: boolean;
  findNext?: boolean;
  matchCase?: boolean;
}

/**
 * Result returned after running an in-page find operation.
 */
export interface FindInPageResult {
  activeMatchOrdinal: number;
  matches: number;
}

/**
 * Payload sent from the service preload script to report unread badge counts.
 */
export interface ServiceBadgePayload {
  serviceId: string;
  direct: number;
  indirect: number;
}

/**
 * Payload sent from the service preload script when a web Notification fires.
 */
export interface ServiceNotificationPayload {
  serviceId: string;
  title: string;
  body: string;
  tag?: string;
}

/**
 * Standard result object for mutating IPC calls that may fail gracefully.
 */
export interface ActionResult {
  ok: boolean;
  error?: string;
}

/**
 * Result object for backup export operations.
 */
export interface ExportBackupResult extends ActionResult {
  filePath?: string;
  cancelled?: boolean;
}

/**
 * Result object for backup import operations.
 */
export interface ImportBackupResult extends ActionResult {
  config?: AppConfig;
  cancelled?: boolean;
}

/**
 * Cleanup callback returned by event subscription APIs.
 */
export type Unsubscribe = () => void;

/**
 * Typed preload bridge exposed to the shell renderer at `window.onechat`.
 */
export interface OneChatApi {
  config: {
    get: () => Promise<AppConfig>;
    save: (config: AppConfig) => Promise<AppConfig>;
    exportBackup: () => Promise<ExportBackupResult>;
    importBackup: () => Promise<ImportBackupResult>;
  };
  views: {
    setBounds: (primary: ViewportBounds | null, secondary?: ViewportBounds | null) => Promise<void>;
    setOverlayActive: (active: boolean) => Promise<void>;
    activate: (
      primaryServiceId: string | null,
      secondaryServiceId?: string | null,
    ) => Promise<void>;
    reload: (serviceId: string, hard?: boolean) => Promise<void>;
    resetSession: (serviceId: string) => Promise<void>;
    hibernate: (serviceId: string) => Promise<void>;
    wake: (serviceId: string) => Promise<void>;
    setZoom: (serviceId: string, zoomFactor: number) => Promise<void>;
    setAudioMuted: (serviceId: string, muted: boolean) => Promise<void>;
    setCustomCss: (serviceId: string, css: string) => Promise<void>;
    findInPage: (
      serviceId: string,
      query: string,
      options?: FindInPageOptions,
    ) => Promise<FindInPageResult>;
    stopFindInPage: (serviceId: string) => Promise<void>;
    insertText: (serviceId: string, text: string) => Promise<boolean>;
  };
  shelf: {
    list: () => Promise<SharedShelfItem[]>;
    addLocalFiles: (filePaths?: string[]) => Promise<SharedShelfItem[]>;
    copyToClipboard: (itemId: string) => Promise<ActionResult>;
    pasteToService: (itemId: string, serviceId: string) => Promise<ActionResult>;
    removeItem: (itemId: string) => Promise<SharedShelfItem[]>;
    clear: () => Promise<void>;
    startDrag: (itemId: string) => void;
  };
  notifications: {
    list: () => Promise<NotificationRecord[]>;
    markAllRead: () => Promise<NotificationRecord[]>;
    clear: () => Promise<void>;
  };
  downloads: {
    list: () => Promise<DownloadRecord[]>;
    showInFolder: (downloadId: string) => Promise<void>;
    openFile: (downloadId: string) => Promise<void>;
  };
  security: {
    isLockRequired: () => Promise<boolean>;
    setPin: (pin: string) => Promise<ActionResult>;
    disablePin: (currentPin: string) => Promise<ActionResult>;
    unlock: (pin: string) => Promise<ActionResult>;
    lockNow: () => Promise<void>;
  };
  events: {
    onBadgesUpdated: (listener: (badges: BadgeMap) => void) => Unsubscribe;
    onHibernationChanged: (listener: (hibernated: HibernationMap) => void) => Unsubscribe;
    onMediaStateChanged: (listener: (media: MediaStateMap) => void) => Unsubscribe;
    onNotificationNew: (listener: (record: NotificationRecord) => void) => Unsubscribe;
    onShelfUpdated: (listener: (items: SharedShelfItem[]) => void) => Unsubscribe;
    onDownloadUpdated: (listener: (downloads: DownloadRecord[]) => void) => Unsubscribe;
    onShortcutCommand: (listener: (command: ShortcutCommand) => void) => Unsubscribe;
  };
}

/**
 * Built-in messaging service recipes keyed by RecipeId.
 */
export const BUILT_IN_RECIPES: Record<RecipeId, ServiceRecipe> = {
  zalo: {
    id: 'zalo',
    name: 'Zalo',
    shortCode: 'ZL',
    defaultUrl: 'https://chat.zalo.me',
    accentColor: '#0068FF',
    allowedAuthHosts: ['chat.zalo.me', 'id.zalo.me', 'zalo.me', 'accounts.zalo.me'],
    stripElectronFromUA: true,
    defaultHibernationMinutes: 0,
  },
  telegram: {
    id: 'telegram',
    name: 'Telegram',
    shortCode: 'TG',
    defaultUrl: 'https://web.telegram.org/a/',
    accentColor: '#229ED9',
    allowedAuthHosts: ['web.telegram.org', 'telegram.org', 'oauth.telegram.org'],
    stripElectronFromUA: true,
    defaultHibernationMinutes: 30,
  },
  messenger: {
    id: 'messenger',
    name: 'Messenger',
    shortCode: 'MS',
    defaultUrl: 'https://www.messenger.com',
    accentColor: '#0084FF',
    allowedAuthHosts: [
      'www.messenger.com',
      'messenger.com',
      'www.facebook.com',
      'facebook.com',
      'm.facebook.com',
      'login.facebook.com',
    ],
    stripElectronFromUA: true,
    defaultHibernationMinutes: 30,
  },
  whatsapp: {
    id: 'whatsapp',
    name: 'WhatsApp',
    shortCode: 'WA',
    defaultUrl: 'https://web.whatsapp.com',
    accentColor: '#25D366',
    allowedAuthHosts: ['web.whatsapp.com', 'whatsapp.com'],
    stripElectronFromUA: true,
    defaultHibernationMinutes: 0,
  },
  discord: {
    id: 'discord',
    name: 'Discord',
    shortCode: 'DC',
    defaultUrl: 'https://discord.com/app',
    accentColor: '#5865F2',
    allowedAuthHosts: ['discord.com', 'discordapp.com', 'cdn.discordapp.com'],
    stripElectronFromUA: true,
    defaultHibernationMinutes: 30,
  },
  slack: {
    id: 'slack',
    name: 'Slack',
    shortCode: 'SL',
    defaultUrl: 'https://app.slack.com/client',
    accentColor: '#611F69',
    allowedAuthHosts: ['app.slack.com', 'slack.com', 'accounts.google.com'],
    stripElectronFromUA: true,
    defaultHibernationMinutes: 30,
  },
  custom: {
    id: 'custom',
    name: 'Custom Web App',
    shortCode: 'WB',
    defaultUrl: 'https://example.com',
    accentColor: '#64748B',
    allowedAuthHosts: [],
    stripElectronFromUA: true,
    defaultHibernationMinutes: 30,
  },
};

/**
 * Ordered catalog of all available service recipes for UI pickers.
 */
export const SERVICE_CATALOG: readonly ServiceRecipe[] = [
  BUILT_IN_RECIPES.zalo,
  BUILT_IN_RECIPES.telegram,
  BUILT_IN_RECIPES.messenger,
  BUILT_IN_RECIPES.whatsapp,
  BUILT_IN_RECIPES.discord,
  BUILT_IN_RECIPES.slack,
  BUILT_IN_RECIPES.custom,
];

/**
 * Resolve a recipe by ID, safely falling back to the `custom` recipe for unknown IDs.
 *
 * @param recipeId - Target recipe identifier.
 * @returns Matching built-in recipe or `BUILT_IN_RECIPES.custom`.
 */
export function getRecipe(recipeId: RecipeId | string): ServiceRecipe {
  if (Object.prototype.hasOwnProperty.call(BUILT_IN_RECIPES, recipeId)) {
    return BUILT_IN_RECIPES[recipeId as RecipeId];
  }
  return BUILT_IN_RECIPES.custom;
}

/**
 * Validate whether a string is a safe HTTP or HTTPS URL suitable for loading or opening.
 * Rejects `javascript:`, `file:`, `data:`, `vbscript:`, and malformed inputs.
 *
 * @param url - Candidate URL string.
 * @returns `true` if the URL uses `http:` or `https:` with a non-empty hostname.
 */
export function isSafeHttpUrl(url: string): boolean {
  if (typeof url !== 'string') {
    return false;
  }
  const trimmed = url.trim();
  if (trimmed.length === 0) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    const isHttp = parsed.protocol === 'https:' || parsed.protocol === 'http:';
    return isHttp && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

/**
 * Zod schema validating RecipeId literals.
 */
export const RecipeIdSchema = z.enum([
  'zalo',
  'telegram',
  'messenger',
  'whatsapp',
  'discord',
  'slack',
  'custom',
]);

/**
 * Zod schema validating WebContentsView viewport bounds.
 */
export const ViewportBoundsSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().finite().min(0),
  height: z.number().finite().min(0),
});

/**
 * Zod schema validating a configured messaging ServiceInstance.
 */
export const ServiceInstanceSchema = z.object({
  id: z.string().min(1).max(128),
  workspaceId: z.string().min(1).max(128),
  recipeId: RecipeIdSchema,
  name: z.string().trim().min(1).max(100),
  url: z.string().refine(isSafeHttpUrl, {
    message: 'Service URL must be a valid http:// or https:// URL',
  }),
  customCss: z.string().max(65_536),
  isMuted: z.boolean(),
  audioMuted: z.boolean(),
  zoomFactor: z.number().finite().min(0.5).max(2.5),
  hibernationMinutes: z.number().int().min(0).max(1440),
  order: z.number().int().min(0),
  createdAt: z.string().min(1),
});

/**
 * Zod schema validating a Workspace definition.
 */
export const WorkspaceSchema = z.object({
  id: z.string().min(1).max(128),
  name: z.string().trim().min(1).max(64),
  icon: z.string().min(1).max(32),
  isMuted: z.boolean(),
  order: z.number().int().min(0),
  activeServiceId: z.string().min(1).nullable(),
  splitServiceId: z.string().min(1).nullable(),
  splitRatio: z.number().finite().min(0.2).max(0.8),
});

/**
 * Zod schema validating a reusable Snippet item.
 */
export const SnippetSchema = z.object({
  id: z.string().min(1).max(128),
  title: z.string().trim().min(1).max(100),
  content: z.string().min(1).max(10_000),
  order: z.number().int().min(0),
});

/**
 * Zod schema validating a Shared Media Shelf item.
 */
export const SharedShelfItemSchema = z.object({
  id: z.string().min(1).max(128),
  kind: z.enum(['photo', 'file']),
  fileName: z.string().min(1).max(260),
  filePath: z.string().min(1),
  mimeType: z.string().min(1).max(128),
  sizeBytes: z.number().int().min(0),
  sourceServiceId: z.string().min(1).nullable(),
  sourceName: z.string().min(1).max(100),
  thumbnailDataUrl: z.string().startsWith('data:image/').optional(),
  createdAt: z.string().min(1),
});

/**
 * Zod schema validating AppSettings.
 */
export const AppSettingsSchema = z.object({
  theme: z.enum(['system', 'light', 'dark']),
  globalDnd: z.boolean(),
  dndUntil: z.string().min(1).nullable(),
  minimizeToTray: z.boolean(),
  launchOnStartup: z.boolean(),
  spellcheckEnabled: z.boolean(),
  autoSubfolderDownloads: z.boolean(),
  appLockEnabled: z.boolean(),
  lockHash: z.string().min(1).optional(),
  lockSalt: z.string().min(1).optional(),
  autoLockMinutes: z.number().int().min(0).max(1440),
});

/**
 * Zod schema validating the full persisted AppConfig document.
 */
export const AppConfigSchema = z.object({
  version: z.literal(1),
  activeWorkspaceId: z.string().min(1),
  workspaces: z.array(WorkspaceSchema).min(1),
  services: z.array(ServiceInstanceSchema),
  snippets: z.array(SnippetSchema),
  settings: AppSettingsSchema,
});

/**
 * Zod schema validating exported/imported OneChatApp backup JSON payloads.
 */
export const BackupPayloadSchema = z.object({
  format: z.literal('onechat-backup'),
  version: z.literal(1),
  exportedAt: z.string().min(1),
  config: AppConfigSchema,
});

/**
 * Create a fresh, schema-valid default AppConfig for first-time initialization or recovery.
 *
 * @returns Newly allocated default AppConfig instance.
 */
export function createDefaultConfig(): AppConfig {
  const now = new Date().toISOString();
  return {
    version: 1,
    activeWorkspaceId: 'ws-work',
    workspaces: [
      {
        id: 'ws-work',
        name: 'Work',
        icon: '💼',
        isMuted: false,
        order: 0,
        activeServiceId: 'svc-zalo-work',
        splitServiceId: null,
        splitRatio: 0.5,
      },
      {
        id: 'ws-personal',
        name: 'Personal',
        icon: '🏠',
        isMuted: false,
        order: 1,
        activeServiceId: 'svc-messenger-personal',
        splitServiceId: null,
        splitRatio: 0.5,
      },
    ],
    services: [
      {
        id: 'svc-zalo-work',
        workspaceId: 'ws-work',
        recipeId: 'zalo',
        name: 'Zalo',
        url: BUILT_IN_RECIPES.zalo.defaultUrl,
        customCss: '',
        isMuted: false,
        audioMuted: false,
        zoomFactor: 1,
        hibernationMinutes: BUILT_IN_RECIPES.zalo.defaultHibernationMinutes,
        order: 0,
        createdAt: now,
      },
      {
        id: 'svc-telegram-work',
        workspaceId: 'ws-work',
        recipeId: 'telegram',
        name: 'Telegram',
        url: BUILT_IN_RECIPES.telegram.defaultUrl,
        customCss: '',
        isMuted: false,
        audioMuted: false,
        zoomFactor: 1,
        hibernationMinutes: BUILT_IN_RECIPES.telegram.defaultHibernationMinutes,
        order: 1,
        createdAt: now,
      },
      {
        id: 'svc-messenger-personal',
        workspaceId: 'ws-personal',
        recipeId: 'messenger',
        name: 'Messenger',
        url: BUILT_IN_RECIPES.messenger.defaultUrl,
        customCss: '',
        isMuted: false,
        audioMuted: false,
        zoomFactor: 1,
        hibernationMinutes: BUILT_IN_RECIPES.messenger.defaultHibernationMinutes,
        order: 0,
        createdAt: now,
      },
    ],
    snippets: [
      {
        id: 'snip-brb',
        title: 'Be right back',
        content: 'On it—will follow up in a few minutes!',
        order: 0,
      },
      {
        id: 'snip-thanks',
        title: 'Quick thanks',
        content: 'Thanks for the update, received!',
        order: 1,
      },
    ],
    settings: {
      theme: 'system',
      globalDnd: false,
      dndUntil: null,
      minimizeToTray: true,
      launchOnStartup: false,
      spellcheckEnabled: true,
      autoSubfolderDownloads: true,
      appLockEnabled: false,
      autoLockMinutes: 15,
    },
  };
}

declare global {
  interface Window {
    onechat?: OneChatApi;
  }
}
