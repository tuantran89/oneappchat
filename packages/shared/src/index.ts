import { z } from 'zod';
import { IPC_CHANNELS } from './channels';
import {
  RECIPE_BADGE_TARGETS,
  detectBadgeCount,
  detectCustomBadge,
  detectDiscordBadge,
  detectGmailBadge,
  detectGoogleCalendarBadge,
  detectGoogleDriveBadge,
  detectGoogleMeetBadge,
  detectInstagramBadge,
  detectMessengerBadge,
  detectOnedriveBadge,
  detectOutlookBadge,
  detectSlackBadge,
  detectTeamsBadge,
  detectTelegramBadge,
  detectWhatsappBadge,
  detectZaloBadge,
  detectZaloOaBadge,
  parsePositiveInt,
  parseTitleBadgeCount,
} from './detectors';
import type { RecipeBadgeTarget } from './detectors';

export {
  IPC_CHANNELS,
  RECIPE_BADGE_TARGETS,
  detectBadgeCount,
  detectCustomBadge,
  detectDiscordBadge,
  detectGmailBadge,
  detectGoogleCalendarBadge,
  detectGoogleDriveBadge,
  detectGoogleMeetBadge,
  detectInstagramBadge,
  detectMessengerBadge,
  detectOnedriveBadge,
  detectOutlookBadge,
  detectSlackBadge,
  detectTeamsBadge,
  detectTelegramBadge,
  detectWhatsappBadge,
  detectZaloBadge,
  detectZaloOaBadge,
  parsePositiveInt,
  parseTitleBadgeCount,
};
export type { RecipeBadgeTarget };

/**
 * Supported built-in messaging, productivity, and generic custom web app recipe identifiers.
 */
export type RecipeId =
  | 'zalo'
  | 'telegram'
  | 'messenger'
  | 'whatsapp'
  | 'instagram'
  | 'zalo-oa'
  | 'gmail'
  | 'outlook'
  | 'google-calendar'
  | 'google-meet'
  | 'teams'
  | 'google-drive'
  | 'onedrive'
  | 'slack'
  | 'discord'
  | 'custom';

/**
 * Category grouping identifier for organizing built-in recipes in catalog pickers.
 */
export type RecipeCategoryId =
  'messaging' | 'email' | 'calendar-meet' | 'files' | 'teamwork' | 'other';

/**
 * Mobile WebView layout and User-Agent adaptation mode for phone/tablet screens.
 */
export type MobileDisplayMode = 'auto' | 'mobile-responsive' | 'desktop-focus' | 'desktop-pan';

/**
 * Concrete resolved mobile display mode excluding `'auto'`.
 */
export type ResolvedMobileDisplayMode = Exclude<MobileDisplayMode, 'auto'>;

/**
 * Desktop viewport pane layout mode controlling responsive/compact vs wide desktop rendering.
 */
export type DesktopPaneMode = 'auto' | 'compact' | 'desktop';

/**
 * Static definition describing how a messaging or productivity web app is hosted and configured.
 */
export interface ServiceRecipe {
  id: RecipeId;
  name: string;
  shortCode: string;
  category: RecipeCategoryId;
  defaultUrl: string;
  accentColor: string;
  allowedAuthHosts: string[];
  stripElectronFromUA: boolean;
  defaultHibernationMinutes: number;
  defaultMobileMode: ResolvedMobileDisplayMode;
  ssoProvider?: 'google' | 'microsoft';
  suggestedNames?: readonly string[];
}

/**
 * Named category group of built-in service recipes for UI catalog rendering.
 */
export interface ServiceCatalogGroup {
  id: RecipeCategoryId;
  label: string;
  recipes: readonly ServiceRecipe[];
}

/**
 * Session partition isolation mode for a service instance.
 */
export type ServiceProfileMode = 'private' | 'workspace-shared' | 'custom-profile';

/**
 * Supported network proxy protocols for per-service or per-profile routing.
 */
export type ProxyProtocol = 'http' | 'https' | 'socks4' | 'socks5';

/**
 * Network proxy configuration applied to an Electron session partition.
 */
export interface ProxyConfig {
  mode: 'direct' | 'custom';
  protocol: ProxyProtocol;
  host: string;
  port: number;
  username?: string;
  password?: string;
  bypassList?: string;
}

/**
 * Result returned after testing connectivity through a candidate proxy configuration.
 */
export interface ProxyTestResult {
  ok: boolean;
  latencyMs?: number;
  statusCode?: number;
  error?: string;
}

/**
 * Reusable named session profile enabling shared cookies/storage and proxy settings.
 */
export interface SessionProfile {
  id: string;
  name: string;
  color?: string;
  proxy?: ProxyConfig;
}

/**
 * Recurring weekly work-hours schedule controlling quiet hours for a workspace.
 */
export interface WorkspaceSchedule {
  enabled: boolean;
  days: number[];
  startTime: string;
  endTime: string;
  suppressNotifications: boolean;
  hideBadges: boolean;
}

/**
 * Manual focus mode override for a workspace's quiet-hours evaluation.
 */
export type WorkspaceFocusOverride = 'auto' | 'force-active' | 'force-quiet';

/**
 * Supported 1-to-3 pane tiling presets for a workspace viewport.
 */
export type TileLayoutPreset =
  'single' | '2-col' | '2-row' | '3-col' | 'main-left-2' | 'main-right-2' | '2-top-1-bottom';

/**
 * Payload emitted when an external link is internally routed to an already-configured service.
 */
export interface InternalUrlRoutedPayload {
  targetServiceId: string;
  targetWorkspaceId: string;
  url: string;
}

/** Coarse page-load stage reported while a service view loads. */
export type ServiceLoadPhaseId = 'start' | 'navigated' | 'dom-ready' | 'done';

/** Classified reason a service page failed to load, shown on the pane error card. */
export interface ServiceLoadFailureInfo {
  kind:
    | 'offline'
    | 'dns'
    | 'timeout'
    | 'blocked'
    | 'proxy'
    | 'certificate'
    | 'http'
    | 'crash'
    | 'unknown';
  code: number;
  description: string;
}

/**
 * Built-in synthesized notification sounds selectable per service.
 */
export type NotificationSoundId = 'default' | 'chime' | 'pop' | 'ding' | 'soft' | 'none';

/** Ordered list of selectable notification sound identifiers. */
export const NOTIFICATION_SOUND_IDS: readonly NotificationSoundId[] = [
  'default',
  'chime',
  'pop',
  'ding',
  'soft',
  'none',
];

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
  mobileDisplayMode?: MobileDisplayMode;
  desktopPaneMode?: DesktopPaneMode;
  profileMode?: ServiceProfileMode;
  profileId?: string | null;
  proxy?: ProxyConfig;
  disableInternalRouting?: boolean;
  /** Optional per-account accent color (#rrggbb) used to tell multiple accounts apart. */
  accentColor?: string;
  /** Cached favicon (PNG/ICO data URL) captured from the service page for the sidebar icon. */
  iconDataUrl?: string;
  /** Per-app notification sound played by the shell when a new message arrives. */
  notificationSound?: NotificationSoundId;
  order: number;
  createdAt: string;
}

/**
 * Logical grouping of messaging services with independent split-view and tiling state.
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
  tileLayout?: TileLayoutPreset;
  tertiaryServiceId?: string | null;
  secondarySplitRatio?: number;
  workSchedule?: WorkspaceSchedule;
  focusOverride?: WorkspaceFocusOverride;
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
 * Global smart hibernation policy controlling background RAM reclamation and exemptions.
 */
export interface SmartHibernationSettings {
  enabled: boolean;
  defaultIdleMinutes: number;
  exemptRecipeIds: RecipeId[];
  exemptServiceIds: string[];
  protectUnreadDirect: boolean;
  /** RAM budget (MB) for all chat apps; above it the least recently used sleep. 0 = off. */
  memoryLimitMb?: number;
  /** Minutes hidden in the tray before apps shown in panes sleep too. 0 = off. */
  sleepInTrayMinutes?: number;
}

/**
 * Which apps load when OneChatApp starts; every other app starts asleep until it is opened.
 * `visible` loads all panes of the active workspace, `main` only its main pane, `none` nothing.
 */
export type StartupLoadMode = 'visible' | 'main' | 'none';

/**
 * Global application settings persisted inside AppConfig.
 */
export interface AppSettings {
  theme: 'system' | 'light' | 'dark';
  language?: 'en' | 'vi';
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
  lanSyncEnabled?: boolean;
  smartHibernation?: SmartHibernationSettings;
  autoCheckUpdates?: boolean;
  internalUrlRoutingEnabled?: boolean;
  globalCaptureEnabled?: boolean;
  globalCaptureHotkey?: string;
  sidebarCollapsed?: boolean;
  splitHintDismissed?: boolean;
  /** False only on a brand-new install until the first-run welcome flow is finished. */
  onboardingCompleted?: boolean;
  /** Show the unread count overlay on the Windows taskbar button (default true). */
  taskbarBadgeEnabled?: boolean;
  /** Flash the taskbar button when a new direct message arrives while unfocused (default true). */
  flashOnNewMessage?: boolean;
  /** Automatically reload failed services when the network comes back (default true). */
  autoReloadOnReconnect?: boolean;
  /** Which apps load at startup (default `visible`). */
  startupLoadMode?: StartupLoadMode;
}

/**
 * Root persisted configuration schema for OneChatApp.
 */
