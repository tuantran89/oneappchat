import type { DesktopPaneMode, RecipeId } from '@onechat/shared';

const MULTI_COLUMN_RECIPES = new Set<RecipeId>([
  'zalo',
  'whatsapp',
  'telegram',
]);

/**
 * Recipes whose web apps already ship native narrow-pane responsive layouts and collapsible
 * chat drawers; forcing `display: none` compact CSS conflicts with their virtualized panes.
 */
const NATIVE_RESPONSIVE_RECIPES = new Set<RecipeId>(['messenger', 'teams']);

interface CompactRecipeSelectors {
  listSelectors: readonly string[];
  chatSelectors: readonly string[];
  itemSelectors: readonly string[];
}

const COMPACT_SELECTORS_BY_RECIPE: Partial<Record<RecipeId, CompactRecipeSelectors>> = {
  zalo: {
    listSelectors: ['#conversationListId', '.conv-list-ctn', '[data-id="div_Left_Tab"]'],
    chatSelectors: ['#chatViewContainer', '#main-chat', '.chat-view-container'],
    itemSelectors: ['.conv-item', '[data-id*="conv"]', '[role="listitem"]', '[role="row"]'],
  },
  whatsapp: {
    listSelectors: ['#side'],
    chatSelectors: ['#main'],
    itemSelectors: [
      '#pane-side [role="listitem"]',
      '#pane-side [role="row"]',
      '[data-testid="cell-frame-container"]',
    ],
  },
  telegram: {
    listSelectors: ['#column-left', '.left-column'],
    chatSelectors: ['#column-center', '.middle-column'],
    itemSelectors: ['.chat-item-clickable', '.ListItem', '.chatlist-chat', '[role="listitem"]'],
  },
};

/**
 * Determines whether a service pane should activate `<700px` compact responsive CSS
 * based on its current DIP width and optional per-service `desktopPaneMode` override.
 *
 * @param paneWidth - Current width of the service pane in DIPs.
 * @param mode - Optional per-service pane mode (`auto`, `compact`, or `desktop`).
 * @returns True when compact pane adaptation should be active.
 */
export function shouldUseCompactPane(paneWidth: number, mode?: DesktopPaneMode): boolean {
  return mode === 'compact' || (mode !== 'desktop' && paneWidth > 0 && paneWidth < 700);
}

/**
 * Builds the CSS ruleset injected into `<style id="__onechat_compact_css">` when compact
 * pane adaptation is active. Keeps Desktop Chrome User-Agent untouched while removing wide
 * `min-width` locks and enabling single-column list/chat switching for multi-column messengers.
 *
 * @param recipeId - Effective service recipe identifier.
 * @returns CSS stylesheet text.
 */
function buildCompactCssText(recipeId: RecipeId): string {
  const baseCss =
    'html, body, #app, #root { ' +
    'min-width: 0 !important; max-width: 100vw !important; overflow-x: hidden !important; ' +
    '}';

  const selectors = COMPACT_SELECTORS_BY_RECIPE[recipeId];
  if (!selectors) {
    return baseCss;
  }

  const listJoined = selectors.listSelectors.join(', ');
  const chatJoined = selectors.chatSelectors.join(', ');

  const listModeListRules = selectors.listSelectors
    .map((sel) => `html[data-onechat-compact-view="list"] ${sel}`)
    .join(', ');
  const listModeChatRules = selectors.chatSelectors
    .map((sel) => `html[data-onechat-compact-view="list"] ${sel}`)
    .join(', ');

  const chatModeListRules = selectors.listSelectors
    .map((sel) => `html[data-onechat-compact-view="chat"] ${sel}`)
    .join(', ');
  const chatModeChatRules = selectors.chatSelectors
    .map((sel) => `html[data-onechat-compact-view="chat"] ${sel}`)
    .join(', ');

  const fullPaneRule =
    '{ width: 100% !important; max-width: 100vw !important; ' +
    'min-width: 0 !important; flex: 1 1 100% !important; }';

  const backButtonCss =
    '#__onechat_back_to_list { ' +
    'position: fixed; top: 10px; left: 10px; z-index: 2147483647; ' +
    'padding: 6px 12px; border-radius: 9999px; border: 1px solid rgba(255,255,255,0.22); ' +
    'background: rgba(15,23,42,0.88); color: #f8fafc; font-size: 12px; font-weight: 600; ' +
    'cursor: pointer; box-shadow: 0 4px 12px rgba(0,0,0,0.28); ' +
    'font-family: system-ui, -apple-system, sans-serif; ' +
    '}';

  return [
    baseCss,
    `/* ${listJoined} | ${chatJoined} */`,
    `${listModeChatRules} { display: none !important; }`,
    `${listModeListRules} ${fullPaneRule}`,
    `${chatModeListRules} { display: none !important; }`,
    `${chatModeChatRules} ${fullPaneRule}`,
    backButtonCss,
  ].join('\n');
}

