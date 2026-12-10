# Sends a snapshot of the Plex server on JARED-SERVER to dvr.jaredluyster.com: every movie and show
# library, what's watched, On Deck, and poster images. Nothing is recorded or downloaded, and Plex
# itself stays off the internet: this only reads Plex locally and writes to the private
# jaredluyster-dvr R2 bucket, which only the DVR's Access-gated API reads.
#
# Run by Scheduled Task "DVR Plex Sync" every 15 minutes, as the logged-on user, through
# dvr-plex-sync-hidden.vbs (no console window). Needs, from the user's own environment:
#   - the Plex token Plex Media Server keeps in HKCU (read at run time, never copied anywhere);
#   - a Cloudflare API token with R2 write access: the file named by DVR_R2_TOKEN_FILE if set,
#     otherwise CLOUDFLARE_API_TOKEN. CLOUDFLARE_ACCOUNT_ID is used if set, else looked up.
# State and log: %USERPROFILE%\dvr-sync\ (the log, and which posters are already uploaded).
#
# -OutDir <folder> writes plex.json and plex-thumbs\ to that folder instead of uploading (no
# Cloudflare token needed). Used to seed local dev.

param([string]$OutDir = "")

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$Plex = "http://127.0.0.1:32400"
$Bucket = "jaredluyster-dvr"
$StateDir = Join-Path $env:USERPROFILE "dvr-sync"
$Uploaded = Join-Path $StateDir "uploaded-thumbs.txt"
$LogFile = Join-Path $StateDir "dvr-plex-sync.log"

New-Item -ItemType Directory -Force -Path $StateDir | Out-Null

function Write-Log([string]$msg) {
    $line = "{0}  {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $msg
    Add-Content -Path $LogFile -Value $line -Encoding utf8
    Write-Host $line
}

# Keep the log short.
if ((Test-Path $LogFile) -and (Get-Item $LogFile).Length -gt 512KB) {
    $tail = Get-Content $LogFile -Tail 2000
    Set-Content -Path $LogFile -Value $tail -Encoding utf8
}

