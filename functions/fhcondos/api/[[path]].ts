// Serves /fhcondos/api/* for fhcondos.jaredluyster.com: the condo owners' hub, one private
// document in R2 (FHCONDOS bucket, key hub.json). Pages calls it by that absolute path even on
// the subdomain, because the middleware leaves /fhcondos/* alone and Pages only runs a Function
// for the path as requested, never for one a middleware rewrite produces.
//
// Nothing here is public. Gated twice, the same layering as the comic planner:
//   1. a `fhcondos` Access application covers the whole fhcondos.jaredluyster.com host, and its
//      policy is the list of owners allowed in;
//   2. this Function checks the signed Access JWT itself, so the ungated *.pages.dev copy and
//      the apex's /fhcondos/ path get nothing (the host check below), and anyone holding a
//      token for some other Access app is refused (FHCONDOS_ACCESS_AUD, when set).
//
// Reading needs any signed-in owner. Writing needs an email in FHCONDOS_EDITOR_EMAILS (a SECRET,
// the repo is public). Until that secret is set every route answers 503 (fails closed).
//
//   GET  hub            the hub, its ETag, and whether this login may edit
//   PUT  hub            replace it (If-Match: the ETag it loaded, or "new" for the first save)
//   POST complete/<id>  mark an upkeep item done today; a repeating one moves to its next date
//   GET    file/<id>    a stored document (any signed-in owner); PDFs and images show in the page, the rest download
//   PUT    file/<id>    store or replace a document (editors; raw body, X-File-Name header, 50 MB)
//   DELETE file/<id>    remove it (editors)

import { parseAllowlist, verifyAccessJwt, type AccessEnv } from "../../redzone/_lib/access.ts";
import { completeUpkeep, emptyHub, INLINE_TYPES, isId, normalizeHub, safeFileName, todayIn, type Hub } from "../_lib/hub.ts";

interface Env {
  FHCONDOS?: R2Bucket;
  FHCONDOS_EDITOR_EMAILS?: string; // SECRET
  FHCONDOS_ACCESS_AUD?: string; // optional: the `fhcondos` Access app's AUD tag
  ACCESS_TEAM_DOMAIN?: string;
  // Local dev only (`wrangler pages dev --binding FHCONDOS_DEV_EMAIL=...`): skips the JWT check,
  // and only ever on a localhost host, so it can't open the real store.
  FHCONDOS_DEV_EMAIL?: string;
}

type Context = { request: Request; env: Env; params: { path?: string | string[] } };

const HOST = "fhcondos.jaredluyster.com";
const DEV_HOSTS = new Set(["localhost", "127.0.0.1", "fhcondos.localhost"]);
const TIME_ZONE = "America/New_York";
const KEY = "hub.json";
const MAX_BYTES = 1024 * 1024;
const MAX_FILE_BYTES = 50 * 1024 * 1024; // per document

export const onRequest = async (context: Context): Promise<Response> => {
  const { request, env } = context;
  const host = new URL(request.url).hostname.toLowerCase();
  const isDev = DEV_HOSTS.has(host);
  if (host !== HOST && !isDev) return json({ error: "not-found" }, 404);
  if (!env.FHCONDOS) return json({ error: "not-configured" }, 503);
  const editors = parseAllowlist(env.FHCONDOS_EDITOR_EMAILS);
  if (!editors.size) return json({ error: "not-configured" }, 503);

  let email: string | null;
  if (isDev) {
    if (!env.FHCONDOS_DEV_EMAIL) return json({ error: "not-found" }, 404);
    email = env.FHCONDOS_DEV_EMAIL.toLowerCase();
  } else {
    const auth = await readerEmail(request, env);
    if (!auth.ok) return json({ error: auth.error }, auth.status);
    email = auth.email;
  }
  const canEdit = editors.has(email);

  const raw = context.params.path;
  const seg = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const method = request.method;

  if (seg.length === 1 && seg[0] === "hub") {
    if (method === "GET" || method === "HEAD") return getHub(env.FHCONDOS, method, canEdit, email);
    if (method === "PUT") {
      if (!canEdit) return json({ error: "forbidden" }, 403);
      return putHub(request, env.FHCONDOS);
    }
    return json({ error: "method-not-allowed" }, 405, { Allow: "GET, HEAD, PUT" });
  }
  if (seg.length === 2 && seg[0] === "complete" && isId(seg[1])) {
    if (method !== "POST") return json({ error: "method-not-allowed" }, 405, { Allow: "POST" });
    if (!canEdit) return json({ error: "forbidden" }, 403);
    return complete(env.FHCONDOS, seg[1]);
  }
  if (seg.length === 2 && seg[0] === "file" && isId(seg[1])) {
    const key = `files/${seg[1]}`;
    if (method === "GET" || method === "HEAD") return getFile(env.FHCONDOS, key, method);
    if (method === "PUT" || method === "DELETE") {
      if (!canEdit) return json({ error: "forbidden" }, 403);
      if (method === "DELETE") {
        await env.FHCONDOS.delete(key);
        return json({ ok: true });
      }
      return putFile(request, env.FHCONDOS, key);
    }
    return json({ error: "method-not-allowed" }, 405, { Allow: "GET, HEAD, PUT, DELETE" });
  }
  return json({ error: "not-found" }, 404);
};

