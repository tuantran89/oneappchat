# OneChatApp

OneChatApp is a unified Desktop (Windows Electron) and Mobile/Foldable (Android `io.onechatapp.mobile`) messaging and productivity workspace built with TypeScript, React 18, Tailwind CSS, Zustand, Electron `WebContentsView`, and Capacitor 6 + Jetpack WebKit `ProfileStore`. It brings 16 grouped built-in recipes—Zalo, Zalo OA, Messenger, Telegram, WhatsApp, Instagram, Gmail, Outlook, Google Calendar, Google Meet, Microsoft Teams, Google Drive, OneDrive, Slack, Discord, and custom HTTPS web apps—into one focused shell with true multi-account session isolation, split & 3-pane tiling, smart hibernation, a cross-service Shared Media Shelf, and TLS-pinned PC ↔ Android Local Wi-Fi QR Sync.

![OneChatApp Desktop Workspace showing horizontal workspace tabs, readable service sidebar, and 2-column split view](docs/images/desktop-workspace.png)

## Key Features

- **Built-in Service Recipes & Multi-Account Isolation**:
  - **Desktop (`apps/desktop`)**: Persistent Electron sessions (`persist:service-<id>`).
  - **Android (`apps/mobile`)**: Isolated Jetpack WebKit profiles (`WebViewCompat.setProfile` via `ProfileStore`) allowing 2+ Zalo, Telegram, or Messenger accounts simultaneously in one APK.
- **Adaptive Mobile Display Modes (`Responsive`, `Desktop`, `Focus`)**:
  - Defaults to **Mobile Responsive (`Responsive`)** across all Android services with clean User-Agent sanitization (strips Electron & Android `; wv` tokens) and automatic anti-download-wall protection.
  - Switch seamlessly between **Responsive**, zoomable **Desktop Pan Mode** (`1280px`), and single-column **Focus Mode** without losing login/chat sessions, plus **2-Pane Split View** on foldables and tablets.
- **Cross-Chat Shared Media Shelf**:
  - **Desktop**: Collect photos and files, write Windows `CF_HDROP` + `NativeImage` clipboard formats, drag directly into chats, or 1-click paste.
  - **Android**: Receive photos/PDFs from any app via the **Android Share Sheet (`ACTION_SEND`)** or long-press any chat photo, then **1-Tap Arm** to inject directly into `WebChromeClient.onShowFileChooser` inside Zalo, Telegram, Messenger, or WhatsApp.
- **TLS-Pinned PC ↔ Android Local Wi-Fi QR Sync & Phone Account Linking**:
  - Ephemeral ECDSA P-256 HTTPS server on Desktop with a QR-pinned 64-hex SHA-256 certificate fingerprint and 256-bit Bearer token—sync workspaces/snippets, transfer Shared Media Shelf files, and relay Desktop login QR codes directly to your phone's installed apps over local Wi-Fi or Tailscale (`cleartextTrafficPermitted="false"` on Android).
  - **Same-Phone Native App Account Linker (`apps/mobile`)**: Detects installed native Android messengers (`Zalo`, `Telegram`, `WhatsApp`, `Microsoft Teams`, `Messenger`, `Discord`, `Slack`) via Play-compliant `<queries>` and links WebView accounts in 1–2 taps (`tg://login` / `discord.com/ra` QR token deep-links, auto-cleaned `MediaStore` Gallery QR handoff for Zalo, 8-char phone pairing for WhatsApp, and whitelisted `msauth://` Authenticator SSO).
