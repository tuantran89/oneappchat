import React, { useEffect, useState } from 'react';
import { Globe, Plus, RotateCcw, Save, Trash2, X } from 'lucide-react';
import { getRecipe, SERVICE_CATALOG, type RecipeId } from '@onechat/shared';
import { useAppStore } from '../stores/useAppStore';

/**
 * Modal for adding a new chat service from the built-in catalog (or Custom URL)
 * or editing an existing service's name, hibernation timer, and Custom CSS.
 */
export function ServiceCatalogModal(): React.ReactElement {
  const config = useAppStore((s) => s.config);
  const editingServiceId = useAppStore((s) => s.editingServiceId);
  const closeModal = useAppStore((s) => s.closeModal);
  const addService = useAppStore((s) => s.addService);
  const updateService = useAppStore((s) => s.updateService);
  const deleteService = useAppStore((s) => s.deleteService);
  const resetServiceSession = useAppStore((s) => s.resetServiceSession);

  const existingService = editingServiceId
    ? (config.services.find((svc) => svc.id === editingServiceId) ?? null)
    : null;

  const initialRecipe = getRecipe(existingService?.recipeId ?? 'zalo');

  const [recipeId, setRecipeId] = useState<RecipeId>(existingService?.recipeId ?? 'zalo');
  const [name, setName] = useState(existingService?.name ?? initialRecipe.name);
  const [url, setUrl] = useState(existingService?.url ?? initialRecipe.defaultUrl);
  const [hibernationMinutes, setHibernationMinutes] = useState(
    existingService?.hibernationMinutes ?? initialRecipe.defaultHibernationMinutes,
  );
  const [customCss, setCustomCss] = useState(existingService?.customCss ?? '');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onEscape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        closeModal();
      }
    };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [closeModal]);

  const handleSelectRecipe = (nextRecipeId: RecipeId): void => {
    const recipe = getRecipe(nextRecipeId);
    setRecipeId(nextRecipeId);
    setName(recipe.name);
    setUrl(recipe.defaultUrl);
    setHibernationMinutes(recipe.defaultHibernationMinutes);
    setError(null);
  };

  const handleSubmit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    const trimmedUrl = url.trim();
    if (!/^https?:\/\//i.test(trimmedUrl)) {
      setError('Service URL must start with https:// or http://');
      return;
    }

    if (existingService) {
      await updateService(existingService.id, {
        name: name.trim() || existingService.name,
        url: trimmedUrl,
        hibernationMinutes: Math.max(0, Number(hibernationMinutes) || 0),
        customCss,
      });
    } else {
      await addService({
        recipeId,
        name: name.trim() || getRecipe(recipeId).name,
        url: trimmedUrl,
        hibernationMinutes: Math.max(0, Number(hibernationMinutes) || 0),
        customCss,
      });
    }
    closeModal();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4
        backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={existingService ? 'Edit Service' : 'Add Chat Service'}
      data-testid="modal-service-catalog"
    >
      <button
        type="button"
        aria-label="Close service catalog backdrop"
        onClick={closeModal}
        className="fixed inset-0 cursor-default bg-transparent"
      />
      <div
        className="relative z-10 w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200
          bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
            {existingService ? `Edit ${existingService.name}` : 'Add Chat Service'}
          </h2>
          <button
            type="button"
            onClick={closeModal}
            aria-label="Close service catalog"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(event) => handleSubmit(event)} className="space-y-4 p-5 text-xs">
          {/* Catalog Grid (only when adding a new service) */}
          {!existingService && (
            <div>
              <p className="mb-2 font-medium text-slate-600 dark:text-slate-300">
                Choose a platform
              </p>
              <div className="grid grid-cols-4 gap-2">
                {SERVICE_CATALOG.map((recipe) => {
                  const isSelected = recipeId === recipe.id;
                  return (
                    <button
                      key={recipe.id}
                      type="button"
                      onClick={() => handleSelectRecipe(recipe.id)}
                      data-testid={`catalog-recipe-${recipe.id}`}
                      className={`flex flex-col items-center gap-1.5 rounded-xl border p-2.5
                        transition ${
                          isSelected
                            ? 'border-blue-500 bg-blue-500/10 ring-2 ring-blue-500/30'
                            : 'border-slate-200 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700'
                        }`}
                    >
                      <span
                        className="flex h-9 w-9 items-center justify-center rounded-xl text-xs
                          font-bold text-white shadow-sm"
                        style={{ backgroundColor: recipe.accentColor }}
                      >
                        {recipe.id === 'custom' ? <Globe className="h-4 w-4" /> : recipe.shortCode}
                      </span>
                      <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                        {recipe.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Service Fields */}
          <div className="grid grid-cols-2 gap-3">
            <label
              htmlFor="service-name-input"
              className="block font-medium text-slate-600 dark:text-slate-300"
            >
              <span className="mb-1 block">Display Name</span>
              <input
                id="service-name-input"
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
                data-testid="input-service-name"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs
                  font-normal text-slate-900 focus:border-blue-500 focus:outline-none
                  dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </label>

            <label
              htmlFor="service-hibernation-input"
              className="block font-medium text-slate-600 dark:text-slate-300"
            >
              <span className="mb-1 block">Auto-Hibernate (minutes, 0 = off)</span>
              <input
                id="service-hibernation-input"
                type="number"
                min={0}
                max={240}
                value={hibernationMinutes}
                onChange={(event) => setHibernationMinutes(Number(event.target.value))}
                data-testid="input-service-hibernation"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs
                  font-normal text-slate-900 focus:border-blue-500 focus:outline-none
                  dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </label>
          </div>

          <label
            htmlFor="service-url-input"
            className="block font-medium text-slate-600 dark:text-slate-300"
          >
            <span className="mb-1 block">Service URL</span>
            <input
              id="service-url-input"
              type="text"
              value={url}
              onChange={(event) => {
                setUrl(event.target.value);
                setError(null);
              }}
              placeholder="https://chat.zalo.me"
              data-testid="input-service-url"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono
                text-xs font-normal text-slate-900 focus:border-blue-500 focus:outline-none
                dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </label>

          <label
            htmlFor="service-css-input"
            className="block font-medium text-slate-600 dark:text-slate-300"
          >
            <span className="mb-1 block">Custom CSS (optional)</span>
            <textarea
              id="service-css-input"
              rows={3}
              value={customCss}
              onChange={(event) => setCustomCss(event.target.value)}
              placeholder="/* Optional CSS injected into this chat view */"
              data-testid="input-service-css"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono
                text-[11px] font-normal text-slate-900 focus:border-blue-500 focus:outline-none
                dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </label>

          {error && (
            <p
              data-testid="service-catalog-error"
              className="rounded-lg bg-rose-500/10 px-3 py-2 text-xs text-rose-600
                dark:text-rose-400"
            >
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            {existingService ? (
              <div className="flex items-center gap-2">
                {confirmDelete ? (
                  <>
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteService(existingService.id);
                        closeModal();
                      }}
                      data-testid="btn-confirm-delete-service"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-2
                        font-semibold text-white hover:bg-rose-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Confirm Remove</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="rounded-lg border border-slate-300 px-2.5 py-2 font-medium
                        text-slate-600 hover:bg-slate-100 dark:border-slate-700
                        dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      Keep
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    data-testid="btn-modal-delete-service"
                    className="inline-flex items-center gap-1.5 rounded-lg border
                      border-rose-500/40 bg-rose-500/10 px-3 py-2 font-semibold text-rose-600
                      hover:bg-rose-500/20 dark:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Remove Service</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => resetServiceSession(existingService.id)}
                  data-testid="btn-modal-reset-session"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300
                    px-3 py-2 font-medium text-slate-700 hover:bg-slate-100
                    dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <RotateCcw className="h-3.5 w-3.5 text-amber-500" />
                  <span>Reset Session</span>
                </button>
              </div>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={closeModal}
                className="rounded-lg border border-slate-300 px-4 py-2 font-medium text-slate-700
                  hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200
                  dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                data-testid="btn-save-service"
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2
                  font-semibold text-white hover:bg-blue-500"
              >
                {existingService ? (
                  <>
                    <Save className="h-3.5 w-3.5" />
                    <span>Save Changes</span>
                  </>
                ) : (
                  <>
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Service</span>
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