export interface AppConfig {
  version: 1;
  activeWorkspaceId: string;
  workspaces: Workspace[];
  services: ServiceInstance[];
  profiles?: SessionProfile[];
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
 * Keyboard shortcut and application menu commands dispatched to the shell renderer.
 */
export type ShortcutCommand =
  | 'quick-switcher'
  | 'find-in-page'
  | 'toggle-shelf'
  | 'toggle-notifications'
  | 'toggle-snippets'
  | 'search-messages'
  | 'toggle-split-view'
  | 'toggle-dnd'
  | 'toggle-privacy-blur'
  | 'zoom-in'
  | 'zoom-out'
  | 'zoom-reset'
  | 'switch-service-1'
  | 'switch-service-2'
  | 'switch-service-3'
  | 'switch-service-4'
  | 'switch-service-5'
  | 'switch-service-6'
  | 'switch-service-7'
  | 'switch-service-8'
  | 'switch-service-9'
  | 'reload-service'
  | 'reset-active-session'
  | 'add-service'
  | 'lock-app'
  | 'open-settings'
  | 'open-updates'
  | 'set-language-en'
  | 'set-language-vi'
  | 'open-help'
  | 'next-service'
  | 'prev-service';

/**
 * Metadata row describing a canonical desktop keyboard shortcut for help overlays and docs.
 */
export interface DesktopShortcutEntry {
  keys: string;
  command: string;
  descriptionVi: string;
  descriptionEn: string;
}

/**
 * Canonical desktop keyboard shortcut table synchronized with main-process interceptors and docs.
 */
export const DESKTOP_SHORTCUT_TABLE: readonly DesktopShortcutEntry[] = [
  {
    keys: 'Ctrl+K',
    command: 'quick-switcher',
    descriptionVi: 'Mở Quick Switcher (chuyển nhanh workspace, dịch vụ, lệnh)',
    descriptionEn: 'Open Quick Switcher (jump to workspace, service, or action)',
  },
  {
    keys: 'Ctrl+F',
    command: 'find-in-page',
    descriptionVi: 'Tìm kiếm trong trang dịch vụ đang mở',
    descriptionEn: 'Find in active service page',
  },
  {
    keys: 'Ctrl+\\',
    command: 'toggle-split-view',
    descriptionVi: 'Bật/tắt chế độ chia đôi màn hình (Split View)',
    descriptionEn: 'Toggle Split View',
  },
  {
    keys: 'Ctrl+1..9',
    command: 'switch-service-1..9',
    descriptionVi: 'Chuyển nhanh sang dịch vụ thứ 1 đến 9 trong workspace',
    descriptionEn: 'Switch directly to service 1 through 9 in the active workspace',
  },
  {
    keys: 'Ctrl+Tab / Ctrl+Shift+Tab',
    command: 'next-service / prev-service',
    descriptionVi: 'Chuyển tới dịch vụ tiếp theo hoặc trước đó',
    descriptionEn: 'Cycle to the next or previous service',
  },
  {
    keys: 'Ctrl++ / Ctrl+- / Ctrl+0',
    command: 'zoom-in / zoom-out / zoom-reset',
    descriptionVi: 'Phóng to, thu nhỏ hoặc đặt lại mức thu phóng 100%',
    descriptionEn: 'Zoom in, zoom out, or reset active service zoom to 100%',
  },
  {
    keys: 'Ctrl+Shift+S',
    command: 'toggle-shelf',
    descriptionVi: 'Mở/đóng Ngăn media chung (Shared Media Shelf & LAN QR)',
    descriptionEn: 'Toggle Shared Media Shelf & Android LAN QR Sync drawer',
  },
  {
    keys: 'Ctrl+Shift+N',
    command: 'toggle-notifications',
    descriptionVi: 'Mở/đóng Trung tâm thông báo',
    descriptionEn: 'Toggle Notification Center drawer',
  },
  {
    keys: 'Ctrl+Shift+P',
    command: 'toggle-snippets',
    descriptionVi: 'Mở/đóng Ngăn mẫu câu trả lời nhanh (Quick Snippets)',
    descriptionEn: 'Toggle Quick Snippets drawer',
  },
  {
    keys: 'Ctrl+Shift+M',
    command: 'toggle-dnd',
    descriptionVi: 'Bật/tắt chế độ Không làm phiền toàn cục (DND)',
    descriptionEn: 'Toggle Global Do Not Disturb (DND)',
  },
  {
    keys: 'Ctrl+Shift+B',
    command: 'toggle-privacy-blur',
    descriptionVi: 'Bật/tắt làm mờ riêng tư (Privacy Blur)',
    descriptionEn: 'Toggle Privacy Blur shield',
  },
  {
    keys: 'Ctrl+Shift+L',
    command: 'lock-app',
    descriptionVi: 'Khóa OneChatApp ngay lập tức (khi bật mã PIN)',
    descriptionEn: 'Lock OneChatApp immediately (when PIN is enabled)',
  },
  {
    keys: 'Ctrl+Shift+F',
    command: 'search-messages',
    descriptionVi: 'Tìm trong tin nhắn và thông báo của mọi ứng dụng',
    descriptionEn: 'Search messages and notifications across all apps',
  },
  {
    keys: 'Ctrl+R',
    command: 'reload-service',
    descriptionVi: 'Tải lại dịch vụ đang mở',
    descriptionEn: 'Reload active service',
  },
  {
    keys: 'Ctrl+,',
    command: 'open-settings',
    descriptionVi: 'Mở Cài đặt',
    descriptionEn: 'Open Settings',
  },
  {
    keys: 'F1 / Ctrl+/',
    command: 'open-help',
    descriptionVi: 'Mở Bảng phím tắt & Trợ giúp',
    descriptionEn: 'Open Keyboard Shortcuts & Help modal',
  },
];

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
 * Live and cached OS process resource utilization metrics for a service instance.
 */
export interface ServiceProcessMetric {
  serviceId: string;
  pid: number | null;
  memoryMb: number;
  lastKnownMemoryMb: number;
  cpuPercent: number;
  sharedProcessCount: number;
}

/**
 * Map of service IDs to their sampled process metrics.
 */
export type ServiceMetricsMap = Record<string, ServiceProcessMetric>;

/**
 * Sensitive Chromium permissions that require explicit per-origin user consent.
 */
export type SensitivePermissionType = 'media' | 'clipboard-read' | 'display-capture';

/**
 * Persisted user decision for a sensitive permission on a specific origin.
 */
export type OriginPermissionDecision = 'allow' | 'deny';

/**
 * Persisted record binding an origin and sensitive permission to an allow/deny decision.
 */
export interface OriginPermissionRecord {
  origin: string;
  permission: SensitivePermissionType;
  decision: OriginPermissionDecision;
  updatedAt: string;
}

/**
 * Lifecycle state snapshot reported by the desktop auto-updater.
 */
export interface UpdaterStatus {
  state:
    | 'idle'
    | 'checking'
    | 'available'
    | 'not-available'
    | 'downloading'
    | 'downloaded'
    | 'unsupported'
    | 'error';
  currentVersion: string;
  availableVersion: string | null;
  progressPercent: number | null;
  message: string | null;
  checkedAt: string | null;
}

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
 * QR pairing payload generated by Desktop LAN Sync and scanned by Android OneChatApp.
 */
export interface LanPairingPayload {
  format: 'onechat-lan-pair';
  version: 1;
  host: string;
  hosts: string[];
  port: number;
  token: string;
  certFingerprintSha256: string;
  deviceName: string;
  expiresAt: string;
}

/**
 * Live status of the local Desktop HTTPS LAN Sync server.
 */
export interface LanSyncStatus {
  running: boolean;
  port: number | null;
  hosts: string[];
  pairingPayload: LanPairingPayload | null;
  qrSvg: string | null;
  pairedClientsCount: number;
  expiresAt: string | null;
}

/**
 * Lightweight remote Shared Media Shelf item descriptor exposed over LAN Sync.
 */
export interface LanRemoteShelfItem {
  id: string;
  kind: 'photo' | 'file';
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sourceName: string;
  thumbnailDataUrl?: string;
  createdAt: string;
}

/**
 * Upload payload sent from Android to push a file/photo onto the Desktop Shared Shelf.
 */
export interface LanUploadPayload {
  fileName: string;
  mimeType: string;
  dataBase64: string;
  sourceName?: string;
}

/**
 * Metadata describing a native messaging app detected on the Android phone.
 */
export interface InstalledNativeAppInfo {
  recipeId: RecipeId;
  packageName: string;
  appName: string;
  installed: boolean;
  supportsInstantQrDeepLink: boolean;
  supportsGalleryQrScan: boolean;
  supportsPhoneCodeLink: boolean;
}

/**
 * Live login QR / pairing-code snapshot captured from a Desktop or Mobile service view.
 */
export interface DesktopLoginQrSnapshot {
  ok: boolean;
  serviceId: string;
  recipeId: RecipeId;
  serviceName: string;
  qrImageDataUrl?: string;
  pairingCode?: string;
  pageUrl?: string;
  capturedAt: string;
  error?: string;
}

/**
 * Result returned after executing a Same-Phone or Desktop-to-Phone native app linking action.
 */
export interface PhoneLinkActionOutcome {
  ok: boolean;
  actionTaken:
    'deep-link' | 'gallery-saved' | 'code-copied' | 'opened-app' | 'captured-only' | 'failed';
  qrText?: string;
  qrImageDataUrl?: string;
  pairingCode?: string;
  message: string;
}

/**
 * Entity categories indexed by the local SQLite FTS5 full-text search engine.
 */
export type LocalSearchEntityType = 'notification' | 'snippet' | 'shelf' | 'message';

/**
 * Ranked full-text search result returned from the local SQLite FTS5 index.
 */
export interface LocalSearchHit {
  entityType: LocalSearchEntityType;
  entityId: string;
  serviceId: string | null;
  title: string;
  preview: string;
  sourceLabel: string;
  timestamp: string;
  score: number;
}

/**
 * Result returned after broadcasting a Shared Shelf item across multiple services.
 */
export interface BroadcastShelfResult {
  ok: boolean;
  deliveredServiceIds: string[];
  failedServiceIds: string[];
  error?: string;
}

/**
 * Supported native protocol connector identifiers (closed platforms stay on WebView).
 */
export type NativeConnectorId = 'telegram' | 'slack' | 'discord' | 'microsoft-graph' | 'google';

/**
 * Interactive multi-step authentication state reported by a native connector.
 */
export type NativeConnectorAuthStep =
  'none' | 'telegram-code' | 'telegram-password' | 'oauth-browser';

/**
 * Connection lifecycle snapshot for a native protocol connector.
 */
export interface NativeConnectorStatus {
  connectorId: NativeConnectorId;
  state: 'disconnected' | 'connecting' | 'connected' | 'error';
  accountLabel: string | null;
  username: string | null;
  linkedServiceId: string | null;
  lastSyncAt: string | null;
  error: string | null;
  authStep?: NativeConnectorAuthStep;
}

/**
 * Configuration input for connecting the native Telegram connector (Bot API or MTProto hook).
 */
export interface TelegramConnectorConfigInput {
  mode?: 'bot' | 'mtproto';
  botToken?: string;
  apiBaseUrl?: string;
  linkedServiceId?: string | null;
  apiId?: number;
  apiHash?: string;
  sessionString?: string;
  phoneNumber?: string;
  phoneCode?: string;
  password?: string;
}

/**
 * Configuration input for connecting the native Slack connector.
 */
export interface SlackConnectorConfigInput {
  token: string;
  appToken?: string;
  linkedServiceId?: string | null;
}

/**
 * Configuration input for connecting the native Discord connector.
 */
export interface DiscordConnectorConfigInput {
  botToken: string;
  channelIds?: string[];
  linkedServiceId?: string | null;
}

/**
 * Configuration input for connecting the Microsoft Graph native connector.
 */
export interface MicrosoftGraphConnectorConfigInput {
  clientId?: string;
  tenantId?: string;
  linkedServiceId?: string | null;
}

/**
 * Configuration input for connecting the Google native connector.
 */
export interface GoogleConnectorConfigInput {
  clientId?: string;
  clientSecret?: string;
  linkedServiceId?: string | null;
}

/**
 * Follow-up authentication step payload submitted during interactive connector login.
 */
export interface ConnectorAuthStepInput {
  code?: string;
  password?: string;
}

/**
 * Aggregated conversation thread summary persisted from a native connector.
 */
export interface NativeChatThread {
  chatId: string;
  connectorId: NativeConnectorId;
  title: string;
  unreadCount: number;
  lastMessagePreview: string;
  lastTimestamp: string;
}

/**
 * Individual normalized message persisted and emitted by a native connector.
 */
export interface NativeChatMessage {
  id: string;
  connectorId: NativeConnectorId;
  chatId: string;
  chatTitle: string;
  senderName: string;
  text: string;
  timestamp: string;
  outgoing: boolean;
}

/**
 * Cleanup callback returned by event subscription APIs.
 */
export type Unsubscribe = () => void;

/**
 * Visual option shown inside the Desktop Screen & Window Picker modal for WebRTC screen sharing.
 */
export interface DisplayMediaSourceOption {
  id: string;
  name: string;
  kind: 'screen' | 'window';
  thumbnailDataUrl: string;
  appIconDataUrl: string | null;
  displayId: string;
}

/**
 * Main-to-renderer payload requesting the user to pick a screen or window to share.
 */
export interface DisplayMediaPickerRequest {
  requestId: string;
  serviceName: string;
  origin: string;
  audioRequested: boolean;
  supportsSystemAudio: boolean;
  sources: DisplayMediaSourceOption[];
}

/**
 * Renderer-to-main decision submitted when the user confirms or cancels screen sharing.
 */
export interface DisplayMediaPickerResponse {
  requestId: string;
  sourceId: string | null;
  shareAudio: boolean;
}

/**
 * Zod schema validating renderer responses for the Screen & Window Picker modal.
 */
export const DisplayMediaPickerResponseSchema = z.object({
  requestId: z.string().min(1).max(128),
  sourceId: z.string().min(1).max(256).nullable(),
  shareAudio: z.boolean(),
});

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
    setBounds: (
      primary: ViewportBounds | null,
      secondary?: ViewportBounds | null,
      tertiary?: ViewportBounds | null,
    ) => Promise<void>;
    setOverlayActive: (active: boolean) => Promise<void>;
    activate: (
      primaryServiceId: string | null,
      secondaryServiceId?: string | null,
      tertiaryServiceId?: string | null,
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
    capturePreviews?: () => Promise<Record<string, string>>;
    /** Reloads every service whose last page load failed (e.g. after reconnecting). */
    reloadFailed?: () => Promise<string[]>;
    /** Opens the service's current page (or its configured URL) in the default browser. */
    openInBrowser?: (serviceId: string) => Promise<boolean>;
  };
  shelf: {
    list: () => Promise<SharedShelfItem[]>;
    addLocalFiles: (filePaths?: string[]) => Promise<SharedShelfItem[]>;
    getPathForFile?: (file: File) => string;
    copyToClipboard: (itemId: string) => Promise<ActionResult>;
    pasteToService: (itemId: string, serviceId: string) => Promise<ActionResult>;
    removeItem: (itemId: string) => Promise<SharedShelfItem[]>;
    clear: () => Promise<void>;
    startDrag: (itemId: string) => void;
    captureClipboard?: () => Promise<SharedShelfItem | null>;
    broadcastToServices?: (itemId: string, serviceIds: string[]) => Promise<BroadcastShelfResult>;
  };
  search?: {
    query: (q: string, limit?: number) => Promise<LocalSearchHit[]>;
  };
  connectors?: {
    getStatuses: () => Promise<NativeConnectorStatus[]>;
    connectTelegram: (input: TelegramConnectorConfigInput) => Promise<NativeConnectorStatus>;
    connect?: (connectorId: NativeConnectorId, input: unknown) => Promise<NativeConnectorStatus>;
    submitAuthStep?: (
      connectorId: NativeConnectorId,
      input: ConnectorAuthStepInput,
    ) => Promise<NativeConnectorStatus>;
    disconnect: (connectorId: NativeConnectorId) => Promise<NativeConnectorStatus>;
    listThreads: (connectorId?: NativeConnectorId) => Promise<NativeChatThread[]>;
    listMessages: (
      connectorId: NativeConnectorId,
      chatId: string,
      limit?: number,
    ) => Promise<NativeChatMessage[]>;
    sendMessage: (
      connectorId: NativeConnectorId,
      chatId: string,
      text: string,
    ) => Promise<ActionResult>;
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
  lan?: {
    start: () => Promise<LanSyncStatus>;
    stop: () => Promise<LanSyncStatus>;
    getStatus: () => Promise<LanSyncStatus>;
    captureLoginQr?: (serviceId: string) => Promise<DesktopLoginQrSnapshot>;
  };
  metrics?: {
    get: () => Promise<ServiceMetricsMap>;
  };
  permissions?: {
    list: () => Promise<OriginPermissionRecord[]>;
    revoke: (
      origin: string,
      permission: SensitivePermissionType,
    ) => Promise<OriginPermissionRecord[]>;
    clear: () => Promise<void>;
  };
  updater?: {
    getStatus: () => Promise<UpdaterStatus>;
    check: () => Promise<UpdaterStatus>;
    download: () => Promise<UpdaterStatus>;
    install: () => Promise<void>;
  };
  proxy?: {
    test: (proxy: ProxyConfig, targetUrl?: string) => Promise<ProxyTestResult>;
  };
  displayMedia?: {
    respond: (response: DisplayMediaPickerResponse) => Promise<boolean>;
  };
  events: {
    onBadgesUpdated: (listener: (badges: BadgeMap) => void) => Unsubscribe;
    onHibernationChanged: (listener: (hibernated: HibernationMap) => void) => Unsubscribe;
    onMediaStateChanged: (listener: (media: MediaStateMap) => void) => Unsubscribe;
    onNotificationNew: (listener: (record: NotificationRecord) => void) => Unsubscribe;
    onShelfUpdated: (listener: (items: SharedShelfItem[]) => void) => Unsubscribe;
    onDownloadUpdated: (listener: (downloads: DownloadRecord[]) => void) => Unsubscribe;
    onShortcutCommand: (listener: (command: ShortcutCommand) => void) => Unsubscribe;
    onLanStatusChanged?: (listener: (status: LanSyncStatus) => void) => Unsubscribe;
    onMetricsUpdated?: (listener: (metrics: ServiceMetricsMap) => void) => Unsubscribe;
    onUpdaterStatusChanged?: (listener: (status: UpdaterStatus) => void) => Unsubscribe;
    onInternalUrlRouted?: (listener: (payload: InternalUrlRoutedPayload) => void) => Unsubscribe;
    onServiceLoadFailureChanged?: (
      listener: (payload: {
        serviceId: string;
        failed: boolean;
        reason?: ServiceLoadFailureInfo;
      }) => void,
    ) => Unsubscribe;
    onServiceLoadPhase?: (
      listener: (payload: { serviceId: string; phase: ServiceLoadPhaseId }) => void,
    ) => Unsubscribe;
    onPaneFocused?: (listener: (payload: { serviceId: string }) => void) => Unsubscribe;
    onPlaySound?: (listener: (payload: { soundId: NotificationSoundId }) => void) => Unsubscribe;
    onServiceIconUpdated?: (
      listener: (payload: { serviceId: string; iconDataUrl: string }) => void,
    ) => Unsubscribe;
    onServiceLoadingChanged?: (
      listener: (payload: { serviceId: string; loading: boolean }) => void,
    ) => Unsubscribe;
    onServiceFocused?: (
      listener: (payload: { workspaceId: string; serviceId: string }) => void,
    ) => Unsubscribe;
    onDisplayMediaPickerRequest?: (
      listener: (payload: DisplayMediaPickerRequest) => void,
    ) => Unsubscribe;
    onBroadcastMediaPrompt?: (listener: (item: SharedShelfItem) => void) => Unsubscribe;
    onConnectorStatusChanged?: (listener: (status: NativeConnectorStatus) => void) => Unsubscribe;
    onConnectorMessageNew?: (listener: (message: NativeChatMessage) => void) => Unsubscribe;
  };
}

/**
 * Common OAuth / OIDC / SAML / Enterprise SSO identity provider domains permitted
 * inside isolated service sessions and auth popups across all recipes (including Custom apps).
 */
export const COMMON_SSO_AUTH_HOSTS: readonly string[] = [
  'login.microsoftonline.com',
  'login.live.com',
  'login.microsoft.com',
  'account.live.com',
  'account.microsoft.com',
  'mysignins.microsoft.com',
  'autologon.microsoftazuread-sso.com',
  'device.login.microsoftonline.com',
  'login.windows.net',
  'msauth.net',
  'msftauth.net',
  'accounts.google.com',
  'appleid.apple.com',
  'auth0.com',
  'okta.com',
  'oktapreview.com',
  'duosecurity.com',
  'onelogin.com',
  'pingidentity.com',
  'cloudflareaccess.com',
];

/**
 * Built-in messaging and productivity service recipes keyed by RecipeId.
 */
export const BUILT_IN_RECIPES: Record<RecipeId, ServiceRecipe> = {
  zalo: {
    id: 'zalo',
    name: 'Zalo',
    shortCode: 'ZL',
    category: 'messaging',
    defaultUrl: 'https://chat.zalo.me',
    accentColor: '#0068FF',
    allowedAuthHosts: ['chat.zalo.me', 'id.zalo.me', 'zalo.me', 'accounts.zalo.me'],
    stripElectronFromUA: true,
    defaultHibernationMinutes: 30,
    defaultMobileMode: 'mobile-responsive',
    suggestedNames: ['Zalo công việc', 'Zalo cá nhân'],
  },
  telegram: {
    id: 'telegram',
    name: 'Telegram',
    shortCode: 'TG',
    category: 'messaging',
    defaultUrl: 'https://web.telegram.org/a/',
    accentColor: '#229ED9',
    allowedAuthHosts: ['web.telegram.org', 'telegram.org', 'oauth.telegram.org'],
    stripElectronFromUA: true,
    defaultHibernationMinutes: 30,
    defaultMobileMode: 'mobile-responsive',
    suggestedNames: ['Telegram công việc', 'Telegram cá nhân'],
  },
  messenger: {
    id: 'messenger',
    name: 'Messenger',
    shortCode: 'MS',
    category: 'messaging',
    defaultUrl: 'https://www.facebook.com/messages/',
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
    defaultMobileMode: 'mobile-responsive',
    suggestedNames: ['Messenger cá nhân', 'Messenger công việc'],
  },
  whatsapp: {
    id: 'whatsapp',
    name: 'WhatsApp',
    shortCode: 'WA',
    category: 'messaging',
    defaultUrl: 'https://web.whatsapp.com',
    accentColor: '#25D366',
    allowedAuthHosts: ['web.whatsapp.com', 'whatsapp.com'],
    stripElectronFromUA: true,
    defaultHibernationMinutes: 30,
    defaultMobileMode: 'mobile-responsive',
    suggestedNames: ['WhatsApp công việc', 'WhatsApp cá nhân'],
  },
  instagram: {
    id: 'instagram',
    name: 'Instagram',
    shortCode: 'IG',
    category: 'messaging',
    defaultUrl: 'https://www.instagram.com/direct/inbox/',
    accentColor: '#E1306C',
    allowedAuthHosts: [
      'www.instagram.com',
      'instagram.com',
      'www.facebook.com',
      'facebook.com',
      'm.facebook.com',
      'login.facebook.com',
    ],
    stripElectronFromUA: true,
    defaultHibernationMinutes: 30,
    defaultMobileMode: 'mobile-responsive',
    suggestedNames: ['Instagram cá nhân', 'Instagram Shop'],
  },
  'zalo-oa': {
    id: 'zalo-oa',
    name: 'Zalo OA',
    shortCode: 'OA',
    category: 'messaging',
    defaultUrl: 'https://oa.zalo.me/chatv2',
    accentColor: '#005AE0',
    allowedAuthHosts: ['oa.zalo.me', 'id.zalo.me', 'zalo.me', 'chat.zalo.me', 'accounts.zalo.me'],
    stripElectronFromUA: true,
    defaultHibernationMinutes: 30,
    defaultMobileMode: 'mobile-responsive',
    suggestedNames: ['Zalo OA CSKH', 'Zalo OA Marketing'],
  },
  gmail: {
    id: 'gmail',
    name: 'Gmail',
    shortCode: 'GM',
    category: 'email',
    ssoProvider: 'google',
    defaultUrl: 'https://mail.google.com',
    accentColor: '#EA4335',
    allowedAuthHosts: [
      'mail.google.com',
      'accounts.google.com',
      'myaccount.google.com',
      'google.com',
      ...COMMON_SSO_AUTH_HOSTS,
    ],
    stripElectronFromUA: true,
    defaultHibernationMinutes: 30,
    defaultMobileMode: 'mobile-responsive',
    suggestedNames: ['Gmail công việc', 'Gmail cá nhân'],
  },
  outlook: {
    id: 'outlook',
    name: 'Outlook',
    shortCode: 'OL',
    category: 'email',
    ssoProvider: 'microsoft',
    defaultUrl: 'https://outlook.office.com/mail/',
    accentColor: '#0078D4',
    allowedAuthHosts: [
      'outlook.office.com',
      'outlook.live.com',
      'outlook.cloud.microsoft',
      'office.com',
      'office365.com',
      'live.com',
      'microsoft.com',
      'microsoftonline.com',
      ...COMMON_SSO_AUTH_HOSTS,
    ],
    stripElectronFromUA: true,
    defaultHibernationMinutes: 30,
    defaultMobileMode: 'mobile-responsive',
    suggestedNames: ['Outlook công việc', 'Outlook cá nhân'],
  },
  'google-calendar': {
    id: 'google-calendar',
    name: 'Google Calendar',
    shortCode: 'GC',
    category: 'calendar-meet',
    ssoProvider: 'google',
    defaultUrl: 'https://calendar.google.com',
    accentColor: '#1A73E8',
    allowedAuthHosts: [
      'calendar.google.com',
      'accounts.google.com',
      'google.com',
      ...COMMON_SSO_AUTH_HOSTS,
    ],
    stripElectronFromUA: true,
    defaultHibernationMinutes: 30,
    defaultMobileMode: 'mobile-responsive',
    suggestedNames: ['Lịch công việc', 'Lịch cá nhân'],
  },
  'google-meet': {
    id: 'google-meet',
    name: 'Google Meet',
    shortCode: 'MT',
    category: 'calendar-meet',
    ssoProvider: 'google',
    defaultUrl: 'https://meet.google.com',
    accentColor: '#00897B',
    allowedAuthHosts: [
      'meet.google.com',
      'accounts.google.com',
      'google.com',
      ...COMMON_SSO_AUTH_HOSTS,
    ],
    stripElectronFromUA: true,
    defaultHibernationMinutes: 30,
    defaultMobileMode: 'mobile-responsive',
    suggestedNames: ['Google Meet công việc', 'Google Meet cá nhân'],
  },
  teams: {
    id: 'teams',
    name: 'Microsoft Teams',
    shortCode: 'TM',
    category: 'calendar-meet',
    ssoProvider: 'microsoft',
    defaultUrl: 'https://teams.cloud.microsoft',
    accentColor: '#5B5FC7',
    allowedAuthHosts: [
      'cloud.microsoft',
      'teams.cloud.microsoft',
      'teams.microsoft.com',
      'teams.live.com',
      'microsoft.com',
      'microsoftonline.com',
      'live.com',
      'office.com',
      'office365.com',
      'microsoft365.com',
      'sharepoint.com',
      'skype.com',
      'sfx.ms',
      'msecnd.net',
      ...COMMON_SSO_AUTH_HOSTS,
    ],
    stripElectronFromUA: true,
    defaultHibernationMinutes: 30,
    defaultMobileMode: 'mobile-responsive',
    suggestedNames: ['Teams công việc', 'Teams khách hàng'],
  },
  'google-drive': {
    id: 'google-drive',
    name: 'Google Drive',
    shortCode: 'GD',
    category: 'files',
    ssoProvider: 'google',
    defaultUrl: 'https://drive.google.com',
    accentColor: '#0F9D58',
    allowedAuthHosts: [
      'drive.google.com',
      'docs.google.com',
      'accounts.google.com',
      'google.com',
      ...COMMON_SSO_AUTH_HOSTS,
    ],
    stripElectronFromUA: true,
    defaultHibernationMinutes: 30,
    defaultMobileMode: 'mobile-responsive',
    suggestedNames: ['Drive công việc', 'Drive cá nhân'],
  },
  onedrive: {
    id: 'onedrive',
    name: 'OneDrive',
    shortCode: 'OD',
    category: 'files',
    ssoProvider: 'microsoft',
    defaultUrl: 'https://onedrive.live.com',
    accentColor: '#0364B8',
    allowedAuthHosts: [
      'onedrive.live.com',
      'onedrive.com',
      'sharepoint.com',
      'cloud.microsoft',
      'live.com',
      'microsoft.com',
      'microsoftonline.com',
      ...COMMON_SSO_AUTH_HOSTS,
    ],
    stripElectronFromUA: true,
    defaultHibernationMinutes: 30,
    defaultMobileMode: 'mobile-responsive',
    suggestedNames: ['OneDrive công việc', 'OneDrive cá nhân'],
  },
  slack: {
    id: 'slack',
    name: 'Slack',
    shortCode: 'SL',
    category: 'teamwork',
    defaultUrl: 'https://app.slack.com/client',
    accentColor: '#611F69',
    allowedAuthHosts: ['app.slack.com', 'slack.com', ...COMMON_SSO_AUTH_HOSTS],
    stripElectronFromUA: true,
    defaultHibernationMinutes: 30,
    defaultMobileMode: 'mobile-responsive',
    suggestedNames: ['Slack công ty', 'Slack cộng đồng'],
  },
  discord: {
    id: 'discord',
    name: 'Discord',
    shortCode: 'DC',
    category: 'teamwork',
    defaultUrl: 'https://discord.com/app',
    accentColor: '#5865F2',
    allowedAuthHosts: ['discord.com', 'discordapp.com', 'cdn.discordapp.com'],
    stripElectronFromUA: true,
    defaultHibernationMinutes: 30,
    defaultMobileMode: 'mobile-responsive',
    suggestedNames: ['Discord cộng đồng', 'Discord cá nhân'],
  },
  custom: {
    id: 'custom',
    name: 'Custom Web App',
    shortCode: 'WB',
    category: 'other',
    defaultUrl: 'https://example.com',
    accentColor: '#64748B',
    allowedAuthHosts: [...COMMON_SSO_AUTH_HOSTS],
    stripElectronFromUA: true,
    defaultHibernationMinutes: 30,
    defaultMobileMode: 'mobile-responsive',
    suggestedNames: ['Web nội bộ', 'Cổng công việc'],
  },
};

/**
 * Grouped catalog of all 16 built-in service recipes in Vietnamese category order.
 */
export const SERVICE_CATALOG_GROUPS: readonly ServiceCatalogGroup[] = [
  {
    id: 'messaging',
    label: 'Nhắn tin',
    recipes: [
      BUILT_IN_RECIPES.zalo,
      BUILT_IN_RECIPES.messenger,
      BUILT_IN_RECIPES.telegram,
      BUILT_IN_RECIPES.whatsapp,
      BUILT_IN_RECIPES.instagram,
      BUILT_IN_RECIPES['zalo-oa'],
    ],
  },
  {
    id: 'email',
    label: 'Email',
    recipes: [BUILT_IN_RECIPES.gmail, BUILT_IN_RECIPES.outlook],
  },
  {
    id: 'calendar-meet',
    label: 'Lịch và họp',
    recipes: [
      BUILT_IN_RECIPES['google-calendar'],
      BUILT_IN_RECIPES['google-meet'],
      BUILT_IN_RECIPES.teams,
    ],
  },
  {
    id: 'files',
    label: 'File',
    recipes: [BUILT_IN_RECIPES['google-drive'], BUILT_IN_RECIPES.onedrive],
  },
  {
    id: 'teamwork',
    label: 'Nhóm làm việc',
    recipes: [BUILT_IN_RECIPES.slack, BUILT_IN_RECIPES.discord],
  },
  {
    id: 'other',
    label: 'Khác',
    recipes: [BUILT_IN_RECIPES.custom],
  },
];

/**
 * Ordered flat catalog of all 16 available service recipes derived from `SERVICE_CATALOG_GROUPS`.
 */
export const SERVICE_CATALOG: readonly ServiceRecipe[] = SERVICE_CATALOG_GROUPS.flatMap(
  (group) => group.recipes,
);

/**
 * Official Android package IDs queried via Play-Store-compliant `<queries>` declarations
 * for same-phone native account discovery and linking.
 */
export const NATIVE_ANDROID_PACKAGES: Record<Exclude<RecipeId, 'custom'>, readonly string[]> = {
  zalo: ['com.zing.zalo'],
  telegram: [
    'org.telegram.messenger',
    'org.telegram.messenger.web',
    'org.thunderdog.challegram',
    'org.telegram.plus',
    'tw.nekomimi.nekogram',
  ],
  messenger: ['com.facebook.orca', 'com.facebook.katana'],
  whatsapp: ['com.whatsapp', 'com.whatsapp.w4b'],
  instagram: ['com.instagram.android'],
  'zalo-oa': ['com.zing.zalo'],
  gmail: ['com.google.android.gm'],
  outlook: ['com.microsoft.office.outlook'],
  'google-calendar': ['com.google.android.calendar'],
  'google-meet': ['com.google.android.apps.tachyon'],
  teams: ['com.microsoft.teams', 'com.azure.authenticator'],
  'google-drive': ['com.google.android.apps.docs'],
  onedrive: ['com.microsoft.skydrive'],
  discord: ['com.discord'],
  slack: ['com.Slack'],
};

/**
 * Validate whether a decoded QR string or redirect URI is an allowlisted native authentication
 * deep link safe to dispatch to an installed Android messenger or authenticator app.
 *
 * @param rawUri - Candidate deep-link or HTTPS remote-auth URL string.
 * @returns `true` if the URI matches an allowlisted native auth scheme or remote-auth endpoint.
 */
export function isAllowedNativeAuthDeepLink(rawUri: string): boolean {
  if (typeof rawUri !== 'string') {
    return false;
  }
  const trimmed = rawUri.trim();
  if (trimmed.length === 0 || trimmed.length > 4096) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    const protocol = parsed.protocol.toLowerCase();
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname.toLowerCase();

    if (protocol === 'tg:') {
      return host === 'login' || path.startsWith('/login') || trimmed.startsWith('tg://login');
    }
    if (
      protocol === 'zalo:' ||
      protocol === 'msauth:' ||
      protocol === 'msteams:' ||
      protocol === 'whatsapp:' ||
      protocol === 'fb-messenger:' ||
      protocol === 'slack:'
    ) {
      return true;
    }
    if (protocol === 'http:') {
      if ((host === 'zaloapp.com' || host.endsWith('.zaloapp.com')) && path.startsWith('/qr')) {
        return true;
      }
      return false;
    }
    if (protocol === 'https:') {
      if ((host === 'discord.com' || host === 'discordapp.com') && path.startsWith('/ra/')) {
        return true;
      }
      if (
        (host === 'zaloapp.com' || host.endsWith('.zaloapp.com')) &&
        (path.startsWith('/qr') || path.includes('qr'))
      ) {
        return true;
      }
      if (host === 'zalo.me' && (path.startsWith('/qr/') || path.startsWith('/s/'))) {
        return true;
      }
      if (host === 'id.zalo.me' && (path.includes('qr') || path.includes('loginqr'))) {
        return true;
      }
      if (host === 'wa.me' && path.startsWith('/settings/linked_devices')) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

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

/** Returns whether a parsed URL points to Facebook's web inbox or a conversation. */
export function isFacebookMessagesUrl(url: URL): boolean {
  return (
    url.protocol === 'https:' &&
    ['facebook.com', 'www.facebook.com', 'm.facebook.com'].includes(url.hostname) &&
    /^\/messages(?:\/|$)/i.test(url.pathname)
  );
}

const CANONICAL_RECIPE_HOST_MAP: ReadonlyArray<{
  recipeId: Exclude<RecipeId, 'custom'>;
  hosts: readonly string[];
}> = [
  { recipeId: 'zalo-oa', hosts: ['oa.zalo.me'] },
  { recipeId: 'zalo', hosts: ['chat.zalo.me'] },
  { recipeId: 'telegram', hosts: ['web.telegram.org'] },
  { recipeId: 'messenger', hosts: ['messenger.com', 'www.messenger.com'] },
  { recipeId: 'whatsapp', hosts: ['web.whatsapp.com'] },
  { recipeId: 'instagram', hosts: ['instagram.com', 'www.instagram.com'] },
  { recipeId: 'gmail', hosts: ['mail.google.com'] },
  {
    recipeId: 'outlook',
    hosts: ['outlook.office.com', 'outlook.live.com', 'outlook.cloud.microsoft'],
  },
  { recipeId: 'google-calendar', hosts: ['calendar.google.com'] },
  { recipeId: 'google-meet', hosts: ['meet.google.com'] },
  {
    recipeId: 'teams',
    hosts: ['teams.cloud.microsoft', 'teams.microsoft.com', 'teams.live.com'],
  },
  { recipeId: 'google-drive', hosts: ['drive.google.com', 'docs.google.com'] },
  { recipeId: 'onedrive', hosts: ['onedrive.live.com', 'onedrive.com'] },
  { recipeId: 'slack', hosts: ['app.slack.com', 'slack.com'] },
  { recipeId: 'discord', hosts: ['discord.com', 'discordapp.com'] },
];

/**
 * Infers the effective built-in recipe for a configured service instance, automatically
 * upgrading `custom` services whose URL points to a known platform (such as
 * `https://teams.cloud.microsoft`, `https://mail.google.com`, or `https://oa.zalo.me`)
 * so existing user configs immediately gain platform auth allowlists, badge detection,
 * and mobile display defaults.
 *
 * @param service - Service instance with `recipeId` and optional `url`.
 * @returns Effective `ServiceRecipe`.
 */
export function resolveEffectiveRecipe(
  service: Pick<ServiceInstance, 'recipeId'> & { url?: string },
): ServiceRecipe {
  if (service.recipeId !== 'custom') {
    return getRecipe(service.recipeId);
  }
  if (service.url && isSafeHttpUrl(service.url)) {
    try {
      const url = new URL(service.url);
      if (isFacebookMessagesUrl(url)) {
        return BUILT_IN_RECIPES.messenger;
      }
      const host = url.hostname.toLowerCase();
      for (const entry of CANONICAL_RECIPE_HOST_MAP) {
        if (entry.hosts.some((h) => host === h || host.endsWith(`.${h}`))) {
          return BUILT_IN_RECIPES[entry.recipeId];
        }
      }
    } catch {
      // Fall back to custom recipe.
    }
  }
  return BUILT_IN_RECIPES.custom;
}

/**
 * Resolve the effective Android mobile display mode for a configured service instance.
 *
 * @param service - Service instance or recipe reference.
 * @returns Concrete `ResolvedMobileDisplayMode` (`'mobile-responsive'`, `'desktop-focus'`,
 *   or `'desktop-pan'`).
 */
export function resolveMobileDisplayMode(
  service: Pick<ServiceInstance, 'recipeId' | 'mobileDisplayMode'> & { url?: string },
): ResolvedMobileDisplayMode {
  if (service.mobileDisplayMode && service.mobileDisplayMode !== 'auto') {
    return service.mobileDisplayMode;
  }
  return resolveEffectiveRecipe(service).defaultMobileMode;
}

/**
 * Sanitizes an identifier for safe inclusion in an Electron session partition name.
 *
 * @param rawId - Raw workspace or session profile identifier.
 * @returns Partition-safe identifier string.
 */
function safePartitionId(rawId: string): string {
  const cleaned = rawId.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  return cleaned.length > 0 ? cleaned : 'default';
}

/**
 * Resolves the Electron session partition string for a service instance based on its
 * `profileMode` and optional `profileId`, staying 100% backward-compatible with
 * `persist:service_<id>` for private/default services.
 *
 * @param service - Service descriptor containing id, workspaceId, and optional profile fields.
 * @returns Persistent Electron partition string.
 */
export function resolveServicePartition(
  service: Pick<ServiceInstance, 'id' | 'workspaceId' | 'profileMode' | 'profileId'>,
): string {
  if (service.profileMode === 'workspace-shared') {
    return `persist:profile_ws_${safePartitionId(service.workspaceId)}`;
  }
  if (
    service.profileMode === 'custom-profile' &&
    typeof service.profileId === 'string' &&
    service.profileId.trim().length > 0
  ) {
    return `persist:profile_${safePartitionId(service.profileId)}`;
  }
  return `persist:service_${service.id}`;
}

/**
 * Resolves the effective ProxyConfig for a service instance, delegating to its assigned
 * `SessionProfile` when using `custom-profile` mode.
 *
 * @param service - Service descriptor containing profile and direct proxy settings.
 * @param profiles - Configured session profiles list from AppConfig.
 * @returns Effective ProxyConfig or undefined when direct/unconfigured.
 */
export function resolveEffectiveProxy(
  service: Pick<ServiceInstance, 'profileMode' | 'profileId' | 'proxy'>,
  profiles?: readonly SessionProfile[],
): ProxyConfig | undefined {
  if (service.profileMode === 'custom-profile' && service.profileId) {
    return profiles?.find((profile) => profile.id === service.profileId)?.proxy;
  }
  return service.proxy;
}

const TIME_HH_MM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * Parses a strict `HH:mm` 24-hour time string into minutes since midnight.
 *
 * @param value - Candidate time string.
 * @returns Minutes since midnight (`0..1439`), or `null` if malformed.
 */
function parseTimeToMinutes(value: string): number | null {
  const match = TIME_HH_MM_REGEX.exec(value);
  if (!match) {
    return null;
  }
  return Number.parseInt(match[1], 10) * 60 + Number.parseInt(match[2], 10);
}

/**
 * Evaluates whether a workspace is currently in quiet hours based on its manual focus
 * override and optional recurring weekly work schedule. Supports both daytime spans
 * (`08:30`–`18:00`) and overnight spans (`22:00`–`06:00`). Returns `true` when outside
 * active work hours.
 *
 * @param workspace - Workspace with optional `workSchedule` and `focusOverride`.
 * @param now - Optional current Date override for deterministic evaluation.
 * @returns `true` if the workspace is in quiet hours; `false` when active.
 */
export function isWorkspaceInQuietHours(
  workspace: Pick<Workspace, 'workSchedule' | 'focusOverride'>,
  now: Date = new Date(),
): boolean {
  if (workspace.focusOverride === 'force-active') {
    return false;
  }
  if (workspace.focusOverride === 'force-quiet') {
    return true;
  }
  const schedule = workspace.workSchedule;
  if (!schedule?.enabled) {
    return false;
  }

  const startMin = parseTimeToMinutes(schedule.startTime);
  const endMin = parseTimeToMinutes(schedule.endTime);
  if (startMin === null || endMin === null) {
    return false;
  }

  const activeDays = new Set(schedule.days);
  const day = now.getDay();
  const curMin = now.getHours() * 60 + now.getMinutes();

  if (startMin === endMin) {
    return !activeDays.has(day);
  }

  if (startMin < endMin) {
    const isActive = activeDays.has(day) && curMin >= startMin && curMin < endMin;
    return !isActive;
  }

  // Overnight span (e.g. 22:00 -> 06:00): active on `day` at/after startTime,
  // or before endTime when the previous day was an active workday.
  const prevDay = (day + 6) % 7;
  const isActive =
    (activeDays.has(day) && curMin >= startMin) || (activeDays.has(prevDay) && curMin < endMin);
  return !isActive;
}

/**
 * Zod schema validating RecipeId literals.
 */
export const RecipeIdSchema = z.enum([
  'zalo',
  'telegram',
  'messenger',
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

/**
 * Zod schema validating RecipeCategoryId literals.
 */
export const RecipeCategoryIdSchema = z.enum([
  'messaging',
  'email',
  'calendar-meet',
  'files',
  'teamwork',
  'other',
]);

/**
 * Zod schema validating MobileDisplayMode values.
 */
export const MobileDisplayModeSchema = z.enum([
  'auto',
  'mobile-responsive',
  'desktop-focus',
  'desktop-pan',
]);

/**
 * Zod schema validating DesktopPaneMode values.
 */
export const DesktopPaneModeSchema = z.enum(['auto', 'compact', 'desktop']);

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
 * Zod schema validating ServiceProfileMode values.
 */
export const ServiceProfileModeSchema = z.enum(['private', 'workspace-shared', 'custom-profile']);

/**
 * Zod schema validating ProxyProtocol values.
 */
export const ProxyProtocolSchema = z.enum(['http', 'https', 'socks4', 'socks5']);

/**
 * Zod schema validating ProxyConfig definitions.
 */
export const ProxyConfigSchema = z
  .object({
    mode: z.enum(['direct', 'custom']),
    protocol: ProxyProtocolSchema,
    host: z.string().trim().max(255),
    port: z.number().int().min(0).max(65535),
    username: z.string().max(256).optional(),
    password: z.string().max(256).optional(),
    bypassList: z.string().max(2048).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.mode === 'custom') {
      if (val.host.length === 0 || /[\s;,\r\n]/.test(val.host)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['host'],
          message: 'Custom proxy host must be non-empty without whitespace or semicolons',
        });
      }
      if (val.port < 1) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['port'],
          message: 'Custom proxy port must be between 1 and 65535',
        });
      }
    }
    if (val.bypassList && /[\r\n]/.test(val.bypassList)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['bypassList'],
        message: 'Proxy bypass list must not contain newlines',
      });
    }
  });

