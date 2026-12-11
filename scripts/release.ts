import { execFileSync, spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { generateReleaseNotes } from './release-notes.ts';
import {
  bumpSemver,
  isValidSemver,
  readWorkspaceVersions,
  syncWorkspaceVersions,
  upsertChangelog,
} from './release-utils.ts';
import type { BumpType } from './release-utils.ts';

interface ReleaseCliOptions {
  version: string | null;
  bump: BumpType | null;
  notes: string | null;
  notesFile: string | null;
  updateChangelog: boolean;
  saveNotesDoc: boolean;
  buildWin: boolean;
  buildAndroid: boolean;
  skipChecks: boolean;
  commit: boolean;
  tag: boolean;
  push: boolean;
  dryRun: boolean;
}

/**
 * Execute a workspace pnpm script safely across Windows and Unix shells.
 */
function runPnpm(repoRoot: string, args: string[]): void {
  console.log(`\n[release] Running: pnpm ${args.join(' ')}`);
  const result = spawnSync('pnpm', args, {
    cwd: repoRoot,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (result.status !== 0) {
    throw new Error(`Command "pnpm ${args.join(' ')}" failed with exit code ${result.status}`);
  }
}

/**
 * Execute a Git command safely with inherited stdio.
 */
function runGit(repoRoot: string, args: string[]): void {
  console.log(`[release] Running: git ${args.join(' ')}`);
  execFileSync('git', args, { cwd: repoRoot, stdio: 'inherit' });
}

/**
 * Execute a Git command and capture stdout.
 */
function queryGit(repoRoot: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

/**
 * Parse CLI arguments for the automated release orchestrator.
 */
function parseArgs(argv: string[]): ReleaseCliOptions {
  const opts: ReleaseCliOptions = {
    version: null,
    bump: null,
    notes: null,
    notesFile: null,
    updateChangelog: true,
    saveNotesDoc: true,
    buildWin: false,
    buildAndroid: false,
    skipChecks: false,
    commit: false,
    tag: false,
    push: false,
    dryRun: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') {
      continue;
    }
    const next = argv[i + 1];
    switch (arg) {
      case '--version':
        opts.version = (next ?? '').replace(/^v/, '');
        i += 1;
        break;
      case '--bump':
        if (next !== 'patch' && next !== 'minor' && next !== 'major') {
          throw new Error(`Invalid --bump value "${next}". Use patch, minor, or major.`);
        }
        opts.bump = next;
        i += 1;
        break;
      case '--notes':
        opts.notes = next ?? null;
        i += 1;
        break;
      case '--notes-file':
        opts.notesFile = next ?? null;
        i += 1;
        break;
      case '--no-changelog':
        opts.updateChangelog = false;
        break;
      case '--no-save-notes':
        opts.saveNotesDoc = false;
        break;
      case '--build-win':
        opts.buildWin = true;
        break;
      case '--build-android':
        opts.buildAndroid = true;
        break;
      case '--build-all':
        opts.buildWin = true;
        opts.buildAndroid = true;
        break;
      case '--skip-checks':
        opts.skipChecks = true;
        break;
      case '--commit':
        opts.commit = true;
        break;
      case '--tag':
        opts.tag = true;
        break;
      case '--push':
        opts.push = true;
        break;
      case '--publish':
        opts.commit = true;
        opts.tag = true;
        opts.push = true;
        break;
      case '--dry-run':
        opts.dryRun = true;
        break;
      case '--help':
      case '-h':
        console.log(
          [
            'Usage: pnpm release -- [options]',
            '',
            'Version Options:',
            '  --version <X.Y.Z>         Explicit target version',
            '  --bump <patch|minor|major> Bump current version & Android versionCode',
            '',
            'Release Notes Options:',
            '  --notes "<text>"          Custom highlights to include at top of release notes',
            '  --notes-file <path>       Markdown file containing custom highlights',
            '  --no-changelog            Do not update CHANGELOG.md',
            '  --no-save-notes           Do not write docs/releases/v<version>.md',
            '',
            'Build & Publish Options:',
            '  --build-win               Package Windows NSIS + Portable locally',
            '  --build-android           Package Android APK + Play Store AAB locally',
            '  --build-all               Package both Windows and Android locally',
            '  --skip-checks             Skip pnpm lint, typecheck, and test',
            '  --commit                  Commit version files and generated release notes',
            '  --tag                     Create annotated Git tag v<version> with notes',
            '  --push                    Push branch and tag to origin (triggers GitHub Release)',
            '  --publish                 Shorthand for --commit --tag --push',
            '  --dry-run                 Preview everything without modifying files or Git',
          ].join('\n'),
        );
        process.exit(0);
        break;
      default:
        throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (opts.version && opts.bump) {
    throw new Error('Cannot combine --version and --bump in the same run.');
  }

  return opts;
}

/**
 * Run the automated OneChatApp release pipeline.
 */
function main(): void {
  const repoRoot = path.resolve(import.meta.dirname, '..');
  const opts = parseArgs(process.argv.slice(2));
  const current = readWorkspaceVersions(repoRoot);

  let targetVersion = current.root;
  if (opts.version) {
    targetVersion = opts.version;
  } else if (opts.bump) {
    targetVersion = bumpSemver(current.root, opts.bump);
  }

  if (!isValidSemver(targetVersion)) {
    throw new Error(`Invalid target version "${targetVersion}".`);
  }

  const tag = `v${targetVersion}`;
  const versionChanged = targetVersion !== current.root;
  const nextVersionCode = versionChanged
    ? current.androidVersionCode + 1
    : current.androidVersionCode;

  console.log('==============================================');
  console.log(` OneChatApp Automated Release (${tag})`);
  console.log('==============================================');
  console.log(
    `Current version : ${current.root} (Android versionCode ${current.androidVersionCode})`,
  );
  console.log(`Target version  : ${targetVersion} (Android versionCode ${nextVersionCode})`);
  console.log(`Mode            : ${opts.dryRun ? 'DRY RUN (no files modified)' : 'EXECUTE'}`);

  // Generate release notes preview before mutating anything.
  const notesResult = generateReleaseNotes(repoRoot, {
    version: targetVersion,
    fromTag: null,
    toRef: 'HEAD',
    repoSlug: null,
    notes: opts.notes,
    notesFile: opts.notesFile,
    outputPath: null,
    updateChangelog: false,
    saveReleaseDoc: false,
    includeDownloads: false,
    androidVersionCode: String(nextVersionCode),
    androidSigningMode: 'release',
    includeAab: true,
  });

  console.log('\n--- Generated Release Notes Preview ---\n');
  console.log(notesResult.markdown.trim());
  console.log('\n---------------------------------------\n');

  if (opts.dryRun) {
    console.log('[release] Dry run complete. Planned steps:');
    console.log(
      `  1. Sync workspace versions -> ${targetVersion} (versionCode ${nextVersionCode})`,
    );
    if (opts.saveNotesDoc) {
      console.log(`  2. Write docs/releases/${tag}.md`);
    }
    if (opts.updateChangelog) {
      console.log('  3. Update CHANGELOG.md');
    }
    if (!opts.skipChecks) {
      console.log('  4. Run pnpm lint, pnpm typecheck, pnpm test');
    }
    if (opts.buildWin) {
      console.log('  5. Run pnpm package:win');
    }
    if (opts.buildAndroid) {
      console.log('  6. Run pnpm mobile:apk:release && pnpm mobile:aab:playstore');
    }
    if (opts.commit) {
      console.log(`  7. git commit -m "chore(release): ${tag}"`);
    }
    if (opts.tag) {
      console.log(`  8. git tag -a ${tag} -F <generated-notes>`);
    }
    if (opts.push) {
      console.log('  9. git push origin <current-branch> --follow-tags');
    }
    return;
  }

  // 1. Sync versions across all 5 workspace files.
  const syncResult = syncWorkspaceVersions(repoRoot, targetVersion, {
    incrementVersionCode: versionChanged,
  });
  if (syncResult.updatedFiles.length > 0) {
    console.log(`[release] Updated version files: ${syncResult.updatedFiles.join(', ')}`);
  } else {
    console.log('[release] All workspace version files are already aligned.');
  }

  // 2. Write docs/releases/v<version>.md if requested.
  const releaseDocRel = path.join('docs', 'releases', `${tag}.md`);
  if (opts.saveNotesDoc) {
    const releaseDocPath = path.join(repoRoot, releaseDocRel);
    fs.mkdirSync(path.dirname(releaseDocPath), { recursive: true });
    const docBody =
      opts.notes && opts.notes.trim()
        ? `## Highlights\n\n${opts.notes.trim()}\n`
        : notesResult.changelogNotes;
    fs.writeFileSync(releaseDocPath, docBody, 'utf8');
    console.log(`[release] Saved release notes -> ${releaseDocRel}`);
  }

  // 3. Upsert CHANGELOG.md if requested.
  if (opts.updateChangelog) {
    const changelogPath = path.join(repoRoot, 'CHANGELOG.md');
    const existing = fs.existsSync(changelogPath) ? fs.readFileSync(changelogPath, 'utf8') : '';
    const today = new Date().toISOString().slice(0, 10);
    const updatedChangelog = upsertChangelog(
      existing,
      targetVersion,
      today,
      notesResult.changelogNotes,
    );
    fs.writeFileSync(changelogPath, updatedChangelog, 'utf8');
    console.log('[release] Updated CHANGELOG.md');
  }

  // 4. Quality gate checks.
  if (!opts.skipChecks) {
    runPnpm(repoRoot, ['lint']);
    runPnpm(repoRoot, ['typecheck']);
    runPnpm(repoRoot, ['test']);
  }

  // 5. Optional local builds.
  if (opts.buildWin) {
    runPnpm(repoRoot, ['package:win']);
  }
  if (opts.buildAndroid) {
    runPnpm(repoRoot, ['mobile:apk:release']);
    runPnpm(repoRoot, ['mobile:aab:playstore']);
  }

  // 6. Optional Git commit, annotated tag, and push.
  if (opts.commit) {
    const filesToStage = [
      'package.json',
      'packages/shared/package.json',
      'apps/desktop/package.json',
      'apps/mobile/package.json',
      'apps/mobile/android/app/build.gradle',
    ];
    if (opts.updateChangelog && fs.existsSync(path.join(repoRoot, 'CHANGELOG.md'))) {
      filesToStage.push('CHANGELOG.md');
    }
    if (opts.saveNotesDoc && fs.existsSync(path.join(repoRoot, releaseDocRel))) {
      filesToStage.push(releaseDocRel);
    }

    runGit(repoRoot, ['add', ...filesToStage]);
    const stagedDiff = queryGit(repoRoot, ['diff', '--cached', '--name-only']);
    if (stagedDiff) {
      runGit(repoRoot, ['commit', '-m', `chore(release): ${tag}`]);
    } else {
      console.log('[release] No staged release file changes to commit.');
    }
  }

  if (opts.tag) {
    const existingTag = queryGit(repoRoot, ['tag', '--list', tag]);
    if (existingTag === tag) {
      throw new Error(`Git tag "${tag}" already exists. Delete it or bump to a new version.`);
    }
    const tmpNotePath = path.join(os.tmpdir(), `onechat-tag-note-${targetVersion}.md`);
    fs.writeFileSync(tmpNotePath, `Release ${tag}\n\n${notesResult.changelogNotes}`, 'utf8');
    try {
      runGit(repoRoot, ['tag', '-a', tag, '-F', tmpNotePath]);
    } finally {
      if (fs.existsSync(tmpNotePath)) {
        fs.unlinkSync(tmpNotePath);
      }
    }
  }

  if (opts.push) {
    const branch = queryGit(repoRoot, ['rev-parse', '--abbrev-ref', 'HEAD']);
    runGit(repoRoot, ['push', 'origin', branch, '--follow-tags']);
    console.log(
      `\n[release] Pushed ${branch} + ${tag}. GitHub Actions will now build & publish the release.`,
    );
  }
}

main();
