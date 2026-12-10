import React from 'react';
import { Cpu, HelpCircle, MessageSquare, Moon, Search } from 'lucide-react';
import { getActiveWorkspace, useAppStore } from '../stores/useAppStore';
import { isDndCurrentlyActive, RAM_SAVED_PER_VIEW_MB } from '../lib/utils';

/**
 * Low-chrome 34px desktop titlebar displaying app identity, active workspace,
 * DND indicator, Ctrl+K quick switcher trigger, and live RAM savings.
 */
export function Titlebar(): React.ReactElement {
  const config = useAppStore((s) => s.config);
  const sleepingIds = useAppStore((s) => s.sleepingIds);
  const openModal = useAppStore((s) => s.openModal);
  const toggleGlobalDnd = useAppStore((s) => s.toggleGlobalDnd);

  const activeWorkspace = getActiveWorkspace(config);
  const dndActive = isDndCurrentlyActive(config.settings);
  const ramSavedMb = sleepingIds.length * RAM_SAVED_PER_VIEW_MB;

  return (
    <header
      className="app-drag-region flex h-[34px] shrink-0 items-center justify-between border-b
        border-slate-200 bg-slate-100/95 px-3 text-xs text-slate-700
        dark:border-slate-800 dark:bg-slate-950/95 dark:text-slate-200"
      data-testid="app-titlebar"
    >
      <div className="app-no-drag flex items-center gap-2.5">
        <div className="flex items-center gap-1.5 font-semibold tracking-tight">
          <span
            className="flex h-5 w-5 items-center justify-center rounded-md bg-blue-600
              text-white shadow-sm"
          >
            <MessageSquare className="h-3 w-3" />
          </span>
          <span>OneChatApp</span>
        </div>

        {activeWorkspace && (
          <span
            className="flex items-center gap-1 rounded-full bg-slate-200/80 px-2 py-0.5
              text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200"
            data-testid="active-workspace-pill"
          >
            <span aria-hidden="true">{activeWorkspace.icon}</span>
            <span>{activeWorkspace.name}</span>
          </span>
        )}

        {dndActive && (
          <button
            type="button"
            onClick={() => toggleGlobalDnd()}
            className="flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5
              text-[11px] font-medium text-amber-700 hover:bg-amber-500/25
              dark:text-amber-300"
            title="Do Not Disturb is active (click to turn off)"
            data-testid="titlebar-dnd-badge"
          >
            <Moon className="h-3 w-3" />
            <span>DND</span>
          </button>
        )}
      </div>

      <button
        type="button"
        onClick={() => openModal('quickSwitcher')}
        className="app-no-drag flex h-6 w-64 items-center justify-between rounded-md border
          border-slate-300/80 bg-white/80 px-2.5 text-[11px] text-slate-500
          transition hover:border-blue-400 hover:text-slate-800
          dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400
          dark:hover:border-blue-500 dark:hover:text-slate-200"
        data-testid="btn-quick-switcher"
      >
        <span className="flex items-center gap-1.5">
          <Search className="h-3 w-3" />
          <span>Jump to chat or command...</span>
        </span>
        <kbd
          className="rounded border border-slate-300 bg-slate-100 px-1 py-0.2
            font-mono text-[10px] dark:border-slate-700 dark:bg-slate-800"
        >
          Ctrl+K
        </kbd>
      </button>

      <div className="app-no-drag flex items-center gap-2">
        <span
          className="flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5
            text-[11px] font-medium text-emerald-700 dark:text-emerald-300"
          title="Estimated RAM saved by hibernating idle services"
          data-testid="ram-saved-counter"
        >
          <Cpu className="h-3 w-3" />
          <span>{`${ramSavedMb} MB saved`}</span>
        </span>

        <button
          type="button"
          onClick={() => openModal('help')}
          title="Help & Keyboard Shortcuts (F1)"
          aria-label="Help & Keyboard Shortcuts"
          data-testid="btn-titlebar-help"
          className="flex h-6 items-center gap-1 rounded-md border border-slate-300/80
            bg-white/80 px-2 text-[11px] font-medium text-slate-600 transition
            hover:border-blue-400 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-900
            dark:text-slate-300 dark:hover:border-blue-500"
        >
          <HelpCircle className="h-3.5 w-3.5" />
          <span>Help</span>
        </button>
      </div>
    </header>
  );
}