// A document the owners keep here: the bytes go in the private bucket under files/<doc id>, and
// are only ever served through this Function (so only a signed-in owner can fetch them).
async function putFile(request: Request, bucket: R2Bucket, key: string): Promise<Response> {
  const declared = Number(request.headers.get("Content-Length") ?? "0");
  if (declared > MAX_FILE_BYTES) return json({ error: "too-large" }, 413);
  const body = await request.arrayBuffer();
  if (body.byteLength === 0) return json({ error: "empty" }, 400);
  if (body.byteLength > MAX_FILE_BYTES) return json({ error: "too-large" }, 413);
  const type = (request.headers.get("Content-Type") ?? "").split(";")[0].trim().toLowerCase() || "application/octet-stream";
  let name = "document";
  try {
    name = safeFileName(decodeURIComponent(request.headers.get("X-File-Name") ?? ""));
  } catch {
    // a malformed escape: keep the default name
  }
  await bucket.put(key, body, { httpMetadata: { contentType: type }, customMetadata: { name } });
  return json({ ok: true, file: { name, size: body.byteLength, type } });
}

async function getFile(bucket: R2Bucket, key: string, method: string): Promise<Response> {
  const obj = await bucket.get(key);
  if (!obj) return json({ error: "not-found" }, 404);
  const type = obj.httpMetadata?.contentType ?? "";
  const inline = INLINE_TYPES.has(type);
  const name = safeFileName(obj.customMetadata?.name ?? "document");
  return new Response(method === "HEAD" ? null : obj.body, {
    headers: {
      "Content-Type": inline ? type : "application/octet-stream",
      // Download unless it is a type that is safe to show in the page; the name is sanitized and
      // sent in both the plain and the UTF-8 form.
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${name.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "X-Content-Type-Options": "nosniff",
      // Downloads get a sandbox as belt and braces. It is left off the types shown in the page:
      // Chrome-based browsers refuse to display a PDF from a sandboxed response, and a PDF or
      // image can't run script on this origin anyway (and nosniff stops type guessing).
      ...(inline ? {} : { "Content-Security-Policy": "sandbox; default-src 'none'" }),
      "Cache-Control": "private, no-store",
      ETag: obj.httpEtag,
    },
  });
}

type Reader = { ok: true; email: string } | { ok: false; status: 401 | 503; error: string };

async function readerEmail(request: Request, env: Env): Promise<Reader> {
  const header = request.headers.get("Cf-Access-Jwt-Assertion");
  const cookie = /(?:^|;\s*)CF_Authorization=([^;]+)/.exec(request.headers.get("Cookie") ?? "");
  const token = header || (cookie ? cookie[1] : null);
  if (!token) return { ok: false, status: 401, error: "unauthenticated" };
  const accessEnv: AccessEnv = { ACCESS_TEAM_DOMAIN: env.ACCESS_TEAM_DOMAIN, ACCESS_AUD: env.FHCONDOS_ACCESS_AUD };
  const v = await verifyAccessJwt(token, accessEnv);
  if (v.status === "unavailable") return { ok: false, status: 503, error: "auth-unavailable" };
  // A service token has no email; it was never granted this data.
  if (v.status !== "ok" || !v.email) return { ok: false, status: 401, error: "unauthenticated" };
  return { ok: true, email: v.email };
}

async function getHub(bucket: R2Bucket, method: string, canEdit: boolean, email: string): Promise<Response> {
  const obj = await bucket.get(KEY);
  let hub: Hub = emptyHub();
  if (obj) hub = normalizeHub(safeParse(await obj.text())) ?? emptyHub();
  const body = { hub, canEdit, email, today: todayIn(TIME_ZONE) };
  return new Response(method === "HEAD" ? null : JSON.stringify(body), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "private, no-store",
      ETag: obj ? obj.httpEtag : '"new"',
    },
  });
}

async function putHub(request: Request, bucket: R2Bucket): Promise<Response> {
  const text = await request.text();
  if (text.length > MAX_BYTES) return json({ error: "too-large" }, 413);
  const hub = normalizeHub(safeParse(text));
  if (!hub) return json({ error: "bad-hub" }, 400);

  // Optimistic concurrency: a save from a tab holding an older copy must not silently overwrite
  // newer work. The client sends the ETag it loaded; R2 refuses the write if the object moved on.
  const ifMatch = request.headers.get("If-Match");
  if (!ifMatch) return json({ error: "if-match-required" }, 428);
  let written: R2Object | null;
  // Cloudflare may turn a strong ETag into a weak one (W/"...") on the way through, so compare without the prefix.
  if (ifMatch.replace(/^W\//, "") === '"new"') {
    if (await bucket.head(KEY)) return conflict();
    written = await bucket.put(KEY, JSON.stringify(hub), { httpMetadata: { contentType: "application/json" } });
  } else {
    written = await bucket.put(KEY, JSON.stringify(hub), {
      httpMetadata: { contentType: "application/json" },
      onlyIf: { etagMatches: ifMatch.replace(/^W\//, "").replace(/"/g, "") },
    });
  }
  if (!written) return conflict();
  return json({ ok: true, hub }, 200, { ETag: written.httpEtag });
}

async function complete(bucket: R2Bucket, id: string): Promise<Response> {
  const obj = await bucket.get(KEY);
  if (!obj) return json({ error: "not-found" }, 404);
  const hub = normalizeHub(safeParse(await obj.text()));
  if (!hub) return json({ error: "bad-hub" }, 500);
  const next = completeUpkeep(hub, id, todayIn(TIME_ZONE));
  if (!next) return json({ error: "not-found" }, 404);
  const written = await bucket.put(KEY, JSON.stringify(next), {
    httpMetadata: { contentType: "application/json" },
    onlyIf: { etagMatches: obj.httpEtag.replace(/^W\//, "").replace(/"/g, "") },
  });
  if (!written) return conflict();
  return json({ ok: true, hub: next }, 200, { ETag: written.httpEtag });
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function conflict(): Response {
  return json({ error: "conflict" }, 412);
}

function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, no-store", ...extra },
  });
}
