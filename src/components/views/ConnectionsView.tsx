import React, { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Plug,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { dataService } from '../../services/dataService';
import type { ConnectionTestResult } from '../../shared/types';
import { useAppStore } from '../../store/useAppStore';
import { ConfirmDialog } from '../common/ConfirmDialog';

export const ConnectionsView: React.FC = () => {
  const {
    workspaceMode,
    connection,
    dpapiAvailable,
    isSyncing,
    lastSyncedAt,
    lastSyncError,
    lastSyncWarnings,
    switchWorkspaceMode,
    testLiveConnection,
    connectAndSyncLive,
    syncLiveWorkspace,
    disconnectLiveJira,
  } = useAppStore();

  const [siteUrl, setSiteUrl] = useState(connection?.siteUrl ?? 'https://your-company.atlassian.net');
  const [email, setEmail] = useState(connection?.email ?? '');
  const [apiToken, setApiToken] = useState('');
  const [assetsWorkspaceId, setAssetsWorkspaceId] = useState(connection?.assetsWorkspaceId ?? '');
  const [showToken, setShowToken] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);
  const [copiedError, setCopiedError] = useState(false);
  const [allowPlaintextFallback, setAllowPlaintextFallback] = useState(false);
  const [confirmDisconnectOpen, setConfirmDisconnectOpen] = useState(false);

  const handleTest = async () => {
    setTesting(true);
    const res = await testLiveConnection({
      siteUrl,
      email,
      apiToken: apiToken || undefined,
      assetsWorkspaceId: assetsWorkspaceId || undefined,
    });
    setTestResult(res);
    if (res.ok && res.assetsWorkspaceId && !assetsWorkspaceId) {
      setAssetsWorkspaceId(res.assetsWorkspaceId);
    }
    setTesting(false);
  };

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await connectAndSyncLive({
      siteUrl,
      email,
      apiToken: apiToken || undefined,
      assetsWorkspaceId: assetsWorkspaceId || undefined,
      allowPlaintextFallback,
    });
    setTestResult(res);
    if (res.ok) setApiToken('');
  };

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto max-w-4xl space-y-6">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-txt-primary">
            Jira Cloud Connections & Workspace Mode
          </h1>
          <p className="mt-0.5 text-xs text-txt-secondary">
            Connect directly to Atlassian Jira Cloud REST v3, Agile 1.0, JSM & Cloud Assets API
          </p>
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
                <Plug className="h-4 w-4 text-emerald-400" />
                Live Jira Cloud Workspace
              </span>
              {workspaceMode === 'live' && (
                <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                  Live Connected
                </span>
              )}
            </div>
            <p className="mt-1.5 text-xs text-txt-secondary leading-relaxed">
              {connection?.siteUrl
                ? `Configured for ${connection.siteUrl} (${connection.email}).`
                : 'Connect your atlassian.net site below using an Email + API Token.'}
            </p>
          </button>
        </div>

        {/* Jira Cloud Credentials Form */}
        <form
          onSubmit={(e) => void handleConnect(e)}
          className="rounded-2xl border border-subtle bg-surface p-6 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle pb-4">
            <div className="flex items-center gap-2.5">
              <KeyRound className="h-5 w-5 text-accent" />
              <div>
                <h2 className="text-sm font-semibold text-txt-primary">
                  Jira Cloud Authentication (Basic Auth + API Token)
                </h2>
                <p className="text-[11px] text-txt-muted">
                  Credentials are encrypted at rest via{' '}
                  {dpapiAvailable ? 'Windows DPAPI (Electron safeStorage)' : 'Main Process storage'}{' '}
                  and never exposed to the UI.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() =>
                void dataService.openExternal('https://id.atlassian.com/manage-profile/security/api-tokens')
              }
              className="inline-flex items-center gap-1 rounded-lg border border-subtle bg-elevated px-2.5 py-1.5 text-xs font-medium text-accent hover:bg-hover"
            >
              Generate Atlassian API Token
              <ExternalLink className="h-3 w-3" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-[11px] font-medium text-txt-muted mb-1">
                Jira Cloud Site URL <span className="text-rose-400">*</span>
              </label>
              <input
                required
                value={siteUrl}
                onChange={(e) => setSiteUrl(e.target.value)}
                placeholder="https://your-company.atlassian.net"
                className="w-full rounded-xl border border-subtle bg-canvas px-3 py-2 text-xs text-txt-primary focus:border-accent focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-txt-muted mb-1">
                Atlassian Account Email <span className="text-rose-400">*</span>
              </label>
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                className="w-full rounded-xl border border-subtle bg-canvas px-3 py-2 text-xs text-txt-primary focus:border-accent focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-txt-muted mb-1">
                API Token{' '}
                {connection?.hasStoredToken && (
                  <span className="text-emerald-400">(Saved securely — leave blank to keep)</span>
                )}
              </label>
              <div className="relative">
                <input
                  type={showToken ? 'text' : 'password'}
                  value={apiToken}
                  onChange={(e) => setApiToken(e.target.value)}
                  placeholder={connection?.hasStoredToken ? '••••••••••••••••••••' : 'ATATT3xFfGF0...'}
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

            <div>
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
          </div>

          {!dpapiAvailable && (
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200 space-y-2">
              <div className="flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
                <div>
                  <p className="font-semibold text-amber-100">
                    OS credential encryption is unavailable
                  </p>
                  <p className="text-[11px] text-amber-200/80 mt-0.5">
                    SafeStorage encryption is not available on this host. Saving an API token
                    requires explicit opt-in to store it in local app configuration without OS
                    encryption.
                  </p>
                </div>
              </div>
              <label className="flex items-center gap-2 cursor-pointer text-[11px] text-amber-100">
                <input
                  type="checkbox"
                  checked={allowPlaintextFallback}
                  onChange={(e) => setAllowPlaintextFallback(e.target.checked)}
                  className="h-3.5 w-3.5 rounded accent-amber-400"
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
                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
                  : 'border-rose-500/35 bg-rose-500/10 text-rose-200'
              }`}
            >
              {testResult.ok ? (
                <div className="space-y-1">
                  <div className="flex items-center gap-2 font-semibold text-emerald-300">
                    <CheckCircle2 className="h-4 w-4" />
                    Authenticated as {testResult.user?.displayName} ({testResult.user?.emailAddress})
                  </div>
                  <div className="text-[11px] text-emerald-200/90">
                    Discovered: {testResult.projectCount} projects · {testResult.boardCount} boards ·{' '}
                    {testResult.serviceDeskCount} service desks · {testResult.assetSchemaCount} asset
                    schemas
                    {testResult.assetsWorkspaceId && ` (Workspace: ${testResult.assetsWorkspaceId})`}
                  </div>
                  {testResult.warnings && testResult.warnings.length > 0 && (
                    <div className="text-[11px] text-amber-300 pt-1">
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
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-rose-200 space-y-2">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2 font-semibold text-rose-300">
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
                  className="inline-flex items-center gap-1 rounded-md border border-rose-500/35 bg-rose-500/15 px-2 py-0.5 text-[11px] font-medium text-rose-200 hover:bg-rose-500/25"
                >
                  {copiedError ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                  {copiedError ? 'Copied' : 'Copy Error'}
                </button>
              </div>
              <div className="font-mono text-[11px] leading-relaxed break-all text-rose-100">
                {lastSyncError}
              </div>
            </div>
          )}

          {lastSyncWarnings.length > 0 && (
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs text-amber-200 space-y-1">
              <div className="flex items-center gap-2 font-semibold text-amber-300">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                Partial Sync Warnings ({lastSyncWarnings.length})
              </div>
              <ul className="list-disc pl-5 space-y-0.5 text-[11px] text-amber-200/90">
                {lastSyncWarnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-subtle pt-4">
            <div className="flex items-center gap-2 text-[11px] text-txt-muted">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              <span>
                {lastSyncedAt
                  ? `Last synced ${new Date(lastSyncedAt).toLocaleTimeString()}`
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
                disabled={testing || !siteUrl || !email}
                className="rounded-xl border border-strong bg-elevated px-4 py-2 text-xs font-semibold text-txt-primary hover:bg-hover disabled:opacity-40"
              >
                {testing ? 'Testing...' : 'Test Connection'}
              </button>

              <button
                type="submit"
                disabled={
                  isSyncing ||
                  !siteUrl ||
                  !email ||
                  (!dpapiAvailable && Boolean(apiToken.trim()) && !allowPlaintextFallback)
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-40"
              >
                <Plug className="h-3.5 w-3.5" />
                {isSyncing ? 'Connecting...' : 'Save & Sync Live'}
              </button>
            </div>
          </div>
        </form>
      </div>

      <ConfirmDialog
        open={confirmDisconnectOpen}
        tone="danger"
        title="Disconnect Live Jira Cloud?"
        description="This will remove the saved API token from local secure storage and switch back to the Built-in Demo Workspace."
        confirmLabel="Disconnect & Wipe Token"
        onCancel={() => setConfirmDisconnectOpen(false)}
        onConfirm={() => {
          setConfirmDisconnectOpen(false);
          void disconnectLiveJira();
        }}
      />
    </div>
  );
};
