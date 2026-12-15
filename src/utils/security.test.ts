import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  canReuseStoredProfileToken,
  isAllowedMainNavigationUrl,
  isAllowedSubframeNavigationUrl,
  isSafeExternalHttpUrl,
  isTrustedIpcSender,
  sanitizeProxyUrl,
  validateJiraSiteUrl,
} from '../../electron/securityHelpers';
import { sanitizeCsvCell } from './formatters';

const ROOT_DIR = path.resolve(__dirname, '../..');
const PROD_INDEX_PATH = path.join(ROOT_DIR, 'dist', 'index.html');
const PROD_INDEX_URL = pathToFileURL(PROD_INDEX_PATH).toString();
const DEV_URL = 'http://127.0.0.1:5173';

describe('Electron security helpers', () => {
  it('validates safe external HTTP/HTTPS URLs and blocks dangerous schemes', () => {
    expect(isSafeExternalHttpUrl('https://acme.atlassian.net/browse/DEV-1')).toBe(true);
    expect(isSafeExternalHttpUrl('  http://jira.corp.local/jira  ')).toBe(true);

    expect(isSafeExternalHttpUrl('file:///C:/Windows/System32/calc.exe')).toBe(false);
    expect(isSafeExternalHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeExternalHttpUrl('ms-msdt:/id')).toBe(false);
    expect(isSafeExternalHttpUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeExternalHttpUrl('https://acme.atlassian.net/\nfoo')).toBe(false);
    expect(isSafeExternalHttpUrl('https://acme.atlassian.net/\u0000')).toBe(false);
    expect(isSafeExternalHttpUrl('')).toBe(false);
    expect(isSafeExternalHttpUrl('not-a-url')).toBe(false);
    expect(isSafeExternalHttpUrl(null)).toBe(false);
  });

  it('restricts production main-frame navigation to the exact packaged index.html', () => {
    expect(isAllowedMainNavigationUrl(PROD_INDEX_URL, PROD_INDEX_PATH)).toBe(true);
    expect(isAllowedMainNavigationUrl(`${PROD_INDEX_URL}?tab=1#/my-work`, PROD_INDEX_PATH)).toBe(
      true
    );

    if (process.platform === 'win32') {
      const lowerDriveUrl = PROD_INDEX_URL.replace(/^file:\/\/\/([A-Z]):\//, (_, d: string) => {
        return `file:///${d.toLowerCase()}:/`;
      });
      expect(isAllowedMainNavigationUrl(lowerDriveUrl, PROD_INDEX_PATH)).toBe(true);
    }

    const siblingFileUrl = pathToFileURL(path.join(ROOT_DIR, 'dist', 'evil.html')).toString();
    expect(isAllowedMainNavigationUrl(siblingFileUrl, PROD_INDEX_PATH)).toBe(false);
    expect(isAllowedMainNavigationUrl('file:///etc/passwd', PROD_INDEX_PATH)).toBe(false);
    expect(isAllowedMainNavigationUrl('file://evilhost/share/index.html', PROD_INDEX_PATH)).toBe(
      false
    );
    expect(isAllowedMainNavigationUrl('https://evil.example.com', PROD_INDEX_PATH)).toBe(false);
    expect(isAllowedMainNavigationUrl('about:blank', PROD_INDEX_PATH)).toBe(false);
  });

  it('restricts dev-mode main-frame navigation to exact dev origin', () => {
    expect(isAllowedMainNavigationUrl(`${DEV_URL}/`, PROD_INDEX_PATH, DEV_URL)).toBe(true);
    expect(
      isAllowedMainNavigationUrl(`${DEV_URL}/src/main.tsx?t=123`, PROD_INDEX_PATH, DEV_URL)
    ).toBe(true);

    expect(
      isAllowedMainNavigationUrl('http://127.0.0.1:5173.evil.com/', PROD_INDEX_PATH, DEV_URL)
    ).toBe(false);
    expect(isAllowedMainNavigationUrl('http://127.0.0.1:5174/', PROD_INDEX_PATH, DEV_URL)).toBe(
      false
    );
    expect(isAllowedMainNavigationUrl('http://localhost:5173/', PROD_INDEX_PATH, DEV_URL)).toBe(
      false
    );
    expect(isAllowedMainNavigationUrl(PROD_INDEX_URL, PROD_INDEX_PATH, DEV_URL)).toBe(false);
  });

  it('restricts subframe navigations while preserving PDF blob and viewer previews', () => {
    expect(isAllowedSubframeNavigationUrl('about:blank', PROD_INDEX_PATH)).toBe(true);
    expect(isAllowedSubframeNavigationUrl(PROD_INDEX_URL, PROD_INDEX_PATH)).toBe(true);
    expect(
      isAllowedSubframeNavigationUrl(
        'blob:null/550e8400-e29b-41d4-a716-446655440000',
        PROD_INDEX_PATH
      )
    ).toBe(true);
    expect(
      isAllowedSubframeNavigationUrl(
        'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/index.html',
        PROD_INDEX_PATH
      )
    ).toBe(true);

    expect(isAllowedSubframeNavigationUrl('https://evil.example.com', PROD_INDEX_PATH)).toBe(false);
    expect(isAllowedSubframeNavigationUrl('file:///C:/secret.txt', PROD_INDEX_PATH)).toBe(false);
    expect(
      isAllowedSubframeNavigationUrl('blob:https://evil.example.com/123', PROD_INDEX_PATH)
    ).toBe(false);

    expect(isAllowedSubframeNavigationUrl(`blob:${DEV_URL}/123`, PROD_INDEX_PATH, DEV_URL)).toBe(
      true
    );
    expect(isAllowedSubframeNavigationUrl('blob:null/123', PROD_INDEX_PATH, DEV_URL)).toBe(false);
  });

  it('verifies trusted IPC sender frames', () => {
    expect(isTrustedIpcSender(PROD_INDEX_URL, PROD_INDEX_PATH)).toBe(true);
    expect(isTrustedIpcSender(`${DEV_URL}/`, PROD_INDEX_PATH, DEV_URL)).toBe(true);

    expect(isTrustedIpcSender(undefined, PROD_INDEX_PATH)).toBe(false);
    expect(isTrustedIpcSender('', PROD_INDEX_PATH)).toBe(false);
    expect(isTrustedIpcSender('file:///C:/dropped.html', PROD_INDEX_PATH)).toBe(false);
    expect(isTrustedIpcSender('https://evil.example.com', PROD_INDEX_PATH)).toBe(false);
    expect(
      isTrustedIpcSender('http://127.0.0.1:5173.evil.com/', PROD_INDEX_PATH, DEV_URL)
    ).toBe(false);
  });

  it('validates Jira site URLs by auth type', () => {
    expect(validateJiraSiteUrl('mycompany.atlassian.net', 'cloud-basic')).toEqual({
      ok: true,
      normalizedUrl: 'https://mycompany.atlassian.net',
    });
    expect(validateJiraSiteUrl('https://mycompany.atlassian.net/jira/your-work', 'cloud-basic')).toEqual({
      ok: true,
      normalizedUrl: 'https://mycompany.atlassian.net',
    });
    expect(validateJiraSiteUrl('http://mycompany.atlassian.net', 'cloud-basic').ok).toBe(false);
    expect(validateJiraSiteUrl('javascript:alert(1)', 'cloud-basic').ok).toBe(false);
    expect(validateJiraSiteUrl('file:///etc/passwd', 'cloud-basic').ok).toBe(false);
    expect(validateJiraSiteUrl('ftp://example.com', 'cloud-basic').ok).toBe(false);
    expect(validateJiraSiteUrl('', 'cloud-basic').ok).toBe(false);

    expect(validateJiraSiteUrl('https://jira.corp.local/jira/', 'datacenter-pat')).toEqual({
      ok: true,
      normalizedUrl: 'https://jira.corp.local/jira',
    });
    expect(validateJiraSiteUrl('http://jira.corp.local:8080/jira', 'datacenter-pat')).toEqual({
      ok: true,
      normalizedUrl: 'http://jira.corp.local:8080/jira',
    });
    expect(validateJiraSiteUrl('jira.corp.local:8080/jira', 'datacenter-pat')).toEqual({
      ok: true,
      normalizedUrl: 'https://jira.corp.local:8080/jira',
    });
    expect(validateJiraSiteUrl('javascript:alert(1)', 'datacenter-pat').ok).toBe(false);
    expect(validateJiraSiteUrl('file:///tmp/x', 'datacenter-pat').ok).toBe(false);
  });

  it('prevents stored profile token reuse across different origins or protocol downgrades', () => {
    expect(
      canReuseStoredProfileToken(
        'https://acme.atlassian.net/jira',
        'https://acme.atlassian.net',
        'cloud-basic'
      )
    ).toBe(true);
    expect(
      canReuseStoredProfileToken(
        'https://jira.corp.local/jira2',
        'https://jira.corp.local/jira',
        'datacenter-pat'
      )
    ).toBe(true);

    expect(
      canReuseStoredProfileToken(
        'https://evil.example.com',
        'https://acme.atlassian.net',
        'cloud-basic'
      )
    ).toBe(false);
    expect(
      canReuseStoredProfileToken(
        'https://jira.corp.local:8443/jira',
        'https://jira.corp.local/jira',
        'datacenter-pat'
      )
    ).toBe(false);
    expect(
      canReuseStoredProfileToken(
        'http://jira.corp.local/jira',
        'https://jira.corp.local/jira',
        'datacenter-pat'
      )
    ).toBe(false);
    expect(canReuseStoredProfileToken('https://acme.atlassian.net', undefined, 'cloud-basic')).toBe(
      false
    );
  });

  it('sanitizes proxy URLs against control characters and empty values', () => {
    expect(sanitizeProxyUrl('  http://proxy.corp.local:8080  ')).toBe(
      'http://proxy.corp.local:8080'
    );
    expect(sanitizeProxyUrl('')).toBeUndefined();
    expect(sanitizeProxyUrl('   ')).toBeUndefined();
    expect(sanitizeProxyUrl('http://proxy.corp.local:8080\r\n')).toBeUndefined();
    expect(sanitizeProxyUrl('http://proxy.corp.local:8080\u0000')).toBeUndefined();
    expect(sanitizeProxyUrl(undefined)).toBeUndefined();
  });
});

