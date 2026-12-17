import React, { useState } from 'react';
import { Globe, Info, Link2, Plus, Save, Smartphone, Trash2, X } from 'lucide-react';
import {
  getRecipe,
  isSafeHttpUrl,
  SERVICE_CATALOG,
  type MobileDisplayMode,
  type RecipeId,
} from '@onechat/shared';
import { useMobileT } from '../lib/i18n';
import {
  getActiveMobileWorkspace,
  getMobileWorkspaceServices,
  useMobileStore,
} from '../stores/useMobileStore';

/**
 * Mobile bottom sheet / modal for creating a new service or multi-account instance
 * (e.g., `Zalo #2`, `Telegram`, `Custom HTTPS URL`) with automatic multi-account
 * numbering, initial `MobileDisplayMode`, and Play Store workspace disclosure.
 */
export function MobileCatalogModal(): React.ReactElement {
  const config = useMobileStore((s) => s.config);
  const editingServiceId = useMobileStore((s) => s.editingServiceId);
  const installedApps = useMobileStore((s) => s.installedApps);
  const closeSheet = useMobileStore((s) => s.closeSheet);
  const openSheet = useMobileStore((s) => s.openSheet);
  const selectService = useMobileStore((s) => s.selectService);
  const addService = useMobileStore((s) => s.addService);
  const updateService = useMobileStore((s) => s.updateService);
  const deleteService = useMobileStore((s) => s.deleteService);
  const t = useMobileT();

  const activeWs = getActiveMobileWorkspace(config);
  const wsServices = activeWs ? getMobileWorkspaceServices(config, activeWs.id) : [];
  const detectedInstalledApps = installedApps.filter((app) => app.installed);

  const existingService = editingServiceId
    ? (config.services.find((svc) => svc.id === editingServiceId) ?? null)
    : null;

  const computeSuggestedName = (targetRecipeId: RecipeId): string => {
    const recipe = getRecipe(targetRecipeId);
    const count = wsServices.filter((svc) => svc.recipeId === targetRecipeId).length;
    return count > 0 ? `${recipe.name} #${count + 1}` : recipe.name;
  };

  const initialRecipe = getRecipe(existingService?.recipeId ?? 'zalo');

  const [recipeId, setRecipeId] = useState<RecipeId>(existingService?.recipeId ?? 'zalo');
  const [name, setName] = useState<string>(
    existingService ? existingService.name : computeSuggestedName('zalo'),
  );
  const [url, setUrl] = useState<string>(existingService?.url ?? initialRecipe.defaultUrl);
  const [displayMode, setDisplayMode] = useState<MobileDisplayMode>(
    existingService?.mobileDisplayMode ?? 'auto',
  );
  const [hibernationMinutes, setHibernationMinutes] = useState<number>(
    existingService?.hibernationMinutes ?? initialRecipe.defaultHibernationMinutes,
  );
  const [error, setError] = useState<string | null>(null);

  const handleSelectRecipe = (nextRecipeId: RecipeId): void => {
    const recipe = getRecipe(nextRecipeId);
    setRecipeId(nextRecipeId);
    setName(computeSuggestedName(nextRecipeId));
    setUrl(recipe.defaultUrl);
    setHibernationMinutes(recipe.defaultHibernationMinutes);
    setDisplayMode('auto');
    setError(null);
  };

  const handleSubmit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    const trimmedUrl = url.trim();
    if (!isSafeHttpUrl(trimmedUrl)) {
      setError(t('Enter a valid https:// or http:// service URL.'));
      return;
    }

    if (existingService) {
      await updateService(existingService.id, {
        name: name.trim() || existingService.name,
        url: trimmedUrl,
        mobileDisplayMode: displayMode,
        hibernationMinutes: Math.max(0, Number(hibernationMinutes) || 0),
      });
    } else {
      await addService({
        recipeId,
        name: name.trim() || getRecipe(recipeId).name,
        url: trimmedUrl,
        mobileDisplayMode: displayMode,
        hibernationMinutes: Math.max(0, Number(hibernationMinutes) || 0),
      });
    }
    await closeSheet();
  };

  const handleQuickAddAndLink = async (targetRecipeId: RecipeId): Promise<void> => {
    const existingInWorkspace = wsServices.find((svc) => svc.recipeId === targetRecipeId);
    if (existingInWorkspace) {
      await selectService(existingInWorkspace.id);
    } else {
      const recipe = getRecipe(targetRecipeId);
      await addService({
        recipeId: targetRecipeId,
        name: computeSuggestedName(targetRecipeId),
        url: recipe.defaultUrl,
        mobileDisplayMode: 'auto',
        hibernationMinutes: recipe.defaultHibernationMinutes,
      });
    }
    await openSheet('phonelink');
  };

  const handleDelete = async (): Promise<void> => {
    if (!existingService) {
      return;
    }
    await deleteService(existingService.id);
    await closeSheet();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={existingService ? t('Edit Service') : t('Add Workspace Service')}
      data-testid="sheet-catalog"
      className="fixed inset-0 z-50 flex flex-col justify-end bg-slate-950/60 backdrop-blur-xs"
    >
      <button
        type="button"
        aria-label={t('Close service catalog')}
        onClick={() => closeSheet()}
        className="flex-1 cursor-default bg-transparent"
      />

      <div
        className="safe-bottom relative max-h-[88vh] w-full overflow-hidden rounded-t-3xl border-t
          border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        <div
          className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5
            dark:border-slate-800"
        >
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {existingService
              ? t('Edit {name}', { name: existingService.name })
              : t('Add Service or Multi-Account')}
          </h2>
          <button
            type="button"
            onClick={() => closeSheet()}
            aria-label={t('Close catalog sheet')}
            data-testid="btn-close-catalog"
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={(event) => handleSubmit(event)}
          className="max-h-[74vh] space-y-3.5 overflow-y-auto p-4 text-xs"
        >
          {!existingService && detectedInstalledApps.length > 0 && (
            <div
              data-testid="installed-apps-strip"
              className="rounded-2xl border border-emerald-500/25 bg-emerald-500/5 p-3"
            >
              <div className="mb-2 flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-300">
                <Smartphone className="h-3.5 w-3.5" />
                <span>{t('Installed on This Phone — Tap to Add & Link')}</span>
              </div>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {detectedInstalledApps.map((app) => {
                  const recipe = getRecipe(app.recipeId);
                  return (
                    <button
                      key={app.recipeId}
                      type="button"
                      onClick={() => handleQuickAddAndLink(app.recipeId)}
                      data-testid={`installed-app-pill-${app.recipeId}`}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-full border
                        border-emerald-500/35 bg-white px-3 py-1.5 text-[11px] font-semibold
                        text-slate-800 shadow-xs active:scale-95 dark:bg-slate-900
                        dark:text-slate-100"
                    >
                      <span
                        className="flex h-5 w-5 items-center justify-center rounded-full text-[9px]
                          font-bold text-white"
                        style={{ backgroundColor: recipe.accentColor }}
                      >
                        {recipe.shortCode}
                      </span>
                      <span>{app.appName}</span>
                      <Link2 className="h-3 w-3 text-emerald-500" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {!existingService && (
            <div>
              <p className="mb-2 font-medium text-slate-700 dark:text-slate-300">
                {t('Workspace Templates')}
              </p>
              <div className="grid grid-cols-4 gap-2">
                {SERVICE_CATALOG.map((recipe) => {
                  const selected = recipeId === recipe.id;
                  return (
                    <button
                      key={recipe.id}
                      type="button"
                      onClick={() => handleSelectRecipe(recipe.id)}
                      data-testid={`catalog-template-${recipe.id}`}
                      className={`flex flex-col items-center gap-1.5 rounded-2xl border p-2.5
                        transition ${
                          selected
                            ? 'border-blue-500 bg-blue-500/10 ring-2 ring-blue-500/30'
                            : 'border-slate-200 dark:border-slate-800'
                        }`}
                    >
                      <span
                        className="flex h-9 w-9 items-center justify-center rounded-xl text-xs
                          font-bold text-white shadow-sm"
                        style={{ backgroundColor: recipe.accentColor }}
                      >
                        {recipe.id === 'custom' ? <Globe className="h-4 w-4" /> : recipe.shortCode}
                      </span>
                      <span className="max-w-full truncate text-[11px] font-medium text-slate-800 dark:text-slate-200">
                        {recipe.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <label
            htmlFor="mobile-catalog-name"
            className="block font-medium text-slate-700 dark:text-slate-300"
          >
            <span className="mb-1 block">{t('Account / Display Name')}</span>
            <input
              id="mobile-catalog-name"
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Zalo #2"
              data-testid="input-catalog-name"
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs
                text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700
                dark:bg-slate-950 dark:text-slate-100"
            />
          </label>

          <label
            htmlFor="mobile-catalog-url"
            className="block font-medium text-slate-700 dark:text-slate-300"
          >
            <span className="mb-1 block">{t('Service HTTPS URL')}</span>
            <input
              id="mobile-catalog-url"
              type="url"
              value={url}
              onChange={(event) => {
                setUrl(event.target.value);
                setError(null);
              }}
              placeholder="https://chat.zalo.me"
              data-testid="input-catalog-url"
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 font-mono
                text-xs text-slate-900 focus:border-blue-500 focus:outline-none
                dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </label>

          <div className="grid grid-cols-2 gap-2.5">
            <label
              htmlFor="mobile-catalog-mode"
              className="block font-medium text-slate-700 dark:text-slate-300"
            >
              <span className="mb-1 block">{t('Mobile Layout Mode')}</span>
              <select
                id="mobile-catalog-mode"
                value={displayMode}
                onChange={(event) => setDisplayMode(event.target.value as MobileDisplayMode)}
                data-testid="select-catalog-mode"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-2
                  text-xs text-slate-900 focus:border-blue-500 focus:outline-none
                  dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="auto">{t('Auto (Mobile Responsive)')}</option>
                <option value="mobile-responsive">{t('Mobile Responsive')}</option>
                <option value="desktop-pan">{t('Desktop Pan/Zoom')}</option>
                <option value="desktop-focus">{t('Focus Mode')}</option>
              </select>
            </label>

            <label
              htmlFor="mobile-catalog-hibernate"
              className="block font-medium text-slate-700 dark:text-slate-300"
            >
              <span className="mb-1 block">{t('Hibernate (mins, 0=off)')}</span>
              <input
                id="mobile-catalog-hibernate"
                type="number"
                min={0}
                max={1440}
                value={hibernationMinutes}
                onChange={(event) => setHibernationMinutes(Number(event.target.value))}
                data-testid="input-catalog-hibernate"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs
                  text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700
                  dark:bg-slate-950 dark:text-slate-100"
              />
            </label>
          </div>

          <div
            data-testid="playstore-compliance-notice"
            className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5
              text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-950/60
              dark:text-slate-400"
          >
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-500" />
            <span>
              {t(
                'Independent multi-profile workspace browser; third-party web apps belong to their respective owners.',
              )}
            </span>
          </div>

          {error && (
            <p
              data-testid="catalog-error-msg"
              className="rounded-xl bg-rose-500/15 px-3 py-2 text-xs font-medium text-rose-700
                dark:text-rose-300"
            >
              {error}
            </p>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            {existingService ? (
              <button
                type="button"
                onClick={() => handleDelete()}
                data-testid="btn-delete-service"
                className="inline-flex items-center gap-1 rounded-xl border border-rose-500/30
                  px-3 py-2 font-semibold text-rose-600 dark:text-rose-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{t('Remove')}</span>
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => closeSheet()}
                className="rounded-xl border border-slate-300 px-3.5 py-2 font-medium
                  text-slate-700 dark:border-slate-700 dark:text-slate-200"
              >
                {t('Cancel')}
              </button>
              <button
                type="submit"
                data-testid="btn-submit-catalog"
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2
                  font-semibold text-white active:scale-95"
              >
                {existingService ? (
                  <>
                    <Save className="h-3.5 w-3.5" />
                    <span>{t('Save')}</span>
                  </>
                ) : (
                  <>
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t('Add Service')}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
