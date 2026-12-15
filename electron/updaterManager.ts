import { net, shell, type Session } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { AppUpdateState } from '../src/shared/types';
import {
  GITHUB_LATEST_RELEASE_API_URL,
  GITHUB_RELEASES_URL,
  isAllowedInstallerFilename,
  isNewerVersion,
  isTrustedGitHubUpdateUrl,
  normalizeReleaseNotes,
  resolveUpdateStrategy,
  selectReleaseAssetForPlatform,
  type GitHubReleaseAsset,
} from '../src/shared/updateUtils';

const MAX_UPDATE_DOWNLOAD_BYTES = 500 * 1024 * 1024;
const MAX_REDIRECT_HOPS = 5;
const PROGRESS_THROTTLE_MS = 150;

interface AutoUpdaterProgressInfo {
  percent?: number;
  transferred?: number;
  total?: number;
}

interface AutoUpdaterInfo {
  version?: string;
  releaseName?: string | null;
  releaseNotes?: unknown;
  releaseDate?: string;
  downloadedFile?: string;
}

interface AutoUpdaterLike {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  on(event: string, listener: (...args: any[]) => void): this;
  checkForUpdates(): Promise<unknown>;
  downloadUpdate(): Promise<unknown>;
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void;
}

export interface UpdaterManagerOptions {
  getAppVersion: () => string;
  isPackaged: boolean;
  resourcesPath: string;
  downloadsDir: string;
  fetchImpl: typeof fetch;
  getSession: () => Session;
  emitState: (state: AppUpdateState) => void;
  beforeQuitAndInstall: () => void;
}

function resolveUniqueDownloadPath(dir: string, filename: string): string {
  const safeName = path.basename(filename.trim());
  const parsed = path.parse(safeName);
  let candidate = path.join(dir, safeName);
  let idx = 1;
  while (fs.existsSync(candidate)) {
    candidate = path.join(dir, `${parsed.name} (${idx})${parsed.ext}`);
    idx++;
  }
  return candidate;
}

export class AppUpdaterManager {
  private readonly options: UpdaterManagerOptions;
  private readonly currentVersion: string;
  private readonly isPortableWindows: boolean;
  private readonly baseMode: AppUpdateState['mode'];
  private state: AppUpdateState;
  private autoUpdater: AutoUpdaterLike | null = null;
  private autoUpdaterInitialized = false;
  private suppressAutoUpdaterError = false;
  private activeCheckPromise: Promise<AppUpdateState> | null = null;
  private activeDownloadPromise: Promise<AppUpdateState> | null = null;

  constructor(options: UpdaterManagerOptions) {
    this.options = options;
    this.currentVersion = (options.getAppVersion() || '0.0.0').replace(/^v/i, '');
    this.isPortableWindows =
      process.platform === 'win32' &&
      Boolean(process.env.PORTABLE_EXECUTABLE_DIR || process.env.PORTABLE_EXECUTABLE_FILE);
    const hasAppUpdateYml =
      Boolean(options.resourcesPath) &&
      fs.existsSync(path.join(options.resourcesPath, 'app-update.yml'));
    this.baseMode = resolveUpdateStrategy({
      isPackaged: options.isPackaged,
      platform: process.platform,
      isPortableWindows: this.isPortableWindows,
      hasAppUpdateYml,
    });
    this.state = {
      phase: 'idle',
      mode: this.baseMode,
      currentVersion: this.currentVersion,
    };
  }

  getState(): AppUpdateState {
    return { ...this.state };
  }

  private setState(patch: Partial<AppUpdateState>): AppUpdateState {
    this.state = {
      ...this.state,
      ...patch,
      currentVersion: this.currentVersion,
    };
    this.options.emitState({ ...this.state });
    return this.getState();
  }

