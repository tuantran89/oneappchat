<#
.SYNOPSIS
  Signs Windows PE executables (.exe/.dll) with Authenticode SHA-256 + RFC 3161 timestamp.

.DESCRIPTION
  Resolves certificate configuration in priority order:
    1. Explicit -PfxPath / -PfxBase64 and -Password parameters
    2. Environment variables: WIN_CSC_LINK / CSC_LINK (file path or base64 PFX)
       and WIN_CSC_KEY_PASSWORD / CSC_KEY_PASSWORD
    3. Local gitignored .env.signing.local at repository root

  If no certificate is configured, exits 0 with a clear skip message (unless -Strict is set).
  Uses Windows SDK signtool.exe (RFC 3161 /tr + /td sha256) when available, and falls back
  cleanly to PowerShell Set-AuthenticodeSignature (-HashAlgorithm SHA256).
#>
[CmdletBinding()]
param(
  [Parameter(ValueFromRemainingArguments = $true)]
  [string[]]$FilePath = @(),

  [string]$PfxPath = '',
  [string]$PfxBase64 = '',
  [string]$Password = '',
  [string]$TimestampServer = 'http://timestamp.digicert.com',
  [string]$Description = 'OneChatApp',
  [switch]$NoTimestamp,
  [switch]$Strict
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path

function Read-DotEnvFile {
  param([string]$Path)
  $map = @{}
  if (-not (Test-Path -LiteralPath $Path)) {
    return $map
  }
  foreach ($rawLine in (Get-Content -LiteralPath $Path)) {
    $line = $rawLine.Trim()
    if ([string]::IsNullOrWhiteSpace($line) -or $line.StartsWith('#')) {
      continue
    }
    $idx = $line.IndexOf('=')
    if ($idx -le 0) {
      continue
    }
    $key = $line.Substring(0, $idx).Trim()
    $val = $line.Substring($idx + 1).Trim()
    if (($val.StartsWith('"') -and $val.EndsWith('"')) -or ($val.StartsWith("'") -and $val.EndsWith("'"))) {
      $val = $val.Substring(1, $val.Length - 2)
    }
    $map[$key] = $val
  }
  return $map
}

function Find-SignTool {
  if (-not [string]::IsNullOrWhiteSpace($env:SIGNTOOL_PATH) -and (Test-Path -LiteralPath $env:SIGNTOOL_PATH)) {
    return $env:SIGNTOOL_PATH
  }
  $kitsRoot = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10\bin'
  if (Test-Path -LiteralPath $kitsRoot) {
    $candidates = Get-ChildItem -Path $kitsRoot -Recurse -Filter 'signtool.exe' -ErrorAction SilentlyContinue |
      Where-Object { $_.FullName -match '\\x64\\signtool\.exe$' } |
      Sort-Object FullName -Descending
    if ($candidates -and $candidates.Count -gt 0) {
      return $candidates[0].FullName
    }
  }
  $onPath = Get-Command signtool.exe -ErrorAction SilentlyContinue
  if ($onPath) {
    return $onPath.Source
  }
  return $null
}

function Resolve-SigningCredentials {
  $localEnv = Read-DotEnvFile -Path (Join-Path $repoRoot '.env.signing.local')

  $link = ''
  if (-not [string]::IsNullOrWhiteSpace($PfxPath)) {
    $link = $PfxPath
  } elseif (-not [string]::IsNullOrWhiteSpace($PfxBase64)) {
    $link = $PfxBase64
  } elseif (-not [string]::IsNullOrWhiteSpace($env:WIN_CSC_LINK)) {
    $link = $env:WIN_CSC_LINK
  } elseif (-not [string]::IsNullOrWhiteSpace($env:CSC_LINK)) {
    $link = $env:CSC_LINK
  } elseif ($localEnv.ContainsKey('WIN_CSC_LINK') -and -not [string]::IsNullOrWhiteSpace($localEnv['WIN_CSC_LINK'])) {
    $link = $localEnv['WIN_CSC_LINK']
  } elseif ($localEnv.ContainsKey('CSC_LINK') -and -not [string]::IsNullOrWhiteSpace($localEnv['CSC_LINK'])) {
    $link = $localEnv['CSC_LINK']
  }

  $pass = ''
  if (-not [string]::IsNullOrWhiteSpace($Password)) {
    $pass = $Password
  } elseif (-not [string]::IsNullOrWhiteSpace($env:WIN_CSC_KEY_PASSWORD)) {
    $pass = $env:WIN_CSC_KEY_PASSWORD
  } elseif (-not [string]::IsNullOrWhiteSpace($env:CSC_KEY_PASSWORD)) {
    $pass = $env:CSC_KEY_PASSWORD
  } elseif ($localEnv.ContainsKey('WIN_CSC_KEY_PASSWORD') -and -not [string]::IsNullOrWhiteSpace($localEnv['WIN_CSC_KEY_PASSWORD'])) {
    $pass = $localEnv['WIN_CSC_KEY_PASSWORD']
  } elseif ($localEnv.ContainsKey('CSC_KEY_PASSWORD') -and -not [string]::IsNullOrWhiteSpace($localEnv['CSC_KEY_PASSWORD'])) {
    $pass = $localEnv['CSC_KEY_PASSWORD']
  }

  if ([string]::IsNullOrWhiteSpace($link)) {
    return $null
  }

  $trimmed = $link.Trim()
  $resolvedPath = $null
  $isTemp = $false

  # Check if $trimmed is a file path (absolute, relative to cwd, or relative to repo root)
  if ($trimmed.StartsWith('file://')) {
    $candidate = ([System.Uri]$trimmed).LocalPath
    if (Test-Path -LiteralPath $candidate) {
      $resolvedPath = (Resolve-Path -LiteralPath $candidate).Path
    }
  } elseif ($trimmed.Length -lt 260 -and ($trimmed -notmatch '[\r\n]')) {
    if (Test-Path -LiteralPath $trimmed) {
      $resolvedPath = (Resolve-Path -LiteralPath $trimmed).Path
    } else {
      $repoCandidate = Join-Path $repoRoot $trimmed
      if (Test-Path -LiteralPath $repoCandidate) {
        $resolvedPath = (Resolve-Path -LiteralPath $repoCandidate).Path
      }
    }
  }

  if (-not $resolvedPath) {
    # Treat as base64-encoded PFX
    $cleanB64 = ($trimmed -replace '\s+', '')
    try {
      $bytes = [System.Convert]::FromBase64String($cleanB64)
    } catch {
      throw 'Signing certificate link is neither an existing PFX file path nor valid base64 data.'
    }
    $tempFile = Join-Path ([System.IO.Path]::GetTempPath()) ("onechat-sign-" + [System.Guid]::NewGuid().ToString('N') + '.pfx')
    [System.IO.File]::WriteAllBytes($tempFile, $bytes)
    $resolvedPath = $tempFile
    $isTemp = $true
  }

  return @{
    PfxPath = $resolvedPath
    Password = $pass
    IsTemp = $isTemp
  }
}

function Invoke-SignWithSignTool {
  param(
    [string]$SignToolExe,
    [string]$TargetFile,
    [string]$ResolvedPfx,
    [string]$CertPassword,
    [string]$TsUrl,
    [bool]$SkipTimestamp
  )

  $baseArgs = @('sign', '/f', $ResolvedPfx, '/fd', 'sha256', '/d', $Description)
  if (-not [string]::IsNullOrEmpty($CertPassword)) {
    $baseArgs += @('/p', $CertPassword)
  }

  $maxAttempts = 5
  for ($attempt = 1; $attempt -le $maxAttempts; $attempt++) {
    $args = @() + $baseArgs
    if (-not $SkipTimestamp) {
      $args += @('/tr', $TsUrl, '/td', 'sha256')
    }
    $args += $TargetFile

    # Windows PowerShell 5.1 turns native stderr redirected via 2>&1 into a terminating
    # RemoteException when $ErrorActionPreference is 'Stop', bypassing the retry loop.
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
      $output = & $SignToolExe @args 2>&1
      $exitCode = $LASTEXITCODE
    } finally {
      $ErrorActionPreference = $prevEap
    }
    if ($exitCode -eq 0) {
      return
    }

    if ($attempt -lt $maxAttempts) {
      Write-Warning "[OneChat Signing] signtool attempt $attempt failed for '$(Split-Path $TargetFile -Leaf)' (exit $exitCode); retrying in 2s..."
      Start-Sleep -Seconds 2
    } else {
      $joined = ($output | Out-String).Trim()
      throw "signtool.exe failed signing '$TargetFile' (exit $exitCode): $joined"
    }
  }
}

