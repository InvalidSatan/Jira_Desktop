import { app, BrowserWindow, dialog, ipcMain, Notification, safeStorage, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { JiraCloudClient, normalizeSiteUrl } from './jiraCloudClient';
import { DEFAULT_LIVE_WATCH, normalizeLiveWatch } from '../src/shared/liveWatchConfig';
import type {
  ActiveTimer,
  AdfDocument,
  AppConfigSnapshot,
  AppPreferences,
  AssetReferenceSearchRequest,
  AttachmentUploadInput,
  CreateAssetInput,
  CreateIssueInput,
  DesktopNotificationPayload,
  ImportedDashboard,
  Issue,
  JiraConnectionConfig,
  JiraDashboardSummary,
  LiveWatchPollRequest,
  SavedAssetSearch,
  SavedFilter,
  UserRef,
  WorkspaceMode,
} from '../src/shared/types';

interface StoredConfigFile {
  preferences: AppPreferences;
  connection: JiraConnectionConfig | null;
  workspaceMode: WorkspaceMode;
  savedAssetSearches?: SavedAssetSearch[];
  savedFilters?: SavedFilter[];
  activeTimer?: ActiveTimer | null;
}

interface StoredSecretFile {
  encryptedBase64?: string;
  plainFallback?: string;
}

const DEFAULT_PREFERENCES: AppPreferences = {
  theme: 'dark',
  accent: 'cobalt',
  density: 'comfortable',
  autoRefreshMinutes: 5,
  sidebarCollapsed: false,
  liveWatch: { ...DEFAULT_LIVE_WATCH },
};

let mainWindow: BrowserWindow | null = null;
let cachedConfig: StoredConfigFile | null = null;
let cachedDashboards: ImportedDashboard[] | null = null;
let cachedLiveClient: {
  fingerprint: string;
  client: JiraCloudClient;
  connection: JiraConnectionConfig;
} | null = null;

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

    const normalized: StoredConfigFile = {
      preferences: {
        ...DEFAULT_PREFERENCES,
        ...(parsed.preferences ?? {}),
        liveWatch: normalizeLiveWatch(parsed.preferences?.liveWatch),
      },
      connection: parsed.connection ?? null,
      workspaceMode: parsed.workspaceMode === 'live' ? 'live' : 'demo',
      savedAssetSearches: Array.isArray(parsed.savedAssetSearches) ? parsed.savedAssetSearches : [],
      savedFilters: Array.isArray(parsed.savedFilters) ? parsed.savedFilters : [],
      activeTimer: parsed.activeTimer ?? null,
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
      workspaceMode: 'demo',
      savedAssetSearches: [],
      savedFilters: [],
      activeTimer: null,
    };
    return cachedConfig;
  }
}

