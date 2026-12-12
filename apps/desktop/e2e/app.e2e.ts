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

const DEFAULT_BRAIN_DIR = path.join(
  os.homedir(),
  'AppData',
  'Roaming',
  'orca',
  'agy-sessions',
  '191c137480a9dadeba711857790f2167',
  'brain',
  '2e1e02a5-e65a-4413-a40a-e7fd31a04fee',
);
const BRAIN_DIR = process.env.ONECHAT_E2E_BRAIN_DIR || DEFAULT_BRAIN_DIR;

const SHOT_01 = path.join(BRAIN_DIR, '01-workspace-bar-and-readable-sidebar.png');
const SHOT_02 = path.join(BRAIN_DIR, '02-grouped-vietnamese-catalog-add.png');
const SHOT_03 = path.join(BRAIN_DIR, '03-floating-inbox-multi-connectors.png');
const SHOT_04 = path.join(BRAIN_DIR, '04-four-shape-layout-popover.png');

/** Valid 1x1 blue PNG pixel used to verify photo staging & thumbnail rendering on the shelf. */
const SAMPLE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkWPjfDwAEfQHzbpFsPDAAAAAElFTkSuQmCC';

/**
 * Resolve the local Electron binary path from the desktop package's node_modules.
 */
function resolveElectronExecutable(): string {
  // eslint-disable-next-line global-require, @typescript-eslint/no-var-requires
  return require('electron') as string;
}

/**
 * Capture a full-window screenshot at the consistent verification size and verify non-empty PNG.
 */
