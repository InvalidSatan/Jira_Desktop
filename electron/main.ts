import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  net,
  Notification,
  safeStorage,
  screen,
  session,
  shell,
  Tray,
  type IpcMainInvokeEvent,
  type MenuItemConstructorOptions,
  type ProxyConfig as ElectronProxyConfig,
  type Session,
} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { JiraCloudClient } from './jiraCloudClient';
import {
  buildBrowserWindowOptions,
  buildMacApplicationMenuSpec,
  computePersistedWindowBounds,
  resolveTrayIconCandidates,
  shouldQuitOnWindowAllClosed,
  type MacMenuSpecItem,
  type TrayIconCandidate,
} from './platformHelpers';
import {
  canReuseStoredProfileToken,
  isAllowedMainNavigationUrl,
  isAllowedSubframeNavigationUrl,
  isSafeExternalHttpUrl,
  isTrustedIpcSender,
  sanitizeProxyUrl,
  validateJiraSiteUrl,
} from './securityHelpers';
import { AppUpdaterManager } from './updaterManager';
import { DEFAULT_LIVE_WATCH, normalizeLiveWatch } from '../src/shared/liveWatchConfig';
import type {
  ActiveTimer,
  AdfDocument,
  AppConfigSnapshot,
  AppPreferences,
  AppUpdateState,
  AssetReferenceSearchRequest,
  AttachmentUploadInput,
  ConnectionProfile,
  CreateAssetInput,
  CreateIssueInput,
  DesktopNotificationPayload,
  ImportedDashboard,
  Issue,
  JiraAuthType,
  JiraConnectionConfig,
  JiraDashboardSummary,
  LiveWatchPollRequest,
  NavView,
  ProxyConfig,
  SavedAssetSearch,
  SavedFilter,
  UserRef,
  WindowBoundsState,
  WorkspaceMode,
  WorkspaceTab,
} from '../src/shared/types';

interface StoredConfigFile {
  preferences: AppPreferences;
  connection: JiraConnectionConfig | null;
  profiles?: ConnectionProfile[];
  activeProfileId?: string;
  workspaceMode: WorkspaceMode;
  savedAssetSearches?: SavedAssetSearch[];
  savedFilters?: SavedFilter[];
  activeTimer?: ActiveTimer | null;
  windowBounds?: WindowBoundsState;
  savedTabs?: WorkspaceTab[];
  savedActiveTabId?: string;
  savedActiveView?: NavView;
}

interface StoredSecretEntry {
  encryptedBase64?: string;
  plainFallback?: string;
}

interface StoredSecretFile {
  encryptedBase64?: string;
  plainFallback?: string;
  tokensByProfile?: Record<string, StoredSecretEntry>;
}

const DEFAULT_PREFERENCES: AppPreferences = {
  theme: 'dark',
  accent: 'cobalt',
  density: 'comfortable',
  autoRefreshMinutes: 5,
  sidebarCollapsed: false,
  minimizeToTray: false,
  restoreTabsOnLaunch: true,
  checkUpdatesOnLaunch: true,
  proxy: { mode: 'system' },
  liveWatch: { ...DEFAULT_LIVE_WATCH },
};

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let updaterManager: AppUpdaterManager | null = null;
let cachedConfig: StoredConfigFile | null = null;
let cachedDashboards: ImportedDashboard[] | null = null;
let cachedLiveClient: {
  fingerprint: string;
  client: JiraCloudClient;
  connection: JiraConnectionConfig;
} | null = null;

let jiraApiSession: Session | null = null;

function getJiraApiSession(): Session {
  if (jiraApiSession) return jiraApiSession;

  const ses = session.fromPartition('jira-api-client');
  const apiUserAgent = `JIRA-Desktop/${app.getVersion() || '1.0.0'}`;
  ses.setUserAgent(apiUserAgent);

  ses.webRequest.onBeforeSendHeaders((details, callback) => {
    const cleaned: Record<string, string> = {};
    let hasAtlassianToken = false;
    for (const [k, v] of Object.entries(details.requestHeaders ?? {})) {
      const lower = k.toLowerCase();
      if (
        lower === 'cookie' ||
        lower === 'origin' ||
        lower === 'referer' ||
        lower === 'user-agent' ||
        lower.startsWith('sec-fetch-') ||
        lower.startsWith('sec-ch-ua')
      ) {
        continue;
      }
      if (lower === 'x-atlassian-token') {
        hasAtlassianToken = true;
      }
      cleaned[k] = v;
    }
    const method = (details.method || 'GET').toUpperCase();
    const isMutating = method !== 'GET' && method !== 'HEAD';
    cleaned['User-Agent'] = apiUserAgent;
    if (isMutating && !hasAtlassianToken) {
      cleaned['X-Atlassian-Token'] = 'no-check';
    }
    callback({ cancel: false, requestHeaders: cleaned });
  });

  ses.webRequest.onHeadersReceived((details, callback) => {
    if (!details.responseHeaders) {
      callback({ cancel: false });
      return;
    }
    const nextHeaders: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(details.responseHeaders)) {
      if (k.toLowerCase() === 'set-cookie') continue;
      nextHeaders[k] = v;
    }
    callback({ cancel: false, responseHeaders: nextHeaders });
  });

  jiraApiSession = ses;
  return ses;
}

function buildManualResponseHeaders(
  rawHeaders: Record<string, string | string[]> | undefined,
  redirectUrl?: string
): Headers {
  const headers = new Headers();
  for (const [key, val] of Object.entries(rawHeaders ?? {})) {
    if (!key || key.startsWith(':') || key.toLowerCase() === 'set-cookie') {
      continue;
    }
    if (Array.isArray(val)) {
      for (const item of val) {
        try {
          headers.append(key, String(item));
        } catch {
          // ignore malformed header entries
        }
      }
    } else if (val !== undefined) {
      try {
        headers.append(key, String(val));
      } catch {
        // ignore malformed header entries
      }
    }
  }
  if (redirectUrl) {
    headers.set('location', redirectUrl);
  }
  return headers;
}

function resolveFetchUrl(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

function fetchWithManualRedirect(url: string, init: RequestInit = {}): Promise<Response> {
  return new Promise<Response>((resolve, reject) => {
    if (init.signal?.aborted) {
      reject(new Error('Request aborted'));
      return;
    }

    const req = net.request({
      url,
      method: (init.method ?? 'GET').toUpperCase(),
      session: getJiraApiSession(),
      credentials: 'omit',
      redirect: 'manual',
    });

    new Headers(init.headers ?? {}).forEach((value, key) => {
      req.setHeader(key, value);
    });

    let settled = false;
    const cleanup = () => {
      if (init.signal) {
        init.signal.removeEventListener('abort', onAbort);
      }
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      req.abort();
      reject(new Error('Request aborted'));
    };

    init.signal?.addEventListener('abort', onAbort, { once: true });

    req.on('redirect', (statusCode, _method, redirectUrl, responseHeaders) => {
      if (settled) return;
      settled = true;
      cleanup();
      const headers = buildManualResponseHeaders(responseHeaders, redirectUrl);
      req.abort();
      resolve(new Response(null, { status: statusCode, headers }));
    });

    req.on('response', (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });
      res.on('end', () => {
        if (settled) return;
        settled = true;
        cleanup();
        const status = res.statusCode ?? 200;
        const headers = buildManualResponseHeaders(
          res.headers as Record<string, string | string[]>
        );
        if (status === 204 || status === 205 || status === 304) {
          resolve(new Response(null, { status, headers }));
          return;
        }
        const buf = Buffer.concat(chunks);
        const bodyBytes = new Uint8Array(buf.byteLength);
        bodyBytes.set(buf);
        resolve(new Response(bodyBytes, { status, headers }));
      });
      res.on('error', (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      });
    });

    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    });

    if (typeof init.body === 'string') {
      req.write(init.body);
    } else if (init.body instanceof Uint8Array) {
      req.write(Buffer.from(init.body));
    } else if (init.body instanceof ArrayBuffer) {
      req.write(Buffer.from(new Uint8Array(init.body)));
    }

    req.end();
  });
}

const electronFetch: typeof fetch = (input, init) => {
  if (init?.redirect === 'manual') {
    return fetchWithManualRedirect(resolveFetchUrl(input), init);
  }
  return getJiraApiSession().fetch(
    input as Parameters<Session['fetch']>[0],
    {
      ...(init as Parameters<Session['fetch']>[1]),
      credentials: 'omit',
    }
  );
};

function getConfigPath(): string {
  return path.join(app.getPath('userData'), 'config.json');
}

function getDashboardsCachePath(): string {
  return path.join(app.getPath('userData'), 'dashboards-cache.json');
}

function getSecretPath(): string {
  return path.join(app.getPath('userData'), 'secrets.enc.json');
}

function readDashboardsCache(): ImportedDashboard[] {
  if (cachedDashboards) return cachedDashboards;
  try {
    const raw = fs.readFileSync(getDashboardsCachePath(), 'utf8');
    const parsed = JSON.parse(raw);
    cachedDashboards = Array.isArray(parsed) ? (parsed as ImportedDashboard[]) : [];
    return cachedDashboards;
  } catch {
    cachedDashboards = [];
    return cachedDashboards;
  }
}

