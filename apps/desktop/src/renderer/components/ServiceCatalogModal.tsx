import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Globe,
  Plus,
  RotateCcw,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  getRecipe,
  SERVICE_CATALOG_GROUPS,
  type ProxyConfig,
  type ProxyProtocol,
  type ProxyTestResult,
  type RecipeId,
  type ServiceProfileMode,
} from '@onechat/shared';
import { useAppStore } from '../stores/useAppStore';
import { normalizeSearchText } from '../lib/utils';

/**
 * Modal for adding a new chat/productivity service from grouped Vietnamese categories
 * (friction-free: only display name + suggested chips, or URL for Custom Web App)
 * or editing an existing service with SSO helpers, inline profile creation, and a
 * closed-by-default "Nâng cao" accordion.
 */
export function ServiceCatalogModal(): React.ReactElement {
  const config = useAppStore((s) => s.config);
  const editingServiceId = useAppStore((s) => s.editingServiceId);
  const closeModal = useAppStore((s) => s.closeModal);
  const addService = useAppStore((s) => s.addService);
  const updateService = useAppStore((s) => s.updateService);
  const deleteService = useAppStore((s) => s.deleteService);
  const resetServiceSession = useAppStore((s) => s.resetServiceSession);
  const addSessionProfile = useAppStore((s) => s.addSessionProfile);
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

  const [catalogSearch, setCatalogSearch] = useState('');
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
  const [creatingProfile, setCreatingProfile] = useState(false);
  const [newProfileName, setNewProfileName] = useState('');
  const [allowInternalRouting, setAllowInternalRouting] = useState<boolean>(
    existingService?.disableInternalRouting !== true,
  );

  // Closed-by-default "Nâng cao" accordion in Edit Mode
  const [advancedExpanded, setAdvancedExpanded] = useState(false);

  // Per-App Proxy state inside Nâng cao
  const existingProxy = existingService?.proxy;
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

  const currentRecipe = getRecipe(recipeId);

  const filteredGroups = useMemo(() => {
    const q = normalizeSearchText(catalogSearch.trim());
    if (!q) {
      return SERVICE_CATALOG_GROUPS;
    }
    return SERVICE_CATALOG_GROUPS.map((group) => ({
      ...group,
      recipes: group.recipes.filter(
        (recipe) =>
          normalizeSearchText(recipe.name).includes(q) ||
          normalizeSearchText(group.label).includes(q) ||
          normalizeSearchText(recipe.shortCode).includes(q),
      ),
    })).filter((group) => group.recipes.length > 0);
  }, [catalogSearch]);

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

  const handleInlineCreateProfile = async (): Promise<void> => {
    const trimmed = newProfileName.trim();
    if (!trimmed) {
      return;
    }
    await addSessionProfile(trimmed, '#2563EB');
    const updatedProfiles = useAppStore.getState().config.profiles ?? [];
    const created = updatedProfiles.find((p) => p.name === trimmed);
    if (created) {
      setProfileId(created.id);
    }
    setNewProfileName('');
    setCreatingProfile(false);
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

    if (!existingService) {
      const targetUrl = recipeId === 'custom' ? url.trim() : currentRecipe.defaultUrl;
      if (!/^https?:\/\//i.test(targetUrl)) {
        setError('Địa chỉ trang web phải bắt đầu bằng https:// hoặc http://');
        return;
      }
      await addService({
        recipeId,
        name: name.trim() || currentRecipe.name,
        url: targetUrl,
        hibernationMinutes: resolveDefaultHibernationMinutes(recipeId),
        customCss: '',
      });
      closeModal();
      return;
    }

    const trimmedUrl = url.trim();
    if (!/^https?:\/\//i.test(trimmedUrl)) {
      setError('Địa chỉ trang web phải bắt đầu bằng https:// hoặc http://');
      return;
    }

    if (profileMode === 'custom-profile' && !profileId) {
      setError('Vui lòng chọn hoặc tạo mới một hồ sơ dùng chung.');
      return;
    }

    const candidateProxy = profileMode === 'custom-profile' ? undefined : buildProxyConfig();
    if (
      candidateProxy?.mode === 'custom' &&
      (candidateProxy.host.length === 0 || candidateProxy.port < 1 || candidateProxy.port > 65535)
    ) {
      setError('Proxy riêng yêu cầu host hợp lệ và cổng từ 1 đến 65535.');
      return;
    }

    const effectiveProfileId = profileMode === 'custom-profile' ? profileId : null;
    const effectiveProxy = candidateProxy?.mode === 'custom' ? candidateProxy : undefined;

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
    closeModal();
  };

  const selectedProfile = profiles.find((p) => p.id === profileId) ?? null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4
        backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={existingService ? `Chỉnh sửa ${existingService.name}` : 'Thêm ứng dụng'}
      data-testid="modal-service-catalog"
    >
      <button
        type="button"
        aria-label="Đóng hộp thoại ứng dụng"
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
            {existingService ? `Chỉnh sửa ${existingService.name}` : 'Thêm ứng dụng mới'}
          </h2>
          <button
            type="button"
            onClick={closeModal}
            aria-label="Đóng"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={(event) => handleSubmit(event)}
          className="flex-1 space-y-4 overflow-y-auto p-5 text-xs"
        >
          {/* ADD MODE: Searchable Grouped Catalog + Friction-free Name/URL */}
          {!existingService ? (
            <>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={catalogSearch}
                  onChange={(event) => setCatalogSearch(event.target.value)}
                  placeholder="Tìm theo tên ứng dụng..."
                  aria-label="Tìm theo tên ứng dụng"
                  data-testid="input-catalog-search"
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2 pl-8 pr-3
                    text-xs focus:border-blue-500 focus:bg-white focus:outline-none
                    dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div className="max-h-60 space-y-3 overflow-y-auto pr-1">
                {filteredGroups.length === 0 ? (
                  <p className="py-6 text-center text-slate-500 dark:text-slate-400">
                    Không tìm thấy ứng dụng phù hợp.
                  </p>
                ) : (
                  filteredGroups.map((group) => (
                    <div key={group.id} className="space-y-1.5">
                      <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        {group.label}
                      </p>
                      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                        {group.recipes.map((recipe) => {
                          const isSelected = recipeId === recipe.id;
                          return (
                            <button
                              key={recipe.id}
                              type="button"
                              onClick={() => handleSelectRecipe(recipe.id)}
                              data-testid={`catalog-recipe-${recipe.id}`}
                              className={`flex flex-col items-center gap-1.5 rounded-xl border
                                p-2 transition ${
                                  isSelected
                                    ? 'border-blue-500 bg-blue-500/10 ring-2 ring-blue-500/30'
                                    : 'border-slate-200 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700'
                                }`}
                            >
                              <span
                                className="flex h-8 w-8 items-center justify-center rounded-xl
                                  text-[11px] font-bold text-white shadow-sm"
                                style={{ backgroundColor: recipe.accentColor }}
                              >
                                {recipe.id === 'custom' ? (
                                  <Globe className="h-4 w-4" />
                                ) : (
                                  recipe.shortCode
                                )}
                              </span>
                              <span className="max-w-full truncate font-medium text-slate-700 dark:text-slate-200">
                                {recipe.name}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Friction-free Name (+ suggested chips) and URL only when recipeId === 'custom' */}
              <div className="space-y-2.5 border-t border-slate-200 pt-3 dark:border-slate-800">
                <label
                  htmlFor="service-name-input"
                  className="block font-medium text-slate-600 dark:text-slate-300"
                >
                  <span className="mb-1 block">Tên hiển thị</span>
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

                {currentRecipe.suggestedNames && currentRecipe.suggestedNames.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {currentRecipe.suggestedNames.map((suggestion) => (
                      <button
                        key={suggestion}
                        type="button"
                        onClick={() => setName(suggestion)}
                        data-testid={`chip-suggested-name-${suggestion}`}
                        className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5
                          text-[11px] text-slate-700 transition hover:border-blue-400
                          hover:bg-blue-50 dark:border-slate-700 dark:bg-slate-800
                          dark:text-slate-200"
                      >
                        {suggestion}
                      </button>
                    ))}
                  </div>
                )}

                {recipeId === 'custom' && (
                  <label
                    htmlFor="service-url-input"
                    className="block font-medium text-slate-600 dark:text-slate-300"
                  >
                    <span className="mb-1 block">Địa chỉ trang web (URL)</span>
                    <input
                      id="service-url-input"
                      type="text"
                      value={url}
                      onChange={(event) => {
                        setUrl(event.target.value);
                        setError(null);
                      }}
                      placeholder="https://example.com"
                      data-testid="input-service-url"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2
                        font-mono text-xs font-normal text-slate-900 focus:border-blue-500
                        focus:outline-none dark:border-slate-700 dark:bg-slate-950
                        dark:text-slate-100"
                    />
                  </label>
                )}
              </div>
            </>
          ) : (
            /* EDIT MODE: Everyday Fields + SSO Helper + Closed-by-default "Nâng cao" */
            <>
              <div className="grid grid-cols-2 gap-3">
                <label
                  htmlFor="service-name-input"
                  className="block font-medium text-slate-600 dark:text-slate-300"
                >
                  <span className="mb-1 block">Tên hiển thị</span>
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
                  <span className="mb-1 block">Tự nghỉ sau (phút, 0 = không ngủ)</span>
                  <input
                    id="service-hibernation-input"
                    type="number"
                    min={0}
                    max={1440}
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
                <span className="mb-1 block">Địa chỉ trang web (URL)</span>
                <input
                  id="service-url-input"
                  type="text"
                  value={url}
                  onChange={(event) => {
                    setUrl(event.target.value);
                    setError(null);
                  }}
                  data-testid="input-service-url"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono
                    text-xs font-normal text-slate-900 focus:border-blue-500 focus:outline-none
                    dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </label>

              {/* Google / Microsoft SSO Helper */}
              {(currentRecipe.ssoProvider === 'google' ||
                currentRecipe.ssoProvider === 'microsoft') && (
                <label
                  htmlFor="sso-shared-helper"
                  className="flex cursor-pointer items-center gap-2 rounded-xl border
                    border-blue-500/30 bg-blue-500/10 px-3 py-2 text-xs font-medium
                    text-blue-800 dark:text-blue-200"
                >
                  <input
                    id="sso-shared-helper"
                    type="checkbox"
                    data-testid="toggle-sso-shared-helper"
                    checked={profileMode === 'workspace-shared'}
                    onChange={(event) =>
                      handleProfileModeChange(event.target.checked ? 'workspace-shared' : 'private')
                    }
                  />
                  <span>Dùng chung đăng nhập với các app Google/Microsoft khác</span>
                </label>
              )}

              {/* Session Profile Mode & Inline Profile Creator */}
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-3">
                  <label
                    htmlFor="service-profile-mode"
                    className="block font-medium text-slate-600 dark:text-slate-300"
                  >
                    <span className="mb-1 block">Chế độ phiên đăng nhập</span>
                    <select
                      id="service-profile-mode"
                      value={profileMode}
                      onChange={(event) =>
                        handleProfileModeChange(event.target.value as ServiceProfileMode)
                      }
                      data-testid="select-service-profile-mode"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2
                        text-xs font-normal text-slate-900 focus:border-blue-500
                        focus:outline-none dark:border-slate-700 dark:bg-slate-950
                        dark:text-slate-100"
                    >
                      <option value="private">Phiên riêng tư</option>
                      <option value="workspace-shared">Dùng chung theo bàn làm việc</option>
                      <option value="custom-profile">Hồ sơ đặt tên riêng</option>
                    </select>
                  </label>

                  {profileMode === 'custom-profile' && (
                    <div className="space-y-1">
                      <label
                        htmlFor="service-profile-id"
                        className="block font-medium text-slate-600 dark:text-slate-300"
                      >
                        <span className="mb-1 block">Hồ sơ dùng chung</span>
                        <div className="flex gap-1.5">
                          <select
                            id="service-profile-id"
                            value={profileId}
                            onChange={(event) => setProfileId(event.target.value)}
                            data-testid="select-service-profile-id"
                            className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white
                              px-2.5 py-2 text-xs font-normal text-slate-900 focus:border-blue-500
                              focus:outline-none dark:border-slate-700 dark:bg-slate-950
                              dark:text-slate-100"
                          >
                            {profiles.length === 0 ? (
                              <option value="">Chưa có hồ sơ nào</option>
                            ) : (
                              profiles.map((profile) => (
                                <option key={profile.id} value={profile.id}>
                                  {profile.name}
                                </option>
                              ))
                            )}
                          </select>
                          <button
                            type="button"
                            onClick={() => setCreatingProfile((prev) => !prev)}
                            data-testid="btn-inline-create-profile"
                            className="shrink-0 rounded-lg border border-slate-300 px-2 py-1.5
                              text-[11px] font-medium text-blue-600 hover:bg-blue-50
                              dark:border-slate-700 dark:text-blue-400"
                          >
                            + Tạo hồ sơ
                          </button>
                        </div>
                      </label>
                    </div>
                  )}
                </div>

                {profileMode === 'custom-profile' && creatingProfile && (
                  <div className="flex items-center gap-2 rounded-lg bg-slate-50 p-2 dark:bg-slate-950">
                    <input
                      type="text"
                      value={newProfileName}
                      onChange={(event) => setNewProfileName(event.target.value)}
                      placeholder="Tên hồ sơ mới (vd: Google Công ty)..."
                      aria-label="Tên hồ sơ mới"
                      data-testid="input-inline-profile-name"
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5
                        text-xs dark:border-slate-700 dark:bg-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() => handleInlineCreateProfile()}
                      data-testid="btn-inline-save-profile"
                      className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold
                        text-white hover:bg-blue-500"
                    >
                      Tạo
                    </button>
                  </div>
                )}
              </div>

              {/* Closed-by-default "Nâng cao" Accordion */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setAdvancedExpanded((prev) => !prev)}
                  aria-expanded={advancedExpanded}
                  data-testid="btn-toggle-advanced-section"
                  className="flex w-full items-center justify-between px-3 py-2 text-left
                    font-semibold text-slate-700 hover:bg-slate-50 dark:text-slate-200
                    dark:hover:bg-slate-800/50"
                >
                  <span>Nâng cao</span>
                  {advancedExpanded ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                </button>

                {advancedExpanded && (
                  <div className="space-y-4 border-t border-slate-200 p-3 dark:border-slate-800">
                    {/* Mở link trong app */}
                    <div className="space-y-1">
                      <label
                        htmlFor="service-internal-routing"
                        className="flex cursor-pointer items-center justify-between font-medium
                          text-slate-700 dark:text-slate-200"
                      >
                        <span>Mở link trong app</span>
                        <input
                          id="service-internal-routing"
                          type="checkbox"
                          data-testid="toggle-service-internal-routing"
                          checked={allowInternalRouting}
                          onChange={(event) => setAllowInternalRouting(event.target.checked)}
                        />
                      </label>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Bật thì link tới app này (từ cuộc chat khác) mở trong pane của nó, thay vì
                        ra trình duyệt. Tắt thì link đó ra trình duyệt.
                      </p>
                    </div>

                    {/* Proxy riêng */}
                    <div
                      data-testid="service-proxy-section"
                      className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800"
                    >
                      <p className="font-medium text-slate-700 dark:text-slate-200">Proxy riêng</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Direct = mạng bình thường. Custom = chỉ app này đi qua host:cổng (do công ty
                        cấp). Không có proxy thì để Direct.
                      </p>

                      {profileMode === 'custom-profile' ? (
                        <p
                          data-testid="proxy-inherited-note"
                          className="rounded-lg bg-blue-500/10 px-3 py-2 text-[11px] text-blue-700
                            dark:text-blue-300"
                        >
                          {selectedProfile
                            ? `Cài đặt proxy đang dùng chung từ hồ sơ "${selectedProfile.name}".`
                            : 'Cài đặt proxy đang dùng chung từ hồ sơ đã chọn.'}
                        </p>
                      ) : (
                        <>
                          <div className="grid grid-cols-2 gap-2.5">
                            <label htmlFor="proxy-mode-select" className="block">
                              <span className="mb-1 block text-[11px] text-slate-500">
                                Chế độ Proxy
                              </span>
                              <select
                                id="proxy-mode-select"
                                value={proxyMode}
                                onChange={(event) => {
                                  setProxyMode(event.target.value as 'direct' | 'custom');
                                  setProxyTestResult(null);
                                }}
                                data-testid="select-proxy-mode"
                                className="w-full rounded-lg border border-slate-300 bg-white px-2.5
                                  py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                              >
                                <option value="direct">Direct (Mặc định)</option>
                                <option value="custom">Custom (Tùy chỉnh)</option>
                              </select>
                            </label>

                            {proxyMode === 'custom' && (
                              <label htmlFor="proxy-protocol-select" className="block">
                                <span className="mb-1 block text-[11px] text-slate-500">
                                  Giao thức
                                </span>
                                <select
                                  id="proxy-protocol-select"
                                  value={proxyProtocol}
                                  onChange={(event) =>
                                    setProxyProtocol(event.target.value as ProxyProtocol)
                                  }
                                  data-testid="select-proxy-protocol"
                                  className="w-full rounded-lg border border-slate-300 bg-white
                                    px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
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
                              <div className="grid grid-cols-3 gap-2">
                                <label htmlFor="proxy-host-input" className="col-span-2 block">
                                  <span className="mb-1 block text-[11px] text-slate-500">
                                    Host
                                  </span>
                                  <input
                                    id="proxy-host-input"
                                    type="text"
                                    value={proxyHost}
                                    onChange={(event) => setProxyHost(event.target.value)}
                                    placeholder="127.0.0.1"
                                    data-testid="input-proxy-host"
                                    className="w-full rounded-lg border border-slate-300 bg-white
                                      px-2.5 py-1.5 font-mono text-xs dark:border-slate-700
                                      dark:bg-slate-950"
                                  />
                                </label>
                                <label htmlFor="proxy-port-input" className="block">
                                  <span className="mb-1 block text-[11px] text-slate-500">
                                    Cổng
                                  </span>
                                  <input
                                    id="proxy-port-input"
                                    type="number"
                                    min={1}
                                    max={65535}
                                    value={proxyPort}
                                    onChange={(event) => setProxyPort(event.target.value)}
                                    data-testid="input-proxy-port"
                                    className="w-full rounded-lg border border-slate-300 bg-white
                                      px-2.5 py-1.5 font-mono text-xs dark:border-slate-700
                                      dark:bg-slate-950"
                                  />
                                </label>
                              </div>

                              <div className="grid grid-cols-2 gap-2">
                                <input
                                  type="text"
                                  value={proxyUsername}
                                  onChange={(event) => setProxyUsername(event.target.value)}
                                  placeholder="Tài khoản (tùy chọn)"
                                  aria-label="Tài khoản proxy"
                                  data-testid="input-proxy-username"
                                  className="rounded-lg border border-slate-300 bg-white px-2.5
                                    py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                                />
                                <input
                                  type="password"
                                  value={proxyPassword}
                                  onChange={(event) => setProxyPassword(event.target.value)}
                                  placeholder="Mật khẩu (tùy chọn)"
                                  aria-label="Mật khẩu proxy"
                                  data-testid="input-proxy-password"
                                  className="rounded-lg border border-slate-300 bg-white px-2.5
                                    py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                                />
                              </div>

                              <input
                                type="text"
                                value={proxyBypassList}
                                onChange={(event) => setProxyBypassList(event.target.value)}
                                placeholder="Bỏ qua cho: localhost, 127.0.0.1, *.local"
                                aria-label="Danh sách bỏ qua proxy"
                                data-testid="input-proxy-bypass"
                                className="w-full rounded-lg border border-slate-300 bg-white px-2.5
                                  py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                              />
                            </>
                          )}

                          <div className="flex flex-wrap items-center gap-2.5">
                            <button
                              type="button"
                              disabled={proxyTesting}
                              onClick={() => handleTestProxy()}
                              data-testid="btn-test-proxy"
                              className="rounded-lg border border-slate-300 px-3 py-1 font-medium
                                text-slate-700 hover:bg-slate-100 disabled:opacity-50
                                dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              {proxyTesting ? 'Đang kiểm tra...' : 'Kiểm tra kết nối'}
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
                                  ? `Kết nối thành công (${proxyTestResult.latencyMs ?? 0} ms)`
                                  : `Thất bại: ${proxyTestResult.error ?? 'Lỗi kết nối'}`}
                              </span>
                            )}
                          </div>
                        </>
                      )}
                    </div>

                    {/* CSS tùy chỉnh */}
                    <div className="space-y-1 border-t border-slate-200 pt-3 dark:border-slate-800">
                      <label
                        htmlFor="service-css-input"
                        className="block font-medium text-slate-700 dark:text-slate-200"
                      >
                        <span className="block">CSS tùy chỉnh</span>
                        <span className="mt-1 block text-[11px] font-normal text-slate-500 dark:text-slate-400">
                          Đoạn CSS đổi giao diện trang trong khung. Để trống thì trang giữ nguyên.
                        </span>
                        <textarea
                          id="service-css-input"
                          rows={3}
                          value={customCss}
                          onChange={(event) => setCustomCss(event.target.value)}
                          placeholder="/* CSS tùy chỉnh (tùy chọn) */"
                          data-testid="input-service-css"
                          className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3
                            py-2 font-mono text-[11px] font-normal text-slate-900
                            focus:border-blue-500 focus:outline-none dark:border-slate-700
                            dark:bg-slate-950 dark:text-slate-100"
                        />
                      </label>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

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
                      <span>Xác nhận xóa</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="rounded-lg border border-slate-300 px-2.5 py-2 font-medium
                        text-slate-600 hover:bg-slate-100 dark:border-slate-700
                        dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      Giữ lại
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
                    <span>Xóa</span>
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
                  <span>Đặt lại phiên</span>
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
                Hủy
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
                    <span>Lưu thay đổi</span>
                  </>
                ) : (
                  <>
                    <Plus className="h-3.5 w-3.5" />
                    <span>Thêm</span>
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
