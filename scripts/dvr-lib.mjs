// Shared by the DVR sync scripts: the state folder (~/dvr-sync), the log, and writes to the private
// jaredluyster-dvr R2 bucket through the Cloudflare API.
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const STATE_DIR = join(homedir(), "dvr-sync");
export const LOG_FILE = join(STATE_DIR, "dvr-plex-sync.log");
mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });

// Files copied over from the Windows job can start with a byte order mark.
export const readText = (file) => readFileSync(file, "utf8").replace(/^﻿/, "").trim();
export const readJson = (file) => JSON.parse(readText(file));
export const isoNow = () => new Date().toISOString().replace(/\.\d+Z$/, "Z");
export const localStamp = () => new Date().toLocaleString("sv-SE"); // yyyy-MM-dd HH:mm:ss

export function writeLog(msg) {
    const line = `${localStamp()}  ${msg}`;
    appendFileSync(LOG_FILE, line + "\n");
    console.log(line);
}

export function trimLog() {
    if (existsSync(LOG_FILE) && statSync(LOG_FILE).size > 512 * 1024) {
        writeFileSync(LOG_FILE, readText(LOG_FILE).split(/\r?\n/).slice(-2000).join("\n") + "\n");
    }
}

// fetch with a timeout, that throws on a bad status and says why a connection failed.
export async function request(url, { timeout = 30, ...options } = {}) {
    let res;
    try {
        res = await fetch(url, { ...options, signal: AbortSignal.timeout(timeout * 1000) });
    } catch (e) {
        throw new Error(`${new URL(url).host}: ${e.cause?.code || e.cause?.message || e.message}`);
    }
    if (!res.ok) {
        const body = (await res.text().catch(() => "")).slice(0, 300);
        throw new Error(`${new URL(url).host}${new URL(url).pathname}: HTTP ${res.status} ${body}`);
    }
    return res;
}

export const getJson = async (url, options) => (await request(url, options)).json();

// Token: the file named by DVR_R2_TOKEN_FILE, else ~/dvr-sync/r2-token.txt, else CLOUDFLARE_API_TOKEN.
// CLOUDFLARE_ACCOUNT_ID is used if set, else looked up from the token. Returns put(key, bytes, type).
export async function connectR2(bucket = "jaredluyster-dvr") {
    const fallback = join(STATE_DIR, "r2-token.txt");
    const file = process.env.DVR_R2_TOKEN_FILE || (existsSync(fallback) ? fallback : "");
    const token = (file ? readText(file) : "") || process.env.CLOUDFLARE_API_TOKEN;
    if (!token) throw new Error("No Cloudflare token: set DVR_R2_TOKEN_FILE or CLOUDFLARE_API_TOKEN");
    const headers = { Authorization: `Bearer ${token}` };
    let account = process.env.CLOUDFLARE_ACCOUNT_ID;
    if (!account) {
        const list = await getJson("https://api.cloudflare.com/client/v4/accounts", { headers });
        account = list.result?.[0]?.id;
        if (!account) throw new Error("The Cloudflare token can't see any account; set CLOUDFLARE_ACCOUNT_ID");
    }
    const base = `https://api.cloudflare.com/client/v4/accounts/${account}/r2/buckets/${bucket}/objects/`;
    return async (key, body, type) => {
        await request(base + key, { method: "PUT", headers: { ...headers, "Content-Type": type }, body, timeout: 60 });
    };
}
