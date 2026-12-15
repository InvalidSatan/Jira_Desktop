import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  compareSemver,
  isAllowedInstallerFilename,
  isNewerVersion,
  isTrustedGitHubUpdateUrl,
  normalizeReleaseNotes,
  parseSemver,
  resolveUpdateStrategy,
  selectReleaseAssetForPlatform,
  type GitHubReleaseAsset,
} from '../shared/updateUtils';

const ROOT_DIR = path.resolve(__dirname, '../..');

describe('updateUtils semver helpers', () => {
  it('parses and compares semantic versions including v prefixes and prereleases', () => {
    expect(parseSemver('v1.0.3')).toEqual({
      major: 1,
      minor: 0,
      patch: 3,
      prerelease: [],
    });
    expect(parseSemver('1.10.2-beta.1+build.42')).toEqual({
      major: 1,
      minor: 10,
      patch: 2,
      prerelease: ['beta', '1'],
    });
    expect(parseSemver('not-a-version')).toBeNull();

    expect(isNewerVersion('v1.0.4', '1.0.3')).toBe(true);
    expect(isNewerVersion('1.10.0', '1.9.0')).toBe(true);
    expect(isNewerVersion('1.0.3', 'v1.0.3')).toBe(false);
    expect(isNewerVersion('1.0.2', '1.0.3')).toBe(false);
    expect(isNewerVersion('1.0.4+build.1', '1.0.4')).toBe(false);

    expect(compareSemver('1.0.4-beta.1', '1.0.4')).toBeLessThan(0);
    expect(isNewerVersion('1.0.4', '1.0.4-beta.1')).toBe(true);
    expect(compareSemver('1.0.4-alpha.10', '1.0.4-alpha.2')).toBeGreaterThan(0);

    expect(isNewerVersion('invalid', '1.0.3')).toBe(false);
    expect(isNewerVersion('1.0.4', 'invalid')).toBe(false);
  });
});

describe('updateUtils URL and filename security checks', () => {
  it('allows only trusted HTTPS GitHub update URLs', () => {
    expect(
      isTrustedGitHubUpdateUrl('https://api.github.com/repos/InvalidSatan/Jira_Desktop/releases/latest')
    ).toBe(true);
    expect(
      isTrustedGitHubUpdateUrl(
        'https://github.com/InvalidSatan/Jira_Desktop/releases/download/v1.0.4/JIRA-Desktop-Setup-1.0.4.exe'
      )
    ).toBe(true);
    expect(isTrustedGitHubUpdateUrl('https://objects.githubusercontent.com/github-production-release-asset/1')).toBe(
      true
    );
    expect(isTrustedGitHubUpdateUrl('https://release-assets.githubusercontent.com/asset.exe')).toBe(true);
    expect(isTrustedGitHubUpdateUrl('https://github-releases.githubusercontent.com/asset.dmg')).toBe(true);

    expect(isTrustedGitHubUpdateUrl('http://github.com/InvalidSatan/Jira_Desktop/releases')).toBe(false);
    expect(isTrustedGitHubUpdateUrl('https://evil.example.com/setup.exe')).toBe(false);
    expect(isTrustedGitHubUpdateUrl('https://github.com.evil.com/setup.exe')).toBe(false);
    expect(isTrustedGitHubUpdateUrl('file:///C:/Windows/System32/calc.exe')).toBe(false);
    expect(isTrustedGitHubUpdateUrl('javascript:alert(1)')).toBe(false);
    expect(isTrustedGitHubUpdateUrl('https://github.com/\nfoo')).toBe(false);
    expect(isTrustedGitHubUpdateUrl(null)).toBe(false);
  });

  it('validates safe installer filenames and rejects traversal or scripts', () => {
    expect(isAllowedInstallerFilename('JIRA-Desktop-Setup-1.0.4.exe')).toBe(true);
    expect(isAllowedInstallerFilename('JIRA-Desktop-1.0.4-mac-arm64.dmg')).toBe(true);
    expect(isAllowedInstallerFilename('JIRA-Desktop-1.0.4-mac-x64.zip')).toBe(true);

    expect(isAllowedInstallerFilename('../evil.exe')).toBe(false);
    expect(isAllowedInstallerFilename('sub/dir.exe')).toBe(false);
    expect(isAllowedInstallerFilename('sub\\dir.exe')).toBe(false);
    expect(isAllowedInstallerFilename('payload.bat')).toBe(false);
    expect(isAllowedInstallerFilename('install.sh')).toBe(false);
    expect(isAllowedInstallerFilename('latest.yml')).toBe(false);
    expect(isAllowedInstallerFilename('')).toBe(false);
  });
});

