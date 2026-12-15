export type WorkspaceMode = 'demo' | 'live';

export type NavView =
  | 'my-work'
  | 'dashboard'
  | 'explorer'
  | 'boards'
  | 'backlog'
  | 'timeline'
  | 'queues'
  | 'assets'
  | 'connections'
  | 'settings';

export type WorkspaceTabKind = 'issue' | 'asset' | 'view';

export interface WorkspaceTab {
  id: string;
  kind: WorkspaceTabKind;
  title: string;
  subtitle?: string;
  issueKey?: string;
  assetId?: string;
  view?: NavView;
}

export type StatusCategory = 'todo' | 'indeterminate' | 'done';

export type PriorityName = 'Highest' | 'High' | 'Medium' | 'Low' | 'Lowest';

export type IssueTypeName =
  | 'Epic'
  | 'Story'
  | 'Task'
  | 'Bug'
  | 'Incident'
  | 'Service Request'
  | 'Change'
  | 'Subtask'
  | (string & {});

export interface UserRef {
  accountId: string;
  displayName: string;
  emailAddress?: string;
  avatarColor?: string;
  avatarUrl?: string;
  roleTitle?: string;
}

export interface Project {
  id: string;
  key: string;
  name: string;
  projectTypeKey: 'software' | 'service_desk' | 'business';
  lead?: UserRef;
  description?: string;
  color: string;
}

export interface IssueStatus {
  id: string;
  name: string;
  category: StatusCategory;
}

export interface AdfNode {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
  content?: AdfNode[];
}

export interface AdfDocument {
  version: 1;
  type: 'doc';
  content: AdfNode[];
}

export interface IssueComment {
  id: string;
  author: UserRef;
  bodyAdf?: AdfDocument;
  bodyText: string;
  created: string;
  isInternal?: boolean;
}

export interface WorklogEntry {
  id: string;
  author: UserRef;
  timeSpentSeconds: number;
  timeSpentLabel: string;
  started: string;
  comment: string;
}

export interface SlaCycle {
  breached: boolean;
  paused: boolean;
  withinCalendarHours?: boolean;
  remainingMillis: number;
  goalMillis: number;
  elapsedMillis: number;
  startedAtMs?: number;
}

export interface SlaMetric {
  id: string;
  name: string;
  ongoingCycle?: SlaCycle;
  completedCycles?: Array<{
    breached: boolean;
    elapsedMillis: number;
    goalMillis: number;
  }>;
}

export interface ApprovalItem {
  id: string;
  name: string;
  finalDecision: 'pending' | 'approved' | 'declined';
  canAnswerApproval: boolean;
  approvers: Array<{
    user: UserRef;
    decision: 'pending' | 'approved' | 'declined';
  }>;
}

export interface IssueLink {
  id: string;
  type: string;
  direction: 'inward' | 'outward';
  issueKey: string;
  summary: string;
  status: IssueStatus;
}

export interface SubtaskRef {
  id: string;
  key: string;
  summary: string;
  status: IssueStatus;
  assignee?: UserRef;
}

export interface IssueHistoryItem {
  id: string;
  author: UserRef;
  field: string;
  fromValue?: string;
  toValue: string;
  created: string;
}

export type IssueFieldKind =
  | 'text'
  | 'textarea'
  | 'number'
  | 'date'
  | 'datetime'
  | 'select'
  | 'multiselect'
  | 'user'
  | 'users'
  | 'components'
  | 'labels'
  | 'url'
  | 'readonly';

export interface IssueFieldOption {
  id: string;
  label: string;
  value?: string;
}

export interface IssueDetailField {
  key: string;
  name: string;
  kind: IssueFieldKind;
  editable: boolean;
  required: boolean;
  displayValue: string;
  rawValue?: unknown;
  allowedValues?: IssueFieldOption[];
  schemaCustom?: string;
}

export interface IssueAttachment {
  id: string;
  filename: string;
  size: number;
  mimeType?: string;
  created: string;
  authorName?: string;
  contentUrl?: string;
  thumbnailUrl?: string;
  previewDataUrl?: string;
}