/**
 * Zod schema validating a reusable SessionProfile.
 */
export const SessionProfileSchema = z.object({
  id: z.string().min(1).max(128),
  name: z.string().trim().min(1).max(64),
  color: z.string().trim().min(1).max(32).optional(),
  proxy: ProxyConfigSchema.optional(),
});

/**
 * Zod schema validating a WorkspaceSchedule.
 */
export const WorkspaceScheduleSchema = z.object({
  enabled: z.boolean(),
  days: z.array(z.number().int().min(0).max(6)),
  startTime: z.string().regex(TIME_HH_MM_REGEX, 'startTime must be HH:mm'),
  endTime: z.string().regex(TIME_HH_MM_REGEX, 'endTime must be HH:mm'),
  suppressNotifications: z.boolean(),
  hideBadges: z.boolean(),
});

/**
 * Zod schema validating WorkspaceFocusOverride values.
 */
export const WorkspaceFocusOverrideSchema = z.enum(['auto', 'force-active', 'force-quiet']);

/**
 * Zod schema validating TileLayoutPreset values.
 */
export const TileLayoutPresetSchema = z.enum([
  'single',
  '2-col',
  '2-row',
  '3-col',
  'main-left-2',
  'main-right-2',
  '2-top-1-bottom',
]);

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
  mobileDisplayMode: MobileDisplayModeSchema.optional(),
  desktopPaneMode: DesktopPaneModeSchema.optional(),
  profileMode: ServiceProfileModeSchema.optional(),
  profileId: z.string().min(1).max(128).nullable().optional(),
  proxy: ProxyConfigSchema.optional(),
  disableInternalRouting: z.boolean().optional(),
  accentColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  iconDataUrl: z
    .string()
    .max(131_072)
    .refine(
      (value) =>
        /^data:image\/(png|x-icon|vnd\.microsoft\.icon|svg\+xml|jpeg|webp|gif);base64,/.test(value),
      {
        message: 'Service icon must be an image data URL',
      },
    )
    .optional(),
  notificationSound: z.enum(['default', 'chime', 'pop', 'ding', 'soft', 'none']).optional(),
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
  tileLayout: TileLayoutPresetSchema.optional(),
  tertiaryServiceId: z.string().min(1).nullable().optional(),
  secondarySplitRatio: z.number().finite().min(0.2).max(0.8).optional(),
  workSchedule: WorkspaceScheduleSchema.optional(),
  focusOverride: WorkspaceFocusOverrideSchema.optional(),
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
 * Zod schema validating persisted NotificationRecord entries.
 */
