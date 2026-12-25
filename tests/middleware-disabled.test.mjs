// A switched-off tool answers 404 on its subdomain and its folder; everything else still routes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { onRequest } from "../functions/_middleware.ts";

async function get(url) {
  let served = null;
  const request = new Request(url);
  const res = await onRequest({
    request,
    next: async (r) => { served = new URL((r ?? request).url).pathname; return new Response("ok"); },
  });
  return { status: res.status, served };
}

test("redzone is off on its subdomain, its folder and its API", async () => {
  for (const url of [
    "https://redzone.jaredluyster.com/",
    "https://redzone.jaredluyster.com/redzone.js",
    "https://redzone.jaredluyster.com/redzone/api/bets",
    "https://jaredluyster.com/redzone",
    "https://jaredluyster.com/RedZone/",
    "https://jaredluyster.com/redzone/index.html",
  ]) assert.deepEqual(await get(url), { status: 404, served: null }, url);
});

test("other sites still route", async () => {
  assert.deepEqual(await get("https://jaredluyster.com/"), { status: 200, served: "/" });
  assert.deepEqual(await get("https://comic.jaredluyster.com/"), { status: 200, served: "/comic/" });
  assert.deepEqual(await get("https://dvr.jaredluyster.com/dvr/api/queue"), { status: 200, served: "/dvr/api/queue" });
  assert.deepEqual(await get("https://roto.jaredluyster.com/app.js"), { status: 200, served: "/roto/app.js" });
});