try {
    $token = (Get-ItemProperty 'HKCU:\Software\Plex, Inc.\Plex Media Server' -ErrorAction Stop).PlexOnlineToken
    if (-not $token) { throw "Plex token not found in the registry (is Plex signed in?)" }
    $plexHeaders = @{ "X-Plex-Token" = $token; "Accept" = "application/json" }

    function Get-Plex([string]$path) {
        (Invoke-RestMethod -Uri ($Plex + $path) -Headers $plexHeaders -TimeoutSec 30).MediaContainer
    }

    $done = @{}
    if ($OutDir) {
        # Local mode: write files, upload nothing, and start with no posters marked as done.
        $Uploaded = Join-Path $OutDir "written-thumbs.txt"
        New-Item -ItemType Directory -Force -Path (Join-Path $OutDir "plex-thumbs") | Out-Null
        Remove-Item -Path $Uploaded -ErrorAction SilentlyContinue
        $script:PutTarget = $OutDir
        function Put-R2([string]$key, [byte[]]$bytes, [string]$type) {
            [IO.File]::WriteAllBytes((Join-Path $script:PutTarget ($key.Replace("/", "\"))), $bytes)
        }
    } else {
        $cfToken = ""
        $tokenFile = [Environment]::GetEnvironmentVariable("DVR_R2_TOKEN_FILE", "User")
        if (-not $tokenFile) { $tokenFile = $env:DVR_R2_TOKEN_FILE }
        if ($tokenFile) { $cfToken = (Get-Content -Raw $tokenFile).Trim() }
        if (-not $cfToken) { $cfToken = [Environment]::GetEnvironmentVariable("CLOUDFLARE_API_TOKEN", "User") }
        if (-not $cfToken) { $cfToken = $env:CLOUDFLARE_API_TOKEN }
        if (-not $cfToken) { throw "No Cloudflare token: set DVR_R2_TOKEN_FILE or CLOUDFLARE_API_TOKEN" }
        $script:CfHeaders = @{ "Authorization" = "Bearer $cfToken" }

        $accountId = [Environment]::GetEnvironmentVariable("CLOUDFLARE_ACCOUNT_ID", "User")
        if (-not $accountId) { $accountId = $env:CLOUDFLARE_ACCOUNT_ID }
        if (-not $accountId) {
            $account = (Invoke-RestMethod -Uri "https://api.cloudflare.com/client/v4/accounts" -Headers $script:CfHeaders -TimeoutSec 30).result
            if (-not $account) { throw "The Cloudflare token can't see any account; set CLOUDFLARE_ACCOUNT_ID" }
            $accountId = @($account)[0].id
        }
        $script:R2Base = "https://api.cloudflare.com/client/v4/accounts/$accountId/r2/buckets/$Bucket/objects/"
        function Put-R2([string]$key, [byte[]]$bytes, [string]$type) {
            Invoke-RestMethod -Method Put -Uri ($script:R2Base + $key) -Headers $script:CfHeaders -ContentType $type -Body $bytes -TimeoutSec 60 | Out-Null
        }
        if (Test-Path $Uploaded) { Get-Content $Uploaded | ForEach-Object { if ($_) { $done[$_] = $true } } }
    }

    $wanted = [ordered]@{} # poster name -> Plex transcode path

    # A Plex image path ends in its version, e.g. /library/metadata/123/thumb/1700000000. The R2 name
    # carries that version, so a changed poster gets a new name (and the old URL stays cacheable).
    function Get-ThumbName($ratingKey, [string]$path, [bool]$wide) {
        if (-not $path -or $path -notmatch '/(\d{1,12})$') { return "" }
        $name = "{0}-{1}{2}.jpg" -f $ratingKey, $Matches[1], $(if ($wide) { "-w" } else { "" })
        if (-not $wanted.Contains($name)) {
            $w = if ($wide) { 480 } else { 300 }
            $h = if ($wide) { 270 } else { 450 }
            $wanted[$name] = "/photo/:/transcode?width=$w&height=$h&minSize=1&upscale=1&url=" + [Uri]::EscapeDataString($path)
        }
        return $name
    }

    function Get-Iso($unix) {
        if (-not $unix) { return "" }
        return [DateTimeOffset]::FromUnixTimeSeconds([int64]$unix).UtcDateTime.ToString("yyyy-MM-ddTHH:mm:ssZ")
    }

    function Convert-Item($m, [bool]$wide) {
        $kind = switch ($m.type) { "show" { "show" } "episode" { "episode" } default { "movie" } }
        $o = [ordered]@{
            key          = [string]$m.ratingKey
            kind         = $kind
            title        = [string]$m.title
            year         = $(if ($m.year) { [int]$m.year } else { $null })
            duration     = $(if ($m.duration) { [int][math]::Round($m.duration / 1000) } else { 0 })
            offset       = $(if ($m.viewOffset) { [int][math]::Round($m.viewOffset / 1000) } else { 0 })
            watched      = [bool]($m.viewCount -gt 0)
            addedAt      = Get-Iso $m.addedAt
            lastViewedAt = Get-Iso $m.lastViewedAt
            thumb        = Get-ThumbName $m.ratingKey $m.thumb $wide
        }
        if ($kind -eq "show") {
            $o.episodes = [int]$m.leafCount
            $o.unwatched = [int]([int]$m.leafCount - [int]$m.viewedLeafCount)
            $o.watched = ($o.episodes -gt 0 -and $o.unwatched -eq 0)
        }
        if ($kind -eq "episode") {
            $o.show = [string]$m.grandparentTitle
            $o.season = $(if ($null -ne $m.parentIndex) { [int]$m.parentIndex } else { $null })
            $o.episode = $(if ($null -ne $m.index) { [int]$m.index } else { $null })
        }
        return $o
    }

    $identity = Get-Plex "/identity"
    $root = Get-Plex "/"

    $libraries = New-Object System.Collections.ArrayList
    foreach ($sec in @((Get-Plex "/library/sections").Directory)) {
        if ($sec.type -ne "movie" -and $sec.type -ne "show") { continue }
        # Libraries with no metadata agent (home videos, the YouTube folder) have 16:9 thumbnails.
        $wide = ($sec.agent -eq "tv.plex.agents.none" -or $sec.agent -eq "com.plexapp.agents.none")
        $all = Get-Plex ("/library/sections/{0}/all?sort=addedAt:desc" -f $sec.key)
        $items = New-Object System.Collections.ArrayList
        foreach ($m in @($all.Metadata)) { if ($m) { [void]$items.Add((Convert-Item $m $wide)) } }
        [void]$libraries.Add([ordered]@{ key = [string]$sec.key; title = [string]$sec.title; kind = [string]$sec.type; wide = $wide; items = $items })
    }

    # On Deck: what Plex would put in "Continue watching". Wide art for the DVR's Continue row:
    # an episode's own still, or a movie's backdrop.
    $deck = New-Object System.Collections.ArrayList
    foreach ($m in @((Get-Plex "/library/onDeck").Metadata)) {
        if (-not $m) { continue }
        $item = Convert-Item $m $false
        $artPath = if ($m.type -eq "episode") { $m.thumb } elseif ($m.art) { $m.art } else { $m.thumb }
        $item.art = Get-ThumbName $m.ratingKey $artPath $true
        [void]$deck.Add($item)
    }

    $snapshot = [ordered]@{
        version   = 1
        syncedAt  = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
        server    = [ordered]@{ machineId = [string]$identity.machineIdentifier; name = [string]$root.friendlyName }
        onDeck    = $deck
        libraries = $libraries
    }

    # Posters first, so the page never points at an image that isn't there yet.
    $new = 0; $failed = 0
    foreach ($name in @($wanted.Keys)) {
        if ($done.ContainsKey($name)) { continue }
        try {
            $res = Invoke-WebRequest -Uri ($Plex + $wanted[$name]) -Headers @{ "X-Plex-Token" = $token } -UseBasicParsing -TimeoutSec 30
            Put-R2 ("plex-thumbs/" + $name) $res.Content "image/jpeg"
            Add-Content -Path $Uploaded -Value $name -Encoding ascii
            $done[$name] = $true
            $new++
        } catch {
            $failed++
            Write-Log ("poster {0} failed: {1}" -f $name, $_.Exception.Message)
        }
    }
    # A poster that failed to upload is left out of the snapshot (the page shows the title instead).
    foreach ($lib in $libraries) { foreach ($i in $lib.items) { if ($i.thumb -and -not $done.ContainsKey($i.thumb)) { $i.thumb = "" } } }
    foreach ($i in $deck) {
        if ($i.thumb -and -not $done.ContainsKey($i.thumb)) { $i.thumb = "" }
        if ($i.art -and -not $done.ContainsKey($i.art)) { $i.art = "" }
    }

    $json = $snapshot | ConvertTo-Json -Depth 8 -Compress
    Put-R2 "plex.json" ([Text.Encoding]::UTF8.GetBytes($json)) "application/json"

    $count = 0; foreach ($lib in $libraries) { $count += $lib.items.Count }
    $where = if ($OutDir) { "wrote to $OutDir" } else { "uploaded" }
    Write-Log ("{0}: {1} libraries, {2} items, {3} on deck; {4} new posters, {5} failed" -f $where, $libraries.Count, $count, $deck.Count, $new, $failed)
    exit 0
} catch {
    Write-Log ("FAILED: " + $_.Exception.Message)
    exit 1
}
