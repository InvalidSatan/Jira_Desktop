import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildBrowserWindowOptions,
  buildMacApplicationMenuSpec,
  computePersistedWindowBounds,
  resolveTrayIconCandidates,
  shouldQuitOnWindowAllClosed,
  type MacMenuSpecItem,
} from '../../electron/platformHelpers';

const ROOT_DIR = path.resolve(__dirname, '../..');
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function readPngDimensions(buf: Buffer): { width: number; height: number } {
  expect(buf.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
  expect(buf.subarray(12, 16).toString('ascii')).toBe('IHDR');
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

function flattenMenuItems(items: MacMenuSpecItem[]): MacMenuSpecItem[] {
  const result: MacMenuSpecItem[] = [];
  for (const item of items) {
    result.push(item);
    if (item.submenu) {
      result.push(...flattenMenuItems(item.submenu));
    }
  }
  return result;
}

describe('Electron macOS platform helpers', () => {
  it('builds hidden titleBarStyle with traffic lights on darwin and frameless on win32', () => {
    const bounds = { x: 100, y: 80, width: 1480, height: 920, isMaximized: false };

    const macOpts = buildBrowserWindowOptions('darwin', bounds, '/app/build/icon.png', '/app/preload.cjs');
    expect(macOpts.titleBarStyle).toBe('hidden');
    expect(macOpts.trafficLightPosition).toEqual({ x: 14, y: 13 });
    expect(macOpts.frame).toBeUndefined();
    expect(macOpts.icon).toBeUndefined();
    expect(macOpts.webPreferences).toEqual({
      preload: '/app/preload.cjs',
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    });

    const winOpts = buildBrowserWindowOptions('win32', bounds, 'C:\\app\\build\\icon.png', 'C:\\app\\preload.cjs');
    expect(winOpts.frame).toBe(false);
    expect(winOpts.icon).toBe('C:\\app\\build\\icon.png');
    expect(winOpts.titleBarStyle).toBeUndefined();
    expect(winOpts.trafficLightPosition).toBeUndefined();
  });

  it('preserves normal bounds when exiting or saving during macOS fullscreen', () => {
    const prev = { x: 120, y: 60, width: 1400, height: 900, isMaximized: false };

    const duringFullscreen = computePersistedWindowBounds(prev, {
      isMaximized: false,
      isMinimized: false,
      isFullScreen: true,
      currentBounds: { x: 0, y: 0, width: 1728, height: 1117 },
    });
    expect(duringFullscreen).toEqual({
      x: 120,
      y: 60,
      width: 1400,
      height: 900,
      isMaximized: false,
    });

    const normal = computePersistedWindowBounds(prev, {
      isMaximized: false,
      isMinimized: false,
      isFullScreen: false,
      currentBounds: { x: 200, y: 100, width: 1500, height: 950 },
    });
    expect(normal).toEqual({
      x: 200,
      y: 100,
      width: 1500,
      height: 950,
      isMaximized: false,
    });
  });

  it('prioritizes template tray icons on darwin and app icon on non-darwin', () => {
    const macCandidates = resolveTrayIconCandidates('darwin', ['/dist', '/app', '']);
    expect(macCandidates.map((c) => [path.basename(c.filePath), c.isTemplate])).toEqual([
      ['trayTemplate.png', true],
      ['trayTemplate.png', true],
      ['icon.png', false],
      ['icon.png', false],
    ]);

    const winCandidates = resolveTrayIconCandidates('win32', ['C:\\dist', '']);
    expect(winCandidates.map((c) => [path.basename(c.filePath), c.isTemplate])).toEqual([
      ['icon.png', false],
    ]);
  });

  it('keeps app alive on darwin when all windows close', () => {
    expect(shouldQuitOnWindowAllClosed('darwin', false, false)).toBe(false);
    expect(shouldQuitOnWindowAllClosed('darwin', true, true)).toBe(false);
    expect(shouldQuitOnWindowAllClosed('win32', false, false)).toBe(true);
    expect(shouldQuitOnWindowAllClosed('win32', true, false)).toBe(false);
    expect(shouldQuitOnWindowAllClosed('win32', true, true)).toBe(true);
  });

  it('defines native macOS application menu with tab/app actions and Edit roles', () => {
    const menu = buildMacApplicationMenuSpec();
    expect(menu.map((m) => m.label)).toEqual([
      'JIRA Desktop',
      'File',
      'Edit',
      'View',
      'Window',
    ]);

    const flat = flattenMenuItems(menu);
    expect(flat.find((i) => i.label === 'Check for Updates…')?.action).toBe(
      'check-for-updates'
    );
    const byAcc = new Map(flat.filter((i) => i.accelerator).map((i) => [i.accelerator, i]));

    expect(byAcc.get('Cmd+W')?.action).toBe('close-tab');
    expect(byAcc.get('Cmd+W')?.createIfMissing).toBe(false);
    expect(byAcc.get('Cmd+Shift+W')?.role).toBe('close');
    expect(byAcc.get('Cmd+K')?.action).toBe('command-palette');
    expect(byAcc.get('Cmd+N')?.action).toBe('new-issue');
    expect(byAcc.get('Cmd+,')?.action).toBe('open-settings');
    expect(byAcc.get('Cmd+/')?.action).toBe('open-shortcuts');
    expect(byAcc.get('Cmd+Shift+R')?.action).toBe('sync-now');
    expect(byAcc.get('Cmd+Shift+T')?.action).toBe('reopen-tab');
    expect(byAcc.get('Cmd+Shift+]')?.action).toBe('next-tab');
    expect(byAcc.get('Cmd+Shift+[')?.action).toBe('prev-tab');

    const editMenu = menu.find((m) => m.label === 'Edit');
    const editRoles = (editMenu?.submenu ?? []).map((i) => i.role).filter(Boolean);
    expect(editRoles).toEqual([
      'undo',
      'redo',
      'cut',
      'copy',
      'paste',
      'pasteAndMatchStyle',
      'delete',
      'selectAll',
    ]);
  });
});

describe('macOS build assets and launcher verification', () => {
  it('validates generated build/icon.icns container and all PNG icon chunks', () => {
    const icnsPath = path.join(ROOT_DIR, 'build', 'icon.icns');
    const buf = fs.readFileSync(icnsPath);

    expect(buf.subarray(0, 4).toString('ascii')).toBe('icns');
    expect(buf.readUInt32BE(4)).toBe(buf.length);

    const expectedSizes: Record<string, number> = {
      icp4: 16,
      icp5: 32,
      icp6: 64,
      ic07: 128,
      ic08: 256,
      ic09: 512,
      ic10: 1024,
    };

    const foundTypes: string[] = [];
    let offset = 8;
    while (offset < buf.length) {
      const type = buf.subarray(offset, offset + 4).toString('ascii');
      const chunkLen = buf.readUInt32BE(offset + 4);
      expect(chunkLen).toBeGreaterThan(8);
      const payload = buf.subarray(offset + 8, offset + chunkLen);
      foundTypes.push(type);
      const dims = readPngDimensions(payload);
      expect(dims.width).toBe(expectedSizes[type]);
      expect(dims.height).toBe(expectedSizes[type]);
      offset += chunkLen;
    }

    expect(offset).toBe(buf.length);
    expect(foundTypes).toEqual(Object.keys(expectedSizes));
  });

  it('validates 512px app PNG and Retina tray template PNGs', () => {
    expect(
      readPngDimensions(fs.readFileSync(path.join(ROOT_DIR, 'build', 'icon.png')))
    ).toEqual({ width: 512, height: 512 });

    expect(
      readPngDimensions(fs.readFileSync(path.join(ROOT_DIR, 'build', 'trayTemplate.png')))
    ).toEqual({ width: 16, height: 16 });

    expect(
      readPngDimensions(fs.readFileSync(path.join(ROOT_DIR, 'build', 'trayTemplate@2x.png')))
    ).toEqual({ width: 32, height: 32 });
  });

  it('validates macOS entitlements plist and LF-only .command launcher', () => {
    const plist = fs.readFileSync(path.join(ROOT_DIR, 'build', 'entitlements.mac.plist'), 'utf8');
    expect(plist).toContain('com.apple.security.cs.allow-jit');
    expect(plist).toContain('com.apple.security.cs.allow-unsigned-executable-memory');
    expect(plist).not.toContain('com.apple.security.cs.allow-dyld-environment-variables');
    expect(plist).toContain('com.apple.security.network.client');

    const launcherBuf = fs.readFileSync(path.join(ROOT_DIR, 'Launch-Jira-Desktop.command'));
    expect(launcherBuf.includes(13)).toBe(false); // Strict LF endings
    const launcher = launcherBuf.toString('utf8');
    expect(launcher.startsWith('#!/usr/bin/env bash\n')).toBe(true);
    expect(launcher).toContain('./node_modules/.bin/electron');

    const workflow = fs.readFileSync(
      path.join(ROOT_DIR, '.github', 'workflows', 'build.yml'),
      'utf8'
    );
    expect(workflow).toMatch(/permissions:\r?\n  contents: read/);
    expect(workflow).toContain('macos-latest');
    expect(workflow).toContain('npm run dist:mac');
    expect(workflow).toContain('lipo -info');
    expect(workflow).toContain('windows-latest');
    expect(workflow).toContain('unset CSC_LINK');
    expect(workflow).toContain(
      'softprops/action-gh-release@3bb12739c298aeb8a4eeaf626c5b8d85266b0e65'
    );

    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8')) as {
      scripts?: Record<string, string>;
    };
    expect(pkg.scripts?.['dist:mac']).toContain('--publish never');
    expect(pkg.scripts?.['dist:win']).toContain('--publish never');
  });
});
