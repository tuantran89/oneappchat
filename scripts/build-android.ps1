param(
  [Parameter(Mandatory = $false)]
  [ValidateSet("apk-debug", "apk-release", "aab-playstore", "all")]
  [string]$Target = "apk-debug",

  [string]$SdkRoot = "D:\Android\Sdk",
  [string]$GradleHome = "D:\Android\.gradle",
  [string]$JdkHome = "C:\Program Files\Java\jdk-17.0.4.1"
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

Write-Host "[OneChat Android Build] Target: $Target"

if (-not (Test-Path (Join-Path $JdkHome "bin\java.exe"))) {
  throw "JDK 17 not found at '$JdkHome'."
}
if (-not (Test-Path $SdkRoot)) {
  throw "Android SDK not found at '$SdkRoot'. Run scripts/setup-android-sdk.ps1 first."
}

$env:JAVA_HOME = $JdkHome
$env:ANDROID_HOME = $SdkRoot
$env:ANDROID_SDK_ROOT = $SdkRoot
$env:GRADLE_USER_HOME = $GradleHome
$env:PATH = "$JdkHome\bin;$SdkRoot\platform-tools;$env:PATH"

New-Item -ItemType Directory -Force -Path $GradleHome | Out-Null

$repoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$mobileDir = Join-Path $repoRoot "apps\mobile"
$androidDir = Join-Path $mobileDir "android"
$distDir = Join-Path $mobileDir "dist"
$publicAssetsDir = Join-Path $androidDir "app\src\main\assets\public"
$releaseOutDir = Join-Path $mobileDir "release"
$pkgVersion = (Get-Content (Join-Path $mobileDir "package.json") -Raw | ConvertFrom-Json).version

# Ensure local.properties points to D:\Android\Sdk
$escapedSdk = $SdkRoot.Replace("\", "\\").Replace(":", "\:")
$localPropsPath = Join-Path $androidDir "local.properties"
Set-Content -Path $localPropsPath -Value "sdk.dir=$escapedSdk" -Encoding ASCII

# Sync web assets from apps/mobile/dist into Android assets/public
if (Test-Path (Join-Path $distDir "index.html")) {
  Write-Host "[OneChat Android Build] Copying web assets from $distDir to $publicAssetsDir ..."
  New-Item -ItemType Directory -Force -Path $publicAssetsDir | Out-Null
  Get-ChildItem -Path $publicAssetsDir -Force |
    Where-Object { $_.Name -notin @("cordova.js", "cordova_plugins.js", "plugins") } |
    Remove-Item -Recurse -Force
  Copy-Item -Path (Join-Path $distDir "*") -Destination $publicAssetsDir -Recurse -Force
} else {
  Write-Host "[OneChat Android Build] Notice: $distDir\index.html not found yet; using existing assets/public."
}

$gradleTasks = @()
switch ($Target) {
  "apk-debug" {
    $gradleTasks = @("assembleSideloadDebug")
  }
  "apk-release" {
    $gradleTasks = @("assembleSideloadRelease")
  }
  "aab-playstore" {
    $gradleTasks = @("bundlePlaystoreRelease")
  }
  "all" {
    $gradleTasks = @("assembleSideloadDebug", "assembleSideloadRelease", "bundlePlaystoreRelease")
  }
}

Push-Location $androidDir
try {
  Write-Host "[OneChat Android Build] Running .\gradlew.bat --no-daemon $($gradleTasks -join ' ') ..."
  & .\gradlew.bat --no-daemon @gradleTasks
  if ($LASTEXITCODE -ne 0) {
    throw "Gradle build failed with exit code $LASTEXITCODE."
  }
} finally {
  Pop-Location
}

New-Item -ItemType Directory -Force -Path $releaseOutDir | Out-Null
$producedArtifacts = @()

function Copy-BuildArtifact {
  param(
    [string]$SearchDir,
    [string]$Filter,
    [string]$DestFileName
  )

  if (-not (Test-Path $SearchDir)) {
    throw "Expected Gradle output directory not found: $SearchDir"
  }
  $found = Get-ChildItem -Path $SearchDir -Filter $Filter -File -Recurse |
    Sort-Object LastWriteTime -Descending |
    Select-Object -First 1

  if (-not $found) {
    throw "No artifact matching '$Filter' found inside '$SearchDir'."
  }

  $destPath = Join-Path $releaseOutDir $DestFileName
  Copy-Item -Path $found.FullName -Destination $destPath -Force
  $sizeMb = [Math]::Round(($found.Length / 1MB), 2)
  Write-Host ("[OneChat Android Build] Artifact ready: {0} ({1:N2} MB)" -f $destPath, $sizeMb)
  return [PSCustomObject]@{
    Path   = $destPath
    SizeMB = $sizeMb
  }
}

if ($Target -in @("apk-debug", "all")) {
  $producedArtifacts += Copy-BuildArtifact `
    -SearchDir (Join-Path $androidDir "app\build\outputs\apk\sideload\debug") `
    -Filter "*.apk" `
    -DestFileName "OneChatApp-$pkgVersion-debug.apk"
}

if ($Target -in @("apk-release", "all")) {
  $producedArtifacts += Copy-BuildArtifact `
    -SearchDir (Join-Path $androidDir "app\build\outputs\apk\sideload\release") `
    -Filter "*.apk" `
    -DestFileName "OneChatApp-$pkgVersion-release.apk"
}

if ($Target -in @("aab-playstore", "all")) {
  $producedArtifacts += Copy-BuildArtifact `
    -SearchDir (Join-Path $androidDir "app\build\outputs\bundle\playstoreRelease") `
    -Filter "*.aab" `
    -DestFileName "OneChatApp-$pkgVersion-playstore.aab"
}

Write-Host "[OneChat Android Build] Completed $($producedArtifacts.Count) artifact(s) successfully."