describe('selectReleaseAssetForPlatform', () => {
  const sampleAssets: GitHubReleaseAsset[] = [
    {
      name: 'latest.yml',
      browser_download_url: 'https://github.com/InvalidSatan/Jira_Desktop/releases/download/v1.0.4/latest.yml',
    },
    {
      name: 'JIRA-Desktop-Setup-1.0.4.exe.blockmap',
      browser_download_url:
        'https://github.com/InvalidSatan/Jira_Desktop/releases/download/v1.0.4/JIRA-Desktop-Setup-1.0.4.exe.blockmap',
    },
    {
      name: 'JIRA-Desktop-Portable-1.0.4.exe',
      browser_download_url:
        'https://github.com/InvalidSatan/Jira_Desktop/releases/download/v1.0.4/JIRA-Desktop-Portable-1.0.4.exe',
      size: 92_000_000,
    },
    {
      name: 'JIRA-Desktop-Setup-1.0.4.exe',
      browser_download_url:
        'https://github.com/InvalidSatan/Jira_Desktop/releases/download/v1.0.4/JIRA-Desktop-Setup-1.0.4.exe',
      size: 95_000_000,
    },
    {
      name: 'JIRA-Desktop-1.0.4-mac-arm64.dmg',
      browser_download_url:
        'https://github.com/InvalidSatan/Jira_Desktop/releases/download/v1.0.4/JIRA-Desktop-1.0.4-mac-arm64.dmg',
    },
    {
      name: 'JIRA-Desktop-1.0.4-mac-x64.dmg',
      browser_download_url:
        'https://github.com/InvalidSatan/Jira_Desktop/releases/download/v1.0.4/JIRA-Desktop-1.0.4-mac-x64.dmg',
    },
    {
      name: 'JIRA-Desktop-1.0.4-mac-arm64.zip',
      browser_download_url:
        'https://github.com/InvalidSatan/Jira_Desktop/releases/download/v1.0.4/JIRA-Desktop-1.0.4-mac-arm64.zip',
    },
  ];

  it('picks NSIS Setup vs Portable on win32 and ignores metadata/blockmap files', () => {
    expect(selectReleaseAssetForPlatform(sampleAssets, 'win32', 'x64', false)?.name).toBe(
      'JIRA-Desktop-Setup-1.0.4.exe'
    );
    expect(selectReleaseAssetForPlatform(sampleAssets, 'win32', 'x64', true)?.name).toBe(
      'JIRA-Desktop-Portable-1.0.4.exe'
    );
  });

  it('picks matching architecture .dmg first and falls back to .zip on darwin', () => {
    expect(selectReleaseAssetForPlatform(sampleAssets, 'darwin', 'arm64', false)?.name).toBe(
      'JIRA-Desktop-1.0.4-mac-arm64.dmg'
    );
    expect(selectReleaseAssetForPlatform(sampleAssets, 'darwin', 'x64', false)?.name).toBe(
      'JIRA-Desktop-1.0.4-mac-x64.dmg'
    );

    const zipOnly = sampleAssets.filter((a) => !a.name.endsWith('.dmg'));
    expect(selectReleaseAssetForPlatform(zipOnly, 'darwin', 'arm64', false)?.name).toBe(
      'JIRA-Desktop-1.0.4-mac-arm64.zip'
    );
  });

  it('skips assets hosted on untrusted origins', () => {
    const spoofed: GitHubReleaseAsset[] = [
      {
        name: 'JIRA-Desktop-Setup-1.0.4.exe',
        browser_download_url: 'https://evil.example.com/JIRA-Desktop-Setup-1.0.4.exe',
      },
    ];
    expect(selectReleaseAssetForPlatform(spoofed, 'win32', 'x64', false)).toBeNull();
  });
});

