# Sunrise on Windows 10/11

Use the prepared release with Node.js 24 and cloudflared 2025.4.0 or newer.
Install both executables in a machine-wide location readable/executable by
LOCAL SERVICE, such as Program Files or an administrator-managed C:\Tools.
Per-user AppData, Downloads, temporary locations, junctions and symlinks are
refused. The scripts do not download or install these programs.

The private originals directory must be on a **local NTFS volume**. The backend
uses a hard link in that directory to publish an immutable file without
overwriting an existing one; FAT/exFAT, network shares and linked directories
are not supported by this Windows deployment. Prepare/Register check the
filesystem with Get-Volume. The actual LOCAL SERVICE write/link behavior still
needs Windows acceptance testing.

Every successful write, including a retry finding an existing `.blob`, verifies
its bytes/checksum and flushes the published file before the service can commit a
Firestore receipt. A retry does not depend on the original writer surviving to
finish that flush. Flush failures remain failures. POSIX also flushes the directory
entry; this implementation has no portable Node directory-fsync equivalent on
Windows. These guarantees do not replace NTFS recovery testing or backups.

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
firebase-admin-credentials.json and cloudflared.token. The files and logs
directories are also private. A random SESSION_SECRET is generated only for a new
runtime.env; existing runtime.env and different existing secrets are not
overwritten.

Prepare creates `ConfigDirectory\files` and sets `SRVN_FILES_DIR` to that
absolute path in a new runtime.env. The directory stays unchanged when the
application release changes. The private parent and runtime secrets grant
LOCAL SERVICE read access; only files/logs grant it Modify access. Prepare
and Register also restrict restored originals recursively. The supervisor
rejects missing/relative paths, symlink/junction ancestors, data inside the
release, or a files directory different from the one beside runtime.env.
Backend production startup requires the directory; it is never implicitly
created under the working directory.

Keep at least 1 GiB free beyond upload staging space. Each file is limited to
10 MiB and at most two uploads run concurrently; these bounds do not replace
disk monitoring. Never copy files, runtime.env or installation.json into a
release or a source ZIP. The packaging commands fail if the configured store
overlaps the source, or recognized private originals/installation metadata are
encountered. A legitimate source directory named files remains allowed.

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
Include an authorized upload/download and checksum comparison after restart
in local acceptance. Verify effective ACLs: the app can create/read originals
but cannot overwrite runtime.env, the Firebase credential or tunnel token.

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

When the supervisor initiates a stop, including recovery after repeated health
failures, it first requests shutdown through the child's inherited IPC channel.
There is no HTTP shutdown endpoint. Node stops accepting new connections, rejects
new requests queued on accepted sockets with 503/no-store/Connection close, and
ends existing SSE streams with their timer/subscriber cleanup. Health requests
that reach the application during this phase receive 503 too.

Existing HTTP responses have up to **20 seconds** to finish. Connections that
become idle after a response finishes are closed, including SSE sockets whose
keep-alive headers were already sent. Repeated IPC shutdown requests do not
extend the deadline. Node closes remaining connections when that deadline expires;
the supervisor has a separate **20 + 5 second** force-kill deadline for an
unresponsive child. An intentional supervisor stop returns 0; a health failure
returns a failure code so Task Scheduler can recover the application.