export const NotificationRecordSchema = z.object({
  id: z.string().min(1).max(128),
  serviceId: z.string().min(1).max(128),
  workspaceId: z.string().min(1).max(128),
  serviceName: z.string().min(1).max(100),
  title: z.string().min(1).max(200),
  body: z.string().max(500),
  timestamp: z.string().min(1),
  read: z.boolean(),
});

/**
 * Zod schema validating SensitivePermissionType literals.
 */
export const SensitivePermissionTypeSchema = z.enum(['media', 'clipboard-read', 'display-capture']);

/**
 * Zod schema validating OriginPermissionDecision literals.
 */
export const OriginPermissionDecisionSchema = z.enum(['allow', 'deny']);

/**
 * Zod schema validating persisted per-origin sensitive permission records.
 */
export const OriginPermissionRecordSchema = z.object({
  origin: z.string().refine(isSafeHttpUrl, {
    message: 'Permission origin must be a valid HTTP(S) URL origin',
  }),
  permission: SensitivePermissionTypeSchema,
  decision: OriginPermissionDecisionSchema,
  updatedAt: z.string().min(1),
});

/**
 * Zod schema validating SmartHibernationSettings.
 */
export const SmartHibernationSettingsSchema = z.object({
  enabled: z.boolean(),
  defaultIdleMinutes: z.number().int().min(1).max(1440),
  exemptRecipeIds: z.array(RecipeIdSchema),
  exemptServiceIds: z.array(z.string().min(1).max(128)),
  protectUnreadDirect: z.boolean(),
  memoryLimitMb: z.number().int().min(0).max(65536).optional(),
  sleepInTrayMinutes: z.number().int().min(0).max(1440).optional(),
});

