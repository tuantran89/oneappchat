import { app } from 'electron';
import { createHash } from 'crypto';
import { spawn } from 'child_process';
import { promises as fs } from 'fs';
import path from 'path';
import os from 'os';

const RELEASE_URL = 'https://api.github.com/repos/tuantran89/oneappchat/releases/latest';
type Asset = { name: string; browser_download_url: string };
type Release = { tag_name: string; draft: boolean; prerelease: boolean; assets: Asset[] };

function versionParts(value: string): number[] {
  const match = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(value);
  if (!match) throw new Error('Invalid stable release version.');
  return match.slice(1).map(Number);
}

function newer(version: string, current: string): boolean {
  const a = versionParts(version);
  const b = versionParts(current);
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

async function get(url: string): Promise<Response> {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || !['api.github.com', 'github.com'].includes(parsed.hostname)) {
    throw new Error('Invalid release download URL.');
  }
  const response = await fetch(url, { headers: { 'User-Agent': 'OneChatApp-Updater' }, signal: AbortSignal.timeout(120000) });
  if (!response.ok) throw Object.assign(new Error('Release request failed.'), { statusCode: response.status });
  return response;
}

/** Uses the original portable executable, not the temporary extraction directory. */
export class PortableUpdater {
  private asset: Asset | null = null;

  private checksum: Asset | null = null;

  private staged: string | null = null;

  private stagedHash: string | null = null;

  constructor(private readonly executable: string, private readonly currentVersion: string) {}

  async check(): Promise<string | null> {
    this.asset = null;
    this.checksum = null;
    if (this.staged) await fs.rm(path.dirname(this.staged), { recursive: true, force: true });
    this.staged = null;
    this.stagedHash = null;
    const release = await (await get(RELEASE_URL)).json() as Release;
    if (release.draft || release.prerelease || !Array.isArray(release.assets)) throw new Error('Invalid stable release.');
    const version = release.tag_name.replace(/^v/, '');
    if (!newer(version, this.currentVersion)) return null;
    const name = `OneChatApp-Portable-${version}-x64.exe`;
    const assets = release.assets.filter((item) => item.name === name);
    const checksums = release.assets.filter((item) => item.name === 'SHA256SUMS.txt');
    if (assets.length !== 1 || checksums.length !== 1) throw new Error('Portable update or checksum is missing from this release.');
    [this.asset] = assets;
    [this.checksum] = checksums;
    return version;
  }

  async download(onProgress: (percent: number) => void = () => undefined): Promise<void> {
    if (!this.asset || !this.checksum) throw new Error('Check for an update first.');
    const checksumText = await (await get(this.checksum.browser_download_url)).text();
    const matches = checksumText.split(/\r?\n/).map((line) => /^([a-fA-F0-9]{64})\s+\*?(.+)$/.exec(line)).filter((line) => line?.[2] === this.asset?.name);
    if (matches.length !== 1 || !matches[0]) throw new Error('Invalid portable update checksum.');
    const match = matches[0];
    const response = await get(this.asset.browser_download_url);
    if (!response.body) throw new Error('Empty update download.');
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'onechat-update-'));
    const staged = path.join(directory, this.asset.name);
    const handle = await fs.open(staged, 'wx');
    const hash = createHash('sha256');
    const length = Number(response.headers?.get('content-length'));
    let received = 0;
    try {
      const reader = response.body.getReader();
      for (;;) {
        // Streaming sequentially keeps memory usage bounded and preserves file order.
        // eslint-disable-next-line no-await-in-loop
        const { done, value } = await reader.read();
        if (done) break;
        hash.update(value);
        // eslint-disable-next-line no-await-in-loop
        await handle.writeFile(value);
        received += value.length;
        if (length > 0) onProgress(Math.min(99, Math.floor(received / length * 100)));
      }
      await handle.close();
      if (hash.digest('hex') !== match[1].toLowerCase()) throw new Error('Portable update checksum mismatch.');
      this.staged = staged;
      this.stagedHash = match[1].toLowerCase();
    } catch (error) {
      await handle.close().catch(() => undefined);
      await fs.rm(directory, { recursive: true, force: true });
      throw error;
    }
  }

  async install(onError: (error: Error) => void): Promise<void> {
    if (!this.staged) throw new Error('Download the update first.');
    const actualHash = createHash('sha256').update(await fs.readFile(this.staged)).digest('hex');
    if (actualHash !== this.stagedHash) throw new Error('Portable update checksum mismatch.');
    try {
      const probe = await fs.mkdtemp(path.join(path.dirname(this.executable), '.onechat-update-'));
      await fs.rmdir(probe);
    } catch {
      throw new Error('Cannot write to the portable executable folder.');
    }
    const scriptPath = path.join(path.dirname(this.staged), 'install.ps1');
    const script = `param([string]$Target, [string]$Source, [int]$AppPid)
$ErrorActionPreference = 'Stop'
$backup = "$Target.onechat-update-backup"
$started = $false
try {
  Wait-Process -Id $AppPid -ErrorAction SilentlyContinue
  if (Test-Path -LiteralPath $backup) { throw 'Update backup already exists' }
  $moved = $false
  for ($i = 0; $i -lt 60; $i++) {
    try { Move-Item -LiteralPath $Target -Destination $backup -ErrorAction Stop; $moved = $true; break }
    catch { Start-Sleep -Seconds 1 }
  }
  if (-not $moved) { throw 'The portable executable is still in use' }
  try {
    Copy-Item -LiteralPath $Source -Destination $Target
    $process = Start-Process -FilePath $Target -PassThru
    Start-Sleep -Seconds 5
    if ($process.HasExited -and $process.ExitCode -ne 0) { throw 'The updated application exited with an error' }
    $started = $true
    Remove-Item -LiteralPath $backup -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath (Split-Path -Parent $Source) -Recurse -Force -ErrorAction SilentlyContinue
  } catch {
    Remove-Item -LiteralPath $Target -Force -ErrorAction SilentlyContinue
    Move-Item -LiteralPath $backup -Destination $Target
    Start-Process -FilePath $Target
    $started = $true
    throw
  }
} catch {
  if (-not $started -and (Test-Path -LiteralPath $Target)) { Start-Process -FilePath $Target -ErrorAction SilentlyContinue }
  Add-Type -AssemblyName PresentationFramework
  [System.Windows.MessageBox]::Show("Update failed. The original application was preserved or restored. $($_.Exception.Message)", 'OneChatApp Update')
  Remove-Item -LiteralPath (Split-Path -Parent $Source) -Recurse -Force -ErrorAction SilentlyContinue
}`;
    await fs.writeFile(scriptPath, script, 'utf8');
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, '-Target', this.executable, '-Source', this.staged, '-AppPid', String(process.pid)], { detached: true, stdio: 'ignore', windowsHide: true });
    child.once('error', onError);
    child.once('spawn', () => { child.unref(); app.quit(); });
  }
}
