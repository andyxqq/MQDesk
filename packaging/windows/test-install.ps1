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
$staging = New-Item -ItemType Directory -Path "$env:RUNNER_TEMP/Update staging"
$env:MQDESK_SETUP = (Copy-Item "$release/MQDesk-$version-Setup-x64.exe" $staging -PassThru).FullName
$env:MQDESK_HASH = (Get-FileHash $env:MQDESK_SETUP).Hash.ToLowerInvariant()
$env:MQDESK_APP = "$dir\MQDesk.exe"
$env:MQDESK_DATA_DIR = "$env:RUNNER_TEMP/Update test data"
$env:MQDESK_READY_FILE = "$env:RUNNER_TEMP/update-ready"
$env:MQDESK_UPDATE_TEST = '1'
$parent = Start-Process powershell.exe -ArgumentList '-NoProfile -Command Start-Sleep -Seconds 3' -PassThru
$env:MQDESK_PARENT = $parent.Id
$script = Get-Content -Raw packaging/windows/update.ps1
& powershell.exe -NoProfile -NonInteractive -Command $script
if ($LASTEXITCODE -or !$parent.HasExited -or (Test-Path $staging)) { throw 'Update handoff failed' }
$deadline = (Get-Date).AddSeconds(45)
while (!(Test-Path $env:MQDESK_READY_FILE)) {
    if ((Get-Date) -gt $deadline) { throw 'Updated desktop did not become ready' }
    Start-Sleep -Milliseconds 250
}
$desktop = Get-Process MQDesk | Where-Object Path -eq $env:MQDESK_APP
if (!$desktop) { throw 'Updated desktop did not restart from the install directory' }
$desktop.Kill()
$desktop.WaitForExit()
if ((Get-ItemProperty $key).DisplayVersion -ne $version -or !(Test-Path "$dir/unins000.exe")) { throw 'Upgrade failed' }
if ((Get-FileHash "$dir/MQDesk.exe").Hash -ne (Get-FileHash "$standalone/MQDesk.exe").Hash) { throw 'Payload mismatch' }
Invoke-Installer "$dir/unins000.exe" ''
if ((Test-Path $key) -or (Test-Path "$dir/MQDesk.exe")) { throw 'Uninstall failed' }
if ((Get-Content $db) -ne 'preserve this fixture') { throw 'User data changed' }
