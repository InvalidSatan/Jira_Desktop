import { createDemoDataset, type DemoDataset } from '../data/demoData';
import { DEFAULT_LIVE_WATCH, normalizeLiveWatch } from '../shared/liveWatchConfig';
import { GITHUB_RELEASES_URL } from '../shared/updateUtils';
import { ASSET_SERIAL_ATTR_REGEX } from '../utils/assetUtils';
import type {
  ActiveTimer,
  AdfDocument,
  AppConfigSnapshot,
  AppPreferences,
  AppUpdateState,
  AssetAttachment,
  AssetHistoryEntry,
  AssetObject,
  AssetReferenceSearchRequest,
  AssetReferenceSearchResponse,
  AssetSearchResponse,
  AssetTypeAttributeDef,
  AttachmentContentResult,
  AttachmentUploadInput,
  ConnectionTestResult,
  CreateAssetInput,
  CreateIssueInput,
  CreateMetaIssueType,
  DesktopNotificationPayload,
  ImportedDashboard,
  Issue,
  IssueAttachment,
  IssueComment,
  IssueDetailField,
  IssueLinkTypeOption,
  IssueTransitionOption,
  IssueWatchersInfo,
  JiraAuthType,
  JiraConnectionConfig,
  JiraDashboardSummary,
  JiraDesktopBridge,
  JsmRequestTypeOption,
  LiveWatchPollRequest,
  LiveWorkspaceSyncResult,
  NavView,
  SaveAttachmentResult,
  SavedAssetSearch,
  SavedFilter,
  ServiceQueue,
  Sprint,
  SubtaskRef,
  UserRef,
  WorklogEntry,
  WorkspaceMode,
  WorkspaceTab,
} from '../shared/types';

const DEMO_STORAGE_KEY = 'jira-desktop-demo-dataset-v1';
const BROWSER_PREFS_KEY = 'jira-desktop-prefs-v1';
const BROWSER_DASHBOARDS_KEY = 'jira-desktop-dashboards-v1';
const BROWSER_ASSET_SEARCHES_KEY = 'jira-desktop-asset-searches-v1';
const BROWSER_SAVED_FILTERS_KEY = 'jira-desktop-saved-filters-v1';
const BROWSER_ACTIVE_TIMER_KEY = 'jira-desktop-active-timer-v1';
const BROWSER_SESSION_TABS_KEY = 'jira-desktop-session-tabs-v1';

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

export function getElectronBridge(): JiraDesktopBridge | null {
  if (typeof window !== 'undefined' && window.jiraDesktop) {
    return window.jiraDesktop;
  }
  return null;
}

export function loadDemoDataset(): DemoDataset {
  try {
    const raw = localStorage.getItem(DEMO_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DemoDataset;
      if (parsed && Array.isArray(parsed.issues) && Array.isArray(parsed.assetObjects)) {
        // Backfill serialNumber on previously persisted demo cache if needed
        parsed.assetObjects = parsed.assetObjects.map((obj) => {
          if (obj.serialNumber) return obj;
          const serialAttr = obj.attributes.find(
            (a) => ASSET_SERIAL_ATTR_REGEX.test(a.name) && a.value.trim().length > 0
          );
          return serialAttr ? { ...obj, serialNumber: serialAttr.value.trim() } : obj;
        });
        return parsed;
      }
    }
  } catch {
    // ignore corrupted local storage
  }
  const fresh = createDemoDataset();
  saveDemoDataset(fresh);
  return fresh;
}

export function saveDemoDataset(dataset: DemoDataset): void {
  try {
    localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(dataset));
  } catch {
    // ignore quota errors
  }
}

export function resetDemoDatasetStorage(): DemoDataset {
  const fresh = createDemoDataset();
  saveDemoDataset(fresh);
  return fresh;
}

