$ErrorActionPreference = 'Stop'
$project = Join-Path $PSScriptRoot 'server/CatCursorRooms.csproj'
$webRoot = Join-Path $PSScriptRoot 'web'
$output = Join-Path $PSScriptRoot 'server/bin/Release/net10.0'
$exe = Join-Path $output 'CatCursorRooms.exe'
$dll = Join-Path $output 'CatCursorRooms.dll'

# Reuse the optimized Release server on normal launches. Build only when the
# executable or any live source/content file is newer than the published copy.
$needsBuild = -not (Test-Path -LiteralPath $exe) -or -not (Test-Path -LiteralPath $dll)
if (-not $needsBuild) {
    $dllTime = (Get-Item -LiteralPath $dll).LastWriteTimeUtc
    foreach ($source in Get-ChildItem -LiteralPath (Join-Path $PSScriptRoot 'server') -File) {
        if ($source.Extension -in @('.cs', '.csproj') -and $source.LastWriteTimeUtc -gt $dllTime) {
            $needsBuild = $true
            break
        }
    }
}
if (-not $needsBuild) {
    # Live scripts/styles are at the web root. Avoid walking the retained
    # historical atlas and local diagnostic folders just to check timestamps.
    foreach ($source in Get-ChildItem -LiteralPath $webRoot -File) {
        $relative = $source.Name
        if ($relative.StartsWith('_')) { continue }
        $target = Join-Path (Join-Path $output 'wwwroot') $relative
        if (-not (Test-Path -LiteralPath $target) -or (Get-Item -LiteralPath $target).LastWriteTimeUtc -lt $source.LastWriteTimeUtc) {
            $needsBuild = $true
            break
        }
    }
}
# Replace an older local instance of this game (for example Debug output left
# on port 8787) so the browser does not keep receiving stale bundled files.
# Do this before a Release build: a running Release process locks its DLL and
# copied wwwroot files on Windows.
$listener = Get-NetTCPConnection -LocalPort 8787 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($listener) {
    $owner = Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)" -ErrorAction SilentlyContinue
    if ($owner -and $owner.Name -like 'CatCursorRooms*') {
        Stop-Process -Id $listener.OwningProcess -Force
        for ($attempt = 0; $attempt -lt 25 -and (Get-NetTCPConnection -LocalPort 8787 -State Listen -ErrorAction SilentlyContinue); $attempt++) { Start-Sleep -Milliseconds 200 }
    } else {
        throw "Port 8787 is in use by PID $($listener.OwningProcess). Close that process, then start the game again."
    }
}

if ($needsBuild) {
    # Restore is required after a clean checkout or when server/obj was cleaned.
    & dotnet build $project -c Release
    if ($LASTEXITCODE -ne 0) { throw 'Building the web game failed.' }
}

$server = Start-Process -FilePath $exe -ArgumentList @('--urls', 'http://localhost:8787') -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru
$ready = $false
for ($attempt = 0; $attempt -lt 50; $attempt++) {
    if ($server.HasExited) { throw "The web server exited with code $($server.ExitCode). Check whether port 8787 is already in use." }
    try {
        $health = Invoke-RestMethod 'http://localhost:8787/health' -TimeoutSec 1
        if ($health.ok) { $ready = $true; break }
    } catch { }
    Start-Sleep -Milliseconds 200
}
if (-not $ready) { throw 'The web server did not become ready within 10 seconds.' }
Start-Process 'http://localhost:8787/'
Wait-Process -Id $server.Id