/**
 * Zod schema validating AppSettings.
 */
export const AppSettingsSchema = z.object({
  language: z.enum(['en', 'vi']).optional(),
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
  lanSyncEnabled: z.boolean().optional(),
  smartHibernation: SmartHibernationSettingsSchema.optional(),
  autoCheckUpdates: z.boolean().optional(),
  internalUrlRoutingEnabled: z.boolean().optional(),
  globalCaptureEnabled: z.boolean().optional(),
  globalCaptureHotkey: z.string().trim().min(1).max(64).optional(),
  sidebarCollapsed: z.boolean().optional(),
  splitHintDismissed: z.boolean().optional(),
  onboardingCompleted: z.boolean().optional(),
  taskbarBadgeEnabled: z.boolean().optional(),
  flashOnNewMessage: z.boolean().optional(),
  autoReloadOnReconnect: z.boolean().optional(),
  startupLoadMode: z.enum(['visible', 'main', 'none']).optional(),
});

/**
 * Zod schema validating the full persisted AppConfig document.
 */
export const AppConfigSchema = z.object({
  version: z.literal(1),
  activeWorkspaceId: z.string().min(1),
  workspaces: z.array(WorkspaceSchema).min(1),
  services: z.array(ServiceInstanceSchema),
  profiles: z.array(SessionProfileSchema).optional(),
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
 * Validate whether a host string is a safe private/LAN IPv4 address
 * (RFC-1918, loopback, or Tailscale CGNAT).
 *
 * @param host - Candidate IPv4 address string.
 * @returns `true` if the host is a valid private/LAN IPv4 literal.
 */
export function isPrivateLanHost(host: string): boolean {
  if (typeof host !== 'string') {
    return false;
  }
  const trimmed = host.trim();
  const match = trimmed.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) {
    return false;
  }
  const octets = [match[1], match[2], match[3], match[4]].map((part) => Number.parseInt(part, 10));
  if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b] = octets;
  if (a === 10 || a === 127) {
    return true;
  }
  if (a === 192 && b === 168) {
    return true;
  }
  if (a === 172 && b >= 16 && b <= 31) {
    return true;
  }
  if (a === 100 && b >= 64 && b <= 127) {
    return true;
  }
  return false;
}