function writeDashboardsCache(dashboards: ImportedDashboard[]): void {
  cachedDashboards = Array.isArray(dashboards) ? dashboards : [];
  writeAtomicJson(getDashboardsCachePath(), cachedDashboards);
}

function writeConfigFile(cfg: StoredConfigFile): void {
  cachedConfig = cfg;
  writeAtomicJson(getConfigPath(), cfg);
}

function profileFromConnection(conn: JiraConnectionConfig): ConnectionProfile {
  let hostName = 'Primary Jira';
  try {
    hostName = new URL(conn.siteUrl).hostname || 'Primary Jira';
  } catch {
    // keep default
  }
  return {
    id: conn.profileId || 'default',
    name: conn.profileName || hostName,
    authType: conn.authType === 'datacenter-pat' ? 'datacenter-pat' : 'cloud-basic',
    siteUrl: conn.siteUrl,
    email: conn.email,
    assetsWorkspaceId: conn.assetsWorkspaceId,
    cloudId: conn.cloudId,
    connectedUser: conn.connectedUser,
    lastSyncedAt: conn.lastSyncedAt,
    hasStoredToken: conn.hasStoredToken,
  };
}

function connectionFromProfile(
  profile: ConnectionProfile,
  hasStoredToken: boolean
): JiraConnectionConfig {
  return {
    profileId: profile.id,
    profileName: profile.name,
    authType: profile.authType,
    siteUrl: profile.siteUrl,
    email: profile.email,
    assetsWorkspaceId: profile.assetsWorkspaceId,
    cloudId: profile.cloudId,
    connectedUser: profile.connectedUser,
    lastSyncedAt: profile.lastSyncedAt,
    hasStoredToken,
  };
}

function readConfigFile(): StoredConfigFile {
  if (cachedConfig) return cachedConfig;
  try {
    const raw = fs.readFileSync(getConfigPath(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredConfigFile> & {
      importedDashboards?: ImportedDashboard[];
    };

    if (
      Array.isArray(parsed.importedDashboards) &&
      parsed.importedDashboards.length > 0 &&
      !fs.existsSync(getDashboardsCachePath())
    ) {
      writeDashboardsCache(parsed.importedDashboards);
    }

    let profiles = Array.isArray(parsed.profiles) ? [...parsed.profiles] : [];
    let activeProfileId = parsed.activeProfileId;
    let connection = parsed.connection ?? null;

    if (profiles.length === 0 && connection) {
      const migrated = profileFromConnection(connection);
      profiles = [migrated];
      activeProfileId = migrated.id;
      connection = {
        ...connection,
        profileId: migrated.id,
        profileName: migrated.name,
        authType: migrated.authType,
      };
    } else if (profiles.length > 0) {
      const active =
        profiles.find((p) => p.id === activeProfileId) ?? profiles[0];
      activeProfileId = active.id;
      connection = connectionFromProfile(active, Boolean(active.hasStoredToken));
    }

    const normalized: StoredConfigFile = {
      preferences: {
        ...DEFAULT_PREFERENCES,
        ...(parsed.preferences ?? {}),
        proxy: parsed.preferences?.proxy ?? DEFAULT_PREFERENCES.proxy,
        liveWatch: normalizeLiveWatch(parsed.preferences?.liveWatch),
      },
      connection,
      profiles,
      activeProfileId,
      workspaceMode: parsed.workspaceMode === 'live' ? 'live' : 'demo',
      savedAssetSearches: Array.isArray(parsed.savedAssetSearches) ? parsed.savedAssetSearches : [],
      savedFilters: Array.isArray(parsed.savedFilters) ? parsed.savedFilters : [],
      activeTimer: parsed.activeTimer ?? null,
      windowBounds: parsed.windowBounds,
      savedTabs: Array.isArray(parsed.savedTabs) ? parsed.savedTabs : [],
      savedActiveTabId: parsed.savedActiveTabId,
      savedActiveView: parsed.savedActiveView,
    };

    if ('importedDashboards' in parsed) {
      writeAtomicJson(getConfigPath(), normalized);
    }
    cachedConfig = normalized;
    return normalized;
  } catch {
    cachedConfig = {
      preferences: { ...DEFAULT_PREFERENCES },
      connection: null,
      profiles: [],
      workspaceMode: 'demo',
      savedAssetSearches: [],
      savedFilters: [],
      activeTimer: null,
      savedTabs: [],
    };
    return cachedConfig;
  }
}

const PROD_INDEX_HTML_PATH = path.join(__dirname, '../dist/index.html');

function writeAtomicJson(
  targetPath: string,
  data: unknown,
  options?: { mode?: number }
): void {
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });
  const payload = JSON.stringify(data, null, 2);
  const tmpPath = `${targetPath}.${process.pid}.tmp`;
  const writeOpts: fs.WriteFileOptions =
    options?.mode !== undefined
      ? { encoding: 'utf8', mode: options.mode }
      : 'utf8';
  try {
    fs.writeFileSync(tmpPath, payload, writeOpts);
    if (options?.mode !== undefined && process.platform !== 'win32') {
      fs.chmodSync(tmpPath, options.mode);
    }
    fs.renameSync(tmpPath, targetPath);
  } catch {
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
    fs.writeFileSync(targetPath, payload, writeOpts);
    if (options?.mode !== undefined && process.platform !== 'win32') {
      fs.chmodSync(targetPath, options.mode);
    }
  }
}

function readSecretFile(): StoredSecretFile {
  try {
    const raw = fs.readFileSync(getSecretPath(), 'utf8');
    return JSON.parse(raw) as StoredSecretFile;
  } catch {
    return {};
  }
}

function encodeSecretEntry(
  token: string,
  allowPlaintextFallback = false
): StoredSecretEntry {
  if (safeStorage.isEncryptionAvailable()) {
    const encrypted = safeStorage.encryptString(token);
    return { encryptedBase64: encrypted.toString('base64') };
  }
  if (!allowPlaintextFallback) {
    throw new Error(
      'OS credential encryption (safeStorage) is unavailable. Confirm plaintext fallback before saving your API token.'
    );
  }
  return { plainFallback: token };
}

function decodeSecretEntry(entry?: StoredSecretEntry): string | null {
  if (!entry) return null;
  if (entry.encryptedBase64 && safeStorage.isEncryptionAvailable()) {
    return safeStorage.decryptString(Buffer.from(entry.encryptedBase64, 'base64'));
  }
  return entry.plainFallback ?? null;
}

function saveEncryptedToken(
  token: string,
  allowPlaintextFallback = false,
  profileId = 'default'
): void {
  const existing = readSecretFile();
  const entry = encodeSecretEntry(token, allowPlaintextFallback);
  const existingMap: Record<string, StoredSecretEntry> = existing.tokensByProfile
    ? { ...existing.tokensByProfile }
    : {};
  if (
    !existing.tokensByProfile &&
    (existing.encryptedBase64 || existing.plainFallback)
  ) {
    const legacyProfileId = readConfigFile().activeProfileId || 'default';
    existingMap[legacyProfileId] = {
      ...(existing.encryptedBase64 ? { encryptedBase64: existing.encryptedBase64 } : {}),
      ...(existing.plainFallback ? { plainFallback: existing.plainFallback } : {}),
    };
  }
  const tokensByProfile = {
    ...existingMap,
    [profileId]: entry,
  };
  writeAtomicJson(
    getSecretPath(),
    {
      tokensByProfile,
    } satisfies StoredSecretFile,
    { mode: 0o600 }
  );
}

function readEncryptedToken(profileId?: string): string | null {
  try {
    const parsed = readSecretFile();
    const targetId = profileId || readConfigFile().activeProfileId || 'default';
    if (parsed.tokensByProfile && parsed.tokensByProfile[targetId]) {
      return decodeSecretEntry(parsed.tokensByProfile[targetId]);
    }
    // Backward-compatible fallback for pre-profile single-secret files
    return decodeSecretEntry(parsed);
  } catch {
    return null;
  }
}

function deleteEncryptedToken(profileId?: string): void {
  try {
    if (!profileId) {
      fs.unlinkSync(getSecretPath());
      return;
    }
    const parsed = readSecretFile();
    if (!parsed.tokensByProfile) {
      fs.unlinkSync(getSecretPath());
      return;
    }
    const nextTokens = { ...parsed.tokensByProfile };
    delete nextTokens[profileId];
    if (Object.keys(nextTokens).length === 0) {
      fs.unlinkSync(getSecretPath());
    } else {
      writeAtomicJson(
        getSecretPath(),
        { tokensByProfile: nextTokens } satisfies StoredSecretFile,
        { mode: 0o600 }
      );
    }
  } catch {
    // ignore missing file
  }
}

function invalidateLiveClient(): void {
  cachedLiveClient = null;
}

function buildClientFingerprint(connection: JiraConnectionConfig, token: string): string {
  return JSON.stringify([
    connection.authType ?? 'cloud-basic',
    connection.siteUrl,
    connection.email,
    token,
    connection.assetsWorkspaceId ?? '',
    connection.cloudId ?? '',
  ]);
}

