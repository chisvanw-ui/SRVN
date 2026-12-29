# Shared helpers for the Windows 10/11 self-host scripts. No network operations.
#Requires -Version 5.1
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Assert-SunriseAdministrator {
    if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) {
        throw 'These scripts require Windows 10/11.'
    }
    if (-not [Environment]::Is64BitProcess) {
        throw 'Use a 64-bit PowerShell window.'
    }
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw 'Open PowerShell with Run as administrator, then run this script again.'
    }
}

function Resolve-SunrisePath {
    param(
        [Parameter(Mandatory)][string]$Path,
        [ValidateSet('Any', 'File', 'Directory')][string]$Kind = 'Any',
        [switch]$AllowMissing
    )
    # Local drive paths only: reject UNC, device paths, ADS, quotes and control characters.
    if ($Path -notmatch '^[A-Za-z]:[\\/]' -or $Path -match '[\x00-\x1f"*?<>|]' -or $Path.Substring(2).Contains(':')) {
        throw 'Use an absolute local drive path without quotes, wildcards or alternate data streams.'
    }
    foreach ($part in ($Path.Substring(3) -split '[\\/]')) {
        if ($part -and $part -notin @('.', '..') -and $part -match '[. ]$') {
            throw 'Paths with trailing spaces or dots are not supported.'
        }
    }
    $full = [IO.Path]::GetFullPath($Path)
    if ($full.Length -gt 3) { $full = $full.TrimEnd('\', '/') }
    $cursor = $full
    while ($cursor) {
        if (Test-Path -LiteralPath $cursor) {
            $item = Get-Item -LiteralPath $cursor -Force
            if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
                throw 'A selected path or parent is a symlink/junction/reparse point. Use ordinary local paths.'
            }
        }
        $parent = [IO.Directory]::GetParent($cursor)
        if ($null -eq $parent) { break }
        $cursor = $parent.FullName
    }
    $exists = Test-Path -LiteralPath $full
    if (-not $exists -and -not $AllowMissing) { throw "Required $Kind path does not exist: $full" }
    if ($exists) {
        $item = Get-Item -LiteralPath $full -Force
        if ($Kind -eq 'File' -and $item.PSIsContainer) { throw "Expected a file: $full" }
        if ($Kind -eq 'Directory' -and -not $item.PSIsContainer) { throw "Expected a directory: $full" }
    }
    return $full
}

function Test-SunrisePathWithin {
    param([string]$Path, [string]$Directory)
    return $Path.Equals($Directory, [StringComparison]::OrdinalIgnoreCase) -or
        $Path.StartsWith($Directory.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)
}

function Assert-SunriseOrdinaryTree {
    param([Parameter(Mandatory)][string]$Directory)
    $pending = New-Object 'Collections.Generic.Stack[string]'
    $pending.Push($Directory)
    while ($pending.Count -gt 0) {
        $current = $pending.Pop()
        foreach ($item in Get-ChildItem -LiteralPath $current -Force) {
            if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
                throw 'The application/configuration tree contains a symlink, junction or reparse point.'
            }
            if ($item.PSIsContainer) { $pending.Push($item.FullName) }
        }
    }
}

function Read-SunriseJson {
    param([string]$Path, [string]$Label)
    try {
        if ((Get-Item -LiteralPath $Path).Length -gt 1048576) { throw 'Too large' }
        return ([IO.File]::ReadAllText($Path) | ConvertFrom-Json)
    } catch {
        throw "$Label is not a readable JSON object. Its contents have not been printed."
    }
}

function Get-SunriseJsonField {
    param($Object, [string]$Name)
    $property = $Object.PSObject.Properties[$Name]
    if ($null -eq $property) { return $null }
    return $property.Value
}

