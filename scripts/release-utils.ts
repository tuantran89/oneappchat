import fs from 'fs';
import path from 'path';

/** Supported semantic version bump levels. */
export type BumpType = 'patch' | 'minor' | 'major';

/** Parsed semantic version components. */
export interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string | null;
}

/** Raw git commit entry used for release notes generation. */
export interface GitCommitEntry {
  hash: string;
  subject: string;
  body?: string;
}

/** Commit category headings used in generated release notes. */
export type CommitCategory =
  'breaking' | 'features' | 'fixes' | 'performance' | 'security' | 'docs' | 'other';

/** Parsed Conventional Commit entry. */
export interface ParsedCommit {
  hash: string;
  rawSubject: string;
  type: string;
  scope: string | null;
  description: string;
  breaking: boolean;
  category: CommitCategory;
}

/** Options for rendering release notes Markdown. */
export interface BuildReleaseNotesOptions {
  version: string;
  commits: GitCommitEntry[];
  previousTag?: string | null;
  repoSlug?: string | null;
  highlights?: string | null;
  downloadsSection?: string | null;
}

/** Options for generating the GitHub Release download table. */
export interface DownloadTableOptions {
  tag: string;
  version: string;
  androidVersionCode: string;
  androidSigningMode: string;
  includeAab: boolean;
}

/** Snapshot of version numbers across all workspace manifests. */
export interface WorkspaceVersionSnapshot {
  root: string;
  shared: string;
  desktop: string;
  mobile: string;
  androidVersionName: string;
  androidVersionCode: number;
}

const SEMVER_REGEX = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;
const CONVENTIONAL_REGEX = /^([a-zA-Z]+)(?:\(([^)]+)\))?(!)?:\s+(.+)$/;

const WORKSPACE_JSON_PATHS = [
  'package.json',
  'packages/shared/package.json',
  'apps/desktop/package.json',
  'apps/mobile/package.json',
] as const;

const ANDROID_GRADLE_REL_PATH = 'apps/mobile/android/app/build.gradle';

const CATEGORY_ORDER: ReadonlyArray<{ key: CommitCategory; heading: string }> = [
  { key: 'breaking', heading: 'Breaking Changes' },
  { key: 'features', heading: 'Features' },
  { key: 'fixes', heading: 'Bug Fixes' },
  { key: 'security', heading: 'Security & Privacy' },
  { key: 'performance', heading: 'Performance & Refactoring' },
  { key: 'docs', heading: 'Documentation' },
  { key: 'other', heading: 'Maintenance & Other Changes' },
];

/**
 * Validate whether a string conforms to SemVer (`X.Y.Z` or `X.Y.Z-prerelease`).
 */
export function isValidSemver(version: string): boolean {
  return SEMVER_REGEX.test(version.trim());
}

/**
 * Parse a SemVer string into numeric major/minor/patch components.
 */
export function parseSemver(version: string): ParsedSemver {
  const trimmed = version.trim();
  const match = trimmed.match(SEMVER_REGEX);
  if (!match) {
    throw new Error(`Invalid SemVer version "${version}". Expected X.Y.Z or X.Y.Z-prerelease.`);
  }
  return {
    major: Number.parseInt(match[1], 10),
    minor: Number.parseInt(match[2], 10),
    patch: Number.parseInt(match[3], 10),
    prerelease: match[4] ?? null,
  };
}

/**
 * Increment a SemVer string by `patch`, `minor`, or `major`.
 */
export function bumpSemver(current: string, bump: BumpType): string {
  const parsed = parseSemver(current);
  if (bump === 'major') {
    return `${parsed.major + 1}.0.0`;
  }
  if (bump === 'minor') {
    return `${parsed.major}.${parsed.minor + 1}.0`;
  }
  return `${parsed.major}.${parsed.minor}.${parsed.patch + 1}`;
}

/**
 * Extract `owner/repo` from a GitHub HTTPS or SSH remote URL.
 */
export function parseGitHubRepoSlug(remoteUrl: string): string | null {
  const trimmed = remoteUrl.trim();
  const httpsMatch = trimmed.match(/github\.com[/:]([^/\s]+\/[^/\s]+?)(?:\.git)?$/i);
  if (!httpsMatch) {
    return null;
  }
  return httpsMatch[1];
}