export interface AttachmentUploadInput {
  name: string;
  mimeType: string;
  base64: string;
  size?: number;
}

export interface AttachmentContentResult {
  ok: boolean;
  base64?: string;
  mimeType?: string;
  byteLength?: number;
  error?: string;
}

export interface SaveAttachmentResult {
  ok: boolean;
  canceled?: boolean;
  filePath?: string;
  error?: string;
}

export interface Issue {
  id: string;
  key: string;
  projectKey: string;
  summary: string;
  descriptionAdf?: AdfDocument;
  descriptionText: string;
  status: IssueStatus;
  priority: PriorityName;
  issueType: IssueTypeName;
  assignee?: UserRef;
  reporter: UserRef;
  labels: string[];
  created: string;
  updated: string;
  startDate?: string;
  dueDate?: string;
  storyPoints?: number;
  sprintId?: string;
  epicKey?: string;
  linkedAssetIds: string[];
  comments: IssueComment[];
  worklogs: WorklogEntry[];
  subtasks: SubtaskRef[];
  issueLinks: IssueLink[];
  history: IssueHistoryItem[];
  slas?: SlaMetric[];
  approvals?: ApprovalItem[];
  serviceDeskId?: string;
  queueIds?: string[];
  requestType?: string;
  components?: string[];
  resolution?: string;
  resolutionDate?: string;
  environment?: string;
  attachments?: IssueAttachment[];
  originalEstimateSeconds?: number;
  remainingEstimateSeconds?: number;
  customFields?: IssueDetailField[];
  assetFieldKey?: string;
  hasSprintField?: boolean;
  hasStoryPointsField?: boolean;
  detailsLoaded?: boolean;
  watching?: boolean;
  watchersCount?: number;
  watchers?: UserRef[];
  mentionedMe?: boolean;
}

export interface BoardColumn {
  name: string;
  statuses: string[];
  wipLimit?: number;
}

export interface Board {
  id: string;
  name: string;
  type: 'scrum' | 'kanban';
  projectKey: string;
  columns: BoardColumn[];
}

export interface Sprint {
  id: string;
  name: string;
  state: 'active' | 'future' | 'closed';
  goal?: string;
  startDate?: string;
  endDate?: string;
  boardId: string;
}

export interface ServiceDesk {
  id: string;
  projectKey: string;
  projectName: string;
}

export interface ServiceQueue {
  id: string;
  serviceDeskId: string;
  name: string;
  jql: string;
  issueCount: number;
}

export type AssetStatus = 'Operational' | 'Degraded' | 'Maintenance' | 'Retired' | (string & {});
export type AssetCriticality = 'Tier 0' | 'Tier 1' | 'Tier 2' | 'Tier 3';

export interface AssetStatusOption {
  id: string;
  name: string;
  category?: number;
  objectSchemaId?: string;
}

export interface AssetSchema {
  id: string;
  name: string;
  key: string;
  description?: string;
  objectCount: number;
}

export interface AssetObjectType {
  id: string;
  schemaId: string;
  parentObjectTypeId?: string;
  name: string;
  icon: 'server' | 'database' | 'network' | 'cloud' | 'laptop' | 'shield' | 'app' | 'key' | 'folder';
  description?: string;
  objectCount: number;
}

export type AssetAttributeKind =
  | 'text'
  | 'textarea'
  | 'number'
  | 'boolean'
  | 'date'
  | 'datetime'
  | 'url'
  | 'email'
  | 'select'
  | 'status'
  | 'user'
  | 'reference';

export interface AssetReferenceOption {
  id: string;
  objectKey: string;
  label: string;
  objectTypeId?: string;
  objectTypeName?: string;
  schemaId?: string;
}

export interface AssetReferenceSearchRequest {
  referenceObjectTypeId?: string;
  referenceObjectTypeName?: string;
  referenceSchemaId?: string;
  includeChildObjectTypes?: boolean;
  descendantObjectTypeIds?: string[];
  referenceAql?: string;
  searchQuery?: string;
  fallbackSchemaId?: string;
  maxResults?: number;
  workspaceId?: string;
}

