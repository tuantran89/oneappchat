import React from 'react';
import { Moon, Pencil, Plus, VolumeX } from 'lucide-react';
import { resolveEffectiveRecipe } from '@onechat/shared';
import { useMobileT } from '../lib/i18n';
import {
  getActiveMobileWorkspace,
  getMobileWorkspaceServices,
  useMobileStore,
} from '../stores/useMobileStore';

/**
 * Touch-friendly bottom service dock displaying services in the active workspace
 * with recipe monogram badges, direct/indirect unread counts, hibernation icons,
 * and an inline `+ Add` service action.
 */
export function BottomServiceDock(): React.ReactElement {
  const config = useMobileStore((s) => s.config);
  const badges = useMobileStore((s) => s.badges);
  const hibernatedMap = useMobileStore((s) => s.hibernatedMap);
  const selectService = useMobileStore((s) => s.selectService);
  const openSheet = useMobileStore((s) => s.openSheet);
  const t = useMobileT();

  const activeWorkspace = getActiveMobileWorkspace(config);
  const wsServices = activeWorkspace ? getMobileWorkspaceServices(config, activeWorkspace.id) : [];

  return (
    <nav
      aria-label={t('Workspace services')}
      data-testid="bottom-service-dock"
      className="safe-bottom z-20 border-t border-slate-200 bg-white/95 backdrop-blur
        dark:border-slate-800 dark:bg-slate-900/95"
    >
      <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto px-2.5 py-2">
        {wsServices.map((service) => {
          const recipe = resolveEffectiveRecipe(service);
          const isPrimary = service.id === activeWorkspace?.activeServiceId;
          const isSplit = service.id === activeWorkspace?.splitServiceId;
          const isSleeping = Boolean(hibernatedMap[service.id]);
          const badge = badges[service.id];
          const direct = badge?.direct ?? 0;
          const indirect = badge?.indirect ?? 0;

          let cardStateClass =
            'border-transparent bg-slate-100/80 text-slate-600 dark:bg-slate-800/70 dark:text-slate-300';
          if (isPrimary) {
            cardStateClass =
              'border-blue-500 bg-blue-500/10 text-blue-700 dark:text-blue-300 shadow-sm';
          } else if (isSplit) {
            cardStateClass =
              'border-violet-500 bg-violet-500/10 text-violet-700 dark:text-violet-300';
          }

          return (
            <div
              key={service.id}
              className={`relative flex shrink-0 items-center rounded-xl border text-xs
                font-medium transition ${cardStateClass}`}
            >
              <button
                type="button"
                onClick={() => selectService(service.id)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  openSheet('catalog', service.id);
                }}
                aria-current={isPrimary ? 'page' : undefined}
                data-testid={`dock-service-${service.id}`}
                className="flex items-center gap-2 px-2.5 py-1.5 active:scale-95"
              >
                <span
                  className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-lg
                    text-[11px] font-bold text-white shadow-sm"
                  style={{
                    backgroundColor: recipe.accentColor,
                    opacity: isSleeping ? 0.55 : 1,
                  }}
                >
                  {recipe.shortCode}

                  {direct > 0 && (
                    <span
                      data-testid={`badge-direct-${service.id}`}
                      className="absolute -right-1.5 -top-1.5 flex h-4 min-w-[16px] items-center
                        justify-center rounded-full bg-rose-600 px-1 text-[9px] font-bold
                        text-white"
                    >
                      {direct > 99 ? '99+' : direct}
                    </span>
                  )}

                  {direct === 0 && indirect > 0 && (
                    <span
                      data-testid={`badge-indirect-${service.id}`}
                      className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-slate-400
                        ring-2 ring-white dark:ring-slate-900"
                    />
                  )}
                </span>

                <span className="max-w-[84px] truncate">{service.name}</span>

                {isSleeping && (
                  <Moon
                    data-testid={`icon-sleeping-${service.id}`}
                    className="h-3 w-3 shrink-0 text-amber-500"
                  />
                )}

                {service.isMuted && <VolumeX className="h-3 w-3 shrink-0 text-slate-400" />}
              </button>

              {isPrimary && (
                <button
                  type="button"
                  onClick={() => openSheet('catalog', service.id)}
                  aria-label={t('Edit or remove {name}', { name: service.name })}
                  data-testid={`dock-edit-${service.id}`}
                  className="mr-1.5 rounded-lg p-1 text-slate-500 hover:bg-slate-200/70
                    dark:text-slate-400 dark:hover:bg-slate-700/70"
                >
                  <Pencil className="h-3 w-3" />
                </button>
              )}
            </div>
          );
        })}

        <button
          type="button"
          onClick={() => openSheet('catalog', null)}
          aria-label={t('Add service')}
          data-testid="btn-dock-add-service"
          className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-dashed
            border-slate-300 px-3 py-2 text-xs font-semibold text-slate-600 hover:border-blue-500
            hover:text-blue-600 active:scale-95 dark:border-slate-700 dark:text-slate-300"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{t('Add')}</span>
        </button>
      </div>
    </nav>
  );
}
