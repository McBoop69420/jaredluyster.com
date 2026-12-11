# One-time sign-in for dvr-youtube-sync.ps1: opens Google's consent page in the browser, asks for
# read-only YouTube access (youtube.readonly: it can't change, upload or delete anything), and saves
# the refresh token to %USERPROFILE%\dvr-sync\youtube-token.json. Run it again if the sync log says
# the sign-in was revoked. Revoke any time at https://myaccount.google.com/permissions.
#
# Needs %USERPROFILE%\dvr-sync\google-client.json: a Google Cloud OAuth client of type "Desktop app"
# (downloaded JSON) in a project with the YouTube Data API v3 enabled. Google's reply comes back to
# a one-shot listener on 127.0.0.1 (PKCE + state checked), so nothing is exposed to the network.

# -NoBrowser prints the sign-in link instead of opening the default browser; -TimeoutMinutes sets
# how long to wait for the approval (default 10).
param([switch]$NoBrowser, [int]$TimeoutMinutes = 10)

$ErrorActionPreference = "Stop"
$StateDir = Join-Path $env:USERPROFILE "dvr-sync"
$ClientFile = Join-Path $StateDir "google-client.json"
$TokenFile = Join-Path $StateDir "youtube-token.json"
if (-not (Test-Path $ClientFile)) { throw "Put the downloaded OAuth client JSON at $ClientFile first" }
$c = Get-Content -Raw $ClientFile | ConvertFrom-Json
$client = if ($c.installed) { $c.installed } else { $c.web }

function New-Random([int]$bytes) {
    $b = New-Object byte[] $bytes
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
    return [Convert]::ToBase64String($b).TrimEnd("=").Replace("+", "-").Replace("/", "_")
}
$verifier = New-Random 48
$challenge = [Convert]::ToBase64String([Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::ASCII.GetBytes($verifier))).TrimEnd("=").Replace("+", "-").Replace("/", "_")
$state = New-Random 24

$listener = New-Object Net.Sockets.TcpListener([Net.IPAddress]::Loopback, 0)
$listener.Start()
$port = $listener.LocalEndpoint.Port
$redirect = "http://127.0.0.1:$port"

$q = @{
    client_id = $client.client_id; redirect_uri = $redirect; response_type = "code"
    scope = "https://www.googleapis.com/auth/youtube.readonly"; access_type = "offline"; prompt = "consent"
    code_challenge = $challenge; code_challenge_method = "S256"; state = $state
}
$url = "https://accounts.google.com/o/oauth2/v2/auth?" + (($q.GetEnumerator() | ForEach-Object { $_.Key + "=" + [Uri]::EscapeDataString($_.Value) }) -join "&")
if ($NoBrowser) {
    Write-Host "Open this link to sign in:`n$url"
} else {
    Write-Host "Opening Google sign-in. If no browser opens, visit:`n$url"
    Start-Process $url
}

# Wait (up to -TimeoutMinutes) for Google to send the browser back with the code.
$task = $listener.AcceptTcpClientAsync()
if (-not $task.Wait([TimeSpan]::FromMinutes($TimeoutMinutes))) { $listener.Stop(); throw "Timed out waiting for the Google sign-in" }
$conn = $task.Result
$stream = $conn.GetStream()
$reader = New-Object IO.StreamReader($stream)
$first = $reader.ReadLine()
$params = @{}
if ($first -match '^GET /\?([^ ]*) HTTP') {
    foreach ($pair in $Matches[1].Split("&")) {
        $kv = $pair.Split("=", 2)
        if ($kv.Count -eq 2) { $params[[Uri]::UnescapeDataString($kv[0])] = [Uri]::UnescapeDataString($kv[1].Replace("+", " ")) }
    }
}
$ok = ($params["state"] -eq $state -and $params["code"])
$page = if ($ok) { "Signed in. The DVR can now read your YouTube DVR playlist. You can close this tab." } else { "Sign-in didn't finish: " + $(if ($params["error"]) { $params["error"] } else { "unexpected reply" }) }
$body = [Text.Encoding]::UTF8.GetBytes("<!doctype html><meta charset=utf-8><title>DVR</title><p style='font:16px system-ui;margin:40px'>$page</p>")
$head = [Text.Encoding]::ASCII.GetBytes("HTTP/1.1 200 OK`r`nContent-Type: text/html; charset=utf-8`r`nContent-Length: $($body.Length)`r`nConnection: close`r`n`r`n")
$stream.Write($head, 0, $head.Length); $stream.Write($body, 0, $body.Length); $stream.Flush()
$conn.Close(); $listener.Stop()
if (-not $ok) { throw $page }

$tok = Invoke-RestMethod -Method Post -Uri "https://oauth2.googleapis.com/token" -TimeoutSec 30 -Body @{
    client_id = $client.client_id; client_secret = $client.client_secret; code = $params["code"]
    code_verifier = $verifier; grant_type = "authorization_code"; redirect_uri = $redirect
}
if (-not $tok.refresh_token) { throw "Google didn't return a refresh token" }
@{ refresh_token = $tok.refresh_token; scope = $tok.scope; savedAt = (Get-Date).ToUniversalTime().ToString("o") } |
    ConvertTo-Json | Set-Content -Path $TokenFile -Encoding utf8
Write-Host "Saved the read-only YouTube sign-in to $TokenFile"
