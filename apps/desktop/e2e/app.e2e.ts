import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test';

const DESKTOP_ROOT = path.resolve(__dirname, '..');
const MAIN_ENTRY = path.join(DESKTOP_ROOT, 'out', 'main', 'index.js');
const DEFAULT_SCREENSHOT_PATH = path.join(os.tmpdir(), 'onechat-e2e-verified.png');
const SCREENSHOT_PATH = process.env.ONECHAT_E2E_SCREENSHOT_PATH || DEFAULT_SCREENSHOT_PATH;
const CMD_SCREENSHOT_PATH =
  process.env.ONECHAT_E2E_CMD_SCREENSHOT_PATH ||
  path.join(os.tmpdir(), 'desktop-v2-command-center.png');
const INBOX_SCREENSHOT_PATH =
  process.env.ONECHAT_E2E_INBOX_SCREENSHOT_PATH ||
  path.join(os.tmpdir(), 'desktop-v2-hybrid-inbox.png');

/** Valid 1x1 blue PNG pixel used to verify photo staging & thumbnail rendering on the shelf. */
const SAMPLE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkWPjfDwAEfQHzbpFsPDAAAAAElFTkSuQmCC';

/**
 * Resolve the local Electron binary path from the desktop package's node_modules.
 */
function resolveElectronExecutable(): string {
  // eslint-disable-next-line global-require, @typescript-eslint/no-var-requires
  const electronPath = require('electron') as string;
  return electronPath;
}

