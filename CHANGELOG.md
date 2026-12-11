# Changelog

All notable changes to OneChatApp are documented in this file.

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
