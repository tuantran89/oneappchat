import React from 'react';
import { ArrowLeftRight, X } from 'lucide-react';
import { type ServiceInstance, type TileLayoutPreset } from '@onechat/shared';
import { useAppStore } from '../stores/useAppStore';
import { useTranslation } from '../lib/i18n';

interface TileLayoutPopoverProps {
  effectiveLayout: TileLayoutPreset;
  isThreePane: boolean;
  splitService: ServiceInstance | null;
  tertiaryService: ServiceInstance | null;
  splitCandidates: ServiceInstance[];
  tertiaryCandidates: ServiceInstance[];
  onClose: () => void;
}

/**
 * Floating 4-shape layout picker popover anchored below the ContextToolbar layout button,
 * allowing 1-click switching between single, 2-col, 3-col, and 2-top-1-bottom layouts,
 * pane service selection, and pane swapping.
 */
export function TileLayoutPopover({
  effectiveLayout,
  isThreePane,
  splitService,
  tertiaryService,
  splitCandidates,
  tertiaryCandidates,
  onClose,
}: TileLayoutPopoverProps): React.ReactElement {
  const t = useTranslation();
  const setTileLayout = useAppStore((s) => s.setTileLayout);
  const setSplitService = useAppStore((s) => s.setSplitService);
  const setTertiaryService = useAppStore((s) => s.setTertiaryService);
  const swapSplitPanes = useAppStore((s) => s.swapSplitPanes);

  const presets: ReadonlyArray<{
    id: TileLayoutPreset;
    label: string;
    renderDiagram: () => React.ReactElement;
  }> = [
    {
      id: 'single',
      label: t('One column'),
      renderDiagram: () => (
        <div className="h-9 w-12 rounded-md border-2 border-current bg-current/15" />
      ),
    },
    {
      id: '2-col',
      label: t('Two columns'),
      renderDiagram: () => (
        <div className="grid h-9 w-12 grid-cols-2 gap-1">
          <div className="rounded border-2 border-current bg-current/15" />
          <div className="rounded border-2 border-current bg-current/15" />
        </div>
      ),
    },
    {
      id: '3-col',
      label: t('Three columns'),
      renderDiagram: () => (
        <div className="grid h-9 w-12 grid-cols-3 gap-0.5">
          <div className="rounded-sm border-2 border-current bg-current/15" />
          <div className="rounded-sm border-2 border-current bg-current/15" />
          <div className="rounded-sm border-2 border-current bg-current/15" />
        </div>
      ),
    },
    {
      id: '2-top-1-bottom',
      label: t('Two above one below'),
      renderDiagram: () => (
        <div className="grid h-9 w-12 grid-rows-2 gap-0.5">
          <div className="grid grid-cols-2 gap-0.5">
            <div className="rounded-sm border-2 border-current bg-current/15" />
            <div className="rounded-sm border-2 border-current bg-current/15" />
          </div>
          <div className="rounded-sm border-2 border-current bg-current/15" />
        </div>
      ),
    },
  ];

  return (
    <>
      <button
        type="button"
        aria-label={t('Close layout picker')}
        onClick={onClose}
        className="fixed inset-0 z-40 cursor-default bg-transparent"
      />
      <div
        role="dialog"
        aria-label={t('Chat pane layout')}
        data-testid="tile-layout-popover"
        className="animate-popover-in fixed right-3 top-[78px] z-50 w-80 space-y-3 rounded-2xl border
          border-slate-200 bg-white p-3.5 text-xs shadow-2xl dark:border-slate-700 dark:bg-slate-900"
      >
        <div className="flex items-center justify-between border-b border-slate-200 pb-2 dark:border-slate-800">
          <span className="font-semibold text-slate-800 dark:text-slate-100">
            {t('Split layout')}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('Close')}
            className="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* 4 Visual Wireframe Diagrams */}
        <div className="grid grid-cols-2 gap-2">
          {presets.map((preset) => {
            const isActive = effectiveLayout === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => setTileLayout(preset.id)}
                data-testid={`layout-option-${preset.id}`}
                className={`flex flex-col items-center gap-1.5 rounded-xl border p-2.5
                  transition ${
                    isActive
                      ? 'border-violet-500 bg-violet-500/12 text-violet-700 ring-1 ring-violet-500/40 dark:text-violet-300'
                      : 'border-slate-200 text-slate-600 hover:border-slate-300 dark:border-slate-800 dark:text-slate-300'
                  }`}
              >
                {preset.renderDiagram()}
                <span className="text-[11px] font-medium">{preset.label}</span>
              </button>
            );
          })}
        </div>

        {/* Pane Service Pickers & Swap */}
        {splitService && (
          <div className="space-y-2 border-t border-slate-200 pt-2.5 dark:border-slate-800">
            <label htmlFor="popover-split-service" className="block space-y-1">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {t('App in pane 2')}
              </span>
              <select
                id="popover-split-service"
                aria-label={t('Select app for pane 2')}
                data-testid="select-split-service"
                value={splitService.id}
                onChange={(event) => setSplitService(event.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5
                  text-xs text-slate-700 focus:border-violet-500 focus:outline-none
                  dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                {splitCandidates.map((svc) => (
                  <option key={svc.id} value={svc.id}>
                    {svc.name}
                  </option>
                ))}
              </select>
            </label>

            {isThreePane && tertiaryService && (
              <label htmlFor="popover-tertiary-service" className="block space-y-1">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {t('App in pane 3')}
                </span>
                <select
                  id="popover-tertiary-service"
                  aria-label={t('Select app for pane 3')}
                  data-testid="select-tertiary-service"
                  value={tertiaryService.id}
                  onChange={(event) => setTertiaryService(event.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5
                    text-xs text-slate-700 focus:border-emerald-500 focus:outline-none
                    dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                >
                  {tertiaryCandidates.map((svc) => (
                    <option key={svc.id} value={svc.id}>
                      {svc.name}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <button
              type="button"
              onClick={() => swapSplitPanes()}
              data-testid="btn-swap-panes"
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border
                border-slate-300 px-3 py-1.5 font-medium text-slate-700 transition
                hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200
                dark:hover:bg-slate-800"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              <span>{t('Swap panes 1 & 2')}</span>
            </button>
          </div>
        )}
      </div>
    </>
  );
}
