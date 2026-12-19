/** One run: load history, check every service, save history, write the site to dist/. */
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { checkAll } from "./check.mjs";
import { dayKey, due, newest, record } from "./state.mjs";
import { render, summary } from "./render.mjs";

const root = new URL("../", import.meta.url);
const file = (path) => new URL(path, root);
const load = async (path) => {
  try {
    return JSON.parse(await readFile(file(path), "utf8"));
  } catch (error) {
    if (error.code === "ENOENT" || error instanceof SyntaxError) return null;
    throw error;
  }
};

const groups = JSON.parse(await readFile(file("services.json"), "utf8"));
const services = groups.flatMap((g) => g.services);
const snapshot = await load("data/history.json");
const before = newest(await load(".state/history.json"), snapshot);

const now = new Date();
// Starting the workflow by hand checks everything again; any other run leaves today's results alone.
const list = process.env.GITHUB_EVENT_NAME === "workflow_dispatch" ? services : due(services, before, now);
const results = await checkAll(list);
// Everything failing at once means this machine has no network, not that every site is down.
if (list.length === services.length && Object.values(results).every((r) => r.state === "down" || r.state === "none")) {
  throw new Error("No service answered. Nothing was recorded.");
}

const state = record(before, results, now, services.map((s) => s.id));
const json = JSON.stringify(state);
await mkdir(file(".state/"), { recursive: true });
await writeFile(file(".state/history.json"), json);
// The copy in Git is refreshed once a day, in case the cached one is lost.
if (!snapshot?.updatedAt || dayKey(new Date(snapshot.updatedAt)) !== dayKey(now)) await writeFile(file("data/history.json"), json + "\n");

await rm(file("dist/"), { recursive: true, force: true });
await cp(file("public/"), file("dist/"), { recursive: true });
await writeFile(file("dist/index.html"), render(groups, state, now));
await writeFile(file("dist/status.json"), JSON.stringify(summary(groups, state), null, 2));
console.log(`Checked ${list.length} of ${services.length}; the rest already have a result from today.`);
for (const s of list) console.log(`${results[s.id].state.padEnd(8)} ${String(results[s.id].code ?? "-").padEnd(4)} ${String(results[s.id].ms ?? "-").padStart(6)} ms  ${s.name}`);
