'use strict';

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.resolve(__dirname, '..');
const SIGN_SCRIPT = path.join(__dirname, 'sign-win.ps1');
const LOCAL_ENV_FILE = path.join(REPO_ROOT, '.env.signing.local');

let skipNoticeLogged = false;

/**
 * Parses a local .env file without mutating process.env globally.
 * @param {string} filePath
 * @returns {Record<string, string>}
 */
function readLocalEnv(filePath) {
  const result = {};
  if (!fs.existsSync(filePath)) {
    return result;
  }
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const idx = line.indexOf('=');
    if (idx <= 0) {
      continue;
    }
    const key = line.slice(0, idx).trim();
    let val = line.slice(idx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"'))
      || (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    result[key] = val;
  }
  return result;
}

/**
 * Resolves signing credentials from electron-builder cscInfo, process.env, or .env.signing.local.
 * @param {{ file?: string; password?: string } | null | undefined} cscInfo
 * @returns {{ link: string; password: string } | null}
 */
function resolveSigningEnv(cscInfo) {
  if (cscInfo && cscInfo.file) {
    return {
      link: cscInfo.file,
      password: cscInfo.password || process.env.WIN_CSC_KEY_PASSWORD || process.env.CSC_KEY_PASSWORD || '',
    };
  }

  const envLink = (process.env.WIN_CSC_LINK || process.env.CSC_LINK || '').trim();
  if (envLink) {
    return {
      link: envLink,
      password: process.env.WIN_CSC_KEY_PASSWORD || process.env.CSC_KEY_PASSWORD || '',
    };
  }

  const localEnv = readLocalEnv(LOCAL_ENV_FILE);
  const localLink = (localEnv.WIN_CSC_LINK || localEnv.CSC_LINK || '').trim();
  if (localLink) {
    return {
      link: localLink,
      password: localEnv.WIN_CSC_KEY_PASSWORD || localEnv.CSC_KEY_PASSWORD || '',
    };
  }

  return null;
}

/**
 * Invokes scripts/sign-win.ps1 to Authenticode-sign a Windows executable.
 * Never passes passwords on the command line (uses child process environment variables).
 * @param {string} targetPath
 * @param {{ file?: string; password?: string } | null | undefined} cscInfo
 */
function signExecutable(targetPath, cscInfo) {
  if (process.platform !== 'win32') {
    return;
  }
  if (!targetPath || !fs.existsSync(targetPath)) {
    return;
  }

  const creds = resolveSigningEnv(cscInfo);
  if (!creds) {
    if (!skipNoticeLogged) {
      skipNoticeLogged = true;
      console.log(
        '[OneChat Signing] Skipping Windows code signing: no certificate configured '
          + '(set WIN_CSC_LINK/CSC_LINK + password or create .env.signing.local).',
      );
    }
    return;
  }

  const childEnv = {
    ...process.env,
    WIN_CSC_LINK: creds.link,
    WIN_CSC_KEY_PASSWORD: creds.password,
  };
  // Clear inherited PSModulePath (e.g. when invoked from PowerShell 7 / pwsh on GitHub Actions)
  // so Windows PowerShell 5.1 autoloads Microsoft.PowerShell.Security cleanly.
  for (const key of Object.keys(childEnv)) {
    if (key.toLowerCase() === 'psmodulepath') {
      delete childEnv[key];
    }
  }

  execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      SIGN_SCRIPT,
      '-FilePath',
      targetPath,
    ],
    {
      stdio: 'inherit',
      env: childEnv,
    },
  );
}

/**
 * electron-builder win.signtoolOptions.sign hook.
 * Signs NSIS uninstaller, NSIS Setup installer, and Portable executable
 * BEFORE electron-builder computes .blockmap and latest.yml.
 * @param {{ path: string; cscInfo?: { file?: string; password?: string } | null }} configuration
 */
async function sign(configuration) {
  if (!configuration || !configuration.path) {
    return;
  }
  signExecutable(configuration.path, configuration.cscInfo);
}

/**
 * electron-builder afterPack hook.
 * Signs win-unpacked\OneChatApp.exe while win.signAndEditExecutable remains false
 * (avoiding winCodeSign non-admin symlink extraction failures on Windows).
 * @param {{ electronPlatformName: string; appOutDir: string; packager: { appInfo: { productFilename: string } } }} context
 */
async function afterPack(context) {
  if (!context || context.electronPlatformName !== 'win32') {
    return;
  }
  const exeName = `${context.packager.appInfo.productFilename}.exe`;
  const exePath = path.join(context.appOutDir, exeName);
  signExecutable(exePath, null);
}

module.exports = {
  afterPack,
  sign,
  signExecutable,
};