export interface AssetReferenceSearchResponse {
  ok: boolean;
  options: AssetReferenceOption[];
  total: number;
  isLast: boolean;
  error?: string;
}

export interface AssetTypeAttributeDef {
  id: string;
  objectTypeId: string;
  name: string;
  description?: string;
  kind: AssetAttributeKind;
  editable: boolean;
  required: boolean;
  multiValue: boolean;
  options?: string[];
  statusOptions?: AssetStatusOption[];
  referenceObjectTypeId?: string;
  referenceObjectTypeName?: string;
  referenceSchemaId?: string;
  includeChildObjectTypes?: boolean;
  referenceAql?: string;
}

export interface SavedAssetSearch {
  id: string;
  name: string;
  mode: 'serial' | 'aql';
  query: string;
  schemaId?: string;
  allSchemas?: boolean;
  favorite?: boolean;
  isBuiltIn?: boolean;
  createdAt: string;
}

export interface AssetAttributeValue {
  attributeId?: string;
  name: string;
  type: 'text' | 'status' | 'user' | 'date' | 'number' | 'reference' | 'url';
  value: string;
  rawValue?: string;
  rawValues?: string[];
  statusCategory?: number;
  multiValues?: string[];
  refObjectId?: string;
  refObjects?: AssetReferenceOption[];
}

export interface AssetReference {
  targetObjectId: string;
  targetKey?: string;
  targetLabel?: string;
  label: string;
  direction: 'outbound' | 'inbound';
}

export interface AssetHistoryEntry {
  id: string;
  actorName: string;
  affectedAttribute: string;
  oldValue?: string;
  newValue?: string;
  created: string;
}

export interface AssetAttachment {
  id: string;
  filename: string;
  mimeType?: string;
  size?: number;
  authorName?: string;
  created?: string;
  url?: string;
  comment?: string;
}

export interface AssetObject {
  id: string;
  objectKey: string;
  label: string;
  schemaId: string;
  objectTypeId: string;
  objectTypeName: string;
  status: AssetStatus;
  statusCategory?: number;
  criticality?: AssetCriticality;
  serialNumber?: string;
  assetTag?: string;
  owner?: UserRef;
  attributes: AssetAttributeValue[];
  references: AssetReference[];
  connectedIssueKeys: string[];
  updated: string;
  history?: AssetHistoryEntry[];
  attachments?: AssetAttachment[];
}

export interface AssetSearchResponse {
  ok: boolean;
  objects: AssetObject[];
  total: number;
  startAt: number;
  isLast: boolean;
  error?: string;
}

export interface JiraDashboardSummary {
  id: string;
  name: string;
  description?: string;
  ownerName?: string;
  isFavourite?: boolean;
  viewUrl?: string;
}

export type GadgetKind =
  | 'filter-results'
  | 'pie-chart'
  | 'issue-stats'
  | 'two-dimensional'
  | 'assigned-to-me'
  | 'in-progress'
  | 'created-vs-resolved'
  | 'text'
  | 'generic';

export interface DashboardStatBucket {
  name: string;
  value: number;
}

export interface DashboardTwoDimData {
  xKeys: string[];
  yKeys: string[];
  xTotals: Record<string, number>;
  yTotals: Record<string, number>;
  cells: Record<string, number>;
}

export interface ImportedDashboardGadget {
  id: string;
  title: string;
  kind: GadgetKind;
  moduleKey?: string;
  uri?: string;
  color?: string;
  position: {
    column: number;
    row: number;
  };
  resolvedJql?: string;
  filterName?: string;
  statType?: string;
  xStatType?: string;
  yStatType?: string;
  num?: number;
  issues: Issue[];
  totalCount: number;
  statBuckets?: DashboardStatBucket[];
  twoDimData?: DashboardTwoDimData;
  sampledCount?: number;
  rawConfig?: Record<string, unknown>;
  error?: string;
}

