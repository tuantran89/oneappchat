# OneChatApp Architecture

## 1. Monorepo Layout

```text
onechatapp/
├── packages/
│   └── shared/                 # @onechat/shared: types, recipes, IPC channels, Zod schemas
├── apps/
│   └── desktop/
│       ├── electron.vite.config.ts
│       ├── electron-builder.yml
│       └── src/
│           ├── main/           # Electron main process, ViewManager, stores, IPC handlers
│           ├── preload/        # Sandboxed preload bridges (shell.ts, service.ts, recipes/)
│           └── renderer/       # React 18 + Tailwind + Zustand shell UI
│       └── e2e/                # Playwright Electron E2E test suite
└── docs/
    └── architecture.md
```

## 2. Process & Security Boundaries

```mermaid
flowchart LR
  subgraph Main["Electron Main Process"]
    CS["ConfigStore (Zod + atomic write)"]
    VM["ViewManager (WebContentsView)"]
    SH["ShelfManager (CF_HDROP + drag)"]
    SEC["SecurityManager (scrypt PIN)"]
    DL["Download & Notification Stores"]
  end

  subgraph Shell["Shell Renderer (React + Zustand)"]
    UI["Workspace Rail, Sidebar, TopBar, Drawers, Modals"]
    SP["preload/shell.ts (window.onechat)"]
  end

  subgraph Services["Isolated Service WebContentsViews"]
    V1["Zalo (persist:service-zalo)"]
    V2["Telegram (persist:service-tg)"]
    SVP["preload/service.ts (Badge + Nonce Guard)"]
  end

  UI <--> SP
  SP <-->|Whitelisted IPC_CHANNELS| Main
  V1 --- SVP
  V2 --- SVP
  SVP -->|service:badge / service:notification| Main
```

### Security Controls
- **Sandboxed Preloads**: Both `out/preload/shell.js` and `out/preload/service.js` are bundled as standalone CommonJS modules (with `@onechat/shared` inlined) so `sandbox: true` works without external `require()` access.
- **No Raw IPC Exposure**: `preload/shell.ts` exposes a narrow `OneChatApi` object via `contextBridge.exposeInMainWorld('onechat', ...)` and wraps all event listeners to strip `IpcRendererEvent`.
- **Untrusted Service Isolation**: Each service instance runs in a dedicated `persist:service-<id>` session partition with `nodeIntegration: false`, `contextIsolation: true`, and `sandbox: true`. `preload/service.ts` exposes zero globals to third-party pages.
- **Nonce-Authenticated Notification Shim**: Main generates a random per-view nonce and passes it via `--onechat-notif-nonce=<hex>` to `preload/service.ts`. Only `window.postMessage` frames matching `event.source === window`, `type === 'onechat:notification'`, and the exact nonce are forwarded over `IPC_CHANNELS.SERVICE_NOTIFICATION`.
- **URL Validation**: `isSafeHttpUrl` restricts all service URLs and `shell.openExternal` targets strictly to `http:` and `https:` with non-empty hostnames.

## 3. `WebContentsView` Lifecycle & Modal Z-Order Suspension

Because Electron renders native `WebContentsView` instances above the HTML DOM of the shell window, overlays rendered by React (Quick Switcher, Settings, Add Service Catalog, PIN Lock Screen) would be hidden behind active chats if views remained visible.

1. The shell renderer measures the primary and optional split-view stage containers via `ResizeObserver` and pushes DIP rectangles via `window.onechat.views.setBounds(primary, secondary)`.
2. When any modal or lock screen opens, the renderer calls `window.onechat.views.setOverlayActive(true)`.
3. `ViewManager` hides or detaches active service views while retaining their live `WebContents` and cached bounds.
4. Closing the overlay calls `window.onechat.views.setOverlayActive(false)`, restoring views immediately without reloading sessions.
5. **Smart Hibernation**: An interval sweep checks `lastActiveAt` against `service.hibernationMinutes`. Idle views (excluding active primary/secondary views and views with `hibernationMinutes === 0`) are destroyed cleanly to free Chromium renderer memory and lazily recreated on `views.wake` or `views.activate`.

## 4. Shared Media Shelf & Windows `CF_HDROP` Bridge

- Items added from local files or captured downloads are persisted in the shelf index with generated image thumbnails (`data:image/...`).
- **Copy to Clipboard**:
  - Photos write both `NativeImage` (`clipboard.writeImage`) and Windows `CF_HDROP` file paths so both inline image composers and file drop handlers accept `Ctrl+V`.
  - Generic files write Windows `CF_HDROP` via safe parameterized execution without shell injection.
- **One-Click Paste**: Copies the item to clipboard, focuses the target `WebContentsView`, and invokes `webContents.paste()`.
- **Native Drag-Out**: `window.onechat.shelf.startDrag(itemId)` triggers `IPC_CHANNELS.SHELF_START_DRAG`, calling `event.sender.startDrag({ file, icon })` in the main process.

## 5. Recipe Badge Detection Pipeline

`apps/desktop/src/preload/recipes/detectors.ts` implements pure, exception-safe badge parsers for `zalo`, `telegram`, `messenger`, `whatsapp`, `discord`, `slack`, and `custom`:

- Parses `(N)` / `[N]` title counts and recipe-specific unread DOM selectors.
- Distinguishes direct mentions/messages (`direct`) from muted chats or unread channels (`indirect`).
- Driven by a throttled `MutationObserver` (400ms) plus a 1.5s fallback poll inside `preload/service.ts`, deduplicating identical counts before sending `IPC_CHANNELS.SERVICE_BADGE`.