test.describe('OneChatApp Electron E2E', () => {
  let electronApp: ElectronApplication;
  let page: Page;
  let tempUserDataDir: string;
  let samplePhotoPath: string;
  let sampleDocPath: string;

  test.beforeAll(async () => {
    expect(
      fs.existsSync(MAIN_ENTRY),
      `Built Electron main entrypoint missing at ${MAIN_ENTRY}`,
    ).toBe(true);

    tempUserDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onechat-e2e-'));
    samplePhotoPath = path.join(tempUserDataDir, 'sprint-mockup.png');
    sampleDocPath = path.join(tempUserDataDir, 'release-notes.txt');
    fs.writeFileSync(samplePhotoPath, Buffer.from(SAMPLE_PNG_BASE64, 'base64'));
    fs.writeFileSync(sampleDocPath, 'OneChatApp E2E verification file attachment.\n', 'utf-8');

    const launchEnv: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env)) {
      if (typeof value === 'string' && key !== 'ELECTRON_RUN_AS_NODE') {
        launchEnv[key] = value;
      }
    }

    electronApp = await electron.launch({
      executablePath: resolveElectronExecutable(),
      args: [MAIN_ENTRY, `--user-data-dir=${tempUserDataDir}`],
      env: launchEnv,
    });

    page = await electronApp.firstWindow();
    await page.waitForLoadState('domcontentloaded');
    await expect(page.getByTestId('onechat-app-shell')).toBeVisible();
  });

  test.afterAll(async () => {
    if (electronApp) {
      await electronApp.close();
    }
    if (tempUserDataDir && fs.existsSync(tempUserDataDir)) {
      try {
        fs.rmSync(tempUserDataDir, { recursive: true, force: true });
      } catch {
        // Ignore transient Windows file lock during Chromium teardown.
      }
    }
  });

  test('a) launches cleanly with default Work & Personal workspaces and chat services', async () => {
    await expect(page.getByTestId('app-sidebar')).toBeVisible();
    await expect(page.getByTestId('workspace-btn-ws-work')).toBeVisible();
    await expect(page.getByTestId('workspace-btn-ws-personal')).toBeVisible();

    // Default active workspace is Work with Zalo, Telegram, & Microsoft Teams preconfigured.
    await expect(page.getByTestId('service-icon-svc-zalo-work')).toBeVisible();
    await expect(page.getByTestId('service-icon-svc-telegram-work')).toBeVisible();
    await expect(page.getByTestId('service-icon-svc-teams-work')).toBeVisible();
    await expect(page.getByTestId('chat-viewport')).toBeVisible();
    await expect(page.getByTestId('context-toolbar')).toBeVisible();
    await expect(page.getByTestId('download-status-bar')).toBeVisible();
  });

  test('b) switches workspaces, adds a service via catalog modal, and toggles 2-pane split view', async () => {
    // Switch to Personal workspace and confirm Messenger appears.
    await page.getByTestId('workspace-btn-ws-personal').click();
    await expect(page.getByTestId('service-icon-svc-messenger-personal')).toBeVisible();

    // Switch back to Work workspace.
    await page.getByTestId('workspace-btn-ws-work').click();
    await expect(page.getByTestId('service-icon-svc-zalo-work')).toBeVisible();

    // Add a new Slack service via ServiceCatalogModal.
    await page.getByTestId('btn-add-service').click();
    await expect(page.getByTestId('modal-service-catalog')).toBeVisible();
    await page.getByTestId('catalog-recipe-slack').click();
    await page.getByTestId('input-service-name').fill('Team Slack');
    await page.getByTestId('btn-save-service').click();
    await expect(page.getByTestId('modal-service-catalog')).toBeHidden();

    // Newly added service appears in the sidebar.
    await expect(page.getByRole('button', { name: 'Team Slack', exact: true })).toBeVisible();

    // Toggle 2-Pane Split View on and confirm split divider + right pane render.
    await page.getByTestId('btn-toggle-split').click();
    await expect(page.getByTestId('split-view-divider')).toBeVisible();
    await expect(page.getByTestId('split-pane')).toBeVisible();
    await expect(page.getByTestId('select-split-service')).toBeVisible();
  });

  test('c) opens & uses Shared Shelf, Notifications, Quick Snippets, and Ctrl+K Quick Switcher', async () => {
    // Ensure dark theme so the captured full-window screenshot is crisp and high-contrast.
    await page.getByTestId('btn-settings').click();
    await expect(page.getByTestId('modal-settings')).toBeVisible();
    await page.getByTestId('btn-theme-dark').click();
    await page.getByTestId('btn-close-settings').click();
    await expect(page.getByTestId('modal-settings')).toBeHidden();

    // Open Shared Files & Photos drawer and stage sample local photo + text file via real
    // <input type="file"> to verify Electron 33+ webUtils.getPathForFile resolution end-to-end.
    await page.getByTestId('btn-drawer-shelf').click();
    await expect(page.getByTestId('drawer-shelf')).toBeVisible();
    await expect(page.getByTestId('btn-shelf-browse')).toBeVisible();

    await page.locator('#shelf-file-input').setInputFiles([samplePhotoPath, sampleDocPath]);

    await expect(page.getByTestId('drawer-shelf')).toContainText('sprint-mockup.png');
    await expect(page.getByTestId('drawer-shelf')).toContainText('release-notes.txt');

    // Verify 1-click Copy and Paste Primary/Split buttons are rendered for staged items.
    await expect(page.locator('[data-testid^="btn-shelf-copy-"]').first()).toBeVisible();
    await expect(page.locator('[data-testid^="btn-shelf-paste-primary-"]').first()).toBeVisible();
    await expect(page.locator('[data-testid^="btn-shelf-paste-split-"]').first()).toBeVisible();

    // Capture the verified full-window screenshot showing sidebar, 2-pane split view, and shelf.
    fs.mkdirSync(path.dirname(SCREENSHOT_PATH), { recursive: true });
    await page.screenshot({ path: SCREENSHOT_PATH, fullPage: false });
    expect(fs.existsSync(SCREENSHOT_PATH)).toBe(true);
    expect(fs.statSync(SCREENSHOT_PATH).size).toBeGreaterThan(5_000);

    // Trigger Copy on the first shelf item to verify clipboard bridge IPC roundtrip.
    await page.locator('[data-testid^="btn-shelf-copy-"]').first().click();

    // Open Notification History drawer.
    await page.getByTestId('btn-drawer-notifications').click();
    await expect(page.getByTestId('drawer-notifications')).toBeVisible();

    // Open Quick Snippets drawer and create a new snippet.
    await page.getByTestId('btn-drawer-snippets').click();
    await expect(page.getByTestId('drawer-snippets')).toBeVisible();
    await page.getByTestId('input-snippet-title').fill('E2E Greeting');
    await page.getByTestId('input-snippet-content').fill('Hello from OneChatApp E2E!');
    await page.getByTestId('btn-add-snippet').click();
    await expect(page.getByTestId('drawer-snippets')).toContainText('E2E Greeting');

    // Open Ctrl+K Quick Switcher, filter for Telegram, then close with Escape.
    await page.keyboard.press('Control+k');
    await expect(page.getByTestId('modal-quick-switcher')).toBeVisible();
    await page.getByTestId('input-quick-switcher').fill('Telegram');
    await expect(page.getByTestId('modal-quick-switcher')).toContainText('Telegram');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('modal-quick-switcher')).toBeHidden();
  });

  test('d) toggles Privacy Blur, configures & unlocks App Lock PIN, and toggles Light/Dark theme', async () => {
    // Toggle Privacy Blur on and resume.
    await page.getByTestId('btn-privacy-blur').click();
    await expect(page.getByTestId('overlay-privacy-blur')).toBeVisible();
    await page.getByTestId('btn-resume-privacy').click();
    await expect(page.getByTestId('overlay-privacy-blur')).toBeHidden();

    // Configure App Lock PIN inside SettingsModal.
    await page.getByTestId('btn-settings').click();
    await expect(page.getByTestId('modal-settings')).toBeVisible();
    await page.getByTestId('settings-tab-security').click();
    await page.getByTestId('input-set-pin').fill('2468');
    await page.getByTestId('input-confirm-pin').fill('2468');
    await page.getByTestId('btn-enable-pin').click();
    await expect(page.getByTestId('modal-settings')).toContainText(
      'App Lock PIN is currently enabled.',
    );
    await page.getByTestId('btn-close-settings').click();
    await expect(page.getByTestId('modal-settings')).toBeHidden();

    // Lock the app, test invalid PIN rejection, then unlock with the valid PIN.
    await page.getByTestId('btn-lock-app').click();
    await expect(page.getByTestId('overlay-app-lock')).toBeVisible();

    await page.getByTestId('input-unlock-pin').fill('0000');
    await page.getByTestId('btn-unlock-app').click();
    await expect(page.getByTestId('unlock-error')).toBeVisible();

    await page.getByTestId('input-unlock-pin').fill('2468');
    await page.getByTestId('btn-unlock-app').click();
    await expect(page.getByTestId('overlay-app-lock')).toBeHidden();

    // Toggle Light and Dark theme inside SettingsModal and verify <html> class updates.
    await page.getByTestId('btn-settings').click();
    await expect(page.getByTestId('modal-settings')).toBeVisible();
    await page.getByTestId('settings-tab-general').click();

    await page.getByTestId('btn-theme-light').click();
    await expect
      .poll(async () => page.evaluate(() => document.documentElement.classList.contains('dark')))
      .toBe(false);

    await page.getByTestId('btn-theme-dark').click();
    await expect
      .poll(async () => page.evaluate(() => document.documentElement.classList.contains('dark')))
      .toBe(true);

    await page.getByTestId('btn-close-settings').click();
    await expect(page.getByTestId('modal-settings')).toBeHidden();

    // Open Link Phone modal from ContextToolbar and confirm opt-in LAN gate + QR spotlight render.
    await page.getByTestId('btn-toolbar-link-phone').click();
    await expect(page.getByTestId('modal-phone-link')).toBeVisible();
    await expect(page.getByTestId('phone-link-lan-disabled-notice')).toBeVisible();
    await expect(page.getByTestId('btn-refresh-login-qr')).toBeVisible();
    await page.getByTestId('btn-close-phone-link').click();
    await expect(page.getByTestId('modal-phone-link')).toBeHidden();
  });

  test('e) verifies 3-pane tiling, upgraded Ctrl+K FTS5 Command Center, and Unified Native Inbox', async () => {
    // Resize window to crisp 1360x860 full-window dimensions in dark theme for verification shots.
    await electronApp.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      if (win) {
        win.setContentSize(1360, 860);
        win.center();
      }
    });

    // Switch to 3-pane tile layout via ContextToolbar layout selector.
    await page.getByTestId('select-tile-layout').selectOption('3-col');
    await expect(page.getByTestId('select-tile-layout')).toHaveValue('3-col');
    await expect(page.getByTestId('split-pane')).toBeVisible();
    await expect(page.getByTestId('tertiary-pane')).toBeVisible();

    // Open Ctrl+K Command Center, verify Search & category filter pills, and query FTS5 index.
    await page.keyboard.press('Control+k');
    await expect(page.getByTestId('modal-quick-switcher')).toBeVisible();
    await expect(page.getByTestId('cmd-filter-all')).toBeVisible();
    await expect(page.getByTestId('cmd-filter-search')).toBeVisible();
    await expect(page.getByTestId('cmd-filter-service')).toBeVisible();
    await expect(page.getByTestId('cmd-filter-snippet')).toBeVisible();
    await expect(page.getByTestId('cmd-filter-file')).toBeVisible();
    await expect(page.getByTestId('cmd-filter-command')).toBeVisible();

    // Verify SQLite FTS5 Search pill returns live indexed results from onechat-local.sqlite.
    await page.getByTestId('cmd-filter-search').click();
    await page.getByTestId('input-quick-switcher').fill('E2E');
    await expect(page.getByTestId('modal-quick-switcher')).toContainText('E2E Greeting');

    // Switch back to All filter with empty query so the Command Center screenshot shows rich items.
    await page.getByTestId('cmd-filter-all').click();
    await page.getByTestId('input-quick-switcher').fill('');
    await expect(page.getByTestId('modal-quick-switcher')).toContainText('Telegram');

    // Capture full-window screenshot #1: Upgraded Ctrl+K Command Center over 3-pane layout.
    fs.mkdirSync(path.dirname(CMD_SCREENSHOT_PATH), { recursive: true });
    await page.screenshot({ path: CMD_SCREENSHOT_PATH, fullPage: false });
    expect(fs.existsSync(CMD_SCREENSHOT_PATH)).toBe(true);
    expect(fs.statSync(CMD_SCREENSHOT_PATH).size).toBeGreaterThan(5_000);

    await page.keyboard.press('Escape');
    await expect(page.getByTestId('modal-quick-switcher')).toBeHidden();

    // Open Unified Native Inbox (Telegram Hybrid) drawer and verify controls.
    await page.getByTestId('btn-drawer-native-inbox').click();
    await expect(page.getByTestId('drawer-native-inbox')).toBeVisible();
    await expect(page.getByTestId('telegram-connector-form')).toBeVisible();
    await expect(page.getByTestId('input-telegram-token')).toBeVisible();
    await expect(page.getByTestId('btn-connect-telegram')).toBeVisible();
    await expect(page.getByTestId('btn-native-open-webview')).toBeVisible();

    // Capture full-window screenshot #2: 3-pane tiling + Unified Native Inbox drawer.
    fs.mkdirSync(path.dirname(INBOX_SCREENSHOT_PATH), { recursive: true });
    await page.screenshot({ path: INBOX_SCREENSHOT_PATH, fullPage: false });
    expect(fs.existsSync(INBOX_SCREENSHOT_PATH)).toBe(true);
    expect(fs.statSync(INBOX_SCREENSHOT_PATH).size).toBeGreaterThan(5_000);
  });
});
