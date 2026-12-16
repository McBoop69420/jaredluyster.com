// Sends the videos in the owner's private YouTube playlist named "DVR" to dvr.jaredluyster.com,
// where new ones join the watch queue (functions/dvr/_lib/dvr.ts importPlaylist). YouTube doesn't
// let any app read Watch Later, so the DVR playlist stands in for it. Read-only.
//
// Run by hand by scripts/dvr-sync.command. Needs, in ~/dvr-sync/ (never in the
// repo): google-client.json (Google Cloud OAuth client, Desktop app) and youtube-token.json (the
// read-only refresh token scripts/dvr-youtube-auth.mjs saves once). Without them it does nothing.
//
// --out <folder> writes youtube-playlist.json there instead of uploading.
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { STATE_DIR, connectR2, getJson, isoNow, localStamp, readJson, readText, writeLog } from "./dvr-lib.mjs";

const { values: args } = parseArgs({ options: {
    "out": { type: "string", default: "" },
    "playlist": { type: "string", default: "DVR" },
} });
const CLIENT = join(STATE_DIR, "google-client.json");
const TOKEN = join(STATE_DIR, "youtube-token.json");
const LAST = join(STATE_DIR, "youtube-last.txt");
const log = (msg) => writeLog(`youtube: ${msg}`);

// Logs a message once a day, not every run.
function logDaily(tag, msg) {
    const mark = `${tag} ${localStamp().slice(0, 10)}`;
    if (!existsSync(LAST) || readText(LAST) !== mark) {
        log(msg);
        writeFileSync(LAST, mark);
    }
}

// ISO 8601 duration (PT1H2M3S) to seconds.
function toSeconds(d) {
    const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(d || "");
    if (!m) return 0;
    const [days, hours, mins, secs] = m.slice(1).map((n) => Number(n || 0));
    return days * 86400 + hours * 3600 + mins * 60 + secs;
}

async function main() {
    if (!existsSync(CLIENT) || !existsSync(TOKEN)) {
        logDaily("unset", `not set up (no google-client.json or youtube-token.json in ${STATE_DIR}); skipping`);
        console.log("YouTube is not set up; skipped.");
        return;
    }
    const file = readJson(CLIENT);
    const client = file.installed || file.web;
    const refresh = readJson(TOKEN).refresh_token;
    if (!client?.client_id || !refresh) throw new Error("google-client.json or youtube-token.json is incomplete");

    const tok = await getJson("https://oauth2.googleapis.com/token", { method: "POST", body: new URLSearchParams({
        client_id: client.client_id, client_secret: client.client_secret, refresh_token: refresh, grant_type: "refresh_token",
    }) });
    const youtube = (path) => getJson(`https://www.googleapis.com/youtube/v3/${path}`, { headers: { Authorization: `Bearer ${tok.access_token}` } });

    // The playlist, found by its title among this account's own playlists.
    let playlist = null, page = "";
    do {
        const r = await youtube(`playlists?part=snippet&mine=true&maxResults=50${page ? `&pageToken=${page}` : ""}`);
        playlist = (r.items || []).find((p) => p.snippet.title.trim().toLowerCase() === args.playlist.toLowerCase());
        page = r.nextPageToken;
    } while (!playlist && page);
    if (!playlist) {
        logDaily("missing", `no playlist titled "${args.playlist}" on this YouTube account yet; skipping`);
        return;
    }

    // Its videos, in playlist order. Deleted and private videos are skipped: they can't be watched.
    const items = [];
    page = "";
    do {
        const r = await youtube(`playlistItems?part=snippet,contentDetails,status&maxResults=50&playlistId=${playlist.id}${page ? `&pageToken=${page}` : ""}`);
        for (const it of r.items || []) {
            const id = String(it.contentDetails?.videoId || "");
            if (!/^[A-Za-z0-9_-]{11}$/.test(id)) continue;
            const owner = it.snippet.videoOwnerChannelId;
            if (!owner && (it.status?.privacyStatus === "private" || /^(Deleted|Private) video$/i.test(it.snippet.title))) continue;
            items.push({
                id,
                title: it.snippet.title || "",
                channel: it.snippet.videoOwnerChannelTitle || "",
                channelUrl: owner ? `https://www.youtube.com/channel/${owner}` : "",
                addedAt: it.snippet.publishedAt || "",
                embeddable: true,
                duration: 0,
            });
        }
        page = r.nextPageToken;
    } while (page && items.length < 5000);

    // Length and whether the uploader allows playing it on other sites, 50 videos per request.
    for (let i = 0; i < items.length; i += 50) {
        const batch = items.slice(i, i + 50);
        const r = await youtube(`videos?part=contentDetails,status&id=${batch.map((b) => b.id).join(",")}`);
        const byId = new Map((r.items || []).map((v) => [v.id, v]));
        for (const b of batch) {
            const v = byId.get(b.id);
            if (!v) continue;
            b.duration = toSeconds(v.contentDetails?.duration);
            b.embeddable = v.status?.embeddable !== false;
        }
    }

    const json = JSON.stringify({ version: 1, syncedAt: isoNow(), title: playlist.snippet.title, items });
    if (args.out) writeFileSync(join(args.out, "youtube-playlist.json"), json);
    else await (await connectR2())("youtube-playlist.json", Buffer.from(json), "application/json");
    log(`playlist "${playlist.snippet.title}": ${items.length} videos`);
    writeFileSync(LAST, `ok ${items.length}`);
}

main().catch((e) => {
    const hint = /invalid_grant/.test(e.message) ? " (the YouTube sign-in was revoked or expired: run node scripts/dvr-youtube-auth.mjs again)" : "";
    log(`FAILED: ${e.message}${hint}`);
    rmSync(LAST, { force: true });
    process.exitCode = 1;
});