- **Everyday Usability (Desktop)**:
  - First-run **Welcome guide** (language → pick apps → 3 tips) and **automatic Vietnamese** when Windows is set to Vietnamese (workspace names and snippets included).
  - **Unread count on the Windows taskbar icon** plus taskbar flashing for new messages while in the background, real **app logos** (site favicons), and a per-account **color ring** and **notification sound** (Settings → Notifications).
  - **Split panes that are easy to steer**: each pane has a mini header (logo, unread, reload / sleep / make main / close), the toolbar follows the pane you clicked, drag an app from the sidebar onto a pane, middle-click opens side by side, and the divider snaps to ⅓ · ½ · ⅔ (double-click resets to 50/50).
  - **Clear errors and offline handling**: an offline banner, automatic reload of failed apps when the internet returns, and an error card that says _why_ a page failed with **Reload**, **Open in browser** and **Clear session & sign in again**.
  - **Global message search** (`Ctrl+Shift+F`): one place to search saved messages, notifications, snippets and shared files of every app, with type/app filters, diacritic-insensitive highlighting and jump-to-app.
  - Window size/position is remembered, workspaces can be reordered by drag, overlays animate in and out, and the toolbar keeps rare actions in a **⋯** menu.
  - Vietnamese end-user guide: [docs/huong-dan-su-dung.md](docs/huong-dan-su-dung.md).
- **Android Vietnamese UI**: the Android app follows the phone language (Vietnamese/English) with a switch in Settings.
- **Security, Privacy & Play Store Readiness**:
  - Salted `scrypt` (Desktop) / `PBKDF2-HMAC-SHA256` + `BiometricPrompt` (Android) App Lock, Android `FLAG_SECURE` recent-apps shield, and dual Gradle flavors: **`sideload`** (`.apk`) and **`playstore`** (`.aab`, `targetSdk = 35` Android 15, 16 KB page-size safe, zero restricted storage/foreground permissions).

## Screenshots

|                                                                                               Desktop Split Workspace                                                                                                |                                                                                                          Grouped Service Catalog (16 Recipes)                                                                                                          |
| :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------: | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------: |
|     ![OneChatApp Desktop Workspace with Zalo and Telegram in 2-column split view](docs/images/desktop-workspace.png)<br>Horizontal workspace bar, readable 200px service sidebar, and live 2-column split view.      |                ![OneChatApp Service Catalog modal showing grouped built-in recipes](docs/images/service-catalog.png)<br>Friction-free Service Catalog grouped into Messaging, Email, Calendar & Meetings, Files, Team Chat, and Custom.                |
|                                                                                    **Quick Switcher & Command Center (`Ctrl+K`)**                                                                                    |                                                                                                      **4-Shape Tile Layouts & Smart Hibernation**                                                                                                      |
| ![OneChatApp Ctrl+K Quick Switcher and Command Center overlay](docs/images/quick-switcher.png)<br>Instant fuzzy search across apps, workspaces, snippets, Shared Media Shelf files, FTS5 search, and quick commands. | ![OneChatApp 4-shape Tile Layout Popover over 3-pane workspace with Smart Hibernation card](docs/images/tile-layouts.png)<br>1-click 1-, 2-, and 3-pane tiling (`1-col`, `2-col`, `3-col`, `2-top-1-bottom`) paired with RAM-saving Smart Hibernation. |

## Prerequisites

- **OS**: Windows 10 / 11 (x64)
- **Node.js**: 22.x & **pnpm**: 9.15.4 (`corepack enable; corepack prepare pnpm@9.15.4 --activate`)
- **Android Build Toolchain** _(for `apps/mobile` APK / AAB builds)_:
  - **JDK 17** (`C:\Program Files\Java\jdk-17.0.4.1`)
  - **Android Command-Line SDK (`API 35`)** — automatically bootstrapped onto `D:\Android\Sdk` via `scripts/setup-android-sdk.ps1`

## Quick Start

