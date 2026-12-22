$ErrorActionPreference = 'Stop'
$file = $env:MQDESK_SETUP
$app = $env:MQDESK_APP
$db = $env:MQDESK_DB
$portable = $env:MQDESK_PORTABLE -eq 'true'
$dir = [IO.Path]::GetDirectoryName($app)
$id = [Guid]::NewGuid().ToString('N')
$work = Join-Path $dir ('.mqdesk-update-' + $id)
$ready = Join-Path ([IO.Path]::GetDirectoryName($file)) ('ready-' + $id)
$names = 'MQDesk.exe','LICENSE','THIRD_PARTY_NOTICES.md'

function Assert-Idle {
  try { $mutex = [Threading.Mutex]::OpenExisting('Local\MQDesk.Desktop') }
  catch [Threading.WaitHandleCannotBeOpenedException] { return }
  $mutex.Dispose()
  throw 'Another MQDesk instance is running'
}

function Start-Desktop([bool]$probe) {
  $info = New-Object Diagnostics.ProcessStartInfo
  $info.FileName = $app
  $info.WorkingDirectory = $dir
  $info.UseShellExecute = $false
  foreach ($key in 'SETUP','APP','PARENT','HASH','DB','PORTABLE','READY_FILE','UPDATE_TEST') {
    $info.EnvironmentVariables.Remove('MQDESK_' + $key)
  }
  if ($probe) { $info.EnvironmentVariables['MQDESK_READY_FILE'] = $ready }
  return [Diagnostics.Process]::Start($info)
}

function Restore-Database {
  # Keep the failed database and its matching sidecars together for recovery.
  $failed = $db + '.failed-' + $id
  $copy = $db + '.restore-' + $id
  [IO.File]::Copy($db + '.pre-update', $copy)
  $moved = @()
  try {
    # Deny writers while detaching WAL. SQLite handles also deny delete sharing.
    $guard = [IO.File]::Open($db, 'Open', 'ReadWrite', [IO.FileShare]'Read, Delete')
    try {
      Assert-Idle
      foreach ($suffix in '-wal','-shm','-journal') {
        if ([IO.File]::Exists($db + $suffix)) {
          [IO.File]::Move($db + $suffix, $failed + $suffix)
          $moved += $suffix
        }
      }
      [IO.File]::Replace($copy, $db, $failed)
    } finally { $guard.Dispose() }
  } catch {
    foreach ($suffix in $moved) { [IO.File]::Move($failed + $suffix, $db + $suffix) }
    throw
  } finally { [IO.File]::Delete($copy) }
}

$changed = @()
$launch = $false
$keep = $false
try {
  $parent = Get-Process -Id $env:MQDESK_PARENT -ErrorAction SilentlyContinue
  if ($parent -and !$parent.WaitForExit(60000)) { throw 'MQDesk is still running' }
  Assert-Idle
  $snapshot = [IO.File]::OpenRead($db + '.pre-update')
  $lock = [IO.File]::OpenRead($file)
  try {
    # Get-FileHash may be unavailable in the Windows PowerShell child process.
    $sha256 = [Security.Cryptography.SHA256]::Create()
    try { $hash = [BitConverter]::ToString($sha256.ComputeHash($lock)).Replace('-', '') }
    finally { $sha256.Dispose() }
    if ($hash -ne $env:MQDESK_HASH) { throw 'Checksum mismatch' }
    [IO.Directory]::CreateDirectory($work) | Out-Null
    if ($portable) {
      Add-Type -AssemblyName System.IO.Compression.FileSystem
      $zip = [IO.Compression.ZipFile]::OpenRead($file)
      try {
        if ($zip.Entries.Count -ne $names.Count) { throw 'Unexpected standalone contents' }
        foreach ($name in $names) {
          $entry = $zip.GetEntry($name)
          if (!$entry -or !$entry.Length) { throw ('Invalid standalone entry: ' + $name) }
          [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, (Join-Path $work $name))
        }
      } finally { $zip.Dispose() }
    }
    Assert-Idle
    foreach ($name in $names) {
      $target = Join-Path $dir $name
      $backup = Join-Path $work ($name + '.old')
      if (Test-Path -LiteralPath $target) {
        if ((Get-Item -LiteralPath $target -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Unexpected link in application directory' }
        if (!$portable) { [IO.File]::Copy($target, $backup) }
      }
    }
    if ($portable) {
      foreach ($name in $names) {
        $target = Join-Path $dir $name
        $source = Join-Path $work $name
        if ([IO.File]::Exists($target)) { [IO.File]::Replace($source, $target, (Join-Path $work ($name + '.old'))) }
        else { [IO.File]::Move($source, $target) }
        $changed += $name
      }
    } else {
      $argsLine = '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /SP- /DIR=' + [char]34 + $dir + [char]34
      $setup = Start-Process -FilePath $file -ArgumentList $argsLine -PassThru -Wait
      if ($setup.ExitCode -ne 0) { throw ('Setup exit code ' + $setup.ExitCode) }
      $changed = $names
    }
  } finally { $lock.Dispose() }
  Assert-Idle
  $launch = $true
  $child = Start-Desktop $true
  $timer = [Diagnostics.Stopwatch]::StartNew()
  while (![IO.File]::Exists($ready)) {
    if ($child.WaitForExit(200)) { throw 'Updated desktop exited before ready' }
    if ($timer.Elapsed.TotalSeconds -ge 60) {
      $child.Kill()
      $child.WaitForExit()
      throw 'Updated desktop startup timed out'
    }
  }
} catch {
  $message = $_.Exception.Message
  if ($changed.Count) {
    $keep = $true
    try {
      if ($child -and !$child.HasExited) { throw 'Updated process still running' }
      Assert-Idle
      foreach ($name in $changed) {
        $target = Join-Path $dir $name
        $backup = Join-Path $work ($name + '.old')
        if ([IO.File]::Exists($backup)) { [IO.File]::Replace($backup, $target, (Join-Path $work ($name + '.failed'))) }
        else { [IO.File]::Delete($target) }
      }
      if ($launch) { Restore-Database }
      Assert-Idle
      Start-Desktop $false | Out-Null
      $keep = $false
      $message += ' Previous desktop restarted.'
    } catch { $message += ' Recovery stopped: ' + $_.Exception.Message + ' Backups: ' + $work }
  }
  if ($env:MQDESK_UPDATE_TEST -eq '1') { throw $message }
  Add-Type -AssemblyName System.Windows.Forms
  [Windows.Forms.MessageBox]::Show('MQDesk update failed. ' + $message, 'MQDesk')
} finally {
  if ($snapshot) { $snapshot.Dispose() }
  if (!$keep) { Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue }
  Remove-Item -LiteralPath $ready,$file -Force -ErrorAction SilentlyContinue
  try { [IO.Directory]::Delete([IO.Path]::GetDirectoryName($file)) } catch {}
}
