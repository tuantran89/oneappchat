# Changelog

All notable changes to OneChatApp are documented in this file.

## [v1.6.0] - 2026-12-24

### Highlights

Giảm RAM (Cài đặt → Cập nhật & Hệ thống → Ngủ thông minh tiết kiệm RAM): đặt giới hạn RAM cho các ứng dụng chat, cho ứng dụng ngủ khi thu xuống khay, và áp dụng thời gian chờ ngủ cho tất cả ứng dụng bằng một nút. Số RAM hiển thị chính xác hơn; thời gian không dùng tính từ lúc ứng dụng rời màn hình. Lower RAM use (Settings > Updates & System > Smart hibernation): RAM limit for chat apps, sleep while in the tray, and one button to apply the idle time to all apps. More accurate RAM figures; idle time now counts from when an app leaves the screen.

### What's Changed

#### Features

- **desktop**: RAM limit, tray sleep and apply-to-all idle time (`64cd366`)

**Full Changelog**: https://github.com/tuantran89/oneappchat/compare/v1.5.1...v1.6.0

## [v1.5.1] - 2026-12-24

### Highlights

Chọn ứng dụng bật sẵn khi mở OneChatApp (Cài đặt → Cập nhật & Hệ thống): tất cả khung đang chia, chỉ ứng dụng chính, hoặc cho tất cả ngủ để khởi động nhẹ hơn. Bấm vào ứng dụng đang ngủ trong khung sẽ đánh thức nó. Choose which apps load at startup (Settings > Updates & System): all split panes, main app only, or none; clicking an app asleep in its pane now wakes it.

### What's Changed

#### Features

- **desktop**: choose which apps load at startup (`c9f06c3`)

**Full Changelog**: https://github.com/tuantran89/oneappchat/compare/v1.5.0...v1.5.1

## [v1.5.0] - 2026-12-17

### Highlights

Bản cập nhật trải nghiệm lớn: hướng dẫn chào mừng, tự dùng tiếng Việt, số tin chưa đọc trên thanh tác vụ, logo thật cho ứng dụng, chia màn hình thông minh hơn, tìm tin nhắn mọi ứng dụng (Ctrl+Shift+F), xử lý mất mạng và lỗi trang rõ ràng, tab Cài đặt → Thông báo, giao diện Android tiếng Việt. Big usability update: welcome guide, automatic Vietnamese, taskbar unread badge, real app logos, smarter split panes, global message search (Ctrl+Shift+F), clearer offline/error handling, Settings > Notifications, Vietnamese Android UI.

### What's Changed

#### Features

- **desktop**: global message search and light-theme polish (`54d1a12`)
- UX polish for desktop and Android (onboarding, taskbar badge, smarter split panes) (`e199864`)

**Full Changelog**: https://github.com/tuantran89/oneappchat/compare/v1.4.9...v1.5.0

## [v1.4.9] - 2026-12-17

### Highlights

Add interactive Screen & Window Picker with Windows system audio sharing for getDisplayMedia across Teams, Meet, Discord, Slack, and Zalo; enable speaker-selection, screen-wake-lock, and persistent-storage baseline permissions; fix in-session camera/mic device label enumeration on Allow Once; make Allow & Remember the default permission button; and open same-host call popouts in 1080x720 landscape windows.

### What's Changed

#### Features

- **desktop**: add Screen & Window Picker and browser-parity call/media permissions (`7c57a07`)

**Full Changelog**: https://github.com/tuantran89/oneappchat/compare/v1.4.8...v1.4.9

## [v1.4.8] - 2026-12-15

### Highlights

Fixed Linux CI test suite mocks for Electron 45 ClipboardItem so the Electron 45.7.0 release builds and publishes cleanly.

### What's Changed

#### Bug Fixes

- **test**: mock Electron 45 ClipboardItem and async clipboard in remaining main tests (`5ff20ec`)

**Full Changelog**: https://github.com/tuantran89/oneappchat/compare/v1.4.7...v1.4.8

## [v1.4.7] - 2026-12-15

### Highlights