export interface ImportedDashboard {
  id: string;
  name: string;
  description?: string;
  ownerName?: string;
  viewUrl?: string;
  importedAt: string;
  gadgets: ImportedDashboardGadget[];
}

export interface SavedFilter {
  id: string;
  name: string;
  jql: string;
  favorite: boolean;
  description?: string;
  isBuiltIn?: boolean;
}

export interface ActiveTimer {
  issueKey: string;
  startedAtMs: number;
  accumulatedSeconds: number;
  running: boolean;
}

export type ThemeMode = 'dark' | 'light';
export type AccentPalette = 'cobalt' | 'indigo' | 'emerald' | 'amber' | 'rose';
export type DensityMode = 'compact' | 'comfortable' | 'spacious';

export type LiveWatchScopeMode =
  | 'my-work-only'
  | 'selected-queues-only'
  | 'selected-queues'
  | 'all-projects';
export type LiveWatchMinPriority = 'Any' | 'Medium' | 'High' | 'Highest';

export interface LiveWatchPollQueueTarget {
  id: string;
  serviceDeskId?: string;
  name: string;
  jql: string;
  sourceKind?: 'service-queue' | 'dashboard-gadget';
}

export interface LiveWatchPollRequest {
  sinceIso: string;
  scopeMode: LiveWatchScopeMode;
  watchedProjectKeys: string[];
  watchedQueues: LiveWatchPollQueueTarget[];
  includePersonal: boolean;
}

export interface LiveWatchSettings {
  enabled: boolean;
  intervalSeconds: number;
  scopeMode: LiveWatchScopeMode;
  desktopNotifications: boolean;
  inAppToasts: boolean;
  muted: boolean;
  watchedProjectKeys: string[];
  watchedQueueIds: string[];
  watchedDashboardGadgetIds: string[];
  minPriority: LiveWatchMinPriority;
  notifyNewTickets: boolean;
  notifyAssignedToMe: boolean;
  notifyCommentsAndMentions: boolean;
}

export interface DesktopNotificationPayload {
  title: string;
  body: string;
  issueKey?: string;
}

export interface CannedResponse {
  id: string;
  title: string;
  body: string;
  category?: string;
  isInternalDefault?: boolean;
  updatedAt?: string;
}

export type JiraAuthType = 'cloud-basic' | 'datacenter-pat';

export interface ProxyConfig {
  mode: 'system' | 'direct' | 'custom';
  url?: string;
}

export interface WindowBoundsState {
  x?: number;
  y?: number;
  width: number;
  height: number;
  isMaximized?: boolean;
}

export interface ConnectionProfile {
  id: string;
  name: string;
  authType: JiraAuthType;
  siteUrl: string;
  email: string;
  assetsWorkspaceId?: string;
  cloudId?: string;
  connectedUser?: UserRef;
  lastSyncedAt?: string;
  hasStoredToken?: boolean;
}

export interface AppPreferences {
  theme: ThemeMode;
  accent: AccentPalette;
  density: DensityMode;
  autoRefreshMinutes: number;
  sidebarCollapsed: boolean;
  minimizeToTray?: boolean;
  restoreTabsOnLaunch?: boolean;
  checkUpdatesOnLaunch?: boolean;
  proxy?: ProxyConfig;
  liveWatch?: LiveWatchSettings;
  cannedResponses?: CannedResponse[];
}

export interface JiraConnectionConfig {
  profileId?: string;
  profileName?: string;
  authType?: JiraAuthType;
  siteUrl: string;
  email: string;
  assetsWorkspaceId?: string;
  cloudId?: string;
  connectedUser?: UserRef;
  lastSyncedAt?: string;
  hasStoredToken?: boolean;
}

export interface ConnectionTestResult {
  ok: boolean;
  user?: UserRef;
  cloudId?: string;
  assetsWorkspaceId?: string;
  projectCount?: number;
  boardCount?: number;
  serviceDeskCount?: number;
  assetSchemaCount?: number;
  warnings?: string[];
  error?: string;
}