function getLiveClient(): { client: JiraCloudClient; connection: JiraConnectionConfig } {
  const cfg = readConfigFile();
  const profileId = cfg.activeProfileId ?? cfg.connection?.profileId ?? 'default';
  const token = readEncryptedToken(profileId);
  if (!cfg.connection || !token) {
    throw new Error('No live Jira connection configured. Please connect in Connections.');
  }
  const fingerprint = buildClientFingerprint(cfg.connection, token);
  if (cachedLiveClient && cachedLiveClient.fingerprint === fingerprint) {
    return {
      client: cachedLiveClient.client,
      connection: cfg.connection,
    };
  }
  const client = new JiraCloudClient({
    authType: cfg.connection.authType ?? 'cloud-basic',
    siteUrl: cfg.connection.siteUrl,
    email: cfg.connection.email,
    apiToken: token,
    assetsWorkspaceId: cfg.connection.assetsWorkspaceId,
    cloudId: cfg.connection.cloudId,
    fetchImpl: electronFetch,
  });
  cachedLiveClient = {
    fingerprint,
    client,
    connection: cfg.connection,
  };
  return {
    connection: cfg.connection,
    client,
  };
}

async function applyProxyConfig(proxy?: ProxyConfig): Promise<void> {
  try {
    let proxyCfg: ElectronProxyConfig;
    if (proxy?.mode === 'direct') {
      proxyCfg = { mode: 'direct' };
    } else if (proxy?.mode === 'custom' && proxy.url?.trim()) {
      proxyCfg = {
        mode: 'fixed_servers',
        proxyRules: proxy.url.trim(),
      };
    } else {
      proxyCfg = { mode: 'system' };
    }
    await Promise.all([
      session.defaultSession.setProxy(proxyCfg),
      getJiraApiSession().setProxy(proxyCfg),
    ]);
  } catch {
    // Ignore proxy errors if network service not ready yet
  }
}

function getSafeInitialWindowBounds(saved?: WindowBoundsState): WindowBoundsState {
  const defaults: WindowBoundsState = { width: 1480, height: 920 };
  if (!saved || typeof saved.width !== 'number' || typeof saved.height !== 'number') {
    return defaults;
  }
  const width = Math.max(saved.width, 1100);
  const height = Math.max(saved.height, 700);
  const hasPos = typeof saved.x === 'number' && typeof saved.y === 'number';
  if (hasPos && saved.x !== undefined && saved.y !== undefined) {
    const centerX = saved.x + width / 2;
    const centerY = saved.y + height / 2;
    const onDisplay = screen.getAllDisplays().some((d) => {
      const wa = d.workArea;
      return (
        centerX >= wa.x &&
        centerX <= wa.x + wa.width &&
        centerY >= wa.y &&
        centerY <= wa.y + wa.height
      );
    });
    if (onDisplay) {
      return {
        x: saved.x,
        y: saved.y,
        width,
        height,
        isMaximized: saved.isMaximized,
      };
    }
  }
  return {
    width,
    height,
    isMaximized: saved.isMaximized,
  };
}

let boundsSaveTimer: NodeJS.Timeout | null = null;

function persistWindowBoundsNow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const cfg = readConfigFile();
  const nextBounds = computePersistedWindowBounds(cfg.windowBounds, {
    isMaximized: mainWindow.isMaximized(),
    isMinimized: mainWindow.isMinimized(),
    isFullScreen: mainWindow.isFullScreen(),
    currentBounds: mainWindow.getBounds(),
  });
  writeConfigFile({
    ...cfg,
    windowBounds: nextBounds,
  });
}

function scheduleSaveWindowBounds(): void {
  if (boundsSaveTimer) clearTimeout(boundsSaveTimer);
  boundsSaveTimer = setTimeout(() => {
    persistWindowBoundsNow();
  }, 400);
}

function resolveAppIconPath(): string | undefined {
  const candidates = [
    path.join(__dirname, '../build/icon.png'),
    path.join(app.getAppPath(), 'build/icon.png'),
    path.join(process.resourcesPath || '', 'build/icon.png'),
  ];
  return candidates.find((p) => p && fs.existsSync(p));
}

function resolveTrayIcon(): TrayIconCandidate | undefined {
  const candidates = resolveTrayIconCandidates(process.platform, [
    process.resourcesPath || '',
    path.resolve(__dirname, '..'),
    app.getAppPath(),
  ]);
  return candidates.find((c) => fs.existsSync(c.filePath));
}

function showAndFocusMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  if (!mainWindow.isVisible()) mainWindow.show();
  if (process.platform === 'darwin') {
    app.focus({ steal: true });
  }
  mainWindow.focus();
}

function sendOrDeliverToMainWindow(
  channel: string,
  payload: unknown,
  createIfMissing = true
): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    if (!createIfMissing) return;
    createWindow();
    const targetWin = mainWindow;
    targetWin?.webContents.once('did-finish-load', () => {
      if (!targetWin.isDestroyed()) {
        targetWin.webContents.send(channel, payload);
      }
    });
    return;
  }
  if (createIfMissing) {
    showAndFocusMainWindow();
  }
  mainWindow.webContents.send(channel, payload);
}

function destroySystemTray(): void {
  if (!tray) return;
  tray.destroy();
  tray = null;
}

function ensureSystemTray(): void {
  if (tray) return;
  const trayIcon = resolveTrayIcon();
  let img: Electron.NativeImage;
  if (trayIcon?.isTemplate) {
    img = nativeImage.createFromPath(trayIcon.filePath);
    if (!img.isEmpty()) {
      img.setTemplateImage(true);
    }
  } else {
    const iconPath = trayIcon?.filePath ?? resolveAppIconPath();
    img = iconPath ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty();
    if (!img.isEmpty()) {
      img = img.resize({ width: 16, height: 16 });
    }
  }
  tray = new Tray(img);
  tray.setToolTip('JIRA Desktop');

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Open JIRA Desktop',
      click: () => showAndFocusMainWindow(),
    },
    {
      label: 'Sync Live Workspace',
      click: () => {
        sendOrDeliverToMainWindow('app:tray-action', 'sync-now');
      },
    },
    {
      label: 'Create New Issue',
      click: () => {
        sendOrDeliverToMainWindow('app:tray-action', 'new-issue');
      },
    },
    { type: 'separator' },
    {
      label: 'Quit JIRA Desktop',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);
  if (process.platform !== 'darwin') {
    tray.on('click', () => showAndFocusMainWindow());
    tray.on('double-click', () => showAndFocusMainWindow());
  }
}

function mapMacMenuSpecToElectron(items: MacMenuSpecItem[]): MenuItemConstructorOptions[] {
  return items.map((item) => {
    const option: MenuItemConstructorOptions = {};
    if (item.label) option.label = item.label;
    if (item.type) option.type = item.type;
    if (item.role) option.role = item.role;
    if (item.accelerator) option.accelerator = item.accelerator;
    if (item.action) {
      const action = item.action;
      const createIfMissing = item.createIfMissing ?? true;
      option.click = () => {
        sendOrDeliverToMainWindow('app:menu-action', action, createIfMissing);
      };
    }
    if (item.submenu) {
      option.submenu = mapMacMenuSpecToElectron(item.submenu);
    }
    return option;
  });
}

function setupApplicationMenu(): void {
  const template = mapMacMenuSpecToElectron(buildMacApplicationMenuSpec());
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow(): void {
  const cfg = readConfigFile();
  const initialBounds = getSafeInitialWindowBounds(cfg.windowBounds);
  const iconPath = resolveAppIconPath();

  mainWindow = new BrowserWindow(
    buildBrowserWindowOptions(
      process.platform,
      initialBounds,
      iconPath,
      path.join(__dirname, 'preload.cjs')
    )
  );

  mainWindow.once('ready-to-show', () => {
    if (initialBounds.isMaximized) {
      mainWindow?.maximize();
    }
    mainWindow?.show();
  });

  mainWindow.on('resize', scheduleSaveWindowBounds);
  mainWindow.on('move', scheduleSaveWindowBounds);

  mainWindow.on('maximize', () => {
    scheduleSaveWindowBounds();
    mainWindow?.webContents.send('window:maximized-changed', true);
  });

  mainWindow.on('unmaximize', () => {
    scheduleSaveWindowBounds();
    mainWindow?.webContents.send('window:maximized-changed', false);
  });

  mainWindow.on('enter-full-screen', () => {
    mainWindow?.webContents.send('window:fullscreen-changed', true);
  });

  mainWindow.on('leave-full-screen', () => {
    scheduleSaveWindowBounds();
    mainWindow?.webContents.send('window:fullscreen-changed', false);
  });

  mainWindow.on('close', (event) => {
    persistWindowBoundsNow();
    const latestCfg = readConfigFile();
    if (latestCfg.preferences.minimizeToTray && !isQuitting) {
      event.preventDefault();
      ensureSystemTray();
      if (process.platform === 'darwin' && mainWindow?.isFullScreen()) {
        const win = mainWindow;
        win.once('leave-full-screen', () => {
          if (!win.isDestroyed() && !isQuitting) win.hide();
        });
        win.setFullScreen(false);
      } else {
        mainWindow?.hide();
      }
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalHttpUrl(url)) {
      void shell.openExternal(new URL(url.trim()).toString());
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedMainNavigationUrl(url, PROD_INDEX_HTML_PATH, devUrl)) {
      event.preventDefault();
      if (isSafeExternalHttpUrl(url)) {
        void shell.openExternal(new URL(url.trim()).toString());
      }
    }
  });

  mainWindow.webContents.on('will-frame-navigate', (details) => {
    if (!isAllowedSubframeNavigationUrl(details.url, PROD_INDEX_HTML_PATH, devUrl)) {
      details.preventDefault();
    }
  });

  mainWindow.webContents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });

  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(PROD_INDEX_HTML_PATH);
  }
}

