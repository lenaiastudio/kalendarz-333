# Lokalny serwer do podglądu aplikacji. Nic nie wysyła do internetu,
# słucha tylko na tym komputerze (localhost).
# Uruchom: dwuklik w uruchom.cmd albo: powershell -ExecutionPolicy Bypass -File serwer.ps1
param([int]$Port = 8333, [switch]$NoBrowser)

$Root = $PSScriptRoot.TrimEnd('\') + '\'
$types = @{
  '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'
  '.css' = 'text/css; charset=utf-8'; '.md' = 'text/markdown; charset=utf-8'
  '.json' = 'application/json'; '.webmanifest' = 'application/manifest+json'
  '.svg' = 'image/svg+xml'; '.png' = 'image/png'
}

$l = New-Object System.Net.HttpListener
$l.Prefixes.Add("http://localhost:$Port/")
try { $l.Start() } catch {
  Write-Host "Port $Port jest zajety. Moze aplikacja juz dziala? Otworz http://localhost:$Port/"
  if (-not $NoBrowser) { Start-Process "http://localhost:$Port/" }
  exit 1
}

$url = "http://localhost:$Port/"
Write-Host "Kalendarz 3-3-3 dziala pod adresem $url"
Write-Host "Zamknij to okno, zeby zatrzymac."
if (-not $NoBrowser) { Start-Process $url }

while ($l.IsListening) {
  $ctx = $l.GetContext()
  $path = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath).TrimStart('/')
  if ($path -eq '' -or $path.EndsWith('/')) { $path += 'index.html' }
  $full = [IO.Path]::GetFullPath((Join-Path $Root $path))
  $res = $ctx.Response
  $res.Headers.Add('Cache-Control', 'no-cache')
  if ($full.StartsWith($Root, [StringComparison]::OrdinalIgnoreCase) -and (Test-Path $full -PathType Leaf)) {
    $bytes = [IO.File]::ReadAllBytes($full)
    $ext = [IO.Path]::GetExtension($full).ToLower()
    $res.ContentType = if ($types[$ext]) { $types[$ext] } else { 'application/octet-stream' }
    $res.OutputStream.Write($bytes, 0, $bytes.Length)
  } else { $res.StatusCode = 404 }
  $res.Close()
}