export interface LiveWorkspaceSyncResult {
  ok: boolean;
  user?: UserRef;
  projects: Project[];
  issues: Issue[];
  boards: Board[];
  sprints: Sprint[];
  serviceDesks: ServiceDesk[];
  queues: ServiceQueue[];
  assetSchemas: AssetSchema[];
  assetObjectTypes: AssetObjectType[];
  assetObjects: AssetObject[];
  assetsTotalCount?: number;
  serialAttributeNames?: string[];
  savedFilters: SavedFilter[];
  warnings: string[];
  error?: string;
}

export interface CreateIssueInput {
  projectKey: string;
  issueType: IssueTypeName;
  issueTypeId?: string;
  summary: string;
  descriptionText: string;
  priority: PriorityName;
  assigneeAccountId?: string;
  reporterAccountId?: string;
  sprintId?: string;
  epicKey?: string;
  storyPoints?: number;
  dueDate?: string;
  labels: string[];
  linkedAssetIds: string[];
  requestTypeId?: string;
  serviceDeskId?: string;
  customFields?: Record<string, unknown>;
}

export interface IssueLinkTypeOption {
  id: string;
  name: string;
  inward: string;
  outward: string;
}

export interface IssueWatchersInfo {
  watchCount: number;
  isWatching: boolean;
  watchers: UserRef[];
}

export interface CreateMetaIssueType {
  id: string;
  name: string;
  description?: string;
  subtask?: boolean;
}

export interface JsmRequestTypeOption {
  id: string;
  serviceDeskId: string;
  name: string;
  description?: string;
  issueTypeId?: string;
}

export interface CreateAssetInput {
  schemaId: string;
  objectTypeId: string;
  label: string;
  status: AssetStatus;
  statusCategory?: number;
  criticality?: AssetCriticality;
  ownerAccountId?: string;
  attributes: AssetAttributeValue[];
  references: AssetReference[];
}

export interface IssueTransitionOption {
  id: string;
  name: string;
  toStatus: IssueStatus;
  hasScreen?: boolean;
  fields?: IssueDetailField[];
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info' | 'warning';
  title: string;
  description?: string;
  issueKey?: string;
  badge?: string;
  actionLabel?: string;
  durationMs?: number;
}

export interface AppConfigSnapshot {
  preferences: AppPreferences;
  connection: JiraConnectionConfig | null;
  profiles?: ConnectionProfile[];
  activeProfileId?: string;
  workspaceMode: WorkspaceMode;
  dpapiAvailable: boolean;
  importedDashboards?: ImportedDashboard[];
  savedAssetSearches?: SavedAssetSearch[];
  savedFilters?: SavedFilter[];
  activeTimer?: ActiveTimer | null;
  savedTabs?: WorkspaceTab[];
  savedActiveTabId?: string;
  savedActiveView?: NavView;
}

export type DesktopPlatform = 'darwin' | 'win32' | 'linux' | 'web';

export type MenuAction =
  | 'new-issue'
  | 'command-palette'
  | 'close-tab'
  | 'reopen-tab'
  | 'next-tab'
  | 'prev-tab'
  | 'sync-now'
  | 'open-settings'
  | 'open-shortcuts'
  | 'check-for-updates';

export type UpdateInstallMode = 'auto' | 'github-release';

export type AppUpdatePhase =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'downloaded'
  | 'error';

export interface AppUpdateState {
  phase: AppUpdatePhase;
  mode: UpdateInstallMode;
  currentVersion: string;
  latestVersion?: string;
  releaseName?: string;
  releaseNotes?: string;
  releaseUrl?: string;
  publishedAt?: string;
  assetName?: string;
  assetUrl?: string;
  assetSize?: number;
  downloadPercent?: number;
  bytesTransferred?: number;
  totalBytes?: number;
  downloadedFilePath?: string;
  lastCheckedAt?: string;
  error?: string;
}

