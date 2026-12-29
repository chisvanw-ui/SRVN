#Requires -Version 5.1
<#
.SYNOPSIS
Prepares private local configuration. Does not register or start tasks/services.
.DESCRIPTION
Run from the built Windows release in an elevated PowerShell window.
Only file paths are accepted for Firebase and Cloudflare secrets.
No downloads, package installs, DNS edits, provider requests or migrations occur.
Existing runtime.env and existing different credentials are never overwritten.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$AppDirectory,
    [Parameter(Mandatory)][string]$NodePath,
    [Parameter(Mandatory)][string]$CloudflaredPath,
    [string]$ConfigDirectory = (Join-Path ([Environment]::GetFolderPath('CommonApplicationData')) 'SunriseBusinessOS'),
    [string]$PublicUrl = 'https://os.sunrisevnlog.com',
    [string]$FirebaseCredentialFile,
    [string]$TunnelTokenFile
)

. (Join-Path $PSScriptRoot 'Sunrise.Common.ps1')
Assert-SunriseAdministrator
$release = Assert-SunriseRelease $AppDirectory $PSScriptRoot
$executables = Assert-SunriseExecutables $NodePath $CloudflaredPath $release.AppDirectory
$origin = Get-SunrisePublicOrigin $PublicUrl
$config = Get-SunriseConfigDirectory $ConfigDirectory $release.AppDirectory
Assert-SunriseMachineEnvironment

$paths = [ordered]@{
    SchemaVersion = 1
    AppDirectory = $release.AppDirectory
    NodePath = $executables.NodePath
    CloudflaredPath = $executables.CloudflaredPath
    ConfigDirectory = $config
    PublicUrl = $origin
    ProjectId = $release.ProjectId
    DatabaseId = $release.DatabaseId
    RuntimeEnvPath = (Join-Path $config 'runtime.env')
    FirebaseCredentialPath = (Join-Path $config 'firebase-admin-credentials.json')
    TunnelTokenPath = (Join-Path $config 'cloudflared.token')
    LogDirectory = (Join-Path $config 'logs')
}
$metadataPath = Join-Path $config 'installation.json'
if (Test-Path -LiteralPath $metadataPath) {
    $existing = Read-SunriseJson $metadataPath 'Existing installation metadata'
    foreach ($name in $paths.Keys) {
        if ([string](Get-SunriseJsonField $existing $name) -cne [string]$paths[$name]) {
            throw 'This ConfigDirectory belongs to a different release or configuration. No installation metadata was overwritten.'
        }
    }
}

if (-not (Test-Path -LiteralPath $config)) { $null = New-Item -ItemType Directory -Path $config }
Set-SunrisePrivateAcl $config
if (-not (Test-Path -LiteralPath $paths.LogDirectory)) { $null = New-Item -ItemType Directory -Path $paths.LogDirectory }
Set-SunrisePrivateAcl $paths.LogDirectory -LogDirectory
if (-not (Test-Path -LiteralPath $metadataPath)) {
    Write-SunrisePrivateTextNew $metadataPath ($paths | ConvertTo-Json -Depth 3)
} else { Set-SunrisePrivateAcl $metadataPath }

$hasFirebase = Import-SunriseSecretFile -Source $FirebaseCredentialFile -Destination $paths.FirebaseCredentialPath -AppDirectory $release.AppDirectory -ProjectId $release.ProjectId -Kind Firebase
$hasTunnel = Import-SunriseSecretFile -Source $TunnelTokenFile -Destination $paths.TunnelTokenPath -AppDirectory $release.AppDirectory -ProjectId $release.ProjectId -Kind Tunnel

if (-not (Test-Path -LiteralPath $paths.RuntimeEnvPath)) {
    $text = [IO.File]::ReadAllText((Join-Path $release.AppDirectory 'deploy\pc\runtime.env.example'))
    $random = New-Object byte[] 32
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($random) } finally { $rng.Dispose() }
    $secret = [BitConverter]::ToString($random).Replace('-', '').ToLowerInvariant()
    $entries = [ordered]@{
        NODE_ENV = 'production'
        SRVN_LISTEN_HOST = '127.0.0.1'
        PORT = '8080'
        APP_URL = $origin
        FIREBASE_PROJECT_ID = $release.ProjectId
        FIRESTORE_DATABASE_ID = $release.DatabaseId
        GOOGLE_APPLICATION_CREDENTIALS = $paths.FirebaseCredentialPath.Replace('\', '/')
        SESSION_SECRET = $secret
        ENABLE_QA_LOGIN = 'false'
        QA_DEMO_PASSWORD = ''
    }
    foreach ($name in $entries.Keys) { $text = Set-SunriseEnvEntry $text $name $entries[$name] }
    Write-SunrisePrivateTextNew $paths.RuntimeEnvPath $text
    $text = $null
    $secret = $null
    [Array]::Clear($random, 0, $random.Length)
} else {
    $null = Resolve-SunrisePath $paths.RuntimeEnvPath -Kind File
    Set-SunrisePrivateAcl $paths.RuntimeEnvPath
}

Write-Host 'Private configuration prepared. No task or service has been registered or started.'
Write-Host ('Configuration directory: ' + $config)
Write-Host 'Existing runtime.env was preserved; a new file receives a random SESSION_SECRET once.'
if (-not $hasFirebase) { Write-Warning 'Firebase credentials are still missing. Rerun Prepare with -FirebaseCredentialFile pointing to a private file.' }
if (-not $hasTunnel) { Write-Warning 'Cloudflare token is still missing. Rerun Prepare with -TunnelTokenFile pointing to a private file.' }
Write-Host 'Review runtime.env and the migration/readiness steps in docs/PC_SELF_HOST.md before registration.'
Write-Host 'No provider connectivity, permissions, migrated data or Windows startup behavior has been verified.'
