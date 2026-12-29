$ErrorActionPreference = 'Stop'
$project = Join-Path $PSScriptRoot 'windows/CatCursor.csproj'
dotnet run --project $project -- --arena
