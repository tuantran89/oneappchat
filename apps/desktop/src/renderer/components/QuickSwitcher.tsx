import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Columns2, EyeOff, Lock, Moon, Paperclip, Plus, Search, Settings, X } from 'lucide-react';
import { resolveEffectiveRecipe } from '@onechat/shared';
import { useAppStore } from '../stores/useAppStore';
import { fuzzyMatch } from '../lib/utils';

interface SwitcherItem {
  id: string;
  category: 'Service' | 'Workspace' | 'Command';
  label: string;
  subtitle: string;
  accentColor?: string;
  run: () => void;
}

/**
 * Ctrl+K Quick Switcher modal providing instant fuzzy search across chat services,
 * workspaces, and common desktop actions.
 */
export function QuickSwitcher(): React.ReactElement {
  const config = useAppStore((s) => s.config);
  const closeModal = useAppStore((s) => s.closeModal);
  const selectService = useAppStore((s) => s.selectService);
  const switchWorkspace = useAppStore((s) => s.switchWorkspace);
  const toggleSplitView = useAppStore((s) => s.toggleSplitView);
  const toggleGlobalDnd = useAppStore((s) => s.toggleGlobalDnd);
  const togglePrivacyBlur = useAppStore((s) => s.togglePrivacyBlur);
  const lockApp = useAppStore((s) => s.lockApp);
  const toggleDrawer = useAppStore((s) => s.toggleDrawer);
  const openModal = useAppStore((s) => s.openModal);

  const [query, setQuery] = useState('');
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
        run: () => {
          selectService(svc.id, false);
          closeModal();
        },
      };
    });

    const workspaceItems: SwitcherItem[] = config.workspaces.map((ws) => ({
      id: `ws:${ws.id}`,
      category: 'Workspace',
      label: `${ws.icon} ${ws.name}`,
      subtitle: 'Switch workspace',
      run: () => {
        switchWorkspace(ws.id);
        closeModal();
      },
    }));

    const commandItems: SwitcherItem[] = [
      {
        id: 'cmd:split',
        category: 'Command',
        label: 'Toggle Split View',
        subtitle: 'Ctrl+\\ · Open two chats side by side',
        run: () => {
          closeModal();
          toggleSplitView();
        },
      },
      {
        id: 'cmd:shelf',
        category: 'Command',
        label: 'Open Shared Files & Photos Shelf',
        subtitle: 'Cross-chat photo & file bridge',
        run: () => {
          closeModal();
          toggleDrawer('shelf');
        },
      },
      {
        id: 'cmd:add',
        category: 'Command',
        label: 'Add New Chat Service',
        subtitle: 'Zalo, Telegram, Messenger, WhatsApp, Discord, Slack, Custom',
        run: () => openModal('serviceCatalog', null),
      },
      {
        id: 'cmd:dnd',
        category: 'Command',
        label: 'Toggle Do Not Disturb',
        subtitle: 'Ctrl+Shift+M · Silence desktop notifications',
        run: () => {
          closeModal();
          toggleGlobalDnd();
        },
      },
      {
        id: 'cmd:blur',
        category: 'Command',
        label: 'Toggle Privacy Blur',
        subtitle: 'Ctrl+Shift+B · Instantly hide chat screens',
        run: () => {
          closeModal();
          togglePrivacyBlur();
        },
      },
      {
        id: 'cmd:lock',
        category: 'Command',
        label: 'Lock App',
        subtitle: 'Ctrl+Shift+L · Require PIN to resume',
        run: () => {
          closeModal();
          lockApp();
        },
      },
      {
        id: 'cmd:settings',
        category: 'Command',
        label: 'Open Settings',
        subtitle: 'Themes, Workspaces, DND, App Lock PIN, Backup',
        run: () => openModal('settings', null),
      },
    ];

    return [...serviceItems, ...workspaceItems, ...commandItems].filter(
      (item) =>
        fuzzyMatch(query, item.label) ||
        fuzzyMatch(query, item.subtitle) ||
        fuzzyMatch(query, item.category),
    );
  }, [
    config,
    query,
    selectService,
    switchWorkspace,
    closeModal,
    toggleSplitView,
    toggleDrawer,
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
      items[safeIndex].run();
    }
  };

  const renderCommandIcon = (id: string): React.ReactElement => {
    if (id === 'cmd:split') return <Columns2 className="h-3.5 w-3.5 text-violet-500" />;
    if (id === 'cmd:shelf') return <Paperclip className="h-3.5 w-3.5 text-blue-500" />;
    if (id === 'cmd:add') return <Plus className="h-3.5 w-3.5 text-emerald-500" />;
    if (id === 'cmd:dnd') return <Moon className="h-3.5 w-3.5 text-amber-500" />;
    if (id === 'cmd:blur') return <EyeOff className="h-3.5 w-3.5 text-violet-500" />;
    if (id === 'cmd:lock') return <Lock className="h-3.5 w-3.5 text-rose-500" />;
    return <Settings className="h-3.5 w-3.5 text-slate-500" />;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/60 pt-20
        backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Quick Switcher"
      data-testid="modal-quick-switcher"
    >
      <button
        type="button"
        aria-label="Close Quick Switcher backdrop"
        onClick={closeModal}
        className="fixed inset-0 cursor-default bg-transparent"
      />
      <div
        className="relative z-10 w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200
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
            placeholder="Search services, workspaces, or commands..."
            aria-label="Quick switcher search"
            data-testid="input-quick-switcher"
            className="flex-1 bg-transparent text-sm text-slate-800 focus:outline-none
              dark:text-slate-100"
          />
          <button
            type="button"
            onClick={closeModal}
            aria-label="Close Quick Switcher"
            className="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-1.5">
          {items.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              No matching chats or commands.
            </div>
          ) : (
            items.map((item, idx) => {
              const isSelected = idx === safeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.run}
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
                    {item.accentColor ? (
                      <span
                        className="h-3 w-3 shrink-0 rounded-full"
                        style={{ backgroundColor: item.accentColor }}
                      />
                    ) : (
                      renderCommandIcon(item.id)
                    )}
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{item.label}</p>
                      <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                        {item.subtitle}
                      </p>
                    </div>
                  </div>
                  <span className="ml-2 shrink-0 rounded bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {item.category}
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
