---
name: onechat-recipes
description: Architecture reference for OneChatApp service recipe badge detectors, WebContentsView modal z-order suspension, and Windows CF_HDROP clipboard media bridge.
---

# OneChatApp Recipes & Desktop Integration Skill

This project skill documents the three critical desktop integration patterns used in OneChatApp.

## 1. Service Recipe Badge Detectors (`apps/desktop/src/preload/recipes/detectors.ts`)

Every embedded messaging service runs in an isolated `WebContentsView` with partition `persist:service-<id>` and the sandboxed preload `apps/desktop/src/preload/service.ts`.

### Design Rules
- **Pure & Defensive**: Detector functions accept `(doc: Document, title: string)` and return `{ direct: number; indirect: number }`. They must never throw on missing DOM nodes, unexpected text, or mutated third-party DOM structures.
- **Title Parsing First, DOM Enrichment Second**:
  - `zalo`: Parses `(N)` / `[N]` title prefix (`direct`) and inspects unread red badge counters (`[data-id*="unread"]`, `.conv-unread`, `.unread-count`, `[class*="badge"]`).
  - `telegram`: Parses `(N)` title prefix and Web A/K unread counters (`.Badge.unread`, `.unread-count`, muted badges counted as `indirect`).
  - `messenger`: Parses `(N)` title prefix and navigation unread badges (`[aria-label*="unread"]`, `[data-testid*="unread"]`).
  - `whatsapp`: Parses `(N)` title prefix and chat list unread indicators (`span[aria-label*="unread"]`, `[data-testid="icon-unread-count"]`).
  - `discord`: Parses `(N)` for direct mentions (`direct`), leading bullet `•` or unread pill selectors for `indirect`.
  - `slack`: Parses `(N)` for direct mentions (`direct`), `*` / `!` prefix or `.p-channel_sidebar__channel--unread` for `indirect`.
  - `custom`: Generic `(N)` / `[N]` title prefix parser plus bullet/asterisk `indirect` fallback.
- **Throttling & Lifecycle**: `preload/service.ts` observes `document.title` and `document.body` via `MutationObserver` (throttled ~400ms) plus a 1.5s fallback poll, emitting `IPC_CHANNELS.SERVICE_BADGE` only when counts change.
- **Nonce-Protected Notification Shim**: `main` injects a main-world `window.Notification` shim stamped with a per-view cryptographic nonce passed to `preload/service.ts` via `--onechat-notif-nonce=<hex>`. The preload only forwards `window.postMessage` events whose `event.source === window` and `data.nonce === expectedNonce`.

## 2. `WebContentsView` Z-Order Modal Suspension

In Electron, native `WebContentsView` surfaces render above HTML DOM elements inside the shell renderer (`BrowserWindow.contentView`). A CSS `z-index` modal in React will be occluded unless the main process coordinates view visibility.

### Protocol
1. The shell renderer tracks whether any modal, command palette (`Ctrl+K`), settings dialog, add-service catalog, or PIN lock screen is open.
2. Whenever an overlay opens, the renderer calls `window.onechat.views.setOverlayActive(true)`.
3. `ViewManager` in the main process temporarily detaches or hides active service `WebContentsView`s (`setVisible(false)` / removes from `contentView`) while preserving their live sessions and bounds.
4. When the overlay closes, the renderer calls `window.onechat.views.setOverlayActive(false)` and `ViewManager` restores the active (and split) views at their last recorded DIP bounds (`setBounds`).
5. Always update bounds via `ResizeObserver` on the viewport container so resizing drawers (Shared Shelf, Notifications, Snippets) never overlaps the native view.

## 3. Windows `CF_HDROP` Clipboard Bridge (Shared Media Shelf)

Electron's `clipboard.writeImage` writes bitmap pixels (`CF_DIB`) for photos, which works for pasting images into Zalo/Telegram/Discord, while arbitrary files (PDF, DOCX, ZIP) require Windows `CF_HDROP` (`FileDropList`) so messaging apps accept `Ctrl+V` file attachments.

### Protocol
1. **Photos**: Write `nativeImage.createFromPath(filePath)` via `clipboard.writeImage` AND populate `CF_HDROP` when supported so both image-paste and file-attachment targets succeed.
2. **Files**: Write Windows `CF_HDROP` via a safe PowerShell helper (`Set-Clipboard -Path <literalPath>` using `-LiteralPath` with parameterized/escaped path—never shell interpolation) or native Electron `clipboard.writeBuffer('FileNameW', ...)`.
3. **One-Click Paste to Service**:
   - Write the shelf item to the clipboard (`copyToClipboard`).
   - Focus the target service `WebContentsView`.
   - Dispatch a native paste command (`webContents.paste()` with fallback synthetic `Ctrl+V` input event) so the active chat composer receives the attachment cleanly.
4. **Native OS Drag-Out**: `shelf.startDrag(itemId)` invokes `event.sender.startDrag({ file, icon })` with a valid `NativeImage` icon so users can drag items straight from the shelf into any chat dropzone.
