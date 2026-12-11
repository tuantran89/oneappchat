# Automated Build, Release Notes & GitHub Releases

OneChatApp ships with both a **local TypeScript release CLI** (`scripts/release.ts` and `scripts/release-notes.ts`) and **GitHub Actions workflows** (`.github/workflows/release.yml` and `.github/workflows/ci.yml`) to automate version bumping, changelog/release-notes generation, local or CI packaging, and GitHub Release publishing.

## Workflows & Scripts

| Component | Path | Purpose |
| --- | --- | --- |
| **Release CLI** | `scripts/release.ts` (`pnpm release`) | Syncs versions across all 5 files, generates `CHANGELOG.md` + `docs/releases/v<ver>.md`, optionally builds Windows/Android locally, commits, tags, and pushes to trigger GitHub Release |
| **Release Notes CLI** | `scripts/release-notes.ts` (`pnpm release:notes`) | Parses Conventional Commits since the last `v*` tag, merges optional custom highlights, updates `CHANGELOG.md`, and builds GitHub Release Markdown |
| **CI Workflow** | `.github/workflows/ci.yml` | Runs `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` on pushes and PRs to `main` |
| **Release Workflow** | `.github/workflows/release.yml` | Validates versions, runs quality gate, builds Windows (`.exe`) + Android (`.apk` / `.aab`), generates release notes + `SHA256SUMS.txt`, and publishes a GitHub Release |

## Quick Examples

### 1. Preview a Release (Dry Run)

Preview version alignment, generated release notes from Git commits, and planned Git commands without modifying any files:

```powershell
pnpm release:dry
pnpm release -- --bump minor --dry-run
```

### 2. Generate Release Notes & Update `CHANGELOG.md` Only

```powershell
# Print auto-generated release notes for the current version
pnpm release:notes

# Generate notes with a custom highlight, save docs/releases/v1.1.0.md, and update CHANGELOG.md
pnpm release:notes -- --notes "Added Phone Account Linking & improved Android mobile mode" --save-release-doc --update-changelog
```

### 3. One-Command Automated Release to GitHub

```powershell
# Release the current version (e.g. 1.1.0): verify -> generate notes -> commit -> tag -> push
pnpm release -- --publish --notes "Added Phone Account Linking & Microsoft Teams SSO"

# Or bump patch/minor/major automatically (syncs all package.json + build.gradle versionCode)
pnpm release -- --bump patch --publish
pnpm release -- --bump minor --publish
pnpm release -- --version 1.2.0-beta.1 --publish
```

When `--push` or `--publish` pushes the tag `v<version>` to GitHub, `.github/workflows/release.yml` automatically builds Windows + Android installers and publishes the GitHub Release using your generated release notes (including any curated `docs/releases/v<version>.md` highlights).

### 4. Automated Local Packaging + Release Notes

If you also want to package installers locally on your Windows machine in the same command:

```powershell
# Verify, generate release notes, and build Windows NSIS + Portable locally
pnpm release -- --build-win

# Build Windows + Android APK/AAB locally as well
pnpm release -- --build-all
```

### CLI Options Reference (`pnpm release -- [options]`)

| Flag | Description |
| --- | --- |
| `--version <X.Y.Z>` | Set an explicit SemVer version across the monorepo |
| `--bump <patch\|minor\|major>` | Increment the current version and bump Android `versionCode` |
| `--notes "<text>"` | Add a custom highlight summary at the top of the release notes |
| `--notes-file <path>` | Read custom Markdown highlights from a file |
| `--no-changelog` | Skip updating `CHANGELOG.md` |
| `--no-save-notes` | Skip writing `docs/releases/v<version>.md` |
| `--build-win` | Run `pnpm package:win` locally |
| `--build-android` | Run `pnpm mobile:apk:release` and `pnpm mobile:aab:playstore` locally |
| `--build-all` | Run both Windows and Android local builds |
| `--skip-checks` | Skip `pnpm lint`, `pnpm typecheck`, and `pnpm test` |
| `--commit` | Stage release files and commit `chore(release): v<version>` |
| `--tag` | Create annotated Git tag `v<version>` containing the release notes |
| `--push` | Push current branch and tag to `origin` |
| `--publish` | Shorthand for `--commit --tag --push` |
| `--dry-run` | Print version plan and release notes without writing files or running Git/build commands |

## Published Release Assets

Every GitHub Release run attaches:

1. `OneChatApp-Setup-<version>-x64.exe` — Windows x64 NSIS installer.
2. `OneChatApp-Portable-<version>-x64.exe` — Windows x64 standalone portable executable.
3. `OneChatApp-<version>-release.apk` — Android sideload APK (`sideload` flavor, API 26–35).
4. `OneChatApp-<version>-playstore.aab` — Google Play Store App Bundle (`playstore` flavor; optional on manual dispatch).
5. `SHA256SUMS.txt` — SHA-256 checksums for all published binaries.

## Manual GitHub Actions Trigger (`workflow_dispatch`)

You can also trigger a release from **GitHub → Actions → Release → Run workflow** with optional inputs (`tag`, `draft`, `prerelease`, `include_aab`, `skip_tests`).

## Configuring Android Release Signing (Optional Secrets)

Out of the box, Android builds succeed using the debug signing fallback in `apps/mobile/android/app/build.gradle`. For production sideload APKs and Google Play Store uploads, configure these four repository secrets under **GitHub → Settings → Secrets and variables → Actions**:

| Secret Name | Description |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | Base64-encoded `.jks` / `.keystore` file |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore password |
| `ANDROID_KEY_ALIAS` | Signing key alias (for example, `upload`) |
| `ANDROID_KEY_PASSWORD` | Signing key password |

### Encode Your Keystore to Base64

On Windows PowerShell:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("D:\Android\keystores\onechat-upload.jks")) | Set-Clipboard
```

On macOS / Linux:

```bash
base64 -w 0 /path/to/onechat-upload.jks
```

## Verifying Downloaded Checksums

```powershell
# Windows PowerShell
Get-FileHash .\OneChatApp-Setup-1.1.0-x64.exe -Algorithm SHA256
```

```bash
# macOS / Linux
sha256sum -c SHA256SUMS.txt
```