/**
 * Classify a Conventional Commit type into a release-notes category.
 */
function resolveCategory(type: string, breaking: boolean): CommitCategory {
  if (breaking) {
    return 'breaking';
  }
  const normalized = type.toLowerCase();
  if (normalized === 'feat') {
    return 'features';
  }
  if (normalized === 'fix') {
    return 'fixes';
  }
  if (normalized === 'security' || normalized === 'sec') {
    return 'security';
  }
  if (normalized === 'perf' || normalized === 'refactor') {
    return 'performance';
  }
  if (normalized === 'docs') {
    return 'docs';
  }
  return 'other';
}

/**
 * Parse a raw Git commit into a categorized Conventional Commit structure.
 */
export function parseConventionalCommit(commit: GitCommitEntry): ParsedCommit {
  const subject = commit.subject.trim();
  const body = commit.body ?? '';
  const match = subject.match(CONVENTIONAL_REGEX);
  const hasBreakingFooter = /BREAKING[ -]CHANGE:/i.test(body);

  if (!match) {
    return {
      hash: commit.hash.trim(),
      rawSubject: subject,
      type: 'other',
      scope: null,
      description: subject,
      breaking: hasBreakingFooter,
      category: hasBreakingFooter ? 'breaking' : 'other',
    };
  }

  const type = match[1].toLowerCase();
  const scope = match[2] ? match[2].trim() : null;
  const bang = Boolean(match[3]);
  const description = match[4].trim();
  const breaking = bang || hasBreakingFooter;

  return {
    hash: commit.hash.trim(),
    rawSubject: subject,
    type,
    scope,
    description,
    breaking,
    category: resolveCategory(type, breaking),
  };
}

/**
 * Check whether a commit is a boilerplate release or merge commit to exclude from notes.
 */
export function isIgnoredReleaseCommit(subject: string): boolean {
  const trimmed = subject.trim();
  return (
    /^chore\(release\):/i.test(trimmed) ||
    /^release\s+v?\d+\.\d+\.\d+/i.test(trimmed) ||
    /^merge (pull request|branch|remote-tracking branch)/i.test(trimmed)
  );
}

/**
 * Build the platform downloads table included in GitHub Releases.
 */
export function buildDownloadsTableMarkdown(options: DownloadTableOptions): string {
  const includeAndroid = options.androidVersionCode !== '0';
  const lines: string[] = [
    `## Downloads (${options.tag})`,
    '',
    '| Platform | Artifact | Notes |',
    '| --- | --- | --- |',
    `| Windows (x64 Installer) | \`OneChatApp-Setup-${options.version}-x64.exe\` | NSIS installer with Start Menu & Desktop shortcuts |`,
    `| Windows (x64 Portable) | \`OneChatApp-Portable-${options.version}-x64.exe\` | Standalone portable executable (no installation required) |`,
  ];

  if (includeAndroid) {
    lines.push(
      `| Android (Sideload APK) | \`OneChatApp-${options.version}-release.apk\` | Android 8.0+ (API 26–35, versionCode \`${options.androidVersionCode}\`) |`,
    );
  }

  if (includeAndroid && options.includeAab) {
    lines.push(
      `| Android (Google Play) | \`OneChatApp-${options.version}-playstore.aab\` | Play Store App Bundle (\`playstore\` flavor) |`,
    );
  }

  lines.push(
    '| Checksums | `SHA256SUMS.txt` | SHA-256 verification hashes for all release files |',
  );

  if (includeAndroid && options.androidSigningMode !== 'release') {
    lines.push(
      '',
      '> **Note:** Android artifacts in this release were signed with the debug fallback keystore because repository `ANDROID_KEYSTORE_*` secrets are not yet configured.',
    );
  }

  return lines.join('\n');
}

/**
 * Render complete Markdown release notes from commits and optional curated highlights.
 */
