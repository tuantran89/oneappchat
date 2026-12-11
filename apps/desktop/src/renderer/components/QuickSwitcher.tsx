import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BedDouble,
  Columns2,
  Columns3,
  Database,
  EyeOff,
  FileText,
  LayoutGrid,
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
import { resolveEffectiveRecipe } from '@onechat/shared';
import { getActiveWorkspace, useAppStore } from '../stores/useAppStore';
import { formatBytes, fuzzyMatch } from '../lib/utils';

type CommandCategory = 'Service' | 'Workspace' | 'Snippet' | 'File' | 'Command' | 'Search';
type FilterCategory = 'All' | CommandCategory;

const FILTER_CATEGORIES: ReadonlyArray<{ id: FilterCategory; label: string }> = [
  { id: 'All', label: 'Tất cả' },
  { id: 'Search', label: 'Tìm kiếm' },
  { id: 'Service', label: 'Ứng dụng' },
  { id: 'Workspace', label: 'Bàn làm việc' },
  { id: 'Snippet', label: 'Tin nhắn mẫu' },
  { id: 'File', label: 'Kệ tệp' },
  { id: 'Command', label: 'Lệnh nhanh' },
];

const CATEGORY_LABELS: Record<CommandCategory, string> = {
  Service: 'Ứng dụng',
  Workspace: 'Bàn làm việc',
  Snippet: 'Tin nhắn mẫu',
  File: 'Kệ tệp',
  Command: 'Lệnh',
  Search: 'Tìm kiếm',
};

interface SwitcherItem {
  id: string;
  category: CommandCategory;
  label: string;
  subtitle: string;
  searchExtra?: string;
  accentColor?: string;
  run: () => void;
  runAlt?: () => void;
}

/**
 * Ctrl+K Global Command Center modal providing instant diacritic-insensitive fuzzy search
 * across services, workspaces, snippets, shared shelf files, SQLite FTS5 hits, and commands.
 */