export const dataService = {
  async loadInitialConfig(): Promise<AppConfigSnapshot> {
    const bridge = getElectronBridge();
    if (bridge) {
      return bridge.config.get();
    }
    try {
      const rawPrefs = localStorage.getItem(BROWSER_PREFS_KEY);
      const rawParsed = rawPrefs ? JSON.parse(rawPrefs) : {};
      const prefs: AppPreferences = {
        ...DEFAULT_PREFERENCES,
        ...rawParsed,
        liveWatch: normalizeLiveWatch(rawParsed?.liveWatch),
      };
      const rawDash = localStorage.getItem(BROWSER_DASHBOARDS_KEY);
      const importedDashboards = rawDash ? (JSON.parse(rawDash) as ImportedDashboard[]) : [];
      const rawSearches = localStorage.getItem(BROWSER_ASSET_SEARCHES_KEY);
      const savedAssetSearches = rawSearches ? (JSON.parse(rawSearches) as SavedAssetSearch[]) : [];
      const rawFilters = localStorage.getItem(BROWSER_SAVED_FILTERS_KEY);
      const savedFilters = rawFilters ? (JSON.parse(rawFilters) as SavedFilter[]) : [];
      const rawTimer = localStorage.getItem(BROWSER_ACTIVE_TIMER_KEY);
      const activeTimer = rawTimer ? (JSON.parse(rawTimer) as ActiveTimer | null) : null;
      const rawSession = localStorage.getItem(BROWSER_SESSION_TABS_KEY);
      const parsedSession = rawSession
        ? (JSON.parse(rawSession) as {
            tabs?: WorkspaceTab[];
            activeTabId?: string;
            activeView?: NavView;
          })
        : null;
      return {
        preferences: prefs,
        connection: null,
        profiles: [],
        workspaceMode: 'demo',
        dpapiAvailable: false,
        importedDashboards: Array.isArray(importedDashboards) ? importedDashboards : [],
        savedAssetSearches: Array.isArray(savedAssetSearches) ? savedAssetSearches : [],
        savedFilters: Array.isArray(savedFilters) ? savedFilters : [],
        activeTimer: activeTimer && typeof activeTimer.issueKey === 'string' ? activeTimer : null,
        savedTabs: Array.isArray(parsedSession?.tabs) ? parsedSession.tabs : [],
        savedActiveTabId: parsedSession?.activeTabId,
        savedActiveView: parsedSession?.activeView,
      };
    } catch {
      return {
        preferences: DEFAULT_PREFERENCES,
        connection: null,
        profiles: [],
        workspaceMode: 'demo',
        dpapiAvailable: false,
        importedDashboards: [],
        savedAssetSearches: [],
        savedFilters: [],
        activeTimer: null,
        savedTabs: [],
      };
    }
  },

  async saveSessionTabs(session: {
    tabs: WorkspaceTab[];
    activeTabId: string;
    activeView: NavView;
  }): Promise<void> {
    const bridge = getElectronBridge();
    if (bridge) {
      await bridge.config.saveSessionTabs(session);
      return;
    }
    try {
      localStorage.setItem(BROWSER_SESSION_TABS_KEY, JSON.stringify(session));
    } catch {
      // ignore
    }
  },

  async saveImportedDashboards(dashboards: ImportedDashboard[]): Promise<void> {
    const bridge = getElectronBridge();
    if (bridge) {
      await bridge.config.saveImportedDashboards(dashboards);
      return;
    }
    try {
      localStorage.setItem(BROWSER_DASHBOARDS_KEY, JSON.stringify(dashboards));
    } catch {
      // ignore
    }
  },

  async saveAssetSearches(searches: SavedAssetSearch[]): Promise<void> {
    const bridge = getElectronBridge();
    if (bridge) {
      await bridge.config.saveAssetSearches(searches);
      return;
    }
    try {
      localStorage.setItem(BROWSER_ASSET_SEARCHES_KEY, JSON.stringify(searches));
    } catch {
      // ignore
    }
  },

  async saveFilters(filters: SavedFilter[]): Promise<void> {
    const bridge = getElectronBridge();
    if (bridge) {
      await bridge.config.saveFilters(filters);
      return;
    }
    try {
      localStorage.setItem(BROWSER_SAVED_FILTERS_KEY, JSON.stringify(filters));
    } catch {
      // ignore
    }
  },

  async saveActiveTimer(timer: ActiveTimer | null): Promise<void> {
    const bridge = getElectronBridge();
    if (bridge) {
      await bridge.config.saveActiveTimer(timer);
      return;
    }
    try {
      if (timer) {
        localStorage.setItem(BROWSER_ACTIVE_TIMER_KEY, JSON.stringify(timer));
      } else {
        localStorage.removeItem(BROWSER_ACTIVE_TIMER_KEY);
      }
    } catch {
      // ignore
    }
  },

  async savePreferences(prefs: AppPreferences): Promise<void> {
    const bridge = getElectronBridge();
    if (bridge) {
      await bridge.config.savePreferences(prefs);
      return;
    }
    try {
      localStorage.setItem(BROWSER_PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // ignore
    }
  },

  async saveWorkspaceMode(mode: WorkspaceMode): Promise<void> {
    const bridge = getElectronBridge();
    if (bridge) {
      await bridge.config.saveWorkspaceMode(mode);
    }
  },

  async testConnection(input: {
    siteUrl: string;
    email: string;
    apiToken?: string;
    assetsWorkspaceId?: string;
    authType?: JiraAuthType;
    profileId?: string;
  }): Promise<ConnectionTestResult> {
    const bridge = getElectronBridge();
    if (!bridge) {
      return {
        ok: false,
        error:
          'Live Jira connection requires the JIRA Desktop Electron runtime (Node TLS & OS-encrypted credential storage). Launch via the desktop app or `npm run dev`.',
      };
    }
    return bridge.jira.testConnection(input);
  },

  async saveConnection(input: {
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
  }): Promise<JiraConnectionConfig | null> {
    const bridge = getElectronBridge();
    if (!bridge) return null;
    return bridge.config.saveConnection(input);
  },

  async saveProfile(input: {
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
  }): Promise<AppConfigSnapshot | null> {
    const bridge = getElectronBridge();
    if (!bridge) return null;
    return bridge.config.saveProfile(input);
  },

  async setActiveProfile(profileId: string): Promise<AppConfigSnapshot | null> {
    const bridge = getElectronBridge();
    if (!bridge) return null;
    return bridge.config.setActiveProfile(profileId);
  },

  async deleteProfile(profileId: string): Promise<AppConfigSnapshot | null> {
    const bridge = getElectronBridge();
    if (!bridge) return null;
    return bridge.config.deleteProfile(profileId);
  },

  async clearConnection(): Promise<void> {
    const bridge = getElectronBridge();
    if (bridge) {
      await bridge.config.clearConnection();
    }
  },

  async syncLiveWorkspace(): Promise<LiveWorkspaceSyncResult> {
    const bridge = getElectronBridge();
    if (!bridge) {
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
        error: 'Live sync is available inside the Electron desktop application.',
      };
    }
    return bridge.jira.syncWorkspace();
  },

  async searchIssuesLive(
    jql: string,
    maxResults = 100,
    nextPageToken?: string
  ): Promise<{
    ok: boolean;
    issues: Issue[];
    nextPageToken?: string;
    isLast?: boolean;
    error?: string;
  }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, issues: [], isLast: true, error: 'Not in Electron runtime.' };
    return bridge.jira.searchIssues(jql, maxResults, nextPageToken);
  },

  async pollUpdatesLive(
    req: LiveWatchPollRequest
  ): Promise<{
    ok: boolean;
    issues: Issue[];
    checkedAt: string;
    evaluatedQueueIds?: string[];
    error?: string;
  }> {
    const bridge = getElectronBridge();
    if (!bridge) {
      return {
        ok: false,
        issues: [],
        checkedAt: new Date().toISOString(),
        evaluatedQueueIds: [],
        error: 'Not in Electron runtime.',
      };
    }
    return bridge.jira.pollUpdates(req);
  },

  async showDesktopNotification(payload: DesktopNotificationPayload): Promise<boolean> {
    const bridge = getElectronBridge();
    if (bridge) {
      return bridge.app.showNotification(payload);
    }
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      new Notification(payload.title, { body: payload.body });
      return true;
    }
    return false;
  },

  async getTransitions(issueKey: string): Promise<IssueTransitionOption[]> {
    const bridge = getElectronBridge();
    if (!bridge) return [];
    const res = await bridge.jira.getTransitions(issueKey);
    return res.ok ? res.transitions : [];
  },

  async getIssueFullLive(
    issueKey: string
  ): Promise<{ ok: boolean; issue?: Issue; assignableUsers?: UserRef[]; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, error: 'Not in Electron runtime.' };
    return bridge.jira.getIssueFull(issueKey);
  },

  async updateIssueFieldLive(
    issueKey: string,
    fieldKey: string,
    value: unknown
  ): Promise<{ ok: boolean; issue?: Issue; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, error: 'Not in Electron runtime.' };
    return bridge.jira.updateIssueField(issueKey, fieldKey, value);
  },

  async searchAssignableUsersLive(
    issueKey: string,
    query?: string
  ): Promise<{ ok: boolean; users: UserRef[]; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, users: [], error: 'Not in Electron runtime.' };
    return bridge.jira.searchAssignableUsers(issueKey, query);
  },

  async searchUsersLive(
    query?: string
  ): Promise<{ ok: boolean; users: UserRef[]; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, users: [], error: 'Not in Electron runtime.' };
    return bridge.jira.searchUsers(query);
  },

  async transitionIssueLive(
    issueKey: string,
    transitionId: string,
    fields?: Record<string, unknown>,
    comment?: string
  ): Promise<{ ok: boolean; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, error: 'Not in Electron runtime.' };
    return bridge.jira.transitionIssue(issueKey, transitionId, fields, comment);
  },

  async createIssueLive(input: CreateIssueInput): Promise<{ ok: boolean; issue?: Issue; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, error: 'Not in Electron runtime.' };
    return bridge.jira.createIssue(input);
  },

  async getProjectCreateMetaLive(projectKey: string): Promise<{
    ok: boolean;
    issueTypes: CreateMetaIssueType[];
    requestTypes: JsmRequestTypeOption[];
    error?: string;
  }> {
    const bridge = getElectronBridge();
    if (!bridge) {
      return { ok: false, issueTypes: [], requestTypes: [], error: 'Not in Electron runtime.' };
    }
    return bridge.jira.getProjectCreateMeta(projectKey);
  },

  async getCreateMetaFieldsLive(
    projectKey: string,
    issueTypeId: string
  ): Promise<{ ok: boolean; fields: IssueDetailField[]; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, fields: [], error: 'Not in Electron runtime.' };
    return bridge.jira.getCreateMetaFields(projectKey, issueTypeId);
  },

  async getWatchersLive(
    issueKey: string
  ): Promise<{ ok: boolean; watchers?: IssueWatchersInfo; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, error: 'Not in Electron runtime.' };
    return bridge.jira.getWatchers(issueKey);
  },

  async setWatchingLive(
    issueKey: string,
    watch: boolean
  ): Promise<{ ok: boolean; watchers?: IssueWatchersInfo; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, error: 'Not in Electron runtime.' };
    return bridge.jira.setWatching(issueKey, watch);
  },

  async getIssueLinkTypesLive(): Promise<{
    ok: boolean;
    linkTypes: IssueLinkTypeOption[];
    error?: string;
  }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, linkTypes: [], error: 'Not in Electron runtime.' };
    return bridge.jira.getIssueLinkTypes();
  },

  async createIssueLinkLive(input: {
    inwardIssueKey: string;
    outwardIssueKey: string;
    linkTypeName: string;
  }): Promise<{ ok: boolean; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, error: 'Not in Electron runtime.' };
    return bridge.jira.createIssueLink(input);
  },

  async deleteIssueLinkLive(linkId: string): Promise<{ ok: boolean; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, error: 'Not in Electron runtime.' };
    return bridge.jira.deleteIssueLink(linkId);
  },

  async updateIssueLive(issueKey: string, patch: Partial<Issue>): Promise<{ ok: boolean; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, error: 'Not in Electron runtime.' };
    return bridge.jira.updateIssue(issueKey, patch);
  },

  async addCommentLive(
    issueKey: string,
    bodyText: string,
    isInternal?: boolean,
    bodyAdf?: AdfDocument
  ): Promise<{ ok: boolean; comment?: IssueComment; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, error: 'Not in Electron runtime.' };
    return bridge.jira.addComment(issueKey, bodyText, isInternal, bodyAdf);
  },

  async addIssueAttachmentsLive(
    issueKey: string,
    files: AttachmentUploadInput[]
  ): Promise<{ ok: boolean; attachments: IssueAttachment[]; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, attachments: [], error: 'Not in Electron runtime.' };
    return bridge.jira.addIssueAttachments(issueKey, files);
  },

  async deleteIssueAttachmentLive(
    attachmentId: string
  ): Promise<{ ok: boolean; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, error: 'Not in Electron runtime.' };
    return bridge.jira.deleteIssueAttachment(attachmentId);
  },

  async getAttachmentContentLive(
    targetUrl: string,
    fallbackMimeType?: string
  ): Promise<AttachmentContentResult> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, error: 'Not in Electron runtime.' };
    return bridge.jira.getAttachmentContent(targetUrl, fallbackMimeType);
  },

  async saveAttachmentFile(input: {
    filename: string;
    contentUrl?: string;
    base64?: string;
    mimeType?: string;
  }): Promise<SaveAttachmentResult> {
    const bridge = getElectronBridge();
    if (bridge) {
      return bridge.jira.saveAttachmentFile(input);
    }
    if (input.base64) {
      const mime = input.mimeType || 'application/octet-stream';
      const a = document.createElement('a');
      a.href = `data:${mime};base64,${input.base64}`;
      a.download = input.filename || 'attachment';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      return { ok: true };
    }
    if (input.contentUrl) {
      window.open(input.contentUrl, '_blank', 'noopener,noreferrer');
      return { ok: true };
    }
    return { ok: false, error: 'No downloadable content available.' };
  },

  async addWorklogLive(
    issueKey: string,
    timeSpentSeconds: number,
    comment: string,
    startedIso?: string
  ): Promise<{ ok: boolean; worklog?: WorklogEntry; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, error: 'Not in Electron runtime.' };
    return bridge.jira.addWorklog(issueKey, timeSpentSeconds, comment, startedIso);
  },

  async updateWorklogLive(
    issueKey: string,
    worklogId: string,
    timeSpentSeconds: number,
    comment: string,
    startedIso?: string
  ): Promise<{ ok: boolean; worklog?: WorklogEntry; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, error: 'Not in Electron runtime.' };
    return bridge.jira.updateWorklog(issueKey, worklogId, timeSpentSeconds, comment, startedIso);
  },

  async deleteWorklogLive(
    issueKey: string,
    worklogId: string
  ): Promise<{ ok: boolean; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, error: 'Not in Electron runtime.' };
    return bridge.jira.deleteWorklog(issueKey, worklogId);
  },

  async answerApprovalLive(
    issueKey: string,
    approvalId: string,
    decision: 'approve' | 'decline'
  ): Promise<{ ok: boolean; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, error: 'Not in Electron runtime.' };
    return bridge.jira.answerApproval(issueKey, approvalId, decision);
  },

  async getQueueIssuesLive(
    serviceDeskId: string,
    queueId: string,
    maxResults = 100,
    start = 0
  ): Promise<{ ok: boolean; issues: Issue[]; total: number; isLastPage: boolean; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) {
      return { ok: false, issues: [], total: 0, isLastPage: true, error: 'Not in Electron runtime.' };
    }
    return bridge.jira.getQueueIssues(serviceDeskId, queueId, maxResults, start);
  },

  async refreshQueuesLive(
    serviceDeskId?: string
  ): Promise<{ ok: boolean; queues: ServiceQueue[]; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, queues: [], error: 'Not in Electron runtime.' };
    return bridge.jira.refreshQueues(serviceDeskId);
  },

  async moveIssuesToSprintLive(
    sprintId: string,
    issueKeys: string[]
  ): Promise<{ ok: boolean; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, error: 'Not in Electron runtime.' };
    return bridge.jira.moveIssuesToSprint(sprintId, issueKeys);
  },

  async moveIssuesToBacklogLive(issueKeys: string[]): Promise<{ ok: boolean; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, error: 'Not in Electron runtime.' };
    return bridge.jira.moveIssuesToBacklog(issueKeys);
  },

  async createSprintLive(input: {
    boardId: string;
    name: string;
    goal?: string;
    startDate?: string;
    endDate?: string;
  }): Promise<{ ok: boolean; sprint?: Sprint; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, error: 'Not in Electron runtime.' };
    return bridge.jira.createSprint(input);
  },

  async updateSprintLive(
    sprintId: string,
    patch: {
      name?: string;
      state?: 'active' | 'closed' | 'future';
      goal?: string;
      startDate?: string;
      endDate?: string;
    }
  ): Promise<{ ok: boolean; sprint?: Sprint; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, error: 'Not in Electron runtime.' };
    return bridge.jira.updateSprint(sprintId, patch);
  },

  async getBoardIssuesLive(
    boardId: string,
    activeSprintId?: string,
    maxResults = 200
  ): Promise<{ ok: boolean; issues: Issue[]; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, issues: [], error: 'Not in Electron runtime.' };
    return bridge.jira.getBoardIssues(boardId, activeSprintId, maxResults);
  },

  async createFilterLive(input: {
    name: string;
    jql: string;
    description?: string;
    favourite?: boolean;
  }): Promise<{ ok: boolean; filter?: SavedFilter; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, error: 'Not in Electron runtime.' };
    return bridge.jira.createFilter(input);
  },

  async setFilterFavouriteLive(
    filterId: string,
    favourite: boolean
  ): Promise<{ ok: boolean; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, error: 'Not in Electron runtime.' };
    return bridge.jira.setFilterFavourite(filterId, favourite);
  },

  async deleteFilterLive(filterId: string): Promise<{ ok: boolean; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, error: 'Not in Electron runtime.' };
    return bridge.jira.deleteFilter(filterId);
  },

  async createSubtaskLive(
    parentKey: string,
    projectKey: string,
    summary: string
  ): Promise<{ ok: boolean; subtask?: SubtaskRef; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, error: 'Not in Electron runtime.' };
    return bridge.jira.createSubtask(parentKey, projectKey, summary);
  },

  async updateIssueAssetsLive(
    issueKey: string,
    fieldKey: string | undefined,
    assetIds: string[],
    workspaceId?: string
  ): Promise<{ ok: boolean; issue?: Issue; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, error: 'Not in Electron runtime.' };
    return bridge.jira.updateIssueAssets(issueKey, fieldKey, assetIds, workspaceId);
  },

  async listDashboardsLive(): Promise<{
    ok: boolean;
    dashboards: JiraDashboardSummary[];
    error?: string;
  }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, dashboards: [], error: 'Not in Electron runtime.' };
    return bridge.jira.listDashboards();
  },

  async importDashboardLive(
    dashboardId: string,
    summary?: JiraDashboardSummary
  ): Promise<{ ok: boolean; dashboard?: ImportedDashboard; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, error: 'Not in Electron runtime.' };
    return bridge.jira.importDashboard(dashboardId, summary);
  },

  async searchAssetsAqlLive(
    aql: string,
    workspaceId?: string,
    startAt = 0,
    maxResults = 100,
    fallbackSchemaId?: string
  ): Promise<AssetSearchResponse> {
    const bridge = getElectronBridge();
    if (!bridge) {
      return {
        ok: false,
        objects: [],
        total: 0,
        startAt: 0,
        isLast: true,
        error: 'Not in Electron runtime.',
      };
    }
    return bridge.jira.searchAssetsAql(aql, workspaceId, startAt, maxResults, fallbackSchemaId);
  },

  async searchAssetsBySerialLive(
    query: string,
    workspaceId?: string,
    schemaId?: string
  ): Promise<AssetSearchResponse> {
    const bridge = getElectronBridge();
    if (!bridge) {
      return {
        ok: false,
        objects: [],
        total: 0,
        startAt: 0,
        isLast: true,
        error: 'Not in Electron runtime.',
      };
    }
    return bridge.jira.searchAssetsBySerial(query, workspaceId, schemaId);
  },

  async searchAssetReferenceObjectsLive(
    req: AssetReferenceSearchRequest
  ): Promise<AssetReferenceSearchResponse> {
    const bridge = getElectronBridge();
    if (!bridge) {
      return {
        ok: false,
        options: [],
        total: 0,
        isLast: true,
        error: 'Not in Electron runtime.',
      };
    }
    return bridge.jira.searchAssetReferenceObjects(req);
  },

  async getAssetConnectedIssuesLive(
    objectId: string,
    workspaceId?: string
  ): Promise<{ ok: boolean; issueKeys: string[]; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, issueKeys: [], error: 'Not in Electron runtime.' };
    return bridge.jira.getAssetConnectedIssues(objectId, workspaceId);
  },

  async getObjectTypeAttributesLive(
    objectTypeId: string,
    workspaceId?: string,
    schemaId?: string
  ): Promise<{ ok: boolean; attributes: AssetTypeAttributeDef[]; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, attributes: [], error: 'Not in Electron runtime.' };
    return bridge.jira.getObjectTypeAttributes(objectTypeId, workspaceId, schemaId);
  },

  async getAssetObjectFullLive(
    objectId: string,
    workspaceId?: string
  ): Promise<{
    ok: boolean;
    object?: AssetObject;
    attributes?: AssetTypeAttributeDef[];
    error?: string;
  }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, error: 'Not in Electron runtime.' };
    return bridge.jira.getAssetObjectFull(objectId, workspaceId);
  },

  async updateAssetAttributeLive(input: {
    objectId: string;
    objectTypeId: string;
    attributeId: string;
    values: string[];
    workspaceId?: string;
  }): Promise<{ ok: boolean; object?: AssetObject; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, error: 'Not in Electron runtime.' };
    return bridge.jira.updateAssetAttribute(input);
  },

  async exportAllLiveAssetsAql(
    aql: string,
    workspaceId?: string,
    fallbackSchemaId?: string,
    maxTotal = 1000
  ): Promise<{ ok: boolean; objects: AssetObject[]; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, objects: [], error: 'Not in Electron runtime.' };

    const collected: AssetObject[] = [];
    const seen = new Set<string>();
    let startAt = 0;

    while (collected.length < maxTotal) {
      const page = await bridge.jira.searchAssetsAql(
        aql,
        workspaceId,
        startAt,
        100,
        fallbackSchemaId
      );
      if (!page.ok) {
        return { ok: false, objects: collected, error: page.error };
      }
      for (const obj of page.objects) {
        if (!seen.has(obj.id)) {
          seen.add(obj.id);
          collected.push(obj);
        }
      }
      if (page.isLast || page.objects.length === 0) break;
      startAt += page.objects.length;
    }

    return { ok: true, objects: collected };
  },

  async createAssetObjectLive(
    input: CreateAssetInput,
    workspaceId?: string
  ): Promise<{ ok: boolean; object?: AssetObject; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, error: 'Not in Electron runtime.' };
    return bridge.jira.createAssetObject(input, workspaceId);
  },

  async updateAssetObjectLive(
    objectId: string,
    patch: Partial<AssetObject>,
    workspaceId?: string
  ): Promise<{ ok: boolean; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, error: 'Not in Electron runtime.' };
    return bridge.jira.updateAssetObject(objectId, patch, workspaceId);
  },

  async deleteAssetObjectLive(
    objectId: string,
    workspaceId?: string
  ): Promise<{ ok: boolean; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, error: 'Not in Electron runtime.' };
    return bridge.jira.deleteAssetObject(objectId, workspaceId);
  },

  async getAssetHistoryLive(
    objectId: string,
    workspaceId?: string
  ): Promise<{ ok: boolean; entries: AssetHistoryEntry[]; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, entries: [], error: 'Not in Electron runtime.' };
    return bridge.jira.getAssetHistory(objectId, workspaceId);
  },

  async getAssetAttachmentsLive(
    objectId: string,
    workspaceId?: string
  ): Promise<{ ok: boolean; attachments: AssetAttachment[]; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge) return { ok: false, attachments: [], error: 'Not in Electron runtime.' };
    return bridge.jira.getAssetAttachments(objectId, workspaceId);
  },

  async openExternal(url: string): Promise<void> {
    const bridge = getElectronBridge();
    if (bridge) {
      await bridge.app.openExternal(url);
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
  },

  async getUpdateState(): Promise<AppUpdateState> {
    const bridge = getElectronBridge();
    if (!bridge?.updater) {
      return {
        phase: 'idle',
        mode: 'github-release',
        currentVersion: '0.0.0',
        releaseUrl: GITHUB_RELEASES_URL,
      };
    }
    return bridge.updater.getState();
  },

  async checkForUpdates(): Promise<AppUpdateState> {
    const bridge = getElectronBridge();
    if (!bridge?.updater) {
      return {
        phase: 'error',
        mode: 'github-release',
        currentVersion: '0.0.0',
        releaseUrl: GITHUB_RELEASES_URL,
        error: 'Software update checks require the Electron desktop app.',
      };
    }
    return bridge.updater.checkForUpdates();
  },

  async downloadUpdate(): Promise<AppUpdateState> {
    const bridge = getElectronBridge();
    if (!bridge?.updater) {
      return {
        phase: 'error',
        mode: 'github-release',
        currentVersion: '0.0.0',
        releaseUrl: GITHUB_RELEASES_URL,
        error: 'Update downloads require the Electron desktop app.',
      };
    }
    return bridge.updater.downloadUpdate();
  },

  async installUpdate(): Promise<{ ok: boolean; error?: string }> {
    const bridge = getElectronBridge();
    if (!bridge?.updater) {
      return { ok: false, error: 'Update installation requires the Electron desktop app.' };
    }
    return bridge.updater.installUpdate();
  },

  async openUpdateReleasePage(): Promise<void> {
    const bridge = getElectronBridge();
    if (bridge?.updater) {
      await bridge.updater.openReleasePage();
      return;
    }
    window.open(GITHUB_RELEASES_URL, '_blank', 'noopener,noreferrer');
  },
};
