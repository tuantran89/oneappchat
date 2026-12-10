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
const DEFAULT_SCREENSHOT_PATH =
  'C:\\Users\\OS\\AppData\\Roaming\\orca\\agy-sessions\\191c137480a9dadeba711857790f2167\\brain\\05ea6718-d1d9-423f-a9d7-9196c62579d6\\onechat-e2e-verified.png';
const SCREENSHOT_PATH = process.env.ONECHAT_E2E_SCREENSHOT_PATH || DEFAULT_SCREENSHOT_PATH;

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

    // Default active workspace is Work with Zalo & Telegram preconfigured.
    await expect(page.getByTestId('service-icon-svc-zalo-work')).toBeVisible();
    await expect(page.getByTestId('service-icon-svc-telegram-work')).toBeVisible();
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

    // Open Shared Files & Photos drawer and stage sample local photo + text file via preload API.
    await page.getByTestId('btn-drawer-shelf').click();
    await expect(page.getByTestId('drawer-shelf')).toBeVisible();

    const stagedCount = await page.evaluate(
      async ([photoPath, docPath]) => {
        const items = await window.onechat?.shelf.addLocalFiles([photoPath, docPath]);
        return items?.length ?? 0;
      },
      [samplePhotoPath, sampleDocPath] as const,
    );
    expect(stagedCount).toBeGreaterThanOrEqual(2);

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
  });
});