  private ensureAutoUpdater(): AutoUpdaterLike | null {
    if (this.baseMode !== 'auto') return null;
    if (this.autoUpdaterInitialized) return this.autoUpdater;
    this.autoUpdaterInitialized = true;

    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require('electron-updater') as { autoUpdater?: AutoUpdaterLike };
      const updater = mod?.autoUpdater ?? null;
      if (!updater) return null;

      updater.autoDownload = false;
      updater.autoInstallOnAppQuit = true;

      updater.on('checking-for-update', () => {
        this.setState({
          phase: 'checking',
          mode: 'auto',
          error: undefined,
        });
      });

      updater.on('update-available', (info: AutoUpdaterInfo) => {
        const latestVersion = String(info?.version ?? '').replace(/^v/i, '') || undefined;
        this.setState({
          phase: 'available',
          mode: 'auto',
          latestVersion,
          releaseName: info?.releaseName ? String(info.releaseName) : undefined,
          releaseNotes: normalizeReleaseNotes(info?.releaseNotes),
          releaseUrl: latestVersion
            ? `${GITHUB_RELEASES_URL}/tag/v${latestVersion}`
            : GITHUB_RELEASES_URL,
          publishedAt: info?.releaseDate ? String(info.releaseDate) : undefined,
          downloadPercent: undefined,
          bytesTransferred: undefined,
          totalBytes: undefined,
          downloadedFilePath: undefined,
          lastCheckedAt: new Date().toISOString(),
          error: undefined,
        });
      });

      updater.on('update-not-available', (info: AutoUpdaterInfo) => {
        const latestVersion =
          String(info?.version ?? '').replace(/^v/i, '') || this.currentVersion;
        this.setState({
          phase: 'up-to-date',
          mode: 'auto',
          latestVersion,
          releaseName: undefined,
          releaseNotes: undefined,
          releaseUrl: GITHUB_RELEASES_URL,
          assetName: undefined,
          assetUrl: undefined,
          assetSize: undefined,
          downloadPercent: undefined,
          bytesTransferred: undefined,
          totalBytes: undefined,
          downloadedFilePath: undefined,
          lastCheckedAt: new Date().toISOString(),
          error: undefined,
        });
      });

      updater.on('download-progress', (progress: AutoUpdaterProgressInfo) => {
        this.setState({
          phase: 'downloading',
          mode: 'auto',
          downloadPercent: Math.min(100, Math.max(0, Number(progress?.percent ?? 0))),
          bytesTransferred:
            typeof progress?.transferred === 'number' ? progress.transferred : undefined,
          totalBytes: typeof progress?.total === 'number' ? progress.total : undefined,
          error: undefined,
        });
      });

      updater.on('update-downloaded', (info: AutoUpdaterInfo) => {
        const latestVersion =
          String(info?.version ?? '').replace(/^v/i, '') || this.state.latestVersion;
        this.setState({
          phase: 'downloaded',
          mode: 'auto',
          latestVersion,
          releaseName: info?.releaseName ? String(info.releaseName) : this.state.releaseName,
          releaseNotes:
            normalizeReleaseNotes(info?.releaseNotes) ?? this.state.releaseNotes,
          publishedAt: info?.releaseDate
            ? String(info.releaseDate)
            : this.state.publishedAt,
          downloadPercent: 100,
          downloadedFilePath: info?.downloadedFile
            ? String(info.downloadedFile)
            : this.state.downloadedFilePath,
          error: undefined,
        });
      });

      updater.on('error', (err: Error) => {
        if (this.suppressAutoUpdaterError) return;
        this.setState({
          phase: 'error',
          error: err?.message || 'Update check failed.',
        });
      });

      this.autoUpdater = updater;
      return updater;
    } catch {
      this.autoUpdater = null;
      return null;
    }
  }

  async checkForUpdates(): Promise<AppUpdateState> {
    if (this.activeDownloadPromise) {
      return this.getState();
    }
    if (this.activeCheckPromise) {
      return this.activeCheckPromise;
    }

    const run = async (): Promise<AppUpdateState> => {
      const updater = this.ensureAutoUpdater();
      if (updater) {
        this.setState({ phase: 'checking', mode: 'auto', error: undefined });
        this.suppressAutoUpdaterError = true;
        try {
          await updater.checkForUpdates();
          return this.getState();
        } catch {
          // If auto-updater metadata (e.g. latest.yml) is unavailable, fall back to GitHub Releases API
          return await this.checkViaGitHubReleases();
        } finally {
          this.suppressAutoUpdaterError = false;
        }
      }
      return await this.checkViaGitHubReleases();
    };

    this.activeCheckPromise = run().finally(() => {
      this.activeCheckPromise = null;
    });
    return this.activeCheckPromise;
  }

  private async checkViaGitHubReleases(): Promise<AppUpdateState> {
    this.setState({
      phase: 'checking',
      mode: 'github-release',
      error: undefined,
    });

    const checkedAt = new Date().toISOString();

    try {
      const resp = await this.options.fetchImpl(GITHUB_LATEST_RELEASE_API_URL, {
        method: 'GET',
        headers: {
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
        },
      });

      if (resp.status === 404) {
        return this.setState({
          phase: 'error',
          mode: 'github-release',
          releaseUrl: GITHUB_RELEASES_URL,
          lastCheckedAt: checkedAt,
          error: 'No published GitHub releases found yet (or repository is private).',
        });
      }

      if (resp.status === 403 || resp.status === 429) {
        return this.setState({
          phase: 'error',
          mode: 'github-release',
          releaseUrl: GITHUB_RELEASES_URL,
          lastCheckedAt: checkedAt,
          error:
            'GitHub API rate limit reached. Try again later or open Releases in your browser.',
        });
      }

      if (!resp.ok) {
        return this.setState({
          phase: 'error',
          mode: 'github-release',
          releaseUrl: GITHUB_RELEASES_URL,
          lastCheckedAt: checkedAt,
          error: `GitHub release check failed (HTTP ${resp.status}).`,
        });
      }

      const data = (await resp.json()) as {
        tag_name?: unknown;
        name?: unknown;
        body?: unknown;
        html_url?: unknown;
        published_at?: unknown;
        assets?: unknown[];
      };

      const rawTag = typeof data.tag_name === 'string' ? data.tag_name.trim() : '';
      const latestVersion = rawTag.replace(/^v/i, '') || undefined;
      const releaseUrl =
        typeof data.html_url === 'string' && isTrustedGitHubUpdateUrl(data.html_url)
          ? data.html_url
          : GITHUB_RELEASES_URL;
      const releaseName =
        typeof data.name === 'string' && data.name.trim() ? data.name.trim() : undefined;
      const releaseNotes = normalizeReleaseNotes(data.body);
      const publishedAt =
        typeof data.published_at === 'string' ? data.published_at : undefined;

      const assets: GitHubReleaseAsset[] = Array.isArray(data.assets)
        ? data.assets
            .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === 'object'))
            .map((a) => ({
              name: String(a.name ?? ''),
              browser_download_url: String(a.browser_download_url ?? ''),
              size: typeof a.size === 'number' ? a.size : undefined,
            }))
        : [];

      const matchedAsset = selectReleaseAssetForPlatform(
        assets,
        process.platform,
        process.arch,
        this.isPortableWindows
      );

      if (latestVersion && isNewerVersion(latestVersion, this.currentVersion)) {
        return this.setState({
          phase: 'available',
          mode: 'github-release',
          latestVersion,
          releaseName,
          releaseNotes,
          releaseUrl,
          publishedAt,
          assetName: matchedAsset?.name,
          assetUrl: matchedAsset?.browser_download_url,
          assetSize: matchedAsset?.size,
          downloadPercent: undefined,
          bytesTransferred: undefined,
          totalBytes: undefined,
          downloadedFilePath: undefined,
          lastCheckedAt: checkedAt,
          error: undefined,
        });
      }

      return this.setState({
        phase: 'up-to-date',
        mode: 'github-release',
        latestVersion: latestVersion ?? this.currentVersion,
        releaseName,
        releaseNotes,
        releaseUrl,
        publishedAt,
        assetName: undefined,
        assetUrl: undefined,
        assetSize: undefined,
        downloadPercent: undefined,
        bytesTransferred: undefined,
        totalBytes: undefined,
        downloadedFilePath: undefined,
        lastCheckedAt: checkedAt,
        error: undefined,
      });
    } catch (err: any) {
      return this.setState({
        phase: 'error',
        mode: 'github-release',
        releaseUrl: GITHUB_RELEASES_URL,
        lastCheckedAt: checkedAt,
        error: err?.message || 'Unable to reach GitHub Releases.',
      });
    }
  }

  async downloadUpdate(): Promise<AppUpdateState> {
    if (this.activeDownloadPromise) {
      return this.activeDownloadPromise;
    }

    if (this.state.mode === 'auto' && this.autoUpdater) {
      if (this.state.phase !== 'available' && this.state.phase !== 'error') {
        return this.getState();
      }
      this.setState({
        phase: 'downloading',
        downloadPercent: 0,
        bytesTransferred: 0,
        totalBytes: undefined,
        error: undefined,
      });
      this.activeDownloadPromise = (async () => {
        try {
          await this.autoUpdater!.downloadUpdate();
          return this.getState();
        } catch (err: any) {
          return this.setState({
            phase: 'error',
            error: err?.message || 'Failed to download update.',
          });
        } finally {
          this.activeDownloadPromise = null;
        }
      })();
      return this.activeDownloadPromise;
    }

    this.activeDownloadPromise = this.downloadViaGitHubRelease().finally(() => {
      this.activeDownloadPromise = null;
    });
    return this.activeDownloadPromise;
  }

  private async downloadViaGitHubRelease(): Promise<AppUpdateState> {
    const { assetUrl, assetName, assetSize } = this.state;
    if (!assetUrl || !assetName) {
      await this.openReleasePage();
      return this.getState();
    }

    if (!isTrustedGitHubUpdateUrl(assetUrl) || !isAllowedInstallerFilename(assetName)) {
      return this.setState({
        phase: 'error',
        error: 'Blocked untrusted update download URL or unsupported installer file.',
      });
    }

    fs.mkdirSync(this.options.downloadsDir, { recursive: true });
    const destPath = resolveUniqueDownloadPath(this.options.downloadsDir, assetName);
    const partPath = `${destPath}.part`;

    this.setState({
      phase: 'downloading',
      downloadPercent: 0,
      bytesTransferred: 0,
      totalBytes: assetSize,
      downloadedFilePath: undefined,
      error: undefined,
    });

    try {
      const downloadedBytes = await this.streamDownloadWithRedirects(
        assetUrl,
        partPath,
        assetSize,
        0
      );
      fs.renameSync(partPath, destPath);
      return this.setState({
        phase: 'downloaded',
        downloadPercent: 100,
        bytesTransferred: downloadedBytes,
        totalBytes: downloadedBytes,
        downloadedFilePath: destPath,
        error: undefined,
      });
    } catch (err: any) {
      try {
        if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
      } catch {
        // ignore temp cleanup failure
      }
      return this.setState({
        phase: 'error',
        error: err?.message || 'Failed to download installer from GitHub.',
      });
    }
  }

  private streamDownloadWithRedirects(
    targetUrl: string,
    partPath: string,
    expectedSize: number | undefined,
    hop: number
  ): Promise<number> {
    return new Promise<number>((resolve, reject) => {
      if (hop > MAX_REDIRECT_HOPS) {
        reject(new Error('Too many redirects while downloading update.'));
        return;
      }
      if (!isTrustedGitHubUpdateUrl(targetUrl)) {
        reject(new Error('Blocked redirect to untrusted download host.'));
        return;
      }

      const req = net.request({
        url: targetUrl,
        method: 'GET',
        session: this.options.getSession(),
        credentials: 'omit',
        redirect: 'manual',
      });
      req.setHeader('User-Agent', `JIRA-Desktop/${this.currentVersion}`);
      req.setHeader('Accept', 'application/octet-stream');

      let settled = false;
      const fail = (err: Error) => {
        if (settled) return;
        settled = true;
        reject(err);
      };

      req.on('redirect', (_statusCode, _method, redirectUrl) => {
        if (settled) return;
        settled = true;
        req.abort();
        let resolvedNext = '';
        try {
          resolvedNext = new URL(redirectUrl, targetUrl).toString();
        } catch {
          reject(new Error('Invalid redirect URL during update download.'));
          return;
        }
        if (!isTrustedGitHubUpdateUrl(resolvedNext)) {
          reject(new Error('Blocked redirect to untrusted download host.'));
          return;
        }
        this.streamDownloadWithRedirects(resolvedNext, partPath, expectedSize, hop + 1).then(
          resolve,
          reject
        );
      });

      req.on('response', (res) => {
        const status = res.statusCode ?? 0;
        if (status < 200 || status >= 300) {
          req.abort();
          fail(new Error(`Update download failed (HTTP ${status}).`));
          return;
        }

        const headerLenRaw = res.headers['content-length'];
        const headerLenStr = Array.isArray(headerLenRaw) ? headerLenRaw[0] : headerLenRaw;
        const parsedHeaderLen = headerLenStr ? Number(headerLenStr) : NaN;
        const totalBytes =
          Number.isFinite(parsedHeaderLen) && parsedHeaderLen > 0
            ? parsedHeaderLen
            : expectedSize;

        if (totalBytes && totalBytes > MAX_UPDATE_DOWNLOAD_BYTES) {
          req.abort();
          fail(new Error('Update installer exceeds maximum allowed download size.'));
          return;
        }

        const writeStream = fs.createWriteStream(partPath);
        let bytesTransferred = 0;
        let lastEmitMs = 0;

        writeStream.on('error', (err) => {
          req.abort();
          fail(err instanceof Error ? err : new Error(String(err)));
        });

        res.on('data', (chunk: Buffer) => {
          if (settled) return;
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          bytesTransferred += buf.length;
          if (bytesTransferred > MAX_UPDATE_DOWNLOAD_BYTES) {
            writeStream.destroy();
            req.abort();
            fail(new Error('Update installer exceeds maximum allowed download size.'));
            return;
          }

          writeStream.write(buf);

          const now = Date.now();
          if (now - lastEmitMs >= PROGRESS_THROTTLE_MS) {
            lastEmitMs = now;
            const percent =
              totalBytes && totalBytes > 0
                ? Math.min(99, Math.round((bytesTransferred / totalBytes) * 100))
                : undefined;
            this.setState({
              phase: 'downloading',
              downloadPercent: percent,
              bytesTransferred,
              totalBytes,
            });
          }
        });

        res.on('end', () => {
          if (settled) return;
          writeStream.end(() => {
            if (settled) return;
            settled = true;
            resolve(bytesTransferred);
          });
        });

        res.on('aborted', () => {
          writeStream.destroy();
          fail(new Error('Update download was aborted.'));
        });

        res.on('error', (err) => {
          writeStream.destroy();
          req.abort();
          fail(err instanceof Error ? err : new Error(String(err)));
        });
      });

      req.on('error', (err) => {
        fail(err instanceof Error ? err : new Error(String(err)));
      });

      req.end();
    });
  }

  async installUpdate(): Promise<{ ok: boolean; error?: string }> {
    if (this.state.mode === 'auto' && this.autoUpdater) {
      if (this.state.phase !== 'downloaded') {
        return { ok: false, error: 'Update has not finished downloading yet.' };
      }
      this.options.beforeQuitAndInstall();
      this.autoUpdater.quitAndInstall(false, true);
      return { ok: true };
    }

    const filePath = this.state.downloadedFilePath;
    if (filePath && fs.existsSync(filePath)) {
      const errMsg = await shell.openPath(filePath);
      if (errMsg) {
        shell.showItemInFolder(filePath);
        return { ok: false, error: errMsg };
      }
      return { ok: true };
    }

    if (this.state.releaseUrl && isTrustedGitHubUpdateUrl(this.state.releaseUrl)) {
      await shell.openExternal(this.state.releaseUrl);
      return { ok: true };
    }

    return { ok: false, error: 'No downloaded update installer or release URL available.' };
  }

  async openReleasePage(): Promise<void> {
    const target =
      this.state.releaseUrl && isTrustedGitHubUpdateUrl(this.state.releaseUrl)
        ? this.state.releaseUrl
        : GITHUB_RELEASES_URL;
    await shell.openExternal(target);
  }
}
