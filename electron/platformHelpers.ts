import path from 'node:path';
import type { MenuAction, WindowBoundsState } from '../src/shared/types';

export interface BrowserWindowOptionsConfig {
  x?: number;
  y?: number;
  width: number;
  height: number;
  minWidth: number;
  minHeight: number;
  backgroundColor: string;
  show: boolean;
  frame?: boolean;
  icon?: string;
  titleBarStyle?: 'default' | 'hidden' | 'hiddenInset' | 'customButtonsOnHover';
  trafficLightPosition?: { x: number; y: number };
  webPreferences: {
    preload: string;
    contextIsolation: boolean;
    nodeIntegration: boolean;
    sandbox: boolean;
  };
}

export interface WindowBoundsSnapshotInput {
  isMaximized: boolean;
  isMinimized: boolean;
  isFullScreen: boolean;
  currentBounds: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
}

export interface TrayIconCandidate {
  filePath: string;
  isTemplate: boolean;
}

export type MacMenuRole =
  | 'about'
  | 'services'
  | 'hide'
  | 'hideOthers'
  | 'unhide'
  | 'quit'
  | 'close'
  | 'undo'
  | 'redo'
  | 'cut'
  | 'copy'
  | 'paste'
  | 'pasteAndMatchStyle'
  | 'delete'
  | 'selectAll'
  | 'reload'
  | 'forceReload'
  | 'toggleDevTools'
  | 'resetZoom'
  | 'zoomIn'
  | 'zoomOut'
  | 'togglefullscreen'
  | 'minimize'
  | 'zoom'
  | 'front';

export interface MacMenuSpecItem {
  label?: string;
  type?: 'normal' | 'separator';
  role?: MacMenuRole;
  accelerator?: string;
  action?: MenuAction;
  createIfMissing?: boolean;
  submenu?: MacMenuSpecItem[];
}

export function buildBrowserWindowOptions(
  platform: NodeJS.Platform,
  initialBounds: WindowBoundsState,
  iconPath: string | undefined,
  preloadPath: string
): BrowserWindowOptionsConfig {
  const base: BrowserWindowOptionsConfig = {
    x: initialBounds.x,
    y: initialBounds.y,
    width: initialBounds.width,
    height: initialBounds.height,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#0B0D12',
    show: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  };

  if (platform === 'darwin') {
    return {
      ...base,
      titleBarStyle: 'hidden',
      trafficLightPosition: { x: 14, y: 13 },
    };
  }

  return {
    ...base,
    frame: false,
    icon: iconPath,
  };
}

export function computePersistedWindowBounds(
  prevBounds: WindowBoundsState | undefined,
  state: WindowBoundsSnapshotInput
): WindowBoundsState {
  const currentNormalBounds =
    !state.isMaximized && !state.isMinimized && !state.isFullScreen
      ? state.currentBounds
      : null;

  return {
    x: currentNormalBounds?.x ?? prevBounds?.x,
    y: currentNormalBounds?.y ?? prevBounds?.y,
    width: currentNormalBounds?.width ?? prevBounds?.width ?? 1480,
    height: currentNormalBounds?.height ?? prevBounds?.height ?? 920,
    isMaximized: state.isFullScreen
      ? Boolean(prevBounds?.isMaximized)
      : state.isMaximized,
  };
}

export function resolveTrayIconCandidates(
  platform: NodeJS.Platform,
  baseDirs: string[]
): TrayIconCandidate[] {
  const dirs = baseDirs.filter((d) => typeof d === 'string' && d.trim().length > 0);
  if (platform === 'darwin') {
    const templates: TrayIconCandidate[] = dirs.map((dir) => ({
      filePath: path.join(dir, 'build', 'trayTemplate.png'),
      isTemplate: true,
    }));
    const fallbacks: TrayIconCandidate[] = dirs.map((dir) => ({
      filePath: path.join(dir, 'build', 'icon.png'),
      isTemplate: false,
    }));
    return [...templates, ...fallbacks];
  }

  return dirs.map((dir) => ({
    filePath: path.join(dir, 'build', 'icon.png'),
    isTemplate: false,
  }));
}

export function shouldQuitOnWindowAllClosed(
  platform: NodeJS.Platform,
  minimizeToTray: boolean,
  isQuitting: boolean
): boolean {
  if (minimizeToTray && !isQuitting) {
    return false;
  }
  return platform !== 'darwin';
}

export function buildMacApplicationMenuSpec(): MacMenuSpecItem[] {
  return [
    {
      label: 'JIRA Desktop',
      submenu: [
        { role: 'about' },
        { label: 'Check for Updates…', action: 'check-for-updates' },
        { type: 'separator' },
        { label: 'Settings…', accelerator: 'Cmd+,', action: 'open-settings' },
        { label: 'Keyboard Shortcuts', accelerator: 'Cmd+/', action: 'open-shortcuts' },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: 'File',
      submenu: [
        { label: 'New Issue', accelerator: 'Cmd+N', action: 'new-issue' },
        { label: 'Command Palette…', accelerator: 'Cmd+K', action: 'command-palette' },
        { label: 'Sync Workspace', accelerator: 'Cmd+Shift+R', action: 'sync-now' },
        { type: 'separator' },
        {
          label: 'Close Tab',
          accelerator: 'Cmd+W',
          action: 'close-tab',
          createIfMissing: false,
        },
        { label: 'Close Window', accelerator: 'Cmd+Shift+W', role: 'close' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'pasteAndMatchStyle' },
        { role: 'delete' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        { type: 'separator' },
        { label: 'Next Tab', accelerator: 'Cmd+Shift+]', action: 'next-tab' },
        { label: 'Previous Tab', accelerator: 'Cmd+Shift+[', action: 'prev-tab' },
        { label: 'Reopen Closed Tab', accelerator: 'Cmd+Shift+T', action: 'reopen-tab' },
        { type: 'separator' },
        { role: 'front' },
      ],
    },
  ];
}
