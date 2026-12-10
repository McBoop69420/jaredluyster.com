# Sends the videos in the owner's private YouTube playlist named "DVR" to dvr.jaredluyster.com,
# where new ones join the watch queue (functions/dvr/_lib/dvr.ts importPlaylist). YouTube doesn't
# let any app read Watch Later, so the DVR playlist stands in for it. Read-only: this never changes
# the playlist, and nothing is recorded or downloaded.
#
# Run after the Plex sync by Scheduled Task "DVR Plex Sync" every 15 minutes (dvr-plex-sync-hidden.vbs).
# Needs, in %USERPROFILE%\dvr-sync\ (never in the repo):
#   - google-client.json: the Google Cloud OAuth client (Desktop app) downloaded from the console;
#   - youtube-token.json: the read-only refresh token scripts\dvr-youtube-auth.ps1 saves once.
# Without them it does nothing (and says so in the log once a day, not every run).
# Writes youtube-playlist.json to the jaredluyster-dvr R2 bucket (see dvr-r2.ps1 for the token).
#
# -OutDir <folder> writes youtube-playlist.json there instead of uploading.

param([string]$OutDir = "", [string]$PlaylistTitle = "DVR")

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$StateDir = Join-Path $env:USERPROFILE "dvr-sync"
$LogFile = Join-Path $StateDir "dvr-plex-sync.log"
$ClientFile = Join-Path $StateDir "google-client.json"
$TokenFile = Join-Path $StateDir "youtube-token.json"
$LastFile = Join-Path $StateDir "youtube-last.txt"
New-Item -ItemType Directory -Force -Path $StateDir | Out-Null

function Write-Log([string]$msg) {
    $line = "{0}  youtube: {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $msg
    Add-Content -Path $LogFile -Value $line -Encoding utf8
    Write-Host $line
}

# ISO 8601 duration (PT1H2M3S) to seconds.
function Get-Seconds([string]$d) {
    if ($d -notmatch '^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$') { return 0 }
    return [int]$Matches[1] * 86400 + [int]$Matches[2] * 3600 + [int]$Matches[3] * 60 + [int]$Matches[4]
}