function Assert-SunriseRelease {
    param([string]$AppDirectory, [string]$ScriptsDirectory)
    $app = Resolve-SunrisePath $AppDirectory -Kind Directory
    if ($app.Length -le 3) { throw 'AppDirectory must be a dedicated release directory, not a drive root.' }
    $scripts = Resolve-SunrisePath $ScriptsDirectory -Kind Directory
    $expected = [IO.Path]::GetFullPath((Join-Path $app 'deploy\pc\windows'))
    if (-not $scripts.Equals($expected, [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Run the scripts belonging to AppDirectory\deploy\pc\windows. Scripts outside the release are refused.'
    }
    foreach ($relative in @(
        'package.json', 'server.ts', 'firebase-applet-config.json', 'dist\index.html',
        'node_modules\firebase-admin\package.json', 'node_modules\dotenv\package.json',
        'scripts\check-production-env.mjs', 'deploy\pc\runtime.env.example',
        'deploy\pc\windows-supervisor.mjs'
    )) {
        $null = Resolve-SunrisePath (Join-Path $app $relative) -Kind File
    }
    foreach ($name in @('.env', '.env.local', '.env.production')) {
        if (Test-Path -LiteralPath (Join-Path $app $name)) {
            throw 'Remove live .env files from the release. Keep runtime secrets only in ConfigDirectory.'
        }
    }
    Assert-SunriseOrdinaryTree $app
    $firebase = Read-SunriseJson (Join-Path $app 'firebase-applet-config.json') 'Firebase public configuration'
    $project = [string](Get-SunriseJsonField $firebase 'projectId')
    $database = [string](Get-SunriseJsonField $firebase 'firestoreDatabaseId')
    if (-not $project -or -not $database) { throw 'The release must declare both Firebase projectId and firestoreDatabaseId.' }
    return [pscustomobject]@{ AppDirectory = $app; ProjectId = $project; DatabaseId = $database }
}

function ConvertTo-SunriseWindowsArgument {
    param([AllowEmptyString()][string]$Value)
    # Windows CommandLineToArgvW/C-runtime quoting; no shell is used.
    $escaped = [regex]::Replace($Value, '(\\*)"', '$1$1\"')
    $escaped = [regex]::Replace($escaped, '(\\+)$', '$1$1')
    return '"' + $escaped + '"'
}

function Invoke-SunriseProcess {
    param(
        [string]$Executable,
        [string[]]$Arguments,
        [string]$WorkingDirectory,
        [int]$TimeoutSeconds = 30
    )
    $info = New-Object Diagnostics.ProcessStartInfo
    $info.FileName = $Executable
    $info.Arguments = (@($Arguments | ForEach-Object { ConvertTo-SunriseWindowsArgument $_ }) -join ' ')
    $info.WorkingDirectory = $WorkingDirectory
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    foreach ($name in @('NODE_OPTIONS', 'NODE_PATH', 'NODE_EXTRA_CA_CERTS', 'SSLKEYLOGFILE')) {
        $info.EnvironmentVariables.Remove($name)
    }
    $process = New-Object Diagnostics.Process
    $process.StartInfo = $info
    try {
        $null = $process.Start()
        $outTask = $process.StandardOutput.ReadToEndAsync()
        $errTask = $process.StandardError.ReadToEndAsync()
        if (-not $process.WaitForExit($TimeoutSeconds * 1000)) {
            $process.Kill()
            $process.WaitForExit()
            throw 'A local prerequisite command timed out.'
        }
        return [pscustomobject]@{
            ExitCode = $process.ExitCode
            Output = $outTask.Result
            ErrorOutput = $errTask.Result
        }
    } finally { $process.Dispose() }
}

function Assert-SunriseExecutables {
    param([string]$NodePath, [string]$CloudflaredPath, [string]$AppDirectory)
    $node = Resolve-SunrisePath $NodePath -Kind File
    $cloudflared = Resolve-SunrisePath $CloudflaredPath -Kind File
    if ([IO.Path]::GetExtension($node) -ine '.exe' -or [IO.Path]::GetExtension($cloudflared) -ine '.exe') {
        throw 'NodePath and CloudflaredPath must point directly to installed .exe files.'
    }
    # LOCAL SERVICE does not inherit the installing user's profile/access.
    # Use machine-wide binaries, e.g. Program Files or an administrator-managed Tools directory.
    $profileSetting = Get-ItemProperty -LiteralPath 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList' -Name ProfilesDirectory
    $profileRoot = [IO.Path]::GetFullPath([Environment]::ExpandEnvironmentVariables($profileSetting.ProfilesDirectory))
    $temporaryRoots = @([IO.Path]::GetTempPath(), (Join-Path ([Environment]::GetFolderPath('Windows')) 'Temp'))
    foreach ($executable in @($node, $cloudflared)) {
        if (Test-SunrisePathWithin $executable $profileRoot) {
            throw 'Use machine-wide Node/cloudflared binaries outside user profiles, AppData and Downloads.'
        }
        foreach ($temporaryRoot in $temporaryRoots) {
            if (Test-SunrisePathWithin $executable ([IO.Path]::GetFullPath($temporaryRoot).TrimEnd('\'))) {
                throw 'Installed service executables must not reside in a temporary directory.'
            }
        }
    }
    $nodeVersion = Invoke-SunriseProcess $node @('--version') $AppDirectory 10
    if ($nodeVersion.ExitCode -ne 0 -or $nodeVersion.Output.Trim() -notmatch '^v24\.\d+\.\d+$') {
        throw 'NodePath must be a working Node.js 24 executable.'
    }
    $tunnelVersion = Invoke-SunriseProcess $cloudflared @('--version') $AppDirectory 10
    if ($tunnelVersion.ExitCode -ne 0 -or $tunnelVersion.Output -notmatch '\bcloudflared version (\d{4}\.\d+\.\d+)\b') {
        throw 'CloudflaredPath did not report a recognizable cloudflared version.'
    }
    if ([version]$Matches[1] -lt [version]'2025.4.0') { throw 'cloudflared 2025.4.0 or newer is required for --token-file.' }
    return [pscustomobject]@{ NodePath = $node; CloudflaredPath = $cloudflared }
}

function Get-SunrisePublicOrigin {
    param([string]$PublicUrl)
    try { $uri = [uri]$PublicUrl } catch { throw 'PublicUrl must be a valid public HTTPS origin.' }
    if (-not $uri.IsAbsoluteUri -or $uri.Scheme -ne 'https' -or -not $uri.IsDefaultPort -or
        $uri.UserInfo -or $uri.Query -or $uri.Fragment -or $uri.AbsolutePath -ne '/' -or
        $uri.HostNameType -ne [UriHostNameType]::Dns -or $uri.IsLoopback) {
        throw 'PublicUrl must be an HTTPS DNS origin without credentials, a path, a port, a query or a fragment.'
    }
    return $uri.GetLeftPart([UriPartial]::Authority)
}

function Get-SunriseConfigDirectory {
    param([string]$ConfigDirectory, [string]$AppDirectory)
    $config = Resolve-SunrisePath $ConfigDirectory -Kind Directory -AllowMissing
    if ($config.Length -le 3 -or (Test-SunrisePathWithin $config $AppDirectory) -or
        (Test-SunrisePathWithin $AppDirectory $config)) {
        throw 'ConfigDirectory must be a separate dedicated directory outside the release, not a drive root or its parent.'
    }
    if (Test-Path -LiteralPath $config) {
        $allowed = @('runtime.env', 'firebase-admin-credentials.json', 'cloudflared.token', 'logs', 'files', 'installation.json')
        foreach ($item in Get-ChildItem -LiteralPath $config -Force) {
            if ($item.Name -notin $allowed) { throw 'ConfigDirectory contains unrelated files. Choose a dedicated private directory.' }
        }
        Assert-SunriseOrdinaryTree $config
    }
    return $config
}

function Set-SunrisePrivateAcl {
    param([string]$Path, [switch]$LogDirectory, [switch]$ServiceWrite)
    $item = Get-Item -LiteralPath $Path -Force
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Refusing to change ACLs on a reparse point.' }
    $administrators = New-Object Security.Principal.SecurityIdentifier('S-1-5-32-544')
    $system = New-Object Security.Principal.SecurityIdentifier('S-1-5-18')
    $localService = New-Object Security.Principal.SecurityIdentifier('S-1-5-19')
    if ($item.PSIsContainer) {
        $acl = New-Object Security.AccessControl.DirectorySecurity
        $inherit = [Security.AccessControl.InheritanceFlags]'ContainerInherit, ObjectInherit'
        $read = [Security.AccessControl.FileSystemRights]::ReadAndExecute
    } else {
        $acl = New-Object Security.AccessControl.FileSecurity
        $inherit = [Security.AccessControl.InheritanceFlags]::None
        $read = [Security.AccessControl.FileSystemRights]::Read
    }
    if ($LogDirectory -or $ServiceWrite) { $read = [Security.AccessControl.FileSystemRights]::Modify }
    $acl.SetOwner($administrators)
    $acl.SetAccessRuleProtection($true, $false)
    foreach ($sid in @($administrators, $system)) {
        $rule = New-Object Security.AccessControl.FileSystemAccessRule(
            $sid, [Security.AccessControl.FileSystemRights]::FullControl, $inherit,
            [Security.AccessControl.PropagationFlags]::None, [Security.AccessControl.AccessControlType]::Allow)
        $acl.AddAccessRule($rule)
    }
    $rule = New-Object Security.AccessControl.FileSystemAccessRule(
        $localService, $read, $inherit, [Security.AccessControl.PropagationFlags]::None,
        [Security.AccessControl.AccessControlType]::Allow)
    $acl.AddAccessRule($rule)
    Set-Acl -LiteralPath $Path -AclObject $acl
}

function Assert-SunriseFilesVolume {
    param([Parameter(Mandatory)][string]$Directory)
    $full = Resolve-SunrisePath $Directory -Kind Directory -AllowMissing
    # The disk store publishes files with NTFS hard links; mapped/network drives
    # and non-NTFS filesystems are not supported for this Windows deployment.
    $volume = Get-Volume -DriveLetter ($full.Substring(0, 1)) -ErrorAction Stop
    if ($null -eq $volume -or $volume.FileSystem -ne 'NTFS') {
        throw 'The private originals directory must be on a local NTFS volume supporting hard links.'
    }
}

function Set-SunriseOriginalsAcl {
    param([Parameter(Mandatory)][string]$Directory)
    $full = Resolve-SunrisePath $Directory -Kind Directory
    Assert-SunriseFilesVolume $full
    Assert-SunriseOrdinaryTree $full
    Set-SunrisePrivateAcl $full -ServiceWrite
    # Remove broad explicit ACLs from restored/existing files as well as applying
    # private inheritance for future uploads. No contents are read or deleted.
    foreach ($item in Get-ChildItem -LiteralPath $full -Force -Recurse) {
        Set-SunrisePrivateAcl $item.FullName -ServiceWrite
    }
}

function Write-SunrisePrivateTextNew {
    param([string]$Path, [string]$Content)
    $null = Resolve-SunrisePath $Path -Kind File -AllowMissing
    $bytes = (New-Object Text.UTF8Encoding($false)).GetBytes($Content)
    $stream = [IO.File]::Open($Path, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
    try { $stream.Write($bytes, 0, $bytes.Length) } finally { $stream.Dispose() }
    Set-SunrisePrivateAcl $Path
}

function Assert-SunriseFirebaseCredential {
    param([string]$Path, [string]$ProjectId)
    $credential = Read-SunriseJson $Path 'Firebase service-account credential'
    if ((Get-SunriseJsonField $credential 'type') -cne 'service_account' -or
        (Get-SunriseJsonField $credential 'project_id') -cne $ProjectId -or
        (Get-SunriseJsonField $credential 'client_email') -isnot [string] -or
        (Get-SunriseJsonField $credential 'private_key') -isnot [string] -or
        [string](Get-SunriseJsonField $credential 'private_key') -notmatch '^-----BEGIN [P]RIVATE KEY-----') {
        throw 'FirebaseCredentialFile must be a service-account JSON for the exact Firebase project in this release.'
    }
}

function Read-SunriseTunnelToken {
    param([string]$Path)
    if ((Get-Item -LiteralPath $Path).Length -gt 16384) { throw 'Tunnel token file is unexpectedly large.' }
    $token = [IO.File]::ReadAllText($Path).Trim()
    if ($token.Length -lt 32 -or $token -notmatch '^[A-Za-z0-9+/_=-]+$') {
        throw 'TunnelTokenFile must contain only the remotely-managed tunnel token, not a command or JSON file.'
    }
    return $token
}

function Import-SunriseSecretFile {
    param([string]$Source, [string]$Destination, [string]$AppDirectory, [string]$ProjectId,
        [ValidateSet('Firebase', 'Tunnel')][string]$Kind)
    if ($Source) {
        $sourcePath = Resolve-SunrisePath $Source -Kind File
        if (Test-SunrisePathWithin $sourcePath $AppDirectory) {
            throw 'Secret input files must already be outside AppDirectory.'
        }
        if ($Kind -eq 'Firebase') {
            Assert-SunriseFirebaseCredential $sourcePath $ProjectId
            $content = [IO.File]::ReadAllText($sourcePath)
        } else { $content = Read-SunriseTunnelToken $sourcePath }
        if (Test-Path -LiteralPath $Destination) {
            $null = Resolve-SunrisePath $Destination -Kind File
            $existing = [IO.File]::ReadAllText($Destination)
            if ($Kind -eq 'Tunnel') { $existing = $existing.Trim() }
            if (-not $existing.Equals($content, [StringComparison]::Ordinal)) {
                throw 'A different secret already exists at the destination. No credential was overwritten.'
            }
        } else { Write-SunrisePrivateTextNew $Destination $content }
        $content = $null
    }
    if (Test-Path -LiteralPath $Destination) {
        $null = Resolve-SunrisePath $Destination -Kind File
        if ($Kind -eq 'Firebase') { Assert-SunriseFirebaseCredential $Destination $ProjectId }
        else { $null = Read-SunriseTunnelToken $Destination }
        Set-SunrisePrivateAcl $Destination
        return $true
    }
    return $false
}

function Set-SunriseEnvEntry {
    param([string]$Text, [string]$Name, [string]$Value)
    if ($Value -match '[\r\n"]') { throw 'A runtime configuration value cannot contain a newline or quote.' }
    $line = $Name + '="' + $Value + '"'
    $pattern = '(?m)^[ \t]*' + [regex]::Escape($Name) + '[ \t]*=.*$'
    if ([regex]::Matches($Text, $pattern).Count -gt 1) { throw 'The runtime template has duplicate keys.' }
    if ([regex]::IsMatch($Text, $pattern)) {
        return [regex]::Replace($Text, $pattern, [Text.RegularExpressions.MatchEvaluator]{ param($match) $line })
    }
    return $Text.TrimEnd() + [Environment]::NewLine + $line + [Environment]::NewLine
}

function Assert-SunriseMachineEnvironment {
    $machine = [Environment]::GetEnvironmentVariables([EnvironmentVariableTarget]::Machine)
    foreach ($name in $machine.Keys) {
        if ($name -in @('NODE_OPTIONS', 'NODE_PATH', 'NODE_EXTRA_CA_CERTS', 'NODE_TLS_REJECT_UNAUTHORIZED', 'SSLKEYLOGFILE') -or
            $name -like 'TUNNEL_*' -or $name -like 'CLOUDFLARED_*') {
            if ($machine[$name]) {
                throw 'A machine-wide Node/cloudflared override is set. Review it before registering these services; it was not changed.'
            }
        }
    }
}

function Get-SunriseRuntimeSettings {
    param([string]$NodePath, [string]$AppDirectory, [string]$MetadataPath)
    # Parse secrets as data, never as shell code or Node startup options.
    # The only output is a few public settings, or fixed error identifiers.
    $program = @'
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
try {
  const m = JSON.parse(readFileSync(process.argv[1], 'utf8'));
  const e = parseEnv(readFileSync(m.RuntimeEnvPath, 'utf8'));
  const bad = [];
  if (e.NODE_ENV !== 'production') bad.push('NODE_ENV');
  if (e.SRVN_LISTEN_HOST !== '127.0.0.1') bad.push('SRVN_LISTEN_HOST');
  if (e.APP_URL !== m.PublicUrl) bad.push('APP_URL');
  if (e.FIREBASE_PROJECT_ID !== m.ProjectId) bad.push('FIREBASE_PROJECT_ID');
  if (e.FIRESTORE_DATABASE_ID !== m.DatabaseId) bad.push('FIRESTORE_DATABASE_ID');
  if (!e.GOOGLE_APPLICATION_CREDENTIALS || path.resolve(e.GOOGLE_APPLICATION_CREDENTIALS).toLowerCase() !== m.FirebaseCredentialPath.toLowerCase()) bad.push('GOOGLE_APPLICATION_CREDENTIALS');
  if (!e.SRVN_FILES_DIR || !m.FilesDirectory || path.resolve(e.SRVN_FILES_DIR).toLowerCase() !== m.FilesDirectory.toLowerCase()) bad.push('SRVN_FILES_DIR');
  const port = Number(e.PORT);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) bad.push('PORT');
  for (const key of Object.keys(e)) {
    if (/^(NODE_|TUNNEL_|CLOUDFLARED_)/.test(key) && key !== 'NODE_ENV') bad.push('STARTUP_OVERRIDE');
    if (['SSLKEYLOGFILE', 'FIRESTORE_EMULATOR_HOST', 'FIREBASE_AUTH_EMULATOR_HOST', 'FIREBASE_EMULATOR_HUB'].includes(key) && e[key]) bad.push('UNSAFE_OVERRIDE');
  }
  const { validateProductionEnvironment } = await import(pathToFileURL(path.join(m.AppDirectory, 'scripts/check-production-env.mjs')));
  const firebase = JSON.parse(readFileSync(path.join(m.AppDirectory, 'firebase-applet-config.json'), 'utf8'));
  if (validateProductionEnvironment(e, firebase, m.AppDirectory).length) bad.push('PRODUCTION_ENVIRONMENT');
  if (bad.length) { console.log([...new Set(bad)].join(', ')); process.exitCode = 1; }
  else console.log(JSON.stringify({ Port: port, PublicUrl: e.APP_URL }));
} catch { console.log('CONFIG_READ_FAILED'); process.exitCode = 1; }
'@
    $result = Invoke-SunriseProcess $NodePath @('--input-type=module', '-e', $program, '--', $MetadataPath) $AppDirectory 30
    if ($result.ExitCode -ne 0) {
        $codes = $result.Output.Trim()
        if ($codes -notmatch '^[A-Z_, ]+$') { $codes = 'CONFIG_READ_FAILED' }
        throw "Runtime configuration validation failed: $codes. No secret values were printed."
    }
    try { return ($result.Output | ConvertFrom-Json) }
    catch { throw 'The local runtime validator returned an unexpected result.' }
}

function Grant-SunriseReleaseReadOnly {
    param([string]$AppDirectory)
    # Change only LOCAL SERVICE entries; keep every other user's existing ACL.
    # Explicit denies also cover write access inherited through broad local groups.
    $icacls = Join-Path ([Environment]::GetFolderPath('System')) 'icacls.exe'
    $grant = Invoke-SunriseProcess $icacls @($AppDirectory, '/grant:r', '*S-1-5-19:(OI)(CI)RX', '/T', '/Q') $AppDirectory 300
    if ($grant.ExitCode -ne 0) { throw 'Could not grant LOCAL SERVICE read/execute access to the release.' }
    # Avoid generic W: deny only explicit mutation bits, leaving SYNCHRONIZE/read usable.
    $deny = Invoke-SunriseProcess $icacls @($AppDirectory, '/deny', '*S-1-5-19:(OI)(CI)(WD,AD,WEA,WA,DE,DC,WDAC,WO)', '/T', '/Q') $AppDirectory 300
    if ($deny.ExitCode -ne 0) { throw 'Could not restrict LOCAL SERVICE to read-only access on the release.' }
}
