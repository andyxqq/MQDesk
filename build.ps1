$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    Push-Location frontend
    try {
        npx --yes pnpm@10.34.10 install --frozen-lockfile
        if ($LASTEXITCODE -ne 0) { throw 'Installing frontend dependencies failed.' }
        npx --yes pnpm@10.34.10 run build
        if ($LASTEXITCODE -ne 0) { throw 'Building frontend failed.' }
    } finally {
        Pop-Location
    }
    go build -trimpath -ldflags '-s -w -H=windowsgui' -o build/MQDesk.exe .
    if ($LASTEXITCODE -ne 0) { throw 'Building MQDesk.exe failed.' }
} finally {
    Pop-Location
}