try {
    if (-not (Test-Path $ClientFile) -or -not (Test-Path $TokenFile)) {
        $today = (Get-Date -Format "yyyy-MM-dd")
        if (-not (Test-Path $LastFile) -or (Get-Content -Raw $LastFile).Trim() -ne "unset $today") {
            Write-Log "not set up (no google-client.json or youtube-token.json in $StateDir); skipping"
            Set-Content -Path $LastFile -Value "unset $today" -Encoding ascii
        }
        exit 0
    }
    $client = (Get-Content -Raw $ClientFile | ConvertFrom-Json)
    $client = if ($client.installed) { $client.installed } else { $client.web }
    $refresh = (Get-Content -Raw $TokenFile | ConvertFrom-Json).refresh_token
    if (-not $client.client_id -or -not $refresh) { throw "google-client.json or youtube-token.json is incomplete" }

    $tok = Invoke-RestMethod -Method Post -Uri "https://oauth2.googleapis.com/token" -TimeoutSec 30 -Body @{
        client_id = $client.client_id; client_secret = $client.client_secret; refresh_token = $refresh; grant_type = "refresh_token"
    }
    $h = @{ Authorization = "Bearer " + $tok.access_token }
    function Get-YouTube([string]$path) {
        Invoke-RestMethod -Uri ("https://www.googleapis.com/youtube/v3/" + $path) -Headers $h -TimeoutSec 30
    }

    # The playlist, found by its title among this account's own playlists.
    $playlist = $null; $page = ""
    do {
        $r = Get-YouTube ("playlists?part=snippet&mine=true&maxResults=50" + $(if ($page) { "&pageToken=$page" } else { "" }))
        $playlist = @($r.items | Where-Object { $_.snippet.title.Trim() -ieq $PlaylistTitle }) | Select-Object -First 1
        $page = $r.nextPageToken
    } while (-not $playlist -and $page)
    if (-not $playlist) {
        $today = (Get-Date -Format "yyyy-MM-dd")
        if (-not (Test-Path $LastFile) -or (Get-Content -Raw $LastFile).Trim() -ne "missing $today") {
            Write-Log "no playlist titled `"$PlaylistTitle`" on this YouTube account yet; skipping"
            Set-Content -Path $LastFile -Value "missing $today" -Encoding ascii
        }
        exit 0
    }

    # Its videos, in playlist order. Deleted and private videos (someone else's, made private) are
    # skipped: they can't be watched.
    $items = New-Object System.Collections.ArrayList
    $page = ""
    do {
        $r = Get-YouTube ("playlistItems?part=snippet,contentDetails,status&maxResults=50&playlistId=" + $playlist.id + $(if ($page) { "&pageToken=$page" } else { "" }))
        foreach ($it in @($r.items)) {
            if (-not $it) { continue }
            $id = [string]$it.contentDetails.videoId
            if ($id -notmatch '^[A-Za-z0-9_-]{11}$') { continue }
            if ($it.status.privacyStatus -eq "private" -and -not $it.snippet.videoOwnerChannelId) { continue }
            if (-not $it.snippet.videoOwnerChannelId -and $it.snippet.title -match '^(Deleted|Private) video$') { continue }
            [void]$items.Add([ordered]@{
                id         = $id
                title      = [string]$it.snippet.title
                channel    = [string]$it.snippet.videoOwnerChannelTitle
                channelUrl = $(if ($it.snippet.videoOwnerChannelId) { "https://www.youtube.com/channel/" + $it.snippet.videoOwnerChannelId } else { "" })
                addedAt    = [string]$it.snippet.publishedAt
                embeddable = $true
                duration   = 0
            })
        }
        $page = $r.nextPageToken
    } while ($page -and $items.Count -lt 5000)

    # Length and whether the uploader allows playing it on other sites, 50 videos per request.
    for ($i = 0; $i -lt $items.Count; $i += 50) {
        $batch = @($items[$i..([Math]::Min($i + 49, $items.Count - 1))])
        $r = Get-YouTube ("videos?part=contentDetails,status&id=" + (($batch | ForEach-Object { $_.id }) -join ","))
        $byId = @{}; foreach ($v in @($r.items)) { if ($v) { $byId[$v.id] = $v } }
        foreach ($b in $batch) {
            $v = $byId[$b.id]
            if ($v) {
                $b.duration = Get-Seconds ([string]$v.contentDetails.duration)
                $b.embeddable = ($v.status.embeddable -ne $false)
            }
        }
    }

    $snapshot = [ordered]@{
        version  = 1
        syncedAt = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
        title    = [string]$playlist.snippet.title
        items    = $items
    }
    $json = $snapshot | ConvertTo-Json -Depth 5 -Compress
    if ($OutDir) {
        [IO.File]::WriteAllText((Join-Path $OutDir "youtube-playlist.json"), $json)
    } else {
        . (Join-Path $PSScriptRoot "dvr-r2.ps1")
        Connect-DvrR2
        Put-R2 "youtube-playlist.json" ([Text.Encoding]::UTF8.GetBytes($json)) "application/json"
    }
    # One log line when the count changes, not every run.
    $summary = "ok {0}" -f $items.Count
    if (-not (Test-Path $LastFile) -or (Get-Content -Raw $LastFile).Trim() -ne $summary) {
        Write-Log ("playlist `"{0}`": {1} videos" -f $playlist.snippet.title, $items.Count)
        Set-Content -Path $LastFile -Value $summary -Encoding ascii
    }
    exit 0
} catch {
    $msg = $_.Exception.Message
    if ($msg -match "invalid_grant") { $msg += " (the YouTube sign-in was revoked or expired: run scripts\dvr-youtube-auth.ps1 again)" }
    Write-Log ("FAILED: " + $msg)
    Remove-Item -Path $LastFile -ErrorAction SilentlyContinue
    exit 1
}