async function captureShot(page: Page, targetPath: string): Promise<void> {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  await page.screenshot({ path: targetPath, fullPage: false });
  expect(fs.existsSync(targetPath)).toBe(true);
  expect(fs.statSync(targetPath).size).toBeGreaterThan(5_000);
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

    // Normalize window dimensions and enforce dark theme across all timeline screenshots.
    await electronApp.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      if (win) {
        win.setContentSize(1360, 860);
        win.center();
      }
    });
    await page.getByTestId('btn-sidebar-more').click();
    await page.getByTestId('btn-settings').click();
    await expect(page.getByTestId('modal-settings')).toBeVisible();
    await page.getByTestId('settings-tab-general').click();
    await page.getByTestId('setting-language').selectOption('vi');
    await page.getByTestId('btn-theme-dark').click();
    await expect
      .poll(async () => page.evaluate(() => document.documentElement.classList.contains('dark')))
      .toBe(true);
    await page.getByTestId('btn-close-settings').click();
    await expect(page.getByTestId('modal-settings')).toBeHidden();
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

  test('1) verifies titlebar workspace bar, readable 200px/64px sidebar, and 3+more footer', async () => {
    const titlebar = page.getByTestId('app-titlebar');
    await expect(titlebar).toBeVisible();
    await expect(page.getByTestId('workspace-btn-ws-work')).toContainText('Work');
    await expect(page.getByTestId('workspace-btn-ws-personal')).toContainText('Personal');

    // Left sidebar defaults to ~200px with readable account labels without tooltips.
    const sidebar = page.getByTestId('app-sidebar');
    await expect(sidebar).toBeVisible();
    await expect(page.getByTestId('service-icon-svc-zalo-work')).toContainText('Zalo');
    await expect(page.getByTestId('service-icon-svc-telegram-work')).toContainText('Telegram');
    await expect(page.getByTestId('service-icon-svc-teams-work')).toContainText('Teams');

    const expandedBox = await sidebar.boundingBox();
    expect(expandedBox?.width).toBeGreaterThanOrEqual(190);
    expect(expandedBox?.width).toBeLessThanOrEqual(210);

    // Exactly 3 primary bottom buttons + overflow trigger.
    await expect(page.getByTestId('btn-add-service')).toBeVisible();
    await expect(page.getByTestId('btn-drawer-shelf')).toBeVisible();
    await expect(page.getByTestId('btn-drawer-notifications')).toBeVisible();
    await expect(page.getByTestId('btn-sidebar-more')).toBeVisible();

    // Capture screenshot #1 showing titlebar workspace strip + readable ~200px sidebar.
    await captureShot(page, SHOT_01);

    // Collapse to ~64px and expand back to ~200px.
    await page.getByTestId('btn-toggle-sidebar').click();
    await expect
      .poll(async () => (await sidebar.boundingBox())?.width ?? 0)
      .toBeLessThanOrEqual(72);
    await page.getByTestId('btn-toggle-sidebar').click();
    await expect
      .poll(async () => (await sidebar.boundingBox())?.width ?? 0)
      .toBeGreaterThanOrEqual(190);

    // Test + Add Workspace popover and right-click WorkspacePopover menu.
    await page.getByTestId('btn-add-workspace').click();
    await expect(page.getByTestId('add-workspace-popover')).toBeVisible();
    await page.getByTestId('input-new-workspace-name').fill('Khách hàng E2E');
    await page.getByTestId('btn-confirm-add-workspace').click();
    const newWsBtn = page.getByRole('button', { name: 'Bàn làm việc Khách hàng E2E' });
    await expect(newWsBtn).toBeVisible();

    await newWsBtn.click({ button: 'right' });
    await expect(page.getByTestId('workspace-popover')).toBeVisible();
    await page.getByTestId('btn-delete-workspace').click();
    await page.getByTestId('btn-confirm-delete-workspace').click();
    await expect(newWsBtn).toBeHidden();
    await page.getByTestId('workspace-btn-ws-work').click();
  });

  test('2) verifies grouped Vietnamese catalog, friction-free Gmail/Drive add, and isolated Zalo', async () => {
    await page.getByTestId('btn-add-service').click();
    const modal = page.getByTestId('modal-service-catalog');
    await expect(modal).toBeVisible();

    // Verify Vietnamese category headers.
    await Promise.all(
      ['Nhắn tin', 'Email', 'Lịch và họp', 'File', 'Nhóm làm việc', 'Khác'].map((groupLabel) =>
        expect(modal).toContainText(groupLabel),
      ),
    );

    // Search and pick Gmail: verify friction-free UI (only Tên hiển thị + Thêm).
    await page.getByTestId('input-catalog-search').fill('Gmail');
    await page.getByTestId('catalog-recipe-gmail').click();
    await expect(page.getByTestId('input-service-name')).toBeVisible();
    await expect(page.getByTestId('btn-save-service')).toContainText('Thêm');
    await expect(page.getByTestId('input-service-url')).toBeHidden();
    await expect(page.getByTestId('select-proxy-mode')).toBeHidden();
    await expect(page.getByTestId('input-service-css')).toBeHidden();
    await expect(page.getByTestId('toggle-service-internal-routing')).toBeHidden();

    // Check Google Drive is equally friction-free, then return to Gmail for screenshot #2.
    await page.getByTestId('input-catalog-search').fill('Drive');
    await page.getByTestId('catalog-recipe-google-drive').click();
    await expect(page.getByTestId('input-service-url')).toBeHidden();

    await page.getByTestId('input-catalog-search').fill('');
    await page.getByTestId('catalog-recipe-gmail').click();
    await page.getByTestId('input-service-name').fill('Gmail Công việc');

    // Capture screenshot #2 showing grouped Vietnamese catalog + friction-free Gmail add.
    await captureShot(page, SHOT_02);
    await page.getByTestId('btn-save-service').click();
    await expect(modal).toBeHidden();
    await expect(page.getByRole('button', { name: 'Gmail Công việc', exact: true })).toBeVisible();

    // Add two Zalo accounts and confirm both default to isolated private sessions.
    const addZaloAccount = async (label: string): Promise<void> => {
      await page.getByTestId('btn-add-service').click();
      await page.getByTestId('catalog-recipe-zalo').click();
      await page.getByTestId('input-service-name').fill(label);
      await page.getByTestId('btn-save-service').click();
      await expect(modal).toBeHidden();
    };
    const assertZaloPrivateSession = async (label: string): Promise<void> => {
      const btn = page.getByRole('button', { name: label, exact: true });
      await expect(btn).toBeVisible();
      await btn.click({ button: 'right' });
      await page.getByRole('menuitem', { name: 'Đổi tên / Chỉnh sửa' }).click();
      await expect(page.getByTestId('select-service-profile-mode')).toHaveValue('private');
      await page.keyboard.press('Escape');
      await expect(modal).toBeHidden();
    };
    await addZaloAccount('Zalo công việc');
    await addZaloAccount('Zalo cá nhân');
    await assertZaloPrivateSession('Zalo công việc');
    await assertZaloPrivateSession('Zalo cá nhân');
  });

  test('3) verifies floating Esc overlays without viewport shrink, 5 API connectors, and 4-shape layout', async () => {
    const viewport = page.locator('#chat-viewport');
    await expect(viewport).toBeVisible();
    const initialViewportWidth = (await viewport.boundingBox())?.width ?? 0;
    expect(initialViewportWidth).toBeGreaterThan(600);

    // Open Thông báo & Hộp thư API floating panel and confirm viewport width is unchanged.
    await page.getByTestId('btn-drawer-notifications').click();
    await expect(page.getByTestId('drawer-notifications')).toBeVisible();
    expect((await viewport.boundingBox())?.width).toBe(initialViewportWidth);

    // Switch to Hộp thư API and verify all 5 native connector providers alongside WebView Zalo.
    await page.getByTestId('tab-drawer-native-inbox').click();
    await expect(page.getByTestId('drawer-native-inbox')).toBeVisible();
    await Promise.all(
      (['telegram', 'slack', 'discord', 'microsoft-graph', 'google'] as const).map((provider) =>
        expect(page.getByTestId(`provider-tab-${provider}`)).toBeVisible(),
      ),
    );
    await expect(page.getByTestId('btn-tg-mode-bot')).toBeVisible();
    await expect(page.getByTestId('btn-tg-mode-mtproto')).toBeVisible();
    await expect(page.getByTestId('btn-native-open-webview')).toBeVisible();

    // Capture screenshot #3 showing floating Hộp thư API with 5 connectors over unshrunk viewport.
    await captureShot(page, SHOT_03);

    // Dismiss with Esc.
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('drawer-notifications')).toBeHidden();

    // Open Tin nhắn mẫu overlay without shrinking viewport, add snippet, and dismiss with Esc.
    await page.getByTestId('btn-sidebar-more').click();
    await page.getByTestId('btn-drawer-snippets').click();
    await expect(page.getByTestId('drawer-snippets')).toBeVisible();
    expect((await viewport.boundingBox())?.width).toBe(initialViewportWidth);

    await page.getByTestId('input-snippet-title').fill('E2E Greeting');
    await page.getByTestId('input-snippet-content').fill('Hello from OneChatApp E2E!');
    await page.getByTestId('btn-add-snippet').click();
    await expect(page.getByTestId('drawer-snippets')).toContainText('E2E Greeting');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('drawer-snippets')).toBeHidden();

    // Verify editable zoom input and +/- controls in ContextToolbar.
    const zoomInput = page.getByTestId('input-zoom-percent');
    await zoomInput.fill('120');
    await zoomInput.press('Enter');
    await expect(zoomInput).toHaveValue('120%');
    await page.getByTestId('btn-zoom-out').click();
    await expect(zoomInput).toHaveValue('110%');

    // Open 4-shape TileLayoutPopover, verify Vietnamese presets, and switch to 2-top-1-bottom.
    await page.getByTestId('btn-layout-popover').click();
    const layoutPopover = page.getByTestId('tile-layout-popover');
    await expect(layoutPopover).toBeVisible();
    await expect(page.getByTestId('layout-option-single')).toContainText('Một cột');
    await expect(page.getByTestId('layout-option-2-col')).toContainText('Hai cột');
    await expect(page.getByTestId('layout-option-3-col')).toContainText('Ba cột');
    await expect(page.getByTestId('layout-option-2-top-1-bottom')).toContainText(
      'Hai trên một dưới',
    );

    await page.getByTestId('layout-option-2-top-1-bottom').click();
    await expect(page.getByTestId('primary-pane')).toBeVisible();
    await expect(page.getByTestId('split-pane')).toBeVisible();
    await expect(page.getByTestId('tertiary-pane')).toBeVisible();

    // Capture screenshot #4 showing the 4-shape TileLayoutPopover over the 3-pane layout.
    await captureShot(page, SHOT_04);
    await page.keyboard.press('Escape');
    await expect(layoutPopover).toBeHidden();
  });

  test('4) verifies Shared Shelf, Ctrl+K FTS5 Command Center, Privacy Blur, App Lock, & Phone Link', async () => {
    // Stage sample files in Shared Shelf via real <input type="file">.
    await page.getByTestId('btn-drawer-shelf').click();
    await expect(page.getByTestId('drawer-shelf')).toBeVisible();
    await page.locator('#shelf-file-input').setInputFiles([samplePhotoPath, sampleDocPath]);
    await expect(page.getByTestId('drawer-shelf')).toContainText('sprint-mockup.png');
    await expect(page.getByTestId('drawer-shelf')).toContainText('release-notes.txt');
    await page.locator('[data-testid^="btn-shelf-copy-"]').first().click();
    await page.getByTestId('btn-drawer-shelf').click();
    await expect(page.getByTestId('drawer-shelf')).toBeHidden();

    // Open Ctrl+K Command Center and verify SQLite FTS5 Search pill.
    await page.keyboard.press('Control+k');
    await expect(page.getByTestId('modal-quick-switcher')).toBeVisible();
    await page.getByTestId('cmd-filter-search').click();
    await page.getByTestId('input-quick-switcher').fill('E2E');
    await expect(page.getByTestId('modal-quick-switcher')).toContainText('E2E Greeting');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('modal-quick-switcher')).toBeHidden();

    // Privacy Blur toggle via overflow menu.
    await page.getByTestId('btn-sidebar-more').click();
    await page.getByTestId('btn-privacy-blur').click();
    await expect(page.getByTestId('overlay-privacy-blur')).toBeVisible();
    await page.getByTestId('btn-resume-privacy').click();
    await expect(page.getByTestId('overlay-privacy-blur')).toBeHidden();

    // Configure & test App Lock PIN in SettingsModal.
    await page.getByTestId('btn-sidebar-more').click();
    await page.getByTestId('btn-settings').click();
    await expect(page.getByTestId('modal-settings')).toBeVisible();
    await page.getByTestId('settings-tab-security').click();
    await page.getByTestId('input-set-pin').fill('2468');
    await page.getByTestId('input-confirm-pin').fill('2468');
    await page.getByTestId('btn-enable-pin').click();
    await expect(page.getByTestId('modal-settings')).toContainText('Khóa mã PIN đang được bật.');
    await page.getByTestId('btn-close-settings').click();

    await page.getByTestId('btn-sidebar-more').click();
    await page.getByTestId('btn-lock-app').click();
    await expect(page.getByTestId('overlay-app-lock')).toBeVisible();
    await page.getByTestId('input-unlock-pin').fill('0000');
    await page.getByTestId('btn-unlock-app').click();
    await expect(page.getByTestId('unlock-error')).toBeVisible();
    await page.getByTestId('input-unlock-pin').fill('2468');
    await page.getByTestId('btn-unlock-app').click();
    await expect(page.getByTestId('overlay-app-lock')).toBeHidden();

    // Open Link Phone modal from ContextToolbar.
    await page.getByTestId('btn-toolbar-link-phone').click();
    await expect(page.getByTestId('modal-phone-link')).toBeVisible();
    await expect(page.getByTestId('phone-link-lan-disabled-notice')).toBeVisible();
    await expect(page.getByTestId('btn-refresh-login-qr')).toBeVisible();
    await page.getByTestId('btn-close-phone-link').click();
    await expect(page.getByTestId('modal-phone-link')).toBeHidden();
  });
});
