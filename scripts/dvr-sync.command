#!/bin/bash
# Manual DVR sync from the Mac: the YouTube "DVR" playlist. Double-click in Finder.
# Needs ~/dvr-sync/google-client.json (see dvr-youtube-auth.mjs). The first run opens Google's
# sign-in and asks for the Cloudflare token; both are saved, readable only by you, in ~/dvr-sync/
# (never in the repo). Delete a token file to be asked again.
cd "$(dirname "$0")/.." || exit 1
umask 077
state="$HOME/dvr-sync"
mkdir -p "$state"

node="$(command -v node)"
if [ -z "$node" ]; then
    [ -s "$HOME/.nvm/nvm.sh" ] && . "$HOME/.nvm/nvm.sh" >/dev/null
    node="$(command -v node)"
fi
for p in "$HOME/.homebrew/bin/node" /opt/homebrew/bin/node /usr/local/bin/node; do
    [ -z "$node" ] && [ -x "$p" ] && node="$p"
done
if [ -z "$node" ] || ! "$node" -e 'process.exit(typeof fetch === "function" ? 0 : 1)'; then
    echo "Node 18 or newer was not found on this Mac."
    exit 1
fi

if [ ! -s "$state/google-client.json" ]; then
    echo "Not set up yet: save your Google OAuth client (Desktop app) as $state/google-client.json"
    exit 1
fi
[ -s "$state/youtube-token.json" ] || "$node" scripts/dvr-youtube-auth.mjs || exit 1

export DVR_R2_TOKEN_FILE="${DVR_R2_TOKEN_FILE:-$state/r2-token.txt}"
if [ ! -s "$DVR_R2_TOKEN_FILE" ]; then
    read -rsp "Paste the Cloudflare R2 write token, then press Return (nothing shows as you paste): " value
    echo
    [ -n "$value" ] && printf '%s' "$value" > "$DVR_R2_TOKEN_FILE"
fi

"$node" scripts/dvr-youtube-sync.mjs