/**
 * Zod schema validating Desktop ↔ Android LAN QR pairing payloads.
 */
export const LanPairingPayloadSchema = z.object({
  format: z.literal('onechat-lan-pair'),
  version: z.literal(1),
  host: z.string().refine(isPrivateLanHost, {
    message: 'LAN pairing host must be a private LAN or Tailscale IPv4 address',
  }),
  hosts: z.array(z.string().refine(isPrivateLanHost)).min(1),
  port: z.number().int().min(1).max(65535),
  token: z.string().regex(/^[a-f0-9]{32,128}$/i, 'Invalid LAN pairing token'),
  certFingerprintSha256: z
    .string()
    .regex(/^[a-f0-9]{64}$/i, 'Certificate fingerprint must be 64 hex chars'),
  deviceName: z.string().trim().min(1).max(100),
  expiresAt: z.string().min(1),
});

/**
 * Zod schema validating LAN upload requests from Android to Desktop Shared Shelf.
 */
export const LanUploadPayloadSchema = z.object({
  fileName: z
    .string()
    .trim()
    .min(1)
    .max(240)
    .refine((name) => !name.includes('..') && !/[/\\]/.test(name), {
      message: 'File name must be a plain basename without path separators',
    }),
  mimeType: z.string().trim().min(1).max(128),
  dataBase64: z.string().min(1).max(36_000_000),
  sourceName: z.string().trim().min(1).max(100).optional(),
});

