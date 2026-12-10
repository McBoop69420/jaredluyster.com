' Runs dvr-plex-sync.ps1 with no console window. Scheduled Task "DVR Plex Sync" (every 15
' minutes, as the logged-on user so it can read Plex's token from HKCU) points at this file in
' the main checkout. The script writes its own log to %USERPROFILE%\dvr-sync\dvr-plex-sync.log.
' Window style 0 = hidden; True = wait, so the script's exit code becomes the task's last result.
Set sh = CreateObject("WScript.Shell")
rc = sh.Run("powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File ""C:\Users\Jared Server\jaredluyster.com\scripts\dvr-plex-sync.ps1""", 0, True)
WScript.Quit rc
