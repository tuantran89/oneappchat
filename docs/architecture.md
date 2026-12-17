# OneChatApp Architecture

## 1. Monorepo Layout

```text
onechatapp/
├── packages/
│   └── shared/                 # @onechat/shared: types, recipes, badge detectors, IPC, LAN schemas
├── apps/
│   ├── desktop/                # @onechat/desktop: Windows Electron shell
│   │   ├── electron.vite.config.ts
│   │   ├── electron-builder.yml
│   │   ├── src/
│   │   │   ├── main/           # Electron main, ViewManager, CF_HDROP shelf, HTTPS LanSyncServer
│   │   │   ├── preload/        # Sandboxed preloads (shell.ts, service.ts)
│   │   │   └── renderer/       # Desktop React 18 + Tailwind + Zustand UI
│   │   └── e2e/                # Playwright Electron E2E suite
│   └── mobile/                 # @onechat/mobile: Android & Foldable app (io.onechatapp.mobile)
│       ├── capacitor.config.ts
│       ├── src/                # Touch-first React 18 + Tailwind + Zustand shell & jsQR scanner
│       └── android/            # Kotlin native engine (API 35, sideload APK & playstore AAB flavors)
├── scripts/
│   ├── setup-android-sdk.ps1   # Headless Android SDK (API 35) bootstrapper onto D:\Android\Sdk
│   └── build-android.ps1       # Automated debug APK, signed release APK, and Play Store AAB builder
└── docs/
    └── architecture.md
```

## 2. Desktop Process & Security Boundaries (`apps/desktop`)

```mermaid
flowchart LR
  subgraph Main["Electron Main Process"]
    CS["ConfigStore (Zod + atomic write)"]
    VM["ViewManager (WebContentsView + Preview Capture)"]
    SH["ClipboardBridge (CF_HDROP + drag)"]
    LAN["LanSyncServer (ECDSA P-256 HTTPS + QR)"]
    SEC["SecurityManager (scrypt PIN)"]
    CONN["ConnectorRegistry (5 Native Providers)"]
  end

  subgraph Shell["Shell Renderer (React + Zustand)"]
    UI["Titlebar Workspace Bar, 200px Collapsible/Draggable Sidebar, Compact Pane Engine & Frozen-Preview Overlays"]
    SP["preload/shell.ts (window.onechat)"]
  end

  subgraph Services["Isolated Service WebContentsViews (16-Recipe Grouped Catalog)"]
    V1["Zalo / Zalo OA / Messenger / Instagram (persist:service-*)"]
    V2["Gmail / Outlook / Calendar / Meet / Teams / Drive / OneDrive"]
    SVP["preload/service.ts (Badge + Nonce Guard)"]
  end

  UI <--> SP
  SP <-->|Whitelisted IPC_CHANNELS| Main
  V1 --- SVP
  V2 --- SVP
  SVP -->|service:badge / service:notification| Main
```

### Key Desktop Shell & Shared Contract Architecture (`packages/shared` & `apps/desktop`)
- **Titlebar Workspace Bar & 200px Collapsible/Draggable Sidebar**: Top custom titlebar houses workspace switchers and status controls, paired with a `200px` sidebar (`AppSettings.sidebarCollapsed`) supporting drag-and-drop service reordering and quick collapse to maximize chat real estate.
- **Docked Productivity Drawers & Flash-Free Overlays**: `SharedShelfDrawer`, `SnippetsDrawer`, and `NotificationDrawer` / `API Inbox` dock cleanly beside `ChatViewport` so live `WebContentsView` chats remain interactive with zero teardown lag. True overlays (`Ctrl+K`, Settings, Catalog, Popovers, Privacy Blur) deduplicate suspension syncs, capture fast JPEG (`toJPEG(75)`) preview snapshots, preserve hidden view bounds to avoid Chromium reflows, and clear snapshots only after live views restore.
- **Silky Split-Pane Tiling & Cold-Load Feedback**: `ChatViewport` coalesces resize/drag bounds through `requestAnimationFrame`, updates split ratios live in memory while persisting once on `mouseup`, pairs theme-matched `WebContentsView` backgrounds with a non-occluded toolbar loading indicator, and uses responsive `<700px` compact panes (`desktopPaneMode`: `'auto' | 'compact' | 'desktop'`) without clipping composers.
- **Full Browser-Parity Call, Audio & Screen Sharing (`DisplayMediaManager` & `security.ts`)**: Service sessions register `setDisplayMediaRequestHandler` backed by `desktopCapturer` and an overlay-safe `DisplayMediaPickerModal` (Screens & Windows thumbnails + Windows `'loopback'` system audio), grant `'speaker-selection'`, `'screen-wake-lock'`, and `'persistent-storage'` for HTTPS origins, preserve in-session `media` device enumeration after `"Allow Once"`, and open non-OAuth call popouts in resizable `1080×720` windows.
- **16-Recipe Grouped Catalog (`SERVICE_CATALOG_GROUPS`)**: Organizes 16 built-in recipes across 6 Vietnamese categories (`Nhắn tin`, `Email`, `Lịch và họp`, `File`, `Nhóm làm việc`, `Khác`) with `ssoProvider` metadata (`'google' | 'microsoft'`), Vietnamese `suggestedNames`, defensive badge detectors, and cross-service URL routing.
- **5-Provider Native `ConnectorRegistry`**: Extends native protocol connectors across `telegram` (Bot API + interactive MTProto `telegram-code` / `telegram-password` auth steps), `slack`, `discord`, `microsoft-graph`, and `google` (`oauth-browser` step) via unified `CONNECTORS_CONNECT` and `CONNECTORS_AUTH_STEP` IPC channels.

