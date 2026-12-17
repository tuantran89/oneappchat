import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BedDouble,
  Columns2,
  Columns3,
  Database,
  EyeOff,
  FileText,
  LayoutGrid,
  MessageSquareText,
  Lock,
  Moon,
  Paperclip,
  Plus,
  Search,
  Settings,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { resolveEffectiveRecipe, type ServiceInstance } from '@onechat/shared';
import { ServiceIcon } from './ServiceIcon';
import { useTranslation } from '../lib/i18n';
import { getActiveWorkspace, useAppStore } from '../stores/useAppStore';
import { formatBytes, fuzzyMatch } from '../lib/utils';

type CommandCategory = 'Service' | 'Workspace' | 'Snippet' | 'File' | 'Command' | 'Search';
type FilterCategory = 'All' | CommandCategory;

interface SwitcherItem {
  id: string;
  category: CommandCategory;
  label: string;
  subtitle: string;
  searchExtra?: string;
  accentColor?: string;
  /** Service instance for app rows (renders its real icon). */
  service?: ServiceInstance;
  /** Direct unread count shown on app rows. */
  unread?: number;
  run: () => void;
  runAlt?: () => void;
}

/**
 * Ctrl+K Global Command Center modal providing instant diacritic-insensitive fuzzy search
 * across services, workspaces, snippets, shared shelf files, SQLite FTS5 hits, and commands.
 */