/**
 * Zod schema validating live login QR / pairing-code snapshots relayed over LAN Sync.
 */
export const DesktopLoginQrSnapshotSchema = z.object({
  ok: z.boolean(),
  serviceId: z.string().min(1).max(128),
  recipeId: RecipeIdSchema,
  serviceName: z.string().trim().min(1).max(100),
  qrImageDataUrl: z
    .string()
    .max(12_000_000)
    .refine((val) => val.startsWith('data:image/'), {
      message: 'qrImageDataUrl must be a data:image/ URI',
    })
    .optional(),
  pairingCode: z.string().trim().min(1).max(32).optional(),
  pageUrl: z.string().refine(isSafeHttpUrl).optional(),
  capturedAt: z.string().min(1),
  error: z.string().max(500).optional(),
});

/**
 * Zod schema validating LocalSearchEntityType literals.
 */
export const LocalSearchEntityTypeSchema = z.enum(['notification', 'snippet', 'shelf', 'message']);

/**
 * Zod schema validating LocalSearchHit items returned by SQLite FTS5 queries.
 */
export const LocalSearchHitSchema = z.object({
  entityType: LocalSearchEntityTypeSchema,
  entityId: z.string().min(1).max(256),
  serviceId: z.string().min(1).max(128).nullable(),
  title: z.string().max(300),
  preview: z.string().max(1000),
  sourceLabel: z.string().max(128),
  timestamp: z.string().min(1),
  score: z.number().finite(),
});

/**
 * Zod schema validating BroadcastShelfResult payloads.
 */
export const BroadcastShelfResultSchema = z.object({
  ok: z.boolean(),
  deliveredServiceIds: z.array(z.string().min(1).max(128)),
  failedServiceIds: z.array(z.string().min(1).max(128)),
  error: z.string().max(500).optional(),
});

/**
 * Zod schema validating supported NativeConnectorId literals.
 */
export const NativeConnectorIdSchema = z.enum([
  'telegram',
  'slack',
  'discord',
  'microsoft-graph',
  'google',
]);

/**
 * Zod schema validating NativeConnectorAuthStep literals.
 */
export const NativeConnectorAuthStepSchema = z.enum([
  'none',
  'telegram-code',
  'telegram-password',
  'oauth-browser',
]);

/**
 * Zod schema validating NativeConnectorStatus snapshots.
 */