```powershell
# Install workspace dependencies
pnpm install

# Run Desktop (Electron) or Mobile Shell (Vite) in development mode
pnpm dev
pnpm mobile:dev

# Run unit & component tests across all 5 projects (>= 80% coverage threshold)
pnpm test:coverage

# Run ESLint (Airbnb) and TypeScript typechecks across shared, desktop, and mobile
pnpm lint
pnpm typecheck

# Build all production bundles (shared + desktop + mobile)
pnpm build

# Package Windows Desktop NSIS installer & Portable .exe
pnpm package:win

# Bootstrap Android SDK (API 35 on D:\Android\Sdk) & build Android APK / Play Store AAB
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/setup-android-sdk.ps1
pnpm mobile:apk:debug
pnpm mobile:apk:release
pnpm mobile:aab:playstore

# Run Playwright Electron E2E tests
pnpm test:e2e
```

## Windows Code Signing

Windows Desktop builds (`pnpm package:win`) automatically sign `OneChatApp.exe`, the NSIS installer, and the Portable `.exe` with Authenticode SHA-256 and an RFC 3161 DigiCert timestamp (`http://timestamp.digicert.com`) via `scripts/sign-win.cjs` and `scripts/sign-win.ps1`. If no certificate is configured, packaging skips signing cleanly.

```powershell
# Generate a local RSA-3072 self-signed code signing certificate (exports gitignored .pfx + .env.signing.local)
pnpm sign:cert:generate

# Build and automatically sign Windows NSIS + Portable installers
pnpm package:win

# Manually sign one or more Windows binaries (.exe / .dll)
pnpm sign:win -- apps/desktop/release/win-unpacked/OneChatApp.exe
```

- **Local secrets**: `.env.signing.local` and `apps/desktop/certs/*.pfx` are gitignored and must never be committed. Only the public certificate (`apps/desktop/certs/onechatapp-codesign.cer`) contains no private key.
- **GitHub Actions CI**: Configure `WIN_CSC_LINK` (or `CSC_LINK`, base64-encoded `.pfx`) and `WIN_CSC_KEY_PASSWORD` (or `CSC_KEY_PASSWORD`) in repository secrets for `.github/workflows/release.yml`. When switching from a self-signed certificate to a CA-issued certificate, set `win.verifyUpdateCodeSignature: true` in `apps/desktop/electron-builder.yml`.

## Android Signing for Google Play Store (`.aab` & Release `.apk`)

Release builds automatically sign with a local debug fallback when no keystore is configured so `pnpm mobile:apk:release` works out of the box. Before uploading `OneChatApp-<version>-playstore.aab` (for example `OneChatApp-1.4.9-playstore.aab`, named from `apps/mobile/package.json`) to Google Play Console, create a gitignored `apps/mobile/android/keystore.properties` (never committed to Git):

```properties
storeFile=D:/Android/keystores/onechat-upload.jks
storePassword=YOUR_STORE_PASSWORD
keyAlias=upload
keyPassword=YOUR_KEY_PASSWORD
```

## Automated Build, Release Notes & GitHub Releases

Use the built-in release CLI (`scripts/release.ts` and `scripts/release-notes.ts`) to sync versions across all packages + Android `build.gradle`, generate categorized release notes from Git commits (plus custom highlights), update `CHANGELOG.md`, optionally build local installers, and push a release tag to trigger [`.github/workflows/release.yml`](.github/workflows/release.yml):

```powershell
# Preview version alignment and auto-generated release notes (no files changed)
pnpm release:dry

# Generate release notes and update CHANGELOG.md + docs/releases/v<version>.md
pnpm release:notes -- --notes "Added Phone Account Linking & Teams SSO" --save-release-doc --update-changelog

# Full automated release: verify -> notes -> commit -> tag -> push (triggers GitHub Release)
pnpm release -- --publish --notes "Added Phone Account Linking & Teams SSO"

# Or bump version automatically and publish
pnpm release -- --bump patch --publish
```

You can also run the **Release** workflow manually via **Actions → Release → Run workflow** (with draft, prerelease, and `.aab` options). See [docs/release.md](docs/release.md) for the full CLI flag reference, local `--build-win` / `--build-android` options, and GitHub Actions Android keystore secret setup.

