' Runs dvr-plex-sync.ps1, then dvr-youtube-sync.ps1, with no console window. Scheduled Task
' "DVR Plex Sync" (every 15 minutes, as the logged-on user so it can read Plex's token from HKCU)
' points at this file in the main checkout. Both write to %USERPROFILE%\dvr-sync\dvr-plex-sync.log.
' Window style 0 = hidden; True = wait. The task's last result is nonzero if either one failed
' (the YouTube sync still runs when the Plex one fails).
Set sh = CreateObject("WScript.Shell")
ps = "powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File ""C:\Users\Jared Server\jaredluyster.com\scripts\"
rc = sh.Run(ps & "dvr-plex-sync.ps1""", 0, True)
rc2 = sh.Run(ps & "dvr-youtube-sync.ps1""", 0, True)
If rc = 0 Then rc = rc2
WScript.Quit rc