export const NativeConnectorStatusSchema = z.object({
  connectorId: NativeConnectorIdSchema,
  state: z.enum(['disconnected', 'connecting', 'connected', 'error']),
  accountLabel: z.string().min(1).max(200).nullable(),
  username: z.string().min(1).max(100).nullable(),
  linkedServiceId: z.string().min(1).max(128).nullable(),
  lastSyncAt: z.string().min(1).nullable(),
  error: z.string().max(500).nullable(),
  authStep: NativeConnectorAuthStepSchema.optional(),
});

/**
 * Zod schema validating Telegram connector connection input.
 */
export const TelegramConnectorConfigInputSchema = z.object({
  mode: z.enum(['bot', 'mtproto']).optional(),
  botToken: z.string().trim().min(1).max(256).optional(),
  apiBaseUrl: z
    .string()
    .trim()
    .refine(isSafeHttpUrl, { message: 'Telegram apiBaseUrl must be a valid HTTP(S) URL' })
    .optional(),
  linkedServiceId: z.string().trim().min(1).max(128).nullable().optional(),
  apiId: z.number().int().positive().optional(),
  apiHash: z.string().trim().min(1).max(128).optional(),
  sessionString: z.string().trim().min(1).max(4096).optional(),
  phoneNumber: z.string().trim().min(1).max(32).optional(),
  phoneCode: z.string().trim().min(1).max(32).optional(),
  password: z.string().min(1).max(256).optional(),
});

/**
 * Zod schema validating Slack connector connection input.
 */
export const SlackConnectorConfigInputSchema = z.object({
  token: z.string().trim().min(1).max(512),
  appToken: z.string().trim().min(1).max(512).optional(),
  linkedServiceId: z.string().trim().min(1).max(128).nullable().optional(),
});

/**
 * Zod schema validating Discord connector connection input.
 */
export const DiscordConnectorConfigInputSchema = z.object({
  botToken: z.string().trim().min(1).max(512),
  channelIds: z.array(z.string().trim().min(1).max(128)).optional(),
  linkedServiceId: z.string().trim().min(1).max(128).nullable().optional(),
});

/**
 * Zod schema validating Microsoft Graph connector connection input.
 */
export const MicrosoftGraphConnectorConfigInputSchema = z.object({
  clientId: z.string().trim().min(1).max(256).optional(),
  tenantId: z.string().trim().min(1).max(256).optional(),
  linkedServiceId: z.string().trim().min(1).max(128).nullable().optional(),
});

/**
 * Zod schema validating Google connector connection input.
 */
export const GoogleConnectorConfigInputSchema = z.object({
  clientId: z.string().trim().min(1).max(256).optional(),
  clientSecret: z.string().trim().min(1).max(256).optional(),
  linkedServiceId: z.string().trim().min(1).max(128).nullable().optional(),
});

/**
 * Zod schema validating interactive connector auth step payloads.
 */
export const ConnectorAuthStepInputSchema = z.object({
  code: z.string().trim().min(1).max(64).optional(),
  password: z.string().min(1).max(256).optional(),
});

/**
 * Zod schema validating NativeChatThread summaries.
 */
export const NativeChatThreadSchema = z.object({
  chatId: z.string().min(1).max(128),
  connectorId: NativeConnectorIdSchema,
  title: z.string().min(1).max(200),
  unreadCount: z.number().int().min(0),
  lastMessagePreview: z.string().max(500),
  lastTimestamp: z.string().min(1),
});

/**
 * Zod schema validating normalized NativeChatMessage entries.
 */
export const NativeChatMessageSchema = z.object({
  id: z.string().min(1).max(256),
  connectorId: NativeConnectorIdSchema,
  chatId: z.string().min(1).max(128),
  chatTitle: z.string().min(1).max(200),
  senderName: z.string().min(1).max(200),
  text: z.string().max(10_000),
  timestamp: z.string().min(1),
  outgoing: z.boolean(),
});

/**
 * Resolves the shell UI language from OS / browser preferred locales (e.g. `vi-VN` → `vi`).
 *
 * @param locales - Ordered preferred locale tags.
 * @returns `vi` when the first recognised locale is Vietnamese, otherwise `en`.
 */
export function resolveLanguageFromLocales(
  locales: ReadonlyArray<string | null | undefined>,
): 'en' | 'vi' {
  for (const locale of locales) {
    if (typeof locale !== 'string' || locale.trim() === '') {
      continue;
    }
    return locale.trim().toLowerCase().startsWith('vi') ? 'vi' : 'en';
  }
  return 'en';
}

/** Options for {@link createDefaultConfig}. */
export interface DefaultConfigOptions {
  /** UI language for a brand-new install; localizes default workspace names and snippets. */
  language?: 'en' | 'vi';
  /** Marks the config as a first-run install so the welcome flow is shown (default false). */
  firstRun?: boolean;
}

/**
 * Create a fresh, schema-valid default AppConfig for first-time initialization or recovery.
 *
 * @param options - Optional language and first-run flags.
 * @returns Newly allocated default AppConfig instance.
 */
export function createDefaultConfig(options: DefaultConfigOptions = {}): AppConfig {
  const now = new Date().toISOString();
  const language = options.language ?? 'en';
  const isVi = language === 'vi';
  return {
    version: 1,
    activeWorkspaceId: 'ws-work',
    workspaces: [
      {
        id: 'ws-work',
        name: isVi ? 'Công việc' : 'Work',
        icon: '💼',
        isMuted: false,
        order: 0,
        activeServiceId: 'svc-zalo-work',
        splitServiceId: null,
        splitRatio: 0.5,
      },
      {
        id: 'ws-personal',
        name: isVi ? 'Cá nhân' : 'Personal',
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
        id: 'svc-teams-work',
        workspaceId: 'ws-work',
        recipeId: 'teams',
        name: 'Microsoft Teams',
        url: BUILT_IN_RECIPES.teams.defaultUrl,
        customCss: '',
        isMuted: false,
        audioMuted: false,
        zoomFactor: 1,
        hibernationMinutes: BUILT_IN_RECIPES.teams.defaultHibernationMinutes,
        order: 2,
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
        title: isVi ? 'Quay lại ngay' : 'Be right back',
        content: isVi
          ? 'Mình đang xử lý, vài phút nữa sẽ phản hồi nhé!'
          : 'On it—will follow up in a few minutes!',
        order: 0,
      },
      {
        id: 'snip-thanks',
        title: isVi ? 'Cảm ơn nhanh' : 'Quick thanks',
        content: isVi ? 'Cảm ơn bạn, mình đã nhận được!' : 'Thanks for the update, received!',
        order: 1,
      },
    ],
    settings: {
      language,
      theme: 'system',
      globalDnd: false,
      dndUntil: null,
      minimizeToTray: true,
      launchOnStartup: false,
      spellcheckEnabled: true,
      autoSubfolderDownloads: true,
      appLockEnabled: false,
      autoLockMinutes: 15,
      lanSyncEnabled: false,
      smartHibernation: {
        enabled: true,
        defaultIdleMinutes: 30,
        exemptRecipeIds: [],
        exemptServiceIds: [],
        protectUnreadDirect: false,
      },
      autoCheckUpdates: true,
      internalUrlRoutingEnabled: true,
      globalCaptureEnabled: false,
      globalCaptureHotkey: 'CommandOrControl+Shift+A',
      taskbarBadgeEnabled: true,
      flashOnNewMessage: true,
      autoReloadOnReconnect: true,
      ...(options.firstRun ? { onboardingCompleted: false } : {}),
    },
  };
}

/**
 * Result of focusing a target service inside a workspace while preserving active split
 * and 3-pane tiling layouts whenever possible.
 */
export interface FocusedWorkspaceLayout {
  workspace: Workspace;
  primaryId: string | null;
  secondaryId: string | null;
  tertiaryId: string | null;
}

/**
 * Resolves the updated workspace and active pane IDs when jumping to or focusing a service
 * (for example, from an OS notification toast, notification drawer, or routed URL).
 * If the target service is already visible in any active pane of the workspace, the existing
 * split/3-pane layout is preserved intact so sibling panes are never hidden or blanked.
 *
 * @param workspace - Target workspace containing the service.
 * @param serviceId - Target service ID to bring into view and focus.
 * @returns Updated workspace plus resolved primary, secondary, and tertiary pane IDs.
 */
export function focusServiceInWorkspace(
  workspace: Workspace,
  serviceId: string,
): FocusedWorkspaceLayout {
  const layout: TileLayoutPreset =
    workspace.tileLayout ?? (workspace.splitServiceId ? '2-col' : 'single');
  const isThreePane =
    layout === '3-col' ||
    layout === 'main-left-2' ||
    layout === 'main-right-2' ||
    layout === '2-top-1-bottom';
  const currentSecondary = layout === 'single' ? null : (workspace.splitServiceId ?? null);
  const currentTertiary = isThreePane ? (workspace.tertiaryServiceId ?? null) : null;

  const isAlreadyVisible =
    workspace.activeServiceId === serviceId ||
    currentSecondary === serviceId ||
    currentTertiary === serviceId;

  if (isAlreadyVisible) {
    return {
      workspace,
      primaryId: workspace.activeServiceId,
      secondaryId: currentSecondary,
      tertiaryId: currentTertiary,
    };
  }

  const nextWorkspace: Workspace = {
    ...workspace,
    activeServiceId: serviceId,
  };
  return {
    workspace: nextWorkspace,
    primaryId: serviceId,
    secondaryId: currentSecondary,
    tertiaryId: currentTertiary,
  };
}

declare global {
  interface Window {
    onechat?: OneChatApi;
  }
}