export function QuickSwitcher(): React.ReactElement {
  const config = useAppStore((s) => s.config);
  const shelfItems = useAppStore((s) => s.shelfItems);
  const sleepingIds = useAppStore((s) => s.sleepingIds);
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
        subtitle: ws
          ? `${ws.icon} ${ws.name} · ${recipe.name} · Shift+Enter: Chia khung`
          : `${recipe.name} · Shift+Enter: Chia khung`,
        accentColor: recipe.accentColor,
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
      subtitle: 'Chuyển bàn làm việc',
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
        closeModal();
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
        }
        closeModal();
      },
    }));

    const commandItems: SwitcherItem[] = [];

    if (activeService) {
      commandItems.push(
        {
          id: 'cmd:mute-active',
          category: 'Command',
          label: isActiveMuted
            ? `Bật tiếng (${activeService.name})`
            : `Tắt tiếng (${activeService.name})`,
          subtitle: 'Bật/tắt âm thanh & thông báo cho ứng dụng đang mở',
          run: () => {
            closeModal();
            toggleServiceMute(activeService.id);
          },
        },
        {
          id: 'cmd:sleep-active',
          category: 'Command',
          label: isActiveSleeping
            ? `Đánh thức (${activeService.name})`
            : `Cho ngủ (${activeService.name})`,
          subtitle: isActiveSleeping
            ? 'Khôi phục khung chat đang ngủ'
            : 'Đưa vào trạng thái ngủ để tiết kiệm RAM',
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
        label: 'Bật/tắt chia đôi màn hình',
        subtitle: 'Ctrl+\\ · Xem hai ứng dụng cạnh nhau',
        run: () => {
          closeModal();
          toggleSplitView();
        },
      },
      {
        id: 'cmd:tile-2-col',
        category: 'Command',
        label: 'Bố cục: Hai cột',
        subtitle: 'Xếp hai ứng dụng cạnh nhau',
        run: () => {
          closeModal();
          setTileLayout('2-col');
        },
      },
      {
        id: 'cmd:tile-2-top-1-bottom',
        category: 'Command',
        label: 'Bố cục: Hai trên một dưới',
        subtitle: 'Hai ứng dụng hàng trên và một ứng dụng toàn chiều ngang bên dưới',
        run: () => {
          closeModal();
          setTileLayout('2-top-1-bottom');
        },
      },
      {
        id: 'cmd:tile-3-pane',
        category: 'Command',
        label: 'Bố cục: Ba cột',
        subtitle: 'Mở ba ứng dụng cùng lúc trên 3 cột',
        run: () => {
          closeModal();
          setTileLayout('3-col');
        },
      },
      {
        id: 'cmd:shelf',
        category: 'Command',
        label: 'Mở Kệ tệp & Đồng bộ Android',
        subtitle: 'Chia sẻ ảnh & tệp chéo giữa các khung chat',
        run: () => {
          closeModal();
          toggleDrawer('shelf');
        },
      },
      {
        id: 'cmd:add',
        category: 'Command',
        label: 'Thêm ứng dụng mới',
        subtitle: 'Zalo, Telegram, Messenger, WhatsApp, Gmail, Teams, Slack, Discord...',
        run: () => openModal('serviceCatalog', null),
      },
      {
        id: 'cmd:dnd',
        category: 'Command',
        label: 'Bật/tắt Không làm phiền',
        subtitle: 'Ctrl+Shift+M · Tạm tắt thông báo toàn cục',
        run: () => {
          closeModal();
          toggleGlobalDnd();
        },
      },
      {
        id: 'cmd:blur',
        category: 'Command',
        label: 'Làm mờ màn hình riêng tư',
        subtitle: 'Ctrl+Shift+B · Che nhanh nội dung đang mở',
        run: () => {
          closeModal();
          togglePrivacyBlur();
        },
      },
      {
        id: 'cmd:lock',
        category: 'Command',
        label: 'Khóa ứng dụng',
        subtitle: 'Ctrl+Shift+L · Yêu cầu mã PIN để mở lại',
        run: () => {
          closeModal();
          lockApp();
        },
      },
      {
        id: 'cmd:settings',
        category: 'Command',
        label: 'Mở Cài đặt',
        subtitle: 'Khóa PIN, Cập nhật, Hệ thống & Sao lưu',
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
        fuzzyMatch(query, CATEGORY_LABELS[item.category]) ||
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
                    (t) =>
                      t.chatId === hit.entityId ||
                      t.title === hit.title ||
                      hit.entityId.includes(`:${t.chatId}:`),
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
    config,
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
    if (item.id === 'cmd:shelf') return <Paperclip className="h-3.5 w-3.5 text-blue-500" />;
    if (item.id === 'cmd:add') return <Plus className="h-3.5 w-3.5 text-emerald-500" />;
    if (item.id === 'cmd:dnd') return <Moon className="h-3.5 w-3.5 text-amber-500" />;
    if (item.id === 'cmd:blur') return <EyeOff className="h-3.5 w-3.5 text-violet-500" />;
    if (item.id === 'cmd:lock') return <Lock className="h-3.5 w-3.5 text-rose-500" />;
    return <Settings className="h-3.5 w-3.5 text-slate-500" />;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/60 pt-16
        backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Tìm nhanh và Bảng lệnh"
      data-testid="modal-quick-switcher"
    >
      <button
        type="button"
        aria-label="Đóng bảng tìm nhanh"
        onClick={closeModal}
        className="fixed inset-0 cursor-default bg-transparent"
      />
      <div
        className="relative z-10 w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200
          bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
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
            placeholder="Tìm ứng dụng, bàn làm việc, tin nhắn mẫu, tệp hoặc lệnh..."
            aria-label="Tìm nhanh"
            data-testid="input-quick-switcher"
            className="flex-1 bg-transparent text-sm text-slate-800 focus:outline-none
              dark:text-slate-100"
          />
          <button
            type="button"
            onClick={closeModal}
            aria-label="Đóng Tìm nhanh"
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
              Không tìm thấy kết quả hoặc lệnh phù hợp.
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
                  <span className="ml-2 shrink-0 rounded bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {CATEGORY_LABELS[item.category]}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