Upgraded Electron from 42.11.16 to 45.7.0 (migrating ClipboardBridge and GlobalCaptureManager to Electron 45's async clipboard.read()/write() ClipboardItem API) and configured Dependabot to ignore @capacitor/* major bumps while Android is pending.

### What's Changed

#### Features

- **desktop**: upgrade Electron to 45.7.0 with async Clipboard API migration (`7b57966`)

**Full Changelog**: https://github.com/tuantran89/oneappchat/compare/v1.4.6...v1.4.7

## [v1.4.6] - 2026-12-15

### Highlights

Resolved all critical and high Dependabot security alerts (1 critical, 23 high) by upgrading electron-builder to 26.18.0 (patching app-builder-lib and builder-util-runtime), upgrading electron-vite to 5.0.0 (patching esbuild and Vite 6 peer support), and overriding transitive tar to >=8.0.2.

### What's Changed

#### Maintenance & Other Changes

- **security**: upgrade electron-builder, electron-vite, and patch tar/builder-util-runtime advisories (`6b80732`)

**Full Changelog**: https://github.com/tuantran89/oneappchat/compare/v1.4.5...v1.4.6

## [v1.4.5] - 2026-12-15

### Highlights

Fixed sibling split pane turning blank when clicking a OneChatApp Windows notification toast or Notification drawer item by preserving active split and 3-pane layouts via focusServiceInWorkspace, focusing and invalidating the target pane without detaching sibling views, and syncing renderer workspace state.

### What's Changed

#### Bug Fixes

- **desktop**: preserve split and 3-pane views when clicking notifications (`93037ce`)

**Full Changelog**: https://github.com/tuantran89/oneappchat/compare/v1.4.4...v1.4.5

## [v1.4.4] - 2026-12-15

### Highlights

Fixed Check for Updates appearing silent by opening the Updates & System panel directly from Help -> Check for updates, adding a clickable Titlebar update/download/restart pill, showing a download progress bar and retry button in Settings, displaying update toast notifications, and preventing UpdateManager from ever getting stuck in checking state.

### What's Changed

#### Bug Fixes

- **desktop**: surface update checks, Titlebar update pill, download progress, and prevent stuck checks (`404262e`)

**Full Changelog**: https://github.com/tuantran89/oneappchat/compare/v1.4.3...v1.4.4

## [v1.4.3] - 2026-12-15

### Highlights

Fixed Windows Taskbar and Windows Search showing the default Electron icon instead of OneChatApp by embedding icon.ico and PE version metadata into OneChatApp.exe via rcedit before signing, unpacking resources/icon.ico for BrowserWindow, and setting Windows AppUserModelID (com.onechatapp.desktop).

### What's Changed

#### Bug Fixes

- **desktop**: embed OneChatApp Windows icon, PE metadata, and AppUserModelID (`82f8596`)

**Full Changelog**: https://github.com/tuantran89/oneappchat/compare/v1.4.2...v1.4.3

## [v1.4.2] - 2026-12-15

### Highlights

Fixed blank white panes in Zalo (and WhatsApp/Telegram) when resizing split panes narrower than 700px by replacing display:none with off-flow layout-preserving hiding so virtualized lists never collapse to 0x0, keeping already-open chats visible on narrow resize, and fixing Zalo list/item selectors.

### What's Changed

#### Bug Fixes

- **desktop**: prevent blank panes in Zalo when resizing narrow panes below 700px (`c78eecb`)

**Full Changelog**: https://github.com/tuantran89/oneappchat/compare/v1.4.1...v1.4.2

## [v1.4.1] - 2026-12-15

### Highlights

Fixed blank white chat area in Microsoft Teams during narrow/split view by letting Teams use its native responsive drawer instead of forced compact display:none CSS, and triggered resize re-measurement on compact chat transitions for Zalo, WhatsApp, and Telegram.

### What's Changed

#### Bug Fixes

- **desktop**: exclude Microsoft Teams from forced compact CSS and trigger resize on compact chat switch (`b3bd078`)

**Full Changelog**: https://github.com/tuantran89/oneappchat/compare/v1.4.0...v1.4.1

## [v1.4.0] - 2026-12-15

### Highlights

Improved Desktop UI/UX smoothness with docked Snippets and Notifications/API Inbox drawers, zero-reflow tab switching, fast JPEG overlay previews, rAF-throttled split-pane dragging, non-occluded loading indicators, and snappy GPU-composited motion.

### What's Changed

#### Features

- **desktop**: improve UI/UX smoothness, docked drawers, and view rendering (`28654bb`)

#### Bug Fixes

- **signing**: clear inherited PSModulePath before spawning powershell.exe (`dfbdef0`)

#### Maintenance & Other Changes

- **deps-dev**: bump @testing-library/jest-dom from 6.10.0 to 8.0.0 (#27) (`565ebb5`)
- **deps-dev**: bump eslint-config-prettier from 9.1.2 to 10.2.0 (#26) (`3612c36`)
- **deps**: bump the minor-and-patch group with 3 updates (#23) (`a008ec0`)
- **deps**: bump actions/checkout from 6 to 7 (#22) (`d59bcc4`)
- **deps**: bump actions/setup-java from 4 to 6 (#21) (`3cbae95`)
- **deps**: bump pnpm/action-setup from 4 to 6 (#20) (`7db4039`)
- **deps**: bump gradle/actions from 4 to 5 (#19) (`5d9d985`)

**Full Changelog**: https://github.com/tuantran89/oneappchat/compare/v1.3.6...v1.4.0

## [v1.3.6] - 2026-12-14

### Highlights

Upgraded core dependencies (Electron 42.11.16, Vite 6.4.6, Jest 30.5.2, Zod 4.6.7), added Windows Authenticode SHA-256 code signing with DigiCert RFC 3161 timestamping for local and CI builds, and added desktop UI screenshots and signing docs to README.

### What's Changed

#### Features

- **desktop**: add Windows Authenticode code signing pipeline (`4883faf`)

#### Bug Fixes

- **signing**: preserve signtool retry loop on transient Windows file locks (`9f64778`)
- **desktop**: prevent empty WIN_CSC_LINK shadowing and self-signed updater rejection (`6faa2e9`)

#### Documentation

- **readme**: add desktop UI screenshots and Windows signing guide (`72748d2`)

#### Maintenance & Other Changes

- **deps-dev**: bump vite to 6.4.5 and jest stack to 30.5.2 (#13, #8, #11) (`92bc7cd`)
- **deps-dev**: bump electron from 33.4.11 to 42.11.16 (#14) (`0b4682b`)
- **deps**: bump zod from 4.6.6 to 4.6.7 (#15) (`25d3099`)

**Full Changelog**: https://github.com/tuantran89/oneappchat/compare/v1.3.5...v1.3.6

## [v1.3.5] - 2026-12-14

### Highlights

Fixed services (including Zalo) failing to wake cleanly after Put to sleep by guarding stale render-process-gone teardown events, null-guarding closed WebContentsView references, clearing context-menu overlays before waking, bringing woken background apps into view, and forcing bounds re-sync and compositor repaint on wake.

### What's Changed

#### Bug Fixes

- **desktop**: harden service sleep-to-wake recovery and overlay sync (`987d659`)

**Full Changelog**: https://github.com/tuantran89/oneappchat/compare/v1.3.4...v1.3.5

## [v1.3.4] - 2026-12-14

### Highlights

Fixed blank white panes after minimizing OneChatApp to the Windows taskbar or waking from sleep across all services (automatic renderer crash/OOM recovery with crash-loop protection, minimized bounds preservation, and forced compositor repaint on window restore, system wake, and GPU resets).

### What's Changed

#### Bug Fixes

- **desktop**: recover crashed views and repaint panes on window restore (`ded1147`)

**Full Changelog**: https://github.com/tuantran89/oneappchat/compare/v1.3.3...v1.3.4

## [v1.3.3] - 2026-12-14

### Highlights

Fixed cross-service copy-and-paste between apps (asynchronous copyImageAt clipboard wait, Windows WebP clipboard safety, automatic view focus on service switch, Zalo/Telegram/WhatsApp composer targeting, and redirected recipe origins) and added a custom OneChatApp desktop, tray, titlebar, and installer icon.

### What's Changed

#### Bug Fixes

- **desktop**: resolve cross-service copy-paste races and add custom app icon (`a18a39c`)

**Full Changelog**: https://github.com/tuantran89/oneappchat/compare/v1.3.2...v1.3.3

## [v1.3.2] - 2026-12-12

### Highlights

Security hardening for public release: upgraded Zod to 4.6.6 (resolving high vulnerability), added SECURITY.md, Dependabot, CODEOWNERS, and CI dependency security audit

### What's Changed

#### Bug Fixes

- **ci**: remove unused pnpm cache from security audit job (`623c660`)

#### Maintenance & Other Changes

- **deps**: bump android-actions/setup-android from 3 to 4 (#5) (`86930ab`)
- **deps**: bump actions/setup-node from 4 to 7 (#4) (`2b8f369`)
- **deps**: bump actions/download-artifact from 4 to 8 (#3) (`4048a26`)
- **deps**: bump actions/cache from 4 to 6 (#2) (`8c9a1b1`)
- **deps**: bump actions/upload-artifact from 4 to 7 (#1) (`1e06691`)
- **deps**: bump zod from 3.25.76 to 4.6.6 (#12) (`c55e50b`)
- **security**: add SECURITY policy, Dependabot, CODEOWNERS and dependency audit CI (`8f5fd76`)

**Full Changelog**: https://github.com/tuantran89/oneappchat/compare/v1.3.1...v1.3.2

## [v1.3.1] - 2026-12-12

- Added an English and Vietnamese language menu on Windows. English is the default, and the current selection is also shown in Settings.
- Moved Messenger to the Facebook Messages inbox and added a retry option for navigation failures.
- Fixed quick replies and file attachment from the shared shelf so content is added to the active conversation draft for review.
- Added update checks for Windows Installer and Portable, with checksum verification and rollback for portable replacement.

## [v1.2.0] - 2026-12-11

### Highlights

Titlebar workspaces & 200px readable/draggable sidebar, full Vietnamese Desktop UI & canonical shortcuts, 16-recipe grouped catalog with friction-free Add/Edit forms, <700px compact panes & 4-shape layout popover, and 5-provider Unified Native Inbox (Telegram Bot/MTProto, Slack, Discord Bot, Microsoft Graph, Google).

### What's Changed

#### Features

- **desktop-ui**: overhaul workspace bar, readable sidebar, Vietnamese catalog, overlays, and unified inbox (`3221e85`)
- **desktop**: register all 5 native connectors in main process (`1d30021`)
- **connectors**: add Slack, Discord Bot, Telegram MTProto, MS Graph, and Google connectors (`9270871`)
- **desktop-main**: add 2-top-1-bottom layout, compact panes, zoom shortcuts, and Vietnamese menus (`dd0a557`)
- **shared**: expand grouped catalog, badge detectors, shortcut table, and connector schemas (`c849938`)

#### Bug Fixes

- check out SHA-256 repositories in GitHub Actions (`954d49b`)

#### Maintenance & Other Changes

- **desktop**: expand renderer coverage and Playwright E2E for Vietnamese UX overhaul (`78d90ed`)
- **desktop**: add telegram MTProto dependency and externalize in vite (`0ecdb5b`)

**Full Changelog**: https://github.com/tuantran89/oneappchat/compare/v1.1.2...v1.2.0

## [v1.1.2] - 2026-12-11

### Highlights

First tagged release of OneChatApp.

Desktop v2 adds shared versus private session profiles, a Ctrl+K command center, workspace work hours, per-app proxy, internal URL routing, 2-3 pane split view, local SQLite search, and a Telegram native connector with WebView fallback. LAN sync stays off until it is enabled in Settings, and media or clipboard access is granted once per site.

Android 1.1.2 (versionCode 7) fixes Microsoft Teams sign-in, Zalo QR login, and Telegram account linking.

### What's Changed

#### Features

- ship Desktop v2 and Android 1.1.2 account linking (`1995c3c`)
- add built-in Microsoft Teams service and SSO OAuth support (`951648a`)
- **mobile**: add Android multi-profile app and TLS-pinned LAN QR sync (`7419899`)
- initial OneChatApp desktop release (`941e5a7`)

#### Bug Fixes

- default Android to mobile-responsive, fix mode-switch redirects, and resolve Desktop shelf file paths (v1.0.3) (`e0bfdb5`)
- populate Help menu, fix service removal z-order, and auto-heal WhatsApp Chrome check (`2d05e44`)

#### Maintenance & Other Changes

- Initial commit (`f65247c`)




