describe('CSV formula sanitization and strict production CSP', () => {
  it('neutralizes spreadsheet formula prefixes in CSV cells', () => {
    expect(sanitizeCsvCell('=1+1')).toBe("'=1+1");
    expect(sanitizeCsvCell("+cmd|'/C calc'!A0")).toBe("'+cmd|'/C calc'!A0");
    expect(sanitizeCsvCell('-1+1')).toBe("'-1+1");
    expect(sanitizeCsvCell('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)");
    expect(sanitizeCsvCell('\t=1')).toBe("'\t=1");
    expect(sanitizeCsvCell('\r=1')).toBe('"\'\r=1"');
    expect(sanitizeCsvCell(' =1')).toBe("' =1");
    expect(sanitizeCsvCell('=HYPERLINK("https://evil.com","click")')).toBe(
      '"\'=HYPERLINK(""https://evil.com"",""click"")"'
    );

    expect(sanitizeCsvCell('PLAT-101')).toBe('PLAT-101');
    expect(sanitizeCsvCell(-42)).toBe('-42');
    expect(sanitizeCsvCell(null)).toBe('');
    expect(sanitizeCsvCell(undefined)).toBe('');
    expect(sanitizeCsvCell('a, "b"')).toBe('"a, ""b"""');
  });

  it('ships strict production CSP in index.html without unsafe-inline scripts or dev origins', () => {
    const html = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
    const cspMatch = html.match(
      /<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i
    );
    expect(cspMatch).not.toBeNull();
    const csp = cspMatch![1];

    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(csp).not.toContain('127.0.0.1:5173');
    expect(csp).toContain("object-src 'none'");
  });
});