export function buildReleaseNotesMarkdown(options: BuildReleaseNotesOptions): string {
  const tag = `v${options.version.replace(/^v/, '')}`;
  const sections: string[] = [];

  if (options.downloadsSection && options.downloadsSection.trim().length > 0) {
    sections.push(options.downloadsSection.trim());
  }

  if (options.highlights && options.highlights.trim().length > 0) {
    const trimmedHighlights = options.highlights.trim();
    if (/^#{1,3}\s+/m.test(trimmedHighlights)) {
      sections.push(trimmedHighlights);
    } else {
      sections.push(`## Highlights\n\n${trimmedHighlights}`);
    }
  }

  const filteredCommits = options.commits.filter((c) => !isIgnoredReleaseCommit(c.subject));
  const grouped = new Map<CommitCategory, ParsedCommit[]>();

  for (const commit of filteredCommits) {
    const parsed = parseConventionalCommit(commit);
    const list = grouped.get(parsed.category) ?? [];
    list.push(parsed);
    grouped.set(parsed.category, list);
  }

  const changeLines: string[] = ["## What's Changed"];
  let addedAnyGroup = false;

  for (const { key, heading } of CATEGORY_ORDER) {
    const entries = grouped.get(key);
    if (!entries || entries.length === 0) {
      continue;
    }
    addedAnyGroup = true;
    changeLines.push('', `### ${heading}`, '');
    for (const entry of entries) {
      const scopePrefix = entry.scope ? `**${entry.scope}**: ` : '';
      const hashSuffix = entry.hash ? ` (\`${entry.hash.slice(0, 7)}\`)` : '';
      changeLines.push(`- ${scopePrefix}${entry.description}${hashSuffix}`);
    }
  }

  if (!addedAnyGroup) {
    changeLines.push('', '- Maintenance release with version alignment and packaging updates.');
  }

  if (options.repoSlug && options.previousTag && options.previousTag !== tag) {
    changeLines.push(
      '',
      `**Full Changelog**: https://github.com/${options.repoSlug}/compare/${options.previousTag}...${tag}`,
    );
  }

  sections.push(changeLines.join('\n'));
  return `${sections.join('\n\n')}\n`;
}

/**
 * Insert or update a version entry inside `CHANGELOG.md` without duplicating headings.
 */
