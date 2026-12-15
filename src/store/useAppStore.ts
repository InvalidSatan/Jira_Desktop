import { create } from 'zustand';
import {
  buildDemoImportedDashboard,
  createDemoDataset,
  DEFAULT_SAVED_ASSET_SEARCHES,
  DEMO_IMPORTABLE_DASHBOARDS,
  DEMO_OBJECT_TYPE_ATTRIBUTES,
  STATUS_CATALOG,
  type DemoDataset,
} from '../data/demoData';
import {
  dataService,
  loadDemoDataset,
  resetDemoDatasetStorage,
  saveDemoDataset,
} from '../services/dataService';
import { adfToPlainText, textToAdf } from '../shared/adf';
import { GITHUB_RELEASES_URL } from '../shared/updateUtils';
import type {
  ActiveTimer,
  AdfDocument,
  AppPreferences,
  AppUpdateState,
  AssetObject,
  AssetObjectType,
  AssetReferenceOption,
  AssetReferenceSearchResponse,
  AssetSchema,
  AssetStatus,
  AssetTypeAttributeDef,
  AttachmentUploadInput,
  Board,
  ConnectionProfile,
  ConnectionTestResult,
  CreateAssetInput,
  CreateIssueInput,
  ImportedDashboard,
  Issue,
  IssueAttachment,
  IssueComment,
  IssueDetailField,
  IssueLink,
  IssueStatus,
  JiraAuthType,
  JiraConnectionConfig,
  JiraDashboardSummary,
  LiveWatchPollQueueTarget,
  LiveWatchSettings,
  NavView,
  PriorityName,
  Project,
  SavedAssetSearch,
  SavedFilter,
  ServiceDesk,
  ServiceQueue,
  Sprint,
  ToastMessage,
  UserRef,
  WorklogEntry,
  WorkspaceMode,
  WorkspaceTab,
} from '../shared/types';
import {
  WORKSPACE_TAB_ID,
  closeAllWorkspaceTabs,
  closeOtherWorkspaceTabs,
  closeWorkspaceTab,
  cycleWorkspaceTab,
  makeAssetTabId,
  makeIssueTabId,
  makeViewTabId,
  popClosedTab,
  pushClosedTab,
  pushRecentItem,
  upsertWorkspaceTab,
} from '../utils/workspaceTabs';
import { formatDuration } from '../utils/formatters';
import {
  ASSET_SERIAL_ATTR_REGEX,
  collectDescendantObjectTypeIds,
  findMatchingStatusOption,
} from '../utils/assetUtils';
import { clearAttachmentPreviewCache } from '../utils/attachmentPreviewCache';
import { buildJiraFieldUpdatePayload } from '../shared/issueFieldUtils';
import {
  buildLiveWatchBaselineIssues,
  DEFAULT_LIVE_WATCH,
  detectLiveWatchAlerts,
  getWatchableDashboardQueues,
  isSelectedScopeMode,
  makeDashboardGadgetWatchId,
  normalizeLiveWatch,
  parseDashboardGadgetWatchId,
  type LiveWatchAlert,
} from '../utils/liveWatch';

export interface CreateIssueDefaults {
  projectKey?: string;
  issueType?: Issue['issueType'];
  sprintId?: string;
  epicKey?: string;
  linkedAssetIds?: string[];
  summary?: string;
  descriptionText?: string;
  priority?: PriorityName;
  labels?: string[];
  storyPoints?: number;
  dueDate?: string;
  assigneeAccountId?: string;
  reporterAccountId?: string;
  isClone?: boolean;
  cloneSourceKey?: string;
}

export interface RecentlyViewedItem {
  id: string;
  kind: 'issue' | 'asset';
  issueKey?: string;
  assetId?: string;
  title: string;
  subtitle?: string;
  viewedAt: string;
}

interface AppState {
  initialized: boolean;
  workspaceMode: WorkspaceMode;
  connection: JiraConnectionConfig | null;
  profiles: ConnectionProfile[];
  activeProfileId: string | null;
  dpapiAvailable: boolean;
  isSyncing: boolean;
  isPollingUpdates: boolean;
  liveWatchLastCheckedAt: string | null;
  lastSyncedAt: string | null;
  lastSyncError: string | null;
  lastSyncWarnings: string[];
  activeView: NavView;

  currentUser: UserRef;
  users: UserRef[];
  projects: Project[];
  boards: Board[];
  sprints: Sprint[];
  serviceDesks: ServiceDesk[];
  queues: ServiceQueue[];
  queueIssuesByQueueId: Record<
    string,
    { issueKeys: string[]; total: number; isLastPage: boolean; loadedAt: string }
  >;
  queueIssuesLoading: boolean;
  queueIssuesLoadingMore: boolean;
  queuesRefreshing: boolean;
  boardIssueKeysByBoardId: Record<
    string,
    { issueKeys: string[]; activeSprintId?: string; loadedAt: string }
  >;
  boardIssuesLoading: boolean;
  assetSchemas: AssetSchema[];
  assetObjectTypes: AssetObjectType[];
  assetObjects: AssetObject[];
  inspectedAssetById: Record<string, AssetObject>;
  assetTypeAttributes: Record<string, AssetTypeAttributeDef[]>;
  assetReferenceOptionsCache: Record<
    string,
    { options: AssetReferenceOption[]; total: number; isLast: boolean; loadedAt: number }
  >;
  assetDetailLoading: boolean;
  assetsTotalCount: number;
  assetsIsLast: boolean;
  assetsLoading: boolean;
  assetsQueryLabel: string | null;
  serialAttributeNames: string[];
  savedAssetSearches: SavedAssetSearch[];
  issues: Issue[];
  savedFilters: SavedFilter[];
  importedDashboards: ImportedDashboard[];
  activeDashboardId: string;

  selectedIssueKey: string | null;
  issueDetailLoading: boolean;
  issueFullHydrating: boolean;
  issueDetailError: string | null;
  issueAssignableUsersByKey: Record<string, UserRef[]>;
  selectedAssetId: string | null;
  activeAssetSchemaId: string | null;
  openTabs: WorkspaceTab[];
  activeTabId: string;
  closedTabsHistory: WorkspaceTab[];
  recentlyViewedItems: RecentlyViewedItem[];
  pendingExplorerJql: string | null;

  commandPaletteOpen: boolean;
  createIssueModalOpen: boolean;
  createIssueDefaults: CreateIssueDefaults;
  shortcutsModalOpen: boolean;

  activeTimer: ActiveTimer | null;
  pausedTimersByIssueKey: Record<string, number>;
  preferences: AppPreferences;
  toasts: ToastMessage[];

  initApp: () => Promise<void>;
  setActiveView: (view: NavView) => void;
  openIssue: (issueKey: string | null) => void;
  openAsset: (assetId: string | null, switchToView?: boolean) => void;
  openAssetTab: (assetId: string) => void;
  openViewTab: (view: NavView, title?: string) => void;
  activateTab: (tabId: string) => void;
  closeTab: (tabId: string) => void;
  closeOtherTabs: (tabId: string) => void;
  closeAllTabs: () => void;
  reopenLastClosedTab: () => void;
  cycleTab: (delta: 1 | -1) => void;
  openExplorerWithJql: (jql: string) => void;
  clearPendingExplorerJql: () => void;
  setActiveAssetSchemaId: (schemaId: string) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  openCreateIssueModal: (defaults?: CreateIssueDefaults) => void;
  closeCreateIssueModal: () => void;
  setShortcutsModalOpen: (open: boolean) => void;

  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;

  updatePreferences: (patch: Partial<AppPreferences>) => void;
  appUpdate: AppUpdateState;
  setAppUpdateState: (state: AppUpdateState) => void;
  checkForUpdates: (options?: { silent?: boolean }) => Promise<void>;
  downloadAppUpdate: () => Promise<void>;
  installAppUpdate: () => Promise<void>;
  openUpdateReleasePage: () => Promise<void>;
  updateLiveWatch: (patch: Partial<LiveWatchSettings>) => void;
  toggleWatchQueue: (queueId: string) => void;
  toggleWatchDashboardGadget: (dashboardId: string, gadgetId: string) => void;
  dispatchLiveWatchAlerts: (alerts: LiveWatchAlert[]) => void;
  pollLiveUpdates: () => Promise<void>;
  triggerTestNotification: () => void;
  simulateIncomingTicket: (targetQueueId?: string) => Issue;

  // Issue actions
  transitionIssueStatus: (
    issueKey: string,
    nextStatus: IssueStatus,
    liveTransitionId?: string,
    transitionFields?: Record<string, unknown>,
    transitionComment?: string
  ) => Promise<void>;
  updateIssue: (issueKey: string, patch: Partial<Issue>) => Promise<void>;
  loadIssueFull: (issueKey: string) => Promise<void>;
  updateIssueCustomField: (
    issueKey: string,
    field: IssueDetailField,
    nextValue: unknown,
    displayValue: string
  ) => Promise<boolean>;
  createIssue: (input: CreateIssueInput) => Promise<Issue | null>;
  addComment: (
    issueKey: string,
    bodyText: string,
    isInternal?: boolean,
    bodyAdf?: AdfDocument
  ) => Promise<void>;
  addIssueAttachments: (issueKey: string, files: AttachmentUploadInput[]) => Promise<IssueAttachment[]>;
  deleteIssueAttachment: (issueKey: string, attachmentId: string) => Promise<boolean>;
  addWorklog: (
    issueKey: string,
    timeSpentSeconds: number,
    comment: string,
    startedIso?: string
  ) => Promise<boolean>;
  updateWorklog: (
    issueKey: string,
    worklogId: string,
    timeSpentSeconds: number,
    comment: string,
    startedIso?: string
  ) => Promise<boolean>;
  deleteWorklog: (issueKey: string, worklogId: string) => Promise<boolean>;
  loadIssueWatchers: (issueKey: string) => Promise<void>;
  toggleIssueWatch: (issueKey: string) => Promise<void>;
  addIssueLink: (
    issueKey: string,
    targetIssueKey: string,
    linkTypeName: string,
    direction: 'outward' | 'inward',
    relationshipLabel?: string
  ) => Promise<boolean>;
  removeIssueLink: (issueKey: string, linkId: string) => Promise<boolean>;
  toggleSubtask: (issueKey: string, subtaskId: string) => Promise<void>;
  addSubtask: (issueKey: string, summary: string) => Promise<void>;
  bulkUpdateIssues: (
    issueKeys: string[],
    patch: { status?: IssueStatus; priority?: PriorityName; assignee?: UserRef | undefined }
  ) => Promise<void>;
  answerApproval: (issueKey: string, approvalId: string, decision: 'approve' | 'decline') => Promise<void>;
  loadLiveQueueIssues: (serviceDeskId: string, queueId: string, append?: boolean) => Promise<void>;
  refreshLiveQueues: (serviceDeskId?: string) => Promise<void>;
  loadLiveBoardIssues: (boardId: string, activeSprintId?: string) => Promise<void>;

  // Agile sprint actions
  createSprint: (input: {
    boardId: string;
    name: string;
    goal?: string;
    startDate?: string;
    endDate?: string;
  }) => Promise<Sprint | null>;
  moveIssueToSprint: (issueKey: string, sprintId: string | undefined) => Promise<void>;
  startSprint: (
    sprintId: string,
    options?: { name?: string; goal?: string; startDate?: string; endDate?: string }
  ) => Promise<void>;
  completeSprint: (sprintId: string, moveIncompleteToSprintId?: string | null) => Promise<void>;

  // Assets CMDB actions
  createAssetObject: (input: CreateAssetInput) => Promise<AssetObject | null>;
  updateAssetObject: (objectId: string, patch: Partial<AssetObject>) => Promise<void>;
  deleteAssetObject: (objectId: string) => Promise<boolean>;
  bulkUpdateAssets: (
    objectIds: string[],
    input: {
      kind: 'status' | 'owner' | 'attribute';
      attributeName?: string;
      displayValue: string;
      rawValue?: string;
    }
  ) => Promise<{ updated: number; failed: number }>;
  linkAssetToIssue: (issueKey: string, assetId: string) => Promise<void>;
  unlinkAssetFromIssue: (issueKey: string, assetId: string) => Promise<void>;
  searchLiveAssetsAql: (aql: string) => Promise<void>;
  loadLiveAssetsScope: (
    schemaId: string | null,
    objectTypeId: string | null,
    append?: boolean
  ) => Promise<void>;
  searchLiveAssetsQuick: (
    query: string,
    mode: 'serial' | 'aql',
    scopeSchemaId?: string
  ) => Promise<{ ok: boolean; count: number; error?: string }>;
  loadLiveAssetConnectedIssues: (objectId: string) => Promise<void>;
  loadAssetDetails: (objectId: string) => Promise<void>;
  loadObjectTypeAttributes: (
    objectTypeId: string,
    schemaId?: string
  ) => Promise<AssetTypeAttributeDef[]>;
  loadAssetReferenceOptions: (
    def: AssetTypeAttributeDef,
    searchQuery?: string,
    fallbackSchemaId?: string
  ) => Promise<AssetReferenceSearchResponse>;
  saveAssetAttributeValue: (
    objectId: string,
    def: AssetTypeAttributeDef,
    displayValue: string,
    rawValue?: string,
    extra?: { rawValues?: string[]; refObjects?: AssetReferenceOption[]; silent?: boolean }
  ) => Promise<boolean>;
  saveAssetSearch: (input: Omit<SavedAssetSearch, 'id' | 'createdAt'>) => void;
  toggleAssetSearchFavorite: (id: string) => void;
  deleteAssetSearch: (id: string) => void;
  loadEpicChildrenLive: (epicKey: string) => Promise<void>;
  runLiveJqlSearch: (
    jql: string,
    nextPageToken?: string
  ) => Promise<{
    ok: boolean;
    issues: Issue[];
    nextPageToken?: string;
    isLast?: boolean;
    error?: string;
  }>;

  // Dashboard Importer actions
  setActiveDashboardId: (dashboardId: string) => void;
  fetchAvailableDashboards: () => Promise<{
    ok: boolean;
    dashboards: JiraDashboardSummary[];
    error?: string;
  }>;
  importJiraDashboard: (summary: JiraDashboardSummary) => Promise<ImportedDashboard | null>;
  refreshImportedDashboard: (dashboardId: string) => Promise<void>;
  removeImportedDashboard: (dashboardId: string) => void;

  // Filters
  saveFilter: (name: string, jql: string, description?: string) => Promise<void>;
  toggleFilterFavorite: (filterId: string) => Promise<void>;
  deleteFilter: (filterId: string) => Promise<void>;

  // Timer
  startTimer: (issueKey: string) => void;
  pauseTimer: () => void;
  resumeTimer: () => void;
  discardTimer: () => void;
  stopAndLogTimer: (comment?: string) => Promise<void>;

  // Connection & workspace switching
  switchWorkspaceMode: (mode: WorkspaceMode) => Promise<void>;
  testLiveConnection: (input: {
    siteUrl: string;
    email: string;
    apiToken?: string;
    assetsWorkspaceId?: string;
    authType?: JiraAuthType;
    profileId?: string;
  }) => Promise<ConnectionTestResult>;
  connectAndSyncLive: (input: {
    profileId?: string;
    profileName?: string;
    authType?: JiraAuthType;
    siteUrl: string;
    email: string;
    apiToken?: string;
    assetsWorkspaceId?: string;
    allowPlaintextFallback?: boolean;
  }) => Promise<ConnectionTestResult>;
  saveConnectionProfile: (input: {
    id?: string;
    name: string;
    authType: JiraAuthType;
    siteUrl: string;
    email: string;
    apiToken?: string;
    assetsWorkspaceId?: string;
    allowPlaintextFallback?: boolean;
    makeActive?: boolean;
  }) => Promise<ConnectionTestResult>;
  switchConnectionProfile: (profileId: string) => Promise<void>;
  deleteConnectionProfile: (profileId: string) => Promise<void>;
  syncLiveWorkspace: () => Promise<void>;
  disconnectLiveJira: () => Promise<void>;
  resetDemoData: () => void;
}

const DEFAULT_PREFS: AppPreferences = {
  theme: 'dark',
  accent: 'cobalt',
  density: 'comfortable',
  autoRefreshMinutes: 5,
  sidebarCollapsed: false,
  checkUpdatesOnLaunch: true,
  liveWatch: { ...DEFAULT_LIVE_WATCH },
};

function applyDomPreferences(prefs: AppPreferences): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-theme', prefs.theme);
  root.setAttribute('data-accent', prefs.accent);
  root.setAttribute('data-density', prefs.density);
}

const DEFAULT_VIEW_TITLES: Record<NavView, string> = {
  'my-work': 'My Work',
  dashboard: 'Analytics',
  explorer: 'JQL Explorer',
  boards: 'Boards',
  backlog: 'Backlog & Sprints',
  timeline: 'Roadmap Timeline',
  queues: 'Service Queues',
  assets: 'Assets CMDB',
  connections: 'Connections',
  settings: 'Settings',
};

function syncSelectionForTab(
  tabs: WorkspaceTab[],
  activeTabId: string,
  fallbackSelectedAssetId: string | null
): {
  selectedIssueKey: string | null;
  selectedAssetId: string | null;
  issueDetailError: string | null;
  issueDetailLoading: boolean;
} {
  const nextTab = tabs.find((t) => t.id === activeTabId);
  if (nextTab?.kind === 'issue' && nextTab.issueKey) {
    return {
      selectedIssueKey: nextTab.issueKey,
      selectedAssetId: fallbackSelectedAssetId,
      issueDetailError: null,
      issueDetailLoading: false,
    };
  }
  if (nextTab?.kind === 'asset' && nextTab.assetId) {
    return {
      selectedIssueKey: null,
      selectedAssetId: nextTab.assetId,
      issueDetailError: null,
      issueDetailLoading: false,
    };
  }
  return {
    selectedIssueKey: null,
    selectedAssetId: fallbackSelectedAssetId,
    issueDetailError: null,
    issueDetailLoading: false,
  };
}

function persistIfDemo(state: AppState): void {
  if (state.workspaceMode !== 'demo') return;
  const payload: DemoDataset = {
    currentUser: state.currentUser,
    users: state.users,
    projects: state.projects,
    boards: state.boards,
    sprints: state.sprints,
    serviceDesks: state.serviceDesks,
    queues: state.queues,
    assetSchemas: state.assetSchemas,
    assetObjectTypes: state.assetObjectTypes,
    assetObjects: state.assetObjects,
    issues: state.issues,
    savedFilters: state.savedFilters,
  };
  saveDemoDataset(payload);
}

function recomputeQueueCounts(queues: ServiceQueue[], issues: Issue[]): ServiceQueue[] {
  return queues.map((q) => {
    if (q.id === 'q-all') {
      return {
        ...q,
        issueCount: issues.filter((i) => i.projectKey === 'ITSD' && i.status.category !== 'done').length,
      };
    }
    if (q.id === 'q-sla-risk') {
      return {
        ...q,
        issueCount: issues.filter(
          (i) =>
            i.projectKey === 'ITSD' &&
            i.status.category !== 'done' &&
            i.slas?.some(
              (s) =>
                s.ongoingCycle &&
                (s.ongoingCycle.breached || s.ongoingCycle.remainingMillis < 60 * 60 * 1000)
            )
        ).length,
      };
    }
    if (q.id === 'q-approvals') {
      return {
        ...q,
        issueCount: issues.filter(
          (i) =>
            i.projectKey === 'ITSD' &&
            i.status.category !== 'done' &&
            i.approvals?.some((a) => a.finalDecision === 'pending')
        ).length,
      };
    }
    if (q.id === 'q-unassigned') {
      return {
        ...q,
        issueCount: issues.filter(
          (i) => i.projectKey === 'ITSD' && i.status.category !== 'done' && !i.assignee
        ).length,
      };
    }
    if (q.id === 'q-incidents') {
      return {
        ...q,
        issueCount: issues.filter(
          (i) =>
            i.projectKey === 'ITSD' &&
            i.status.category !== 'done' &&
            i.issueType === 'Incident'
        ).length,
      };
    }
    return q;
  });
}

function mergeIssuesByKey(existing: Issue[], incoming: Issue[]): Issue[] {
  if (incoming.length === 0) return existing;
  const incomingMap = new Map(incoming.map((item) => [item.key, item]));
  const seen = new Set<string>();
  const merged = existing.map((item) => {
    const replacement = incomingMap.get(item.key);
    seen.add(item.key);
    if (!replacement) return item;
    const mergedQueueIds = Array.from(
      new Set([...(item.queueIds ?? []), ...(replacement.queueIds ?? [])])
    );
    const keepHydrated = Boolean(item.detailsLoaded && !replacement.detailsLoaded);
    return {
      ...replacement,
      linkedAssetIds:
        replacement.linkedAssetIds.length > 0 ? replacement.linkedAssetIds : item.linkedAssetIds,
      serviceDeskId: replacement.serviceDeskId ?? item.serviceDeskId,
      queueIds: mergedQueueIds.length > 0 ? mergedQueueIds : undefined,
      customFields: keepHydrated ? item.customFields : replacement.customFields,
      attachments: keepHydrated ? item.attachments : replacement.attachments,
      history:
        replacement.history.length > 0 ? replacement.history : item.history,
      assetFieldKey: keepHydrated
        ? item.assetFieldKey ?? replacement.assetFieldKey
        : replacement.assetFieldKey ?? item.assetFieldKey,
      hasSprintField: keepHydrated ? item.hasSprintField : replacement.hasSprintField,
      hasStoryPointsField: keepHydrated
        ? item.hasStoryPointsField
        : replacement.hasStoryPointsField,
      detailsLoaded: keepHydrated ? true : replacement.detailsLoaded,
    };
  });
  for (const item of incoming) {
    if (!seen.has(item.key)) {
      merged.push(item);
    }
  }
  return merged;
}

