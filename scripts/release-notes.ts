import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import {
  buildDownloadsTableMarkdown,
  buildReleaseNotesMarkdown,
  isValidSemver,
  parseGitHubRepoSlug,
  readWorkspaceVersions,
  upsertChangelog,
} from './release-utils.ts';
import type { GitCommitEntry } from './release-utils.ts';

/** CLI options for generating release notes. */
export interface ReleaseNotesCliOptions {
  version: string;
  fromTag: string | null;
  toRef: string;
  repoSlug: string | null;
  notes: string | null;
  notesFile: string | null;
  outputPath: string | null;
  updateChangelog: boolean;
  saveReleaseDoc: boolean;
  includeDownloads: boolean;
  androidVersionCode: string | null;
  androidSigningMode: string;
  includeAab: boolean;
}

const COMMIT_DELIMITER = '---ONECHAT-COMMIT-END---';
const FIELD_DELIMITER = '---ONECHAT-FIELD---';

/**
 * Run a git command safely with explicit argument array.
 */
function runGit(repoRoot: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

/**
 * Detect the most recent SemVer tag (`v*`) reachable before `toRef`, excluding `currentTag`.
 */
export function detectPreviousTag(
  repoRoot: string,
  currentTag: string,
  toRef: string,
): string | null {
  try {
    const raw = runGit(repoRoot, ['tag', '--list', 'v*', '--sort=-v:refname', '--merged', toRef]);
    if (!raw) {
      return null;
    }
    const tags = raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    return tags.find((tag) => tag !== currentTag) ?? null;
  } catch {
    return null;
  }
}

/**
 * Read commits between `fromTag` (exclusive) and `toRef` (inclusive).
 */
export function readGitCommits(
  repoRoot: string,
  fromTag: string | null,
  toRef: string,
): GitCommitEntry[] {
  const range = fromTag ? `${fromTag}..${toRef}` : toRef;
  const format = `%H${FIELD_DELIMITER}%s${FIELD_DELIMITER}%b${COMMIT_DELIMITER}`;
  try {
    const raw = runGit(repoRoot, ['log', range, `--pretty=format:${format}`]);
    if (!raw) {
      return [];
    }
    return raw
      .split(COMMIT_DELIMITER)
      .map((chunk) => chunk.trim())
      .filter(Boolean)
      .map((chunk) => {
        const [hash = '', subject = '', body = ''] = chunk.split(FIELD_DELIMITER);
        return { hash: hash.trim(), subject: subject.trim(), body: body.trim() };
      })
      .filter((entry) => entry.hash.length > 0 && entry.subject.length > 0);
  } catch {
    return [];
  }
}

/**
 * Resolve the GitHub `owner/repo` slug from environment or `origin` remote.
 */
export function detectRepoSlug(repoRoot: string): string | null {
  if (process.env.GITHUB_REPOSITORY) {
    return process.env.GITHUB_REPOSITORY.trim();
  }
  try {
    const url = runGit(repoRoot, ['remote', 'get-url', 'origin']);
    return parseGitHubRepoSlug(url);
  } catch {
    return null;
  }
}

/**
 * Parse command-line arguments for `scripts/release-notes.ts`.
 */
function parseArgs(argv: string[], repoRoot: string): ReleaseNotesCliOptions {
  const versions = readWorkspaceVersions(repoRoot);
  const opts: ReleaseNotesCliOptions = {
    version: versions.root,
    fromTag: null,
    toRef: 'HEAD',
    repoSlug: null,
    notes: null,
    notesFile: null,
    outputPath: null,
    updateChangelog: false,
    saveReleaseDoc: false,
    includeDownloads: false,
    androidVersionCode: String(versions.androidVersionCode),
    androidSigningMode: 'release',
    includeAab: true,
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
      case '--from':
        opts.fromTag = next ?? null;
        i += 1;
        break;
      case '--to':
        opts.toRef = next ?? 'HEAD';
        i += 1;
        break;
      case '--repo':
        opts.repoSlug = next ?? null;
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
      case '--output':
        opts.outputPath = next ?? null;
        i += 1;
        break;
      case '--update-changelog':
        opts.updateChangelog = true;
        break;
      case '--save-release-doc':
        opts.saveReleaseDoc = true;
        break;
      case '--include-downloads':
        opts.includeDownloads = true;
        break;
      case '--android-version-code':
        opts.androidVersionCode = next ?? opts.androidVersionCode;
        i += 1;
        break;
      case '--android-signing-mode':
        opts.androidSigningMode = next ?? 'release';
        i += 1;
        break;
      case '--include-aab':
        opts.includeAab = (next ?? 'true').toLowerCase() !== 'false';
        i += 1;
        break;
      case '--help':
      case '-h':
        console.log(
          [
            'Usage: pnpm release:notes -- [options]',
            '',
            'Options:',
            '  --version <X.Y.Z>              Target version (defaults to package.json)',
            '  --from <tag>                   Start Git tag (defaults to previous v* tag)',
            '  --to <ref>                     End Git ref (default: HEAD)',
            '  --repo <owner/repo>            GitHub repository slug for compare links',
            '  --notes "<text>"               Custom highlight summary text',
            '  --notes-file <path>            Path to custom highlights Markdown file',
            '  --output <path>                Write generated notes to file',
            '  --update-changelog             Upsert entry into CHANGELOG.md',
            '  --save-release-doc             Save highlights/notes to docs/releases/v<ver>.md',
            '  --include-downloads            Prepend GitHub Release downloads table',
            '  --android-version-code <num>   Android versionCode for download table',
            '  --android-signing-mode <mode>  release | debug-fallback',
            '  --include-aab <true|false>     Include Play Store .aab row in table',
          ].join('\n'),
        );
        process.exit(0);
        break;
      default:
        throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (!isValidSemver(opts.version)) {
    throw new Error(`Invalid version "${opts.version}". Expected X.Y.Z or X.Y.Z-prerelease.`);
  }

  return opts;
}

/**
 * Load optional curated highlights from `--notes`, `--notes-file`, or `docs/releases/v<ver>.md`.
 */
function resolveHighlights(
  repoRoot: string,
  tag: string,
  inlineNotes: string | null,
  notesFile: string | null,
): string | null {
  const parts: string[] = [];

  if (notesFile) {
    const resolved = path.resolve(repoRoot, notesFile);
    if (!fs.existsSync(resolved)) {
      throw new Error(`Release notes file not found: ${resolved}`);
    }
    parts.push(fs.readFileSync(resolved, 'utf8').trim());
  } else {
    const defaultDoc = path.join(repoRoot, 'docs', 'releases', `${tag}.md`);
    if (fs.existsSync(defaultDoc)) {
      const content = fs.readFileSync(defaultDoc, 'utf8').trim();
      if (content) {
        parts.push(content);
      }
    }
  }

  if (inlineNotes && inlineNotes.trim()) {
    parts.push(inlineNotes.trim());
  }

  return parts.length > 0 ? parts.join('\n\n') : null;
}

/**
 * Generate release notes for a repository and optionally write outputs.
 */
export function generateReleaseNotes(
  repoRoot: string,
  opts: ReleaseNotesCliOptions,
): { markdown: string; changelogNotes: string; previousTag: string | null } {
  const tag = `v${opts.version}`;
  const previousTag = opts.fromTag ?? detectPreviousTag(repoRoot, tag, opts.toRef);
  const repoSlug = opts.repoSlug ?? detectRepoSlug(repoRoot);
  const commits = readGitCommits(repoRoot, previousTag, opts.toRef);
  const highlights = resolveHighlights(repoRoot, tag, opts.notes, opts.notesFile);

  const downloadsSection = opts.includeDownloads
    ? buildDownloadsTableMarkdown({
        tag,
        version: opts.version,
        androidVersionCode: opts.androidVersionCode ?? '1',
        androidSigningMode: opts.androidSigningMode,
        includeAab: opts.includeAab,
      })
    : null;

  const isFullCuratedDoc = Boolean(highlights && /^##\s+What's Changed\b/im.test(highlights));

  const changelogNotes =
    isFullCuratedDoc && highlights
      ? `${highlights.trim()}\n`
      : buildReleaseNotesMarkdown({
          version: opts.version,
          commits,
          previousTag,
          repoSlug,
          highlights,
        });

  let markdown = changelogNotes;
  if (downloadsSection) {
    markdown =
      isFullCuratedDoc && highlights
        ? `${downloadsSection.trim()}\n\n${highlights.trim()}\n`
        : buildReleaseNotesMarkdown({
            version: opts.version,
            commits,
            previousTag,
            repoSlug,
            highlights,
            downloadsSection,
          });
  }

  if (opts.saveReleaseDoc) {
    const releaseDocPath = path.join(repoRoot, 'docs', 'releases', `${tag}.md`);
    fs.mkdirSync(path.dirname(releaseDocPath), { recursive: true });
    const docContent =
      opts.notes && opts.notes.trim() ? `## Highlights\n\n${opts.notes.trim()}\n` : changelogNotes;
    fs.writeFileSync(releaseDocPath, docContent, 'utf8');
  }

  if (opts.updateChangelog) {
    const changelogPath = path.join(repoRoot, 'CHANGELOG.md');
    const existing = fs.existsSync(changelogPath) ? fs.readFileSync(changelogPath, 'utf8') : '';
    const today = new Date().toISOString().slice(0, 10);
    const updated = upsertChangelog(existing, opts.version, today, changelogNotes);
    fs.writeFileSync(changelogPath, updated, 'utf8');
  }

  if (opts.outputPath) {
    const resolvedOut = path.resolve(repoRoot, opts.outputPath);
    fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
    fs.writeFileSync(resolvedOut, markdown, 'utf8');
  }

  return { markdown, changelogNotes, previousTag };
}

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);

if (isMainModule) {
  const repoRoot = path.resolve(import.meta.dirname, '..');
  const options = parseArgs(process.argv.slice(2), repoRoot);
  const result = generateReleaseNotes(repoRoot, options);

  if (!options.outputPath) {
    process.stdout.write(result.markdown);
  } else {
    console.log(
      `[release-notes] Generated v${options.version} notes -> ${options.outputPath} (since ${result.previousTag ?? 'initial commit'})`,
    );
  }
}
