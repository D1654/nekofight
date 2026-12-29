$ErrorActionPreference = 'Stop'
$project = Join-Path $PSScriptRoot 'server/CatCursorRooms.csproj'
dotnet run --project $project -- --urls http://0.0.0.0:8787
