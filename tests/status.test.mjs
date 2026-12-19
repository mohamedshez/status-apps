import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { checkService, classify } from "../src/check.mjs";
import { due, emptyState, newest, record, uptime } from "../src/state.mjs";
import { duration, render, seconds, summary } from "../src/render.mjs";

const groups = JSON.parse(await readFile(new URL("../services.json", import.meta.url), "utf8"));
const services = groups.flatMap((g) => g.services);
const at = (text) => new Date(text);
const up = { state: "up", code: 200, ms: 120 };
const down = { state: "down", code: 503, ms: 90 };

let server, base, hits;
before(async () => {
  hits = {};
  server = createServer((req, res) => {
    const n = (hits[req.url] = (hits[req.url] ?? 0) + 1);
    if (req.url === "/flaky") res.statusCode = n === 1 ? 500 : 200;
    if (req.url === "/unhealthy") res.statusCode = 503;
    if (req.url === "/broken") res.statusCode = 500;
    if (req.url === "/login") { res.statusCode = 307; res.setHeader("location", "/broken"); }
    if (req.url === "/challenge") { res.statusCode = 429; res.setHeader("x-vercel-mitigated", "challenge"); }
    if (req.url === "/feed") return res.end(JSON.stringify({ services: [{ id: "cms", status: "major", checkedAt: "2026-01-01T08:00:00Z" }] }));
    res.end("ok");
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());
const check = (path) => checkService({ url: base + path }, { retryWait: 1 });

test("answers are sorted into states", () => {
  assert.equal(classify(200, 100), "up");
  assert.equal(classify(401, 100), "up");
  assert.equal(classify(200, 5000), "slow");
  for (const code of [402, 404, 410, 500, 503]) assert.equal(classify(code, 100), "down");
});

test("one failed request is not an outage, three are", async () => {
  assert.equal((await check("/flaky")).state, "up");
  assert.equal(hits["/flaky"], 2);
  assert.equal((await check("/broken")).state, "down");
  assert.equal(hits["/broken"], 3);
});

test("a sign-in redirect is up and is not followed", async () => {
  const seen = hits["/broken"];
  assert.equal((await check("/login")).state, "up");
  assert.equal(hits["/broken"], seen);
});

test("a bot challenge is never reported as up", async () => {
  assert.equal((await check("/challenge")).state, "guarded");
});

test("a health address is requested instead of a challenged page", async () => {
  const seen = hits["/challenge"];
  const service = (path) => ({ url: `${base}/challenge`, check: base + path });
  assert.equal((await checkService(service("/healthy"), { retryWait: 1 })).state, "up");
  assert.equal((await checkService(service("/unhealthy"), { retryWait: 1 })).state, "down");
  assert.equal(hits["/challenge"], seen);
});

test("a refused connection is down", async () => {
  const result = await checkService({ url: "http://127.0.0.1:1/" }, { retryWait: 1 });
  assert.deepEqual([result.state, result.code, result.reason], ["down", null, "no answer"]);
});

test("a feed is read without touching the service", async () => {
  const result = await checkService({ url: `${base}/never`, feed: { url: `${base}/feed`, id: "cms" } });
  assert.equal(result.state, "down");
  assert.equal(hits["/never"], undefined);
  assert.equal((await checkService({ url: base, feed: { url: `${base}/feed`, id: "gone" } })).state, "none");
});

test("an outage opens once, closes on recovery and counts towards uptime", () => {
  let s = record(emptyState(), { a: up }, at("2026-01-01T10:00:00Z"));
  s = record(s, { a: down }, at("2026-01-01T10:10:00Z"));
  s = record(s, { a: down }, at("2026-01-01T10:20:00Z"));
  assert.equal(s.outages.length, 1);
  s = record(s, { a: up }, at("2026-01-01T10:30:00Z"));
  assert.deepEqual(s.outages, [{ id: "a", start: "2026-01-01T10:10:00.000Z", code: 503, end: "2026-01-01T10:30:00.000Z" }]);
  assert.equal(uptime(s.services.a.days, ["2026-01-01"]), 0.5);
});

test("a check that says nothing neither counts nor ends an outage", () => {
  let s = record(emptyState(), { a: down }, at("2026-01-01T10:00:00Z"));
  s = record(s, { a: { state: "guarded", code: 429, ms: 10 } }, at("2026-01-01T10:10:00Z"));
  assert.equal(s.outages[0].end, undefined);
  assert.equal(uptime(s.services.a.days, ["2026-01-01"]), 0);
});

test("history older than 90 days and removed services are dropped", () => {
  let s = record(emptyState(), { a: down, b: down }, at("2026-01-01T10:00:00Z"));
  s = record(s, { a: up }, at("2026-01-01T11:00:00Z"));
  assert.deepEqual(Object.keys(s.services), ["a"]);
  s = record(s, { a: up }, at("2026-06-01T10:00:00Z"));
  assert.deepEqual(Object.keys(s.services.a.days), ["2026-06-01"]);
  assert.deepEqual(s.outages, []);
});

test("each service is checked once a day and a rebuild keeps its result", () => {
  const list = [{ id: "a" }, { id: "b" }];
  const first = record(emptyState(), { a: up }, at("2026-01-01T15:07:00Z"));
  assert.deepEqual(due(list, first, at("2026-01-01T23:00:00Z")), [{ id: "b" }]);
  assert.deepEqual(due(list, first, at("2026-01-02T00:01:00Z")), list);
  assert.deepEqual(record(first, {}, at("2026-01-01T23:00:00Z"), ["a", "b"]), first);
});

test("response times are shown in seconds", () => {
  assert.deepEqual([711, 1121, 1295, 20].map(seconds), ["0.7s", "1.1s", "1.3s", "0.1s"]);
  const now = at("2026-01-01T10:00:00Z");
  const html = render(groups, record(emptyState(), Object.fromEntries(services.map((s) => [s.id, { ...up, ms: 711 }])), now), now);
  assert.match(html, /data-ms="711">0\.7s</);
  assert.doesNotMatch(html, /\d ms/);
});

test("the newest copy of the history wins", () => {
  const old = { updatedAt: "2026-01-01T00:00:00Z" }, recent = { updatedAt: "2026-01-02T00:00:00Z" };
  assert.equal(newest(old, recent), recent);
  assert.equal(newest(recent, null), recent);
  assert.deepEqual(newest(null, null), emptyState());
});

test("the page lists every service and names what is wrong", () => {
  const now = at("2026-01-01T10:00:00Z");
  const good = Object.fromEntries(services.map((s) => [s.id, up]));
  assert.match(render(groups, record(emptyState(), good, now), now), /Everything <span>is up/);
  const state = record(emptyState(), { ...good, todo: down, "kash-health": { state: "guarded", code: 429, ms: 5 } }, now);
  const html = render(groups, state, now);
  for (const s of services) assert.ok(html.includes(new URL(s.url).host), s.name);
  assert.match(html, /1 service is/);
  assert.match(html, /Down: Todo\./);
  assert.match(html, /Could not be checked: KASH Health\./);
  assert.equal(summary(groups, state).services.length, services.length);
});

test("text from the service list is escaped", () => {
  const list = [{ group: "<b>", services: [{ id: "x", name: "<script>", about: "\"", url: "https://example.com/" }] }];
  const now = at("2026-01-01T10:00:00Z");
  const html = render(list, record(emptyState(), { x: up }, now), now);
  assert.ok(!html.includes("<script>,") && !html.includes("<b>") && html.includes("&#60;script&#62;"));
});

test("the list has unique ids and only https production addresses", () => {
  assert.equal(new Set(services.map((s) => s.id)).size, services.length);
  for (const s of services) assert.match(s.url, /^https:\/\/(?!.*\.dev\.)[a-z.]+\/$/);
});

test("durations read naturally", () => {
  assert.deepEqual([duration(1000), duration(3900000), duration(90000000)], ["1 min", "1 h 5 min", "1 d 1 h"]);
});
