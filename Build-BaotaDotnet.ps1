$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$project = Join-Path $root 'server/CatCursorRooms.csproj'
$templateDir = Join-Path $root 'deploy/baota-dotnet'
$destination = Join-Path $root 'deploy/neko-arena-dotnet10.zip'
$work = Join-Path $env:TEMP ('neko-arena-publish-' + [guid]::NewGuid().ToString('N'))
$publish = Join-Path $work 'publish'

New-Item -ItemType Directory -Force -Path $publish | Out-Null
& dotnet publish $project -c Release --self-contained false -o $publish
if ($LASTEXITCODE -ne 0) { throw 'The Linux-compatible .NET publish failed.' }

Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
if (Test-Path -LiteralPath $destination) { Remove-Item -LiteralPath $destination -Force }
$archiveStream = [IO.File]::Open($destination, [IO.FileMode]::CreateNew, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
$archive = [System.IO.Compression.ZipArchive]::new($archiveStream, [System.IO.Compression.ZipArchiveMode]::Create, $false)
try {
    # ZipFile.CreateFromDirectory writes Windows backslashes in entry names on
    # Windows. Normalize every entry to '/' so Linux unzip creates wwwroot/*.
    foreach ($file in Get-ChildItem -LiteralPath $publish -File -Recurse) {
        $relative = $file.FullName.Substring($publish.Length).TrimStart('\', '/') -replace '\\', '/'
        $entry = $archive.CreateEntry($relative, [IO.Compression.CompressionLevel]::Optimal)
        $input = [IO.File]::OpenRead($file.FullName)
        $output = $entry.Open()
        try { $input.CopyTo($output) }
        finally { $output.Dispose(); $input.Dispose() }
    }
    foreach ($name in @('README.md', 'neko-arena.service', 'baota-nginx-location.conf.example')) {
        $path = Join-Path $templateDir $name
        $entry = $archive.CreateEntry($name, [IO.Compression.CompressionLevel]::Optimal)
        $input = [IO.File]::OpenRead($path)
        $output = $entry.Open()
        try { $input.CopyTo($output) }
        finally { $output.Dispose(); $input.Dispose() }
    }
}
finally { $archive.Dispose(); $archiveStream.Dispose() }

$bytes = (Get-Item -LiteralPath $destination).Length
Write-Output "Created $destination ($([math]::Round($bytes / 1MB, 2)) MiB)"
