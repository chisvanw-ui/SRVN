# Sunrise on Windows 10/11

Use the prepared release with Node.js 24 and cloudflared 2025.4.0 or newer.
Install both executables in a machine-wide location readable/executable by
LOCAL SERVICE, such as Program Files or an administrator-managed C:\Tools.
Per-user AppData, Downloads, temporary locations, junctions and symlinks are
refused. The scripts do not download or install these programs.

Run PowerShell **as administrator** from this release. If the runtime ZIP
includes dist, install its production dependencies using the main guide;
do not run Vite preview or a development server for public access.

## 1. Prepare private configuration

Choose a release directory and a separate private configuration directory.
Pass paths to existing private credential files, never secret values:

    $app = 'C:\Sunrise\app'
    $private = 'C:\ProgramData\SunriseBusinessOS'
    & "$app\deploy\pc\windows\Prepare-Sunrise.ps1" -AppDirectory $app -NodePath 'C:\Program Files\nodejs\node.exe' -CloudflaredPath 'C:\Program Files\cloudflared\cloudflared.exe' -ConfigDirectory $private -FirebaseCredentialFile 'C:\PrivateTransfer\firebase-admin-credentials.json' -TunnelTokenFile 'C:\PrivateTransfer\cloudflared.token'

The two credential-file parameters may be omitted while preparing an
incomplete configuration. Rerun Prepare with their paths when available.
Secrets remain outside the release as runtime.env,
firebase-admin-credentials.json and cloudflared.token. The logs directory
is also private. A random SESSION_SECRET is generated only for a new
runtime.env; existing runtime.env and different existing secrets are not
overwritten.

Prepare does not register or start anything. Review the private runtime.env
and the Firebase project/database and migration instructions in
docs/PC_SELF_HOST.md. Do not upload the private directory or print its contents.

## 2. Register, then check the local app

After reviewing the prepared configuration:

    & "$app\deploy\pc\windows\Register-Sunrise.ps1" -ConfigDirectory $private

Registration checks local structure only; it does not prove provider access,
data migration, staff authorization or production readiness.
It refuses existing tasks/services with the installation names.

The SunriseBusinessOS scheduled task uses LOCAL SERVICE, an AtStartup
trigger, no execution time limit, no overlapping instances, and up to 999
restart attempts at one-minute intervals. It starts the supervisor which
runs the Express server in production on 127.0.0.1. The supervisor owns
bounded application logs. Neither process is started by Register.

Start only the local application when ready to test it:

    Start-ScheduledTask -TaskName 'SunriseBusinessOS'
    Get-ScheduledTask -TaskName 'SunriseBusinessOS'
    Get-ScheduledTaskInfo -TaskName 'SunriseBusinessOS'
    Invoke-RestMethod 'http://127.0.0.1:8080/api/health'

If PORT was deliberately changed in runtime.env, use that port for the
local check and tunnel route. Perform the Firebase/data/login checks in the
main guide; the health endpoint alone is not evidence of migrated data.

## 3. Publish only after readiness

SunriseCloudflared is initially **stopped with Manual startup**. Rebooting
the PC will not start that tunnel. Its service command contains a token-file
path, never the token value. The Cloudflared event-log source is used by
the upstream binary even though the dedicated SCM service is named
SunriseCloudflared.

Configure the named tunnel route for os.sunrisevnlog.com to
http://127.0.0.1:8080, complete the access/authentication and data checks in
the main guide, then deliberately enable publication:

    Set-Service -Name 'SunriseCloudflared' -StartupType Automatic
    Start-Service -Name 'SunriseCloudflared'
    Get-Service -Name 'SunriseCloudflared'

These commands publish the configured tunnel. They are intentionally not
part of Prepare or Register. No additional approval flag or local marker
can certify readiness.

## Stop and verify recovery

To stop external access and prevent the tunnel from starting on reboot:

    Stop-Service -Name 'SunriseCloudflared'
    Set-Service -Name 'SunriseCloudflared' -StartupType Manual

To stop the local app and prevent its next automatic startup:

    Disable-ScheduledTask -TaskName 'SunriseBusinessOS'
    Stop-ScheduledTask -TaskName 'SunriseBusinessOS'

Before future startup, re-enable the task:

    Enable-ScheduledTask -TaskName 'SunriseBusinessOS'

Test a real Windows reboot without interactive sign-in, network recovery,
task/service failure recovery and stop/start behavior before relying on
unattended operation. Confirm the app port is closed after stopping; do not
kill all node.exe processes, because unrelated applications may use Node.
This package was statically reviewed in a non-Windows environment;
PowerShell execution, effective LOCAL SERVICE ACLs, custom-name
cloudflared SCM behavior and process-tree termination remain Windows
acceptance checks.

See docs/PC_SELF_HOST.md for the complete rollout and rollback procedure.
