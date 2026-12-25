# Tworzy skrot na pulpicie uruchamiajacy gre (start.bat)
$WshShell = New-Object -ComObject WScript.Shell
$Shortcut = $WshShell.CreateShortcut("$env:USERPROFILE\Desktop\Awantura o kase.lnk")
$Shortcut.TargetPath = "C:\Users\kaczm\awantura-o-kase\start.bat"
$Shortcut.WorkingDirectory = "C:\Users\kaczm\awantura-o-kase"
$Shortcut.Save()
Write-Host "Skrot utworzony na pulpicie."