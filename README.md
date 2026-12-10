# OneChatApp

OneChatApp is a unified Windows desktop messaging workspace built with Electron (`WebContentsView`), React 18, TypeScript, Tailwind CSS, and Zustand. It brings Zalo, Telegram, Messenger, WhatsApp, Discord, Slack, and custom web apps into one focused shell with isolated sessions, split view, smart hibernation, and a cross-service Shared Media Shelf.

## Key Features

- **Built-in Service Recipes**: Zalo, Telegram, Messenger, WhatsApp, Discord, Slack, plus any custom HTTPS web app—each isolated in its own persistent Electron session (`persist:service-<id>`).
- **Workspaces & Split View**: Organize services into independent workspaces (e.g., *Work*, *Personal*) with side-by-side split view and adjustable split ratios.
- **Shared Media Shelf**: Collect photos and files from local disk or drag-and-drop, copy them to the Windows clipboard (including `CF_HDROP` file drop format), drag them directly into chats, or paste into the active service in one click.
- **Smart Memory Hibernation**: Automatically hibernate idle services on a per-service timer to keep RAM low while preserving login sessions.
- **Unified Notification Center & Global DND**: Aggregate web notifications from every service with per-service mute, per-workspace mute, and timed Global Do Not Disturb.
- **Quick Reply Snippets**: Store reusable responses and insert them directly into the active chat input.
- **App Lock PIN & Backups**: Protect access with a salted `scrypt` PIN + auto-lock timer, and export/import validated JSON configuration backups.

## Prerequisites

- **OS**: Windows 10 / 11 (x64)
- **Node.js**: 22.x
- **pnpm**: 9.15.4 (`corepack enable; corepack prepare pnpm@9.15.4 --activate`)

## Quick Start

```powershell
# Install workspace dependencies
pnpm install

# Run in development mode
pnpm dev

# Run unit tests with coverage (>= 80% threshold)
pnpm test:coverage

# Run ESLint and TypeScript typechecks
pnpm lint
pnpm typecheck

# Build production bundles
pnpm build

# Package Windows NSIS installer and portable binary
pnpm package:win

# Run Playwright Electron E2E tests
pnpm test:e2e
```

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+K` | Open Quick Switcher (jump to workspace, service, or action) |
| `Ctrl+F` | Find in active service page |
| `Ctrl+\` | Toggle Split View |
| `Ctrl+Shift+S` | Toggle Shared Media Shelf drawer |
| `Ctrl+Shift+N` | Toggle Notification Center drawer |
| `Ctrl+Shift+Q` | Toggle Quick Snippets drawer |
| `Ctrl+Shift+D` | Toggle Global Do Not Disturb |
| `Ctrl+Shift+L` | Lock OneChatApp immediately (when PIN enabled) |
| `Ctrl+R` | Reload active service |
| `Ctrl+,` | Open Settings |

## API & Configuration Examples

### Creating a Default Config (`@onechat/shared`)

```ts
import { AppConfigSchema, createDefaultConfig, getRecipe } from '@onechat/shared';

const config = createDefaultConfig();
const validated = AppConfigSchema.parse(config);
const zaloRecipe = getRecipe('zalo');

console.log(validated.activeWorkspaceId, zaloRecipe.defaultUrl);
```

### Calling the Typed Renderer Bridge (`window.onechat`)

```ts
// Activate primary and split-view services
await window.onechat.views.activate('svc-zalo-work', 'svc-telegram-work');

// Suspend native WebContentsView overlays while a modal is open
await window.onechat.views.setOverlayActive(true);

// Paste a Shared Media Shelf item directly into the active service
await window.onechat.shelf.pasteToService('shelf-item-1', 'svc-zalo-work');

// Subscribe to live unread badge updates with automatic cleanup
const unsubscribe = window.onechat.events.onBadgesUpdated((badges) => {
  console.log('Unread badges:', badges);
});
unsubscribe();
```

## Security Highlights

- `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true` on shell and service views.
- Zero raw `ipcRenderer` exposed to renderer or embedded web pages; all channels are enumerated in `IPC_CHANNELS`.
- Per-view cryptographic nonce guards `window.postMessage` traffic from the main-world Notification shim.
- Strict `isSafeHttpUrl` validation on service URLs and `setWindowOpenHandler` external links.
- Atomic config writes validated by Zod schemas (`AppConfigSchema`, `BackupPayloadSchema`).

## Architecture

See [docs/architecture.md](docs/architecture.md) for detailed process diagrams, `WebContentsView` z-order management, and the Windows `CF_HDROP` clipboard bridge design.
