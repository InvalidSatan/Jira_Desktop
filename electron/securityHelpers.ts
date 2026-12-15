import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { normalizeSiteUrl } from './jiraCloudClient';
import type { JiraAuthType } from '../src/shared/types';

const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;
const EXPLICIT_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
const BARE_HOST_PORT_RE = /^[a-zA-Z0-9.-]+:\d+(?:[/?#]|$)/;
const CHROMIUM_PDF_VIEWER_PREFIX = 'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/';

export function isSafeExternalHttpUrl(rawUrl: unknown): boolean {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || CONTROL_CHAR_RE.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function normalizeDecodedFilePathname(pathname: string): string {
  const decoded = decodeURIComponent(pathname);
  if (process.platform === 'win32' || /^\/[a-z]:\//i.test(decoded)) {
    return decoded.toLowerCase();
  }
  return decoded;
}

export function isAllowedMainNavigationUrl(
  targetUrl: string,
  prodIndexHtmlPath: string,
  devUrl?: string
): boolean {
  if (typeof targetUrl !== 'string') return false;
  const trimmed = targetUrl.trim();
  if (!trimmed || CONTROL_CHAR_RE.test(trimmed)) return false;

  if (devUrl && devUrl.trim().length > 0) {
    try {
      const target = new URL(trimmed);
      const dev = new URL(devUrl.trim());
      return target.origin === dev.origin;
    } catch {
      return false;
    }
  }

  try {
    const target = new URL(trimmed);
    if (target.protocol !== 'file:' || target.host !== '') {
      return false;
    }
    const expected = pathToFileURL(path.resolve(prodIndexHtmlPath));
    return (
      normalizeDecodedFilePathname(target.pathname) ===
      normalizeDecodedFilePathname(expected.pathname)
    );
  } catch {
    return false;
  }
}

export function isAllowedSubframeNavigationUrl(
  targetUrl: string,
  prodIndexHtmlPath: string,
  devUrl?: string
): boolean {
  if (typeof targetUrl !== 'string') return false;
  const trimmed = targetUrl.trim();
  if (!trimmed || CONTROL_CHAR_RE.test(trimmed)) return false;

  if (trimmed === 'about:blank') return true;
  if (isAllowedMainNavigationUrl(trimmed, prodIndexHtmlPath, devUrl)) return true;
  if (trimmed.startsWith(CHROMIUM_PDF_VIEWER_PREFIX)) return true;

  if (devUrl && devUrl.trim().length > 0) {
    try {
      const devOrigin = new URL(devUrl.trim()).origin;
      return trimmed.startsWith(`blob:${devOrigin}/`);
    } catch {
      return false;
    }
  }

  return trimmed.startsWith('blob:null/') || trimmed.startsWith('blob:file://');
}

export function isTrustedIpcSender(
  senderUrl: string | undefined,
  prodIndexHtmlPath: string,
  devUrl?: string
): boolean {
  if (!senderUrl) return false;
  return isAllowedMainNavigationUrl(senderUrl, prodIndexHtmlPath, devUrl);
}

export function validateJiraSiteUrl(
  rawUrl: string,
  authType: JiraAuthType
): { ok: true; normalizedUrl: string } | { ok: false; error: string } {
  if (typeof rawUrl !== 'string') {
    return { ok: false, error: 'Please enter a valid Jira site URL.' };
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || CONTROL_CHAR_RE.test(trimmed)) {
    return { ok: false, error: 'Please enter a valid Jira site URL.' };
  }

  if (
    !BARE_HOST_PORT_RE.test(trimmed) &&
    EXPLICIT_SCHEME_RE.test(trimmed) &&
    !/^https?:\/\//i.test(trimmed)
  ) {
    return { ok: false, error: 'Site URL must use http:// or https://.' };
  }

  const preservePath = authType === 'datacenter-pat';
  const normalizedUrl = normalizeSiteUrl(trimmed, preservePath);

  try {
    const parsed = new URL(normalizedUrl);
    if (!parsed.hostname) {
      return { ok: false, error: 'Please enter a valid Jira site URL.' };
    }
    if (authType !== 'datacenter-pat' && parsed.protocol !== 'https:') {
      return {
        ok: false,
        error: 'Jira Cloud connections require an HTTPS site URL.',
      };
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { ok: false, error: 'Site URL must use http:// or https://.' };
    }
    return { ok: true, normalizedUrl };
  } catch {
    return { ok: false, error: 'Please enter a valid Jira site URL.' };
  }
}

export function canReuseStoredProfileToken(
  targetSiteUrl: string,
  storedProfileSiteUrl: string | undefined,
  authType: JiraAuthType
): boolean {
  if (!storedProfileSiteUrl || !storedProfileSiteUrl.trim()) return false;
  const preservePath = authType === 'datacenter-pat';
  try {
    const target = new URL(normalizeSiteUrl(targetSiteUrl, preservePath));
    const stored = new URL(normalizeSiteUrl(storedProfileSiteUrl, preservePath));
    if (
      (target.protocol !== 'https:' && target.protocol !== 'http:') ||
      (stored.protocol !== 'https:' && stored.protocol !== 'http:')
    ) {
      return false;
    }
    return target.origin === stored.origin;
  } catch {
    return false;
  }
}

export function sanitizeProxyUrl(rawUrl: unknown): string | undefined {
  if (typeof rawUrl !== 'string') return undefined;
  if (CONTROL_CHAR_RE.test(rawUrl)) return undefined;
  const trimmed = rawUrl.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}
