# Run only on disposable GitHub-hosted Windows runners, never on a user's profile.
param([Parameter(Mandatory)][string]$Compiler)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_KIND -ne 'github-hosted') {
    throw 'Requires an isolated GitHub-hosted runner.'
}
$version = (Get-Content -Raw frontend/package.json | ConvertFrom-Json).version
$dir = Join-Path $env:RUNNER_TEMP 'MQDesk upgrade test'
$data = Join-Path $env:LOCALAPPDATA 'MQDesk'
$key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\andyxqq.MQDesk_is1'
$db = Join-Path $data 'mqdesk.sqlite3'
# WebView2 can create the profile directory before the installer runs.
foreach ($path in $key, $db, $dir) {
    if (Test-Path $path) { throw "Unexpected existing install or database at $path" }
}
function Invoke-Installer($Path, $Options) {
    Write-Host "Running $Path"
    $result = Start-Process -FilePath $Path -Wait -PassThru -ArgumentList "/VERYSILENT /SUPPRESSMSGBOXES /NORESTART $Options"
    if ($result.ExitCode) { throw "$Path failed with exit code $($result.ExitCode)" }
}
$release = 'build/release'
foreach ($line in Get-Content "$release/SHA256SUMS.txt") {
    $hash, $name = $line -split '  ', 2
    if ((Get-FileHash "$release/$name").Hash -ne $hash) { throw "Invalid checksum for $name" }
}
$standalone = Join-Path $env:RUNNER_TEMP 'Standalone'
Expand-Archive "$release/MQDesk-$version-Standalone-x64.zip" $standalone
foreach ($file in 'MQDesk.exe','LICENSE','THIRD_PARTY_NOTICES.md') {
    if (!(Test-Path "$standalone/$file")) { throw "Missing $file" }
}
if ((Get-Item "$standalone/MQDesk.exe").VersionInfo.ProductVersion -ne $version) { throw 'Invalid EXE version' }
# Exercise previous-directory reuse with an older installer version and the same payload.
& $Compiler '/DAppVersion=0.0.0' "/O$env:RUNNER_TEMP" 'packaging/windows/MQDesk.iss'
if ($LASTEXITCODE) { throw 'Fixture compilation failed' }
Invoke-Installer "$env:RUNNER_TEMP/MQDesk-0.0.0-Setup-x64.exe" "/LANG=english /DIR=`"$dir`" /TASKS=desktopicon"
if (!(Test-Path "$dir/MQDesk.exe") -or !(Test-Path $key)) { throw 'First install failed' }
New-Item -ItemType Directory -Force $data | Out-Null
Set-Content $db 'preserve this fixture'
# Exercise the same Windows PowerShell handoff as the installed desktop.
$env:MQDESK_DATA_DIR = "$env:RUNNER_TEMP/Update test data"
New-Item -ItemType Directory $env:MQDESK_DATA_DIR | Out-Null
$env:MQDESK_DB = Join-Path $env:MQDESK_DATA_DIR 'mqdesk.sqlite3'
$env:MQDESK_UPDATE_TEST = '1'
$updateScript = (Resolve-Path packaging/windows/update.ps1).Path
function Invoke-Update($Folder, $Payload, $ExpectedError = '', [switch]$Tamper) {
    Write-Host "Testing update from $Payload in $Folder (expected error: '$ExpectedError')"
    $staging = New-Item -ItemType Directory -Path "$env:RUNNER_TEMP/Update staging"
    $env:MQDESK_SETUP = (Copy-Item $Payload $staging -PassThru).FullName
    $env:MQDESK_HASH = (Get-FileHash $env:MQDESK_SETUP).Hash.ToLowerInvariant()
    if ($Tamper) { [IO.File]::AppendAllText($env:MQDESK_SETUP, 'tampered') }
    $env:MQDESK_APP = Join-Path $Folder 'MQDesk.exe'
    $env:MQDESK_PORTABLE = [IO.Path]::GetExtension($Payload) -eq '.zip'
    $parent = Start-Process powershell.exe -ArgumentList '-NoProfile -Command Start-Sleep -Seconds 2' -PassThru
    $env:MQDESK_PARENT = $parent.Id
    # Wait only for PowerShell. The restarted desktop must stay alive for the check below.
    $log = Join-Path $env:RUNNER_TEMP "update-$($parent.Id)"
    $updater = Start-Process powershell.exe -PassThru `
        -ArgumentList "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$updateScript`"" `
        -RedirectStandardOutput "$log.out" -RedirectStandardError "$log.err"
    if (!$updater.WaitForExit(120000)) {
        $updater.Kill($true)
        Get-Content "$log.out", "$log.err"
        throw "Update timed out after 120 seconds: $Payload"
    }
    $output = Get-Content "$log.out", "$log.err"
    if (!$parent.HasExited -or (Test-Path $staging)) { throw 'Update handoff failed' }
    if ($ExpectedError) {
        if (!$updater.ExitCode -or (($output -join ' ') -replace '\s+', ' ') -notmatch $ExpectedError) { throw "Unexpected result: $output" }
        return
    }
    if ($updater.ExitCode) { throw "Update failed: $output" }
    Write-Host "Checking restart of $env:MQDESK_APP"
    $desktop = Get-Process MQDesk | Where-Object Path -eq $env:MQDESK_APP
    if (!$desktop) { throw 'Updated desktop did not restart from the install directory' }
    $desktop.Kill()
    $desktop.WaitForExit()
}
Set-Content "$env:MQDESK_DB.pre-update" 'snapshot'
Invoke-Update $dir "$release/MQDesk-$version-Setup-x64.exe"
Set-Content "$standalone/keep.txt" 'keep'
Set-Content "$standalone/LICENSE" 'previous'
Invoke-Update $standalone "$release/MQDesk-$version-Standalone-x64.zip"
if ((Get-FileHash "$standalone/LICENSE").Hash -ne (Get-FileHash LICENSE).Hash) { throw 'Portable update failed' }