function writeAtomicJson(targetPath: string, data: unknown): void {
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });
  const payload = JSON.stringify(data, null, 2);
  const tmpPath = `${targetPath}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmpPath, payload, 'utf8');
    fs.renameSync(tmpPath, targetPath);
  } catch {
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
    fs.writeFileSync(targetPath, payload, 'utf8');
  }
}

function saveEncryptedToken(token: string, allowPlaintextFallback = false): void {
  if (safeStorage.isEncryptionAvailable()) {
    const encrypted = safeStorage.encryptString(token);
    writeAtomicJson(getSecretPath(), { encryptedBase64: encrypted.toString('base64') } satisfies StoredSecretFile);
  } else {
    if (!allowPlaintextFallback) {
      throw new Error(
        'OS credential encryption (safeStorage) is unavailable. Confirm plaintext fallback before saving your API token.'
      );
    }
    writeAtomicJson(getSecretPath(), { plainFallback: token } satisfies StoredSecretFile);
  }
}

function readEncryptedToken(): string | null {
  try {
    const raw = fs.readFileSync(getSecretPath(), 'utf8');
    const parsed = JSON.parse(raw) as StoredSecretFile;
    if (parsed.encryptedBase64 && safeStorage.isEncryptionAvailable()) {
      return safeStorage.decryptString(Buffer.from(parsed.encryptedBase64, 'base64'));
    }
    return parsed.plainFallback ?? null;
  } catch {
    return null;
  }
}

function deleteEncryptedToken(): void {
  try {
    fs.unlinkSync(getSecretPath());
  } catch {
    // ignore missing file
  }
}

function invalidateLiveClient(): void {
  cachedLiveClient = null;
}

function buildClientFingerprint(connection: JiraConnectionConfig, token: string): string {
  return JSON.stringify([
    connection.siteUrl,
    connection.email,
    token,
    connection.assetsWorkspaceId ?? '',
    connection.cloudId ?? '',
  ]);
}

function getLiveClient(): { client: JiraCloudClient; connection: JiraConnectionConfig } {
  const cfg = readConfigFile();
  const token = readEncryptedToken();
  if (!cfg.connection || !token) {
    throw new Error('No live Jira Cloud connection configured. Please connect in Connections.');
  }
  const fingerprint = buildClientFingerprint(cfg.connection, token);
  if (cachedLiveClient && cachedLiveClient.fingerprint === fingerprint) {
    return {
      client: cachedLiveClient.client,
      connection: cfg.connection,
    };
  }
  const client = new JiraCloudClient({
    siteUrl: cfg.connection.siteUrl,
    email: cfg.connection.email,
    apiToken: token,
    assetsWorkspaceId: cfg.connection.assetsWorkspaceId,
    cloudId: cfg.connection.cloudId,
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

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1100,
    minHeight: 700,
    frame: false,
    backgroundColor: '#0B0D12',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('window:maximized-changed', true);
  });

  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('window:maximized-changed', false);
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const allowedDev = Boolean(devUrl && url.startsWith(devUrl));
    const allowedProd = Boolean(!devUrl && url.startsWith('file://'));
    if (!allowedDev && !allowedProd) {
      event.preventDefault();
      if (url.startsWith('https://') || url.startsWith('http://')) {
        void shell.openExternal(url);
      }
    }
  });

  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

function registerIpcHandlers(): void {
  ipcMain.handle('window:minimize', () => {
    mainWindow?.minimize();
  });

  ipcMain.handle('window:maximize', () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });

  ipcMain.handle('window:close', () => {
    mainWindow?.close();
  });

  ipcMain.handle('window:isMaximized', () => {
    return mainWindow?.isMaximized() ?? false;
  });

  ipcMain.handle('app:openExternal', async (_event, url: string) => {
    if (typeof url === 'string' && (url.startsWith('https://') || url.startsWith('http://'))) {
      await shell.openExternal(url);
    }
  });

  ipcMain.handle('app:getVersion', () => {
    return app.getVersion();
  });

  ipcMain.handle(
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
          if (mainWindow) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.show();
            mainWindow.focus();
            if (payload.issueKey) {
              mainWindow.webContents.send('app:notification-clicked', payload.issueKey);
            }
          }
        });
        notif.show();
        return true;
      } catch {
        return false;
      }
    }
  );

  ipcMain.handle('config:get', (): AppConfigSnapshot => {
    const cfg = readConfigFile();
    const hasToken = Boolean(readEncryptedToken());
    return {
      preferences: cfg.preferences,
      connection: cfg.connection ? { ...cfg.connection, hasStoredToken: hasToken } : null,
      workspaceMode: cfg.workspaceMode,
      dpapiAvailable: safeStorage.isEncryptionAvailable(),
      importedDashboards: readDashboardsCache(),
      savedAssetSearches: cfg.savedAssetSearches ?? [],
      savedFilters: cfg.savedFilters ?? [],
      activeTimer: cfg.activeTimer ?? null,
    };
  });

  ipcMain.handle('config:savePreferences', (_event, prefs: AppPreferences) => {
    const cfg = readConfigFile();
    writeConfigFile({
      ...cfg,
      preferences: {
        ...DEFAULT_PREFERENCES,
        ...prefs,
        liveWatch: normalizeLiveWatch(prefs?.liveWatch),
      },
    });
  });

  ipcMain.handle('config:saveWorkspaceMode', (_event, mode: WorkspaceMode) => {
    const cfg = readConfigFile();
    writeConfigFile({
      ...cfg,
      workspaceMode: mode === 'live' ? 'live' : 'demo',
    });
  });

  ipcMain.handle('config:saveImportedDashboards', (_event, dashboards: ImportedDashboard[]) => {
    writeDashboardsCache(Array.isArray(dashboards) ? dashboards : []);
  });

  ipcMain.handle('config:saveAssetSearches', (_event, searches: SavedAssetSearch[]) => {
    const cfg = readConfigFile();
    writeConfigFile({
      ...cfg,
      savedAssetSearches: Array.isArray(searches) ? searches : [],
    });
  });

  ipcMain.handle('config:saveFilters', (_event, filters: SavedFilter[]) => {
    const cfg = readConfigFile();
    writeConfigFile({
      ...cfg,
      savedFilters: Array.isArray(filters) ? filters : [],
    });
  });

  ipcMain.handle('config:saveActiveTimer', (_event, timer: ActiveTimer | null) => {
    const cfg = readConfigFile();
    writeConfigFile({
      ...cfg,
      activeTimer: timer ?? null,
    });
  });

  ipcMain.handle(
    'config:saveConnection',
    (
      _event,
      input: {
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
      if (input.apiToken && input.apiToken.trim().length > 0) {
        saveEncryptedToken(input.apiToken.trim(), Boolean(input.allowPlaintextFallback));
      }
      const nextConnection: JiraConnectionConfig = {
        siteUrl: normalizeSiteUrl(input.siteUrl),
        email: input.email.trim(),
        assetsWorkspaceId: input.assetsWorkspaceId?.trim() || undefined,
        cloudId: input.cloudId?.trim() || undefined,
        connectedUser: input.connectedUser ?? cfg.connection?.connectedUser,
        lastSyncedAt: cfg.connection?.lastSyncedAt,
        hasStoredToken: Boolean(input.apiToken?.trim() || readEncryptedToken()),
      };
      writeConfigFile({
        ...cfg,
        connection: nextConnection,
      });
      invalidateLiveClient();
      return nextConnection;
    }
  );

  ipcMain.handle('config:clearConnection', () => {
    const cfg = readConfigFile();
    writeConfigFile({
      ...cfg,
      connection: null,
      workspaceMode: 'demo',
    });
    deleteEncryptedToken();
    invalidateLiveClient();
  });

  ipcMain.handle(
    'jira:testConnection',
    async (
      _event,
      input: { siteUrl: string; email: string; apiToken?: string; assetsWorkspaceId?: string }
    ) => {
      const token = input.apiToken?.trim() || readEncryptedToken();
      if (!token) {
        return { ok: false, error: 'Please enter a Jira Cloud API token.' };
      }
      const client = new JiraCloudClient({
        siteUrl: input.siteUrl,
        email: input.email,
        apiToken: token,
        assetsWorkspaceId: input.assetsWorkspaceId,
      });
      return client.testConnection();
    }
  );

  ipcMain.handle('jira:syncWorkspace', async () => {
    try {
      const { client, connection } = getLiveClient();
      const result = await client.syncWorkspace();
      if (result.ok) {
        const discovered = client.getDiscoveredMetadata();
        const cfg = readConfigFile();
        const nextConnection: JiraConnectionConfig = {
          ...connection,
          cloudId: discovered.cloudId ?? connection.cloudId,
          assetsWorkspaceId: discovered.assetsWorkspaceId ?? connection.assetsWorkspaceId,
          connectedUser: result.user ?? connection.connectedUser,
          lastSyncedAt: new Date().toISOString(),
        };
        writeConfigFile({
          ...cfg,
          connection: nextConnection,
        });
        if (cachedLiveClient && cachedLiveClient.client === client) {
          const token = readEncryptedToken();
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

  ipcMain.handle(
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

  ipcMain.handle('jira:getIssueFull', async (_event, issueKey: string) => {
    try {
      const { client } = getLiveClient();
      const res = await client.getIssueFull(issueKey);
      return { ok: true, issue: res.issue, assignableUsers: res.assignableUsers };
    } catch (err: any) {
      return { ok: false, error: err?.message ?? 'Failed to load issue details.' };
    }
  });

  ipcMain.handle(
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

  ipcMain.handle(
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

  ipcMain.handle('jira:searchUsers', async (_event, query?: string) => {
    try {
      const { client } = getLiveClient();
      const users = await client.searchUsers(query);
      return { ok: true, users };
    } catch (err: any) {
      return { ok: false, users: [], error: err?.message ?? 'Failed to search users.' };
    }
  });

  ipcMain.handle('jira:getTransitions', async (_event, issueKey: string) => {
    try {
      const { client } = getLiveClient();
      const transitions = await client.getTransitions(issueKey);
      return { ok: true, transitions };
    } catch (err: any) {
      return { ok: false, transitions: [], error: err?.message ?? 'Failed to load transitions.' };
    }
  });

  ipcMain.handle(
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

  ipcMain.handle('jira:createIssue', async (_event, input: CreateIssueInput) => {
    try {
      const { client } = getLiveClient();
      const issue = await client.createIssue(input);
      return { ok: true, issue };
    } catch (err: any) {
      return { ok: false, error: err?.message ?? 'Create issue failed.' };
    }
  });

  ipcMain.handle('jira:getProjectCreateMeta', async (_event, projectKey: string) => {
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

  ipcMain.handle(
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

  ipcMain.handle('jira:getWatchers', async (_event, issueKey: string) => {
    try {
      const { client } = getLiveClient();
      const watchers = await client.getWatchers(issueKey);
      return { ok: true, watchers };
    } catch (err: any) {
      return { ok: false, error: err?.message ?? 'Failed to load watchers.' };
    }
  });

  ipcMain.handle('jira:setWatching', async (_event, issueKey: string, watch: boolean) => {
    try {
      const { client } = getLiveClient();
      const watchers = await client.setWatching(issueKey, watch);
      return { ok: true, watchers };
    } catch (err: any) {
      return { ok: false, error: err?.message ?? 'Failed to update watch status.' };
    }
  });

  ipcMain.handle('jira:getIssueLinkTypes', async () => {
    try {
      const { client } = getLiveClient();
      const linkTypes = await client.getIssueLinkTypes();
      return { ok: true, linkTypes };
    } catch (err: any) {
      return { ok: false, linkTypes: [], error: err?.message ?? 'Failed to load link types.' };
    }
  });

  ipcMain.handle(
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

  ipcMain.handle('jira:deleteIssueLink', async (_event, linkId: string) => {
    try {
      const { client } = getLiveClient();
      await client.deleteIssueLink(linkId);
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message ?? 'Failed to remove issue link.' };
    }
  });

  ipcMain.handle('jira:updateIssue', async (_event, issueKey: string, patch: Partial<Issue>) => {
    try {
      const { client } = getLiveClient();
      await client.updateIssue(issueKey, patch);
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message ?? 'Update issue failed.' };
    }
  });

  ipcMain.handle(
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

  ipcMain.handle(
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

  ipcMain.handle(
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

  ipcMain.handle(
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

  ipcMain.handle(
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

  ipcMain.handle(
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

  ipcMain.handle(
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

  ipcMain.handle('jira:deleteWorklog', async (_event, issueKey: string, worklogId: string) => {
    try {
      const { client } = getLiveClient();
      await client.deleteWorklog(issueKey, worklogId);
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message ?? 'Delete worklog failed.' };
    }
  });

  ipcMain.handle(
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

  ipcMain.handle(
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

  ipcMain.handle('jira:refreshQueues', async (_event, serviceDeskId?: string) => {
    try {
      const { client } = getLiveClient();
      const res = await client.getServiceDeskQueues(serviceDeskId);
      return { ok: true, queues: res.queues };
    } catch (err: any) {
      return { ok: false, queues: [], error: err?.message ?? 'Failed to refresh service queues.' };
    }
  });

  ipcMain.handle('jira:moveIssuesToSprint', async (_event, sprintId: string, issueKeys: string[]) => {
    try {
      const { client } = getLiveClient();
      await client.moveIssuesToSprint(sprintId, issueKeys);
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message ?? 'Move to sprint failed.' };
    }
  });

  ipcMain.handle('jira:moveIssuesToBacklog', async (_event, issueKeys: string[]) => {
    try {
      const { client } = getLiveClient();
      await client.moveIssuesToBacklog(issueKeys);
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message ?? 'Move to backlog failed.' };
    }
  });

  ipcMain.handle(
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

  ipcMain.handle(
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

  ipcMain.handle(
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

  ipcMain.handle(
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

  ipcMain.handle(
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

  ipcMain.handle('jira:deleteFilter', async (_event, filterId: string) => {
    try {
      const { client } = getLiveClient();
      await client.deleteSavedFilter(filterId);
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message ?? 'Failed to delete Jira saved filter.' };
    }
  });

  ipcMain.handle(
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

  ipcMain.handle(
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

  ipcMain.handle('jira:listDashboards', async () => {
    try {
      const { client } = getLiveClient();
      const dashboards = await client.listDashboards();
      return { ok: true, dashboards };
    } catch (err: any) {
      return { ok: false, dashboards: [], error: err?.message ?? 'Failed to list Jira dashboards.' };
    }
  });

  ipcMain.handle(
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

  ipcMain.handle(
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

  ipcMain.handle(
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

  ipcMain.handle(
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

  ipcMain.handle(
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

  ipcMain.handle(
    'jira:getObjectTypeAttributes',
    async (_event, objectTypeId: string, workspaceId?: string) => {
      try {
        const { client, connection } = getLiveClient();
        const wsId = workspaceId || connection.assetsWorkspaceId;
        if (!wsId) {
          return { ok: false, attributes: [], error: 'No Assets Workspace ID configured.' };
        }
        const attributes = await client.getObjectTypeAttributes(wsId, objectTypeId);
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

  ipcMain.handle(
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

  ipcMain.handle(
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

  ipcMain.handle(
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

  ipcMain.handle(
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

  ipcMain.handle(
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

  ipcMain.handle(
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

  ipcMain.handle(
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

  ipcMain.handle(
    'jira:pollUpdates',
    async (_event, req: LiveWatchPollRequest) => {
      try {
        const { client } = getLiveClient();
        const res = await client.pollUpdates(req);
        return { ok: true, issues: res.issues, checkedAt: res.checkedAt };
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
}

if (process.platform === 'win32') {
  app.setAppUserModelId('com.jiradesktop.app');
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    registerIpcHandlers();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