function Invoke-SignWithPowerShell {
  param(
    [string]$TargetFile,
    [System.Security.Cryptography.X509Certificates.X509Certificate2]$Cert,
    [string]$TsUrl,
    [bool]$SkipTimestamp
  )

  $maxAttempts = if ($SkipTimestamp) { 1 } else { 3 }
  for ($attempt = 1; $attempt -le $maxAttempts; $attempt++) {
    $signParams = @{
      FilePath = $TargetFile
      Certificate = $Cert
      HashAlgorithm = 'SHA256'
      IncludeChain = 'All'
    }
    if (-not $SkipTimestamp) {
      $signParams['TimestampServer'] = $TsUrl
    }

    $result = Set-AuthenticodeSignature @signParams
    # Note: Status='UnknownError' occurs normally when signing with a self-signed cert whose root
    # is not installed in CurrentUser\Root. Verify that the signature itself was embedded cleanly.
    if ($result.SignerCertificate -ne $null -and $result.Status -notin @('HashMismatch', 'NotSigned', 'NotSupportedFileFormat')) {
      if ($SkipTimestamp -or $result.TimeStamperCertificate -ne $null) {
        return $result
      }
      if ($attempt -lt $maxAttempts) {
        Write-Warning "[OneChat Signing] Timestamp not attached on attempt $attempt for '$(Split-Path $TargetFile -Leaf)'; retrying in 2s..."
        Start-Sleep -Seconds 2
        continue
      }
      return $result
    }

    if ($attempt -lt $maxAttempts) {
      Write-Warning "[OneChat Signing] Set-AuthenticodeSignature attempt $attempt returned '$($result.Status)' ($($result.StatusMessage)); retrying in 2s..."
      Start-Sleep -Seconds 2
    } else {
      throw "Set-AuthenticodeSignature failed for '$TargetFile': $($result.Status) - $($result.StatusMessage)"
    }
  }
}