This is a best-effort HTTP drain. Detached work or backend operations continuing
after the client disconnected are not guaranteed to finish. Windows
`child.kill('SIGTERM')` terminates abruptly, which is why the request uses IPC
before any force-kill fallback; see the
[Node 24 process-signal documentation](https://nodejs.org/download/release/latest-v24.x/docs/api/child_process.html#subprocesskillsignal).
The process regressions ran on Linux with real Node parent/child processes,
including slow responses, SSE, repeat requests and a child ignoring IPC.
They do not certify Windows Task Scheduler, reboot or power-loss behavior.

To stop external access and prevent the tunnel from starting on reboot:

    Stop-Service -Name 'SunriseCloudflared'
    Set-Service -Name 'SunriseCloudflared' -StartupType Manual

To stop the local app and prevent its next automatic startup:

    Disable-ScheduledTask -TaskName 'SunriseBusinessOS'
    Stop-ScheduledTask -TaskName 'SunriseBusinessOS'

These Task Scheduler commands are force-stop controls, not an IPC drain command.
Finish or reconcile outstanding writes before using them. Confirm that the
owned child and listener really stopped; Windows process-tree behavior still
requires acceptance testing. Stopping the tunnel alone does not stop direct
Firestore clients or background jobs.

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

## Upgrade an existing installation while offline

Installation metadata now uses **SchemaVersion 2** and includes FilesDirectory.
Prepare refuses older metadata or a different release instead of silently
changing a live installation. For an existing installation, use this deliberate
offline procedure; a new PC follows the normal Prepare/Register steps above.

1. Keep the old release and its checksum. Stop the tunnel, set it Manual,
   disable/stop the app task using the commands above, and verify the app process
   and listener have stopped. Arrange a maintenance window that also stops
   Firebase clients/jobs from writing; stopping the tunnel alone is insufficient.
2. Take the matching Firestore + private-files backup described below. Copy the
   existing installation.json and task/service configuration to a separate
   administrator-only backup location. Do not put backups inside the release or
   add extra backup files to ConfigDirectory.
3. Build/verify the new release in its own directory. Keep ConfigDirectory and
   its files directory fixed. While all processes remain stopped, edit the
   existing installation.json locally: set SchemaVersion to 2, AppDirectory to
   the verified new release, and FilesDirectory to `<ConfigDirectory>\files`.
   Preserve the actual executable paths, Firebase identifiers, private paths and
   hostname; change them only if intentionally migrating those settings too.
   Keep valid UTF-8 JSON without a byte-order mark.
4. Add `SRVN_FILES_DIR="C:/ProgramData/SunriseBusinessOS/files"` to the existing
   runtime.env, substituting the actual ConfigDirectory. Preserve session and
   provider secrets. Rerun the new release's Prepare with the same paths. It
   validates metadata, creates files if absent, verifies NTFS and reapplies ACLs;
   it does not copy/move originals, alter existing secrets or start a process.
5. Inspect the existing task action and service ImagePath and confirm both belong
   to this installation. Their registered command lines may contain old release
   paths. Remove only the stopped `SunriseBusinessOS` task and stopped
   `SunriseCloudflared` service as part of this upgrade, then run Register from
   the new release. Register intentionally refuses names still registered; wait
   for SCM removal to complete instead of bypassing its checks. Do not remove
   another installation or any private data directory.
6. Start only the local app, repeat the production/data preflight and role-aware
   upload/download/restart checks, then verify external readiness before starting
   the tunnel. Register leaves the recreated tunnel stopped and Manual. Keep
   rollback compatible with the current Firestore/file schema.

Manual metadata edits are configuration changes, not evidence of data readiness.
If any path, checksum, identity or existing service ownership is unclear, keep the
service stopped and resolve that mismatch before registration.

## Back up metadata and originals together

Back up Firestore (including private_files and the business records referencing
those IDs) **and the entire private files directory at the same quiescent point**.
Stop every writer, including direct Firestore clients/jobs, and resolve uncertain
operations before both snapshots; record a shared backup identifier, release/schema
and checksums. Keep backups
private and away from public/downloads/source packages. A source ZIP is not a
business-data backup.

Restore both parts into an isolated compatible installation on NTFS, reapply the
private ACLs, and verify references, checksums and access rules before use.
Do not pair an old bytes directory with newer metadata. Lost legacy originals
cannot be recovered from metadata alone; re-upload from a surviving original.
Committed orphan bytes are retained for administrator review, with no automatic
deletion by age. Preserve unresolved partial/orphan data in private backups until
retention/recovery is reviewed. A tested backup/restore and a real reboot are
release acceptance requirements; neither has been executed on the user's PC.

See docs/PC_SELF_HOST.md for the complete rollout and rollback procedure.