export function upsertChangelog(
  existingChangelog: string,
  version: string,
  dateIso: string,
  notesBody: string,
): string {
  const cleanVersion = version.replace(/^v/, '');
  const heading = `## [v${cleanVersion}] - ${dateIso}`;
  const demotedBody = notesBody.trim().replace(/^### /gm, '#### ').replace(/^## /gm, '### ');
  const entryBlock = `${heading}\n\n${demotedBody}`;

  const defaultHeader = [
    '# Changelog',
    '',
    'All notable changes to OneChatApp are documented in this file.',
  ].join('\n');

  if (!existingChangelog.trim()) {
    return `${defaultHeader}\n\n${entryBlock}\n`;
  }

  const escapedVersion = cleanVersion.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const existingEntryRegex = new RegExp(
    `^## \\[v?${escapedVersion}\\][^\\n]*\\n[\\s\\S]*?(?=^## \\[|\\Z)`,
    'm',
  );

  // Use a manual boundary search so replacement is deterministic across CRLF and LF.
  const normalized = existingChangelog.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const headingPrefixRegex = new RegExp(`^## \\[v?${escapedVersion}\\]`);
  const startIdx = lines.findIndex((line) => headingPrefixRegex.test(line));

  if (startIdx !== -1) {
    let endIdx = lines.length;
    for (let i = startIdx + 1; i < lines.length; i += 1) {
      if (lines[i].startsWith('## [')) {
        endIdx = i;
        break;
      }
    }
    const before = lines.slice(0, startIdx).join('\n').trimEnd();
    const after = lines.slice(endIdx).join('\n').trimStart();
    const parts = [before, entryBlock];
    if (after) {
      parts.push(after);
    }
    return `${parts.filter(Boolean).join('\n\n')}\n`;
  }

  if (existingEntryRegex.test(normalized)) {
    return `${normalized.replace(existingEntryRegex, `${entryBlock}\n\n`).trimEnd()}\n`;
  }

  const firstReleaseIdx = lines.findIndex((line) => line.startsWith('## ['));
  if (firstReleaseIdx !== -1) {
    const headerPart = lines.slice(0, firstReleaseIdx).join('\n').trimEnd();
    const restPart = lines.slice(firstReleaseIdx).join('\n').trimStart();
    return `${headerPart}\n\n${entryBlock}\n\n${restPart}\n`;
  }

  return `${normalized.trimEnd()}\n\n${entryBlock}\n`;
}

/**
 * Update `versionName` and optionally `versionCode` in `apps/mobile/android/app/build.gradle`.
 */
export function updateAndroidGradleVersion(
  gradleContent: string,
  newVersion: string,
  options: { incrementVersionCode?: boolean; explicitVersionCode?: number } = {},
): { content: string; versionCode: number } {
  const versionNameRegex = /(versionName\s+["'])([^"']+)(["'])/;
  const versionCodeRegex = /(versionCode\s+)(\d+)/;

  const codeMatch = gradleContent.match(versionCodeRegex);
  if (!versionNameRegex.test(gradleContent) || !codeMatch) {
    throw new Error(
      'Unable to locate versionName and versionCode in apps/mobile/android/app/build.gradle.',
    );
  }

  const currentCode = Number.parseInt(codeMatch[2], 10);
  let nextCode = currentCode;
  if (typeof options.explicitVersionCode === 'number') {
    nextCode = options.explicitVersionCode;
  } else if (options.incrementVersionCode) {
    nextCode = currentCode + 1;
  }

  const updated = gradleContent
    .replace(versionCodeRegex, `$1${nextCode}`)
    .replace(versionNameRegex, `$1${newVersion}$3`);

  return { content: updated, versionCode: nextCode };
}

/**
 * Read version numbers from all workspace `package.json` files and Android `build.gradle`.
 */
export function readWorkspaceVersions(repoRoot: string): WorkspaceVersionSnapshot {
  const readPkgVersion = (relPath: string): string => {
    const fullPath = path.join(repoRoot, relPath);
    const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8')) as { version?: string };
    if (!parsed.version) {
      throw new Error(`Missing "version" field in ${relPath}`);
    }
    return parsed.version.trim();
  };

  const gradleContent = fs.readFileSync(path.join(repoRoot, ANDROID_GRADLE_REL_PATH), 'utf8');
  const versionNameMatch = gradleContent.match(/versionName\s+["']([^"']+)["']/);
  const versionCodeMatch = gradleContent.match(/versionCode\s+(\d+)/);

  if (!versionNameMatch || !versionCodeMatch) {
    throw new Error(`Could not parse versionName/versionCode from ${ANDROID_GRADLE_REL_PATH}`);
  }

  return {
    root: readPkgVersion('package.json'),
    shared: readPkgVersion('packages/shared/package.json'),
    desktop: readPkgVersion('apps/desktop/package.json'),
    mobile: readPkgVersion('apps/mobile/package.json'),
    androidVersionName: versionNameMatch[1].trim(),
    androidVersionCode: Number.parseInt(versionCodeMatch[1], 10),
  };
}

/**
 * Synchronize version numbers across all workspace manifests and Android `build.gradle`.
 */
export function syncWorkspaceVersions(
  repoRoot: string,
  newVersion: string,
  options: { incrementVersionCode?: boolean; explicitVersionCode?: number } = {},
): { updatedFiles: string[]; versionCode: number } {
  if (!isValidSemver(newVersion)) {
    throw new Error(`Invalid target version "${newVersion}".`);
  }

  const updatedFiles: string[] = [];

  for (const relPath of WORKSPACE_JSON_PATHS) {
    const fullPath = path.join(repoRoot, relPath);
    const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8')) as Record<string, unknown>;
    if (parsed.version !== newVersion) {
      parsed.version = newVersion;
      fs.writeFileSync(fullPath, `${JSON.stringify(parsed, null, 2)}\n`, 'utf8');
      updatedFiles.push(relPath);
    }
  }

  const gradlePath = path.join(repoRoot, ANDROID_GRADLE_REL_PATH);
  const originalGradle = fs.readFileSync(gradlePath, 'utf8');
  const gradleResult = updateAndroidGradleVersion(originalGradle, newVersion, options);
  if (gradleResult.content !== originalGradle) {
    fs.writeFileSync(gradlePath, gradleResult.content, 'utf8');
    updatedFiles.push(ANDROID_GRADLE_REL_PATH);
  }

  return { updatedFiles, versionCode: gradleResult.versionCode };
}
