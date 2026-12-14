import { describe, expect, it } from 'vitest';
import {
  detectDesktopPlatform,
  getModifierLabels,
  getOsLabels,
  isMacPlatform,
} from './platform';

describe('platform utilities', () => {
  it('detects platform from Electron bridge first, then navigator/UA', () => {
    expect(detectDesktopPlatform('darwin', 'Win32', 'Windows NT 10.0')).toBe('darwin');
    expect(detectDesktopPlatform('win32', 'MacIntel', 'Macintosh')).toBe('win32');
    expect(detectDesktopPlatform('linux', 'MacIntel', 'Macintosh')).toBe('linux');

    expect(detectDesktopPlatform(undefined, 'MacIntel', '')).toBe('darwin');
    expect(detectDesktopPlatform(undefined, '', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5)')).toBe(
      'darwin'
    );
    expect(detectDesktopPlatform(undefined, 'Win32', '')).toBe('win32');
    expect(detectDesktopPlatform(undefined, '', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe(
      'win32'
    );
    expect(detectDesktopPlatform(undefined, 'Linux x86_64', '')).toBe('linux');
    expect(detectDesktopPlatform(undefined, '', 'Mozilla/5.0 (Linux; Android 14)')).toBe('web');
    expect(detectDesktopPlatform(undefined, '', '')).toBe('web');
  });

  it('identifies macOS correctly', () => {
    expect(isMacPlatform('darwin')).toBe(true);
    expect(isMacPlatform('win32')).toBe(false);
    expect(isMacPlatform('linux')).toBe(false);
    expect(isMacPlatform('web')).toBe(false);
  });

  it('returns macOS modifier glyphs and Windows/Linux Ctrl shortcuts', () => {
    const macMods = getModifierLabels('darwin');
    expect(macMods.cmdK).toBe('⌘K');
    expect(macMods.closeTab).toBe('⌘W');
    expect(macMods.reopenTab).toBe('⌘⇧T');
    expect(macMods.paste).toBe('⌘V');
    expect(macMods.bold).toBe('⌘B');
    expect(macMods.italic).toBe('⌘I');
    expect(macMods.submit).toBe('⌘Enter');
    expect(macMods.autocomplete).toBe('⌃Space');
    expect(macMods.screenshot).toBe('⌃⌘⇧4');
    expect(macMods.nextTabKeys).toEqual(['⌘', '⇧', ']']);
    expect(macMods.prevTabKeys).toEqual(['⌘', '⇧', '[']);
    expect(macMods.modKeyToken).toBe('⌘');
    expect(macMods.shiftKeyToken).toBe('⇧');

    for (const plat of ['win32', 'linux', 'web'] as const) {
      const mods = getModifierLabels(plat);
      expect(mods.cmdK).toBe('Ctrl+K');
      expect(mods.closeTab).toBe('Ctrl+W');
      expect(mods.reopenTab).toBe('Ctrl+Shift+T');
      expect(mods.screenshot).toBe('Win+Shift+S');
      expect(mods.nextTabKeys).toEqual(['Ctrl', 'Tab']);
      expect(mods.prevTabKeys).toEqual(['Ctrl', 'Shift', 'Tab']);
      expect(mods.modKeyToken).toBe('Ctrl');
      expect(mods.shiftKeyToken).toBe('Shift');
    }
  });

  it('returns OS-specific credential store, notification, and tray copy', () => {
    const mac = getOsLabels('darwin');
    expect(mac.credentialStore).toContain('macOS Keychain');
    expect(mac.notificationsName).toContain('macOS Notification Center');
    expect(mac.notificationsToggle).toContain('macOS');
    expect(mac.minimizeToTrayTitle).toContain('menu bar');
    expect(mac.systemProxyDesc).toContain('macOS');

    const win = getOsLabels('win32');
    expect(win.credentialStore).toContain('Windows DPAPI');
    expect(win.notificationsToggle).toContain('Windows');
    expect(win.minimizeToTrayTitle).toContain('system tray');
    expect(win.systemProxyDesc).toContain('Windows');

    const linux = getOsLabels('linux');
    expect(linux.credentialStore).toContain('OS Keyring');
    expect(linux.minimizeToTrayTitle).toContain('system tray');
  });
});
