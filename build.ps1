param(
    [switch]$Test,
    [switch]$Package,
    [string]$Compiler = 'ISCC.exe'
)
$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    $metadata = Get-Content -Raw frontend/package.json | ConvertFrom-Json
    $version = $metadata.version
    Push-Location frontend
    try {
        npx.cmd --yes $metadata.packageManager install --frozen-lockfile
        if ($LASTEXITCODE) { throw 'Installing frontend dependencies failed.' }
        $task = if ($Test) { 'test' } else { 'build' }
        npx.cmd --yes $metadata.packageManager run $task
        if ($LASTEXITCODE) { throw 'Frontend checks or build failed.' }
    } finally {
        Pop-Location
    }
    if ($Test) {
        go test ./...
        if ($LASTEXITCODE) { throw 'Go tests failed.' }
        go vet ./...
        if ($LASTEXITCODE) { throw 'Go vet failed.' }
    }
    node packaging/windows/build.mjs
    if ($LASTEXITCODE) { throw 'Building MQDesk.exe failed.' }
    if (!$Package) { return }

    $out = 'build/release'
    New-Item -ItemType Directory -Force $out | Out-Null
    $setup = "$out/MQDesk-$version-Setup-x64.exe"
    $zip = "$out/MQDesk-$version-Standalone-x64.zip"
    & $Compiler "/DAppVersion=$version" 'packaging/windows/MQDesk.iss'
    if ($LASTEXITCODE -or !(Test-Path $setup)) { throw 'Building installer failed.' }
    Compress-Archive -Path @('build/MQDesk.exe', 'LICENSE', 'THIRD_PARTY_NOTICES.md') -DestinationPath $zip -Force
    $checksums = Get-FileHash -Algorithm SHA256 -Path $setup,$zip | ForEach-Object {
        '{0}  {1}' -f $_.Hash.ToLowerInvariant(), (Split-Path -Leaf $_.Path)
    }
    # Use LF so Unix checksum tools don't include CR in the filenames.
    Set-Content -Encoding ascii -NoNewline -Path "$out/SHA256SUMS.txt" -Value (($checksums -join "`n") + "`n")
} finally {
    Pop-Location
}
