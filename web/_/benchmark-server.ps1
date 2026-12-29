$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$listener=[Net.HttpListener]::new();$listener.Prefixes.Add('http://localhost:8799/');$listener.Start()
while($listener.IsListening){
  $ctx=$listener.GetContext();$relative=[Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath.TrimStart('/')) -replace '/', '\'
  $path=[IO.Path]::GetFullPath((Join-Path $root $relative))
  if(-not $path.StartsWith($root,[StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path -LiteralPath $path -PathType Leaf)){$ctx.Response.StatusCode=404;$ctx.Response.Close();continue}
  $ext=[IO.Path]::GetExtension($path).ToLowerInvariant();$ctx.Response.ContentType=switch($ext){'.html'{'text/html; charset=utf-8'}'.js'{'text/javascript; charset=utf-8'}'.png'{'image/png'}default{'application/octet-stream'}}
  $ctx.Response.Headers['Cache-Control']='no-store';$bytes=[IO.File]::ReadAllBytes($path);$ctx.Response.ContentLength64=$bytes.Length;$ctx.Response.OutputStream.Write($bytes,0,$bytes.Length);$ctx.Response.Close()
}
