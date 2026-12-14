import type { DesktopPlatform } from '../shared/types';

export interface ModifierLabels {
  cmdK: string;
  closeTab: string;
  reopenTab: string;
  paste: string;
  bold: string;
  italic: string;
  submit: string;
  autocomplete: string;
  screenshot: string;
  nextTabKeys: string[];
  prevTabKeys: string[];
  modKeyToken: string;
  shiftKeyToken: string;
}

export interface OsLabels {
  credentialStore: string;
  notificationsName: string;
  notificationsToggle: string;
  minimizeToTrayTitle: string;
  minimizeToTrayDesc: string;
  systemProxyDesc: string;
}

export function detectDesktopPlatform(
  bridgePlatform?: string,
  navigatorPlatform?: string,
  userAgent?: string
): DesktopPlatform {
  if (bridgePlatform === 'darwin' || bridgePlatform === 'win32' || bridgePlatform === 'linux') {
    return bridgePlatform;
  }

  const navPlat = (navigatorPlatform ?? '').toLowerCase();
  const ua = (userAgent ?? '').toLowerCase();

  if (/mac|darwin|iphone|ipad|ipod/.test(navPlat) || /macintosh|mac os x/.test(ua)) {
    return 'darwin';
  }
  if (/win/.test(navPlat) || /windows/.test(ua)) {
    return 'win32';
  }
  if (/linux/.test(navPlat) || (/linux/.test(ua) && !/android/.test(ua))) {
    return 'linux';
  }
  return 'web';
}

export function getDesktopPlatform(): DesktopPlatform {
  const bridgePlatform =
    typeof window !== 'undefined' ? window.jiraDesktop?.platform : undefined;
  const navPlatform = typeof navigator !== 'undefined' ? navigator.platform : undefined;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : undefined;
  return detectDesktopPlatform(bridgePlatform, navPlatform, ua);
}

export function isMacPlatform(platform: DesktopPlatform = getDesktopPlatform()): boolean {
  return platform === 'darwin';
}

export function getModifierLabels(
  platform: DesktopPlatform = getDesktopPlatform()
): ModifierLabels {
  if (isMacPlatform(platform)) {
    return {
      cmdK: '⌘K',
      closeTab: '⌘W',
      reopenTab: '⌘⇧T',
      paste: '⌘V',
      bold: '⌘B',
      italic: '⌘I',
      submit: '⌘Enter',
      autocomplete: '⌃Space',
      screenshot: '⌃⌘⇧4',
      nextTabKeys: ['⌘', '⇧', ']'],
      prevTabKeys: ['⌘', '⇧', '['],
      modKeyToken: '⌘',
      shiftKeyToken: '⇧',
    };
  }

  return {
    cmdK: 'Ctrl+K',
    closeTab: 'Ctrl+W',
    reopenTab: 'Ctrl+Shift+T',
    paste: 'Ctrl+V',
    bold: 'Ctrl+B',
    italic: 'Ctrl+I',
    submit: 'Ctrl+Enter',
    autocomplete: 'Ctrl+Space',
    screenshot: 'Win+Shift+S',
    nextTabKeys: ['Ctrl', 'Tab'],
    prevTabKeys: ['Ctrl', 'Shift', 'Tab'],
    modKeyToken: 'Ctrl',
    shiftKeyToken: 'Shift',
  };
}

export function getOsLabels(platform: DesktopPlatform = getDesktopPlatform()): OsLabels {
  if (platform === 'darwin') {
    return {
      credentialStore: 'macOS Keychain (Electron safeStorage)',
      notificationsName: 'macOS Notification Center',
      notificationsToggle: 'Native macOS desktop notifications',
      minimizeToTrayTitle: 'Minimize to menu bar when closing window',
      minimizeToTrayDesc:
        'Keep Live Watch running in the background; quit cleanly from the menu bar icon',
      systemProxyDesc: 'Inherit macOS System Proxy & PAC scripts',
    };
  }

  if (platform === 'win32') {
    return {
      credentialStore: 'Windows DPAPI (Electron safeStorage)',
      notificationsName: 'Windows alerts',
      notificationsToggle: 'Native Windows desktop notifications',
      minimizeToTrayTitle: 'Minimize to system tray when closing window',
      minimizeToTrayDesc:
        'Keep Live Watch running in the background; quit cleanly from the tray icon menu',
      systemProxyDesc: 'Inherit Windows / OS proxy & PAC scripts',
    };
  }

  return {
    credentialStore: 'OS Keyring (Electron safeStorage)',
    notificationsName: 'native desktop alerts',
    notificationsToggle: 'Native desktop notifications',
    minimizeToTrayTitle: 'Minimize to system tray when closing window',
    minimizeToTrayDesc:
      'Keep Live Watch running in the background; quit cleanly from the tray icon menu',
    systemProxyDesc: 'Inherit OS proxy & PAC scripts',
  };
}
