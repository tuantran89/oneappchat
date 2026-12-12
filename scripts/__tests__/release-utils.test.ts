import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  buildDownloadsTableMarkdown,
  buildReleaseNotesMarkdown,
  bumpSemver,
  isIgnoredReleaseCommit,
  isValidSemver,
  parseConventionalCommit,
  parseGitHubRepoSlug,
  parseSemver,
  readWorkspaceVersions,
  syncWorkspaceVersions,
  updateAndroidGradleVersion,
  upsertChangelog,
} from '../release-utils.ts';

describe('release-utils', () => {
  describe('SemVer helpers', () => {
    it('validates and parses standard and prerelease versions', () => {
      expect(isValidSemver('1.2.3')).toBe(true);
      expect(isValidSemver('1.2.3-beta.1')).toBe(true);
      expect(isValidSemver('v1.2.3')).toBe(false);
      expect(isValidSemver('not-a-version')).toBe(false);

      expect(parseSemver('2.4.9-rc.1')).toEqual({
        major: 2,
        minor: 4,
        patch: 9,
        prerelease: 'rc.1',
      });
      expect(() => parseSemver('invalid')).toThrow(/Invalid SemVer/);
    });

    it('bumps patch, minor, and major versions cleanly', () => {
      expect(bumpSemver('1.1.0', 'patch')).toBe('1.1.1');
      expect(bumpSemver('1.1.4', 'minor')).toBe('1.2.0');
      expect(bumpSemver('1.9.9', 'major')).toBe('2.0.0');
    });
  });

  describe('GitHub URL & Conventional Commit parsing', () => {
    it('extracts owner/repo from HTTPS and SSH GitHub remotes', () => {
      expect(parseGitHubRepoSlug('https://github.com/tuantran89/oneappchat.git')).toBe(
        'tuantran89/oneappchat',
      );
      expect(parseGitHubRepoSlug('git@github.com:tuantran89/oneappchat.git')).toBe(
        'tuantran89/oneappchat',
      );
      expect(parseGitHubRepoSlug('https://gitlab.com/foo/bar.git')).toBeNull();
    });

    it('classifies conventional commits including scopes and breaking changes', () => {
      const feat = parseConventionalCommit({
        hash: '951648a1234',
        subject: 'feat(mobile): add Phone Account Linker',
      });
      expect(feat.category).toBe('features');
      expect(feat.scope).toBe('mobile');
      expect(feat.breaking).toBe(false);

      const breakingBang = parseConventionalCommit({
        hash: 'abc1234',
        subject: 'refactor(ipc)!: change bridge envelope shape',
      });
      expect(breakingBang.category).toBe('breaking');
      expect(breakingBang.breaking).toBe(true);

      const breakingBody = parseConventionalCommit({
        hash: 'def5678',
        subject: 'feat: migrate session storage',
        body: 'BREAKING CHANGE: old v0 profiles are removed',
      });
      expect(breakingBody.category).toBe('breaking');

      const security = parseConventionalCommit({
        hash: '111aaaa',
        subject: 'security: tighten TLS pin check',
      });
      expect(security.category).toBe('security');

      const docs = parseConventionalCommit({
        hash: '222bbbb',
        subject: 'docs: add automated release guide',
      });
      expect(docs.category).toBe('docs');

      const perf = parseConventionalCommit({
        hash: '333cccc',
        subject: 'perf: lazy-load service views',
      });
      expect(perf.category).toBe('performance');

      const other = parseConventionalCommit({
        hash: '444dddd',
        subject: 'Initial commit',
      });
      expect(other.category).toBe('other');
      expect(other.scope).toBeNull();
    });

    it('filters boilerplate release and merge commits', () => {
      expect(isIgnoredReleaseCommit('chore(release): v1.1.0')).toBe(true);
      expect(isIgnoredReleaseCommit('Merge pull request #12 from dev/fix')).toBe(true);
      expect(isIgnoredReleaseCommit('feat: keep real feature commit')).toBe(false);
    });
  });

  describe('Release notes & downloads table generation', () => {
    it('renders downloads table with optional AAB and signing note', () => {
      const withDebug = buildDownloadsTableMarkdown({
        tag: 'v1.1.0',
        version: '1.1.0',
        androidVersionCode: '5',
        androidSigningMode: 'debug-fallback',
        includeAab: true,
      });
      expect(withDebug).toContain('OneChatApp-Setup-1.1.0-x64.exe');
      expect(withDebug).toContain('OneChatApp-1.1.0-playstore.aab');
      expect(withDebug).toContain('debug fallback keystore');

      const signedNoAab = buildDownloadsTableMarkdown({
        tag: 'v1.1.0',
        version: '1.1.0',
        androidVersionCode: '5',
        androidSigningMode: 'release',
        includeAab: false,
      });
      expect(signedNoAab).not.toContain('playstore.aab');
      expect(signedNoAab).not.toContain('debug fallback keystore');
    });

    it('lists only the packaged artifacts for a Windows-only release', () => {
      const downloads = buildDownloadsTableMarkdown({
        tag: 'v1.3.1',
        version: '1.3.1',
        androidVersionCode: '0',
        androidSigningMode: '',
        includeAab: false,
      });
      expect(downloads).toContain('OneChatApp-Setup-1.3.1-x64.exe');
      expect(downloads).toContain('OneChatApp-Portable-1.3.1-x64.exe');
      expect(downloads).toContain('SHA256SUMS.txt');
      expect(downloads).not.toContain('Android');
    });

    it('generates grouped release notes with highlights and compare link', () => {
      const md = buildReleaseNotesMarkdown({
        version: '1.1.0',
        previousTag: 'v1.0.3',
        repoSlug: 'tuantran89/oneappchat',
        highlights: 'Added Phone Account Linking & Teams SSO.',
        commits: [
          { hash: '951648a99', subject: 'feat: add Teams service' },
          { hash: '2d05e4488', subject: 'fix(desktop): fix z-order modal' },
          { hash: '000000011', subject: 'chore(release): v1.1.0' },
        ],
      });

      expect(md).toContain('## Highlights');
      expect(md).toContain('Added Phone Account Linking & Teams SSO.');
      expect(md).toContain('### Features');
      expect(md).toContain('- add Teams service (`951648a`)');
      expect(md).toContain('### Bug Fixes');
      expect(md).toContain('- **desktop**: fix z-order modal (`2d05e44`)');
      expect(md).not.toContain('chore(release)');
      expect(md).toContain('https://github.com/tuantran89/oneappchat/compare/v1.0.3...v1.1.0');
    });

    it('renders fallback maintenance line when there are no eligible commits', () => {
      const md = buildReleaseNotesMarkdown({
        version: '1.1.1',
        commits: [{ hash: 'aaaaaaa', subject: 'chore(release): v1.1.1' }],
      });
      expect(md).toContain('Maintenance release with version alignment and packaging updates.');
    });
  });

  describe('CHANGELOG upsert & workspace version sync', () => {
    it('creates a changelog and updates existing version entries idempotently', () => {
      const first = upsertChangelog(
        '',
        '1.1.0',
        '2026-12-10',
        "## What's Changed\n\n### Features\n\n- first feature",
      );
      expect(first).toContain('# Changelog');
      expect(first).toContain('## [v1.1.0] - 2026-12-10');
      expect(first).toContain('#### Features');

      const updatedSame = upsertChangelog(
        first,
        '1.1.0',
        '2026-12-11',
        "## What's Changed\n\n### Features\n\n- refined feature",
      );
      expect(updatedSame.match(/## \[v1\.1\.0\]/g)).toHaveLength(1);
      expect(updatedSame).toContain('refined feature');

      const withNewRelease = upsertChangelog(
        updatedSame,
        '1.2.0',
        '2026-12-15',
        "## What's Changed\n\n### Bug Fixes\n\n- fixed crash",
      );
      expect(withNewRelease.indexOf('## [v1.2.0]')).toBeLessThan(
        withNewRelease.indexOf('## [v1.1.0]'),
      );
    });

    it('updates Android build.gradle versionName and versionCode', () => {
      const sample = 'defaultConfig {\n  versionCode 5\n  versionName "1.1.0"\n}';
      const bumped = updateAndroidGradleVersion(sample, '1.2.0', { incrementVersionCode: true });
      expect(bumped.versionCode).toBe(6);
      expect(bumped.content).toContain('versionCode 6');
      expect(bumped.content).toContain('versionName "1.2.0"');

      const explicit = updateAndroidGradleVersion(sample, '2.0.0', { explicitVersionCode: 20 });
      expect(explicit.versionCode).toBe(20);
      expect(explicit.content).toContain('versionCode 20');

      expect(() => updateAndroidGradleVersion('android {}', '1.2.0')).toThrow(
        /Unable to locate versionName/,
      );
    });

    it('reads and synchronizes versions across a temporary monorepo fixture', () => {
      const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'onechat-release-test-'));
      try {
        const writeFile = (rel: string, content: string) => {
          const full = path.join(tmpRoot, rel);
          fs.mkdirSync(path.dirname(full), { recursive: true });
          fs.writeFileSync(full, content, 'utf8');
        };

        writeFile('package.json', JSON.stringify({ name: 'root', version: '1.1.0' }, null, 2));
        writeFile(
          'packages/shared/package.json',
          JSON.stringify({ name: 'shared', version: '1.1.0' }, null, 2),
        );
        writeFile(
          'apps/desktop/package.json',
          JSON.stringify({ name: 'desktop', version: '1.1.0' }, null, 2),
        );
        writeFile(
          'apps/mobile/package.json',
          JSON.stringify({ name: 'mobile', version: '1.1.0' }, null, 2),
        );
        writeFile(
          'apps/mobile/android/app/build.gradle',
          'defaultConfig {\n    versionCode 5\n    versionName "1.1.0"\n}\n',
        );

        const initial = readWorkspaceVersions(tmpRoot);
        expect(initial).toEqual({
          root: '1.1.0',
          shared: '1.1.0',
          desktop: '1.1.0',
          mobile: '1.1.0',
          androidVersionName: '1.1.0',
          androidVersionCode: 5,
        });

        const result = syncWorkspaceVersions(tmpRoot, '1.2.0', { incrementVersionCode: true });
        expect(result.versionCode).toBe(6);
        expect(result.updatedFiles).toHaveLength(5);

        const after = readWorkspaceVersions(tmpRoot);
        expect(after.root).toBe('1.2.0');
        expect(after.androidVersionName).toBe('1.2.0');
        expect(after.androidVersionCode).toBe(6);

        expect(() => syncWorkspaceVersions(tmpRoot, 'bad')).toThrow(/Invalid target version/);
      } finally {
        fs.rmSync(tmpRoot, { recursive: true, force: true });
      }
    });
  });
});