export function QuickSwitcher(): React.ReactElement {
  const t = useTranslation();
  const FILTER_CATEGORIES: ReadonlyArray<{ id: FilterCategory; label: string }> = [
    { id: 'All', label: t('All') },
    { id: 'Search', label: t('Search') },
    { id: 'Service', label: t('Apps') },
    { id: 'Workspace', label: t('Workspace') },
    { id: 'Snippet', label: t('Snippets') },
    { id: 'File', label: t('Shared shelf') },
    { id: 'Command', label: t('Quick commands') },
  ];

  const categoryLabels = useMemo<Record<CommandCategory, string>>(
    () => ({
      Service: t('Apps'),
      Workspace: t('Workspace'),
      Snippet: t('Snippets'),
      File: t('Shared shelf'),
      Command: t('Command'),
      Search: t('Search'),
    }),
    [t],
  );
  const config = useAppStore((s) => s.config);
  const shelfItems = useAppStore((s) => s.shelfItems);
  const sleepingIds = useAppStore((s) => s.sleepingIds);
  const badges = useAppStore((s) => s.badges);
  const ftsHits = useAppStore((s) => s.ftsHits);
  const nativeThreads = useAppStore((s) => s.nativeThreads);
  const activeDrawer = useAppStore((s) => s.activeDrawer);
  const closeModal = useAppStore((s) => s.closeModal);
  const runLocalSearch = useAppStore((s) => s.runLocalSearch);
  const selectNativeThread = useAppStore((s) => s.selectNativeThread);
  const selectService = useAppStore((s) => s.selectService);
  const switchWorkspace = useAppStore((s) => s.switchWorkspace);
  const toggleSplitView = useAppStore((s) => s.toggleSplitView);
  const setTileLayout = useAppStore((s) => s.setTileLayout);
  const toggleServiceMute = useAppStore((s) => s.toggleServiceMute);
  const hibernateService = useAppStore((s) => s.hibernateService);
  const wakeService = useAppStore((s) => s.wakeService);
  const insertSnippet = useAppStore((s) => s.insertSnippet);
  const pasteShelfItem = useAppStore((s) => s.pasteShelfItem);
  const copyShelfItem = useAppStore((s) => s.copyShelfItem);
  const toggleGlobalDnd = useAppStore((s) => s.toggleGlobalDnd);
  const togglePrivacyBlur = useAppStore((s) => s.togglePrivacyBlur);
  const lockApp = useAppStore((s) => s.lockApp);
  const toggleDrawer = useAppStore((s) => s.toggleDrawer);
  const setActiveDrawerTab = useAppStore((s) => s.setActiveDrawerTab);
  const openModal = useAppStore((s) => s.openModal);

  const [query, setQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<FilterCategory>('All');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    const onEscape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        closeModal();
      }
    };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [closeModal]);

  useEffect(() => {
    runLocalSearch(query);
  }, [query, runLocalSearch]);

  const activeWorkspace = getActiveWorkspace(config);
  const activeService = activeWorkspace?.activeServiceId
    ? (config.services.find((svc) => svc.id === activeWorkspace.activeServiceId) ?? null)
    : null;
  const isActiveSleeping = activeService ? sleepingIds.includes(activeService.id) : false;
  const isActiveMuted = activeService ? activeService.isMuted || activeService.audioMuted : false;

  const items = useMemo<SwitcherItem[]>(() => {
    const workspaceMap = new Map(config.workspaces.map((ws) => [ws.id, ws]));

    const serviceItems: SwitcherItem[] = config.services.map((svc) => {
      const ws = workspaceMap.get(svc.workspaceId);
      const recipe = resolveEffectiveRecipe(svc);
      return {
        id: `svc:${svc.id}`,
        category: 'Service',
        label: svc.name,
        subtitle: ws ? `${ws.icon} ${ws.name} · ${recipe.name}` : recipe.name,
        accentColor: recipe.accentColor,
        service: svc,
        unread: badges[svc.id]?.direct ?? 0,
        run: () => {
          selectService(svc.id, false);
          closeModal();
        },
        runAlt: () => {
          selectService(svc.id, true);
          closeModal();
        },
      };
    });

    const workspaceItems: SwitcherItem[] = config.workspaces.map((ws) => ({
      id: `ws:${ws.id}`,
      category: 'Workspace',
      label: `${ws.icon} ${ws.name}`,
      subtitle: t('Switch workspace'),
      run: () => {
        switchWorkspace(ws.id);
        closeModal();
      },
    }));

    const snippetItems: SwitcherItem[] = config.snippets.map((snip) => ({
      id: `snip:${snip.id}`,
      category: 'Snippet',
      label: snip.title,
      subtitle: snip.content,
      run: () => {
        insertSnippet(snip.content);
      },
    }));

    const fileItems: SwitcherItem[] = shelfItems.map((file) => ({
      id: `file:${file.id}`,
      category: 'File',
      label: file.fileName,
      subtitle: `${file.sourceName} · ${formatBytes(file.sizeBytes)}`,
      searchExtra: file.sourceName,
      run: () => {
        if (activeWorkspace?.activeServiceId) {
          pasteShelfItem(file.id, activeWorkspace.activeServiceId);
        } else {
          copyShelfItem(file.id);
          closeModal();
        }
      },
    }));

    const commandItems: SwitcherItem[] = [];

    if (activeService) {
      commandItems.push(
        {
          id: 'cmd:mute-active',
          category: 'Command',
          label: isActiveMuted
            ? `${t('Unmute')} (${activeService.name})`
            : `${t('Mute')} (${activeService.name})`,
          subtitle: t('Toggle sound & notifications for the active app'),
          run: () => {
            closeModal();
            toggleServiceMute(activeService.id);
          },
        },
        {
          id: 'cmd:sleep-active',
          category: 'Command',
          label: isActiveSleeping
            ? `${t('Wake')} (${activeService.name})`
            : `${t('Put to sleep')} (${activeService.name})`,
          subtitle: isActiveSleeping ? t('Restore sleeping chat') : t('Sleep to save memory'),
          run: () => {
            closeModal();
            if (isActiveSleeping) {
              wakeService(activeService.id);
            } else {
              hibernateService(activeService.id);
            }
          },
        },
      );
    }

    commandItems.push(
      {
        id: 'cmd:split',
        category: 'Command',
        label: t('Toggle split view'),
        subtitle: t('Ctrl+\\ · View two apps side by side'),
        run: () => {
          closeModal();
          toggleSplitView();
        },
      },
      {
        id: 'cmd:tile-2-col',
        category: 'Command',
        label: t('Layout: Two columns'),
        subtitle: t('Arrange two apps side by side'),
        run: () => {
          closeModal();
          setTileLayout('2-col');
        },
      },
      {
        id: 'cmd:tile-2-top-1-bottom',
        category: 'Command',
        label: t('Layout: Two above one below'),
        subtitle: t('Two apps above and one full-width app below'),
        run: () => {
          closeModal();
          setTileLayout('2-top-1-bottom');
        },
      },
      {
        id: 'cmd:tile-3-pane',
        category: 'Command',
        label: t('Layout: Three columns'),
        subtitle: t('Open three apps in columns'),
        run: () => {
          closeModal();
          setTileLayout('3-col');
        },
      },
      {
        id: 'cmd:message-search',
        category: 'Command',
        label: t('Search messages in every app'),
        subtitle: 'Ctrl+Shift+F',
        searchExtra: 'tim tin nhan search messages',
        run: () => {
          openModal('messageSearch');
        },
      },
      {
        id: 'cmd:shelf',
        category: 'Command',
        label: t('Open Shared Shelf & Android sync'),
        subtitle: t('Share photos & files between chats'),
        run: () => {
          closeModal();
          toggleDrawer('shelf');
        },
      },
      {
        id: 'cmd:add',
        category: 'Command',
        label: t('Add new app'),
        subtitle: 'Zalo, Telegram, Messenger, WhatsApp, Gmail, Teams, Slack, Discord...',
        run: () => openModal('serviceCatalog', null),
      },
      {
        id: 'cmd:dnd',
        category: 'Command',
        label: t('Toggle Do Not Disturb'),
        subtitle: t('Ctrl+Shift+M · Pause all notifications'),
        run: () => {
          closeModal();
          toggleGlobalDnd();
        },
      },
      {
        id: 'cmd:blur',
        category: 'Command',
        label: t('Blur screen for privacy'),
        subtitle: t('Ctrl+Shift+B · Hide current content'),
        run: () => {
          closeModal();
          togglePrivacyBlur();
        },
      },
      {
        id: 'cmd:lock',
        category: 'Command',
        label: t('Lock app'),
        subtitle: t('Ctrl+Shift+L · Require PIN to reopen'),
        run: () => {
          closeModal();
          lockApp();
        },
      },
      {
        id: 'cmd:settings',
        category: 'Command',
        label: t('Open Settings'),
        subtitle: t('PIN lock, updates, system & backup'),
        searchExtra: 'Settings',
        run: () => openModal('settings', null),
      },
    );

    const staticItems = [
      ...serviceItems,
      ...workspaceItems,
      ...snippetItems,
      ...fileItems,
      ...commandItems,
    ];

    const matchedStatic = staticItems.filter((item) => {
      if (activeFilter !== 'All' && item.category !== activeFilter) {
        return false;
      }
      return (
        fuzzyMatch(query, item.label) ||
        fuzzyMatch(query, item.subtitle) ||
        fuzzyMatch(query, categoryLabels[item.category]) ||
        (item.searchExtra ? fuzzyMatch(query, item.searchExtra) : false)
      );
    });

    const matchedStaticIds = new Set(matchedStatic.map((item) => item.id));

    const searchItems: SwitcherItem[] =
      activeFilter === 'All' || activeFilter === 'Search'
        ? ftsHits
            .filter((hit) => {
              if (activeFilter === 'Search') {
                return true;
              }
              if (hit.entityType === 'snippet' && matchedStaticIds.has(`snip:${hit.entityId}`)) {
                return false;
              }
              if (hit.entityType === 'shelf' && matchedStaticIds.has(`file:${hit.entityId}`)) {
                return false;
              }
              return true;
            })
            .map((hit) => ({
              id: `fts:${hit.entityType}:${hit.entityId}`,
              category: 'Search' as const,
              label: hit.title,
              subtitle: `${hit.sourceLabel} · ${hit.preview}`,
              searchExtra: `${hit.preview} ${hit.sourceLabel}`,
              run: () => {
                closeModal();
                if (hit.entityType === 'message') {
                  const matchedThread = nativeThreads.find(
                    (thread) =>
                      thread.chatId === hit.entityId ||
                      thread.title === hit.title ||
                      hit.entityId.includes(`:${thread.chatId}:`),
                  );
                  if (matchedThread) {
                    if (activeDrawer !== 'nativeInbox') {
                      setActiveDrawerTab('nativeInbox');
                    }
                    selectNativeThread(matchedThread.chatId, matchedThread.connectorId);
                  } else if (hit.serviceId) {
                    selectService(hit.serviceId, false);
                  } else if (activeDrawer !== 'nativeInbox') {
                    setActiveDrawerTab('nativeInbox');
                  }
                  return;
                }
                if (hit.entityType === 'notification') {
                  if (hit.serviceId) {
                    selectService(hit.serviceId, false);
                  }
                  return;
                }
                if (hit.entityType === 'snippet') {
                  const found = config.snippets.find((s) => s.id === hit.entityId);
                  insertSnippet(found?.content ?? hit.preview);
                  return;
                }
                if (hit.entityType === 'shelf') {
                  if (activeWorkspace?.activeServiceId) {
                    pasteShelfItem(hit.entityId, activeWorkspace.activeServiceId);
                  } else {
                    copyShelfItem(hit.entityId);
                  }
                }
              },
            }))
        : [];

    if (activeFilter === 'Search') {
      return searchItems;
    }
    return [...searchItems, ...matchedStatic];
  }, [
    t,
    categoryLabels,
    config,
    badges,
    shelfItems,
    ftsHits,
    nativeThreads,
    activeDrawer,
    activeWorkspace?.activeServiceId,
    activeService,
    isActiveMuted,
    isActiveSleeping,
    query,
    activeFilter,
    selectService,
    selectNativeThread,
    switchWorkspace,
    insertSnippet,
    pasteShelfItem,
    copyShelfItem,
    toggleServiceMute,
    hibernateService,
    wakeService,
    closeModal,
    toggleSplitView,
    setTileLayout,
    toggleDrawer,
    setActiveDrawerTab,
    openModal,
    toggleGlobalDnd,
    togglePrivacyBlur,
    lockApp,
  ]);

  const safeIndex = items.length > 0 ? Math.min(selectedIndex, items.length - 1) : 0;

  const handleInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeModal();
      return;
    }
    if (event.key === 'ArrowDown' && items.length > 0) {
      event.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % items.length);
      return;
    }
    if (event.key === 'ArrowUp' && items.length > 0) {
      event.preventDefault();
      setSelectedIndex((prev) => (prev - 1 + items.length) % items.length);
      return;
    }
    if (event.key === 'Enter' && items[safeIndex]) {
      event.preventDefault();
      if (event.shiftKey && items[safeIndex].runAlt) {
        items[safeIndex].runAlt();
      } else {
        items[safeIndex].run();
      }
    }
  };

  const renderItemIcon = (item: SwitcherItem): React.ReactElement => {
    if (item.service) {
      return <ServiceIcon service={item.service} className="h-6 w-6 rounded-md text-[9px]" />;
    }
    if (item.accentColor) {
      return (
        <span
          className="h-3 w-3 shrink-0 rounded-full"
          style={{ backgroundColor: item.accentColor }}
        />
      );
    }
    if (item.category === 'Search') return <Database className="h-3.5 w-3.5 text-sky-500" />;
    if (item.category === 'Snippet') return <Zap className="h-3.5 w-3.5 text-amber-500" />;
    if (item.category === 'File') return <FileText className="h-3.5 w-3.5 text-blue-500" />;
    if (item.id === 'cmd:mute-active') {
      return isActiveMuted ? (
        <Volume2 className="h-3.5 w-3.5 text-emerald-500" />
      ) : (
        <VolumeX className="h-3.5 w-3.5 text-amber-500" />
      );
    }
    if (item.id === 'cmd:sleep-active') {
      return <BedDouble className="h-3.5 w-3.5 text-indigo-500" />;
    }
    if (item.id === 'cmd:split' || item.id === 'cmd:tile-2-col') {
      return <Columns2 className="h-3.5 w-3.5 text-violet-500" />;
    }
    if (item.id === 'cmd:tile-2-top-1-bottom') {
      return <LayoutGrid className="h-3.5 w-3.5 text-violet-500" />;
    }
    if (item.id === 'cmd:tile-3-pane') {
      return <Columns3 className="h-3.5 w-3.5 text-violet-500" />;
    }
    if (item.id === 'cmd:message-search') {
      return <MessageSquareText className="h-3.5 w-3.5 text-sky-500" />;
    }
    if (item.id === 'cmd:shelf') return <Paperclip className="h-3.5 w-3.5 text-blue-500" />;
    if (item.id === 'cmd:add') return <Plus className="h-3.5 w-3.5 text-emerald-500" />;
    if (item.id === 'cmd:dnd') return <Moon className="h-3.5 w-3.5 text-amber-500" />;
    if (item.id === 'cmd:blur') return <EyeOff className="h-3.5 w-3.5 text-violet-500" />;
    if (item.id === 'cmd:lock') return <Lock className="h-3.5 w-3.5 text-rose-500" />;
    return <Settings className="h-3.5 w-3.5 text-slate-500" />;
  };

  return (
    <div
      className="animate-backdrop-in fixed inset-0 z-50 flex items-start justify-center
        bg-slate-950/60 pt-16 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={t('Quick search and command palette')}
      data-testid="modal-quick-switcher"
    >
      <button
        type="button"
        aria-label={t('Close quick search')}
        onClick={closeModal}
        className="fixed inset-0 cursor-default bg-transparent"
      />
      <div
        className="animate-modal-in relative z-10 w-full max-w-xl overflow-hidden rounded-2xl border
          border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
      >
        <div className="flex items-center gap-2 border-b border-slate-200 px-3.5 py-2.5 dark:border-slate-800">
          <Search className="h-4 w-4 text-slate-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={handleInputKeyDown}
            placeholder={t('Search apps, workspaces, snippets, files or commands...')}
            aria-label={t('Quick search')}
            data-testid="input-quick-switcher"
            className="flex-1 bg-transparent text-sm text-slate-800 focus:outline-none
              dark:text-slate-100"
          />
          <button
            type="button"
            onClick={closeModal}
            aria-label={t('Close Quick Search')}
            className="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Category Filter Pills */}
        <div
          className="flex flex-wrap items-center gap-1.5 border-b border-slate-200/80 px-3.5 py-2
            dark:border-slate-800"
        >
          {FILTER_CATEGORIES.map((cat) => {
            const isActive = activeFilter === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setActiveFilter(cat.id);
                  setSelectedIndex(0);
                }}
                data-testid={`cmd-filter-${cat.id.toLowerCase()}`}
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
                  isActive
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>

        <div className="max-h-80 overflow-y-auto p-1.5">
          {items.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              {t('No matching results or commands.')}
            </div>
          ) : (
            items.map((item, idx) => {
              const isSelected = idx === safeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={(event) => {
                    if (event.shiftKey && item.runAlt) {
                      item.runAlt();
                    } else {
                      item.run();
                    }
                  }}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  data-testid={`switcher-item-${item.id}`}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-2
                    text-left text-xs transition ${
                      isSelected
                        ? 'bg-blue-600/15 text-blue-700 dark:bg-blue-500/20 dark:text-blue-200'
                        : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                    }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {renderItemIcon(item)}
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{item.label}</p>
                      <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                        {item.subtitle}
                      </p>
                    </div>
                  </div>
                  <span className="ml-2 flex shrink-0 items-center gap-1.5">
                    {item.unread ? (
                      <span className="rounded-full bg-rose-500 px-1.5 text-[10px] font-bold leading-4 text-white">
                        {item.unread > 99 ? '99+' : item.unread}
                      </span>
                    ) : null}
                    {isSelected && item.runAlt ? (
                      <span className="text-[10px] text-slate-400 dark:text-slate-500">
                        {t('Shift+Enter: side by side')}
                      </span>
                    ) : null}
                    {activeFilter === 'All' && (
                      <span className="rounded bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {categoryLabels[item.category]}
                      </span>
                    )}
                  </span>
                </button>
              );
            })
          )}
        </div>
        <div
          className="flex items-center gap-3 border-t border-slate-200/80 px-3.5 py-1.5 text-[10px] text-slate-400
            dark:border-slate-800 dark:text-slate-500"
          data-testid="quick-switcher-hints"
        >
          <span>
            <kbd className="font-sans font-semibold">↑↓</kbd> {t('Navigate')}
          </span>
          <span>
            <kbd className="font-sans font-semibold">Enter</kbd> {t('Open')}
          </span>
          <span>
            <kbd className="font-sans font-semibold">Shift+Enter</kbd> {t('Side by side')}
          </span>
          <span className="ml-auto">
            <kbd className="font-sans font-semibold">Esc</kbd> {t('Close')}
          </span>
        </div>
      </div>
    </div>
  );
}
