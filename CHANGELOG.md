# Changelog

All notable changes to OneChatApp are documented in this file.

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

