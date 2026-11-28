# Packs the Quran Reader folder into one zip on the Desktop, ready to share.
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
Write-Host "Checking the folder: $root"
$ok = & (Join-Path $PSScriptRoot "check-files.ps1") -Root $root
if (-not $ok) { Write-Host "Not zipping: fix the missing files first." -ForegroundColor Red; exit 1 }
$desktop = [Environment]::GetFolderPath("Desktop")
$out = Join-Path $desktop ("Quran-Reader-" + (Get-Date -Format "yyyy-MM-dd") + ".zip")
if (Test-Path $out) { Remove-Item $out -Force }
$items = Get-ChildItem -LiteralPath $root -Force | Where-Object { $_.Extension -ne ".zip" }
Write-Host "Creating $out ..."
Compress-Archive -Path ($items | ForEach-Object { $_.FullName }) -DestinationPath $out -CompressionLevel Optimal
$size = [math]::Round((Get-Item $out).Length / 1MB, 1)
Write-Host "Done: $out ($size MB)" -ForegroundColor Green