if ((Get-ItemProperty $key).DisplayVersion -ne $version -or !(Test-Path "$dir/unins000.exe")) { throw 'Upgrade failed' }
if ((Get-FileHash "$dir/MQDesk.exe").Hash -ne (Get-FileHash "$standalone/MQDesk.exe").Hash) { throw 'Payload mismatch' }
# Exit without signalling readiness. The restored executable records its environment.
$fixture = New-Item -ItemType Directory "$env:RUNNER_TEMP/Failed update"
$source = Join-Path $env:RUNNER_TEMP 'desktop.cs'
@'
using System;
using System.IO;
class Desktop {
    static void Main() {
        if (Environment.GetEnvironmentVariable("MQDESK_READY_FILE") == null)
            File.WriteAllText("restarted", Environment.GetEnvironmentVariable("MQDESK_DATA_DIR"));
    }
}
'@ | Set-Content $source
& "$env:WINDIR/Microsoft.NET/Framework64/v4.0.30319/csc.exe" /nologo "/out:$standalone/MQDesk.exe" $source
if ($LASTEXITCODE) { throw 'Desktop fixture compilation failed' }
Copy-Item "$env:WINDIR/System32/where.exe" "$fixture/MQDesk.exe"
Set-Content "$fixture/LICENSE" 'bad'
Set-Content "$fixture/THIRD_PARTY_NOTICES.md" 'bad'
$bad = "$env:RUNNER_TEMP/bad.zip"
Compress-Archive "$fixture/*" $bad
$before = Get-ChildItem -File $standalone | Get-FileHash
Set-Content "$fixture/keep.txt" 'unexpected'
$extra = "$env:RUNNER_TEMP/extra.zip"
Compress-Archive "$fixture/*" $extra
Invoke-Update $standalone $extra 'Checksum mismatch' -Tamper
Invoke-Update $standalone $extra 'Unexpected standalone contents'
Set-Content $env:MQDESK_DB 'failed'
Set-Content "$env:MQDESK_DB-wal" 'wal'
Set-Content "$env:MQDESK_DB-shm" 'shm'
$busy = [IO.File]::OpenRead($env:MQDESK_DB)
try { Invoke-Update $standalone $bad 'Recovery stopped' } finally { $busy.Dispose() }
if ((Get-Content $env:MQDESK_DB) -ne 'failed' -or (Get-Content "$env:MQDESK_DB-wal") -ne 'wal') { throw 'Busy database changed' }
Invoke-Update $standalone $bad 'Previous desktop restarted'
$deadline = (Get-Date).AddSeconds(10)
while (!(Test-Path "$standalone/restarted") -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 100 }
if ((Get-Content "$standalone/restarted") -ne $env:MQDESK_DATA_DIR) { throw 'Restart environment changed' }
foreach ($item in $before) {
    if ((Get-FileHash $item.Path).Hash -ne $item.Hash) { throw "Rollback changed $($item.Path)" }
}
if ((Get-Content $env:MQDESK_DB) -ne 'snapshot' -or (Test-Path "$env:MQDESK_DB-wal") -or (Test-Path "$env:MQDESK_DB-shm")) { throw 'SQLite rollback failed' }
Invoke-Installer "$dir/unins000.exe" ''
if ((Test-Path $key) -or (Test-Path "$dir/MQDesk.exe")) { throw 'Uninstall failed' }
if ((Get-Content $db) -ne 'preserve this fixture') { throw 'User data changed' }
