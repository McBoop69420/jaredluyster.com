# Shared by the DVR sync scripts (dot-sourced): writes objects to the private jaredluyster-dvr R2
# bucket through the Cloudflare API. Token: the file named by DVR_R2_TOKEN_FILE (User environment,
# then process) if set, otherwise CLOUDFLARE_API_TOKEN. CLOUDFLARE_ACCOUNT_ID is used if set, else
# looked up from the token.

function Connect-DvrR2([string]$Bucket = "jaredluyster-dvr") {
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
}

function Put-R2([string]$key, [byte[]]$bytes, [string]$type) {
    Invoke-RestMethod -Method Put -Uri ($script:R2Base + $key) -Headers $script:CfHeaders -ContentType $type -Body $bytes -TimeoutSec 60 | Out-Null
}
