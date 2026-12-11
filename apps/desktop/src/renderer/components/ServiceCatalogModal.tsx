import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Globe,
  Network,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import {
  getRecipe,
  SERVICE_CATALOG,
  type ProxyConfig,
  type ProxyProtocol,
  type ProxyTestResult,
  type RecipeId,
  type ServiceProfileMode,
} from '@onechat/shared';
import { useAppStore } from '../stores/useAppStore';

/**
 * Modal for adding a new chat service from the built-in catalog (or Custom URL)
 * or editing an existing service's name, session profile, proxy, internal URL routing,
 * hibernation timer, and Custom CSS.
 */
export function ServiceCatalogModal(): React.ReactElement {
  const config = useAppStore((s) => s.config);
  const editingServiceId = useAppStore((s) => s.editingServiceId);
  const closeModal = useAppStore((s) => s.closeModal);
  const addService = useAppStore((s) => s.addService);
  const updateService = useAppStore((s) => s.updateService);
  const deleteService = useAppStore((s) => s.deleteService);
  const resetServiceSession = useAppStore((s) => s.resetServiceSession);
  const testProxy = useAppStore((s) => s.testProxy);

  const existingService = editingServiceId
    ? (config.services.find((svc) => svc.id === editingServiceId) ?? null)
    : null;
  const profiles = config.profiles ?? [];

  const initialRecipe = getRecipe(existingService?.recipeId ?? 'zalo');
  const resolveDefaultHibernationMinutes = (targetRecipeId: RecipeId): number => {
    const recipe = getRecipe(targetRecipeId);
    if (recipe.defaultHibernationMinutes <= 0) {
      return 0;
    }
    return config.settings.smartHibernation?.defaultIdleMinutes ?? recipe.defaultHibernationMinutes;
  };

  const [recipeId, setRecipeId] = useState<RecipeId>(existingService?.recipeId ?? 'zalo');
  const [name, setName] = useState(existingService?.name ?? initialRecipe.name);
  const [url, setUrl] = useState(existingService?.url ?? initialRecipe.defaultUrl);
  const [hibernationMinutes, setHibernationMinutes] = useState(
    existingService?.hibernationMinutes ??
      resolveDefaultHibernationMinutes(existingService?.recipeId ?? 'zalo'),
  );
  const [customCss, setCustomCss] = useState(existingService?.customCss ?? '');

  // Session profile & internal URL routing
  const [profileMode, setProfileMode] = useState<ServiceProfileMode>(
    existingService?.profileMode ?? 'private',
  );
  const [profileId, setProfileId] = useState<string>(existingService?.profileId ?? '');
  const [allowInternalRouting, setAllowInternalRouting] = useState<boolean>(
    existingService?.disableInternalRouting !== true,
  );

  // Collapsible Per-App Proxy state
  const existingProxy = existingService?.proxy;
  const [proxyExpanded, setProxyExpanded] = useState<boolean>(existingProxy?.mode === 'custom');
  const [proxyMode, setProxyMode] = useState<'direct' | 'custom'>(existingProxy?.mode ?? 'direct');
  const [proxyProtocol, setProxyProtocol] = useState<ProxyProtocol>(
    existingProxy?.protocol ?? 'http',
  );
  const [proxyHost, setProxyHost] = useState<string>(existingProxy?.host ?? '');
  const [proxyPort, setProxyPort] = useState<string>(
    existingProxy?.port ? String(existingProxy.port) : '8080',
  );
  const [proxyUsername, setProxyUsername] = useState<string>(existingProxy?.username ?? '');
  const [proxyPassword, setProxyPassword] = useState<string>(existingProxy?.password ?? '');
  const [proxyBypassList, setProxyBypassList] = useState<string>(existingProxy?.bypassList ?? '');
  const [proxyTesting, setProxyTesting] = useState<boolean>(false);
  const [proxyTestResult, setProxyTestResult] = useState<ProxyTestResult | null>(null);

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
    setHibernationMinutes(resolveDefaultHibernationMinutes(nextRecipeId));
    setError(null);
  };

  const handleProfileModeChange = (nextMode: ServiceProfileMode): void => {
    setProfileMode(nextMode);
    if (nextMode === 'custom-profile' && !profileId && profiles.length > 0) {
      setProfileId(profiles[0].id);
    }
    setProxyTestResult(null);
  };

  const buildProxyConfig = (): ProxyConfig => ({
    mode: proxyMode,
    protocol: proxyProtocol,
    host: proxyHost.trim(),
    port: proxyMode === 'custom' ? Math.max(0, Number.parseInt(proxyPort, 10) || 0) : 0,
    ...(proxyUsername.trim() ? { username: proxyUsername.trim() } : {}),
    ...(proxyPassword ? { password: proxyPassword } : {}),
    ...(proxyBypassList.trim() ? { bypassList: proxyBypassList.trim() } : {}),
  });

  const handleTestProxy = async (): Promise<void> => {
    setProxyTesting(true);
    setProxyTestResult(null);
    try {
      const result = await testProxy(buildProxyConfig(), url.trim() || undefined);
      setProxyTestResult(result);
    } finally {
      setProxyTesting(false);
    }
  };

  const handleSubmit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    const trimmedUrl = url.trim();
    if (!/^https?:\/\//i.test(trimmedUrl)) {
      setError('Service URL must start with https:// or http://');
      return;
    }

    if (profileMode === 'custom-profile' && !profileId) {
      setError('Select a Shared Profile or create one in Settings -> Workspaces.');
      return;
    }

    const candidateProxy = profileMode === 'custom-profile' ? undefined : buildProxyConfig();
    if (
      candidateProxy?.mode === 'custom' &&
      (candidateProxy.host.length === 0 || candidateProxy.port < 1 || candidateProxy.port > 65535)
    ) {
      setError('Custom proxy requires a valid host and port (1–65535).');
      return;
    }

    const effectiveProfileId = profileMode === 'custom-profile' ? profileId : null;
    const effectiveProxy = candidateProxy?.mode === 'custom' ? candidateProxy : undefined;

    if (existingService) {
      await updateService(existingService.id, {
        name: name.trim() || existingService.name,
        url: trimmedUrl,
        hibernationMinutes: Math.max(0, Number(hibernationMinutes) || 0),
        customCss,
        profileMode,
        profileId: effectiveProfileId,
        proxy: effectiveProxy,
        disableInternalRouting: !allowInternalRouting,
      });
    } else {
      await addService({
        recipeId,
        name: name.trim() || getRecipe(recipeId).name,
        url: trimmedUrl,
        hibernationMinutes: Math.max(0, Number(hibernationMinutes) || 0),
        customCss,
        profileMode,
        profileId: effectiveProfileId,
        proxy: effectiveProxy,
        disableInternalRouting: !allowInternalRouting,
      });
    }
    closeModal();
  };

  const selectedProfile = profiles.find((p) => p.id === profileId) ?? null;
  let proxySummaryLabel = 'Direct';
  if (profileMode === 'custom-profile') {
    proxySummaryLabel = 'Inherited';
  } else if (proxyMode === 'custom') {
    proxySummaryLabel = `${proxyProtocol.toUpperCase()} · ${proxyHost || 'unconfigured'}`;
  }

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
        className="relative z-10 flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden
          rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700
          dark:bg-slate-900"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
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

        <form
          onSubmit={(event) => handleSubmit(event)}
          className="flex-1 space-y-4 overflow-y-auto p-5 text-xs"
        >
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

          {/* Session Profile Selector */}
          <div className="grid grid-cols-2 gap-3">
            <label
              htmlFor="service-profile-mode"
              className="block font-medium text-slate-600 dark:text-slate-300"
            >
              <span className="mb-1 block">Session Profile</span>
              <select
                id="service-profile-mode"
                value={profileMode}
                onChange={(event) =>
                  handleProfileModeChange(event.target.value as ServiceProfileMode)
                }
                data-testid="select-service-profile-mode"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs
                  font-normal text-slate-900 focus:border-blue-500 focus:outline-none
                  dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="private">Private Session</option>
                <option value="workspace-shared">Workspace Shared SSO</option>
                <option value="custom-profile">Named Shared Profile</option>
              </select>
            </label>

            {profileMode === 'custom-profile' && (
              <label
                htmlFor="service-profile-id"
                className="block font-medium text-slate-600 dark:text-slate-300"
              >
                <span className="mb-1 block">Shared Profile</span>
                <select
                  id="service-profile-id"
                  value={profileId}
                  onChange={(event) => setProfileId(event.target.value)}
                  data-testid="select-service-profile-id"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs
                    font-normal text-slate-900 focus:border-blue-500 focus:outline-none
                    dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  {profiles.length === 0 ? (
                    <option value="">No shared profiles configured</option>
                  ) : (
                    profiles.map((profile) => (
                      <option key={profile.id} value={profile.id}>
                        {profile.name}
                      </option>
                    ))
                  )}
                </select>
              </label>
            )}
          </div>

          {/* Internal URL Routing Checkbox */}
          <label
            htmlFor="service-internal-routing"
            className="flex cursor-pointer items-center justify-between rounded-lg border
              border-slate-200 px-3 py-2 font-medium text-slate-700 dark:border-slate-800
              dark:text-slate-200"
          >
            <span>Allow Internal URL Routing into this service</span>
            <input
              id="service-internal-routing"
              type="checkbox"
              data-testid="toggle-service-internal-routing"
              checked={allowInternalRouting}
              onChange={(event) => setAllowInternalRouting(event.target.checked)}
            />
          </label>

          {/* Collapsible Per-App Proxy Section */}
          <div
            data-testid="service-proxy-section"
            className="rounded-xl border border-slate-200 dark:border-slate-800"
          >
            <button
              type="button"
              onClick={() => setProxyExpanded((prev) => !prev)}
              aria-expanded={proxyExpanded}
              data-testid="btn-toggle-proxy-section"
              className="flex w-full items-center justify-between px-3 py-2 text-left font-medium
                text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/50"
            >
              <span className="inline-flex items-center gap-1.5">
                <Network className="h-3.5 w-3.5 text-blue-500" />
                <span>Per-App Proxy</span>
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                <span>{proxySummaryLabel}</span>
                {proxyExpanded ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
              </span>
            </button>

            {proxyExpanded && (
              <div className="space-y-3 border-t border-slate-200 p-3 dark:border-slate-800">
                {profileMode === 'custom-profile' ? (
                  <p
                    data-testid="proxy-inherited-note"
                    className="rounded-lg bg-blue-500/10 px-3 py-2 text-[11px] text-blue-700
                      dark:text-blue-300"
                  >
                    {selectedProfile
                      ? `Proxy settings are inherited from the selected Shared Profile (${selectedProfile.name}). Edit the profile in Settings -> Workspaces to change its proxy.`
                      : 'Proxy settings are inherited from the selected Shared Profile.'}
                  </p>
                ) : (
                  <>
                    <div className="grid grid-cols-2 gap-2.5">
                      <label
                        htmlFor="proxy-mode-select"
                        className="block font-medium text-slate-600 dark:text-slate-300"
                      >
                        <span className="mb-1 block">Proxy Mode</span>
                        <select
                          id="proxy-mode-select"
                          value={proxyMode}
                          onChange={(event) => {
                            setProxyMode(event.target.value as 'direct' | 'custom');
                            setProxyTestResult(null);
                          }}
                          data-testid="select-proxy-mode"
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5
                            py-1.5 text-xs font-normal dark:border-slate-700 dark:bg-slate-950"
                        >
                          <option value="direct">Direct (System / No Proxy)</option>
                          <option value="custom">Custom Proxy</option>
                        </select>
                      </label>

                      {proxyMode === 'custom' && (
                        <label
                          htmlFor="proxy-protocol-select"
                          className="block font-medium text-slate-600 dark:text-slate-300"
                        >
                          <span className="mb-1 block">Protocol</span>
                          <select
                            id="proxy-protocol-select"
                            value={proxyProtocol}
                            onChange={(event) =>
                              setProxyProtocol(event.target.value as ProxyProtocol)
                            }
                            data-testid="select-proxy-protocol"
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5
                              py-1.5 text-xs font-normal dark:border-slate-700 dark:bg-slate-950"
                          >
                            <option value="http">HTTP</option>
                            <option value="https">HTTPS</option>
                            <option value="socks4">SOCKS4</option>
                            <option value="socks5">SOCKS5</option>
                          </select>
                        </label>
                      )}
                    </div>

                    {proxyMode === 'custom' && (
                      <>
                        <div className="grid grid-cols-3 gap-2.5">
                          <label
                            htmlFor="proxy-host-input"
                            className="col-span-2 block font-medium text-slate-600
                              dark:text-slate-300"
                          >
                            <span className="mb-1 block">Host</span>
                            <input
                              id="proxy-host-input"
                              type="text"
                              value={proxyHost}
                              onChange={(event) => setProxyHost(event.target.value)}
                              placeholder="127.0.0.1 or proxy.corp.local"
                              data-testid="input-proxy-host"
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5
                                py-1.5 font-mono text-xs font-normal dark:border-slate-700
                                dark:bg-slate-950"
                            />
                          </label>
                          <label
                            htmlFor="proxy-port-input"
                            className="block font-medium text-slate-600 dark:text-slate-300"
                          >
                            <span className="mb-1 block">Port</span>
                            <input
                              id="proxy-port-input"
                              type="number"
                              min={1}
                              max={65535}
                              value={proxyPort}
                              onChange={(event) => setProxyPort(event.target.value)}
                              data-testid="input-proxy-port"
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5
                                py-1.5 font-mono text-xs font-normal dark:border-slate-700
                                dark:bg-slate-950"
                            />
                          </label>
                        </div>

                        <div className="grid grid-cols-2 gap-2.5">
                          <label
                            htmlFor="proxy-username-input"
                            className="block font-medium text-slate-600 dark:text-slate-300"
                          >
                            <span className="mb-1 block">Username (optional)</span>
                            <input
                              id="proxy-username-input"
                              type="text"
                              value={proxyUsername}
                              onChange={(event) => setProxyUsername(event.target.value)}
                              data-testid="input-proxy-username"
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5
                                py-1.5 text-xs font-normal dark:border-slate-700 dark:bg-slate-950"
                            />
                          </label>
                          <label
                            htmlFor="proxy-password-input"
                            className="block font-medium text-slate-600 dark:text-slate-300"
                          >
                            <span className="mb-1 block">Password (optional)</span>
                            <input
                              id="proxy-password-input"
                              type="password"
                              value={proxyPassword}
                              onChange={(event) => setProxyPassword(event.target.value)}
                              data-testid="input-proxy-password"
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5
                                py-1.5 text-xs font-normal dark:border-slate-700 dark:bg-slate-950"
                            />
                          </label>
                        </div>

                        <label
                          htmlFor="proxy-bypass-input"
                          className="block font-medium text-slate-600 dark:text-slate-300"
                        >
                          <span className="mb-1 block">Bypass List (optional)</span>
                          <input
                            id="proxy-bypass-input"
                            type="text"
                            value={proxyBypassList}
                            onChange={(event) => setProxyBypassList(event.target.value)}
                            placeholder="localhost, 127.0.0.1, *.local"
                            data-testid="input-proxy-bypass"
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5
                              py-1.5 font-mono text-xs font-normal dark:border-slate-700
                              dark:bg-slate-950"
                          />
                        </label>
                      </>
                    )}

                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        disabled={proxyTesting}
                        onClick={() => handleTestProxy()}
                        data-testid="btn-test-proxy"
                        className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium
                          text-slate-700 hover:bg-slate-100 disabled:opacity-50
                          dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        {proxyTesting ? 'Testing...' : 'Test Connection'}
                      </button>

                      {proxyTestResult && (
                        <span
                          data-testid="proxy-test-feedback"
                          className={`text-[11px] font-medium ${
                            proxyTestResult.ok
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {proxyTestResult.ok
                            ? `Connected (${proxyTestResult.latencyMs ?? 0} ms)`
                            : `Failed: ${proxyTestResult.error ?? 'Connection error'}`}
                        </span>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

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
