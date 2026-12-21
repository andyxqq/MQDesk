$ErrorActionPreference = 'Stop'
$file = $env:MQDESK_SETUP
$app = $env:MQDESK_APP
try {
  $parent = Get-Process -Id $env:MQDESK_PARENT -ErrorAction SilentlyContinue
  if ($parent -and !$parent.WaitForExit(60000)) { throw 'MQDesk is still running' }
  $lock = [IO.File]::OpenRead($file)
  try {
    if ((Get-FileHash -InputStream $lock -Algorithm SHA256).Hash -ne $env:MQDESK_HASH) { throw 'Checksum mismatch' }
    $dir = Split-Path -LiteralPath $app
    $argsLine = '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /SP- /DIR=' + [char]34 + $dir + [char]34
    $setup = Start-Process -FilePath $file -ArgumentList $argsLine -PassThru -Wait
    if ($setup.ExitCode -ne 0) { throw ('Setup exit code ' + $setup.ExitCode) }
  } finally { $lock.Dispose() }
  Start-Process -FilePath $app -WorkingDirectory $dir
} catch {
  if ($env:MQDESK_UPDATE_TEST -eq '1') { throw }
  Add-Type -AssemblyName System.Windows.Forms
  [Windows.Forms.MessageBox]::Show('MQDesk update failed. Please restart MQDesk and retry. ' + $_.Exception.Message, 'MQDesk')
} finally {
  Remove-Item -LiteralPath $file -Force -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath (Split-Path -LiteralPath $file) -ErrorAction SilentlyContinue
}
