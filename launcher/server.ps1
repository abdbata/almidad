# Quran Reader - tiny local web server (Windows, no install needed).
# Serves the folder above this one at http://localhost:8765 and opens the app.
$port = 8765
$url  = "http://localhost:$port/"
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))

function Open-App {
  $edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
            "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") |
          Where-Object { Test-Path $_ } | Select-Object -First 1
  if ($edge) { Start-Process $edge "--app=$url" } else { Start-Process $url }
}

# Already running? Just open the window.
try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 $url | Out-Null; Open-App; exit } catch {}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($url)
$listener.Start()
Open-App

$mime = @{
  ".html" = "text/html; charset=utf-8"; ".js" = "text/javascript"; ".json" = "application/json"
  ".webmanifest" = "application/manifest+json"; ".png" = "image/png"; ".ico" = "image/x-icon"
  ".css" = "text/css"; ".svg" = "image/svg+xml"; ".woff2" = "font/woff2"; ".mp3" = "audio/mpeg"
}

while ($listener.IsListening) {
  $ctx = $listener.GetContext()
  $res = $ctx.Response
  try {
    $path = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath).TrimStart('/')
    if ($path -eq "") { $path = "index.html" }
    $full = [IO.Path]::GetFullPath((Join-Path $root $path))
    if ($full.StartsWith($root, [StringComparison]::OrdinalIgnoreCase) -and (Test-Path $full -PathType Leaf)) {
      $bytes = [IO.File]::ReadAllBytes($full)
      $ext = [IO.Path]::GetExtension($full).ToLower()
      $res.ContentType = $(if ($mime[$ext]) { $mime[$ext] } else { "application/octet-stream" })
      $res.Headers.Add("Cache-Control", "no-cache")
      $res.ContentLength64 = $bytes.Length
      $res.OutputStream.Write($bytes, 0, $bytes.Length)
    } else { $res.StatusCode = 404 }
  } catch { $res.StatusCode = 500 }
  finally { $res.Close() }
}