function buildConfigSnapshot(): AppConfigSnapshot {
  const cfg = readConfigFile();
  const profiles: ConnectionProfile[] = (cfg.profiles ?? []).map((p) => ({
    ...p,
    hasStoredToken: Boolean(readEncryptedToken(p.id)),
  }));
  const activeProfile =
    profiles.find((p) => p.id === cfg.activeProfileId) ?? profiles[0] ?? null;
  const activeTokenPresent = activeProfile
    ? Boolean(readEncryptedToken(activeProfile.id))
    : Boolean(readEncryptedToken());

  return {
    preferences: cfg.preferences,
    connection: activeProfile
      ? connectionFromProfile(activeProfile, activeTokenPresent)
      : cfg.connection
        ? { ...cfg.connection, hasStoredToken: activeTokenPresent }
        : null,
    profiles,
    activeProfileId: activeProfile?.id ?? cfg.activeProfileId,
    workspaceMode: cfg.workspaceMode,
    dpapiAvailable: safeStorage.isEncryptionAvailable(),
    importedDashboards: readDashboardsCache(),
    savedAssetSearches: cfg.savedAssetSearches ?? [],
    savedFilters: cfg.savedFilters ?? [],
    activeTimer: cfg.activeTimer ?? null,
    savedTabs: cfg.savedTabs ?? [],
    savedActiveTabId: cfg.savedActiveTabId,
    savedActiveView: cfg.savedActiveView,
  };
}

function handleSecureIpc(
  channel: string,
  listener: (event: IpcMainInvokeEvent, ...args: any[]) => unknown
): void {
  ipcMain.handle(channel, (event, ...args) => {
    if (
      !isTrustedIpcSender(
        event.senderFrame?.url,
        PROD_INDEX_HTML_PATH,
        process.env.VITE_DEV_SERVER_URL
      )
    ) {
      throw new Error('Blocked IPC request from untrusted origin.');
    }
    return listener(event, ...args);
  });
}