const initialDemo = createDemoDataset();
let issueLoadSeq = 0;
let issueFullSeq = 0;
let queueLoadSeq = 0;
let boardLoadSeq = 0;
let assetScopeSeq = 0;
let assetDetailSeq = 0;
let sessionTabsPersistTimer: ReturnType<typeof setTimeout> | null = null;

function schedulePersistSessionTabs(getState: () => AppState): void {
  if (sessionTabsPersistTimer) {
    clearTimeout(sessionTabsPersistTimer);
  }
  sessionTabsPersistTimer = setTimeout(() => {
    const s = getState();
    void dataService.saveSessionTabs({
      tabs: s.openTabs,
      activeTabId: s.activeTabId,
      activeView: s.activeView,
    });
  }, 300);
}

export const useAppStore = create<AppState>((set, get) => ({
  initialized: false,
  workspaceMode: 'demo',
  connection: null,
  profiles: [],
  activeProfileId: null,
  dpapiAvailable: false,
  isSyncing: false,
  isPollingUpdates: false,
  liveWatchLastCheckedAt: null,
  lastSyncedAt: null,
  lastSyncError: null,
  lastSyncWarnings: [],
  activeView: 'my-work',

  currentUser: initialDemo.currentUser,
  users: initialDemo.users,
  projects: initialDemo.projects,
  boards: initialDemo.boards,
  sprints: initialDemo.sprints,
  serviceDesks: initialDemo.serviceDesks,
  queues: initialDemo.queues,
  queueIssuesByQueueId: {},
  queueIssuesLoading: false,
  queueIssuesLoadingMore: false,
  queuesRefreshing: false,
  boardIssueKeysByBoardId: {},
  boardIssuesLoading: false,
  assetSchemas: initialDemo.assetSchemas,
  assetObjectTypes: initialDemo.assetObjectTypes,
  assetObjects: initialDemo.assetObjects,
  inspectedAssetById: {},
  assetTypeAttributes: DEMO_OBJECT_TYPE_ATTRIBUTES,
  assetReferenceOptionsCache: {},
  assetDetailLoading: false,
  assetsTotalCount: initialDemo.assetObjects.length,
  assetsIsLast: true,
  assetsLoading: false,
  assetsQueryLabel: null,
  serialAttributeNames: ['Serial Number'],
  savedAssetSearches: DEFAULT_SAVED_ASSET_SEARCHES,
  issues: initialDemo.issues,
  savedFilters: initialDemo.savedFilters,
  importedDashboards: [],
  activeDashboardId: 'overview',

  selectedIssueKey: null,
  issueDetailLoading: false,
  issueFullHydrating: false,
  issueDetailError: null,
  issueAssignableUsersByKey: {},
  selectedAssetId: initialDemo.assetObjects[8]?.id ?? null,
  activeAssetSchemaId: initialDemo.assetSchemas[0]?.id ?? null,
  openTabs: [],
  activeTabId: WORKSPACE_TAB_ID,
  closedTabsHistory: [],
  recentlyViewedItems: [],
  pendingExplorerJql: null,

  commandPaletteOpen: false,
  createIssueModalOpen: false,
  createIssueDefaults: {},
  shortcutsModalOpen: false,

  activeTimer: null,
  pausedTimersByIssueKey: {},
  preferences: DEFAULT_PREFS,
  appUpdate: {
    phase: 'idle',
    mode: 'github-release',
    currentVersion: '',
    releaseUrl: GITHUB_RELEASES_URL,
  },
  toasts: [],

  initApp: async () => {
    const cfg = await dataService.loadInitialConfig();
    applyDomPreferences(cfg.preferences);
    const demo = loadDemoDataset();
    const isLiveStart = cfg.workspaceMode === 'live' && Boolean(cfg.connection?.hasStoredToken);
    const shouldRestoreSession = cfg.preferences?.restoreTabsOnLaunch !== false;
    const restoredTabs =
      shouldRestoreSession && Array.isArray(cfg.savedTabs) ? cfg.savedTabs : [];
    const candidateTabId = cfg.savedActiveTabId;
    const restoredActiveTabId =
      shouldRestoreSession &&
      candidateTabId &&
      (candidateTabId === WORKSPACE_TAB_ID || restoredTabs.some((t) => t.id === candidateTabId))
        ? candidateTabId
        : WORKSPACE_TAB_ID;
    const restoredActiveTab = restoredTabs.find((t) => t.id === restoredActiveTabId);
    const restoredView: NavView =
      shouldRestoreSession && cfg.savedActiveView ? cfg.savedActiveView : 'my-work';
    const restoredIssueKey =
      restoredActiveTab?.kind === 'issue' ? restoredActiveTab.issueKey ?? null : null;
    const defaultAssetId = isLiveStart
      ? null
      : demo.assetObjects.find((a) => a.status === 'Degraded')?.id ?? demo.assetObjects[0]?.id ?? null;
    const restoredAssetId =
      restoredActiveTab?.kind === 'asset' && restoredActiveTab.assetId
        ? restoredActiveTab.assetId
        : defaultAssetId;

    set({
      initialized: true,
      preferences: {
        ...DEFAULT_PREFS,
        ...cfg.preferences,
        liveWatch: normalizeLiveWatch(cfg.preferences?.liveWatch),
      },
      connection: cfg.connection,
      profiles: cfg.profiles ?? [],
      activeProfileId: cfg.activeProfileId ?? cfg.connection?.profileId ?? null,
      dpapiAvailable: cfg.dpapiAvailable,
      workspaceMode: isLiveStart ? 'live' : 'demo',
      activeView: restoredView,
      openTabs: restoredTabs,
      activeTabId: restoredActiveTabId,
      selectedIssueKey: restoredIssueKey,
      currentUser: demo.currentUser,
      users: isLiveStart ? [] : demo.users,
      projects: isLiveStart ? [] : demo.projects,
      boards: isLiveStart ? [] : demo.boards,
      sprints: isLiveStart ? [] : demo.sprints,
      serviceDesks: isLiveStart ? [] : demo.serviceDesks,
      queues: isLiveStart ? [] : recomputeQueueCounts(demo.queues, demo.issues),
      queueIssuesByQueueId: {},
      queueIssuesLoading: false,
      queueIssuesLoadingMore: false,
      queuesRefreshing: false,
      boardIssueKeysByBoardId: {},
      boardIssuesLoading: false,
      assetSchemas: isLiveStart ? [] : demo.assetSchemas,
      assetObjectTypes: isLiveStart ? [] : demo.assetObjectTypes,
      assetObjects: isLiveStart ? [] : demo.assetObjects,
      inspectedAssetById: {},
      assetReferenceOptionsCache: {},
      assetTypeAttributes: isLiveStart ? {} : DEMO_OBJECT_TYPE_ATTRIBUTES,
      assetsTotalCount: isLiveStart ? 0 : demo.assetObjects.length,
      assetsIsLast: true,
      assetsLoading: false,
      assetsQueryLabel: null,
      issues: isLiveStart ? [] : demo.issues,
      savedFilters: isLiveStart ? cfg.savedFilters ?? [] : demo.savedFilters,
      importedDashboards: cfg.importedDashboards ?? [],
      savedAssetSearches:
        cfg.savedAssetSearches && cfg.savedAssetSearches.length > 0
          ? cfg.savedAssetSearches
          : DEFAULT_SAVED_ASSET_SEARCHES,
      activeTimer: cfg.activeTimer ?? null,
      selectedAssetId: restoredAssetId,
      activeAssetSchemaId: isLiveStart ? null : demo.assetSchemas[0]?.id ?? null,
    });

    if (isLiveStart) {
      await get().syncLiveWorkspace();
      if (restoredActiveTab?.kind === 'issue' && restoredActiveTab.issueKey) {
        const hasIssue = get().issues.some((i) => i.key === restoredActiveTab.issueKey);
        if (!hasIssue) {
          get().openIssue(restoredActiveTab.issueKey);
        }
      } else if (restoredActiveTab?.kind === 'asset' && restoredActiveTab.assetId) {
        const hasAsset = get().assetObjects.some((a) => a.id === restoredActiveTab.assetId);
        if (!hasAsset) {
          void get().loadAssetDetails(restoredActiveTab.assetId);
        }
      }
    }
  },

  setActiveView: (view) => {
    set((s) => {
      const viewTabId = makeViewTabId(view);
      const hasPinnedViewTab = s.openTabs.some((t) => t.id === viewTabId);
      if (hasPinnedViewTab) {
        return {
          activeTabId: viewTabId,
          selectedIssueKey: null,
          issueDetailError: null,
          issueDetailLoading: false,
        };
      }
      return {
        activeView: view,
        activeTabId: WORKSPACE_TAB_ID,
        selectedIssueKey: null,
        issueDetailError: null,
        issueDetailLoading: false,
      };
    });
    schedulePersistSessionTabs(get);
  },

  openIssue: (issueKey) => {
    if (!issueKey) {
      const currentTabId = get().activeTabId;
      if (currentTabId.startsWith('issue:')) {
        get().closeTab(currentTabId);
      } else {
        set({
          selectedIssueKey: null,
          issueDetailError: null,
          issueDetailLoading: false,
        });
      }
      return;
    }

    const existing = get().issues.find((i) => i.key === issueKey);
    const { tabs, activeTabId } = upsertWorkspaceTab(get().openTabs, {
      id: makeIssueTabId(issueKey),
      kind: 'issue',
      issueKey,
      title: issueKey,
      subtitle: existing?.summary,
    });

    set((s) => ({
      openTabs: tabs,
      activeTabId,
      selectedIssueKey: issueKey,
      issueDetailError: null,
      issueDetailLoading: false,
      recentlyViewedItems: pushRecentItem(s.recentlyViewedItems, {
        id: `issue:${issueKey}`,
        kind: 'issue',
        issueKey,
        title: issueKey,
        subtitle: existing?.summary,
        viewedAt: new Date().toISOString(),
      }),
    }));
    schedulePersistSessionTabs(get);

    if (get().workspaceMode !== 'live') return;
    if (existing) return;

    const seq = ++issueLoadSeq;
    set({ issueDetailLoading: true });
    const safeKey = issueKey.replace(/"/g, '');
    void dataService.searchIssuesLive(`key = "${safeKey}"`, 1).then((res) => {
      if (seq !== issueLoadSeq || get().workspaceMode !== 'live') return;
      if (res.ok && res.issues.length > 0) {
        const loadedIssue = res.issues[0];
        const issueTabId = makeIssueTabId(issueKey);
        set((s) => ({
          issues: mergeIssuesByKey(s.issues, res.issues),
          openTabs: s.openTabs.map((tab) =>
            tab.id === issueTabId
              ? { ...tab, subtitle: loadedIssue?.summary ?? tab.subtitle }
              : tab
          ),
          recentlyViewedItems: s.recentlyViewedItems.map((item) =>
            item.id === issueTabId
              ? { ...item, subtitle: loadedIssue?.summary ?? item.subtitle }
              : item
          ),
          ...(s.selectedIssueKey === issueKey
            ? { issueDetailLoading: false, issueDetailError: null }
            : {}),
        }));
      } else if (get().selectedIssueKey === issueKey) {
        set({
          issueDetailLoading: false,
          issueDetailError: res.error || `Could not load ${issueKey} from Jira Cloud.`,
        });
      }
    });
  },

  openAsset: (assetId, switchToView = false) => {
    const target =
      get().assetObjects.find((a) => a.id === assetId) ??
      (assetId ? get().inspectedAssetById[assetId] : undefined);
    set((s) => {
      const assetsTabId = makeViewTabId('assets');
      const hasAssetsViewTab = s.openTabs.some((t) => t.id === assetsTabId);
      const nextNavState = switchToView
        ? hasAssetsViewTab
          ? {
              activeTabId: assetsTabId,
              selectedIssueKey: null,
              issueDetailError: null,
              issueDetailLoading: false,
            }
          : {
              activeView: 'assets' as NavView,
              activeTabId: WORKSPACE_TAB_ID,
              selectedIssueKey: null,
              issueDetailError: null,
              issueDetailLoading: false,
            }
        : {};

      return {
        selectedAssetId: assetId,
        activeAssetSchemaId: target ? target.schemaId : s.activeAssetSchemaId,
        recentlyViewedItems:
          assetId && target
            ? pushRecentItem(s.recentlyViewedItems, {
                id: `asset:${assetId}`,
                kind: 'asset',
                assetId,
                title: target.objectKey,
                subtitle: target.label,
                viewedAt: new Date().toISOString(),
              })
            : s.recentlyViewedItems,
        ...nextNavState,
      };
    });
    if (assetId && !target && get().workspaceMode === 'live') {
      void get().loadAssetDetails(assetId);
    }
  },

  openAssetTab: (assetId) => {
    const target =
      get().assetObjects.find((a) => a.id === assetId) ??
      get().inspectedAssetById[assetId];
    set((s) => {
      const { tabs, activeTabId } = upsertWorkspaceTab(s.openTabs, {
        id: makeAssetTabId(assetId),
        kind: 'asset',
        assetId,
        title: target?.objectKey ?? `#${assetId}`,
        subtitle: target?.label,
      });
      return {
        openTabs: tabs,
        activeTabId,
        selectedAssetId: assetId,
        activeAssetSchemaId: target ? target.schemaId : s.activeAssetSchemaId,
        selectedIssueKey: null,
        issueDetailError: null,
        issueDetailLoading: false,
        recentlyViewedItems: pushRecentItem(s.recentlyViewedItems, {
          id: `asset:${assetId}`,
          kind: 'asset',
          assetId,
          title: target?.objectKey ?? `#${assetId}`,
          subtitle: target?.label,
          viewedAt: new Date().toISOString(),
        }),
      };
    });
    schedulePersistSessionTabs(get);
    if (!target && get().workspaceMode === 'live') {
      void get().loadAssetDetails(assetId);
    }
  },

  openViewTab: (view, title) => {
    const state = get();
    if (state.activeView === view) {
      set({
        activeTabId: WORKSPACE_TAB_ID,
        selectedIssueKey: null,
        issueDetailError: null,
        issueDetailLoading: false,
      });
      schedulePersistSessionTabs(get);
      return;
    }
    const { tabs, activeTabId } = upsertWorkspaceTab(state.openTabs, {
      id: makeViewTabId(view),
      kind: 'view',
      view,
      title: title ?? DEFAULT_VIEW_TITLES[view] ?? view,
    });
    set({
      openTabs: tabs,
      activeTabId,
      selectedIssueKey: null,
      issueDetailError: null,
      issueDetailLoading: false,
    });
    schedulePersistSessionTabs(get);
  },

  activateTab: (tabId) => {
    if (tabId === WORKSPACE_TAB_ID) {
      set({
        activeTabId: WORKSPACE_TAB_ID,
        selectedIssueKey: null,
        issueDetailError: null,
        issueDetailLoading: false,
      });
      schedulePersistSessionTabs(get);
      return;
    }

    const state = get();
    const tab = state.openTabs.find((t) => t.id === tabId);
    if (!tab) return;

    if (tab.kind === 'issue' && tab.issueKey) {
      const issueKey = tab.issueKey;
      const existing = state.issues.find((i) => i.key === issueKey);
      set({
        activeTabId: tab.id,
        selectedIssueKey: issueKey,
        issueDetailError: null,
        issueDetailLoading: false,
      });
      schedulePersistSessionTabs(get);
      if (state.workspaceMode === 'live' && !existing) {
        get().openIssue(issueKey);
      }
      return;
    }

    if (tab.kind === 'asset' && tab.assetId) {
      const target = state.assetObjects.find((a) => a.id === tab.assetId);
      set({
        activeTabId: tab.id,
        selectedAssetId: tab.assetId,
        activeAssetSchemaId: target ? target.schemaId : state.activeAssetSchemaId,
        selectedIssueKey: null,
        issueDetailError: null,
        issueDetailLoading: false,
      });
      schedulePersistSessionTabs(get);
      return;
    }

    set({
      activeTabId: tab.id,
      selectedIssueKey: null,
      issueDetailError: null,
      issueDetailLoading: false,
    });
    schedulePersistSessionTabs(get);
  },

  closeTab: (tabId) => {
    set((s) => {
      const closing = s.openTabs.find((t) => t.id === tabId);
      const { tabs, activeTabId } = closeWorkspaceTab(s.openTabs, s.activeTabId, tabId);
      return {
        openTabs: tabs,
        activeTabId,
        closedTabsHistory: closing
          ? pushClosedTab(s.closedTabsHistory, [closing])
          : s.closedTabsHistory,
        ...syncSelectionForTab(tabs, activeTabId, s.selectedAssetId),
      };
    });
    schedulePersistSessionTabs(get);
  },

  closeOtherTabs: (tabId) => {
    set((s) => {
      const closing = s.openTabs.filter((t) => t.id !== tabId);
      const { tabs, activeTabId } = closeOtherWorkspaceTabs(s.openTabs, tabId);
      return {
        openTabs: tabs,
        activeTabId,
        closedTabsHistory: pushClosedTab(s.closedTabsHistory, closing),
        ...syncSelectionForTab(tabs, activeTabId, s.selectedAssetId),
      };
    });
    schedulePersistSessionTabs(get);
  },

  closeAllTabs: () => {
    set((s) => {
      const closing = s.openTabs;
      const { tabs, activeTabId } = closeAllWorkspaceTabs();
      return {
        openTabs: tabs,
        activeTabId,
        closedTabsHistory: pushClosedTab(s.closedTabsHistory, closing),
        ...syncSelectionForTab(tabs, activeTabId, s.selectedAssetId),
      };
    });
    schedulePersistSessionTabs(get);
  },

  reopenLastClosedTab: () => {
    const state = get();
    const { tab, closedStack } = popClosedTab(state.closedTabsHistory, state.openTabs);
    if (!tab) {
      if (state.closedTabsHistory.length > 0) {
        set({ closedTabsHistory: [] });
      }
      return;
    }

    set({ closedTabsHistory: closedStack });
    if (tab.kind === 'issue' && tab.issueKey) {
      state.openIssue(tab.issueKey);
    } else if (tab.kind === 'asset' && tab.assetId) {
      state.openAssetTab(tab.assetId);
    } else if (tab.kind === 'view' && tab.view) {
      state.openViewTab(tab.view, tab.title);
    }
  },

  cycleTab: (delta) => {
    const state = get();
    const nextTabId = cycleWorkspaceTab(state.openTabs, state.activeTabId, delta);
    state.activateTab(nextTabId);
  },

  openExplorerWithJql: (jql) => {
    set({
      activeView: 'explorer',
      activeTabId: WORKSPACE_TAB_ID,
      pendingExplorerJql: jql,
      selectedIssueKey: null,
      issueDetailError: null,
      issueDetailLoading: false,
    });
    schedulePersistSessionTabs(get);
  },

  clearPendingExplorerJql: () => set({ pendingExplorerJql: null }),

  setActiveAssetSchemaId: (schemaId) => set({ activeAssetSchemaId: schemaId }),

  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),

  openCreateIssueModal: (defaults = {}) =>
    set({ createIssueModalOpen: true, createIssueDefaults: defaults }),

  closeCreateIssueModal: () => set({ createIssueModalOpen: false, createIssueDefaults: {} }),

  setShortcutsModalOpen: (open) => set({ shortcutsModalOpen: open }),

  pushToast: (toast) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    set((s) => ({ toasts: [...s.toasts, { ...toast, id }] }));
    const ttl = toast.durationMs ?? (toast.issueKey ? 8500 : 4200);
    setTimeout(() => {
      get().dismissToast(id);
    }, ttl);
  },

  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  updatePreferences: (patch) => {
    const prev = get().preferences;
    const next: AppPreferences = {
      ...prev,
      ...patch,
      liveWatch: normalizeLiveWatch(patch.liveWatch ?? prev.liveWatch),
    };
    applyDomPreferences(next);
    set({ preferences: next });
    void dataService.savePreferences(next);
  },

  setAppUpdateState: (state) => set({ appUpdate: state }),

  checkForUpdates: async (options) => {
    const silent = Boolean(options?.silent);
    const res = await dataService.checkForUpdates();
    set({ appUpdate: res });

    if (res.phase === 'available') {
      get().pushToast({
        type: 'info',
        title: `Update v${res.latestVersion ?? 'available'} ready on GitHub`,
        description:
          res.mode === 'auto'
            ? 'Open Appearance → Software Updates to download and install.'
            : 'Open Appearance → Software Updates to download the latest installer.',
        badge: 'Update',
        durationMs: 7000,
      });
    } else if (!silent && res.phase === 'up-to-date') {
      get().pushToast({
        type: 'success',
        title: `You're up to date (v${res.currentVersion})`,
        description: 'JIRA Desktop is running the latest GitHub release.',
      });
    } else if (!silent && res.phase === 'error') {
      get().pushToast({
        type: 'error',
        title: 'Update check failed',
        description: res.error,
      });
    }
  },

  downloadAppUpdate: async () => {
    const res = await dataService.downloadUpdate();
    set({ appUpdate: res });
    if (res.phase === 'error') {
      get().pushToast({
        type: 'error',
        title: 'Update download failed',
        description: res.error,
      });
    }
  },

  installAppUpdate: async () => {
    const res = await dataService.installUpdate();
    if (!res.ok) {
      get().pushToast({
        type: 'error',
        title: 'Could not launch update installer',
        description: res.error,
      });
    }
  },

  openUpdateReleasePage: async () => {
    await dataService.openUpdateReleasePage();
  },

  updateLiveWatch: (patch) => {
    const current = normalizeLiveWatch(get().preferences.liveWatch);
    get().updatePreferences({
      liveWatch: normalizeLiveWatch({ ...current, ...patch }),
    });
  },

  toggleWatchQueue: (queueId) => {
    const lw = normalizeLiveWatch(get().preferences.liveWatch);
    const queue = get().queues.find((q) => q.id === queueId);
    const exists = lw.watchedQueueIds.includes(queueId);
    const nextIds = exists
      ? lw.watchedQueueIds.filter((id) => id !== queueId)
      : [...lw.watchedQueueIds, queueId];
    const nextScope = isSelectedScopeMode(lw.scopeMode)
      ? lw.scopeMode
      : 'selected-queues-only';

    get().updateLiveWatch({
      watchedQueueIds: nextIds,
      ...(exists ? {} : { scopeMode: nextScope, enabled: true }),
    });

    if (queue) {
      const remainingCount =
        nextIds.length + lw.watchedDashboardGadgetIds.length + lw.watchedProjectKeys.length;
      get().pushToast({
        type: exists ? 'info' : 'success',
        title: exists ? `Stopped watching "${queue.name}"` : `Watching queue "${queue.name}"`,
        description: exists
          ? remainingCount === 0
            ? lw.scopeMode === 'selected-queues-only'
              ? 'No queues or projects selected — no live alerts will fire until you select one.'
              : 'No queues or projects selected — only My Work alerts will fire unless you add one.'
            : undefined
          : nextScope === 'selected-queues-only'
          ? 'Alerts filtered strictly to selected queues only.'
          : 'Alerts scoped to Selected Queues + My Work.',
      });
    }
  },

  toggleWatchDashboardGadget: (dashboardId, gadgetId) => {
    const lw = normalizeLiveWatch(get().preferences.liveWatch);
    const watchId = makeDashboardGadgetWatchId(dashboardId, gadgetId);
    const dashboard = get().importedDashboards.find((d) => d.id === dashboardId);
    const gadget = dashboard?.gadgets.find((g) => g.id === gadgetId);
    const exists = lw.watchedDashboardGadgetIds.includes(watchId);

    if (!exists && !gadget?.resolvedJql?.trim()) {
      get().pushToast({
        type: 'info',
        title: 'No JQL query on this gadget',
        description: 'This gadget has no JQL filter to watch for live alerts.',
      });
      return;
    }

    const nextIds = exists
      ? lw.watchedDashboardGadgetIds.filter((id) => id !== watchId)
      : [...lw.watchedDashboardGadgetIds, watchId];
    const nextScope = isSelectedScopeMode(lw.scopeMode)
      ? lw.scopeMode
      : 'selected-queues-only';

    get().updateLiveWatch({
      watchedDashboardGadgetIds: nextIds,
      ...(exists ? {} : { scopeMode: nextScope, enabled: true }),
    });

    const label = gadget?.title || gadget?.filterName || 'Dashboard Queue';
    const remainingCount =
      nextIds.length + lw.watchedQueueIds.length + lw.watchedProjectKeys.length;
    get().pushToast({
      type: exists ? 'info' : 'success',
      title: exists ? `Stopped watching "${label}"` : `Watching "${label}"`,
      description: exists
        ? remainingCount === 0
          ? lw.scopeMode === 'selected-queues-only'
            ? 'No queues or projects selected — no live alerts will fire until you select one.'
            : 'No queues or projects selected — only My Work alerts will fire unless you add one.'
          : dashboard
          ? `From ${dashboard.name}`
          : undefined
        : `${dashboard ? `${dashboard.name} · ` : ''}${
            nextScope === 'selected-queues-only'
              ? 'Alerts filtered strictly to selected queues only.'
              : 'Alerts scoped to Selected Queues + My Work.'
          }`,
    });
  },

  dispatchLiveWatchAlerts: (alerts) => {
    if (alerts.length === 0) return;
    const lw = normalizeLiveWatch(get().preferences.liveWatch);
    if (lw.muted) return;

    if (lw.inAppToasts) {
      alerts.slice(0, 3).forEach((alert) => {
        get().pushToast({
          type:
            alert.kind === 'mention' || alert.priority === 'Highest'
              ? 'warning'
              : 'info',
          title: alert.title,
          description: alert.description,
          issueKey: alert.issueKey,
          badge: alert.badge,
          actionLabel: 'Open',
          durationMs: 9000,
        });
      });

      if (alerts.length > 3) {
        get().pushToast({
          type: 'info',
          title: `+${alerts.length - 3} more Jira updates arrived`,
          description: 'Open My Work → Notifications & Comments to review all updates.',
          durationMs: 7000,
        });
      }
    }

    if (lw.desktopNotifications) {
      alerts.slice(0, 3).forEach((alert) => {
        void dataService.showDesktopNotification({
          title: alert.title,
          body: alert.description,
          issueKey: alert.issueKey,
        });
      });
    }
  },

  pollLiveUpdates: async () => {
    const state = get();
    const lw = normalizeLiveWatch(state.preferences.liveWatch);
    if (
      state.workspaceMode !== 'live' ||
      !lw.enabled ||
      state.isSyncing ||
      state.isPollingUpdates
    ) {
      return;
    }

    const sinceIso =
      state.liveWatchLastCheckedAt ||
      state.lastSyncedAt ||
      new Date(Date.now() - lw.intervalSeconds * 1000).toISOString();

    const watchedServiceQueues: LiveWatchPollQueueTarget[] = state.queues
      .filter((q) => lw.watchedQueueIds.includes(q.id))
      .map((q) => ({
        id: q.id,
        serviceDeskId: q.serviceDeskId,
        name: q.name,
        jql: q.jql,
        sourceKind: 'service-queue',
      }));

    const watchedDashboardTargets: LiveWatchPollQueueTarget[] = getWatchableDashboardQueues(
      state.importedDashboards
    )
      .filter((dq) => lw.watchedDashboardGadgetIds.includes(dq.watchId))
      .map((dq) => ({
        id: dq.watchId,
        name: dq.name,
        jql: dq.jql,
        sourceKind: 'dashboard-gadget',
      }));

    const watchedQueues = [...watchedDashboardTargets, ...watchedServiceQueues];

    if (
      lw.scopeMode === 'selected-queues-only' &&
      watchedQueues.length === 0 &&
      lw.watchedProjectKeys.length === 0
    ) {
      set({ liveWatchLastCheckedAt: new Date().toISOString() });
      return;
    }

    const includePersonal =
      lw.scopeMode !== 'selected-queues-only' &&
      (lw.notifyAssignedToMe || lw.notifyCommentsAndMentions);

    set({ isPollingUpdates: true });
    const res = await dataService.pollUpdatesLive({
      sinceIso,
      scopeMode: lw.scopeMode,
      watchedProjectKeys: lw.watchedProjectKeys,
      watchedQueues,
      includePersonal,
    });
    if (!res.ok) {
      set({ isPollingUpdates: false });
      return;
    }

    const currentState = get();
    const baselineIssues = buildLiveWatchBaselineIssues(
      currentState.issues,
      currentState.importedDashboards,
      lw.watchedDashboardGadgetIds
    );
    const alerts = detectLiveWatchAlerts(
      baselineIssues,
      res.issues,
      currentState.currentUser,
      lw,
      currentState.queues,
      {
        importedDashboards: currentState.importedDashboards,
        serverEvaluatedQueueIds: res.evaluatedQueueIds,
      }
    );

    if (res.issues.length > 0) {
      set((s) => {
        const mergedIssues = mergeIssuesByKey(s.issues, res.issues);
        let nextDashboards = s.importedDashboards;
        let dashboardsChanged = false;
        const watchedDashIds = new Set(lw.watchedDashboardGadgetIds);

        if (watchedDashIds.size > 0 && s.importedDashboards.length > 0) {
          nextDashboards = s.importedDashboards.map((dash) => {
            let dashChanged = false;
            const nextGadgets = dash.gadgets.map((g) => {
              const watchId = makeDashboardGadgetWatchId(dash.id, g.id);
              if (!watchedDashIds.has(watchId)) return g;
              const matching = res.issues.filter((iss) => iss.queueIds?.includes(watchId));
              if (matching.length === 0) return g;
              dashChanged = true;
              const matchingMap = new Map(matching.map((m) => [m.key, m]));
              const existingKeys = new Set(g.issues.map((i) => i.key));
              const updatedExisting = g.issues.map((item) => matchingMap.get(item.key) ?? item);
              const brandNew = matching.filter((m) => !existingKeys.has(m.key));
              return {
                ...g,
                issues: [...brandNew, ...updatedExisting],
                totalCount: g.totalCount + brandNew.length,
              };
            });
            if (!dashChanged) return dash;
            dashboardsChanged = true;
            return { ...dash, gadgets: nextGadgets };
          });
          if (dashboardsChanged) {
            void dataService.saveImportedDashboards(nextDashboards);
          }
        }

        return {
          issues: mergedIssues,
          queues: recomputeQueueCounts(s.queues, mergedIssues),
          ...(dashboardsChanged ? { importedDashboards: nextDashboards } : {}),
          liveWatchLastCheckedAt: res.checkedAt,
          isPollingUpdates: false,
        };
      });
      if (
        get().workspaceMode === 'live' &&
        (watchedServiceQueues.length > 0 ||
          lw.scopeMode === 'all-projects' ||
          lw.watchedProjectKeys.length > 0)
      ) {
        void get().refreshLiveQueues();
      }
    } else {
      set({
        liveWatchLastCheckedAt: res.checkedAt,
        isPollingUpdates: false,
      });
    }

    if (alerts.length > 0) {
      get().dispatchLiveWatchAlerts(alerts);
    }
  },

  triggerTestNotification: () => {
    const s = get();
    const sample =
      s.issues.find((i) => i.status.category !== 'done' && i.priority === 'Highest') ??
      s.issues[0];
    const issueKey = sample?.key ?? 'PLAT-103';
    const title = `Live Watch Active · ${issueKey}`;
    const body =
      sample?.summary ??
      'Desktop notifications & clickable issue alerts are enabled.';

    get().pushToast({
      type: 'info',
      title,
      description: body,
      issueKey,
      badge: 'Test Alert',
      actionLabel: 'Open',
      durationMs: 9000,
    });

    if (normalizeLiveWatch(s.preferences.liveWatch).desktopNotifications) {
      void dataService.showDesktopNotification({
        title,
        body,
        issueKey,
      });
    }
  },

  simulateIncomingTicket: (targetQueueId) => {
    const s = get();
    const lw = normalizeLiveWatch(s.preferences.liveWatch);
    const allDashQueues = getWatchableDashboardQueues(s.importedDashboards);
    const parsedDashTarget = targetQueueId ? parseDashboardGadgetWatchId(targetQueueId) : null;
    const targetDashQueue = parsedDashTarget
      ? allDashQueues.find((dq) => dq.watchId === targetQueueId)
      : !targetQueueId && lw.watchedDashboardGadgetIds.length > 0 && lw.watchedQueueIds.length === 0
      ? allDashQueues.find((dq) => lw.watchedDashboardGadgetIds.includes(dq.watchId))
      : undefined;

    const chosenQueueId =
      (!targetDashQueue && targetQueueId) ||
      lw.watchedQueueIds.find((id) => id !== 'q-all') ||
      lw.watchedQueueIds[0] ||
      'q-unassigned';
    const targetQueue = targetDashQueue
      ? undefined
      : s.queues.find((q) => q.id === chosenQueueId);
    const desk = targetQueue
      ? s.serviceDesks.find((d) => d.id === targetQueue.serviceDeskId)
      : undefined;

    const dashProjectMatch = targetDashQueue
      ? /\bproject\s*(?:=|IN)\s*\(?["']?([A-Z][A-Z0-9_]+)["']?/i.exec(targetDashQueue.jql)
      : null;
    const dashMatchedProject = dashProjectMatch
      ? s.projects.find((p) => p.key.toUpperCase() === dashProjectMatch[1].toUpperCase())
      : undefined;

    const preferredProject =
      dashMatchedProject ??
      (desk ? s.projects.find((p) => p.key === desk.projectKey) : undefined) ??
      (lw.watchedProjectKeys.length > 0
        ? s.projects.find((p) => lw.watchedProjectKeys.includes(p.key))
        : s.projects.find((p) => p.projectTypeKey === 'service_desk')) ??
      s.projects[0];
    const projectKey = preferredProject?.key ?? 'ITSD';
    const existingNums = s.issues
      .filter((i) => i.projectKey === projectKey)
      .map((i) => Number(i.key.split('-')[1] ?? 0))
      .filter((n) => !Number.isNaN(n));
    const nextNum = (existingNums.length > 0 ? Math.max(...existingNums) : 300) + 1;
    const key = `${projectKey}-${nextNum}`;
    const reporter =
      s.users.find((u) => u.accountId !== s.currentUser.accountId) ??
      ({
        accountId: 'usr-incoming',
        displayName: 'Marcus Chen',
        avatarColor: '#10B981',
      } satisfies UserRef);
    const nowIso = new Date().toISOString();

    const isApprovalQueue = targetQueue?.id === 'q-approvals';
    const isSlaQueue = targetQueue?.id === 'q-sla-risk';
    const isIncidentQueue =
      targetQueue?.id === 'q-incidents' ||
      Boolean(targetDashQueue && /issuetype\s*(?:=|IN)[^)]*Incident/i.test(targetDashQueue.jql)) ||
      preferredProject?.projectTypeKey === 'service_desk';
    const assignToCurrentUser = Boolean(
      targetDashQueue && /assignee\s*=\s*currentUser\(\)/i.test(targetDashQueue.jql)
    );

    const newIssue: Issue = {
      id: `iss-sim-${Date.now()}`,
      key,
      projectKey,
      summary: targetDashQueue
        ? `Incoming live ticket for ${targetDashQueue.name}: elevated checkout gateway 502 rate on edge-us-east`
        : isApprovalQueue
        ? `Emergency firewall change awaiting approval for edge-us-east`
        : `Incoming live ticket: elevated checkout gateway 502 rate on edge-us-east`,
      descriptionText:
        'Simulated real-time ticket arrival triggered from Live Watch to preview queue-scoped notification cards & native desktop alerts.',
      descriptionAdf: textToAdf(
        'Simulated real-time ticket arrival triggered from Live Watch to preview queue-scoped notification cards & native desktop alerts.'
      ),
      status: isApprovalQueue
        ? STATUS_CATALOG.waitingApproval
        : preferredProject?.projectTypeKey === 'service_desk'
        ? STATUS_CATALOG.waitingSupport
        : STATUS_CATALOG.todo,
      priority: isSlaQueue ? 'Highest' : 'High',
      issueType: isApprovalQueue
        ? 'Change'
        : isIncidentQueue
        ? 'Incident'
        : 'Bug',
      reporter,
      assignee: assignToCurrentUser ? s.currentUser : undefined,
      labels: ['live-watch', 'triage'],
      created: nowIso,
      updated: nowIso,
      linkedAssetIds: [],
      comments: [],
      worklogs: [],
      subtasks: [],
      issueLinks: [],
      history: [],
      serviceDeskId:
        desk?.id ?? (preferredProject?.projectTypeKey === 'service_desk' ? 'sd-1' : undefined),
      queueIds: targetDashQueue
        ? [targetDashQueue.watchId]
        : preferredProject?.projectTypeKey === 'service_desk' || targetQueue
        ? Array.from(
            new Set([
              'q-all',
              ...(targetQueue ? [targetQueue.id] : []),
            ])
          )
        : undefined,
      requestType:
        preferredProject?.projectTypeKey === 'service_desk'
          ? 'Report a System Problem'
          : undefined,
      slas: isSlaQueue
        ? [
            {
              id: `sla-sim-${Date.now()}`,
              name: 'Time to First Response',
              ongoingCycle: {
                breached: false,
                paused: false,
                remainingMillis: 25 * 60_000,
                goalMillis: 60 * 60_000,
                elapsedMillis: 35 * 60_000,
                startedAtMs: Date.now(),
              },
            },
          ]
        : undefined,
      approvals: isApprovalQueue
        ? [
            {
              id: `app-sim-${Date.now()}`,
              name: 'Emergency Change Approval',
              finalDecision: 'pending',
              canAnswerApproval: true,
              approvers: [{ user: s.currentUser, decision: 'pending' }],
            },
          ]
        : undefined,
    };

    const alerts = detectLiveWatchAlerts(
      s.issues,
      [newIssue],
      s.currentUser,
      lw,
      s.queues,
      { importedDashboards: s.importedDashboards }
    );
    const updatedIssues = [newIssue, ...s.issues];
    set({
      issues: updatedIssues,
      queues: recomputeQueueCounts(s.queues, updatedIssues),
      liveWatchLastCheckedAt: nowIso,
    });
    persistIfDemo(get());

    if (alerts.length > 0) {
      get().dispatchLiveWatchAlerts(alerts);
    } else {
      get().pushToast({
        type: 'info',
        title: `New ticket · ${newIssue.key}`,
        description: `${newIssue.summary} (silenced by current scope "${lw.scopeMode}")`,
        issueKey: newIssue.key,
        badge: 'Preview Only',
        actionLabel: 'Open',
        durationMs: 9000,
      });
    }
    return newIssue;
  },

  transitionIssueStatus: async (
    issueKey,
    nextStatus,
    liveTransitionId,
    transitionFields,
    transitionComment
  ) => {
    const prev = get().issues;
    const nowIso = new Date().toISOString();
    const user = get().currentUser;

    set((s) => {
      const updated = s.issues.map((issue) => {
        if (issue.key !== issueKey) return issue;
        const rawRes = transitionFields?.resolution as Record<string, any> | string | undefined;
        const nextResolution =
          typeof rawRes === 'string'
            ? rawRes
            : rawRes?.name ?? rawRes?.value ?? rawRes?.id ?? issue.resolution;
        const extraComment =
          get().workspaceMode === 'demo' && transitionComment?.trim()
            ? [
                ...issue.comments,
                {
                  id: `cmt-${Date.now()}`,
                  author: user,
                  bodyText: transitionComment.trim(),
                  bodyAdf: textToAdf(transitionComment.trim()),
                  created: nowIso,
                },
              ]
            : issue.comments;
        return {
          ...issue,
          status: nextStatus,
          resolution: nextResolution,
          comments: extraComment,
          updated: nowIso,
          history: [
            {
              id: `hist-${Date.now()}`,
              author: user,
              field: 'Status',
              fromValue: issue.status.name,
              toValue: nextStatus.name,
              created: nowIso,
            },
            ...issue.history,
          ],
        };
      });
      return {
        issues: updated,
        queues: recomputeQueueCounts(s.queues, updated),
      };
    });

    if (get().workspaceMode === 'live') {
      let transitionId = liveTransitionId;
      if (!transitionId) {
        const opts = await dataService.getTransitions(issueKey);
        const match = opts.find(
          (o) =>
            o.toStatus.name.toLowerCase() === nextStatus.name.toLowerCase() ||
            o.name.toLowerCase() === nextStatus.name.toLowerCase()
        );
        transitionId = match?.id;
      }
      if (!transitionId) {
        set({ issues: prev });
        get().pushToast({
          type: 'error',
          title: `No workflow transition to "${nextStatus.name}"`,
          description: `Check Jira workflow rules for ${issueKey}.`,
        });
        return;
      }
      const res = await dataService.transitionIssueLive(
        issueKey,
        transitionId,
        transitionFields,
        transitionComment
      );
      if (!res.ok) {
        set({ issues: prev });
        get().pushToast({ type: 'error', title: 'Transition failed', description: res.error });
        return;
      }
      void get().refreshLiveQueues();
      if ((transitionFields && Object.keys(transitionFields).length > 0) || transitionComment?.trim()) {
        void get().loadIssueFull(issueKey);
      }
    } else {
      persistIfDemo(get());
    }

    get().pushToast({
      type: 'success',
      title: `${issueKey} moved to ${nextStatus.name}`,
    });
  },

  updateIssue: async (issueKey, patch) => {
    const prev = get().issues;
    const nowIso = new Date().toISOString();

    set((s) => {
      const updated = s.issues.map((issue) => {
        if (issue.key !== issueKey) return issue;
        const nextDescAdf =
          patch.descriptionAdf !== undefined
            ? patch.descriptionAdf
            : patch.descriptionText !== undefined
            ? textToAdf(patch.descriptionText)
            : issue.descriptionAdf;
        const nextDescText =
          patch.descriptionText !== undefined
            ? patch.descriptionText
            : patch.descriptionAdf !== undefined
            ? adfToPlainText(patch.descriptionAdf)
            : issue.descriptionText;
        return {
          ...issue,
          ...patch,
          descriptionAdf: nextDescAdf,
          descriptionText: nextDescText,
          updated: nowIso,
        };
      });
      return {
        issues: updated,
        queues: recomputeQueueCounts(s.queues, updated),
      };
    });

    if (get().workspaceMode === 'live') {
      const res = await dataService.updateIssueLive(issueKey, patch);
      if (!res.ok) {
        set({ issues: prev });
        get().pushToast({ type: 'error', title: 'Update failed', description: res.error });
        return;
      }
    } else {
      persistIfDemo(get());
    }
  },

  loadIssueFull: async (issueKey) => {
    if (get().workspaceMode !== 'live' || !issueKey) return;
    const seq = ++issueFullSeq;
    set({ issueFullHydrating: true });
    const res = await dataService.getIssueFullLive(issueKey);
    if (seq !== issueFullSeq || get().workspaceMode !== 'live') return;
    if (!res.ok || !res.issue) {
      set({ issueFullHydrating: false });
      return;
    }

    const hydrated = res.issue;
    const assignable = res.assignableUsers ?? [];

    set((s) => {
      const mergedUsersMap = new Map(s.users.map((u) => [u.accountId, u]));
      for (const u of assignable) {
        mergedUsersMap.set(u.accountId, u);
      }
      return {
        issueFullHydrating: false,
        users: Array.from(mergedUsersMap.values()),
        issueAssignableUsersByKey: {
          ...s.issueAssignableUsersByKey,
          [issueKey]: assignable,
        },
        issues: mergeIssuesByKey(s.issues, [hydrated]),
      };
    });
  },

  updateIssueCustomField: async (issueKey, field, nextValue, displayValue) => {
    const prev = get().issues;
    const nowIso = new Date().toISOString();
    const user = get().currentUser;

    set((s) => ({
      issues: s.issues.map((iss) => {
        if (iss.key !== issueKey) return iss;
        const prevFields = iss.customFields ?? [];
        const exists = prevFields.some((f) => f.key === field.key);
        const updatedField: IssueDetailField = {
          ...field,
          displayValue,
          rawValue: nextValue,
        };
        const nextFields = exists
          ? prevFields.map((f) => (f.key === field.key ? updatedField : f))
          : [...prevFields, updatedField];

        return {
          ...iss,
          updated: nowIso,
          components:
            field.key === 'components'
              ? displayValue
                  .split(',')
                  .map((x) => x.trim())
                  .filter(Boolean)
              : iss.components,
          environment: field.key === 'environment' ? displayValue || undefined : iss.environment,
          customFields: nextFields,
          history: [
            {
              id: `hist-${Date.now()}`,
              author: user,
              field: field.name,
              fromValue: field.displayValue || undefined,
              toValue: displayValue || '(cleared)',
              created: nowIso,
            },
            ...iss.history,
          ],
        };
      }),
    }));

    if (get().workspaceMode === 'live') {
      const payload = buildJiraFieldUpdatePayload(field, nextValue);
      const res = await dataService.updateIssueFieldLive(issueKey, field.key, payload);
      if (!res.ok) {
        set({ issues: prev });
        get().pushToast({
          type: 'error',
          title: `Failed to update ${field.name}`,
          description: res.error,
        });
        return false;
      }
      if (res.issue) {
        set((s) => ({
          issues: mergeIssuesByKey(s.issues, [res.issue!]),
        }));
      }
    } else {
      persistIfDemo(get());
    }

    get().pushToast({
      type: 'success',
      title: `Updated ${field.name}`,
      description: displayValue ? `${issueKey} · ${displayValue}` : `${issueKey} · cleared`,
    });
    return true;
  },

  createIssue: async (input) => {
    if (get().workspaceMode === 'live') {
      const res = await dataService.createIssueLive(input);
      if (!res.ok || !res.issue) {
        get().pushToast({ type: 'error', title: 'Create issue failed', description: res.error });
        return null;
      }
      set((s) => {
        const nextBoardsMap = { ...s.boardIssueKeysByBoardId };
        for (const [bId, entry] of Object.entries(nextBoardsMap)) {
          const boardObj = s.boards.find((b) => b.id === bId);
          const sprintMatch = input.sprintId && entry.activeSprintId === input.sprintId;
          const projectMatch = !entry.activeSprintId && boardObj?.projectKey === res.issue!.projectKey;
          if ((sprintMatch || projectMatch) && !entry.issueKeys.includes(res.issue!.key)) {
            nextBoardsMap[bId] = {
              ...entry,
              issueKeys: [res.issue!.key, ...entry.issueKeys],
            };
          }
        }
        return {
          issues: [res.issue!, ...s.issues],
          boardIssueKeysByBoardId: nextBoardsMap,
        };
      });
      void get().refreshLiveQueues();
      get().pushToast({ type: 'success', title: `Created ${res.issue.key}` });
      return res.issue;
    }

    const s = get();
    const existingNums = s.issues
      .filter((i) => i.projectKey === input.projectKey)
      .map((i) => Number(i.key.split('-')[1] ?? 0))
      .filter((n) => !Number.isNaN(n));
    const nextNum = (existingNums.length > 0 ? Math.max(...existingNums) : 100) + 1;
    const key = `${input.projectKey}-${nextNum}`;
    const nowIso = new Date().toISOString();
    const assignee = input.assigneeAccountId
      ? s.users.find((u) => u.accountId === input.assigneeAccountId)
      : undefined;
    const reporter =
      (input.reporterAccountId
        ? s.users.find((u) => u.accountId === input.reporterAccountId)
        : undefined) ?? s.currentUser;
    const project = s.projects.find((p) => p.key === input.projectKey);

    const newIssue: Issue = {
      id: `iss-${Date.now()}`,
      key,
      projectKey: input.projectKey,
      summary: input.summary,
      descriptionText: input.descriptionText,
      descriptionAdf: textToAdf(input.descriptionText),
      status:
        project?.projectTypeKey === 'service_desk'
          ? STATUS_CATALOG.waitingSupport
          : input.sprintId
          ? STATUS_CATALOG.todo
          : STATUS_CATALOG.backlog,
      priority: input.priority,
      issueType: input.issueType,
      assignee,
      reporter,
      labels: input.labels,
      created: nowIso,
      updated: nowIso,
      startDate: nowIso.slice(0, 10),
      dueDate: input.dueDate || undefined,
      storyPoints: input.storyPoints,
      sprintId: input.sprintId || undefined,
      epicKey: input.epicKey || undefined,
      linkedAssetIds: input.linkedAssetIds,
      comments: [],
      worklogs: [],
      subtasks: [],
      issueLinks: [],
      history: [],
      serviceDeskId: project?.projectTypeKey === 'service_desk' ? 'sd-1' : undefined,
      queueIds: project?.projectTypeKey === 'service_desk' ? ['q-all'] : undefined,
      requestType:
        project?.projectTypeKey === 'service_desk' ? input.issueType : undefined,
      slas:
        project?.projectTypeKey === 'service_desk'
          ? [
              {
                id: `sla-tfr-${Date.now()}`,
                name: 'Time to First Response',
                ongoingCycle: {
                  breached: false,
                  paused: false,
                  remainingMillis: 60 * 60 * 1000,
                  goalMillis: 60 * 60 * 1000,
                  elapsedMillis: 0,
                  startedAtMs: Date.now(),
                },
              },
            ]
          : undefined,
      watching: true,
    };

    // Update linked asset objects to reference this new issue key
    const updatedAssets = s.assetObjects.map((asset) => {
      if (!input.linkedAssetIds.includes(asset.id)) return asset;
      return {
        ...asset,
        connectedIssueKeys: Array.from(new Set([key, ...asset.connectedIssueKeys])),
      };
    });

    const updatedIssues = [newIssue, ...s.issues];
    set({
      issues: updatedIssues,
      assetObjects: updatedAssets,
      queues: recomputeQueueCounts(s.queues, updatedIssues),
    });
    persistIfDemo(get());

    get().pushToast({
      type: 'success',
      title: `Created ${key}`,
      description: input.summary,
    });
    return newIssue;
  },

  addComment: async (issueKey, bodyText, isInternal, bodyAdf) => {
    const trimmed = bodyText.trim();
    if (!trimmed) return;

    const effectiveAdf = bodyAdf ?? textToAdf(trimmed);

    if (get().workspaceMode === 'live') {
      const res = await dataService.addCommentLive(issueKey, trimmed, isInternal, effectiveAdf);
      if (!res.ok || !res.comment) {
        get().pushToast({ type: 'error', title: 'Comment failed', description: res.error });
        return;
      }
      const savedComment: IssueComment = {
        ...res.comment,
        isInternal: res.comment.isInternal ?? isInternal,
      };
      set((s) => ({
        issues: s.issues.map((i) =>
          i.key === issueKey
            ? { ...i, comments: [...i.comments, savedComment], updated: new Date().toISOString() }
            : i
        ),
      }));
      get().pushToast({
        type: 'success',
        title: savedComment.isInternal ? 'Internal note added' : 'Comment posted',
        description: issueKey,
      });
      return;
    }

    const newComment: IssueComment = {
      id: `cmt-${Date.now()}`,
      author: get().currentUser,
      bodyText: trimmed,
      bodyAdf: effectiveAdf,
      created: new Date().toISOString(),
      isInternal,
    };

    set((s) => ({
      issues: s.issues.map((i) =>
        i.key === issueKey
          ? { ...i, comments: [...i.comments, newComment], updated: new Date().toISOString() }
          : i
      ),
    }));
    persistIfDemo(get());
    get().pushToast({
      type: 'success',
      title: isInternal ? 'Internal note added' : 'Comment posted',
      description: issueKey,
    });
  },

  addIssueAttachments: async (issueKey, files) => {
    if (!files || files.length === 0) return [];
    const nowIso = new Date().toISOString();
    const user = get().currentUser;

    if (get().workspaceMode === 'live') {
      const res = await dataService.addIssueAttachmentsLive(issueKey, files);
      if (!res.ok) {
        get().pushToast({
          type: 'error',
          title: 'Attachment upload failed',
          description: res.error,
        });
        return [];
      }
      const added = res.attachments ?? [];
      set((s) => ({
        issues: s.issues.map((i) => {
          if (i.key !== issueKey) return i;
          const existing = i.attachments ?? [];
          const existingIds = new Set(existing.map((a) => a.id));
          const merged = [...existing, ...added.filter((a) => !existingIds.has(a.id))];
          return {
            ...i,
            attachments: merged,
            updated: nowIso,
            history: [
              {
                id: `hist-${Date.now()}`,
                author: user,
                field: 'Attachment',
                toValue: added.map((a) => a.filename).join(', '),
                created: nowIso,
              },
              ...i.history,
            ],
          };
        }),
      }));
      get().pushToast({
        type: 'success',
        title: `Attached ${added.length} file${added.length === 1 ? '' : 's'}`,
        description: `${issueKey} · ${added.map((a) => a.filename).join(', ')}`,
      });
      return added;
    }

    const addedDemo: IssueAttachment[] = files.map((file, idx) => {
      const mime = file.mimeType || 'application/octet-stream';
      const approxBytes = file.size ?? Math.floor((file.base64.length * 3) / 4);
      return {
        id: `att-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        filename: file.name,
        size: approxBytes,
        mimeType: mime,
        created: nowIso,
        authorName: user.displayName,
        previewDataUrl: `data:${mime};base64,${file.base64}`,
      };
    });

    set((s) => ({
      issues: s.issues.map((i) => {
        if (i.key !== issueKey) return i;
        return {
          ...i,
          attachments: [...(i.attachments ?? []), ...addedDemo],
          updated: nowIso,
          history: [
            {
              id: `hist-${Date.now()}`,
              author: user,
              field: 'Attachment',
              toValue: addedDemo.map((a) => a.filename).join(', '),
              created: nowIso,
            },
            ...i.history,
          ],
        };
      }),
    }));
    persistIfDemo(get());
    get().pushToast({
      type: 'success',
      title: `Attached ${addedDemo.length} file${addedDemo.length === 1 ? '' : 's'}`,
      description: `${issueKey} · ${addedDemo.map((a) => a.filename).join(', ')}`,
    });
    return addedDemo;
  },

  deleteIssueAttachment: async (issueKey, attachmentId) => {
    const prevIssues = get().issues;
    const targetIssue = prevIssues.find((i) => i.key === issueKey);
    const targetAtt = targetIssue?.attachments?.find((a) => a.id === attachmentId);
    const nowIso = new Date().toISOString();

    set((s) => ({
      issues: s.issues.map((i) => {
        if (i.key !== issueKey) return i;
        const nextAttachments = (i.attachments ?? []).filter((a) => a.id !== attachmentId);
        return {
          ...i,
          attachments: nextAttachments,
          updated: nowIso,
        };
      }),
    }));

    if (get().workspaceMode === 'live') {
      const res = await dataService.deleteIssueAttachmentLive(attachmentId);
      if (!res.ok) {
        set({ issues: prevIssues });
        get().pushToast({
          type: 'error',
          title: 'Failed to remove attachment',
          description: res.error,
        });
        return false;
      }
    } else {
      persistIfDemo(get());
    }

    get().pushToast({
      type: 'info',
      title: 'Removed attachment',
      description: targetAtt ? `${issueKey} · ${targetAtt.filename}` : issueKey,
    });
    return true;
  },

  addWorklog: async (issueKey, timeSpentSeconds, comment, startedIso) => {
    if (timeSpentSeconds <= 0) return false;

    if (get().workspaceMode === 'live') {
      const res = await dataService.addWorklogLive(
        issueKey,
        timeSpentSeconds,
        comment,
        startedIso
      );
      if (!res.ok || !res.worklog) {
        get().pushToast({ type: 'error', title: 'Worklog failed', description: res.error });
        return false;
      }
      set((s) => ({
        issues: s.issues.map((i) =>
          i.key === issueKey
            ? { ...i, worklogs: [...i.worklogs, res.worklog!], updated: new Date().toISOString() }
            : i
        ),
      }));
      get().pushToast({ type: 'success', title: `Logged ${res.worklog.timeSpentLabel} to ${issueKey}` });
      return true;
    }

    const parsedStart = startedIso ? new Date(startedIso) : new Date();
    const safeStarted = Number.isNaN(parsedStart.getTime())
      ? new Date().toISOString()
      : parsedStart.toISOString();

    const entry: WorklogEntry = {
      id: `wl-${Date.now()}`,
      author: get().currentUser,
      timeSpentSeconds,
      timeSpentLabel: formatDuration(timeSpentSeconds),
      started: safeStarted,
      comment: comment.trim() || 'Logged work from JIRA Desktop',
    };

    set((s) => ({
      issues: s.issues.map((i) =>
        i.key === issueKey
          ? { ...i, worklogs: [...i.worklogs, entry], updated: new Date().toISOString() }
          : i
      ),
    }));
    persistIfDemo(get());
    get().pushToast({
      type: 'success',
      title: `Logged ${entry.timeSpentLabel} to ${issueKey}`,
    });
    return true;
  },

  updateWorklog: async (issueKey, worklogId, timeSpentSeconds, comment, startedIso) => {
    if (timeSpentSeconds <= 0) return false;
    const prevIssues = get().issues;

    if (get().workspaceMode === 'live') {
      const res = await dataService.updateWorklogLive(
        issueKey,
        worklogId,
        timeSpentSeconds,
        comment,
        startedIso
      );
      if (!res.ok || !res.worklog) {
        get().pushToast({ type: 'error', title: 'Worklog update failed', description: res.error });
        return false;
      }
      set((s) => ({
        issues: s.issues.map((i) =>
          i.key === issueKey
            ? {
                ...i,
                worklogs: i.worklogs.map((w) => (w.id === worklogId ? res.worklog! : w)),
                updated: new Date().toISOString(),
              }
            : i
        ),
      }));
      get().pushToast({ type: 'success', title: `Updated worklog on ${issueKey}` });
      return true;
    }

    const parsedStart = startedIso ? new Date(startedIso) : null;
    const nextStarted =
      parsedStart && !Number.isNaN(parsedStart.getTime()) ? parsedStart.toISOString() : undefined;

    set((s) => ({
      issues: s.issues.map((i) =>
        i.key === issueKey
          ? {
              ...i,
              worklogs: i.worklogs.map((w) =>
                w.id === worklogId
                  ? {
                      ...w,
                      timeSpentSeconds,
                      timeSpentLabel: formatDuration(timeSpentSeconds),
                      comment: comment.trim() || w.comment,
                      started: nextStarted ?? w.started,
                    }
                  : w
              ),
              updated: new Date().toISOString(),
            }
          : i
      ),
    }));
    if (prevIssues === get().issues) return false;
    persistIfDemo(get());
    get().pushToast({ type: 'success', title: `Updated worklog on ${issueKey}` });
    return true;
  },

  deleteWorklog: async (issueKey, worklogId) => {
    const prevIssues = get().issues;
    set((s) => ({
      issues: s.issues.map((i) =>
        i.key === issueKey
          ? {
              ...i,
              worklogs: i.worklogs.filter((w) => w.id !== worklogId),
              updated: new Date().toISOString(),
            }
          : i
      ),
    }));

    if (get().workspaceMode === 'live') {
      const res = await dataService.deleteWorklogLive(issueKey, worklogId);
      if (!res.ok) {
        set({ issues: prevIssues });
        get().pushToast({ type: 'error', title: 'Delete worklog failed', description: res.error });
        return false;
      }
    } else {
      persistIfDemo(get());
    }

    get().pushToast({ type: 'success', title: `Removed worklog from ${issueKey}` });
    return true;
  },

  loadIssueWatchers: async (issueKey) => {
    const issue = get().issues.find((i) => i.key === issueKey);
    if (!issue) return;

    if (get().workspaceMode === 'live') {
      const res = await dataService.getWatchersLive(issueKey);
      if (!res.ok || !res.watchers) return;
      set((s) => ({
        issues: s.issues.map((i) =>
          i.key === issueKey
            ? {
                ...i,
                watchers: res.watchers!.watchers,
                watching: res.watchers!.isWatching,
                watchersCount: res.watchers!.watchCount,
              }
            : i
        ),
      }));
      return;
    }

    if (!issue.watchers) {
      const seeded = new Map<string, UserRef>();
      if (issue.reporter?.accountId) seeded.set(issue.reporter.accountId, issue.reporter);
      if (issue.assignee?.accountId) seeded.set(issue.assignee.accountId, issue.assignee);
      if (issue.watching && get().currentUser?.accountId) {
        seeded.set(get().currentUser.accountId, get().currentUser);
      }
      const list = Array.from(seeded.values());
      set((s) => ({
        issues: s.issues.map((i) =>
          i.key === issueKey
            ? {
                ...i,
                watchers: list,
                watchersCount: i.watchersCount ?? list.length,
              }
            : i
        ),
      }));
    }
  },

  toggleIssueWatch: async (issueKey) => {
    const prevIssues = get().issues;
    const issue = prevIssues.find((i) => i.key === issueKey);
    if (!issue) return;

    const me = get().currentUser;
    const nextWatching = !Boolean(issue.watching);
    const existingList =
      issue.watchers ??
      [issue.reporter, ...(issue.assignee ? [issue.assignee] : [])].filter(Boolean);
    const nextList = nextWatching
      ? existingList.some((w) => w.accountId === me.accountId)
        ? existingList
        : [...existingList, me]
      : existingList.filter((w) => w.accountId !== me.accountId);
    const prevCount = issue.watchersCount ?? (issue.watching ? Math.max(1, existingList.length) : existingList.length);
    const nextCount = nextWatching ? Math.max(1, prevCount + (issue.watchers?.some((w) => w.accountId === me.accountId) ? 0 : 1)) : Math.max(0, prevCount - 1);

    set((s) => ({
      issues: s.issues.map((i) =>
        i.key === issueKey
          ? {
              ...i,
              watching: nextWatching,
              watchers: nextList,
              watchersCount: nextCount,
            }
          : i
      ),
    }));

    if (get().workspaceMode === 'live') {
      const res = await dataService.setWatchingLive(issueKey, nextWatching);
      if (!res.ok || !res.watchers) {
        set({ issues: prevIssues });
        get().pushToast({
          type: 'error',
          title: 'Failed to update watch status',
          description: res.error,
        });
        return;
      }
      set((s) => ({
        issues: s.issues.map((i) =>
          i.key === issueKey
            ? {
                ...i,
                watching: res.watchers!.isWatching,
                watchers: res.watchers!.watchers,
                watchersCount: res.watchers!.watchCount,
              }
            : i
        ),
      }));
    } else {
      persistIfDemo(get());
    }
  },

  addIssueLink: async (issueKey, targetIssueKey, linkTypeName, direction, relationshipLabel) => {
    const targetKey = targetIssueKey.trim().toUpperCase();
    if (!targetKey || targetKey === issueKey) {
      get().pushToast({
        type: 'warning',
        title: 'Choose a different target issue',
      });
      return false;
    }

    if (get().workspaceMode === 'live') {
      const payload =
        direction === 'outward'
          ? { outwardIssueKey: issueKey, inwardIssueKey: targetKey, linkTypeName }
          : { outwardIssueKey: targetKey, inwardIssueKey: issueKey, linkTypeName };
      const res = await dataService.createIssueLinkLive(payload);
      if (!res.ok) {
        get().pushToast({ type: 'error', title: 'Link failed', description: res.error });
        return false;
      }
      await get().loadIssueFull(issueKey);
      get().pushToast({
        type: 'success',
        title: `Linked ${issueKey} → ${targetKey}`,
      });
      return true;
    }

    const s = get();
    const targetIssue = s.issues.find((i) => i.key.toUpperCase() === targetKey);
    if (!targetIssue) {
      get().pushToast({
        type: 'error',
        title: `Issue "${targetKey}" not found`,
      });
      return false;
    }

    const baseId = `lnk-${Date.now()}`;
    const label = relationshipLabel?.trim() || linkTypeName;
    const newLink: IssueLink = {
      id: `${baseId}-src`,
      type: label,
      direction,
      issueKey: targetIssue.key,
      summary: targetIssue.summary,
      status: targetIssue.status,
    };

    const sourceIssue = s.issues.find((i) => i.key === issueKey);
    const reverseLink: IssueLink | null = sourceIssue
      ? {
          id: `${baseId}-dst`,
          type: linkTypeName,
          direction: direction === 'outward' ? 'inward' : 'outward',
          issueKey: sourceIssue.key,
          summary: sourceIssue.summary,
          status: sourceIssue.status,
        }
      : null;

    set((curr) => ({
      issues: curr.issues.map((i) => {
        if (i.key === issueKey) {
          return {
            ...i,
            issueLinks: [...i.issueLinks, newLink],
            updated: new Date().toISOString(),
          };
        }
        if (reverseLink && i.key === targetIssue.key) {
          return {
            ...i,
            issueLinks: [...i.issueLinks, reverseLink],
            updated: new Date().toISOString(),
          };
        }
        return i;
      }),
    }));
    persistIfDemo(get());
    get().pushToast({
      type: 'success',
      title: `Linked ${issueKey} → ${targetIssue.key}`,
    });
    return true;
  },

  removeIssueLink: async (issueKey, linkId) => {
    const prevIssues = get().issues;
    const basePrefix = linkId.endsWith('-src') || linkId.endsWith('-dst')
      ? linkId.slice(0, -4)
      : null;

    set((s) => ({
      issues: s.issues.map((i) => {
        if (i.key === issueKey) {
          return {
            ...i,
            issueLinks: i.issueLinks.filter((l) => l.id !== linkId),
            updated: new Date().toISOString(),
          };
        }
        if (get().workspaceMode === 'demo' && basePrefix) {
          return {
            ...i,
            issueLinks: i.issueLinks.filter((l) => !l.id.startsWith(`${basePrefix}-`)),
          };
        }
        return i;
      }),
    }));

    if (get().workspaceMode === 'live') {
      const res = await dataService.deleteIssueLinkLive(linkId);
      if (!res.ok) {
        set({ issues: prevIssues });
        get().pushToast({
          type: 'error',
          title: 'Failed to remove link',
          description: res.error,
        });
        return false;
      }
    } else {
      persistIfDemo(get());
    }

    get().pushToast({ type: 'success', title: `Removed issue link on ${issueKey}` });
    return true;
  },

  toggleSubtask: async (issueKey, subtaskId) => {
    const prevIssues = get().issues;
    const parentIssue = prevIssues.find((i) => i.key === issueKey);
    const targetSub = parentIssue?.subtasks.find((s) => s.id === subtaskId);
    if (!parentIssue || !targetSub) return;

    const nextStatus =
      targetSub.status.category === 'done' ? STATUS_CATALOG.todo : STATUS_CATALOG.done;

    set((s) => ({
      issues: s.issues.map((issue) => {
        if (issue.key !== issueKey) return issue;
        return {
          ...issue,
          updated: new Date().toISOString(),
          subtasks: issue.subtasks.map((sub) =>
            sub.id === subtaskId ? { ...sub, status: nextStatus } : sub
          ),
        };
      }),
    }));

    if (get().workspaceMode === 'live') {
      const opts = await dataService.getTransitions(targetSub.key);
      const match =
        opts.find((o) => o.toStatus.category === nextStatus.category) ??
        opts.find(
          (o) =>
            o.toStatus.name.toLowerCase() === nextStatus.name.toLowerCase() ||
            o.name.toLowerCase() === nextStatus.name.toLowerCase()
        );
      if (!match) {
        set({ issues: prevIssues });
        get().pushToast({
          type: 'error',
          title: `No workflow transition available for ${targetSub.key}`,
        });
        return;
      }
      const res = await dataService.transitionIssueLive(targetSub.key, match.id);
      if (!res.ok) {
        set({ issues: prevIssues });
        get().pushToast({
          type: 'error',
          title: `Failed to transition ${targetSub.key}`,
          description: res.error,
        });
        return;
      }
      set((s) => ({
        issues: s.issues.map((issue) =>
          issue.key !== issueKey
            ? issue
            : {
                ...issue,
                subtasks: issue.subtasks.map((sub) =>
                  sub.id === subtaskId ? { ...sub, status: match.toStatus } : sub
                ),
              }
        ),
      }));
    } else {
      persistIfDemo(get());
    }
  },

  addSubtask: async (issueKey, summary) => {
    const trimmed = summary.trim();
    if (!trimmed) return;
    const parent = get().issues.find((i) => i.key === issueKey);
    if (!parent) return;

    if (get().workspaceMode === 'live') {
      const res = await dataService.createSubtaskLive(issueKey, parent.projectKey, trimmed);
      if (!res.ok || !res.subtask) {
        get().pushToast({
          type: 'error',
          title: 'Create subtask failed',
          description: res.error,
        });
        return;
      }
      set((s) => ({
        issues: s.issues.map((issue) =>
          issue.key === issueKey
            ? {
                ...issue,
                updated: new Date().toISOString(),
                subtasks: [...issue.subtasks, res.subtask!],
              }
            : issue
        ),
      }));
      get().pushToast({
        type: 'success',
        title: `Created subtask ${res.subtask.key}`,
      });
      return;
    }

    set((s) => ({
      issues: s.issues.map((issue) => {
        if (issue.key !== issueKey) return issue;
        const subKey = `${issue.projectKey}-${Math.floor(500 + Math.random() * 400)}`;
        return {
          ...issue,
          updated: new Date().toISOString(),
          subtasks: [
            ...issue.subtasks,
            {
              id: `sub-${Date.now()}`,
              key: subKey,
              summary: trimmed,
              status: STATUS_CATALOG.todo,
              assignee: s.currentUser,
            },
          ],
        };
      }),
    }));
    persistIfDemo(get());
  },

  bulkUpdateIssues: async (issueKeys, patch) => {
    if (issueKeys.length === 0) return;
    const nowIso = new Date().toISOString();

    if (get().workspaceMode === 'live') {
      const succeededKeys: string[] = [];
      const failedKeys: string[] = [];

      for (const k of issueKeys) {
        let ok = true;
        if (patch.priority !== undefined || 'assignee' in patch) {
          const updRes = await dataService.updateIssueLive(k, {
            priority: patch.priority,
            assignee: patch.assignee,
          });
          if (!updRes.ok) ok = false;
        }
        if (ok && patch.status) {
          const opts = await dataService.getTransitions(k);
          const match = opts.find(
            (o) =>
              o.toStatus.name.toLowerCase() === patch.status!.name.toLowerCase() ||
              o.name.toLowerCase() === patch.status!.name.toLowerCase()
          );
          if (!match) {
            ok = false;
          } else {
            const trRes = await dataService.transitionIssueLive(k, match.id);
            if (!trRes.ok) ok = false;
          }
        }
        if (ok) succeededKeys.push(k);
        else failedKeys.push(k);
      }

      if (succeededKeys.length > 0) {
        const okSet = new Set(succeededKeys);
        set((s) => {
          const updated = s.issues.map((issue) => {
            if (!okSet.has(issue.key)) return issue;
            return {
              ...issue,
              status: patch.status ?? issue.status,
              priority: patch.priority ?? issue.priority,
              assignee: 'assignee' in patch ? patch.assignee : issue.assignee,
              updated: nowIso,
            };
          });
          return {
            issues: updated,
            queues: recomputeQueueCounts(s.queues, updated),
          };
        });
        if (patch.status) {
          void get().refreshLiveQueues();
        }
      }

      if (failedKeys.length === 0) {
        get().pushToast({
          type: 'success',
          title: `Updated ${succeededKeys.length} issue${succeededKeys.length === 1 ? '' : 's'}`,
        });
      } else if (succeededKeys.length > 0) {
        get().pushToast({
          type: 'warning',
          title: `Updated ${succeededKeys.length} of ${issueKeys.length} issues`,
          description: `Failed: ${failedKeys.join(', ')}`,
        });
      } else {
        get().pushToast({
          type: 'error',
          title: 'Bulk update failed',
          description: `Could not update: ${failedKeys.join(', ')}`,
        });
      }
      return;
    }

    const keySet = new Set(issueKeys);
    set((s) => {
      const updated = s.issues.map((issue) => {
        if (!keySet.has(issue.key)) return issue;
        return {
          ...issue,
          status: patch.status ?? issue.status,
          priority: patch.priority ?? issue.priority,
          assignee: 'assignee' in patch ? patch.assignee : issue.assignee,
          updated: nowIso,
        };
      });
      return {
        issues: updated,
        queues: recomputeQueueCounts(s.queues, updated),
      };
    });
    persistIfDemo(get());
    get().pushToast({
      type: 'success',
      title: `Updated ${issueKeys.length} issue${issueKeys.length === 1 ? '' : 's'}`,
    });
  },

  answerApproval: async (issueKey, approvalId, decision) => {
    const isLive = get().workspaceMode === 'live';
    if (isLive) {
      const res = await dataService.answerApprovalLive(issueKey, approvalId, decision);
      if (!res.ok) {
        get().pushToast({ type: 'error', title: 'Approval failed', description: res.error });
        return;
      }
    }

    const finalDecision: 'approved' | 'declined' = decision === 'approve' ? 'approved' : 'declined';
    set((s) => {
      const updated = s.issues.map((issue) => {
        if (issue.key !== issueKey || !issue.approvals) return issue;
        return {
          ...issue,
          updated: new Date().toISOString(),
          status: isLive
            ? issue.status
            : decision === 'approve'
            ? STATUS_CATALOG.inProgress
            : STATUS_CATALOG.resolved,
          approvals: issue.approvals.map((app) =>
            app.id === approvalId
              ? {
                  ...app,
                  finalDecision,
                  canAnswerApproval: false,
                  approvers: app.approvers.map((ap) =>
                    ap.user.accountId === s.currentUser.accountId
                      ? { ...ap, decision: finalDecision }
                      : ap
                  ),
                }
              : app
          ),
        };
      });
      return {
        issues: updated,
        queues: recomputeQueueCounts(s.queues, updated),
      };
    });

    if (isLive) {
      await get().loadIssueFull(issueKey);
      void get().refreshLiveQueues();
    } else {
      persistIfDemo(get());
    }
    get().pushToast({
      type: decision === 'approve' ? 'success' : 'warning',
      title: `${issueKey} ${decision === 'approve' ? 'Approved' : 'Declined'}`,
    });
  },

  loadLiveQueueIssues: async (serviceDeskId, queueId, append = false) => {
    if (get().workspaceMode !== 'live' || !serviceDeskId || !queueId) return;
    const seq = ++queueLoadSeq;
    const existing = get().queueIssuesByQueueId[queueId];
    const start = append ? existing?.issueKeys.length ?? 0 : 0;

    if (append) {
      set({ queueIssuesLoadingMore: true });
    } else {
      set({ queueIssuesLoading: true, queueIssuesLoadingMore: false });
    }

    const res = await dataService.getQueueIssuesLive(
      serviceDeskId,
      queueId,
      append ? 50 : 100,
      start
    );
    if (seq !== queueLoadSeq || get().workspaceMode !== 'live') return;
    if (!res.ok) {
      set({ queueIssuesLoading: false, queueIssuesLoadingMore: false });
      get().pushToast({
        type: 'warning',
        title: 'Queue load warning',
        description: res.error || 'Could not load queue issues from Jira Cloud.',
      });
      return;
    }

    const fetchedKeys = res.issues.map((i) => i.key);
    const loadedAt = new Date().toISOString();
    set((s) => {
      const prevKeys = append ? s.queueIssuesByQueueId[queueId]?.issueKeys ?? [] : [];
      const seen = new Set(prevKeys);
      const mergedKeys = append
        ? [...prevKeys, ...fetchedKeys.filter((k) => !seen.has(k))]
        : fetchedKeys;
      const total = Math.max(res.total, mergedKeys.length);
      const isLastPage = res.isLastPage || (append && res.issues.length === 0);

      return {
        queueIssuesLoading: false,
        queueIssuesLoadingMore: false,
        issues: mergeIssuesByKey(s.issues, res.issues),
        queueIssuesByQueueId: {
          ...s.queueIssuesByQueueId,
          [queueId]: {
            issueKeys: mergedKeys,
            total,
            isLastPage,
            loadedAt,
          },
        },
        queues: s.queues.map((q) => (q.id === queueId ? { ...q, issueCount: total } : q)),
      };
    });
  },

  loadLiveBoardIssues: async (boardId, activeSprintId) => {
    if (get().workspaceMode !== 'live' || !boardId) return;
    const seq = ++boardLoadSeq;
    set({ boardIssuesLoading: true });
    const res = await dataService.getBoardIssuesLive(boardId, activeSprintId, 200);
    if (seq !== boardLoadSeq || get().workspaceMode !== 'live') return;
    if (!res.ok) {
      set({ boardIssuesLoading: false });
      get().pushToast({
        type: 'warning',
        title: 'Board load warning',
        description: res.error || 'Could not load board issues from Jira Cloud.',
      });
      return;
    }

    const loadedAt = new Date().toISOString();
    set((s) => ({
      boardIssuesLoading: false,
      issues: mergeIssuesByKey(s.issues, res.issues),
      boardIssueKeysByBoardId: {
        ...s.boardIssueKeysByBoardId,
        [boardId]: {
          issueKeys: res.issues.map((i) => i.key),
          activeSprintId,
          loadedAt,
        },
      },
    }));
  },

  refreshLiveQueues: async (serviceDeskId) => {
    if (get().workspaceMode !== 'live') return;
    set({ queuesRefreshing: true });
    const res = await dataService.refreshQueuesLive(serviceDeskId);
    if (!res.ok) {
      set({ queuesRefreshing: false });
      return;
    }
    set((s) => ({
      queuesRefreshing: false,
      queues: serviceDeskId
        ? [
            ...s.queues.filter((q) => q.serviceDeskId !== serviceDeskId),
            ...res.queues,
          ]
        : res.queues,
    }));
  },

  createSprint: async (input) => {
    const trimmedName = input.name.trim();
    if (!trimmedName || !input.boardId) return null;

    if (get().workspaceMode === 'live') {
      const res = await dataService.createSprintLive({
        boardId: input.boardId,
        name: trimmedName,
        goal: input.goal?.trim() || undefined,
        startDate: input.startDate || undefined,
        endDate: input.endDate || undefined,
      });
      if (!res.ok || !res.sprint) {
        get().pushToast({ type: 'error', title: 'Create sprint failed', description: res.error });
        return null;
      }
      set((s) => ({
        sprints: [...s.sprints, res.sprint!],
      }));
      get().pushToast({ type: 'success', title: `Created "${res.sprint.name}"` });
      return res.sprint;
    }

    const newSprint: Sprint = {
      id: `spr-${Date.now()}`,
      name: trimmedName,
      state: 'future',
      goal: input.goal?.trim() || undefined,
      startDate: input.startDate || undefined,
      endDate: input.endDate || undefined,
      boardId: input.boardId,
    };
    set((s) => ({
      sprints: [...s.sprints, newSprint],
    }));
    persistIfDemo(get());
    get().pushToast({ type: 'success', title: `Created "${newSprint.name}"` });
    return newSprint;
  },

  moveIssueToSprint: async (issueKey, sprintId) => {
    if (get().workspaceMode === 'live') {
      const res = sprintId
        ? await dataService.moveIssuesToSprintLive(sprintId, [issueKey])
        : await dataService.moveIssuesToBacklogLive([issueKey]);
      if (!res.ok) {
        get().pushToast({ type: 'error', title: 'Sprint update failed', description: res.error });
        return;
      }
    }

    set((s) => ({
      issues: s.issues.map((issue) =>
        issue.key === issueKey
          ? {
              ...issue,
              sprintId,
              status:
                sprintId && issue.status.name === 'Backlog'
                  ? STATUS_CATALOG.todo
                  : !sprintId && issue.status.category === 'todo'
                  ? STATUS_CATALOG.backlog
                  : issue.status,
              updated: new Date().toISOString(),
            }
          : issue
      ),
    }));
    persistIfDemo(get());
    get().pushToast({
      type: 'info',
      title: sprintId ? `Moved ${issueKey} to sprint` : `Moved ${issueKey} to Backlog`,
    });
  },

  startSprint: async (sprintId, options) => {
    let updatedSprint: Sprint | undefined;
    const cleanPatch = {
      ...(options?.name?.trim() ? { name: options.name.trim() } : {}),
      ...(options?.goal !== undefined ? { goal: options.goal.trim() || undefined } : {}),
      ...(options?.startDate ? { startDate: options.startDate } : {}),
      ...(options?.endDate ? { endDate: options.endDate } : {}),
    };

    if (get().workspaceMode === 'live') {
      const res = await dataService.updateSprintLive(sprintId, {
        state: 'active',
        ...cleanPatch,
      });
      if (!res.ok) {
        get().pushToast({ type: 'error', title: 'Start sprint failed', description: res.error });
        return;
      }
      updatedSprint = res.sprint;
    }

    set((s) => ({
      sprints: s.sprints.map((sp) =>
        sp.id === sprintId ? updatedSprint ?? { ...sp, ...cleanPatch, state: 'active' } : sp
      ),
    }));
    persistIfDemo(get());
    get().pushToast({ type: 'success', title: 'Sprint started' });
  },

  completeSprint: async (sprintId, moveIncompleteToSprintId) => {
    const state = get();
    const targetSprint = state.sprints.find((sp) => sp.id === sprintId);
    const nextFuture =
      moveIncompleteToSprintId === null
        ? undefined
        : typeof moveIncompleteToSprintId === 'string' && moveIncompleteToSprintId.length > 0
        ? state.sprints.find((sp) => sp.id === moveIncompleteToSprintId && sp.id !== sprintId)
        : state.sprints.find(
            (sp) => sp.state === 'future' && (!targetSprint || sp.boardId === targetSprint.boardId)
          ) ?? state.sprints.find((sp) => sp.state === 'future');

    const incompleteKeys = state.issues
      .filter((i) => i.sprintId === sprintId && i.status.category !== 'done')
      .map((i) => i.key);

    if (state.workspaceMode === 'live') {
      const closeRes = await dataService.updateSprintLive(sprintId, { state: 'closed' });
      if (!closeRes.ok) {
        get().pushToast({
          type: 'error',
          title: 'Complete sprint failed',
          description: closeRes.error,
        });
        return;
      }
      if (incompleteKeys.length > 0) {
        const moveRes = nextFuture
          ? await dataService.moveIssuesToSprintLive(nextFuture.id, incompleteKeys)
          : await dataService.moveIssuesToBacklogLive(incompleteKeys);
        if (!moveRes.ok) {
          get().pushToast({
            type: 'warning',
            title: 'Sprint closed, but incomplete items failed to move',
            description: moveRes.error,
          });
        }
      }
    }

    set((s) => ({
      sprints: s.sprints.map((sp) =>
        sp.id === sprintId ? { ...sp, state: 'closed' } : sp
      ),
      issues: s.issues.map((issue) => {
        if (issue.sprintId === sprintId && issue.status.category !== 'done') {
          return { ...issue, sprintId: nextFuture?.id };
        }
        return issue;
      }),
    }));
    persistIfDemo(get());
    get().pushToast({
      type: 'success',
      title: 'Sprint completed',
      description:
        incompleteKeys.length === 0
          ? 'All sprint issues were completed.'
          : nextFuture
          ? `Incomplete issues moved to ${nextFuture.name}.`
          : 'Incomplete issues returned to Backlog.',
    });
  },

  createAssetObject: async (input) => {
    if (get().workspaceMode === 'live') {
      const res = await dataService.createAssetObjectLive(
        input,
        get().connection?.assetsWorkspaceId
      );
      if (!res.ok || !res.object) {
        get().pushToast({ type: 'error', title: 'Create asset failed', description: res.error });
        return null;
      }
      set((s) => ({
        assetObjects: [res.object!, ...s.assetObjects],
        selectedAssetId: res.object!.id,
      }));
      return res.object;
    }

    const s = get();
    const schema = s.assetSchemas.find((sc) => sc.id === input.schemaId);
    const objType = s.assetObjectTypes.find((ot) => ot.id === input.objectTypeId);
    const prefix = schema?.key ?? 'AST';
    const maxNum = s.assetObjects
      .filter((o) => o.schemaId === input.schemaId)
      .map((o) => Number(o.objectKey.split('-')[1] ?? 100))
      .reduce((m, n) => (n > m ? n : m), 100);

    const owner = input.ownerAccountId
      ? s.users.find((u) => u.accountId === input.ownerAccountId)
      : s.currentUser;

    const newObj: AssetObject = {
      id: `ast-${Date.now()}`,
      objectKey: `${prefix}-${maxNum + 1}`,
      label: input.label.trim(),
      schemaId: input.schemaId,
      objectTypeId: input.objectTypeId,
      objectTypeName: objType?.name ?? 'Object',
      status: input.status,
      criticality: input.criticality,
      owner,
      attributes: input.attributes,
      references: input.references,
      connectedIssueKeys: [],
      updated: new Date().toISOString(),
    };

    const nextObjects = [newObj, ...s.assetObjects].map((obj) => {
      const inboundMatch = input.references.find((r) => r.targetObjectId === obj.id);
      if (!inboundMatch) return obj;
      return {
        ...obj,
        references: [
          ...obj.references,
          { targetObjectId: newObj.id, label: inboundMatch.label, direction: 'inbound' as const },
        ],
      };
    });

    set({
      assetObjects: nextObjects,
      assetSchemas: s.assetSchemas.map((sc) =>
        sc.id === input.schemaId ? { ...sc, objectCount: sc.objectCount + 1 } : sc
      ),
      assetObjectTypes: s.assetObjectTypes.map((ot) =>
        ot.id === input.objectTypeId ? { ...ot, objectCount: ot.objectCount + 1 } : ot
      ),
      selectedAssetId: newObj.id,
      activeAssetSchemaId: input.schemaId,
    });
    persistIfDemo(get());
    get().pushToast({ type: 'success', title: `Created Asset ${newObj.objectKey}` });
    return newObj;
  },

  updateAssetObject: async (objectId, patch) => {
    if (get().workspaceMode === 'live') {
      const res = await dataService.updateAssetObjectLive(
        objectId,
        patch,
        get().connection?.assetsWorkspaceId
      );
      if (!res.ok) {
        get().pushToast({ type: 'error', title: 'Update asset failed', description: res.error });
        return;
      }
    }

    const nowIso = new Date().toISOString();
    set((s) => ({
      assetObjects: s.assetObjects.map((o) =>
        o.id === objectId ? { ...o, ...patch, updated: nowIso } : o
      ),
      inspectedAssetById: s.inspectedAssetById[objectId]
        ? {
            ...s.inspectedAssetById,
            [objectId]: { ...s.inspectedAssetById[objectId], ...patch, updated: nowIso },
          }
        : s.inspectedAssetById,
    }));
    persistIfDemo(get());
    get().pushToast({ type: 'success', title: 'Asset updated' });
  },

  deleteAssetObject: async (objectId) => {
    const state = get();
    const target =
      state.assetObjects.find((o) => o.id === objectId) ??
      state.inspectedAssetById[objectId];

    if (state.workspaceMode === 'live') {
      const res = await dataService.deleteAssetObjectLive(
        objectId,
        state.connection?.assetsWorkspaceId
      );
      if (!res.ok) {
        get().pushToast({ type: 'error', title: 'Delete asset failed', description: res.error });
        return false;
      }
    }

    const assetTabId = makeAssetTabId(objectId);
    set((s) => {
      const wasInList = s.assetObjects.some((o) => o.id === objectId);
      const nextAssets = s.assetObjects
        .filter((o) => o.id !== objectId)
        .map((o) =>
          o.references.some((r) => r.targetObjectId === objectId)
            ? { ...o, references: o.references.filter((r) => r.targetObjectId !== objectId) }
            : o
        );
      const nextInspected = { ...s.inspectedAssetById };
      delete nextInspected[objectId];

      const { tabs, activeTabId } = closeWorkspaceTab(s.openTabs, s.activeTabId, assetTabId);
      const nextSelectedAssetId =
        s.selectedAssetId === objectId ? nextAssets[0]?.id ?? null : s.selectedAssetId;

      return {
        assetObjects: nextAssets,
        inspectedAssetById: nextInspected,
        assetsTotalCount: wasInList ? Math.max(0, s.assetsTotalCount - 1) : s.assetsTotalCount,
        assetSchemas: target
          ? s.assetSchemas.map((sc) =>
              sc.id === target.schemaId ? { ...sc, objectCount: Math.max(0, sc.objectCount - 1) } : sc
            )
          : s.assetSchemas,
        assetObjectTypes: target
          ? s.assetObjectTypes.map((ot) =>
              ot.id === target.objectTypeId
                ? { ...ot, objectCount: Math.max(0, ot.objectCount - 1) }
                : ot
            )
          : s.assetObjectTypes,
        openTabs: tabs,
        activeTabId,
        selectedAssetId: nextSelectedAssetId,
        issues: s.issues.map((iss) =>
          iss.linkedAssetIds.includes(objectId)
            ? { ...iss, linkedAssetIds: iss.linkedAssetIds.filter((id) => id !== objectId) }
            : iss
        ),
      };
    });

    persistIfDemo(get());
    get().pushToast({
      type: 'success',
      title: `Deleted ${target?.objectKey ?? 'asset object'}`,
    });
    return true;
  },

  bulkUpdateAssets: async (objectIds, input) => {
    const uniqueIds = Array.from(new Set(objectIds)).filter(Boolean);
    if (uniqueIds.length === 0) return { updated: 0, failed: 0 };

    let updated = 0;
    let failed = 0;

    for (let i = 0; i < uniqueIds.length; i += 4) {
      const batch = uniqueIds.slice(i, i + 4);
      await Promise.all(
        batch.map(async (objectId) => {
          const obj =
            get().assetObjects.find((o) => o.id === objectId) ??
            get().inspectedAssetById[objectId];
          if (!obj) {
            failed += 1;
            return;
          }

          let defs = get().assetTypeAttributes[obj.objectTypeId];
          if ((!defs || defs.length === 0) && obj.objectTypeId) {
            defs = await get().loadObjectTypeAttributes(obj.objectTypeId, obj.schemaId);
          }

          let targetDef: AssetTypeAttributeDef | undefined;
          let resolvedRaw = input.rawValue;

          if (input.kind === 'status') {
            targetDef =
              defs?.find((d) => d.name.toLowerCase() === 'status') ??
              defs?.find((d) => d.kind === 'status');
            if (targetDef) {
              const matchedChoice = findMatchingStatusOption(
                targetDef.statusOptions,
                input.displayValue,
                input.rawValue
              );
              resolvedRaw = matchedChoice?.id ?? input.rawValue ?? input.displayValue;
            }
          } else if (input.kind === 'owner') {
            targetDef = defs?.find(
              (d) =>
                d.editable &&
                (d.kind === 'user' || /owner|assigned.?user/i.test(d.name))
            );
          } else if (input.kind === 'attribute' && input.attributeName) {
            const lowerAttr = input.attributeName.toLowerCase();
            targetDef = defs?.find((d) => d.editable && d.name.toLowerCase() === lowerAttr);
          }

          if (targetDef) {
            const ok = await get().saveAssetAttributeValue(
              objectId,
              targetDef,
              input.displayValue,
              resolvedRaw,
              { silent: true }
            );
            if (ok) updated += 1;
            else failed += 1;
            return;
          }

          if (get().workspaceMode === 'demo' && input.kind === 'status') {
            set((s) => ({
              assetObjects: s.assetObjects.map((o) =>
                o.id === objectId
                  ? {
                      ...o,
                      status: input.displayValue as AssetStatus,
                      updated: new Date().toISOString(),
                    }
                  : o
              ),
            }));
            persistIfDemo(get());
            updated += 1;
            return;
          }

          failed += 1;
        })
      );
    }

    if (failed === 0) {
      get().pushToast({
        type: 'success',
        title: `Updated ${updated} asset${updated === 1 ? '' : 's'}`,
      });
    } else if (updated > 0) {
      get().pushToast({
        type: 'warning',
        title: `Updated ${updated} of ${uniqueIds.length} assets`,
        description: `${failed} skipped or failed (attribute may not apply to every object type).`,
      });
    } else {
      get().pushToast({
        type: 'error',
        title: 'Bulk asset update failed',
        description: 'None of the selected objects had a matching editable attribute.',
      });
    }

    return { updated, failed };
  },

  linkAssetToIssue: async (issueKey, assetId) => {
    const prevIssues = get().issues;
    const prevAssets = get().assetObjects;
    const targetIssue = prevIssues.find((i) => i.key === issueKey);
    if (!targetIssue) return;
    const nextIds = Array.from(new Set([...targetIssue.linkedAssetIds, assetId]));

    set((s) => ({
      issues: s.issues.map((i) =>
        i.key === issueKey ? { ...i, linkedAssetIds: nextIds } : i
      ),
      assetObjects: s.assetObjects.map((a) =>
        a.id === assetId
          ? { ...a, connectedIssueKeys: Array.from(new Set([...a.connectedIssueKeys, issueKey])) }
          : a
      ),
    }));

    if (get().workspaceMode === 'live') {
      const res = await dataService.updateIssueAssetsLive(
        issueKey,
        targetIssue.assetFieldKey,
        nextIds,
        get().connection?.assetsWorkspaceId
      );
      if (!res.ok) {
        set({ issues: prevIssues, assetObjects: prevAssets });
        get().pushToast({
          type: 'error',
          title: 'Failed to link asset',
          description: res.error,
        });
        return;
      }
      if (res.issue) {
        set((s) => ({
          issues: mergeIssuesByKey(s.issues, [res.issue!]),
        }));
      }
    } else {
      persistIfDemo(get());
    }
  },

  unlinkAssetFromIssue: async (issueKey, assetId) => {
    const prevIssues = get().issues;
    const prevAssets = get().assetObjects;
    const targetIssue = prevIssues.find((i) => i.key === issueKey);
    if (!targetIssue) return;
    const nextIds = targetIssue.linkedAssetIds.filter((id) => id !== assetId);

    set((s) => ({
      issues: s.issues.map((i) =>
        i.key === issueKey ? { ...i, linkedAssetIds: nextIds } : i
      ),
      assetObjects: s.assetObjects.map((a) =>
        a.id === assetId
          ? { ...a, connectedIssueKeys: a.connectedIssueKeys.filter((k) => k !== issueKey) }
          : a
      ),
    }));

    if (get().workspaceMode === 'live') {
      const res = await dataService.updateIssueAssetsLive(
        issueKey,
        targetIssue.assetFieldKey,
        nextIds,
        get().connection?.assetsWorkspaceId
      );
      if (!res.ok) {
        set({ issues: prevIssues, assetObjects: prevAssets });
        get().pushToast({
          type: 'error',
          title: 'Failed to unlink asset',
          description: res.error,
        });
        return;
      }
      if (res.issue) {
        set((s) => ({
          issues: mergeIssuesByKey(s.issues, [res.issue!]),
        }));
      }
    } else {
      persistIfDemo(get());
    }
  },

  searchLiveAssetsAql: async (aql) => {
    if (get().workspaceMode !== 'live') return;
    const seq = ++assetScopeSeq;
    set({ assetsLoading: true });
    const res = await dataService.searchAssetsAqlLive(
      aql,
      get().connection?.assetsWorkspaceId,
      0,
      100,
      get().activeAssetSchemaId ?? undefined
    );
    if (seq !== assetScopeSeq || get().workspaceMode !== 'live') return;
    set({ assetsLoading: false });
    if (!res.ok) {
      get().pushToast({ type: 'error', title: 'AQL query failed', description: res.error });
      return;
    }
    set({
      assetObjects: res.objects,
      assetsTotalCount: res.total,
      assetsIsLast: res.isLast,
      assetsQueryLabel: aql ? `AQL: ${aql}` : null,
      selectedAssetId: res.objects[0]?.id ?? null,
    });
  },

  loadLiveAssetsScope: async (schemaId, objectTypeId, append = false) => {
    if (get().workspaceMode !== 'live') return;
    const wsId = get().connection?.assetsWorkspaceId;
    if (!wsId) return;

    const seq = ++assetScopeSeq;
    const ql = objectTypeId
      ? `objectTypeId = ${objectTypeId}`
      : schemaId
      ? `objectSchemaId = ${schemaId}`
      : 'objectId > 0';

    const startAt = append ? get().assetObjects.length : 0;
    set({ assetsLoading: true });
    const res = await dataService.searchAssetsAqlLive(
      ql,
      wsId,
      startAt,
      100,
      schemaId ?? undefined
    );
    if (seq !== assetScopeSeq || get().workspaceMode !== 'live') return;
    set({ assetsLoading: false });

    if (!res.ok) {
      get().pushToast({ type: 'error', title: 'Failed to load assets', description: res.error });
      return;
    }

    set((s) => {
      const merged = append ? [...s.assetObjects] : [];
      const seen = new Set(merged.map((o) => o.id));
      for (const obj of res.objects) {
        if (!seen.has(obj.id)) {
          seen.add(obj.id);
          merged.push(obj);
        }
      }
      return {
        assetObjects: merged,
        assetsTotalCount: res.total,
        assetsIsLast: res.isLast,
        assetsQueryLabel: null,
        selectedAssetId: append ? s.selectedAssetId : merged[0]?.id ?? null,
        assetObjectTypes:
          !append && objectTypeId
            ? s.assetObjectTypes.map((ot) =>
                ot.id === objectTypeId ? { ...ot, objectCount: res.total } : ot
              )
            : s.assetObjectTypes,
        assetSchemas:
          !append && !objectTypeId && schemaId
            ? s.assetSchemas.map((sc) =>
                sc.id === schemaId ? { ...sc, objectCount: res.total } : sc
              )
            : s.assetSchemas,
      };
    });
  },

  searchLiveAssetsQuick: async (query, mode, scopeSchemaId) => {
    if (get().workspaceMode !== 'live') {
      return { ok: true, count: get().assetObjects.length };
    }
    const wsId = get().connection?.assetsWorkspaceId;
    if (!wsId) {
      return { ok: false, count: 0, error: 'No Assets Workspace ID configured.' };
    }

    const seq = ++assetScopeSeq;
    set({ assetsLoading: true });
    const res =
      mode === 'serial'
        ? await dataService.searchAssetsBySerialLive(query, wsId, scopeSchemaId)
        : await dataService.searchAssetsAqlLive(query, wsId, 0, 100, scopeSchemaId);
    if (seq !== assetScopeSeq || get().workspaceMode !== 'live') {
      return { ok: false, count: 0, error: 'Superseded by newer search.' };
    }
    set({ assetsLoading: false });

    if (!res.ok) {
      get().pushToast({
        type: 'error',
        title: mode === 'serial' ? 'Serial search failed' : 'AQL search failed',
        description: res.error,
      });
      return { ok: false, count: 0, error: res.error };
    }

    set({
      assetObjects: res.objects,
      assetsTotalCount: res.total,
      assetsIsLast: res.isLast,
      assetsQueryLabel:
        mode === 'serial' ? `Serial / Quick Search: "${query}"` : `AQL: ${query}`,
      selectedAssetId: res.objects[0]?.id ?? null,
    });
    return { ok: true, count: res.objects.length };
  },

  loadLiveAssetConnectedIssues: async (objectId) => {
    if (get().workspaceMode !== 'live') return;
    const wsId = get().connection?.assetsWorkspaceId;
    if (!wsId) return;
    const res = await dataService.getAssetConnectedIssuesLive(objectId, wsId);
    if (!res.ok) return;
    set((s) => ({
      assetObjects: s.assetObjects.map((o) =>
        o.id === objectId ? { ...o, connectedIssueKeys: res.issueKeys } : o
      ),
    }));
  },

  loadObjectTypeAttributes: async (objectTypeId, schemaId) => {
    if (!objectTypeId) return [];
    const existing = get().assetTypeAttributes[objectTypeId];
    if (existing && existing.length > 0) return existing;

    if (get().workspaceMode !== 'live') {
      const demoDefs = DEMO_OBJECT_TYPE_ATTRIBUTES[objectTypeId] ?? [];
      set((s) => ({
        assetTypeAttributes: { ...s.assetTypeAttributes, [objectTypeId]: demoDefs },
      }));
      return demoDefs;
    }

    const resolvedSchemaId =
      schemaId ?? get().assetObjectTypes.find((t) => t.id === objectTypeId)?.schemaId;

    const res = await dataService.getObjectTypeAttributesLive(
      objectTypeId,
      get().connection?.assetsWorkspaceId,
      resolvedSchemaId
    );
    if (!res.ok) return [];
    set((s) => ({
      assetTypeAttributes: { ...s.assetTypeAttributes, [objectTypeId]: res.attributes },
    }));
    return res.attributes;
  },

  loadAssetReferenceOptions: async (def, searchQuery, fallbackSchemaId) => {
    let effectiveDef = def;
    if (get().workspaceMode === 'live' && !def.referenceObjectTypeId && def.objectTypeId) {
      let typeDefs = get().assetTypeAttributes[def.objectTypeId];
      if (!typeDefs || typeDefs.length === 0) {
        typeDefs = await get().loadObjectTypeAttributes(def.objectTypeId);
      }
      const matched = typeDefs.find(
        (d) => d.id === def.id || d.name.toLowerCase() === def.name.toLowerCase()
      );
      if (matched) {
        effectiveDef = matched;
      }
    }

    const descendantIds = collectDescendantObjectTypeIds(
      effectiveDef.referenceObjectTypeId,
      get().assetObjectTypes
    );
    const refTypeMeta = effectiveDef.referenceObjectTypeId
      ? get().assetObjectTypes.find((t) => t.id === effectiveDef.referenceObjectTypeId)
      : undefined;

    if (get().workspaceMode !== 'live') {
      const allObjs = get().assetObjects;
      let pool = allObjs;
      if (effectiveDef.referenceObjectTypeId) {
        const exactOrTree = effectiveDef.includeChildObjectTypes
          ? allObjs.filter((o) => descendantIds.includes(o.objectTypeId))
          : allObjs.filter((o) => o.objectTypeId === effectiveDef.referenceObjectTypeId);
        pool =
          exactOrTree.length > 0
            ? exactOrTree
            : allObjs.filter((o) => descendantIds.includes(o.objectTypeId));
      }
      const q = (searchQuery ?? '').trim().toLowerCase();
      const filtered = q
        ? pool.filter(
            (o) =>
              o.label.toLowerCase().includes(q) ||
              o.objectKey.toLowerCase().includes(q) ||
              o.objectTypeName.toLowerCase().includes(q)
          )
        : pool;
      const options: AssetReferenceOption[] = filtered
        .map((o) => ({
          id: o.id,
          objectKey: o.objectKey,
          label: o.label,
          objectTypeId: o.objectTypeId,
          objectTypeName: o.objectTypeName,
          schemaId: o.schemaId,
        }))
        .sort((a, b) => a.label.localeCompare(b.label));
      return { ok: true, options, total: options.length, isLast: true };
    }

    const query = (searchQuery ?? '').trim();
    const cacheKey = `${effectiveDef.referenceObjectTypeId || effectiveDef.id}|${
      effectiveDef.includeChildObjectTypes ? '1' : '0'
    }|${effectiveDef.referenceAql || ''}|${fallbackSchemaId || ''}`;

    if (!query) {
      const cached = get().assetReferenceOptionsCache[cacheKey];
      if (cached && Date.now() - cached.loadedAt < 300_000) {
        return {
          ok: true,
          options: cached.options,
          total: cached.total,
          isLast: cached.isLast,
        };
      }
    }

    const res = await dataService.searchAssetReferenceObjectsLive({
      referenceObjectTypeId: effectiveDef.referenceObjectTypeId,
      referenceObjectTypeName: effectiveDef.referenceObjectTypeName ?? refTypeMeta?.name,
      referenceSchemaId: effectiveDef.referenceSchemaId ?? refTypeMeta?.schemaId,
      includeChildObjectTypes: effectiveDef.includeChildObjectTypes,
      descendantObjectTypeIds: descendantIds,
      referenceAql: effectiveDef.referenceAql,
      searchQuery: query || undefined,
      fallbackSchemaId,
      maxResults: 200,
      workspaceId: get().connection?.assetsWorkspaceId,
    });

    if (res.ok && !query) {
      set((s) => ({
        assetReferenceOptionsCache: {
          ...s.assetReferenceOptionsCache,
          [cacheKey]: {
            options: res.options,
            total: res.total,
            isLast: res.isLast,
            loadedAt: Date.now(),
          },
        },
      }));
    }

    return res;
  },

  loadAssetDetails: async (objectId) => {
    const target =
      get().assetObjects.find((o) => o.id === objectId) ??
      get().inspectedAssetById[objectId];
    if (get().workspaceMode !== 'live') {
      if (target?.objectTypeId && !get().assetTypeAttributes[target.objectTypeId]) {
        const defs = DEMO_OBJECT_TYPE_ATTRIBUTES[target.objectTypeId] ?? [];
        set((s) => ({
          assetTypeAttributes: { ...s.assetTypeAttributes, [target.objectTypeId]: defs },
        }));
      }
      return;
    }

    const seq = ++assetDetailSeq;
    set({ assetDetailLoading: true });
    const res = await dataService.getAssetObjectFullLive(
      objectId,
      get().connection?.assetsWorkspaceId
    );
    if (seq !== assetDetailSeq || get().workspaceMode !== 'live') return;
    set({ assetDetailLoading: false });

    if (!res.ok || !res.object) return;

    set((s) => {
      const nextAttrsMap = { ...s.assetTypeAttributes };
      if (res.attributes && res.object!.objectTypeId) {
        nextAttrsMap[res.object!.objectTypeId] = res.attributes;
      }
      const existingObj =
        s.assetObjects.find((o) => o.id === objectId) ?? s.inspectedAssetById[objectId];
      const hydrated: AssetObject = {
        ...res.object!,
        schemaId: res.object!.schemaId || existingObj?.schemaId || '',
        references:
          res.object!.references.length > 0
            ? res.object!.references
            : existingObj?.references ?? [],
      };
      const assetTabId = makeAssetTabId(objectId);
      const nextTabs = s.openTabs.map((t) =>
        t.id === assetTabId
          ? { ...t, title: hydrated.objectKey, subtitle: hydrated.label }
          : t
      );

      return {
        assetTypeAttributes: nextAttrsMap,
        inspectedAssetById: {
          ...s.inspectedAssetById,
          [objectId]: hydrated,
        },
        openTabs: nextTabs,
        assetObjects: s.assetObjects.map((o) => (o.id === objectId ? hydrated : o)),
      };
    });
  },

  saveAssetAttributeValue: async (objectId, def, displayValue, rawValue, extra) => {
    const prevAssets = get().assetObjects;
    const prevInspected = get().inspectedAssetById;
    const target =
      prevAssets.find((o) => o.id === objectId) ?? prevInspected[objectId];
    if (!target) return false;

    const trimmedDisplay = displayValue.trim();
    const isNameField = def.name.toLowerCase() === 'name';
    const isPrimaryStatusField =
      def.name.toLowerCase() === 'status' ||
      (def.kind === 'status' &&
        !target.attributes.some((a) => a.name.toLowerCase() === 'status'));
    const isSerialField = ASSET_SERIAL_ATTR_REGEX.test(def.name);
    const isOwnerField =
      def.kind === 'user' ||
      def.name.toLowerCase().includes('owner') ||
      def.name.toLowerCase() === 'assigned user';

    const sendValues: string[] =
      extra?.rawValues !== undefined
        ? extra.rawValues.map((v) => v.trim()).filter((v) => v.length > 0)
        : rawValue !== undefined
        ? rawValue.trim()
          ? [rawValue.trim()]
          : []
        : trimmedDisplay
        ? [trimmedDisplay]
        : [];

    const mappedUser = isOwnerField
      ? get().users.find(
          (u) => u.accountId === rawValue || u.displayName === trimmedDisplay
        )
      : undefined;

    const matchedStatusOpt =
      def.kind === 'status'
        ? findMatchingStatusOption(def.statusOptions, trimmedDisplay, rawValue)
        : undefined;

    const nowIso = new Date().toISOString();
    const actorName = get().currentUser.displayName;
    const isDemo = get().workspaceMode !== 'live';

    const applyOptimisticToAsset = (o: AssetObject): AssetObject => {
      const idx = o.attributes.findIndex(
        (a) =>
          (a.attributeId && a.attributeId === def.id) ||
          a.name.toLowerCase() === def.name.toLowerCase()
      );
      const prevAttrValue =
        idx >= 0
          ? o.attributes[idx].value
          : isNameField
          ? o.label
          : isPrimaryStatusField
          ? o.status
          : '';

      const nextAttr = {
        attributeId: def.id,
        name: def.name,
        type:
          def.kind === 'reference'
            ? ('reference' as const)
            : def.kind === 'status'
            ? ('status' as const)
            : def.kind === 'user'
            ? ('user' as const)
            : def.kind === 'date' || def.kind === 'datetime'
            ? ('date' as const)
            : def.kind === 'number'
            ? ('number' as const)
            : def.kind === 'url'
            ? ('url' as const)
            : ('text' as const),
        value: trimmedDisplay,
        rawValue: sendValues[0] ?? '',
        rawValues: sendValues.length > 0 ? sendValues : undefined,
        ...(def.kind === 'status' && matchedStatusOpt?.category !== undefined
          ? { statusCategory: matchedStatusOpt.category }
          : {}),
        multiValues:
          def.kind === 'reference' && extra?.refObjects && extra.refObjects.length > 1
            ? extra.refObjects.map((r) => r.label)
            : undefined,
        refObjectId: def.kind === 'reference' ? sendValues[0] : undefined,
        refObjects:
          def.kind === 'reference' && extra?.refObjects && extra.refObjects.length > 0
            ? extra.refObjects
            : undefined,
      };

      const nextAttrs = [...o.attributes];
      if (idx >= 0) {
        if (trimmedDisplay === '' && sendValues.length === 0) {
          nextAttrs.splice(idx, 1);
        } else {
          nextAttrs[idx] = nextAttr;
        }
      } else if (trimmedDisplay !== '' || sendValues.length > 0) {
        nextAttrs.push(nextAttr);
      }

      let nextReferences = o.references;
      if (def.kind === 'reference') {
        const keptRefs = o.references.filter(
          (r) =>
            r.direction === 'inbound' ||
            r.label.toLowerCase() !== def.name.toLowerCase()
        );
        const addedRefs =
          extra?.refObjects && extra.refObjects.length > 0
            ? extra.refObjects.map((ref) => ({
                targetObjectId: ref.id,
                targetKey: ref.objectKey,
                targetLabel: ref.label,
                label: def.name,
                direction: 'outbound' as const,
              }))
            : sendValues.map((id) => ({
                targetObjectId: id,
                targetLabel: trimmedDisplay || undefined,
                label: def.name,
                direction: 'outbound' as const,
              }));
        nextReferences = [...keptRefs, ...addedRefs];
      }

      const nextHistory =
        isDemo && prevAttrValue !== trimmedDisplay
          ? [
              {
                id: `ah-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                actorName,
                affectedAttribute: def.name,
                oldValue: prevAttrValue || undefined,
                newValue: trimmedDisplay || undefined,
                created: nowIso,
              },
              ...(o.history ?? []),
            ]
          : o.history;

      return {
        ...o,
        label: isNameField && trimmedDisplay ? trimmedDisplay : o.label,
        status: isPrimaryStatusField ? trimmedDisplay : o.status,
        statusCategory: isPrimaryStatusField ? matchedStatusOpt?.category : o.statusCategory,
        serialNumber: isSerialField ? trimmedDisplay || undefined : o.serialNumber,
        owner: isOwnerField && mappedUser ? mappedUser : o.owner,
        attributes: nextAttrs,
        references: nextReferences,
        history: nextHistory,
        updated: nowIso,
      };
    };

    // Optimistic update
    set((s) => ({
      assetObjects: s.assetObjects.map((o) =>
        o.id === objectId ? applyOptimisticToAsset(o) : o
      ),
      inspectedAssetById: s.inspectedAssetById[objectId]
        ? {
            ...s.inspectedAssetById,
            [objectId]: applyOptimisticToAsset(s.inspectedAssetById[objectId]),
          }
        : s.inspectedAssetById,
    }));

    if (get().workspaceMode === 'live') {
      const res = await dataService.updateAssetAttributeLive({
        objectId,
        objectTypeId: target.objectTypeId,
        attributeId: def.id,
        values: sendValues,
        workspaceId: get().connection?.assetsWorkspaceId,
      });

      if (!res.ok) {
        set({ assetObjects: prevAssets, inspectedAssetById: prevInspected });
        if (!extra?.silent) {
          get().pushToast({
            type: 'error',
            title: `Failed to update ${def.name}`,
            description: res.error,
          });
        }
        return false;
      }

      if (res.object) {
        set((s) => {
          const existingRefObj =
            s.assetObjects.find((o) => o.id === objectId) ?? s.inspectedAssetById[objectId];
          const inboundRefs = existingRefObj
            ? existingRefObj.references.filter((r) => r.direction === 'inbound')
            : [];
          const mergedObj: AssetObject = {
            ...res.object!,
            schemaId: res.object!.schemaId || existingRefObj?.schemaId || '',
            references: [...res.object!.references, ...inboundRefs],
          };
          return {
            assetObjects: s.assetObjects.map((o) => (o.id === objectId ? mergedObj : o)),
            inspectedAssetById: s.inspectedAssetById[objectId]
              ? { ...s.inspectedAssetById, [objectId]: mergedObj }
              : s.inspectedAssetById,
          };
        });
      }
    } else {
      persistIfDemo(get());
    }

    if (!extra?.silent) {
      get().pushToast({
        type: 'success',
        title: `Saved ${def.name}`,
        description: trimmedDisplay || 'Cleared value',
      });
    }
    return true;
  },

  saveAssetSearch: (input) => {
    const trimmedName = input.name.trim();
    if (!trimmedName || !input.query.trim()) return;
    const item: SavedAssetSearch = {
      ...input,
      id: `as-${Date.now()}`,
      name: trimmedName,
      createdAt: new Date().toISOString(),
    };
    set((s) => {
      const next = [...s.savedAssetSearches, item];
      void dataService.saveAssetSearches(next);
      return { savedAssetSearches: next };
    });
    get().pushToast({ type: 'success', title: `Saved asset search "${trimmedName}"` });
  },

  toggleAssetSearchFavorite: (id) => {
    set((s) => {
      const next = s.savedAssetSearches.map((x) =>
        x.id === id ? { ...x, favorite: !x.favorite } : x
      );
      void dataService.saveAssetSearches(next);
      return { savedAssetSearches: next };
    });
  },

  deleteAssetSearch: (id) => {
    set((s) => {
      const next = s.savedAssetSearches.filter((x) => x.id !== id);
      void dataService.saveAssetSearches(next);
      return { savedAssetSearches: next };
    });
  },

  loadEpicChildrenLive: async (epicKey) => {
    if (get().workspaceMode !== 'live' || !epicKey) return;
    const safeKey = epicKey.replace(/"/g, '');
    const res = await dataService.searchIssuesLive(
      `parent = "${safeKey}" ORDER BY priority DESC, updated DESC`,
      50
    );
    if (!res.ok || res.issues.length === 0) return;
    const normalized = res.issues.map((child) =>
      child.epicKey ? child : { ...child, epicKey }
    );
    set((s) => ({
      issues: mergeIssuesByKey(s.issues, normalized),
    }));
  },

  runLiveJqlSearch: async (jql, nextPageToken) => {
    if (get().workspaceMode !== 'live') {
      return { ok: false, issues: [], isLast: true, error: 'Not in live mode.' };
    }
    if (!nextPageToken) {
      set({ isSyncing: true });
    }
    const res = await dataService.searchIssuesLive(jql, 100, nextPageToken);
    if (res.ok && res.issues.length > 0) {
      set((s) => ({
        isSyncing: false,
        issues: mergeIssuesByKey(s.issues, res.issues),
      }));
    } else if (!nextPageToken) {
      set({ isSyncing: false });
    }
    if (!res.ok) {
      get().pushToast({ type: 'error', title: 'JQL query failed', description: res.error });
    }
    return res;
  },

  setActiveDashboardId: (dashboardId) => set({ activeDashboardId: dashboardId }),

  fetchAvailableDashboards: async () => {
    if (get().workspaceMode !== 'live') {
      return { ok: true, dashboards: DEMO_IMPORTABLE_DASHBOARDS };
    }
    return dataService.listDashboardsLive();
  },

  importJiraDashboard: async (summary) => {
    let imported: ImportedDashboard | null = null;
    if (get().workspaceMode === 'live') {
      const res = await dataService.importDashboardLive(summary.id, summary);
      if (!res.ok || !res.dashboard) {
        get().pushToast({
          type: 'error',
          title: `Failed to import "${summary.name}"`,
          description: res.error,
        });
        return null;
      }
      imported = res.dashboard;
    } else {
      imported = buildDemoImportedDashboard(summary.id, get().issues);
    }

    set((s) => {
      const exists = s.importedDashboards.some((d) => d.id === imported!.id);
      const next = exists
        ? s.importedDashboards.map((d) => (d.id === imported!.id ? imported! : d))
        : [...s.importedDashboards, imported!];
      void dataService.saveImportedDashboards(next);
      return {
        importedDashboards: next,
        activeDashboardId: imported!.id,
      };
    });

    const validGadgetIds = new Set(
      imported.gadgets.filter((g) => Boolean(g.resolvedJql?.trim())).map((g) => g.id)
    );
    const currentLw = normalizeLiveWatch(get().preferences.liveWatch);
    const prunedDashWatchIds = currentLw.watchedDashboardGadgetIds.filter((watchId) => {
      const parsed = parseDashboardGadgetWatchId(watchId);
      if (!parsed || parsed.dashboardId !== imported!.id) return true;
      return validGadgetIds.has(parsed.gadgetId);
    });
    if (prunedDashWatchIds.length !== currentLw.watchedDashboardGadgetIds.length) {
      get().updateLiveWatch({ watchedDashboardGadgetIds: prunedDashWatchIds });
    }

    get().pushToast({
      type: 'success',
      title: `Imported "${imported.name}"`,
      description: `${imported.gadgets.length} dashboard gadget${
        imported.gadgets.length === 1 ? '' : 's'
      } ready`,
    });
    return imported;
  },

  refreshImportedDashboard: async (dashboardId) => {
    const existing = get().importedDashboards.find((d) => d.id === dashboardId);
    if (!existing) return;
    await get().importJiraDashboard({
      id: existing.id,
      name: existing.name,
      description: existing.description,
      ownerName: existing.ownerName,
      viewUrl: existing.viewUrl,
    });
  },

  removeImportedDashboard: (dashboardId) => {
    set((s) => {
      const next = s.importedDashboards.filter((d) => d.id !== dashboardId);
      void dataService.saveImportedDashboards(next);
      return {
        importedDashboards: next,
        activeDashboardId:
          s.activeDashboardId === dashboardId ? 'overview' : s.activeDashboardId,
      };
    });
    const currentLw = normalizeLiveWatch(get().preferences.liveWatch);
    const prunedDashWatchIds = currentLw.watchedDashboardGadgetIds.filter((watchId) => {
      const parsed = parseDashboardGadgetWatchId(watchId);
      return !parsed || parsed.dashboardId !== dashboardId;
    });
    if (prunedDashWatchIds.length !== currentLw.watchedDashboardGadgetIds.length) {
      get().updateLiveWatch({ watchedDashboardGadgetIds: prunedDashWatchIds });
    }
    get().pushToast({ type: 'info', title: 'Removed imported dashboard' });
  },

  saveFilter: async (name, jql, description) => {
    const trimmed = name.trim();
    if (!trimmed) return;

    if (get().workspaceMode === 'live') {
      const res = await dataService.createFilterLive({
        name: trimmed,
        jql,
        description,
        favourite: true,
      });
      if (res.ok && res.filter) {
        set((s) => ({ savedFilters: [...s.savedFilters, res.filter!] }));
        get().pushToast({ type: 'success', title: `Saved filter "${trimmed}" to Jira Cloud` });
        return;
      }

      const fallbackFilter: SavedFilter = {
        id: `flt-${Date.now()}`,
        name: trimmed,
        jql,
        favorite: true,
        description,
        isBuiltIn: false,
      };
      const next = [...get().savedFilters, fallbackFilter];
      set({ savedFilters: next });
      void dataService.saveFilters(next.filter((f) => f.id.startsWith('flt-')));
      get().pushToast({
        type: 'warning',
        title: `Saved "${trimmed}" locally`,
        description: res.error || 'Jira Cloud filter creation failed; saved in local workspace.',
      });
      return;
    }

    const filter: SavedFilter = {
      id: `flt-${Date.now()}`,
      name: trimmed,
      jql,
      favorite: true,
      description,
      isBuiltIn: false,
    };
    const next = [...get().savedFilters, filter];
    set({ savedFilters: next });
    persistIfDemo(get());
    get().pushToast({ type: 'success', title: `Saved filter "${trimmed}"` });
  },

  toggleFilterFavorite: async (filterId) => {
    const target = get().savedFilters.find((f) => f.id === filterId);
    if (!target) return;
    const nextFav = !target.favorite;
    const next = get().savedFilters.map((f) =>
      f.id === filterId ? { ...f, favorite: nextFav } : f
    );
    set({ savedFilters: next });
    persistIfDemo(get());

    if (get().workspaceMode === 'live') {
      if (!filterId.startsWith('flt-') && !target.isBuiltIn) {
        const res = await dataService.setFilterFavouriteLive(filterId, nextFav);
        if (!res.ok) {
          set((s) => ({
            savedFilters: s.savedFilters.map((f) =>
              f.id === filterId ? { ...f, favorite: !nextFav } : f
            ),
          }));
          get().pushToast({
            type: 'warning',
            title: 'Could not update Jira filter star',
            description: res.error,
          });
        }
      } else {
        void dataService.saveFilters(next.filter((f) => f.id.startsWith('flt-')));
      }
    }
  },

  deleteFilter: async (filterId) => {
    const target = get().savedFilters.find((f) => f.id === filterId);
    if (!target) return;

    if (get().workspaceMode === 'live' && !filterId.startsWith('flt-') && !target.isBuiltIn) {
      const res = await dataService.deleteFilterLive(filterId);
      if (!res.ok) {
        get().pushToast({
          type: 'error',
          title: `Failed to delete "${target.name}"`,
          description: res.error,
        });
        return;
      }
    }

    const next = get().savedFilters.filter((f) => f.id !== filterId);
    set({ savedFilters: next });
    persistIfDemo(get());
    if (get().workspaceMode === 'live') {
      void dataService.saveFilters(next.filter((f) => f.id.startsWith('flt-')));
    }
  },

  startTimer: (issueKey) => {
    const existing = get().activeTimer;
    const pausedMap = { ...get().pausedTimersByIssueKey };

    if (existing && existing.issueKey === issueKey) {
      if (!existing.running) {
        const resumed: ActiveTimer = {
          ...existing,
          startedAtMs: Date.now(),
          running: true,
        };
        set({ activeTimer: resumed });
        void dataService.saveActiveTimer(resumed);
      }
      return;
    }

    let pausedNotice: string | null = null;
    if (existing) {
      const elapsed = existing.running
        ? Math.max(0, Math.floor((Date.now() - existing.startedAtMs) / 1000))
        : 0;
      const totalSaved = existing.accumulatedSeconds + elapsed;
      if (totalSaved > 0) {
        pausedMap[existing.issueKey] = totalSaved;
        pausedNotice = `Paused ${existing.issueKey} (${formatDuration(totalSaved)} saved)`;
      }
    }

    const savedForNext = pausedMap[issueKey] ?? 0;
    delete pausedMap[issueKey];

    const nextTimer: ActiveTimer = {
      issueKey,
      startedAtMs: Date.now(),
      accumulatedSeconds: savedForNext,
      running: true,
    };
    set({ activeTimer: nextTimer, pausedTimersByIssueKey: pausedMap });
    void dataService.saveActiveTimer(nextTimer);
    get().pushToast({
      type: 'info',
      title: pausedNotice
        ? `${pausedNotice} · Started ${issueKey}`
        : savedForNext > 0
        ? `Resumed timer for ${issueKey} (${formatDuration(savedForNext)})`
        : `Timer started for ${issueKey}`,
    });
  },

  pauseTimer: () => {
    const t = get().activeTimer;
    if (!t || !t.running) return;
    const elapsed = Math.floor((Date.now() - t.startedAtMs) / 1000);
    const nextTimer: ActiveTimer = {
      ...t,
      accumulatedSeconds: t.accumulatedSeconds + Math.max(0, elapsed),
      running: false,
    };
    set({ activeTimer: nextTimer });
    void dataService.saveActiveTimer(nextTimer);
  },

  resumeTimer: () => {
    const t = get().activeTimer;
    if (!t || t.running) return;
    const nextTimer: ActiveTimer = {
      ...t,
      startedAtMs: Date.now(),
      running: true,
    };
    set({ activeTimer: nextTimer });
    void dataService.saveActiveTimer(nextTimer);
  },

  discardTimer: () => {
    set({ activeTimer: null });
    void dataService.saveActiveTimer(null);
  },

  stopAndLogTimer: async (comment) => {
    const t = get().activeTimer;
    if (!t) return;
    const runningExtra = t.running
      ? Math.max(0, Math.floor((Date.now() - t.startedAtMs) / 1000))
      : 0;
    const totalSeconds = Math.max(60, t.accumulatedSeconds + runningExtra);
    const pausedSnapshot: ActiveTimer = {
      issueKey: t.issueKey,
      startedAtMs: Date.now(),
      accumulatedSeconds: t.accumulatedSeconds + runningExtra,
      running: false,
    };
    set({ activeTimer: pausedSnapshot });
    void dataService.saveActiveTimer(pausedSnapshot);

    const ok = await get().addWorklog(
      t.issueKey,
      totalSeconds,
      comment ?? 'Tracked via JIRA Desktop Timer'
    );
    if (ok) {
      set((s) => {
        if (s.activeTimer?.issueKey !== t.issueKey) return s;
        const nextPaused = { ...s.pausedTimersByIssueKey };
        delete nextPaused[t.issueKey];
        return { activeTimer: null, pausedTimersByIssueKey: nextPaused };
      });
      void dataService.saveActiveTimer(null);
    }
  },

  switchWorkspaceMode: async (mode) => {
    clearAttachmentPreviewCache();
    if (mode === 'demo') {
      const demo = loadDemoDataset();
      await dataService.saveWorkspaceMode('demo');
      set({
        workspaceMode: 'demo',
        currentUser: demo.currentUser,
        users: demo.users,
        projects: demo.projects,
        boards: demo.boards,
        sprints: demo.sprints,
        serviceDesks: demo.serviceDesks,
        queues: recomputeQueueCounts(demo.queues, demo.issues),
        queueIssuesByQueueId: {},
        queueIssuesLoading: false,
        queueIssuesLoadingMore: false,
        queuesRefreshing: false,
        boardIssueKeysByBoardId: {},
        boardIssuesLoading: false,
        assetSchemas: demo.assetSchemas,
        assetObjectTypes: demo.assetObjectTypes,
        assetObjects: demo.assetObjects,
        inspectedAssetById: {},
        assetTypeAttributes: DEMO_OBJECT_TYPE_ATTRIBUTES,
        assetReferenceOptionsCache: {},
        assetsTotalCount: demo.assetObjects.length,
        assetsIsLast: true,
        assetsLoading: false,
        assetsQueryLabel: null,
        serialAttributeNames: ['Serial Number'],
        issues: demo.issues,
        savedFilters: demo.savedFilters,
        issueAssignableUsersByKey: {},
        selectedIssueKey: null,
        openTabs: [],
        activeTabId: WORKSPACE_TAB_ID,
        closedTabsHistory: [],
        recentlyViewedItems: [],
        pendingExplorerJql: null,
        selectedAssetId: demo.assetObjects[0]?.id ?? null,
        activeAssetSchemaId: demo.assetSchemas[0]?.id ?? null,
      });
      get().pushToast({ type: 'info', title: 'Switched to Built-in Demo Workspace' });
      return;
    }

    if (!get().connection?.hasStoredToken) {
      set({ activeView: 'connections' });
      get().pushToast({
        type: 'warning',
        title: 'No Live Jira Cloud credentials saved',
        description: 'Enter your Atlassian site URL, email, and API token below.',
      });
      return;
    }

    const cfg = await dataService.loadInitialConfig();
    await dataService.saveWorkspaceMode('live');
    set({
      workspaceMode: 'live',
      users: [],
      projects: [],
      boards: [],
      sprints: [],
      serviceDesks: [],
      queues: [],
      queueIssuesByQueueId: {},
      queueIssuesLoading: false,
      queueIssuesLoadingMore: false,
      queuesRefreshing: false,
      boardIssueKeysByBoardId: {},
      boardIssuesLoading: false,
      assetSchemas: [],
      assetObjectTypes: [],
      assetObjects: [],
      inspectedAssetById: {},
      assetTypeAttributes: {},
      assetReferenceOptionsCache: {},
      assetsTotalCount: 0,
      assetsIsLast: true,
      assetsLoading: false,
      assetsQueryLabel: null,
      serialAttributeNames: [],
      issues: [],
      savedFilters: cfg.savedFilters ?? [],
      issueAssignableUsersByKey: {},
      openTabs: [],
      activeTabId: WORKSPACE_TAB_ID,
      closedTabsHistory: [],
      recentlyViewedItems: [],
      pendingExplorerJql: null,
      selectedIssueKey: null,
      selectedAssetId: null,
      activeAssetSchemaId: null,
    });
    await get().syncLiveWorkspace();
  },

  testLiveConnection: async (input) => {
    return dataService.testConnection(input);
  },

  connectAndSyncLive: async (input) => {
    set({ isSyncing: true });
    const testRes = await dataService.testConnection(input);
    if (!testRes.ok) {
      set({ isSyncing: false });
      get().pushToast({ type: 'error', title: 'Connection failed', description: testRes.error });
      return testRes;
    }

    let saved: JiraConnectionConfig | null = null;
    try {
      saved = await dataService.saveConnection({
        profileId: input.profileId,
        profileName: input.profileName,
        authType: input.authType,
        siteUrl: input.siteUrl,
        email: input.email,
        apiToken: input.apiToken,
        assetsWorkspaceId: input.assetsWorkspaceId || testRes.assetsWorkspaceId,
        cloudId: testRes.cloudId,
        connectedUser: testRes.user,
        allowPlaintextFallback: input.allowPlaintextFallback,
      });
    } catch (err: any) {
      set({ isSyncing: false });
      const msg = err?.message ?? 'Failed to save API token securely.';
      get().pushToast({ type: 'error', title: 'Credential storage error', description: msg });
      return { ok: false, error: msg };
    }
    await dataService.saveWorkspaceMode('live');

    clearAttachmentPreviewCache();
    const cfg = await dataService.loadInitialConfig();
    set({
      connection: cfg.connection ?? saved ?? {
        profileId: input.profileId,
        profileName: input.profileName,
        authType: input.authType ?? 'cloud-basic',
        siteUrl: input.siteUrl,
        email: input.email,
        assetsWorkspaceId: input.assetsWorkspaceId || testRes.assetsWorkspaceId,
        cloudId: testRes.cloudId,
        connectedUser: testRes.user,
        hasStoredToken: true,
      },
      profiles: cfg.profiles ?? [],
      activeProfileId: cfg.activeProfileId ?? cfg.connection?.profileId ?? null,
      workspaceMode: 'live',
      users: [],
      projects: [],
      boards: [],
      sprints: [],
      serviceDesks: [],
      queues: [],
      queueIssuesByQueueId: {},
      queueIssuesLoading: false,
      queueIssuesLoadingMore: false,
      queuesRefreshing: false,
      boardIssueKeysByBoardId: {},
      boardIssuesLoading: false,
      assetSchemas: [],
      assetObjectTypes: [],
      assetObjects: [],
      inspectedAssetById: {},
      assetTypeAttributes: {},
      assetReferenceOptionsCache: {},
      issues: [],
      savedFilters: cfg.savedFilters ?? [],
      issueAssignableUsersByKey: {},
      openTabs: [],
      activeTabId: WORKSPACE_TAB_ID,
      closedTabsHistory: [],
      recentlyViewedItems: [],
      pendingExplorerJql: null,
      selectedIssueKey: null,
      selectedAssetId: null,
      activeAssetSchemaId: null,
    });
    schedulePersistSessionTabs(get);

    await get().syncLiveWorkspace();
    return testRes;
  },

  saveConnectionProfile: async (input) => {
    set({ isSyncing: true });
    const testRes = await dataService.testConnection({
      siteUrl: input.siteUrl,
      email: input.email,
      apiToken: input.apiToken,
      assetsWorkspaceId: input.assetsWorkspaceId,
      authType: input.authType,
      profileId: input.id,
    });
    if (!testRes.ok) {
      set({ isSyncing: false });
      get().pushToast({ type: 'error', title: 'Connection failed', description: testRes.error });
      return testRes;
    }

    let snapshot;
    try {
      snapshot = await dataService.saveProfile({
        id: input.id,
        name: input.name,
        authType: input.authType,
        siteUrl: input.siteUrl,
        email: input.email,
        apiToken: input.apiToken,
        assetsWorkspaceId: input.assetsWorkspaceId || testRes.assetsWorkspaceId,
        cloudId: testRes.cloudId,
        connectedUser: testRes.user,
        allowPlaintextFallback: input.allowPlaintextFallback,
        makeActive: input.makeActive,
      });
    } catch (err: any) {
      set({ isSyncing: false });
      const msg = err?.message ?? 'Failed to save connection profile securely.';
      get().pushToast({ type: 'error', title: 'Credential storage error', description: msg });
      return { ok: false, error: msg };
    }

    if (!snapshot) {
      set({ isSyncing: false });
      return testRes;
    }

    const shouldActivate = input.makeActive !== false;
    if (shouldActivate) {
      await dataService.saveWorkspaceMode('live');
      clearAttachmentPreviewCache();
      set({
        connection: snapshot.connection,
        profiles: snapshot.profiles ?? [],
        activeProfileId: snapshot.activeProfileId ?? null,
        workspaceMode: 'live',
        users: [],
        projects: [],
        boards: [],
        sprints: [],
        serviceDesks: [],
        queues: [],
        queueIssuesByQueueId: {},
        queueIssuesLoading: false,
        queueIssuesLoadingMore: false,
        queuesRefreshing: false,
        boardIssueKeysByBoardId: {},
        boardIssuesLoading: false,
        assetSchemas: [],
        assetObjectTypes: [],
        assetObjects: [],
        inspectedAssetById: {},
        assetTypeAttributes: {},
        assetReferenceOptionsCache: {},
        issues: [],
        savedFilters: snapshot.savedFilters ?? [],
        issueAssignableUsersByKey: {},
        openTabs: [],
        activeTabId: WORKSPACE_TAB_ID,
        closedTabsHistory: [],
        recentlyViewedItems: [],
        pendingExplorerJql: null,
        selectedIssueKey: null,
        selectedAssetId: null,
        activeAssetSchemaId: null,
      });
      schedulePersistSessionTabs(get);
      await get().syncLiveWorkspace();
    } else {
      set({
        isSyncing: false,
        profiles: snapshot.profiles ?? [],
        activeProfileId: snapshot.activeProfileId ?? get().activeProfileId,
        connection: snapshot.connection ?? get().connection,
      });
      get().pushToast({
        type: 'success',
        title: `Saved profile "${input.name}"`,
      });
    }

    return testRes;
  },

  switchConnectionProfile: async (profileId) => {
    const snapshot = await dataService.setActiveProfile(profileId);
    if (!snapshot?.connection) return;
    await dataService.saveWorkspaceMode('live');
    clearAttachmentPreviewCache();
    set({
      connection: snapshot.connection,
      profiles: snapshot.profiles ?? [],
      activeProfileId: snapshot.activeProfileId ?? profileId,
      workspaceMode: 'live',
      lastSyncError: null,
      lastSyncWarnings: [],
      users: [],
      projects: [],
      boards: [],
      sprints: [],
      serviceDesks: [],
      queues: [],
      queueIssuesByQueueId: {},
      queueIssuesLoading: false,
      queueIssuesLoadingMore: false,
      queuesRefreshing: false,
      boardIssueKeysByBoardId: {},
      boardIssuesLoading: false,
      assetSchemas: [],
      assetObjectTypes: [],
      assetObjects: [],
      inspectedAssetById: {},
      assetTypeAttributes: {},
      assetReferenceOptionsCache: {},
      issues: [],
      savedFilters: snapshot.savedFilters ?? [],
      issueAssignableUsersByKey: {},
      openTabs: [],
      activeTabId: WORKSPACE_TAB_ID,
      closedTabsHistory: [],
      recentlyViewedItems: [],
      pendingExplorerJql: null,
      selectedIssueKey: null,
      selectedAssetId: null,
      activeAssetSchemaId: null,
    });
    schedulePersistSessionTabs(get);
    await get().syncLiveWorkspace();
  },

  deleteConnectionProfile: async (profileId) => {
    const prevActiveId = get().activeProfileId;
    const snapshot = await dataService.deleteProfile(profileId);
    if (!snapshot) return;

    const nextProfiles = snapshot.profiles ?? [];
    const nextActiveId = snapshot.activeProfileId ?? null;
    set({
      profiles: nextProfiles,
      activeProfileId: nextActiveId,
      connection: snapshot.connection,
    });

    if (!snapshot.connection) {
      await get().switchWorkspaceMode('demo');
      get().pushToast({
        type: 'info',
        title: 'Profile removed',
        description: 'Reverted to Built-in Demo Workspace.',
      });
      return;
    }

    if (prevActiveId === profileId && get().workspaceMode === 'live') {
      clearAttachmentPreviewCache();
      set({
        users: [],
        projects: [],
        boards: [],
        sprints: [],
        serviceDesks: [],
        queues: [],
        queueIssuesByQueueId: {},
        boardIssueKeysByBoardId: {},
        assetSchemas: [],
        assetObjectTypes: [],
        assetObjects: [],
        inspectedAssetById: {},
        issues: [],
        openTabs: [],
        activeTabId: WORKSPACE_TAB_ID,
        selectedIssueKey: null,
        selectedAssetId: null,
      });
      await get().syncLiveWorkspace();
    } else {
      get().pushToast({ type: 'info', title: 'Connection profile removed' });
    }
  },

  syncLiveWorkspace: async () => {
    if (get().workspaceMode !== 'live') {
      get().pushToast({
        type: 'info',
        title: 'Demo Workspace Refreshed',
        description: 'Switch to Live Jira Cloud in Connections to sync real Atlassian data.',
      });
      return;
    }

    set({ isSyncing: true, lastSyncError: null, lastSyncWarnings: [] });
    const res = await dataService.syncLiveWorkspace();
    if (!res.ok) {
      const errMsg = res.error ?? 'Live sync failed.';
      set({
        isSyncing: false,
        lastSyncError: errMsg,
        lastSyncWarnings: res.warnings ?? [],
      });
      get().pushToast({ type: 'error', title: 'Live sync failed', description: errMsg });
      return;
    }

    const userMap = new Map<string, UserRef>();
    if (res.user) userMap.set(res.user.accountId, res.user);
    for (const issue of res.issues) {
      if (issue.assignee) userMap.set(issue.assignee.accountId, issue.assignee);
      if (issue.reporter) userMap.set(issue.reporter.accountId, issue.reporter);
    }

    const nowIso = new Date().toISOString();
    set((s) => {
      const incomingKeys = new Set(res.issues.map((i) => i.key));
      const openTabIssueKeys = new Set(
        s.openTabs
          .filter((t) => t.kind === 'issue' && t.issueKey)
          .map((t) => t.issueKey!)
      );
      if (s.selectedIssueKey) openTabIssueKeys.add(s.selectedIssueKey);
      const queueKeys = new Set(
        Object.values(s.queueIssuesByQueueId).flatMap((entry) => entry.issueKeys)
      );
      const boardKeys = new Set(
        Object.values(s.boardIssueKeysByBoardId).flatMap((entry) => entry.issueKeys)
      );

      const retainedPrev = s.issues.filter(
        (i) =>
          incomingKeys.has(i.key) ||
          openTabIssueKeys.has(i.key) ||
          queueKeys.has(i.key) ||
          boardKeys.has(i.key)
      );
      const mergedIssues = mergeIssuesByKey(retainedPrev, res.issues);

      const prevSchemaValid = Boolean(
        s.activeAssetSchemaId &&
          res.assetSchemas.some((sc) => sc.id === s.activeAssetSchemaId)
      );
      const nextActiveSchemaId = prevSchemaValid
        ? s.activeAssetSchemaId
        : res.assetSchemas[0]?.id ?? null;

      const isViewingCustomSchema = Boolean(
        prevSchemaValid &&
          res.assetSchemas[0] &&
          nextActiveSchemaId !== res.assetSchemas[0].id &&
          s.assetObjects.length > 0
      );
      const isViewingAssetSearchOrCustom = Boolean(
        isViewingCustomSchema || (s.assetsQueryLabel && s.assetObjects.length > 0)
      );
      const nextAssetObjects = isViewingAssetSearchOrCustom
        ? s.assetObjects
        : res.assetObjects;
      const nextAssetsTotalCount = isViewingAssetSearchOrCustom
        ? s.assetsTotalCount
        : res.assetsTotalCount ?? res.assetObjects.length;
      const nextAssetsIsLast = isViewingAssetSearchOrCustom
        ? s.assetsIsLast
        : (res.assetsTotalCount ?? res.assetObjects.length) <= res.assetObjects.length;

      const prevSelectedAssetValid = Boolean(
        s.selectedAssetId &&
          nextAssetObjects.some((a) => a.id === s.selectedAssetId)
      );
      const nextSelectedAssetId = prevSelectedAssetValid
        ? s.selectedAssetId
        : nextAssetObjects[0]?.id ?? null;

      const localFilters = s.savedFilters.filter((f) => f.id.startsWith('flt-'));
      const mergedFilters = [
        ...res.savedFilters,
        ...localFilters.filter((lf) => !res.savedFilters.some((rf) => rf.id === lf.id)),
      ];

      return {
        isSyncing: false,
        lastSyncedAt: nowIso,
        liveWatchLastCheckedAt: nowIso,
        lastSyncError: null,
        lastSyncWarnings: res.warnings ?? [],
        currentUser: res.user ?? s.currentUser,
        users: userMap.size > 0 ? Array.from(userMap.values()) : s.users,
        projects: res.projects,
        issues: mergedIssues,
        boards: res.boards,
        sprints: res.sprints,
        serviceDesks: res.serviceDesks,
        queues: res.queues,
        queueIssuesLoading: false,
        queueIssuesLoadingMore: false,
        queuesRefreshing: false,
        boardIssuesLoading: false,
        assetSchemas: res.assetSchemas,
        assetObjectTypes: res.assetObjectTypes,
        assetObjects: nextAssetObjects,
        inspectedAssetById: Object.fromEntries(
          Object.entries(s.inspectedAssetById).filter(
            ([id]) =>
              id === nextSelectedAssetId ||
              s.openTabs.some((t) => t.kind === 'asset' && t.assetId === id)
          )
        ),
        assetReferenceOptionsCache: {},
        assetsTotalCount: nextAssetsTotalCount,
        assetsIsLast: nextAssetsIsLast,
        assetsLoading: false,
        assetsQueryLabel: isViewingAssetSearchOrCustom ? s.assetsQueryLabel : null,
        serialAttributeNames: res.serialAttributeNames ?? [],
        savedFilters: mergedFilters,
        selectedAssetId: nextSelectedAssetId,
        activeAssetSchemaId: nextActiveSchemaId,
      };
    });

    get().pushToast({
      type: res.warnings.length > 0 ? 'warning' : 'success',
      title: 'Jira Cloud Workspace Synced',
      description: `${res.issues.length} issues · ${res.projects.length} projects · ${res.assetObjects.length} assets`,
    });
  },

  disconnectLiveJira: async () => {
    clearAttachmentPreviewCache();
    await dataService.clearConnection();
    const cfg = await dataService.loadInitialConfig();
    const demo = loadDemoDataset();
    set({
      connection: cfg.connection,
      profiles: cfg.profiles ?? [],
      activeProfileId: cfg.activeProfileId ?? null,
      workspaceMode: 'demo',
      lastSyncError: null,
      lastSyncWarnings: [],
      currentUser: demo.currentUser,
      users: demo.users,
      projects: demo.projects,
      boards: demo.boards,
      sprints: demo.sprints,
      serviceDesks: demo.serviceDesks,
      queues: recomputeQueueCounts(demo.queues, demo.issues),
      queueIssuesByQueueId: {},
      queueIssuesLoading: false,
      queueIssuesLoadingMore: false,
      queuesRefreshing: false,
      boardIssueKeysByBoardId: {},
      boardIssuesLoading: false,
      assetSchemas: demo.assetSchemas,
      assetObjectTypes: demo.assetObjectTypes,
      assetObjects: demo.assetObjects,
      inspectedAssetById: {},
      assetTypeAttributes: DEMO_OBJECT_TYPE_ATTRIBUTES,
      assetReferenceOptionsCache: {},
      issues: demo.issues,
      savedFilters: demo.savedFilters,
      issueAssignableUsersByKey: {},
      selectedIssueKey: null,
      openTabs: [],
      activeTabId: WORKSPACE_TAB_ID,
      closedTabsHistory: [],
      recentlyViewedItems: [],
      pendingExplorerJql: null,
      selectedAssetId: demo.assetObjects[0]?.id ?? null,
      activeAssetSchemaId: demo.assetSchemas[0]?.id ?? null,
    });
    get().pushToast({
      type: 'info',
      title: 'Disconnected & Token Wiped',
      description: 'Reverted cleanly to Built-in Demo Workspace.',
    });
  },

  resetDemoData: () => {
    clearAttachmentPreviewCache();
    const fresh = resetDemoDatasetStorage();
    set({
      workspaceMode: 'demo',
      currentUser: fresh.currentUser,
      users: fresh.users,
      projects: fresh.projects,
      boards: fresh.boards,
      sprints: fresh.sprints,
      serviceDesks: fresh.serviceDesks,
      queues: recomputeQueueCounts(fresh.queues, fresh.issues),
      queueIssuesByQueueId: {},
      queueIssuesLoading: false,
      queueIssuesLoadingMore: false,
      queuesRefreshing: false,
      boardIssueKeysByBoardId: {},
      boardIssuesLoading: false,
      assetSchemas: fresh.assetSchemas,
      assetObjectTypes: fresh.assetObjectTypes,
      assetObjects: fresh.assetObjects,
      inspectedAssetById: {},
      assetTypeAttributes: DEMO_OBJECT_TYPE_ATTRIBUTES,
      assetReferenceOptionsCache: {},
      issues: fresh.issues,
      savedFilters: fresh.savedFilters,
      selectedIssueKey: null,
      openTabs: [],
      activeTabId: WORKSPACE_TAB_ID,
      closedTabsHistory: [],
      recentlyViewedItems: [],
      pendingExplorerJql: null,
      selectedAssetId: fresh.assetObjects.find((a) => a.status === 'Degraded')?.id ?? null,
      activeAssetSchemaId: fresh.assetSchemas[0]?.id ?? null,
    });
    get().pushToast({
      type: 'success',
      title: 'Demo Workspace Reset',
      description: 'Restored NovaCorp Enterprise sample dataset.',
    });
  },
}));