/**
 * Builds a main-world JavaScript snippet that toggles `<700px` compact pane adaptation
 * cleanly in-place without reloading the page or modifying the Desktop Chrome User-Agent.
 *
 * @param recipeId - Effective service recipe identifier.
 * @param enableCompact - Whether compact adaptation is enabled (`true`) or cleared (`false`).
 * @param language - Display language for the back button injected by OneChat.
 * @returns Self-contained JavaScript source string for `webContents.executeJavaScript`.
 */
export function buildCompactPaneAdaptationScript(
  recipeId: RecipeId,
  enableCompact: boolean,
  language: 'en' | 'vi' = 'en',
): string {
  const STYLE_ID = '__onechat_compact_css';
  const BACK_BTN_ID = '__onechat_back_to_list';

  if (!enableCompact || NATIVE_RESPONSIVE_RECIPES.has(recipeId)) {
    return `(function() {
  try {
    var root = document.documentElement;
    if (root) {
      root.removeAttribute('data-onechat-compact-active');
      root.removeAttribute('data-onechat-compact-view');
    }
    var styleEl = document.getElementById(${JSON.stringify(STYLE_ID)});
    if (styleEl && styleEl.parentNode) {
      styleEl.parentNode.removeChild(styleEl);
    }
    var backBtn = document.getElementById(${JSON.stringify(BACK_BTN_ID)});
    if (backBtn && backBtn.parentNode) {
      backBtn.parentNode.removeChild(backBtn);
    }
  } catch (_) {}
})();`;
  }

  const isMultiColumn = MULTI_COLUMN_RECIPES.has(recipeId);
  const selectors = COMPACT_SELECTORS_BY_RECIPE[recipeId];
  const itemSelectorQuery = selectors ? selectors.itemSelectors.join(', ') : '';
  const cssText = buildCompactCssText(recipeId);

  return `(function() {
  try {
    var root = document.documentElement;
    if (!root) { return; }
    root.setAttribute('data-onechat-compact-active', 'true');
    var styleId = ${JSON.stringify(STYLE_ID)};
    var backBtnId = ${JSON.stringify(BACK_BTN_ID)};
    var styleEl = document.getElementById(styleId);
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = styleId;
      (document.head || root).appendChild(styleEl);
    }
    styleEl.textContent = ${JSON.stringify(cssText)};

    var isMultiColumn = ${JSON.stringify(isMultiColumn)};
    if (!isMultiColumn) {
      root.removeAttribute('data-onechat-compact-view');
      var staleBtn = document.getElementById(backBtnId);
      if (staleBtn && staleBtn.parentNode) {
        staleBtn.parentNode.removeChild(staleBtn);
      }
      return;
    }

    if (root.getAttribute('data-onechat-compact-view') !== 'chat') {
      root.setAttribute('data-onechat-compact-view', 'list');
    }

    window.__onechatCompactBackLabel = ${JSON.stringify(language === 'vi' ? '← Danh sách' : '← Back to list')};
    var existingBackButton = document.getElementById(backBtnId);
    if (existingBackButton) {
      existingBackButton.textContent = window.__onechatCompactBackLabel;
    }

    function notifyLayoutResize() {
      var fire = function() {
        try {
          if (typeof window.dispatchEvent === 'function' && typeof Event === 'function') {
            window.dispatchEvent(new Event('resize'));
          }
        } catch (_) {}
      };
      if (typeof window.requestAnimationFrame === 'function') {
        window.requestAnimationFrame(fire);
      } else {
        fire();
      }
    }

    function ensureBackButton() {
      if (document.getElementById(backBtnId)) { return; }
      var btn = document.createElement('button');
      btn.id = backBtnId;
      btn.type = 'button';
      btn.textContent = window.__onechatCompactBackLabel;
      btn.addEventListener('click', function(ev) {
        if (ev && typeof ev.stopPropagation === 'function') {
          ev.stopPropagation();
        }
        root.setAttribute('data-onechat-compact-view', 'list');
        if (btn.parentNode) {
          btn.parentNode.removeChild(btn);
        }
        notifyLayoutResize();
      });
      var host = document.body || root;
      if (host) {
        host.appendChild(btn);
      }
    }

    window.__onechatCompactItemQuery = ${JSON.stringify(itemSelectorQuery)};
    if (!window.__onechatCompactListenerAttached) {
      window.__onechatCompactListenerAttached = true;
      document.addEventListener('click', function(event) {
        if (root.getAttribute('data-onechat-compact-active') !== 'true') { return; }
        var target = event && event.target;
        if (!target || typeof target.closest !== 'function') { return; }
        if (target.closest('#' + backBtnId)) { return; }
        var query = window.__onechatCompactItemQuery;
        if (!query) { return; }
        if (target.closest(query)) {
          root.setAttribute('data-onechat-compact-view', 'chat');
          ensureBackButton();
          notifyLayoutResize();
        }
      }, true);
    }
  } catch (_) {}
})();`;
}
