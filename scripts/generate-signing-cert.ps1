<#
.SYNOPSIS
  Generates a self-signed Windows Authenticode Code Signing certificate for OneChatApp.

.DESCRIPTION
  Creates an RSA-3072 / SHA-256 Code Signing certificate (CN=OneChatApp, EKU 1.3.6.1.5.5.7.3.3,
  3-year validity) in Cert:\CurrentUser\My, exports:
    - Private key archive (.pfx, gitignored) to apps/desktop/certs/onechatapp-codesign.pfx
    - Public certificate (.cer, public key only) to apps/desktop/certs/onechatapp-codesign.cer
    - Local signing env file (.env.signing.local, gitignored) with certificate path and generated password

  NEVER prints passwords or raw base64 PFX data to stdout.
#>
[CmdletBinding()]
param(
  [string]$Subject = 'CN=OneChatApp',
  [int]$ValidityYears = 3,
  [int]$KeyLength = 3072,
  [string]$CertDir = '',
  [string]$EnvFile = '',
  [switch]$TrustCurrentUser,
  [switch]$TrustRoot,
  [switch]$UploadGitHubSecrets,
  [string]$GitHubRepo = 'tuantran89/oneappchat',
  [switch]$Force
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

function New-RandomPassword {
  param([int]$Length = 32)
  $alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
  $bytes = New-Object byte[] ($Length * 2)
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try {
    $rng.GetBytes($bytes)
  } finally {
    $rng.Dispose()
  }
  $chars = New-Object char[] $Length
  for ($i = 0; $i -lt $Length; $i++) {
    $val = ([uint16]$bytes[$i * 2] -shl 8) -bor $bytes[$i * 2 + 1]
    $chars[$i] = $alphabet[$val % $alphabet.Length]
  }
  return -join $chars
}

function Test-IsAdministrator {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = New-Object Security.Principal.WindowsPrincipal($identity)
  return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
if ([string]::IsNullOrWhiteSpace($CertDir)) {
  $CertDir = Join-Path $repoRoot 'apps\desktop\certs'
}
if ([string]::IsNullOrWhiteSpace($EnvFile)) {
  $EnvFile = Join-Path $repoRoot '.env.signing.local'
}

$pfxPath = Join-Path $CertDir 'onechatapp-codesign.pfx'
$cerPath = Join-Path $CertDir 'onechatapp-codesign.cer'

if ((Test-Path -LiteralPath $pfxPath) -and (-not $Force)) {
  throw "Signing PFX already exists at '$pfxPath'. Re-run with -Force to regenerate."
}

New-Item -ItemType Directory -Force -Path $CertDir | Out-Null

$notBefore = (Get-Date).AddMinutes(-5)
$notAfter = (Get-Date).AddYears($ValidityYears)

Write-Host "[OneChat Signing] Generating self-signed Code Signing certificate ($Subject, RSA-$KeyLength, SHA256, ${ValidityYears}y)..."

$cert = New-SelfSignedCertificate `
  -Type CodeSigningCert `
  -Subject $Subject `
  -FriendlyName 'OneChatApp Code Signing (Self-Signed)' `
  -KeyAlgorithm RSA `
  -KeyLength $KeyLength `
  -HashAlgorithm SHA256 `
  -KeyUsage DigitalSignature `
  -KeyExportPolicy Exportable `
  -NotBefore $notBefore `
  -NotAfter $notAfter `
  -CertStoreLocation 'Cert:\CurrentUser\My' `
  -TextExtension @('2.5.29.37={text}1.3.6.1.5.5.7.3.3')

$passwordPlain = New-RandomPassword -Length 32
$passwordSecure = ConvertTo-SecureString -String $passwordPlain -Force -AsPlainText

try {
  # Export PFX with TripleDES_SHA1 so both Windows CryptoAPI/PowerShell and Go pkcs12 (app-builder) can parse it.
  $exportParams = @{
    Cert = $cert
    FilePath = $pfxPath
    Password = $passwordSecure
    Force = $true
  }
  if ((Get-Command Export-PfxCertificate).Parameters.ContainsKey('CryptoAlgorithmOption')) {
    $exportParams['CryptoAlgorithmOption'] = 'TripleDES_SHA1'
  }
  Export-PfxCertificate @exportParams | Out-Null

  # Export public certificate only (.cer)
  Export-Certificate -Cert $cert -FilePath $cerPath -Type CERT -Force | Out-Null

  # Write gitignored local signing env file (never print secret values)
  $envLines = @(
    '# Auto-generated local Windows code signing configuration (gitignored - NEVER commit)'
    "WIN_CSC_LINK=$pfxPath"
    "WIN_CSC_KEY_PASSWORD=$passwordPlain"
    "CSC_LINK=$pfxPath"
    "CSC_KEY_PASSWORD=$passwordPlain"
  )
  [System.IO.File]::WriteAllLines($EnvFile, $envLines, (New-Object System.Text.UTF8Encoding($false)))

  Write-Host "[OneChat Signing] Certificate generated successfully."
  Write-Host "  Subject:    $($cert.Subject)"
  Write-Host "  Thumbprint: $($cert.Thumbprint)"
  Write-Host "  NotBefore:  $($cert.NotBefore.ToString('u'))"
  Write-Host "  NotAfter:   $($cert.NotAfter.ToString('u'))"
  Write-Host "  EKU:        $(($cert.EnhancedKeyUsageList | ForEach-Object { $_.ObjectId }) -join ', ')"
  Write-Host "  PFX (gitignored): $pfxPath"
  Write-Host "  CER (public key): $cerPath"
  Write-Host "  Env (gitignored): $EnvFile"

  if ($TrustCurrentUser) {
    try {
      Import-Certificate -FilePath $cerPath -CertStoreLocation 'Cert:\CurrentUser\TrustedPublisher' | Out-Null
      Write-Host '[OneChat Signing] Imported public cert into Cert:\CurrentUser\TrustedPublisher.'
    } catch {
      Write-Warning "[OneChat Signing] Could not import into Cert:\CurrentUser\TrustedPublisher: $($_.Exception.Message)"
    }

    if ($TrustRoot -or (Test-IsAdministrator)) {
      try {
        Import-Certificate -FilePath $cerPath -CertStoreLocation 'Cert:\CurrentUser\Root' | Out-Null
        Write-Host '[OneChat Signing] Imported public cert into Cert:\CurrentUser\Root.'
      } catch {
        Write-Warning "[OneChat Signing] Could not import into Cert:\CurrentUser\Root: $($_.Exception.Message)"
      }
    } else {
      Write-Host '[OneChat Signing] Skipping Cert:\CurrentUser\Root in non-elevated session (Windows requires interactive OS confirmation for Root CA trust).'
      Write-Host "  To trust locally (shows Windows confirmation dialog), run:"
      Write-Host "    Import-Certificate -FilePath `"$cerPath`" -CertStoreLocation Cert:\CurrentUser\Root"
    }
  }

  if ($UploadGitHubSecrets) {
    if (-not (Get-Command gh -ErrorAction SilentlyContinue)) {
      throw 'GitHub CLI (gh) is not installed or not on PATH.'
    }
    $pfxBytes = [System.IO.File]::ReadAllBytes($pfxPath)
    $pfxBase64 = [System.Convert]::ToBase64String($pfxBytes)
    try {
      $pfxBase64 | gh secret set CSC_LINK -R $GitHubRepo
      if ($LASTEXITCODE -ne 0) {
        throw "Failed to set GitHub Actions secret CSC_LINK on $GitHubRepo."
      }
      $passwordPlain | gh secret set CSC_KEY_PASSWORD -R $GitHubRepo
      if ($LASTEXITCODE -ne 0) {
        throw "Failed to set GitHub Actions secret CSC_KEY_PASSWORD on $GitHubRepo."
      }
      Write-Host "[OneChat Signing] Configured GitHub Actions secrets CSC_LINK and CSC_KEY_PASSWORD on $GitHubRepo."
    } finally {
      $pfxBase64 = $null
      $pfxBytes = $null
    }
  }
} finally {
  $passwordPlain = $null
  $passwordSecure.Dispose()
}