describe('resolveUpdateStrategy and normalizeReleaseNotes', () => {
  it('enables auto-updater only for packaged non-portable Windows with app-update.yml', () => {
    expect(
      resolveUpdateStrategy({
        isPackaged: true,
        platform: 'win32',
        isPortableWindows: false,
        hasAppUpdateYml: true,
      })
    ).toBe('auto');

    expect(
      resolveUpdateStrategy({
        isPackaged: true,
        platform: 'win32',
        isPortableWindows: true,
        hasAppUpdateYml: true,
      })
    ).toBe('github-release');

    expect(
      resolveUpdateStrategy({
        isPackaged: true,
        platform: 'darwin',
        isPortableWindows: false,
        hasAppUpdateYml: true,
      })
    ).toBe('github-release');

    expect(
      resolveUpdateStrategy({
        isPackaged: false,
        platform: 'win32',
        isPortableWindows: false,
        hasAppUpdateYml: true,
      })
    ).toBe('github-release');

    expect(
      resolveUpdateStrategy({
        isPackaged: true,
        platform: 'win32',
        isPortableWindows: false,
        hasAppUpdateYml: false,
      })
    ).toBe('github-release');
  });

  it('normalizes markdown, HTML, and ReleaseNoteInfo[] release notes', () => {
    expect(normalizeReleaseNotes('## Highlights\n- Queue filters')).toBe(
      '## Highlights\n- Queue filters'
    );
    expect(
      normalizeReleaseNotes('<p>Fixed <b>login</b> issue.</p><ul><li>Item 1</li><li>Item 2</li></ul>')
    ).toBe('Fixed login issue.\n- Item 1\n- Item 2');
    expect(
      normalizeReleaseNotes([
        { version: '1.0.4', note: '<p>Added GitHub updates</p>' },
        { version: '1.0.3', note: 'Added queue filtering' },
      ])
    ).toBe('v1.0.4:\nAdded GitHub updates\n\nv1.0.3:\nAdded queue filtering');
    expect(normalizeReleaseNotes('   ')).toBeUndefined();
  });
});

describe('GitHub publish & CI updater metadata configuration', () => {
  it('configures space-free artifact names, GitHub publish target, and CI blockmap/yml uploads', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
      build?: {
        publish?: Array<{ provider?: string; owner?: string; repo?: string }>;
        mac?: { artifactName?: string };
        nsis?: { artifactName?: string };
        portable?: { artifactName?: string };
      };
    };

    expect(pkg.dependencies?.['electron-updater']).toBeTruthy();
    expect(pkg.build?.publish?.[0]).toMatchObject({
      provider: 'github',
      owner: 'InvalidSatan',
      repo: 'Jira_Desktop',
    });
    expect(pkg.build?.mac?.artifactName).not.toContain(' ');
    expect(pkg.build?.nsis?.artifactName).not.toContain(' ');
    expect(pkg.build?.portable?.artifactName).not.toContain(' ');

    const workflow = fs.readFileSync(
      path.join(ROOT_DIR, '.github', 'workflows', 'build.yml'),
      'utf8'
    );
    expect(workflow).toContain('release/latest.yml');
    expect(workflow).toContain('release/latest-mac.yml');
    expect(workflow).toContain('release/*.blockmap');
    expect(workflow).toContain('release/*.exe.blockmap');
  });
});
