param(
  [string]$SdkRoot = "D:\Android\Sdk",
  [string]$GradleHome = "D:\Android\.gradle",
  [string]$JdkHome = "C:\Program Files\Java\jdk-17.0.4.1"
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

Write-Host "[OneChat Android Setup] Verifying JDK 17 at $JdkHome ..."
if (-not (Test-Path (Join-Path $JdkHome "bin\java.exe"))) {
  throw "JDK 17 not found at '$JdkHome'. Please install JDK 17 or pass -JdkHome."
}

$env:JAVA_HOME = $JdkHome
$env:ANDROID_HOME = $SdkRoot
$env:ANDROID_SDK_ROOT = $SdkRoot
$env:GRADLE_USER_HOME = $GradleHome
$env:PATH = "$JdkHome\bin;$SdkRoot\cmdline-tools\latest\bin;$SdkRoot\platform-tools;$env:PATH"

New-Item -ItemType Directory -Force -Path $SdkRoot | Out-Null
New-Item -ItemType Directory -Force -Path $GradleHome | Out-Null

$sdkManager = Join-Path $SdkRoot "cmdline-tools\latest\bin\sdkmanager.bat"
if (-not (Test-Path $sdkManager)) {
  $zipUrl = "https://dl.google.com/android/repository/commandlinetools-win-11076708_latest.zip"
  $tempDir = Join-Path $SdkRoot "_tmp_cmdline"
  $zipPath = Join-Path $tempDir "cmdline-tools.zip"

  if (Test-Path $tempDir) {
    Remove-Item -Recurse -Force $tempDir
  }
  New-Item -ItemType Directory -Force -Path $tempDir | Out-Null

  Write-Host "[OneChat Android Setup] Downloading Android Command-Line Tools to $zipPath ..."
  & curl.exe -fSL --retry 3 -o $zipPath $zipUrl
  if ($LASTEXITCODE -ne 0) {
    throw "Failed to download Android command-line tools from $zipUrl"
  }

  Write-Host "[OneChat Android Setup] Extracting command-line tools ..."
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [System.IO.Compression.ZipFile]::ExtractToDirectory($zipPath, $tempDir)

  $cmdlineParent = Join-Path $SdkRoot "cmdline-tools"
  $latestDir = Join-Path $cmdlineParent "latest"
  New-Item -ItemType Directory -Force -Path $cmdlineParent | Out-Null
  if (Test-Path $latestDir) {
    Remove-Item -Recurse -Force $latestDir
  }
  Move-Item -Path (Join-Path $tempDir "cmdline-tools") -Destination $latestDir
  Remove-Item -Recurse -Force $tempDir
}

Write-Host "[OneChat Android Setup] Accepting Android SDK licenses ..."
$yesInput = ("y`r`n" * 30)
$yesInput | & $sdkManager --sdk_root="$SdkRoot" --licenses | Out-Null

Write-Host "[OneChat Android Setup] Installing platform-tools, platforms;android-35, build-tools;35.0.0 ..."
$yesInput | & $sdkManager --sdk_root="$SdkRoot" "platform-tools" "platforms;android-35" "build-tools;35.0.0"
if ($LASTEXITCODE -ne 0) {
  throw "sdkmanager failed installing Android SDK packages."
}

$mobileAndroidDir = Join-Path $PSScriptRoot "..\apps\mobile\android"
if (Test-Path $mobileAndroidDir) {
  $escapedSdk = $SdkRoot.Replace("\", "\\").Replace(":", "\:")
  Set-Content -Path (Join-Path $mobileAndroidDir "local.properties") -Value "sdk.dir=$escapedSdk" -Encoding ASCII
  Write-Host "[OneChat Android Setup] Wrote local.properties to $mobileAndroidDir"
}

Write-Host "[OneChat Android Setup] Android SDK ready at $SdkRoot (Gradle cache: $GradleHome)"
