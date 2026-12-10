# Sends a snapshot of Plex to dvr.jaredluyster.com: every movie and show library on the Plex server
# on JARED-SERVER and on any server a friend shares with this Plex account, what's watched, On Deck,
# and poster images. Nothing is recorded or downloaded, and this Plex server stays off the internet:
# this only reads Plex (locally, and shared servers the way the Plex app would) and writes to the
# private jaredluyster-dvr R2 bucket, which only the DVR's Access-gated API reads.
#
# Run by Scheduled Task "DVR Plex Sync" every 15 minutes, as the logged-on user, through
# dvr-plex-sync-hidden.vbs (no console window). Needs, from the user's own environment:
#   - the Plex token Plex Media Server keeps in HKCU (read at run time, never copied anywhere).
#     Shared servers' own access tokens come from plex.tv each run and are never stored;
#   - a Cloudflare API token with R2 write access: the file named by DVR_R2_TOKEN_FILE if set,
#     otherwise CLOUDFLARE_API_TOKEN. CLOUDFLARE_ACCOUNT_ID is used if set, else looked up.
# State and log: %USERPROFILE%\dvr-sync\ (the log, which posters are already uploaded, and the last
# good copy of each shared server, kept when that server is off so its shelves don't vanish).
#
# -OutDir <folder> writes plex.json and plex-thumbs\ to that folder instead of uploading (no
# Cloudflare token needed). Used to seed local dev.
# -MaxNewPosters <n> caps new poster uploads per run (0 = no cap), so a big shared library fills in
# over a few runs instead of one long one; -MaxSharedPosters <n> caps the part asked of friends'
# servers. Posters not uploaded yet show as a title tile.

