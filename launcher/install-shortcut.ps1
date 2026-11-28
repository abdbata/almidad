# Puts a "Quran Reader" shortcut (with icon) on the Desktop.
$root    = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$desktop = [Environment]::GetFolderPath("Desktop")
$lnk = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $desktop "Quran Reader.lnk"))
$lnk.TargetPath       = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
$lnk.Arguments        = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$PSScriptRoot\server.ps1`""
$lnk.WorkingDirectory = $root
$lnk.IconLocation     = (Join-Path $root "icons\icon.ico")
$lnk.WindowStyle      = 7
$lnk.Description      = "Quran Reader"
$lnk.Save()
Write-Host "Done - 'Quran Reader' is on your Desktop."
