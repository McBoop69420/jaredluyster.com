// One-time sign-in for dvr-youtube-sync.mjs: opens Google's consent page, asks for read-only YouTube
// access (youtube.readonly), and saves the refresh token to ~/dvr-sync/youtube-token.json.
// Revoke any time at https://myaccount.google.com/permissions.
//
// Needs ~/dvr-sync/google-client.json: a Google Cloud OAuth client of type "Desktop app" in a project
// with the YouTube Data API v3 enabled. Google's reply comes back to a one-shot listener on
// 127.0.0.1 (PKCE + state checked), so nothing is exposed to the network.
//
// --no-browser prints the sign-in link instead of opening the browser.
import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { STATE_DIR, getJson, isoNow, readJson } from "./dvr-lib.mjs";

const CLIENT = join(STATE_DIR, "google-client.json");
const TOKEN = join(STATE_DIR, "youtube-token.json");
if (!existsSync(CLIENT)) throw new Error(`Put the downloaded OAuth client JSON at ${CLIENT} first`);
const file = readJson(CLIENT);
const client = file.installed || file.web;

const verifier = randomBytes(48).toString("base64url");
const state = randomBytes(24).toString("base64url");

const server = createServer();
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const redirect = `http://127.0.0.1:${server.address().port}`;
const url = "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({
    client_id: client.client_id, redirect_uri: redirect, response_type: "code",
    scope: "https://www.googleapis.com/auth/youtube.readonly", access_type: "offline", prompt: "consent",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", state,
});
console.log(`Sign in with this link:\n${url}`);
if (!process.argv.includes("--no-browser")) execFile("open", [url]);

const timer = setTimeout(() => { console.error("Timed out waiting for the Google sign-in"); process.exit(1); }, 10 * 60 * 1000);
const code = await new Promise((resolve, reject) => {
    server.on("request", (req, res) => {
        const q = new URL(req.url, redirect).searchParams;
        if (!q.has("code") && !q.has("error")) { res.writeHead(404).end(); return; }
        const ok = q.get("state") === state && q.get("code");
        const msg = ok ? "Signed in. The DVR can now read your YouTube DVR playlist. You can close this tab." : "Sign-in didn't finish.";
        res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", Connection: "close" }).end(msg);
        ok ? resolve(q.get("code")) : reject(new Error(q.get("error") || "unexpected reply"));
    });
});
clearTimeout(timer);
server.close();

const tok = await getJson("https://oauth2.googleapis.com/token", { method: "POST", body: new URLSearchParams({
    client_id: client.client_id, client_secret: client.client_secret, code,
    code_verifier: verifier, grant_type: "authorization_code", redirect_uri: redirect,
}) });
if (!tok.refresh_token) throw new Error("Google didn't return a refresh token");
writeFileSync(TOKEN, JSON.stringify({ refresh_token: tok.refresh_token, scope: tok.scope, savedAt: isoNow() }, null, 2), { mode: 0o600 });
console.log(`Saved the read-only YouTube sign-in to ${TOKEN}`);
