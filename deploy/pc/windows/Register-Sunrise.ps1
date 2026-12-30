#Requires -Version 5.1
<#
.SYNOPSIS
Registers local app startup and a STOPPED, MANUAL Cloudflare service.
.DESCRIPTION
Run after Prepare-Sunrise.ps1 and configuration review. This script does not
start the app or tunnel, contact providers, migrate data or certify readiness.
The app is registered for future Windows startup and only binds to loopback.
Public access requires a separate deliberate service start after readiness.
Existing tasks/services with these names are refused, never overwritten.
#>
[CmdletBinding()]
param(
    [string]$ConfigDirectory = (Join-Path ([Environment]::GetFolderPath('CommonApplicationData')) 'SunriseBusinessOS')
)

. (Join-Path $PSScriptRoot 'Sunrise.Common.ps1')
Assert-SunriseAdministrator
Assert-SunriseMachineEnvironment
$config = Resolve-SunrisePath $ConfigDirectory -Kind Directory
$metadataPath = Resolve-SunrisePath (Join-Path $config 'installation.json') -Kind File
$metadata = Read-SunriseJson $metadataPath 'Installation metadata'
if ((Get-SunriseJsonField $metadata 'SchemaVersion') -ne 2) { throw 'Unsupported installation metadata. Follow the offline upgrade guide, then run Prepare from this release.' }
$release = Assert-SunriseRelease ([string](Get-SunriseJsonField $metadata 'AppDirectory')) $PSScriptRoot
$null = Get-SunriseConfigDirectory $config $release.AppDirectory
$executables = Assert-SunriseExecutables ([string](Get-SunriseJsonField $metadata 'NodePath')) ([string](Get-SunriseJsonField $metadata 'CloudflaredPath')) $release.AppDirectory
$origin = Get-SunrisePublicOrigin ([string](Get-SunriseJsonField $metadata 'PublicUrl'))
if ((Get-SunriseJsonField $metadata 'ProjectId') -cne $release.ProjectId -or
    (Get-SunriseJsonField $metadata 'DatabaseId') -cne $release.DatabaseId -or
    -not ([string](Get-SunriseJsonField $metadata 'ConfigDirectory')).Equals($config, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Installation metadata does not match this release and configuration directory.'
}
foreach ($pair in @(
    @('RuntimeEnvPath', 'runtime.env'), @('FirebaseCredentialPath', 'firebase-admin-credentials.json'),
    @('TunnelTokenPath', 'cloudflared.token'), @('LogDirectory', 'logs'), @('FilesDirectory', 'files')
)) {
    $expected = Join-Path $config $pair[1]
    if (-not ([string](Get-SunriseJsonField $metadata $pair[0])).Equals($expected, [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Installation metadata contains a path outside its private configuration directory.'
    }
}
$runtime = Resolve-SunrisePath $metadata.RuntimeEnvPath -Kind File
$firebase = Resolve-SunrisePath $metadata.FirebaseCredentialPath -Kind File
$token = Resolve-SunrisePath $metadata.TunnelTokenPath -Kind File
$logs = Resolve-SunrisePath $metadata.LogDirectory -Kind Directory
$files = Resolve-SunrisePath $metadata.FilesDirectory -Kind Directory
Assert-SunriseFilesVolume $files
Assert-SunriseFirebaseCredential $firebase $release.ProjectId
$null = Read-SunriseTunnelToken $token
$settings = Get-SunriseRuntimeSettings $executables.NodePath $release.AppDirectory $metadataPath

$taskName = 'SunriseBusinessOS'
$serviceName = 'SunriseCloudflared'
if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
    throw 'A SunriseBusinessOS task already exists. It was not changed.'
}
if (Get-Service -Name $serviceName -ErrorAction SilentlyContinue) {
    throw 'A SunriseCloudflared service already exists. It was not changed.'
}

Set-SunrisePrivateAcl $config
foreach ($file in @($metadataPath, $runtime, $firebase, $token)) { Set-SunrisePrivateAcl $file }
Set-SunrisePrivateAcl $logs -LogDirectory
Set-SunriseOriginalsAcl $files
Grant-SunriseReleaseReadOnly $release.AppDirectory

$supervisor = Join-Path $release.AppDirectory 'deploy\pc\windows-supervisor.mjs'
$taskArguments = @($supervisor, '--app-dir', $release.AppDirectory, '--env-file', $runtime, '--log-dir', $logs)
$taskArgumentString = (@($taskArguments | ForEach-Object { ConvertTo-SunriseWindowsArgument $_ }) -join ' ')
$action = New-ScheduledTaskAction -Execute $executables.NodePath -Argument $taskArgumentString -WorkingDirectory $release.AppDirectory
$trigger = New-ScheduledTaskTrigger -AtStartup
$principal = New-ScheduledTaskPrincipal -UserId 'S-1-5-19' -LogonType ServiceAccount -RunLevel Limited
$taskSettings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval ([TimeSpan]::FromMinutes(1)) -MultipleInstances IgnoreNew -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries

# cloudflared's Windows event source is named Cloudflared even for an own-process
# SCM service with a different name. Preserve an existing compatible source.
if ([Diagnostics.EventLog]::SourceExists('Cloudflared')) {
    if ([Diagnostics.EventLog]::LogNameFromSourceName('Cloudflared', '.') -ne 'Application') {
        throw 'The Cloudflared event source belongs to another log. It was not changed.'
    }
} else { [Diagnostics.EventLog]::CreateEventSource('Cloudflared', 'Application') }

$serviceArguments = @($executables.CloudflaredPath, 'tunnel', '--no-autoupdate', 'run', '--token-file', $token)
$binaryPath = (@($serviceArguments | ForEach-Object { ConvertTo-SunriseWindowsArgument $_ }) -join ' ')
$serviceCreated = $false
$taskCreated = $false
try {
    # SERVICE_WIN32_OWN_PROCESS (16). Manual mode prevents publication after reboot.
    $created = Invoke-CimMethod -ClassName Win32_Service -MethodName Create -Arguments @{
        Name = $serviceName
        DisplayName = 'Sunrise Cloudflare Tunnel'
        PathName = $binaryPath
        ServiceType = [uint32]16
        ErrorControl = [uint32]1
        StartMode = 'Manual'
        DesktopInteract = $false
        StartName = 'NT AUTHORITY\LocalService'
    }
    if ($created.ReturnValue -ne 0) { throw 'Windows refused to create the manual tunnel service.' }
    $serviceCreated = $true
    $sc = Join-Path ([Environment]::GetFolderPath('System')) 'sc.exe'
    $recovery = Invoke-SunriseProcess $sc @('failure', $serviceName, 'reset=', '86400', 'actions=', 'restart/60000/restart/60000/restart/60000') $release.AppDirectory
    if ($recovery.ExitCode -ne 0) { throw 'Could not set tunnel service recovery options.' }
    $recoveryFlag = Invoke-SunriseProcess $sc @('failureflag', $serviceName, '1') $release.AppDirectory
    if ($recoveryFlag.ExitCode -ne 0) { throw 'Could not enable tunnel service recovery after failures.' }
    $null = Register-ScheduledTask -TaskName $taskName -TaskPath '\' -Action $action -Trigger $trigger -Principal $principal -Settings $taskSettings -Description 'Sunrise local app; loopback only. Tunnel publication is controlled separately.'
    $taskCreated = $true
    $service = Get-CimInstance -ClassName Win32_Service -Filter "Name='SunriseCloudflared'"
    if ($service.StartMode -ne 'Manual' -or $service.State -ne 'Stopped') {
        throw 'The new tunnel service is not stopped/manual as required.'
    }
} catch {
    # Roll back only objects this invocation created, never an older installation.
    if ($taskCreated) { Unregister-ScheduledTask -TaskName $taskName -TaskPath '\' -Confirm:$false }
    if ($serviceCreated) {
        $ownService = Get-CimInstance -ClassName Win32_Service -Filter "Name='SunriseCloudflared'"
        if ($null -ne $ownService) { $null = Invoke-CimMethod -InputObject $ownService -MethodName Delete }
    }
    throw
}

Write-Host 'Registered SunriseBusinessOS for future Windows startup as LOCAL SERVICE.'
Write-Host ('The app is configured only on http://127.0.0.1:' + $settings.Port + '. It has not been started by this script.')
Write-Host 'Registered SunriseCloudflared as LOCAL SERVICE, stopped, with MANUAL startup.'
Write-Host 'The tunnel will not start on reboot until you deliberately enable automatic startup.'
Write-Host 'After local, Firebase, data migration and login checks pass, follow docs/PC_SELF_HOST.md to publish.'
Write-Host 'No production request, data migration or Windows reboot test was performed.'
