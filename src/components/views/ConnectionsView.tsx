import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Plug,
  Plus,
  RefreshCw,
  Server,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { dataService } from '../../services/dataService';
import type {
  ConnectionProfile,
  ConnectionTestResult,
  JiraAuthType,
  ProxyConfig,
} from '../../shared/types';
import { useAppStore } from '../../store/useAppStore';
import { getOsLabels } from '../../utils/platform';
import { ConfirmDialog } from '../common/ConfirmDialog';

export const ConnectionsView: React.FC = () => {
  const osLabels = getOsLabels();
  const {
    workspaceMode,
    connection,
    profiles,
    activeProfileId,
    preferences,
    dpapiAvailable,
    isSyncing,
    lastSyncedAt,
    lastSyncError,
    lastSyncWarnings,
    switchWorkspaceMode,
    testLiveConnection,
    saveConnectionProfile,
    switchConnectionProfile,
    deleteConnectionProfile,
    syncLiveWorkspace,
    disconnectLiveJira,
    updatePreferences,
    pushToast,
  } = useAppStore();

  const initialProfile =
    profiles.find((p) => p.id === activeProfileId) ?? profiles[0] ?? null;

  const [editingProfileId, setEditingProfileId] = useState<string | undefined>(
    initialProfile?.id ?? connection?.profileId
  );
  const [profileName, setProfileName] = useState(
    initialProfile?.name ?? connection?.profileName ?? ''
  );
  const [authType, setAuthType] = useState<JiraAuthType>(
    initialProfile?.authType ?? connection?.authType ?? 'cloud-basic'
  );
  const [siteUrl, setSiteUrl] = useState(
    initialProfile?.siteUrl ?? connection?.siteUrl ?? 'https://your-company.atlassian.net'
  );
  const [email, setEmail] = useState(
    initialProfile?.email ?? connection?.email ?? ''
  );
  const [apiToken, setApiToken] = useState('');
  const [assetsWorkspaceId, setAssetsWorkspaceId] = useState(
    initialProfile?.assetsWorkspaceId ?? connection?.assetsWorkspaceId ?? ''
  );
  const [showToken, setShowToken] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);
  const [copiedError, setCopiedError] = useState(false);
  const [allowPlaintextFallback, setAllowPlaintextFallback] = useState(false);
  const [confirmDisconnectOpen, setConfirmDisconnectOpen] = useState(false);
  const [pendingDeleteProfile, setPendingDeleteProfile] =
    useState<ConnectionProfile | null>(null);

  const [proxyMode, setProxyMode] = useState<ProxyConfig['mode']>(
    preferences.proxy?.mode ?? 'system'
  );
  const [proxyUrl, setProxyUrl] = useState(preferences.proxy?.url ?? '');

  useEffect(() => {
    setProxyMode(preferences.proxy?.mode ?? 'system');
    setProxyUrl(preferences.proxy?.url ?? '');
  }, [preferences.proxy?.mode, preferences.proxy?.url]);

  const editedProfile = editingProfileId
    ? profiles.find((p) => p.id === editingProfileId)
    : undefined;
  const hasStoredTokenForEdited = Boolean(
    editedProfile?.hasStoredToken ??
      (!editingProfileId && connection?.hasStoredToken)
  );
  const isDataCenter = authType === 'datacenter-pat';
  const missingRequiredCreds =
    !siteUrl.trim() || (!isDataCenter && !email.trim());

  const loadProfileIntoForm = (prof: ConnectionProfile) => {
    setEditingProfileId(prof.id);
    setProfileName(prof.name);
    setAuthType(prof.authType);
    setSiteUrl(prof.siteUrl);
    setEmail(prof.email);
    setApiToken('');
    setAssetsWorkspaceId(prof.assetsWorkspaceId ?? '');
    setTestResult(null);
  };

  const startNewProfile = (defaultType: JiraAuthType = 'cloud-basic') => {
    setEditingProfileId(undefined);
    setProfileName('');
    setAuthType(defaultType);
    setSiteUrl(
      defaultType === 'datacenter-pat'
        ? 'https://jira.company.internal'
        : 'https://your-company.atlassian.net'
    );
    setEmail('');
    setApiToken('');
    setAssetsWorkspaceId('');
    setTestResult(null);
  };

  const handleTest = async () => {
    setTesting(true);
    const res = await testLiveConnection({
      siteUrl,
      email,
      apiToken: apiToken || undefined,
      assetsWorkspaceId: isDataCenter ? undefined : assetsWorkspaceId || undefined,
      authType,
      profileId: editingProfileId,
    });
    setTestResult(res);
    if (res.ok && !isDataCenter && res.assetsWorkspaceId && !assetsWorkspaceId) {
      setAssetsWorkspaceId(res.assetsWorkspaceId);
    }
    setTesting(false);
  };

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    let derivedName = profileName.trim();
    if (!derivedName) {
      try {
        derivedName = new URL(
          siteUrl.startsWith('http') ? siteUrl : `https://${siteUrl}`
        ).hostname;
      } catch {
        derivedName = siteUrl.trim() || 'Jira Workspace';
      }
    }
    const res = await saveConnectionProfile({
      id: editingProfileId,
      name: derivedName,
      authType,
      siteUrl,
      email,
      apiToken: apiToken || undefined,
      assetsWorkspaceId: isDataCenter ? undefined : assetsWorkspaceId || undefined,
      allowPlaintextFallback,
      makeActive: true,
    });
    setTestResult(res);
    if (res.ok) {
      setApiToken('');
      const latestActiveId = useAppStore.getState().activeProfileId;
      if (latestActiveId) {
        setEditingProfileId(latestActiveId);
        setProfileName(derivedName);
      }
    }
  };

  const handleApplyProxy = (e: React.FormEvent) => {
    e.preventDefault();
    if (proxyMode === 'custom' && !proxyUrl.trim()) {
      pushToast({
        type: 'warning',
        title: 'Proxy URL required',
        description: 'Enter an HTTP/HTTPS proxy URL such as http://proxy.corp.local:8080.',
      });
      return;
    }
    updatePreferences({
      proxy: {
        mode: proxyMode,
        url: proxyMode === 'custom' ? proxyUrl.trim() : undefined,
      },
    });
    pushToast({
      type: 'success',
      title: 'Network proxy updated',
      description:
        proxyMode === 'custom'
          ? `Routing traffic through ${proxyUrl.trim()}`
          : proxyMode === 'direct'
            ? 'Direct connection enabled (bypassing system proxy)'
            : 'Using OS / system proxy settings',
    });
  };

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-txt-primary">
              Jira Connections & Network Profiles
            </h1>
            <p className="mt-0.5 text-xs text-txt-secondary">
              Connect Jira Cloud (REST v3 + Basic API Token) or Jira Data Center / Server (REST v2 + PAT)
            </p>
          </div>
          <button
            type="button"
            onClick={() => startNewProfile(authType)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-subtle bg-surface px-3 py-1.5 text-xs font-medium text-txt-primary hover:bg-hover"
          >
            <Plus className="h-3.5 w-3.5 text-accent" />
            Add Profile
          </button>
        </div>

        {/* Workspace Mode Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <button
            type="button"
            onClick={() => void switchWorkspaceMode('demo')}
            className={`rounded-2xl border p-4 text-left transition-all ${
              workspaceMode === 'demo'
                ? 'border-accent bg-accent-subtle/40'
                : 'border-subtle bg-surface hover:border-strong'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-sm font-semibold text-txt-primary">
                <Sparkles className="h-4 w-4 text-accent" />
                Built-in Demo Workspace
              </span>
              {workspaceMode === 'demo' && (
                <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-semibold text-white">
                  Active
                </span>
              )}
            </div>
            <p className="mt-1.5 text-xs text-txt-secondary leading-relaxed">
              Interactive NovaCorp Enterprise dataset with Software boards, JSM SLA queues, pending
              CAB approvals & a 24-node CMDB topology graph. Changes persist locally.
            </p>
          </button>

          <button
            type="button"
            onClick={() => void switchWorkspaceMode('live')}
            className={`rounded-2xl border p-4 text-left transition-all ${
              workspaceMode === 'live'
                ? 'border-emerald-500/50 bg-emerald-500/10'
                : 'border-subtle bg-surface hover:border-strong'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-sm font-semibold text-txt-primary">
                <Plug className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                Live Jira Workspace
              </span>
              {workspaceMode === 'live' && (
                <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                  Live Connected
                </span>
              )}
            </div>
            <p className="mt-1.5 text-xs text-txt-secondary leading-relaxed">
              {connection?.siteUrl
                ? `${connection.profileName || connection.siteUrl} (${
                    connection.authType === 'datacenter-pat' ? 'Data Center PAT' : 'Cloud Basic'
                  })`
                : 'Save a Cloud or Data Center connection profile below to sync live Jira issues.'}
            </p>
          </button>
        </div>

        {/* Saved Profiles List */}
        {profiles.length > 0 && (
          <div className="rounded-2xl border border-subtle bg-surface p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-txt-primary">
                  Saved Connection Profiles ({profiles.length})
                </h2>
                <p className="text-[11px] text-txt-muted">
                  Switch between multiple Jira Cloud organizations and on-prem Data Center instances
                </p>
              </div>
            </div>

            <div className="divide-y divide-subtle rounded-xl border border-subtle bg-canvas/50">
              {profiles.map((prof) => {
                const isActive = prof.id === activeProfileId;
                const isLiveCurrent = isActive && workspaceMode === 'live';
                const dc = prof.authType === 'datacenter-pat';
                return (
                  <div
                    key={prof.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        {dc ? (
                          <Server className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400 shrink-0" />
                        ) : (
                          <Cloud className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                        )}
                        <span className="text-xs font-semibold text-txt-primary truncate">
                          {prof.name}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                            dc
                              ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300'
                              : 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                          }`}
                        >
                          {dc ? 'Data Center PAT' : 'Jira Cloud'}
                        </span>
                        {isLiveCurrent && (
                          <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                            Active Live
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[11px] text-txt-muted truncate">
                        {prof.siteUrl}
                        {prof.email ? ` · ${prof.email}` : ''}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {!isLiveCurrent && (
                        <button
                          type="button"
                          onClick={() => void switchConnectionProfile(prof.id)}
                          className="rounded-lg border border-subtle bg-surface px-2.5 py-1 text-xs font-medium text-accent hover:bg-hover"
                        >
                          Switch & Sync
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => loadProfileIntoForm(prof)}
                        title="Edit profile"
                        className="rounded-lg border border-subtle bg-surface p-1.5 text-txt-secondary hover:bg-hover hover:text-txt-primary"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDeleteProfile(prof)}
                        title="Delete profile"
                        className="rounded-lg border border-subtle bg-surface p-1.5 text-txt-secondary hover:bg-rose-500/15 hover:text-rose-600 dark:hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Jira Credentials Form */}
        <form
          onSubmit={(e) => void handleConnect(e)}
          className="rounded-2xl border border-subtle bg-surface p-6 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle pb-4">
            <div className="flex items-center gap-2.5">
              <KeyRound className="h-5 w-5 text-accent" />
              <div>
                <h2 className="text-sm font-semibold text-txt-primary">
                  {editingProfileId
                    ? `Edit Profile: ${profileName || siteUrl}`
                    : 'New Jira Connection Profile'}
                </h2>
                <p className="text-[11px] text-txt-muted">
                  Credentials are encrypted per profile via{' '}
                  {dpapiAvailable ? osLabels.credentialStore : 'Main Process storage'}{' '}
                  and never exposed to the renderer UI.
                </p>
              </div>
            </div>

            {!isDataCenter && (
              <button
                type="button"
                onClick={() =>
                  void dataService.openExternal(
                    'https://id.atlassian.com/manage-profile/security/api-tokens'
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg border border-subtle bg-elevated px-2.5 py-1.5 text-xs font-medium text-accent hover:bg-hover"
              >
                Generate Atlassian API Token
                <ExternalLink className="h-3 w-3" />
              </button>
            )}
          </div>

          {/* Auth Type Selector */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setAuthType('cloud-basic')}
              className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition-all ${
                !isDataCenter
                  ? 'border-accent bg-accent-subtle/35'
                  : 'border-subtle bg-canvas/50 hover:border-strong'
              }`}
            >
              <Cloud className="h-4 w-4 text-sky-600 dark:text-sky-400 mt-0.5 shrink-0" />
              <div>
                <div className="text-xs font-semibold text-txt-primary">
                  Jira Cloud (Email + API Token)
                </div>
                <div className="text-[11px] text-txt-muted">
                  Atlassian.net SaaS · REST API v3, Agile, JSM & Cloud Assets
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setAuthType('datacenter-pat')}
              className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition-all ${
                isDataCenter
                  ? 'border-accent bg-accent-subtle/35'
                  : 'border-subtle bg-canvas/50 hover:border-strong'
              }`}
            >
              <Server className="h-4 w-4 text-violet-600 dark:text-violet-400 mt-0.5 shrink-0" />
              <div>
                <div className="text-xs font-semibold text-txt-primary">
                  Jira Data Center / Server (PAT)
                </div>
                <div className="text-[11px] text-txt-muted">
                  Self-hosted / Internal URL · REST API v2 & Bearer Token auth
                </div>
              </div>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-[11px] font-medium text-txt-muted mb-1">
                Profile Name
              </label>
              <input
                value={profileName}
                onChange={(e) => setProfileName(e.target.value)}
                placeholder={isDataCenter ? 'Internal Engineering DC' : 'Production Jira Cloud'}
                className="w-full rounded-xl border border-subtle bg-canvas px-3 py-2 text-xs text-txt-primary focus:border-accent focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-txt-muted mb-1">
                {isDataCenter ? 'Jira Server / Data Center URL' : 'Jira Cloud Site URL'}{' '}
                <span className="text-rose-500 dark:text-rose-400">*</span>
              </label>
              <input
                required
                value={siteUrl}
                onChange={(e) => setSiteUrl(e.target.value)}
                placeholder={
                  isDataCenter
                    ? 'https://jira.company.internal/jira'
                    : 'https://your-company.atlassian.net'
                }
                className="w-full rounded-xl border border-subtle bg-canvas px-3 py-2 text-xs text-txt-primary focus:border-accent focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-txt-muted mb-1">
                {isDataCenter
                  ? 'Username / Email (Optional label)'
                  : 'Atlassian Account Email'}{' '}
                {!isDataCenter && <span className="text-rose-500 dark:text-rose-400">*</span>}
              </label>
              <input
                required={!isDataCenter}
                type={isDataCenter ? 'text' : 'email'}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={isDataCenter ? 'jdoe (optional)' : 'you@company.com'}
                className="w-full rounded-xl border border-subtle bg-canvas px-3 py-2 text-xs text-txt-primary focus:border-accent focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-txt-muted mb-1">
                {isDataCenter ? 'Personal Access Token (PAT)' : 'API Token'}{' '}
                {hasStoredTokenForEdited && (
                  <span className="text-emerald-600 dark:text-emerald-400">
                    (Saved securely — leave blank to keep)
                  </span>
                )}
              </label>
              <div className="relative">
                <input
                  type={showToken ? 'text' : 'password'}
                  value={apiToken}
                  onChange={(e) => setApiToken(e.target.value)}
                  placeholder={
                    hasStoredTokenForEdited
                      ? '••••••••••••••••••••'
                      : isDataCenter
                        ? 'Jira Data Center PAT'
                        : 'ATATT3xFfGF0...'
                  }
                  className="w-full rounded-xl border border-subtle bg-canvas pl-3 pr-9 py-2 font-mono text-xs text-txt-primary focus:border-accent focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowToken((s) => !s)}
                  className="absolute right-2.5 top-2 text-txt-muted hover:text-txt-primary"
                >
                  {showToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {!isDataCenter && (
              <div className="md:col-span-2">
                <label className="block text-[11px] font-medium text-txt-muted mb-1">
                  JSM Assets Workspace ID (Auto-discovered if blank)
                </label>
                <input
                  value={assetsWorkspaceId}
                  onChange={(e) => setAssetsWorkspaceId(e.target.value)}
                  placeholder="Auto-discovered on Test Connection"
                  className="w-full rounded-xl border border-subtle bg-canvas px-3 py-2 font-mono text-xs text-txt-primary focus:border-accent focus:outline-none"
                />
              </div>
            )}
          </div>

          {!dpapiAvailable && (
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200 space-y-2">
              <div className="flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
                <div>
                  <p className="font-semibold text-amber-900 dark:text-amber-100">
                    OS credential encryption is unavailable
                  </p>
                  <p className="text-[11px] text-amber-800/85 dark:text-amber-200/80 mt-0.5">
                    SafeStorage encryption is not available on this host. Saving a token requires
                    explicit opt-in to store it in local app configuration without OS encryption.
                  </p>
                </div>
              </div>
              <label className="flex items-center gap-2 cursor-pointer text-[11px] text-amber-900 dark:text-amber-100">
                <input
                  type="checkbox"
                  checked={allowPlaintextFallback}
                  onChange={(e) => setAllowPlaintextFallback(e.target.checked)}
                  className="h-3.5 w-3.5 rounded accent-amber-500"
                />
                <span>
                  I understand and want to store the API token locally without OS encryption
                  (plaintext fallback)
                </span>
              </label>
            </div>
          )}

          {testResult && (
            <div
              className={`rounded-xl border p-3.5 text-xs ${
                testResult.ok
                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                  : 'border-rose-500/35 bg-rose-500/10 text-rose-800 dark:text-rose-200'
              }`}
            >
              {testResult.ok ? (
                <div className="space-y-1">
                  <div className="flex items-center gap-2 font-semibold text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="h-4 w-4" />
                    Authenticated as {testResult.user?.displayName}
                    {testResult.user?.emailAddress ? ` (${testResult.user.emailAddress})` : ''}
                  </div>
                  <div className="text-[11px]">
                    Discovered: {testResult.projectCount} projects · {testResult.boardCount} boards ·{' '}
                    {testResult.serviceDeskCount} service desks · {testResult.assetSchemaCount} asset
                    schemas
                    {testResult.assetsWorkspaceId && ` (Workspace: ${testResult.assetsWorkspaceId})`}
                  </div>
                  {testResult.warnings && testResult.warnings.length > 0 && (
                    <div className="text-[11px] text-amber-700 dark:text-amber-300 pt-1">
                      Notes: {testResult.warnings.join(' | ')}
                    </div>
                  )}
                </div>
              ) : (
                <div>{testResult.error}</div>
              )}
            </div>
          )}

          {lastSyncError && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-rose-800 dark:text-rose-200 space-y-2">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2 font-semibold text-rose-700 dark:text-rose-300">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  Live Workspace Sync Error
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(lastSyncError);
                    setCopiedError(true);
                    setTimeout(() => setCopiedError(false), 1500);
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-rose-500/35 bg-rose-500/15 px-2 py-0.5 text-[11px] font-medium text-rose-700 dark:text-rose-200 hover:bg-rose-500/25"
                >
                  {copiedError ? (
                    <Check className="h-3 w-3 text-emerald-500" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  {copiedError ? 'Copied' : 'Copy Error'}
                </button>
              </div>
              <div className="font-mono text-[11px] leading-relaxed break-all">
                {lastSyncError}
              </div>
            </div>
          )}

          {lastSyncWarnings.length > 0 && (
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs text-amber-800 dark:text-amber-200 space-y-1">
              <div className="flex items-center gap-2 font-semibold text-amber-700 dark:text-amber-300">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                Partial Sync Warnings ({lastSyncWarnings.length})
              </div>
              <ul className="list-disc pl-5 space-y-0.5 text-[11px]">
                {lastSyncWarnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-subtle pt-4">
            <div className="flex items-center gap-2 text-[11px] text-txt-muted">
              <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <span>
                {lastSyncedAt
                  ? `Last synced ${new Date(lastSyncedAt).toLocaleTimeString()}`
                  : isDataCenter
                    ? 'HTTPS/HTTP · Direct Jira Data Center REST v2'
                    : 'Standard HTTPS · Direct Atlassian REST v3'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {connection?.hasStoredToken && (
                <>
                  <button
                    type="button"
                    onClick={() => void syncLiveWorkspace()}
                    disabled={isSyncing}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-subtle bg-elevated px-3 py-2 text-xs font-medium text-txt-primary hover:bg-hover"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                    Sync Now
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDisconnectOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-500/20"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Disconnect
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => void handleTest()}
                disabled={testing || missingRequiredCreds}
                className="rounded-xl border border-strong bg-elevated px-4 py-2 text-xs font-semibold text-txt-primary hover:bg-hover disabled:opacity-40"
              >
                {testing ? 'Testing...' : 'Test Connection'}
              </button>

              <button
                type="submit"
                disabled={
                  isSyncing ||
                  missingRequiredCreds ||
                  (!dpapiAvailable && Boolean(apiToken.trim()) && !allowPlaintextFallback)
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-40"
              >
                <Plug className="h-3.5 w-3.5" />
                {isSyncing ? 'Connecting...' : 'Save & Activate Live'}
              </button>
            </div>
          </div>
        </form>

        {/* Network & HTTP Proxy Card */}
        <form
          onSubmit={handleApplyProxy}
          className="rounded-2xl border border-subtle bg-surface p-5 space-y-4"
        >
          <div className="flex items-start gap-2.5">
            <Globe className="h-4 w-4 text-accent mt-0.5 shrink-0" />
            <div>
              <h2 className="text-sm font-semibold text-txt-primary">Network & HTTP Proxy</h2>
              <p className="text-[11px] text-txt-muted">
                Applies immediately to all Jira Cloud & Data Center API traffic via Electron network
                session
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {(
              [
                ['system', 'System Default', osLabels.systemProxyDesc],
                ['direct', 'Direct Connection', 'Bypass system proxy servers'],
                ['custom', 'Custom HTTP/HTTPS Proxy', 'Specify explicit corporate proxy host:port'],
              ] as Array<[ProxyConfig['mode'], string, string]>
            ).map(([modeVal, title, desc]) => {
              const active = proxyMode === modeVal;
              return (
                <button
                  key={modeVal}
                  type="button"
                  onClick={() => setProxyMode(modeVal)}
                  className={`rounded-xl border p-3 text-left transition-all ${
                    active
                      ? 'border-accent bg-accent-subtle/40'
                      : 'border-subtle bg-canvas/50 hover:border-strong'
                  }`}
                >
                  <div className="text-xs font-semibold text-txt-primary">{title}</div>
                  <div className="mt-0.5 text-[11px] text-txt-muted">{desc}</div>
                </button>
              );
            })}
          </div>

          {proxyMode === 'custom' && (
            <div>
              <label className="block text-[11px] font-medium text-txt-muted mb-1">
                Proxy URL <span className="text-rose-500 dark:text-rose-400">*</span>
              </label>
              <input
                value={proxyUrl}
                onChange={(e) => setProxyUrl(e.target.value)}
                placeholder="http://proxy.corp.local:8080"
                className="w-full max-w-md rounded-xl border border-subtle bg-canvas px-3 py-2 font-mono text-xs text-txt-primary focus:border-accent focus:outline-none"
              />
            </div>
          )}

          <div className="flex justify-end border-t border-subtle pt-3">
            <button
              type="submit"
              className="rounded-xl border border-strong bg-elevated px-4 py-1.5 text-xs font-semibold text-txt-primary hover:bg-hover"
            >
              Apply Proxy Settings
            </button>
          </div>
        </form>
      </div>

      <ConfirmDialog
        open={confirmDisconnectOpen}
        tone="danger"
        title="Disconnect Active Live Jira Profile?"
        description="This will delete the saved token for the active profile and switch back to the Built-in Demo Workspace."
        confirmLabel="Disconnect & Wipe Token"
        onCancel={() => setConfirmDisconnectOpen(false)}
        onConfirm={() => {
          setConfirmDisconnectOpen(false);
          void disconnectLiveJira();
        }}
      />

      <ConfirmDialog
        open={pendingDeleteProfile !== null}
        tone="danger"
        title="Delete connection profile?"
        description={
          pendingDeleteProfile
            ? `"${pendingDeleteProfile.name}" (${pendingDeleteProfile.siteUrl}) and its stored token will be permanently removed.`
            : ''
        }
        confirmLabel="Delete Profile"
        onCancel={() => setPendingDeleteProfile(null)}
        onConfirm={() => {
          if (pendingDeleteProfile) {
            void deleteConnectionProfile(pendingDeleteProfile.id);
            if (editingProfileId === pendingDeleteProfile.id) {
              startNewProfile();
            }
            setPendingDeleteProfile(null);
          }
        }}
      />
    </div>
  );
};
