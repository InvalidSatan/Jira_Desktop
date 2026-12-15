import { contextBridge, ipcRenderer } from 'electron';
import type {
  AppUpdateState,
  DesktopPlatform,
  JiraDesktopBridge,
  MenuAction,
} from '../src/shared/types';

const bridge: JiraDesktopBridge = {
  isElectron: true,
  platform: process.platform as DesktopPlatform,
  window: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    maximize: () => ipcRenderer.invoke('window:maximize'),
    close: () => ipcRenderer.invoke('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
    isFullScreen: () => ipcRenderer.invoke('window:isFullScreen'),
    onMaximizedChanged: (cb) => {
      const listener = (_event: unknown, maximized: boolean) => cb(maximized);
      ipcRenderer.on('window:maximized-changed', listener);
      return () => {
        ipcRenderer.removeListener('window:maximized-changed', listener);
      };
    },
    onFullScreenChanged: (cb) => {
      const listener = (_event: unknown, fullScreen: boolean) => cb(fullScreen);
      ipcRenderer.on('window:fullscreen-changed', listener);
      return () => {
        ipcRenderer.removeListener('window:fullscreen-changed', listener);
      };
    },
  },
  app: {
    openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),
    getVersion: () => ipcRenderer.invoke('app:getVersion'),
    showNotification: (payload) => ipcRenderer.invoke('app:showNotification', payload),
    onNotificationClick: (cb) => {
      const listener = (_event: unknown, issueKey: string) => cb(issueKey);
      ipcRenderer.on('app:notification-clicked', listener);
      return () => {
        ipcRenderer.removeListener('app:notification-clicked', listener);
      };
    },
    onTrayAction: (cb) => {
      const listener = (_event: unknown, action: 'sync-now' | 'new-issue') => cb(action);
      ipcRenderer.on('app:tray-action', listener);
      return () => {
        ipcRenderer.removeListener('app:tray-action', listener);
      };
    },
    onMenuAction: (cb) => {
      const listener = (_event: unknown, action: MenuAction) => cb(action);
      ipcRenderer.on('app:menu-action', listener);
      return () => {
        ipcRenderer.removeListener('app:menu-action', listener);
      };
    },
  },
  config: {
    get: () => ipcRenderer.invoke('config:get'),
    savePreferences: (prefs) => ipcRenderer.invoke('config:savePreferences', prefs),
    saveWorkspaceMode: (mode) => ipcRenderer.invoke('config:saveWorkspaceMode', mode),
    saveImportedDashboards: (dashboards) =>
      ipcRenderer.invoke('config:saveImportedDashboards', dashboards),
    saveAssetSearches: (searches) =>
      ipcRenderer.invoke('config:saveAssetSearches', searches),
    saveFilters: (filters) =>
      ipcRenderer.invoke('config:saveFilters', filters),
    saveActiveTimer: (timer) =>
      ipcRenderer.invoke('config:saveActiveTimer', timer),
    saveSessionTabs: (sessionData) =>
      ipcRenderer.invoke('config:saveSessionTabs', sessionData),
    saveProfile: (input) => ipcRenderer.invoke('config:saveProfile', input),
    setActiveProfile: (profileId) => ipcRenderer.invoke('config:setActiveProfile', profileId),
    deleteProfile: (profileId) => ipcRenderer.invoke('config:deleteProfile', profileId),
    saveConnection: (input) => ipcRenderer.invoke('config:saveConnection', input),
    clearConnection: () => ipcRenderer.invoke('config:clearConnection'),
  },
  jira: {
    testConnection: (input) => ipcRenderer.invoke('jira:testConnection', input),
    syncWorkspace: () => ipcRenderer.invoke('jira:syncWorkspace'),
    pollUpdates: (req) => ipcRenderer.invoke('jira:pollUpdates', req),
    searchIssues: (jql, maxResults, nextPageToken) =>
      ipcRenderer.invoke('jira:searchIssues', jql, maxResults, nextPageToken),
    getIssueFull: (issueKey) => ipcRenderer.invoke('jira:getIssueFull', issueKey),
    updateIssueField: (issueKey, fieldKey, value) =>
      ipcRenderer.invoke('jira:updateIssueField', issueKey, fieldKey, value),
    searchAssignableUsers: (issueKey, query) =>
      ipcRenderer.invoke('jira:searchAssignableUsers', issueKey, query),
    searchUsers: (query) => ipcRenderer.invoke('jira:searchUsers', query),
    getTransitions: (issueKey) => ipcRenderer.invoke('jira:getTransitions', issueKey),
    transitionIssue: (issueKey, transitionId, fields, comment) =>
      ipcRenderer.invoke('jira:transitionIssue', issueKey, transitionId, fields, comment),
    createIssue: (input) => ipcRenderer.invoke('jira:createIssue', input),
    getProjectCreateMeta: (projectKey) =>
      ipcRenderer.invoke('jira:getProjectCreateMeta', projectKey),
    getCreateMetaFields: (projectKey, issueTypeId) =>
      ipcRenderer.invoke('jira:getCreateMetaFields', projectKey, issueTypeId),
    getWatchers: (issueKey) => ipcRenderer.invoke('jira:getWatchers', issueKey),
    setWatching: (issueKey, watch) => ipcRenderer.invoke('jira:setWatching', issueKey, watch),
    getIssueLinkTypes: () => ipcRenderer.invoke('jira:getIssueLinkTypes'),
    createIssueLink: (input) => ipcRenderer.invoke('jira:createIssueLink', input),
    deleteIssueLink: (linkId) => ipcRenderer.invoke('jira:deleteIssueLink', linkId),
    updateIssue: (issueKey, patch) => ipcRenderer.invoke('jira:updateIssue', issueKey, patch),
    addComment: (issueKey, bodyText, isInternal, bodyAdf) =>
      ipcRenderer.invoke('jira:addComment', issueKey, bodyText, isInternal, bodyAdf),
    addIssueAttachments: (issueKey, files) =>
      ipcRenderer.invoke('jira:addIssueAttachments', issueKey, files),
    deleteIssueAttachment: (attachmentId) =>
      ipcRenderer.invoke('jira:deleteIssueAttachment', attachmentId),
    getAttachmentContent: (targetUrl, fallbackMimeType) =>
      ipcRenderer.invoke('jira:getAttachmentContent', targetUrl, fallbackMimeType),
    saveAttachmentFile: (input) =>
      ipcRenderer.invoke('jira:saveAttachmentFile', input),
    addWorklog: (issueKey, timeSpentSeconds, comment, startedIso) =>
      ipcRenderer.invoke('jira:addWorklog', issueKey, timeSpentSeconds, comment, startedIso),
    updateWorklog: (issueKey, worklogId, timeSpentSeconds, comment, startedIso) =>
      ipcRenderer.invoke(
        'jira:updateWorklog',
        issueKey,
        worklogId,
        timeSpentSeconds,
        comment,
        startedIso
      ),
    deleteWorklog: (issueKey, worklogId) =>
      ipcRenderer.invoke('jira:deleteWorklog', issueKey, worklogId),
    answerApproval: (issueKey, approvalId, decision) =>
      ipcRenderer.invoke('jira:answerApproval', issueKey, approvalId, decision),
    getQueueIssues: (serviceDeskId, queueId, maxResults, start) =>
      ipcRenderer.invoke('jira:getQueueIssues', serviceDeskId, queueId, maxResults, start),
    refreshQueues: (serviceDeskId) =>
      ipcRenderer.invoke('jira:refreshQueues', serviceDeskId),
    moveIssuesToSprint: (sprintId, issueKeys) =>
      ipcRenderer.invoke('jira:moveIssuesToSprint', sprintId, issueKeys),
    moveIssuesToBacklog: (issueKeys) =>
      ipcRenderer.invoke('jira:moveIssuesToBacklog', issueKeys),
    createSprint: (input) =>
      ipcRenderer.invoke('jira:createSprint', input),
    updateSprint: (sprintId, patch) =>
      ipcRenderer.invoke('jira:updateSprint', sprintId, patch),
    getBoardIssues: (boardId, activeSprintId, maxResults) =>
      ipcRenderer.invoke('jira:getBoardIssues', boardId, activeSprintId, maxResults),
    createFilter: (input) =>
      ipcRenderer.invoke('jira:createFilter', input),
    setFilterFavourite: (filterId, favourite) =>
      ipcRenderer.invoke('jira:setFilterFavourite', filterId, favourite),
    deleteFilter: (filterId) =>
      ipcRenderer.invoke('jira:deleteFilter', filterId),
    createSubtask: (parentKey, projectKey, summary) =>
      ipcRenderer.invoke('jira:createSubtask', parentKey, projectKey, summary),
    updateIssueAssets: (issueKey, fieldKey, assetIds, workspaceId) =>
      ipcRenderer.invoke('jira:updateIssueAssets', issueKey, fieldKey, assetIds, workspaceId),
    listDashboards: () => ipcRenderer.invoke('jira:listDashboards'),
    importDashboard: (dashboardId, summary) =>
      ipcRenderer.invoke('jira:importDashboard', dashboardId, summary),
    searchAssetsAql: (aql, workspaceId, startAt, maxResults, fallbackSchemaId) =>
      ipcRenderer.invoke('jira:searchAssetsAql', aql, workspaceId, startAt, maxResults, fallbackSchemaId),
    searchAssetsBySerial: (query, workspaceId, schemaId) =>
      ipcRenderer.invoke('jira:searchAssetsBySerial', query, workspaceId, schemaId),
    searchAssetReferenceObjects: (req) =>
      ipcRenderer.invoke('jira:searchAssetReferenceObjects', req),
    getAssetConnectedIssues: (objectId, workspaceId) =>
      ipcRenderer.invoke('jira:getAssetConnectedIssues', objectId, workspaceId),
    getObjectTypeAttributes: (objectTypeId, workspaceId, schemaId) =>
      ipcRenderer.invoke('jira:getObjectTypeAttributes', objectTypeId, workspaceId, schemaId),
    getAssetObjectFull: (objectId, workspaceId) =>
      ipcRenderer.invoke('jira:getAssetObjectFull', objectId, workspaceId),
    updateAssetAttribute: (input) => ipcRenderer.invoke('jira:updateAssetAttribute', input),
    createAssetObject: (input, workspaceId) =>
      ipcRenderer.invoke('jira:createAssetObject', input, workspaceId),
    updateAssetObject: (objectId, patch, workspaceId) =>
      ipcRenderer.invoke('jira:updateAssetObject', objectId, patch, workspaceId),
    deleteAssetObject: (objectId, workspaceId) =>
      ipcRenderer.invoke('jira:deleteAssetObject', objectId, workspaceId),
    getAssetHistory: (objectId, workspaceId) =>
      ipcRenderer.invoke('jira:getAssetHistory', objectId, workspaceId),
    getAssetAttachments: (objectId, workspaceId) =>
      ipcRenderer.invoke('jira:getAssetAttachments', objectId, workspaceId),
  },
  updater: {
    getState: () => ipcRenderer.invoke('updater:getState'),
    checkForUpdates: () => ipcRenderer.invoke('updater:check'),
    downloadUpdate: () => ipcRenderer.invoke('updater:download'),
    installUpdate: () => ipcRenderer.invoke('updater:install'),
    openReleasePage: () => ipcRenderer.invoke('updater:openReleasePage'),
    onStateChanged: (cb) => {
      const listener = (_event: unknown, state: AppUpdateState) => cb(state);
      ipcRenderer.on('updater:state-changed', listener);
      return () => {
        ipcRenderer.removeListener('updater:state-changed', listener);
      };
    },
  },
};

contextBridge.exposeInMainWorld('jiraDesktop', bridge);