function registerIpcHandlers(): void {
  handleSecureIpc('window:minimize', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.minimize();
  });

  handleSecureIpc('window:maximize', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });

  handleSecureIpc('window:close', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.close();
  });

  handleSecureIpc('window:isMaximized', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    return mainWindow.isMaximized();
  });

  handleSecureIpc('window:isFullScreen', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    return mainWindow.isFullScreen();
  });

  handleSecureIpc('app:openExternal', async (_event, url: string) => {
    if (isSafeExternalHttpUrl(url)) {
      await shell.openExternal(new URL(url.trim()).toString());
    }
  });

  handleSecureIpc('app:getVersion', () => {
    return app.getVersion();
  });

  handleSecureIpc(
    'app:showNotification',
    (_event, payload: DesktopNotificationPayload): boolean => {
      try {
        if (!Notification.isSupported()) return false;
        const notif = new Notification({
          title: payload.title,
          body: payload.body,
          silent: false,
        });
        notif.on('click', () => {
          if (payload.issueKey) {
            sendOrDeliverToMainWindow('app:notification-clicked', payload.issueKey, true);
          } else {
            showAndFocusMainWindow();
          }
        });
        notif.show();
        return true;
      } catch {
        return false;
      }
    }
  );

  handleSecureIpc('config:get', (): AppConfigSnapshot => {
    return buildConfigSnapshot();
  });

  handleSecureIpc('config:savePreferences', async (_event, prefs: AppPreferences) => {
    const cfg = readConfigFile();
    const rawProxy = prefs?.proxy ?? cfg.preferences.proxy ?? DEFAULT_PREFERENCES.proxy;
    const sanitizedProxyUrl = sanitizeProxyUrl(rawProxy?.url);
    const nextProxy: ProxyConfig =
      rawProxy?.mode === 'custom'
        ? sanitizedProxyUrl
          ? { mode: 'custom', url: sanitizedProxyUrl }
          : { mode: 'system' }
        : rawProxy?.mode === 'direct'
          ? { mode: 'direct' }
          : { mode: 'system' };
    const nextPrefs: AppPreferences = {
      ...DEFAULT_PREFERENCES,
      ...prefs,
      proxy: nextProxy,
      liveWatch: normalizeLiveWatch(prefs?.liveWatch),
    };
    writeConfigFile({
      ...cfg,
      preferences: nextPrefs,
    });
    await applyProxyConfig(nextPrefs.proxy);
    if (nextPrefs.minimizeToTray) {
      ensureSystemTray();
    } else {
      destroySystemTray();
    }
  });

  handleSecureIpc('config:saveWorkspaceMode', (_event, mode: WorkspaceMode) => {
    const cfg = readConfigFile();
    writeConfigFile({
      ...cfg,
      workspaceMode: mode === 'live' ? 'live' : 'demo',
    });
  });

  handleSecureIpc('config:saveImportedDashboards', (_event, dashboards: ImportedDashboard[]) => {
    writeDashboardsCache(Array.isArray(dashboards) ? dashboards : []);
  });

  handleSecureIpc('config:saveAssetSearches', (_event, searches: SavedAssetSearch[]) => {
    const cfg = readConfigFile();
    writeConfigFile({
      ...cfg,
      savedAssetSearches: Array.isArray(searches) ? searches : [],
    });
  });

  handleSecureIpc('config:saveFilters', (_event, filters: SavedFilter[]) => {
    const cfg = readConfigFile();
    writeConfigFile({
      ...cfg,
      savedFilters: Array.isArray(filters) ? filters : [],
    });
  });

  handleSecureIpc('config:saveActiveTimer', (_event, timer: ActiveTimer | null) => {
    const cfg = readConfigFile();
    writeConfigFile({
      ...cfg,
      activeTimer: timer ?? null,
    });
  });

  handleSecureIpc(
    'config:saveSessionTabs',
    (
      _event,
      sessionData: {
        tabs: WorkspaceTab[];
        activeTabId: string;
        activeView: NavView;
      }
    ) => {
      const cfg = readConfigFile();
      writeConfigFile({
        ...cfg,
        savedTabs: Array.isArray(sessionData?.tabs) ? sessionData.tabs.slice(0, 20) : [],
        savedActiveTabId: sessionData?.activeTabId || 'workspace',
        savedActiveView: sessionData?.activeView || 'my-work',
      });
    }
  );

  handleSecureIpc(
    'config:saveProfile',
    (
      _event,
      input: {
        id?: string;
        name: string;
        authType: JiraAuthType;
        siteUrl: string;
        email: string;
        apiToken?: string;
        assetsWorkspaceId?: string;
        cloudId?: string;
        connectedUser?: UserRef;
        allowPlaintextFallback?: boolean;
        makeActive?: boolean;
      }
    ): AppConfigSnapshot => {
      const cfg = readConfigFile();
      const existingProfiles = [...(cfg.profiles ?? [])];
      const profileId =
        input.id?.trim() ||
        `prof-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const authType: JiraAuthType =
        input.authType === 'datacenter-pat' ? 'datacenter-pat' : 'cloud-basic';
      const urlCheck = validateJiraSiteUrl(input.siteUrl, authType);
      if (!urlCheck.ok) {
        throw new Error(urlCheck.error);
      }
      const normalizedUrl = urlCheck.normalizedUrl;

      const prev = existingProfiles.find((p) => p.id === profileId);
      const hasNewToken = Boolean(input.apiToken && input.apiToken.trim().length > 0);
      const existingStoredToken = readEncryptedToken(profileId);
      if (
        prev &&
        existingStoredToken &&
        !hasNewToken &&
        !canReuseStoredProfileToken(normalizedUrl, prev.siteUrl, authType)
      ) {
        throw new Error(
          'Site URL origin changed. Please re-enter your API token or Personal Access Token before saving.'
        );
      }

      if (hasNewToken && input.apiToken) {
        saveEncryptedToken(
          input.apiToken.trim(),
          Boolean(input.allowPlaintextFallback),
          profileId
        );
      }

      const hasToken = Boolean(hasNewToken || existingStoredToken);
      const profile: ConnectionProfile = {
        id: profileId,
        name: input.name.trim() || normalizedUrl,
        authType,
        siteUrl: normalizedUrl,
        email: input.email.trim(),
        assetsWorkspaceId: input.assetsWorkspaceId?.trim() || undefined,
        cloudId: input.cloudId?.trim() || undefined,
        connectedUser: input.connectedUser ?? prev?.connectedUser,
        lastSyncedAt: prev?.lastSyncedAt,
        hasStoredToken: hasToken,
      };

      const idx = existingProfiles.findIndex((p) => p.id === profileId);
      if (idx >= 0) {
        existingProfiles[idx] = profile;
      } else {
        existingProfiles.push(profile);
      }

      const shouldActivate =
        input.makeActive !== false ||
        !cfg.activeProfileId ||
        cfg.activeProfileId === profileId;

      const nextActiveId = shouldActivate ? profile.id : cfg.activeProfileId;
      const activeProfile =
        existingProfiles.find((p) => p.id === nextActiveId) ?? profile;
      const nextConnection = connectionFromProfile(
        activeProfile,
        Boolean(readEncryptedToken(activeProfile.id))
      );

      writeConfigFile({
        ...cfg,
        profiles: existingProfiles,
        activeProfileId: activeProfile.id,
        connection: nextConnection,
      });
      invalidateLiveClient();
      return buildConfigSnapshot();
    }
  );

  handleSecureIpc('config:setActiveProfile', (_event, profileId: string): AppConfigSnapshot => {
    const cfg = readConfigFile();
    const target = (cfg.profiles ?? []).find((p) => p.id === profileId);
    if (!target) {
      return buildConfigSnapshot();
    }
    const nextConnection = connectionFromProfile(
      target,
      Boolean(readEncryptedToken(target.id))
    );
    writeConfigFile({
      ...cfg,
      activeProfileId: target.id,
      connection: nextConnection,
    });
    invalidateLiveClient();
    return buildConfigSnapshot();
  });

  handleSecureIpc('config:deleteProfile', (_event, profileId: string): AppConfigSnapshot => {
    const cfg = readConfigFile();
    const nextProfiles = (cfg.profiles ?? []).filter((p) => p.id !== profileId);
    deleteEncryptedToken(profileId);

    const nextActive =
      nextProfiles.find((p) => p.id === cfg.activeProfileId) ?? nextProfiles[0] ?? null;
    const nextConnection = nextActive
      ? connectionFromProfile(nextActive, Boolean(readEncryptedToken(nextActive.id)))
      : null;

    writeConfigFile({
      ...cfg,
      profiles: nextProfiles,
      activeProfileId: nextActive?.id,
      connection: nextConnection,
      workspaceMode: nextConnection ? cfg.workspaceMode : 'demo',
    });
    invalidateLiveClient();
    return buildConfigSnapshot();
  });

  handleSecureIpc(
    'config:saveConnection',
    (
      _event,
      input: {
        profileId?: string;
        profileName?: string;
        authType?: JiraAuthType;
        siteUrl: string;
        email: string;
        apiToken?: string;
        assetsWorkspaceId?: string;
        cloudId?: string;
        connectedUser?: UserRef;
        allowPlaintextFallback?: boolean;
      }
    ): JiraConnectionConfig => {
      const cfg = readConfigFile();
      const authType: JiraAuthType =
        input.authType === 'datacenter-pat' ? 'datacenter-pat' : 'cloud-basic';
      const urlCheck = validateJiraSiteUrl(input.siteUrl, authType);
      if (!urlCheck.ok) {
        throw new Error(urlCheck.error);
      }
      const normalizedUrl = urlCheck.normalizedUrl;
      const profileId = input.profileId?.trim() || cfg.activeProfileId || 'default';
      const prevProfile = (cfg.profiles ?? []).find((p) => p.id === profileId);
      const hasNewToken = Boolean(input.apiToken && input.apiToken.trim().length > 0);
      const existingStoredToken = readEncryptedToken(profileId);
      if (
        prevProfile &&
        existingStoredToken &&
        !hasNewToken &&
        !canReuseStoredProfileToken(normalizedUrl, prevProfile.siteUrl, authType)
      ) {
        throw new Error(
          'Site URL origin changed. Please re-enter your API token or Personal Access Token before saving.'
        );
      }

      if (hasNewToken && input.apiToken) {
        saveEncryptedToken(
          input.apiToken.trim(),
          Boolean(input.allowPlaintextFallback),
          profileId
        );
      }
      let fallbackHost = 'Primary Jira';
      try {
        fallbackHost = new URL(normalizedUrl).hostname || 'Primary Jira';
      } catch {
        // ignore
      }
      const nextProfile: ConnectionProfile = {
        id: profileId,
        name: input.profileName?.trim() || prevProfile?.name || fallbackHost,
        authType,
        siteUrl: normalizedUrl,
        email: input.email.trim(),
        assetsWorkspaceId: input.assetsWorkspaceId?.trim() || undefined,
        cloudId: input.cloudId?.trim() || undefined,
        connectedUser: input.connectedUser ?? cfg.connection?.connectedUser,
        lastSyncedAt: prevProfile?.lastSyncedAt ?? cfg.connection?.lastSyncedAt,
        hasStoredToken: Boolean(input.apiToken?.trim() || readEncryptedToken(profileId)),
      };
      const existingProfiles = [...(cfg.profiles ?? [])];
      const idx = existingProfiles.findIndex((p) => p.id === profileId);
      if (idx >= 0) existingProfiles[idx] = nextProfile;
      else existingProfiles.push(nextProfile);

      const nextConnection = connectionFromProfile(
        nextProfile,
        Boolean(nextProfile.hasStoredToken)
      );
      writeConfigFile({
        ...cfg,
        profiles: existingProfiles,
        activeProfileId: profileId,
        connection: nextConnection,
      });
      invalidateLiveClient();
      return nextConnection;
    }
  );

  handleSecureIpc('config:clearConnection', () => {
    const cfg = readConfigFile();
    const activeId = cfg.activeProfileId;
    const remainingProfiles = activeId
      ? (cfg.profiles ?? []).filter((p) => p.id !== activeId)
      : [];
    if (activeId) {
      deleteEncryptedToken(activeId);
    } else {
      deleteEncryptedToken();
    }
    const nextActive = remainingProfiles[0] ?? null;
    writeConfigFile({
      ...cfg,
      profiles: remainingProfiles,
      activeProfileId: nextActive?.id,
      connection: nextActive
        ? connectionFromProfile(nextActive, Boolean(readEncryptedToken(nextActive.id)))
        : null,
      workspaceMode: 'demo',
    });
    invalidateLiveClient();
  });

  handleSecureIpc(
    'jira:testConnection',
    async (
      _event,
      input: {
        siteUrl: string;
        email: string;
        apiToken?: string;
        assetsWorkspaceId?: string;
        authType?: JiraAuthType;
        profileId?: string;
      }
    ) => {
      const cfg = readConfigFile();
      const authType: JiraAuthType =
        input.authType === 'datacenter-pat' ? 'datacenter-pat' : 'cloud-basic';
      const urlCheck = validateJiraSiteUrl(input.siteUrl, authType);
      if (!urlCheck.ok) {
        return {
          ok: false,
          error: urlCheck.error,
        };
      }

      let token: string | null = input.apiToken?.trim() || null;
      if (!token) {
        const requestedProfileId = input.profileId?.trim();
        const storedProfile = requestedProfileId
          ? (cfg.profiles ?? []).find((p) => p.id === requestedProfileId)
          : (cfg.profiles ?? []).find((p) => p.id === cfg.activeProfileId) ??
            (cfg.connection
              ? {
                  id: cfg.connection.profileId || cfg.activeProfileId || 'default',
                  siteUrl: cfg.connection.siteUrl,
                }
              : undefined);

        if (storedProfile) {
          const candidateToken = readEncryptedToken(storedProfile.id);
          if (candidateToken) {
            if (canReuseStoredProfileToken(urlCheck.normalizedUrl, storedProfile.siteUrl, authType)) {
              token = candidateToken;
            } else {
              return {
                ok: false,
                error:
                  'Site URL origin changed. Please re-enter your API token or Personal Access Token to test this site.',
              };
            }
          }
        }
      }

      if (!token) {
        return {
          ok: false,
          error:
            authType === 'datacenter-pat'
              ? 'Please enter a Personal Access Token.'
              : 'Please enter a Jira Cloud API token.',
        };
      }
      const client = new JiraCloudClient({
        authType,
        siteUrl: urlCheck.normalizedUrl,
        email: input.email,
        apiToken: token,
        assetsWorkspaceId: input.assetsWorkspaceId,
        fetchImpl: electronFetch,
      });
      return client.testConnection();
    }
  );

  handleSecureIpc('jira:syncWorkspace', async () => {
    try {
      const { client, connection } = getLiveClient();
      const result = await client.syncWorkspace();
      if (result.ok) {
        const discovered = client.getDiscoveredMetadata();
        const cfg = readConfigFile();
        const syncedAt = new Date().toISOString();
        const nextConnection: JiraConnectionConfig = {
          ...connection,
          cloudId: discovered.cloudId ?? connection.cloudId,
          assetsWorkspaceId: discovered.assetsWorkspaceId ?? connection.assetsWorkspaceId,
          connectedUser: result.user ?? connection.connectedUser,
          lastSyncedAt: syncedAt,
        };
        const nextProfiles = (cfg.profiles ?? []).map((p) =>
          p.id === (nextConnection.profileId ?? cfg.activeProfileId)
            ? {
                ...p,
                cloudId: nextConnection.cloudId,
                assetsWorkspaceId: nextConnection.assetsWorkspaceId,
                connectedUser: nextConnection.connectedUser,
                lastSyncedAt: syncedAt,
              }
            : p
        );
        writeConfigFile({
          ...cfg,
          profiles: nextProfiles,
          connection: nextConnection,
        });
        if (cachedLiveClient && cachedLiveClient.client === client) {
          const token = readEncryptedToken(nextConnection.profileId ?? cfg.activeProfileId);
          if (token) {
            cachedLiveClient = {
              fingerprint: buildClientFingerprint(nextConnection, token),
              client,
              connection: nextConnection,
            };
          }
        }
      }
      return result;
    } catch (err: any) {
      return {
        ok: false,
        projects: [],
        issues: [],
        boards: [],
        sprints: [],
        serviceDesks: [],
        queues: [],
        assetSchemas: [],
        assetObjectTypes: [],
        assetObjects: [],
        savedFilters: [],
        warnings: [],
        error: err?.message ?? 'Sync failed.',
      };
    }
  });

  handleSecureIpc(
    'jira:searchIssues',
    async (_event, jql: string, maxResults = 100, nextPageToken?: string) => {
      try {
        const { client } = getLiveClient();
        const res = await client.searchIssuesPage(jql, maxResults, undefined, nextPageToken);
        return {
          ok: true,
          issues: res.issues,
          nextPageToken: res.nextPageToken,
          isLast: res.isLast,
        };
      } catch (err: any) {
        return { ok: false, issues: [], isLast: true, error: err?.message ?? 'Search failed.' };
      }
    }
  );

  handleSecureIpc('jira:getIssueFull', async (_event, issueKey: string) => {
    try {
      const { client } = getLiveClient();
      const res = await client.getIssueFull(issueKey);
      return { ok: true, issue: res.issue, assignableUsers: res.assignableUsers };
    } catch (err: any) {
      return { ok: false, error: err?.message ?? 'Failed to load issue details.' };
    }
  });

  handleSecureIpc(
    'jira:updateIssueField',
    async (_event, issueKey: string, fieldKey: string, value: unknown) => {
      try {
        const { client } = getLiveClient();
        const issue = await client.updateIssueField(issueKey, fieldKey, value);
        return { ok: true, issue };
      } catch (err: any) {
        return { ok: false, error: err?.message ?? 'Failed to update issue field.' };
      }
    }
  );

  handleSecureIpc(
    'jira:searchAssignableUsers',
    async (_event, issueKey: string, query?: string) => {
      try {
        const { client } = getLiveClient();
        const users = await client.searchAssignableUsers(issueKey, query);
        return { ok: true, users };
      } catch (err: any) {
        return { ok: false, users: [], error: err?.message ?? 'Failed to load assignable users.' };
      }
    }
  );

  handleSecureIpc('jira:searchUsers', async (_event, query?: string) => {
    try {
      const { client } = getLiveClient();
      const users = await client.searchUsers(query);
      return { ok: true, users };
    } catch (err: any) {
      return { ok: false, users: [], error: err?.message ?? 'Failed to search users.' };
    }
  });

  handleSecureIpc('jira:getTransitions', async (_event, issueKey: string) => {
    try {
      const { client } = getLiveClient();
      const transitions = await client.getTransitions(issueKey);
      return { ok: true, transitions };
    } catch (err: any) {
      return { ok: false, transitions: [], error: err?.message ?? 'Failed to load transitions.' };
    }
  });

  handleSecureIpc(
    'jira:transitionIssue',
    async (
      _event,
      issueKey: string,
      transitionId: string,
      fields?: Record<string, unknown>,
      comment?: string
    ) => {
      try {
        const { client } = getLiveClient();
        await client.transitionIssue(issueKey, transitionId, fields, comment);
        return { ok: true };
      } catch (err: any) {
        return { ok: false, error: err?.message ?? 'Transition failed.' };
      }
    }
  );

  handleSecureIpc('jira:createIssue', async (_event, input: CreateIssueInput) => {
    try {
      const { client } = getLiveClient();
      const issue = await client.createIssue(input);
      return { ok: true, issue };
    } catch (err: any) {
      return { ok: false, error: err?.message ?? 'Create issue failed.' };
    }
  });

  handleSecureIpc('jira:getProjectCreateMeta', async (_event, projectKey: string) => {
    try {
      const { client } = getLiveClient();
      const meta = await client.getProjectCreateMeta(projectKey);
      return { ok: true, ...meta };
    } catch (err: any) {
      return {
        ok: false,
        issueTypes: [],
        requestTypes: [],
        error: err?.message ?? 'Failed to load project create metadata.',
      };
    }
  });

  handleSecureIpc(
    'jira:getCreateMetaFields',
    async (_event, projectKey: string, issueTypeId: string) => {
      try {
        const { client } = getLiveClient();
        const fields = await client.getCreateMetaFields(projectKey, issueTypeId);
        return { ok: true, fields };
      } catch (err: any) {
        return {
          ok: false,
          fields: [],
          error: err?.message ?? 'Failed to load issue type fields.',
        };
      }
    }
  );

  handleSecureIpc('jira:getWatchers', async (_event, issueKey: string) => {
    try {
      const { client } = getLiveClient();
      const watchers = await client.getWatchers(issueKey);
      return { ok: true, watchers };
    } catch (err: any) {
      return { ok: false, error: err?.message ?? 'Failed to load watchers.' };
    }
  });

  handleSecureIpc('jira:setWatching', async (_event, issueKey: string, watch: boolean) => {
    try {
      const { client } = getLiveClient();
      const watchers = await client.setWatching(issueKey, watch);
      return { ok: true, watchers };
    } catch (err: any) {
      return { ok: false, error: err?.message ?? 'Failed to update watch status.' };
    }
  });

  handleSecureIpc('jira:getIssueLinkTypes', async () => {
    try {
      const { client } = getLiveClient();
      const linkTypes = await client.getIssueLinkTypes();
      return { ok: true, linkTypes };
    } catch (err: any) {
      return { ok: false, linkTypes: [], error: err?.message ?? 'Failed to load link types.' };
    }
  });

  handleSecureIpc(
    'jira:createIssueLink',
    async (
      _event,
      input: { inwardIssueKey: string; outwardIssueKey: string; linkTypeName: string }
    ) => {
      try {
        const { client } = getLiveClient();
        await client.createIssueLink(input);
        return { ok: true };
      } catch (err: any) {
        return { ok: false, error: err?.message ?? 'Failed to create issue link.' };
      }
    }
  );

  handleSecureIpc('jira:deleteIssueLink', async (_event, linkId: string) => {
    try {
      const { client } = getLiveClient();
      await client.deleteIssueLink(linkId);
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message ?? 'Failed to remove issue link.' };
    }
  });

  handleSecureIpc('jira:updateIssue', async (_event, issueKey: string, patch: Partial<Issue>) => {
    try {
      const { client } = getLiveClient();
      await client.updateIssue(issueKey, patch);
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message ?? 'Update issue failed.' };
    }
  });

  handleSecureIpc(
    'jira:addComment',
    async (_event, issueKey: string, bodyText: string, isInternal?: boolean, bodyAdf?: AdfDocument) => {
      try {
        const { client } = getLiveClient();
        const comment = await client.addComment(issueKey, bodyText, isInternal, bodyAdf);
        return { ok: true, comment };
      } catch (err: any) {
        return { ok: false, error: err?.message ?? 'Add comment failed.' };
      }
    }
  );

  handleSecureIpc(
    'jira:addIssueAttachments',
    async (_event, issueKey: string, files: AttachmentUploadInput[]) => {
      try {
        const { client } = getLiveClient();
        const attachments = await client.uploadIssueAttachments(issueKey, files);
        return { ok: true, attachments };
      } catch (err: any) {
        return {
          ok: false,
          attachments: [],
          error: err?.message ?? 'Attachment upload failed.',
        };
      }
    }
  );

  handleSecureIpc(
    'jira:deleteIssueAttachment',
    async (_event, attachmentId: string) => {
      try {
        const { client } = getLiveClient();
        await client.deleteIssueAttachment(attachmentId);
        return { ok: true };
      } catch (err: any) {
        return { ok: false, error: err?.message ?? 'Failed to delete attachment.' };
      }
    }
  );

  handleSecureIpc(
    'jira:getAttachmentContent',
    async (_event, targetUrl: string, fallbackMimeType?: string) => {
      try {
        const { client } = getLiveClient();
        const res = await client.fetchAttachmentBytes(targetUrl, fallbackMimeType, 25 * 1024 * 1024);
        return {
          ok: true,
          base64: Buffer.from(res.bytes).toString('base64'),
          mimeType: res.mimeType,
          byteLength: res.bytes.byteLength,
        };
      } catch (err: any) {
        return {
          ok: false,
          error: err?.message ?? 'Failed to load attachment preview.',
        };
      }
    }
  );

  handleSecureIpc(
    'jira:saveAttachmentFile',
    async (
      _event,
      input: {
        filename: string;
        contentUrl?: string;
        base64?: string;
        mimeType?: string;
      }
    ) => {
      try {
        const safeName = path.basename(input.filename || 'attachment').replace(/[<>:"/\\|?*]/g, '_');
        const saveRes = mainWindow
          ? await dialog.showSaveDialog(mainWindow, { defaultPath: safeName })
          : await dialog.showSaveDialog({ defaultPath: safeName });
        if (saveRes.canceled || !saveRes.filePath) {
          return { ok: false, canceled: true };
        }

        let fileBytes: Buffer;
        if (input.base64) {
          fileBytes = Buffer.from(input.base64, 'base64');
        } else if (input.contentUrl) {
          const { client } = getLiveClient();
          const downloaded = await client.fetchAttachmentBytes(
            input.contentUrl,
            input.mimeType,
            100 * 1024 * 1024
          );
          fileBytes = Buffer.from(downloaded.bytes);
        } else {
          return { ok: false, error: 'No attachment content available to save.' };
        }

        fs.writeFileSync(saveRes.filePath, fileBytes);
        return { ok: true, filePath: saveRes.filePath };
      } catch (err: any) {
        return { ok: false, error: err?.message ?? 'Failed to save attachment.' };
      }
    }
  );

  handleSecureIpc(
    'jira:addWorklog',
    async (
      _event,
      issueKey: string,
      timeSpentSeconds: number,
      comment: string,
      startedIso?: string
    ) => {
      try {
        const { client } = getLiveClient();
        const worklog = await client.addWorklog(issueKey, timeSpentSeconds, comment, startedIso);
        return { ok: true, worklog };
      } catch (err: any) {
        return { ok: false, error: err?.message ?? 'Add worklog failed.' };
      }
    }
  );

  handleSecureIpc(
    'jira:updateWorklog',
    async (
      _event,
      issueKey: string,
      worklogId: string,
      timeSpentSeconds: number,
      comment: string,
      startedIso?: string
    ) => {
      try {
        const { client } = getLiveClient();
        const worklog = await client.updateWorklog(
          issueKey,
          worklogId,
          timeSpentSeconds,
          comment,
          startedIso
        );
        return { ok: true, worklog };
      } catch (err: any) {
        return { ok: false, error: err?.message ?? 'Update worklog failed.' };
      }
    }
  );

  handleSecureIpc('jira:deleteWorklog', async (_event, issueKey: string, worklogId: string) => {
    try {
      const { client } = getLiveClient();
      await client.deleteWorklog(issueKey, worklogId);
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message ?? 'Delete worklog failed.' };
    }
  });

  handleSecureIpc(
    'jira:answerApproval',
    async (_event, issueKey: string, approvalId: string, decision: 'approve' | 'decline') => {
      try {
        const { client } = getLiveClient();
        await client.answerApproval(issueKey, approvalId, decision);
        return { ok: true };
      } catch (err: any) {
        return { ok: false, error: err?.message ?? 'Approval action failed.' };
      }
    }
  );

  handleSecureIpc(
    'jira:getQueueIssues',
    async (_event, serviceDeskId: string, queueId: string, maxResults = 100, start = 0) => {
      try {
        const { client } = getLiveClient();
        const res = await client.getQueueIssues(serviceDeskId, queueId, maxResults, start);
        return { ok: true, ...res };
      } catch (err: any) {
        return {
          ok: false,
          issues: [],
          total: 0,
          isLastPage: true,
          error: err?.message ?? 'Failed to fetch queue requests.',
        };
      }
    }
  );

  handleSecureIpc('jira:refreshQueues', async (_event, serviceDeskId?: string) => {
    try {
      const { client } = getLiveClient();
      const res = await client.getServiceDeskQueues(serviceDeskId);
      return { ok: true, queues: res.queues };
    } catch (err: any) {
      return { ok: false, queues: [], error: err?.message ?? 'Failed to refresh service queues.' };
    }
  });

  handleSecureIpc('jira:moveIssuesToSprint', async (_event, sprintId: string, issueKeys: string[]) => {
    try {
      const { client } = getLiveClient();
      await client.moveIssuesToSprint(sprintId, issueKeys);
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message ?? 'Move to sprint failed.' };
    }
  });

  handleSecureIpc('jira:moveIssuesToBacklog', async (_event, issueKeys: string[]) => {
    try {
      const { client } = getLiveClient();
      await client.moveIssuesToBacklog(issueKeys);
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message ?? 'Move to backlog failed.' };
    }
  });

  handleSecureIpc(
    'jira:createSprint',
    async (
      _event,
      input: { boardId: string; name: string; goal?: string; startDate?: string; endDate?: string }
    ) => {
      try {
        const { client } = getLiveClient();
        const sprint = await client.createSprint(input);
        return { ok: true, sprint };
      } catch (err: any) {
        return { ok: false, error: err?.message ?? 'Create sprint failed.' };
      }
    }
  );

  handleSecureIpc(
    'jira:updateSprint',
    async (
      _event,
      sprintId: string,
      patch: {
        name?: string;
        state?: 'active' | 'closed' | 'future';
        goal?: string;
        startDate?: string;
        endDate?: string;
      }
    ) => {
      try {
        const { client } = getLiveClient();
        const sprint = await client.updateSprint(sprintId, patch);
        return { ok: true, sprint };
      } catch (err: any) {
        return { ok: false, error: err?.message ?? 'Update sprint failed.' };
      }
    }
  );

  handleSecureIpc(
    'jira:getBoardIssues',
    async (_event, boardId: string, activeSprintId?: string, maxResults = 200) => {
      try {
        const { client } = getLiveClient();
        const issues = await client.getBoardIssues(boardId, activeSprintId, maxResults);
        return { ok: true, issues };
      } catch (err: any) {
        return { ok: false, issues: [], error: err?.message ?? 'Failed to fetch board issues.' };
      }
    }
  );

  handleSecureIpc(
    'jira:createFilter',
    async (
      _event,
      input: { name: string; jql: string; description?: string; favourite?: boolean }
    ) => {
      try {
        const { client } = getLiveClient();
        const filter = await client.createSavedFilter(input);
        return { ok: true, filter };
      } catch (err: any) {
        return { ok: false, error: err?.message ?? 'Failed to create Jira saved filter.' };
      }
    }
  );

  handleSecureIpc(
    'jira:setFilterFavourite',
    async (_event, filterId: string, favourite: boolean) => {
      try {
        const { client } = getLiveClient();
        await client.setFilterFavourite(filterId, favourite);
        return { ok: true };
      } catch (err: any) {
        return { ok: false, error: err?.message ?? 'Failed to update filter favourite status.' };
      }
    }
  );

  handleSecureIpc('jira:deleteFilter', async (_event, filterId: string) => {
    try {
      const { client } = getLiveClient();
      await client.deleteSavedFilter(filterId);
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message ?? 'Failed to delete Jira saved filter.' };
    }
  });

  handleSecureIpc(
    'jira:createSubtask',
    async (_event, parentKey: string, projectKey: string, summary: string) => {
      try {
        const { client } = getLiveClient();
        const subtask = await client.createSubtask(parentKey, projectKey, summary);
        return { ok: true, subtask };
      } catch (err: any) {
        return { ok: false, error: err?.message ?? 'Create subtask failed.' };
      }
    }
  );

  handleSecureIpc(
    'jira:updateIssueAssets',
    async (
      _event,
      issueKey: string,
      fieldKey: string | undefined,
      assetIds: string[],
      workspaceId?: string
    ) => {
      try {
        const { client, connection } = getLiveClient();
        const issue = await client.updateIssueAssets(
          issueKey,
          fieldKey,
          assetIds,
          workspaceId || connection.assetsWorkspaceId
        );
        return { ok: true, issue };
      } catch (err: any) {
        return { ok: false, error: err?.message ?? 'Failed to update linked assets.' };
      }
    }
  );

  handleSecureIpc('jira:listDashboards', async () => {
    try {
      const { client } = getLiveClient();
      const dashboards = await client.listDashboards();
      return { ok: true, dashboards };
    } catch (err: any) {
      return { ok: false, dashboards: [], error: err?.message ?? 'Failed to list Jira dashboards.' };
    }
  });

  handleSecureIpc(
    'jira:importDashboard',
    async (_event, dashboardId: string, summary?: JiraDashboardSummary) => {
      try {
        const { client } = getLiveClient();
        const dashboard = await client.importDashboard(dashboardId, summary);
        return { ok: true, dashboard };
      } catch (err: any) {
        return { ok: false, error: err?.message ?? 'Failed to import Jira dashboard.' };
      }
    }
  );

  handleSecureIpc(
    'jira:searchAssetsAql',
    async (
      _event,
      aql: string,
      workspaceId?: string,
      startAt = 0,
      maxResults = 100,
      fallbackSchemaId?: string
    ) => {
      try {
        const { client, connection } = getLiveClient();
        const wsId = workspaceId || connection.assetsWorkspaceId;
        if (!wsId) {
          return {
            ok: false,
            objects: [],
            total: 0,
            startAt: 0,
            isLast: true,
            error: 'No Assets Workspace ID configured.',
          };
        }
        return await client.searchAssetsAql(wsId, aql, startAt, maxResults, fallbackSchemaId);
      } catch (err: any) {
        return {
          ok: false,
          objects: [],
          total: 0,
          startAt: 0,
          isLast: true,
          error: err?.message ?? 'AQL search failed.',
        };
      }
    }
  );

  handleSecureIpc(
    'jira:searchAssetsBySerial',
    async (_event, query: string, workspaceId?: string, schemaId?: string) => {
      try {
        const { client, connection } = getLiveClient();
        const wsId = workspaceId || connection.assetsWorkspaceId;
        if (!wsId) {
          return {
            ok: false,
            objects: [],
            total: 0,
            startAt: 0,
            isLast: true,
            error: 'No Assets Workspace ID configured.',
          };
        }
        return await client.searchAssetsBySerial(wsId, query, schemaId);
      } catch (err: any) {
        return {
          ok: false,
          objects: [],
          total: 0,
          startAt: 0,
          isLast: true,
          error: err?.message ?? 'Serial number search failed.',
        };
      }
    }
  );

  handleSecureIpc(
    'jira:searchAssetReferenceObjects',
    async (_event, req: AssetReferenceSearchRequest) => {
      try {
        const { client, connection } = getLiveClient();
        const wsId = req.workspaceId || connection.assetsWorkspaceId;
        if (!wsId) {
          return {
            ok: false,
            options: [],
            total: 0,
            isLast: true,
            error: 'No Assets Workspace ID configured.',
          };
        }
        return await client.searchAssetReferenceObjects(wsId, req);
      } catch (err: any) {
        return {
          ok: false,
          options: [],
          total: 0,
          isLast: true,
          error: err?.message ?? 'Failed to load linked objects.',
        };
      }
    }
  );

  handleSecureIpc(
    'jira:getAssetConnectedIssues',
    async (_event, objectId: string, workspaceId?: string) => {
      try {
        const { client, connection } = getLiveClient();
        const wsId = workspaceId || connection.assetsWorkspaceId;
        if (!wsId) return { ok: false, issueKeys: [], error: 'No Assets Workspace ID configured.' };
        const issueKeys = await client.getAssetConnectedTickets(wsId, objectId);
        return { ok: true, issueKeys };
      } catch (err: any) {
        return { ok: false, issueKeys: [], error: err?.message ?? 'Failed to load connected tickets.' };
      }
    }
  );

  handleSecureIpc(
    'jira:getObjectTypeAttributes',
    async (_event, objectTypeId: string, workspaceId?: string, schemaId?: string) => {
      try {
        const { client, connection } = getLiveClient();
        const wsId = workspaceId || connection.assetsWorkspaceId;
        if (!wsId) {
          return { ok: false, attributes: [], error: 'No Assets Workspace ID configured.' };
        }
        const attributes = await client.getObjectTypeAttributes(wsId, objectTypeId, schemaId);
        return { ok: true, attributes };
      } catch (err: any) {
        return {
          ok: false,
          attributes: [],
          error: err?.message ?? 'Failed to load object type attributes.',
        };
      }
    }
  );

  handleSecureIpc(
    'jira:getAssetObjectFull',
    async (_event, objectId: string, workspaceId?: string) => {
      try {
        const { client, connection } = getLiveClient();
        const wsId = workspaceId || connection.assetsWorkspaceId;
        if (!wsId) return { ok: false, error: 'No Assets Workspace ID configured.' };
        const res = await client.getAssetObjectFull(wsId, objectId);
        return { ok: true, object: res.object, attributes: res.attributes };
      } catch (err: any) {
        return { ok: false, error: err?.message ?? 'Failed to load asset details.' };
      }
    }
  );

  handleSecureIpc(
    'jira:updateAssetAttribute',
    async (
      _event,
      input: {
        objectId: string;
        objectTypeId: string;
        attributeId: string;
        values: string[];
        workspaceId?: string;
      }
    ) => {
      try {
        const { client, connection } = getLiveClient();
        const wsId = input.workspaceId || connection.assetsWorkspaceId;
        if (!wsId) return { ok: false, error: 'No Assets Workspace ID configured.' };
        const object = await client.updateAssetAttribute(
          wsId,
          input.objectId,
          input.objectTypeId,
          input.attributeId,
          input.values
        );
        return { ok: true, object };
      } catch (err: any) {
        return { ok: false, error: err?.message ?? 'Failed to update asset attribute.' };
      }
    }
  );

  handleSecureIpc(
    'jira:createAssetObject',
    async (_event, input: CreateAssetInput, workspaceId?: string) => {
      try {
        const { client, connection } = getLiveClient();
        const wsId = workspaceId || connection.assetsWorkspaceId;
        if (!wsId) return { ok: false, error: 'No Assets Workspace ID configured.' };
        const object = await client.createAssetObject(wsId, input);
        return { ok: true, object };
      } catch (err: any) {
        return { ok: false, error: err?.message ?? 'Create asset failed.' };
      }
    }
  );

  handleSecureIpc(
    'jira:updateAssetObject',
    async (_event, objectId: string, patch: Record<string, unknown>, workspaceId?: string) => {
      try {
        const { client, connection } = getLiveClient();
        const wsId = workspaceId || connection.assetsWorkspaceId;
        if (!wsId) return { ok: false, error: 'No Assets Workspace ID configured.' };
        await client.updateAssetObject(wsId, objectId, patch);
        return { ok: true };
      } catch (err: any) {
        return { ok: false, error: err?.message ?? 'Update asset failed.' };
      }
    }
  );

  handleSecureIpc(
    'jira:deleteAssetObject',
    async (_event, objectId: string, workspaceId?: string) => {
      try {
        const { client, connection } = getLiveClient();
        const wsId = workspaceId || connection.assetsWorkspaceId;
        if (!wsId) return { ok: false, error: 'No Assets Workspace ID configured.' };
        await client.deleteAssetObject(wsId, objectId);
        return { ok: true };
      } catch (err: any) {
        return { ok: false, error: err?.message ?? 'Delete asset failed.' };
      }
    }
  );

  handleSecureIpc(
    'jira:getAssetHistory',
    async (_event, objectId: string, workspaceId?: string) => {
      try {
        const { client, connection } = getLiveClient();
        const wsId = workspaceId || connection.assetsWorkspaceId;
        if (!wsId) return { ok: false, entries: [], error: 'No Assets Workspace ID configured.' };
        const entries = await client.getAssetHistory(wsId, objectId);
        return { ok: true, entries };
      } catch (err: any) {
        return { ok: false, entries: [], error: err?.message ?? 'Failed to fetch asset history.' };
      }
    }
  );

  handleSecureIpc(
    'jira:getAssetAttachments',
    async (_event, objectId: string, workspaceId?: string) => {
      try {
        const { client, connection } = getLiveClient();
        const wsId = workspaceId || connection.assetsWorkspaceId;
        if (!wsId) {
          return { ok: false, attachments: [], error: 'No Assets Workspace ID configured.' };
        }
        const attachments = await client.getAssetAttachments(wsId, objectId);
        return { ok: true, attachments };
      } catch (err: any) {
        return {
          ok: false,
          attachments: [],
          error: err?.message ?? 'Failed to fetch asset attachments.',
        };
      }
    }
  );

  handleSecureIpc(
    'jira:pollUpdates',
    async (_event, req: LiveWatchPollRequest) => {
      try {
        const { client } = getLiveClient();
        const res = await client.pollUpdates(req);
        return {
          ok: true,
          issues: res.issues,
          checkedAt: res.checkedAt,
          evaluatedQueueIds: res.evaluatedQueueIds,
        };
      } catch (err: any) {
        return {
          ok: false,
          issues: [],
          checkedAt: new Date().toISOString(),
          error: err?.message ?? 'Live update check failed.',
        };
      }
    }
  );

  handleSecureIpc('updater:getState', (): AppUpdateState => {
    return getUpdaterManager().getState();
  });

  handleSecureIpc('updater:check', async (): Promise<AppUpdateState> => {
    return getUpdaterManager().checkForUpdates();
  });

  handleSecureIpc('updater:download', async (): Promise<AppUpdateState> => {
    return getUpdaterManager().downloadUpdate();
  });

  handleSecureIpc('updater:install', async (): Promise<{ ok: boolean; error?: string }> => {
    return getUpdaterManager().installUpdate();
  });

  handleSecureIpc('updater:openReleasePage', async (): Promise<void> => {
    await getUpdaterManager().openReleasePage();
  });
}

function getUpdaterManager(): AppUpdaterManager {
  if (updaterManager) return updaterManager;
  updaterManager = new AppUpdaterManager({
    getAppVersion: () => app.getVersion(),
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath || '',
    downloadsDir: app.getPath('downloads'),
    fetchImpl: electronFetch,
    getSession: () => getJiraApiSession(),
    emitState: (state) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('updater:state-changed', state);
      }
    },
    beforeQuitAndInstall: () => {
      isQuitting = true;
      destroySystemTray();
    },
  });
  return updaterManager;
}

if (process.platform === 'win32') {
  app.setAppUserModelId('com.jiradesktop.app');
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showAndFocusMainWindow();
  });

  app.on('before-quit', () => {
    isQuitting = true;
    persistWindowBoundsNow();
  });

  app.whenReady().then(async () => {
    session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
      callback(permission === 'clipboard-sanitized-write');
    });
    session.defaultSession.setPermissionCheckHandler((_webContents, permission) => {
      return permission === 'clipboard-sanitized-write';
    });

    const initialCfg = readConfigFile();
    await applyProxyConfig(initialCfg.preferences.proxy);
    registerIpcHandlers();
    if (process.platform === 'darwin') {
      setupApplicationMenu();
      if (!app.isPackaged && app.dock) {
        const iconPath = resolveAppIconPath();
        if (iconPath) {
          app.dock.setIcon(iconPath);
        }
      }
    }
    createWindow();
    if (initialCfg.preferences.minimizeToTray) {
      ensureSystemTray();
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      } else {
        showAndFocusMainWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    const cfg = readConfigFile();
    if (shouldQuitOnWindowAllClosed(process.platform, Boolean(cfg.preferences.minimizeToTray), isQuitting)) {
      app.quit();
    }
  });
}
