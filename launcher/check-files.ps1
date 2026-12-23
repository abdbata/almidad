# Checks that the files the app needs are present. Returns $true / $false.
param([string]$Root = ([IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))))
$need = @("index.html", "sw.js", "manifest.webmanifest", "icons\icon-192.png",
          "data\morph.js", "data\tajweed.js", "data\en.js", "data\asbab.js", "data\mutashabihat.js",
          "data\timing\alafasy.js", "data\timing\husary.js", "data\timing\minshawi.js",
          "sync-config.js", "data\tafsir\tanwir\index.js")
$missing = @($need | Where-Object { -not (Test-Path (Join-Path $Root $_)) })
foreach ($dir in @("data\layout", "data\tafsir\muyassar", "data\tafsir\nasafi", "data\tafsir\ibnkathir", "data\tafsir\irab")) {
  $p = Join-Path $Root $dir
  $n = if (Test-Path $p) { (Get-ChildItem $p -Filter *.js).Count } else { 0 }
  $expected = if ($dir -eq "data\layout") { 604 } else { 114 }
  if ($n -ne $expected) { $missing += "$dir ($n of $expected files)" }
}
$tw = Join-Path $Root "data\tafsir\tanwir"                      # التحرير والتنوير: split into parts (194 + index)
$n = if (Test-Path $tw) { (Get-ChildItem $tw -Filter *.js).Count } else { 0 }
if ($n -ne 195) { $missing += "data\tafsir\tanwir ($n of 195 files)" }
if ($missing.Count -eq 0) { Write-Host "OK - all app files are present." -ForegroundColor Green; return $true }
Write-Host "Missing files:" -ForegroundColor Red
$missing | ForEach-Object { Write-Host "  - $_" -ForegroundColor Red }
return $false
