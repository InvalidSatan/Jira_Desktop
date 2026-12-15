import type { UpdateInstallMode } from './types';

export const GITHUB_REPO_OWNER = 'InvalidSatan';
export const GITHUB_REPO_NAME = 'Jira_Desktop';
export const GITHUB_RELEASES_URL = `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases`;
export const GITHUB_LATEST_RELEASE_API_URL = `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/latest`;

export interface GitHubReleaseAsset {
  name: string;
  browser_download_url: string;
  size?: number;
}

export interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;

const TRUSTED_GITHUB_HOSTS = new Set([
  'api.github.com',
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'github-releases.githubusercontent.com',
]);

export function parseSemver(raw: string): ParsedSemver | null {
  if (typeof raw !== 'string') return null;
  const withoutBuild = raw.trim().split('+')[0]?.trim() ?? '';
  const match = /^[vV]?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(withoutBuild);
  if (!match) return null;

  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (!Number.isSafeInteger(major) || !Number.isSafeInteger(minor) || !Number.isSafeInteger(patch)) {
    return null;
  }

  const prerelease = match[4] ? match[4].split('.').filter(Boolean) : [];
  return { major, minor, patch, prerelease };
}

export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa && !pb) return 0;
  if (!pa) return -1;
  if (!pb) return 1;

  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;

  const aPre = pa.prerelease;
  const bPre = pb.prerelease;
  if (aPre.length === 0 && bPre.length === 0) return 0;
  if (aPre.length === 0) return 1;
  if (bPre.length === 0) return -1;

  const len = Math.max(aPre.length, bPre.length);
  for (let i = 0; i < len; i++) {
    const idA = aPre[i];
    const idB = bPre[i];
    if (idA === undefined) return -1;
    if (idB === undefined) return 1;

    const numA = /^\d+$/.test(idA);
    const numB = /^\d+$/.test(idB);
    if (numA && numB) {
      const nA = Number(idA);
      const nB = Number(idB);
      if (nA !== nB) return nA > nB ? 1 : -1;
    } else if (numA !== numB) {
      return numA ? -1 : 1;
    } else if (idA !== idB) {
      return idA > idB ? 1 : -1;
    }
  }
  return 0;
}

export function isNewerVersion(candidate: string, current: string): boolean {
  if (!parseSemver(candidate) || !parseSemver(current)) return false;
  return compareSemver(candidate, current) > 0;
}

export function isTrustedGitHubUpdateUrl(rawUrl: unknown): boolean {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || CONTROL_CHAR_RE.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === 'https:' &&
      TRUSTED_GITHUB_HOSTS.has(parsed.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}

export function isAllowedInstallerFilename(filename: string): boolean {
  if (typeof filename !== 'string') return false;
  const trimmed = filename.trim();
  if (!trimmed || CONTROL_CHAR_RE.test(trimmed)) return false;
  if (trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('..')) {
    return false;
  }
  return /\.(?:exe|dmg|zip)$/i.test(trimmed);
}

function matchesMacArch(nameLower: string, arch: string): boolean {
  if (arch === 'arm64') {
    return nameLower.includes('arm64') || nameLower.includes('aarch64');
  }
  return (
    nameLower.includes('x64') ||
    nameLower.includes('x86_64') ||
    nameLower.includes('amd64')
  );
}

function isMacOtherArch(nameLower: string, arch: string): boolean {
  if (arch === 'arm64') {
    return (
      nameLower.includes('x64') ||
      nameLower.includes('x86_64') ||
      nameLower.includes('amd64')
    );
  }
  return nameLower.includes('arm64') || nameLower.includes('aarch64');
}

export function selectReleaseAssetForPlatform(
  assets: GitHubReleaseAsset[],
  platform: string,
  arch: string,
  isPortableWindows: boolean
): GitHubReleaseAsset | null {
  const valid = assets.filter(
    (a) =>
      a &&
      typeof a.name === 'string' &&
      typeof a.browser_download_url === 'string' &&
      !/\.(?:blockmap|ya?ml)$/i.test(a.name.trim()) &&
      isTrustedGitHubUpdateUrl(a.browser_download_url)
  );

  if (valid.length === 0) return null;

  if (platform === 'win32') {
    const exes = valid.filter((a) => a.name.toLowerCase().endsWith('.exe'));
    if (exes.length === 0) return null;
    if (isPortableWindows) {
      return (
        exes.find((a) => a.name.toLowerCase().includes('portable')) ??
        exes.find((a) => !a.name.toLowerCase().includes('setup')) ??
        exes[0]
      );
    }
    return (
      exes.find((a) => a.name.toLowerCase().includes('setup')) ??
      exes.find((a) => !a.name.toLowerCase().includes('portable')) ??
      exes[0]
    );
  }

  if (platform === 'darwin') {
    const dmgs = valid.filter((a) => a.name.toLowerCase().endsWith('.dmg'));
    const zips = valid.filter((a) => a.name.toLowerCase().endsWith('.zip'));
    return (
      dmgs.find((a) => matchesMacArch(a.name.toLowerCase(), arch)) ??
      zips.find((a) => matchesMacArch(a.name.toLowerCase(), arch)) ??
      dmgs.find((a) => !isMacOtherArch(a.name.toLowerCase(), arch)) ??
      dmgs[0] ??
      zips.find((a) => !isMacOtherArch(a.name.toLowerCase(), arch)) ??
      zips[0] ??
      null
    );
  }

  if (platform === 'linux') {
    return (
      valid.find((a) => a.name.toLowerCase().endsWith('.appimage')) ??
      valid.find((a) => a.name.toLowerCase().endsWith('.deb')) ??
      valid.find((a) => a.name.toLowerCase().endsWith('.rpm')) ??
      null
    );
  }

  return null;
}

export function resolveUpdateStrategy(env: {
  isPackaged: boolean;
  platform: string;
  isPortableWindows: boolean;
  hasAppUpdateYml: boolean;
}): UpdateInstallMode {
  if (
    env.isPackaged &&
    env.platform === 'win32' &&
    !env.isPortableWindows &&
    env.hasAppUpdateYml
  ) {
    return 'auto';
  }
  return 'github-release';
}

function cleanHtmlNotes(text: string): string {
  return text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function normalizeReleaseNotes(raw: unknown): string | undefined {
  if (typeof raw === 'string') {
    const cleaned = cleanHtmlNotes(raw);
    return cleaned.length > 0 ? cleaned : undefined;
  }
  if (Array.isArray(raw)) {
    const sections = raw
      .map((item) => {
        if (!item || typeof item !== 'object') return '';
        const entry = item as { version?: unknown; note?: unknown };
        const note = typeof entry.note === 'string' ? cleanHtmlNotes(entry.note) : '';
        if (!note) return '';
        const ver = typeof entry.version === 'string' ? entry.version.trim() : '';
        return ver ? `v${ver.replace(/^v/i, '')}:\n${note}` : note;
      })
      .filter(Boolean);
    const joined = sections.join('\n\n').trim();
    return joined.length > 0 ? joined : undefined;
  }
  return undefined;
}