# Resolve target files
$targets = New-Object System.Collections.Generic.List[string]
if ($FilePath.Count -gt 0) {
  foreach ($item in $FilePath) {
    if ([string]::IsNullOrWhiteSpace($item)) {
      continue
    }
    if (-not (Test-Path -LiteralPath $item)) {
      throw "Target binary not found for signing: '$item'"
    }
    $targets.Add((Resolve-Path -LiteralPath $item).Path)
  }
} else {
  $releaseDir = Join-Path $repoRoot 'apps\desktop\release'
  $unpackedExe = Join-Path $releaseDir 'win-unpacked\OneChatApp.exe'
  if (Test-Path -LiteralPath $unpackedExe) {
    $targets.Add((Resolve-Path -LiteralPath $unpackedExe).Path)
  }
  if (Test-Path -LiteralPath $releaseDir) {
    Get-ChildItem -Path $releaseDir -Filter 'OneChatApp-Setup-*.exe' -File -ErrorAction SilentlyContinue |
      ForEach-Object { $targets.Add($_.FullName) }
    Get-ChildItem -Path $releaseDir -Filter 'OneChatApp-Portable-*.exe' -File -ErrorAction SilentlyContinue |
      ForEach-Object { $targets.Add($_.FullName) }
  }
}

if ($targets.Count -eq 0) {
  Write-Host '[OneChat Signing] No target Windows executables found to sign.'
  exit 0
}

$creds = Resolve-SigningCredentials
if ($null -eq $creds) {
  $msg = '[OneChat Signing] Skipping Windows code signing: no signing certificate configured (set WIN_CSC_LINK/CSC_LINK + password or create .env.signing.local).'
  if ($Strict) {
    throw $msg
  }
  Write-Host $msg
  exit 0
}

$skipTs = $NoTimestamp.IsPresent -or ($env:ELECTRON_BUILDER_OFFLINE -eq 'true')
$signTool = Find-SignTool
$loadedCert = $null

try {
  if ($signTool) {
    Write-Host "[OneChat Signing] Using signtool.exe ($signTool)"
  } else {
    Write-Host '[OneChat Signing] Using PowerShell Set-AuthenticodeSignature (SHA256)'
    $flags = [System.Security.Cryptography.X509Certificates.X509KeyStorageFlags]::UserKeySet -bor `
             [System.Security.Cryptography.X509Certificates.X509KeyStorageFlags]::PersistKeySet
    $loadedCert = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2(
      $creds.PfxPath,
      $creds.Password,
      $flags
    )
    if (-not $loadedCert.HasPrivateKey) {
      throw 'Loaded signing PFX does not contain a private key.'
    }
  }

  foreach ($target in $targets) {
    $leaf = Split-Path -Path $target -Leaf
    if ($signTool) {
      Invoke-SignWithSignTool `
        -SignToolExe $signTool `
        -TargetFile $target `
        -ResolvedPfx $creds.PfxPath `
        -CertPassword $creds.Password `
        -TsUrl $TimestampServer `
        -SkipTimestamp $skipTs
    } else {
      Invoke-SignWithPowerShell `
        -TargetFile $target `
        -Cert $loadedCert `
        -TsUrl $TimestampServer `
        -SkipTimestamp $skipTs | Out-Null
    }

    $verify = Get-AuthenticodeSignature -LiteralPath $target
    if ($null -eq $verify.SignerCertificate -or $verify.Status -in @('HashMismatch', 'NotSigned', 'NotSupportedFileFormat')) {
      throw "Post-sign verification failed for '$target': $($verify.Status) - $($verify.StatusMessage)"
    }
    $tsInfo = if ($verify.TimeStamperCertificate) { $verify.TimeStamperCertificate.Subject } else { 'none' }
    Write-Host "[OneChat Signing] Signed $leaf | Status=$($verify.Status) | Signer=$($verify.SignerCertificate.Subject) | Timestamp=$tsInfo"
  }
} finally {
  if ($loadedCert) {
    $loadedCert.Reset()
    $loadedCert.Dispose()
  }
  if ($creds -and $creds.IsTemp -and (Test-Path -LiteralPath $creds.PfxPath)) {
    Remove-Item -LiteralPath $creds.PfxPath -Force -ErrorAction SilentlyContinue
  }
}