## Desktop Keyboard Shortcuts

| Shortcut                            | Action                                                                   |
| ----------------------------------- | ------------------------------------------------------------------------ |
| `Ctrl+K`                            | Open Quick Switcher (jump to workspace, service, or action)              |
| `Ctrl+F`                            | Find in active service page                                              |
| `Ctrl+Shift+F`                      | Search messages, notifications, snippets and shelf files across all apps |
| `Ctrl+\`                            | Toggle Split View                                                        |
| `Ctrl+1..9`                         | Switch directly to service 1 through 9 in the active workspace           |
| `Ctrl+Tab` / `Ctrl+Shift+Tab`       | Cycle to the next or previous service                                    |
| `Ctrl++` / `Ctrl+-` / `Ctrl+0`      | Zoom in, zoom out, or reset active service zoom to 100%                  |
| `Ctrl+Shift+S`                      | Toggle Shared Media Shelf & Android LAN QR Sync drawer                   |
| `Ctrl+Shift+N`                      | Toggle Notification Center drawer                                        |
| `Ctrl+Shift+P`                      | Toggle Quick Snippets drawer                                             |
| `Ctrl+Shift+M`                      | Toggle Global Do Not Disturb (DND)                                       |
| `Ctrl+Shift+B`                      | Toggle Privacy Blur shield                                               |
| `Ctrl+Shift+L`                      | Lock OneChatApp immediately (when PIN is enabled)                        |
| `Ctrl+R`                            | Reload active service                                                    |
| `Ctrl+,`                            | Open Settings                                                            |
| `F1` / `Ctrl+/`                     | Open Keyboard Shortcuts & Help modal                                     |
| `Shift+click` / middle-click an app | Open it side by side with the current app                                |
| Drag an app onto a pane             | Put it into that pane (split view)                                       |
| Double-click a split divider        | Reset the split to 50/50                                                 |
| Drag a workspace tab                | Reorder workspaces                                                       |

Toolbar actions (find, zoom, mute, sleep, edit) apply to the **focused pane**, the one you clicked last.

## API & Configuration Examples

### Creating a Default Config & Resolving Mobile Display Modes (`@onechat/shared`)

```ts
import {
  AppConfigSchema,
  createDefaultConfig,
  getRecipe,
  resolveMobileDisplayMode,
} from '@onechat/shared';

const config = createDefaultConfig();
const validated = AppConfigSchema.parse(config);
const zaloService = validated.services[0];

console.log(getRecipe(zaloService.recipeId).defaultUrl);
console.log(resolveMobileDisplayMode(zaloService)); // 'mobile-responsive'
```

### Calling the Desktop Bridge (`window.onechat`) & Starting Android LAN QR Sync

```ts
// Activate primary and split-view services on Desktop
await window.onechat.views.activate('svc-zalo-work', 'svc-telegram-work');

// Start TLS-pinned Local Wi-Fi QR Sync server for Android pairing
const lanStatus = await window.onechat.lan?.start();
console.log('Scan QR payload on Android:', lanStatus?.pairingPayload);
```

### Calling the Android Capacitor Engine (`mobileBridge`)

```ts
import { getMobileBridge } from './lib/mobileBridge';

const mobile = getMobileBridge();

// Switch Zalo on Android between single-column Focus Mode and zoomable Desktop Pan Mode
await mobile.setServiceDisplayMode({
  serviceId: 'svc-zalo-work',
  mode: 'desktop-focus',
  showFocusChatList: false,
});

// Arm a Shared Media Shelf item so the next chat file picker attaches it in 1 tap
await mobile.armShelfItem({ itemId: 'shelf-item-1' });
```

## Architecture

See [docs/architecture.md](docs/architecture.md) for detailed Desktop (`WebContentsView` + `CF_HDROP`) and Android (`ProfileStore` + `FileProvider` + TLS Certificate-Pinned LAN QR Sync) architecture diagrams.
