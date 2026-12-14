import { contextBridge, ipcRenderer } from 'electron';
import type { JiraDesktopBridge } from '../src/shared/types';

const bridge: JiraDesktopBridge = {
  isElectron: true,
  window: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    maximize: () => ipcRenderer.invoke('window:maximize'),
    close: () => ipcRenderer.invoke('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
    onMaximizedChanged: (cb) => {
      const listener = (_event: unknown, maximized: boolean) => cb(maximized);
      ipcRenderer.on('window:maximized-changed', listener);
      return () => {
        ipcRenderer.removeListener('window:maximized-changed', listener);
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
    getTransitions: (issueKey) => ipcRenderer.invoke('jira:getTransitions', issueKey),
    transitionIssue: (issueKey, transitionId) =>
      ipcRenderer.invoke('jira:transitionIssue', issueKey, transitionId),
    createIssue: (input) => ipcRenderer.invoke('jira:createIssue', input),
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
    addWorklog: (issueKey, timeSpentSeconds, comment) =>
      ipcRenderer.invoke('jira:addWorklog', issueKey, timeSpentSeconds, comment),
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
    getObjectTypeAttributes: (objectTypeId, workspaceId) =>
      ipcRenderer.invoke('jira:getObjectTypeAttributes', objectTypeId, workspaceId),
    getAssetObjectFull: (objectId, workspaceId) =>
      ipcRenderer.invoke('jira:getAssetObjectFull', objectId, workspaceId),
    updateAssetAttribute: (input) => ipcRenderer.invoke('jira:updateAssetAttribute', input),
    createAssetObject: (input, workspaceId) =>
      ipcRenderer.invoke('jira:createAssetObject', input, workspaceId),
    updateAssetObject: (objectId, patch, workspaceId) =>
      ipcRenderer.invoke('jira:updateAssetObject', objectId, patch, workspaceId),
  },
};

contextBridge.exposeInMainWorld('jiraDesktop', bridge);