## 3. Android Multi-Profile Engine & Google Play Flavors (`apps/mobile`)

```mermaid
flowchart TB
  subgraph MobileReact["Capacitor 6 Shell WebView (React 18 + Zustand)"]
    MTop["MobileHeader (Workspace Pill, Focus/Desktop Mode, Shelf, LAN QR)"]
    MDock["BottomServiceDock (Multi-Account Tabs + Badges)"]
    MSheets["Suspended Overlays (Shelf, LAN Sync, Snippets, Catalog, Lock)"]
  end

  subgraph KotlinNative["Kotlin Native Engine (io.onechatapp.mobile)"]
    Pool["ServiceWebViewPool (1-Pane / 2-Pane Split FrameLayout + IME Insets)"]
    Prof["Jetpack WebKit ProfileStore (service_<id> isolated cookies/IndexedDB)"]
    Chooser["ShelfAndChooserManager (ACTION_SEND + 1-Tap onShowFileChooser)"]
    PinSsl["LanSyncClient (SHA-256 Certificate-Pinned HTTPS)"]
    SecNotif["SecurityAndNotificationManager (PBKDF2 PIN + BiometricPrompt + FLAG_SECURE)"]
  end

  MobileReact <-->|OneChatEnginePlugin| KotlinNative
  Pool --> Prof
```

### Key Android Engineering Controls
- **True Multi-Account Cookie Isolation**: Uses `androidx.webkit:webkit:1.12.1` (`WebViewFeature.MULTI_PROFILE` + `WebViewCompat.setProfile`) so each `ServiceInstance` owns an isolated profile jar.
- **Adaptive Mobile Responsive, Desktop Pan & Focus**: Defaults every service to `mobile-responsive` (`useWideViewPort` + `loadWithOverviewMode` with native `<meta name="viewport">` preservation), strips `; wv` from User-Agents, prevents app-download marketing redirects on desktop-gated web messengers (`chat.zalo.me`, `web.whatsapp.com`, `messenger.com`, `teams.cloud.microsoft`), and lets users switch in-place to `desktop-pan` (`1280px` pinch-zoom) or `desktop-focus` (single-column chat pane).
- **1-Tap Cross-Chat File Forwarding**: Long-pressing chat images or sharing from Android Gallery (`Intent.ACTION_SEND`) stores files in `filesDir/shelf` via `FileProvider`. Arming a shelf item satisfies the next `WebChromeClient.onShowFileChooser` callback in 1 tap without opening folder pickers, falling back cleanly to Android SAF (`ACTION_OPEN_DOCUMENT`) with zero `READ_MEDIA_*` / `MANAGE_EXTERNAL_STORAGE` permissions.
- **Dual Gradle Flavors (`sideload` vs `playstore`)**:
  - `sideload` (`assembleSideloadDebug` / `assembleSideloadRelease` → `.apk`): Includes optional `KeepAliveSyncService` foreground notification helper.
  - `playstore` (`bundlePlaystoreRelease` → `.aab`): Targets **Android 15 (`targetSdk = 35`)**, 16 KB page-size safe (zero custom C++ JNI `.so` binaries), `cleartextTrafficPermitted="false"`, zero `FOREGROUND_SERVICE_*` permissions, and Play-compliant workspace template onboarding.
- **Same-Phone & PC ↔ Phone Native App Account Linking (`NativeAppLinkManager`)**: Uses Play-compliant `<queries>` package visibility (zero `QUERY_ALL_PACKAGES`), `WebView.draw(Canvas)` + `jsQR` offline QR decoding (`tg://login?token=...`, `discord.com/ra/...`), 2-minute auto-cleaned scoped `MediaStore` Gallery QR handoff for Zalo (zero storage permissions), WhatsApp 8-character phone pairing, whitelisted `msauth://` SSO broker redirects, and TLS-pinned LAN `/api/lan/login-qr/:serviceId` PC login approval from the phone.

## 4. TLS Certificate-Pinned PC ↔ Android LAN Sync

1. Clicking **Start LAN QR Pairing** in Desktop generates an ephemeral self-signed **X.509 v3 ECDSA P-256** TLS certificate in pure Node `crypto`, binds `node:https` on a random port, and encodes `{ host, hosts, port, token, certFingerprintSha256, expiresAt }` into an SVG QR code.
2. Android scans the QR code (or pastes the pairing payload) and establishes an `HttpsURLConnection` using a custom `X509TrustManager` that verifies `SHA-256(serverCert.encoded) === certFingerprintSha256` alongside `Authorization: Bearer <token>`.
3. Even on shared Wi-Fi or Tailscale (`100.64.0.0/10`), all workspace configs and Shared Media Shelf transfers remain end-to-end TLS-encrypted without requiring `usesCleartextTraffic="true"` or external cloud servers.