param([string]$OutDir = "", [int]$MaxNewPosters = 300, [int]$MaxSharedPosters = 100)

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

    function Get-Plex([string]$base, [string]$tok, [string]$path, [int]$timeout = 30) {
        $hdr = @{ "X-Plex-Token" = $tok; "Accept" = "application/json" }
        (Invoke-RestMethod -Uri ($base + $path) -Headers $hdr -TimeoutSec $timeout).MediaContainer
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

    # poster name -> where to fetch it (server, token, Plex transcode path)
    $wanted = [ordered]@{}

    # A Plex image path ends in its version, e.g. /library/metadata/123/thumb/1700000000. The R2 name
    # carries that version, so a changed poster gets a new name (and the old URL stays cacheable).
    # A shared server's posters are prefixed with the start of its id: rating keys repeat across servers.
    function Get-ThumbName($src, $ratingKey, [string]$path, [bool]$wide) {
        if (-not $path -or $path -notmatch '/(\d{1,12})$') { return "" }
        $name = "{0}{1}-{2}{3}.jpg" -f $src.prefix, $ratingKey, $Matches[1], $(if ($wide) { "-w" } else { "" })
        if (-not $wanted.Contains($name)) {
            $w = if ($wide) { 480 } else { 300 }
            $h = if ($wide) { 270 } else { 450 }
            $wanted[$name] = @{ base = $src.base; token = $src.token; path = "/photo/:/transcode?width=$w&height=$h&minSize=1&upscale=1&url=" + [Uri]::EscapeDataString($path) }
        }
        return $name
    }

    function Get-Iso($unix) {
        if (-not $unix) { return "" }
        return [DateTimeOffset]::FromUnixTimeSeconds([int64]$unix).UtcDateTime.ToString("yyyy-MM-ddTHH:mm:ssZ")
    }

    function Convert-Item($src, $m, [bool]$wide) {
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
            thumb        = Get-ThumbName $src $m.ratingKey $m.thumb $wide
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

    # One server's movie and show libraries plus its On Deck. $src: base, token, prefix, machineId,
    # name, owned. Watched state and On Deck are this Plex account's own, on a shared server too.
    function Read-Server($src, [int]$timeout) {
        $libraries = New-Object System.Collections.ArrayList
        foreach ($sec in @((Get-Plex $src.base $src.token "/library/sections" $timeout).Directory)) {
            if (-not $sec -or ($sec.type -ne "movie" -and $sec.type -ne "show")) { continue }
            # Libraries with no metadata agent (home videos, the YouTube folder) have 16:9 thumbnails.
            $wide = ($sec.agent -eq "tv.plex.agents.none" -or $sec.agent -eq "com.plexapp.agents.none")
            $all = Get-Plex $src.base $src.token ("/library/sections/{0}/all?sort=addedAt:desc" -f $sec.key) ($timeout * 4)
            $items = New-Object System.Collections.ArrayList
            foreach ($m in @($all.Metadata)) { if ($m) { [void]$items.Add((Convert-Item $src $m $wide)) } }
            [void]$libraries.Add([ordered]@{
                key = $src.prefix + [string]$sec.key; title = [string]$sec.title; kind = [string]$sec.type; wide = $wide
                server = $src.machineId; serverName = $src.name; owned = $src.owned; items = $items
            })
        }
        # On Deck: what Plex would put in "Continue watching". Wide art for the DVR's Continue row:
        # an episode's own still, or a movie's backdrop.
        $deck = New-Object System.Collections.ArrayList
        foreach ($m in @((Get-Plex $src.base $src.token "/library/onDeck" $timeout).Metadata)) {
            if (-not $m) { continue }
            $item = Convert-Item $src $m $false
            $artPath = if ($m.type -eq "episode") { $m.thumb } elseif ($m.art) { $m.art } else { $m.thumb }
            $item.art = Get-ThumbName $src $m.ratingKey $artPath $true
            $item.server = $src.machineId
            [void]$deck.Add($item)
        }
        return @{ libraries = $libraries; deck = $deck }
    }

    # This server, read locally.
    $identity = Get-Plex $Plex $token "/identity"
    $root = Get-Plex $Plex $token "/"
    $own = @{ base = $Plex; token = $token; prefix = ""; machineId = [string]$identity.machineIdentifier; name = [string]$root.friendlyName; owned = $true }
    $mine = Read-Server $own 30
    $libraries = New-Object System.Collections.ArrayList
    $deck = New-Object System.Collections.ArrayList
    foreach ($l in $mine.libraries) { [void]$libraries.Add($l) }
    foreach ($d in $mine.deck) { [void]$deck.Add($d) }
    $servers = New-Object System.Collections.ArrayList
    [void]$servers.Add([ordered]@{ machineId = $own.machineId; name = $own.name; owned = $true })

    # Servers friends share with this account, found through plex.tv the way the Plex app finds them.
    $notes = @()
    $shared = @()
    try {
        $tvHeaders = @{ "X-Plex-Token" = $token; "Accept" = "application/json"; "X-Plex-Client-Identifier" = "jaredluyster-dvr-sync"; "X-Plex-Product" = "DVR sync" }
        $resources = Invoke-RestMethod -Uri "https://clients.plex.tv/api/v2/resources?includeHttps=1&includeRelay=1" -Headers $tvHeaders -TimeoutSec 30
        $shared = @($resources | Where-Object { $_ -and $_.provides -match "server" -and -not $_.owned -and $_.accessToken -and $_.clientIdentifier })
    } catch {
        $notes += "plex.tv lookup failed, kept shared servers' last sync: " + $_.Exception.Message
        # Fall back to every cached shared server.
        $shared = @(Get-ChildItem -Path $StateDir -Filter "shared-*.json" -ErrorAction SilentlyContinue | ForEach-Object {
            $c = Get-Content -Raw $_.FullName | ConvertFrom-Json
            [pscustomobject]@{ clientIdentifier = $c.machineId; name = $c.name; accessToken = ""; connections = @() }
        })
    }

    foreach ($r in $shared) {
        $machineId = [string]$r.clientIdentifier
        $prefix = (($machineId.ToLower() -replace '[^0-9a-z]', '') + "00000000").Substring(0, 8) + "-"
        $cacheFile = Join-Path $StateDir ("shared-{0}.json" -f $prefix.TrimEnd("-"))
        $src = @{ base = ""; token = [string]$r.accessToken; prefix = $prefix; machineId = $machineId; name = [string]$r.name; owned = $false }
        $got = $null
        # Its public address first, then Plex's relay. Its LAN address is on the friend's network.
        $conns = @($r.connections | Where-Object { $_ -and $_.uri -and ($r.publicAddressMatches -or -not $_.local) } | Sort-Object @{ e = { [bool]$_.relay } })
        foreach ($c in $conns) {
            try {
                $src.base = [string]$c.uri
                $got = Read-Server $src 30
                break
            } catch { $got = $null }
        }
        if ($got) {
            $copy = [ordered]@{ machineId = $machineId; name = $src.name; syncedAt = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ"); libraries = $got.libraries; deck = $got.deck }
            Set-Content -Path $cacheFile -Value ($copy | ConvertTo-Json -Depth 8 -Compress) -Encoding utf8
        } elseif (Test-Path $cacheFile) {
            $copy = Get-Content -Raw $cacheFile | ConvertFrom-Json
            $got = @{ libraries = @($copy.libraries); deck = @() }
            foreach ($l in $got.libraries) { $l | Add-Member -NotePropertyName staleSince -NotePropertyValue $copy.syncedAt -Force }
            $notes += "{0} unreachable, kept its sync from {1}" -f $src.name, $copy.syncedAt
        } else {
            $notes += "{0} unreachable and never synced" -f $src.name
            continue
        }
        foreach ($l in $got.libraries) { [void]$libraries.Add($l) }
        foreach ($d in $got.deck) { [void]$deck.Add($d) }
        [void]$servers.Add([ordered]@{ machineId = $machineId; name = $src.name; owned = $false })
    }

    $snapshot = [ordered]@{
        version   = 1
        syncedAt  = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
        server    = [ordered]@{ machineId = $own.machineId; name = $own.name }
        servers   = $servers
        onDeck    = $deck
        libraries = $libraries
    }

    # Posters first, so the page never points at an image that isn't there yet. On Deck art and this
    # server's posters go first; a big shared library fills in over a few runs.
    # A friend's server is asked gently: paced, a smaller share per run, and left alone for the rest
    # of the run after a few failures in a row (a busy server answers 503).
    $new = 0; $failed = 0; $left = 0
    $sharedTried = 0; $streak = @{}; $resting = @{}
    # Wide art first, then this server's posters, then shared ones, each newest first (the order
    # they were found in, which is what the page shows first).
    $tiers = @((New-Object System.Collections.ArrayList), (New-Object System.Collections.ArrayList), (New-Object System.Collections.ArrayList))
    foreach ($k in $wanted.Keys) {
        $t = if ($k -match '-w\.jpg$') { 0 } elseif ($wanted[$k].base -ne $Plex) { 2 } else { 1 }
        [void]$tiers[$t].Add($k)
    }
    # Shared posters take turns across libraries, so each shelf's newest titles fill in first.
    $sharedOrder = New-Object System.Collections.ArrayList
    $seen = @{}
    $sharedLibs = @($libraries | Where-Object { -not $_.owned })
    $longest = 0; foreach ($l in $sharedLibs) { $longest = [Math]::Max($longest, @($l.items).Count) }
    for ($n = 0; $n -lt $longest; $n++) {
        foreach ($l in $sharedLibs) {
            $it = @($l.items)
            if ($n -lt $it.Count -and $it[$n].thumb -and $wanted.Contains($it[$n].thumb) -and -not $seen.ContainsKey($it[$n].thumb)) {
                $seen[$it[$n].thumb] = $true; [void]$sharedOrder.Add($it[$n].thumb)
            }
        }
    }
    foreach ($k in $tiers[2]) { if (-not $seen.ContainsKey($k)) { [void]$sharedOrder.Add($k) } }
    $order = @($tiers[0]) + @($tiers[1]) + @($sharedOrder)
    foreach ($name in $order) {
        if ($done.ContainsKey($name)) { continue }
        $w = $wanted[$name]
        if (-not $w.token) { continue }
        $isShared = ($w.base -ne $Plex)
        if ($MaxNewPosters -gt 0 -and ($new + $failed) -ge $MaxNewPosters) { $left++; continue }
        if ($isShared -and ($resting.ContainsKey($w.base) -or ($MaxNewPosters -gt 0 -and $sharedTried -ge $MaxSharedPosters))) { $left++; continue }
        if ($isShared) { $sharedTried++; Start-Sleep -Milliseconds 250 }
        try {
            $res = Invoke-WebRequest -Uri ($w.base + $w.path) -Headers @{ "X-Plex-Token" = $w.token } -UseBasicParsing -TimeoutSec 30
            Put-R2 ("plex-thumbs/" + $name) $res.Content "image/jpeg"
            Add-Content -Path $Uploaded -Value $name -Encoding ascii
            $done[$name] = $true
            $new++
            $streak[$w.base] = 0
        } catch {
            $failed++
            $streak[$w.base] = 1 + [int]$streak[$w.base]
            if ($isShared -and $streak[$w.base] -ge 5) {
                $resting[$w.base] = $true
                Write-Log ("poster {0} failed: {1}; leaving that server's posters for a later run" -f $name, $_.Exception.Message)
            } else {
                Write-Log ("poster {0} failed: {1}" -f $name, $_.Exception.Message)
            }
        }
    }
    # A poster not uploaded (yet) is left out of the snapshot (the page shows the title instead).
    foreach ($lib in $libraries) { foreach ($i in $lib.items) { if ($i.thumb -and -not $done.ContainsKey($i.thumb)) { $i.thumb = "" } } }
    foreach ($i in $deck) {
        if ($i.thumb -and -not $done.ContainsKey($i.thumb)) { $i.thumb = "" }
        if ($i.art -and -not $done.ContainsKey($i.art)) { $i.art = "" }
    }

    $json = $snapshot | ConvertTo-Json -Depth 8 -Compress
    Put-R2 "plex.json" ([Text.Encoding]::UTF8.GetBytes($json)) "application/json"

    foreach ($n in $notes) { Write-Log $n }
    $count = 0; foreach ($lib in $libraries) { $count += @($lib.items).Count }
    $where = if ($OutDir) { "wrote to $OutDir" } else { "uploaded" }
    Write-Log ("{0}: {1} servers, {2} libraries, {3} items, {4} on deck; {5} new posters, {6} failed, {7} for later runs" -f $where, $servers.Count, $libraries.Count, $count, $deck.Count, $new, $failed, $left)
    exit 0
} catch {
    Write-Log ("FAILED: " + $_.Exception.Message)
    exit 1
}