export interface JiraDesktopBridge {
  isElectron: boolean;
  platform: DesktopPlatform;
  window: {
    minimize: () => Promise<void>;
    maximize: () => Promise<void>;
    close: () => Promise<void>;
    isMaximized: () => Promise<boolean>;
    isFullScreen: () => Promise<boolean>;
    onMaximizedChanged: (cb: (maximized: boolean) => void) => () => void;
    onFullScreenChanged: (cb: (fullScreen: boolean) => void) => () => void;
  };
  app: {
    openExternal: (url: string) => Promise<void>;
    getVersion: () => Promise<string>;
    showNotification: (payload: DesktopNotificationPayload) => Promise<boolean>;
    onNotificationClick: (cb: (issueKey: string) => void) => () => void;
    onTrayAction: (cb: (action: 'sync-now' | 'new-issue') => void) => () => void;
    onMenuAction: (cb: (action: MenuAction) => void) => () => void;
  };
  config: {
    get: () => Promise<AppConfigSnapshot>;
    savePreferences: (prefs: AppPreferences) => Promise<void>;
    saveWorkspaceMode: (mode: WorkspaceMode) => Promise<void>;
    saveImportedDashboards: (dashboards: ImportedDashboard[]) => Promise<void>;
    saveAssetSearches: (searches: SavedAssetSearch[]) => Promise<void>;
    saveFilters: (filters: SavedFilter[]) => Promise<void>;
    saveActiveTimer: (timer: ActiveTimer | null) => Promise<void>;
    saveSessionTabs: (session: {
      tabs: WorkspaceTab[];
      activeTabId: string;
      activeView: NavView;
    }) => Promise<void>;
    saveProfile: (input: {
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
    }) => Promise<AppConfigSnapshot>;
    setActiveProfile: (profileId: string) => Promise<AppConfigSnapshot>;
    deleteProfile: (profileId: string) => Promise<AppConfigSnapshot>;
    saveConnection: (input: {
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
    }) => Promise<JiraConnectionConfig>;
    clearConnection: () => Promise<void>;
  };
  jira: {
    testConnection: (input: {
      siteUrl: string;
      email: string;
      apiToken?: string;
      assetsWorkspaceId?: string;
      authType?: JiraAuthType;
      profileId?: string;
    }) => Promise<ConnectionTestResult>;
    syncWorkspace: () => Promise<LiveWorkspaceSyncResult>;
    pollUpdates: (
      req: LiveWatchPollRequest
    ) => Promise<{
      ok: boolean;
      issues: Issue[];
      checkedAt: string;
      evaluatedQueueIds?: string[];
      error?: string;
    }>;
    searchIssues: (
      jql: string,
      maxResults?: number,
      nextPageToken?: string
    ) => Promise<{
      ok: boolean;
      issues: Issue[];
      nextPageToken?: string;
      isLast?: boolean;
      error?: string;
    }>;
    getIssueFull: (
      issueKey: string
    ) => Promise<{ ok: boolean; issue?: Issue; assignableUsers?: UserRef[]; error?: string }>;
    updateIssueField: (
      issueKey: string,
      fieldKey: string,
      value: unknown
    ) => Promise<{ ok: boolean; issue?: Issue; error?: string }>;
    searchAssignableUsers: (
      issueKey: string,
      query?: string
    ) => Promise<{ ok: boolean; users: UserRef[]; error?: string }>;
    searchUsers: (query?: string) => Promise<{ ok: boolean; users: UserRef[]; error?: string }>;
    getTransitions: (issueKey: string) => Promise<{ ok: boolean; transitions: IssueTransitionOption[]; error?: string }>;
    transitionIssue: (
      issueKey: string,
      transitionId: string,
      fields?: Record<string, unknown>,
      comment?: string
    ) => Promise<{ ok: boolean; error?: string }>;
    createIssue: (input: CreateIssueInput) => Promise<{ ok: boolean; issue?: Issue; error?: string }>;
    getProjectCreateMeta: (projectKey: string) => Promise<{
      ok: boolean;
      issueTypes: CreateMetaIssueType[];
      requestTypes: JsmRequestTypeOption[];
      error?: string;
    }>;
    getCreateMetaFields: (
      projectKey: string,
      issueTypeId: string
    ) => Promise<{ ok: boolean; fields: IssueDetailField[]; error?: string }>;
    getWatchers: (
      issueKey: string
    ) => Promise<{ ok: boolean; watchers?: IssueWatchersInfo; error?: string }>;
    setWatching: (
      issueKey: string,
      watch: boolean
    ) => Promise<{ ok: boolean; watchers?: IssueWatchersInfo; error?: string }>;
    getIssueLinkTypes: () => Promise<{
      ok: boolean;
      linkTypes: IssueLinkTypeOption[];
      error?: string;
    }>;
    createIssueLink: (input: {
      inwardIssueKey: string;
      outwardIssueKey: string;
      linkTypeName: string;
    }) => Promise<{ ok: boolean; error?: string }>;
    deleteIssueLink: (linkId: string) => Promise<{ ok: boolean; error?: string }>;
    updateIssue: (issueKey: string, patch: Partial<Issue>) => Promise<{ ok: boolean; error?: string }>;
    addComment: (
      issueKey: string,
      bodyText: string,
      isInternal?: boolean,
      bodyAdf?: AdfDocument
    ) => Promise<{ ok: boolean; comment?: IssueComment; error?: string }>;
    addIssueAttachments: (
      issueKey: string,
      files: AttachmentUploadInput[]
    ) => Promise<{ ok: boolean; attachments: IssueAttachment[]; error?: string }>;
    deleteIssueAttachment: (
      attachmentId: string
    ) => Promise<{ ok: boolean; error?: string }>;
    getAttachmentContent: (
      targetUrl: string,
      fallbackMimeType?: string
    ) => Promise<AttachmentContentResult>;
    saveAttachmentFile: (input: {
      filename: string;
      contentUrl?: string;
      base64?: string;
      mimeType?: string;
    }) => Promise<SaveAttachmentResult>;
    addWorklog: (
      issueKey: string,
      timeSpentSeconds: number,
      comment: string,
      startedIso?: string
    ) => Promise<{ ok: boolean; worklog?: WorklogEntry; error?: string }>;
    updateWorklog: (
      issueKey: string,
      worklogId: string,
      timeSpentSeconds: number,
      comment: string,
      startedIso?: string
    ) => Promise<{ ok: boolean; worklog?: WorklogEntry; error?: string }>;
    deleteWorklog: (
      issueKey: string,
      worklogId: string
    ) => Promise<{ ok: boolean; error?: string }>;
    answerApproval: (
      issueKey: string,
      approvalId: string,
      decision: 'approve' | 'decline'
    ) => Promise<{ ok: boolean; error?: string }>;
    getQueueIssues: (
      serviceDeskId: string,
      queueId: string,
      maxResults?: number,
      start?: number
    ) => Promise<{ ok: boolean; issues: Issue[]; total: number; isLastPage: boolean; error?: string }>;
    refreshQueues: (
      serviceDeskId?: string
    ) => Promise<{ ok: boolean; queues: ServiceQueue[]; error?: string }>;
    moveIssuesToSprint: (sprintId: string, issueKeys: string[]) => Promise<{ ok: boolean; error?: string }>;
    moveIssuesToBacklog: (issueKeys: string[]) => Promise<{ ok: boolean; error?: string }>;
    createSprint: (input: {
      boardId: string;
      name: string;
      goal?: string;
      startDate?: string;
      endDate?: string;
    }) => Promise<{ ok: boolean; sprint?: Sprint; error?: string }>;
    updateSprint: (
      sprintId: string,
      patch: {
        name?: string;
        state?: 'active' | 'closed' | 'future';
        goal?: string;
        startDate?: string;
        endDate?: string;
      }
    ) => Promise<{ ok: boolean; sprint?: Sprint; error?: string }>;
    getBoardIssues: (
      boardId: string,
      activeSprintId?: string,
      maxResults?: number
    ) => Promise<{ ok: boolean; issues: Issue[]; error?: string }>;
    createFilter: (input: {
      name: string;
      jql: string;
      description?: string;
      favourite?: boolean;
    }) => Promise<{ ok: boolean; filter?: SavedFilter; error?: string }>;
    setFilterFavourite: (
      filterId: string,
      favourite: boolean
    ) => Promise<{ ok: boolean; error?: string }>;
    deleteFilter: (filterId: string) => Promise<{ ok: boolean; error?: string }>;
    createSubtask: (
      parentKey: string,
      projectKey: string,
      summary: string
    ) => Promise<{ ok: boolean; subtask?: SubtaskRef; error?: string }>;
    updateIssueAssets: (
      issueKey: string,
      fieldKey: string | undefined,
      assetIds: string[],
      workspaceId?: string
    ) => Promise<{ ok: boolean; issue?: Issue; error?: string }>;
    listDashboards: () => Promise<{ ok: boolean; dashboards: JiraDashboardSummary[]; error?: string }>;
    importDashboard: (
      dashboardId: string,
      summary?: JiraDashboardSummary
    ) => Promise<{ ok: boolean; dashboard?: ImportedDashboard; error?: string }>;
    searchAssetsAql: (
      aql: string,
      workspaceId?: string,
      startAt?: number,
      maxResults?: number,
      fallbackSchemaId?: string
    ) => Promise<AssetSearchResponse>;
    searchAssetsBySerial: (
      query: string,
      workspaceId?: string,
      schemaId?: string
    ) => Promise<AssetSearchResponse>;
    getAssetConnectedIssues: (
      objectId: string,
      workspaceId?: string
    ) => Promise<{ ok: boolean; issueKeys: string[]; error?: string }>;
    getObjectTypeAttributes: (
      objectTypeId: string,
      workspaceId?: string,
      schemaId?: string
    ) => Promise<{ ok: boolean; attributes: AssetTypeAttributeDef[]; error?: string }>;
    getAssetObjectFull: (
      objectId: string,
      workspaceId?: string
    ) => Promise<{
      ok: boolean;
      object?: AssetObject;
      attributes?: AssetTypeAttributeDef[];
      error?: string;
    }>;
    searchAssetReferenceObjects: (
      req: AssetReferenceSearchRequest
    ) => Promise<AssetReferenceSearchResponse>;
    updateAssetAttribute: (input: {
      objectId: string;
      objectTypeId: string;
      attributeId: string;
      values: string[];
      workspaceId?: string;
    }) => Promise<{ ok: boolean; object?: AssetObject; error?: string }>;
    createAssetObject: (
      input: CreateAssetInput,
      workspaceId?: string
    ) => Promise<{ ok: boolean; object?: AssetObject; error?: string }>;
    updateAssetObject: (
      objectId: string,
      patch: Partial<AssetObject>,
      workspaceId?: string
    ) => Promise<{ ok: boolean; error?: string }>;
    deleteAssetObject: (
      objectId: string,
      workspaceId?: string
    ) => Promise<{ ok: boolean; error?: string }>;
    getAssetHistory: (
      objectId: string,
      workspaceId?: string
    ) => Promise<{ ok: boolean; entries: AssetHistoryEntry[]; error?: string }>;
    getAssetAttachments: (
      objectId: string,
      workspaceId?: string
    ) => Promise<{ ok: boolean; attachments: AssetAttachment[]; error?: string }>;
  };
  updater: {
    getState: () => Promise<AppUpdateState>;
    checkForUpdates: () => Promise<AppUpdateState>;
    downloadUpdate: () => Promise<AppUpdateState>;
    installUpdate: () => Promise<{ ok: boolean; error?: string }>;
    openReleasePage: () => Promise<void>;
    onStateChanged: (cb: (state: AppUpdateState) => void) => () => void;
  };
}

declare global {
  interface Window {
    jiraDesktop?: JiraDesktopBridge;
  }
}
