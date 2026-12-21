// Serves /dashboard/api/* for dashboard.jaredluyster.com: the data behind the wall dashboard
// (clock, weather, radar, scores, headlines). Pages calls this by the absolute /dashboard/api/
// path even on the subdomain, because Pages only runs a Function for the path as requested,
// never one a middleware rewrite produces.
//
// Public and keyless: everything is read-only and comes from free upstreams, so there is no
// Access gate and no secret.
//
//   GET twc/...    weather, forecast, alerts, UV, places and radar, in the shapes the page was
//                  written for (_lib/twc.mjs)
//   GET sports     ESPN scoreboards (?leagues=NBA,MLB &dateOffset=-1 &raw=1)   (_lib/espn-news.mjs)
//   GET news       NPR headlines plus a local-news search (?city= &state= &stateFull=)
//
// Responses are cached at Cloudflare's edge per URL, so one wall display refreshing every few
// seconds costs the upstreams one request per TTL, not one per refresh.

import { handleTwc, TWC_TTL_SECONDS } from "../_lib/twc.mjs";
import { produceNews, produceSports } from "../_lib/espn-news.mjs";

interface Env {
  ASSETS: { fetch(input: Request | URL | string): Promise<Response> };
}

interface Context {
  request: Request;
  env: Env;
  params: { path?: string | string[] };
  waitUntil(promise: Promise<unknown>): void;
}

const SPORTS_TTL = 30;
const NEWS_TTL = 5 * 60;

// The page tacks on an apiKey it no longer needs and a `_` cache-buster; neither should split
// the cache.
const IGNORED_PARAMS = ["apiKey", "_"];

function cacheKey(url: URL): Request {
  const key = new URL(url);
  for (const name of IGNORED_PARAMS) key.searchParams.delete(name);
  key.searchParams.sort();
  return new Request(key.toString(), { method: "GET" });
}

function json(body: unknown, status = 200, ttl = 0): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": ttl > 0 ? `public, max-age=${ttl}` : "no-store",
    },
  });
}

async function route(subpath: string, url: URL, env: Env): Promise<{ response: Response; ttl: number }> {
  if (subpath.startsWith("/twc/")) {
    const twcPath = subpath.slice("/twc".length);
    const response = await handleTwc(twcPath, url.searchParams, { ASSETS: env.ASSETS, ORIGIN: url.origin });
    const isTile = twcPath.startsWith("/v3/TileServer/tile/");
    // Tiles set their own Cache-Control (immutable for known frames); JSON gets the route's TTL.
    const ttl = isTile ? 0 : TWC_TTL_SECONDS[twcPath as keyof typeof TWC_TTL_SECONDS] ?? 0;
    if (!isTile && response.ok && ttl > 0) response.headers.set("Cache-Control", `public, max-age=${ttl}`);
    return { response, ttl: isTile ? tileTtl(response) : ttl };
  }
  const query = Object.fromEntries(url.searchParams);
  if (subpath === "/sports") return { response: json(await produceSports({ query }), 200, SPORTS_TTL), ttl: SPORTS_TTL };
  if (subpath === "/news") return { response: json(await produceNews({ query }), 200, NEWS_TTL), ttl: NEWS_TTL };
  return { response: json({ error: "not found" }, 404), ttl: 0 };
}

// A tile response says how long it may be kept; mirror that into the edge cache.
function tileTtl(response: Response): number {
  const match = /max-age=(\d+)/.exec(response.headers.get("Cache-Control") ?? "");
  return response.ok && match ? Number(match[1]) : 0;
}

export const onRequest = async (context: Context): Promise<Response> => {
  const { request, env } = context;
  if (request.method !== "GET" && request.method !== "HEAD") {
    return json({ error: "method not allowed" }, 405);
  }

  const url = new URL(request.url);
  const segments = Array.isArray(context.params.path) ? context.params.path : [context.params.path ?? ""];
  const subpath = "/" + segments.filter(Boolean).join("/");

  const cache = (globalThis as unknown as { caches: { default: Cache } }).caches.default;
  const key = cacheKey(url);
  const hit = await cache.match(key);
  if (hit) return hit;

  try {
    const { response, ttl } = await route(subpath, url, env);
    if (response.ok && ttl > 0) {
      // Edge cache for as long as the browser may keep it; put() needs its own copy.
      const stored = response.clone();
      stored.headers.set("Cache-Control", `public, s-maxage=${ttl}, max-age=${ttl}`);
      context.waitUntil(cache.put(key, stored));
    }
    return response;
  } catch (error) {
    return json({ error: (error as Error)?.message || "upstream request failed" }, 502);
  }
};
