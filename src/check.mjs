/** Requests each service and says whether it is up, slow, down or cannot be checked. */
export const SLOW_MS = 4000;
export const TIMEOUT_MS = 15000;
const RETRY_WAIT_MS = 10000;
const AGENT = "status-apps/1.0 (+https://status.shez.app)";
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/** Turns an HTTP answer into a state. */
export function classify(code, ms, headers = new Headers()) {
  // Vercel's bot challenge answers before the app does, so it says nothing about the app.
  if (headers.get("x-vercel-mitigated")) return "guarded";
  // 404 and 410: the deployment is gone. 402: Vercel has paused the project.
  if (code >= 500 || code === 404 || code === 410 || code === 402) return "down";
  return ms > SLOW_MS ? "slow" : "up";
}

async function request(url) {
  const started = performance.now();
  const elapsed = () => Math.round(performance.now() - started);
  try {
    const res = await fetch(url, { redirect: "manual", headers: { "user-agent": AGENT }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const ms = elapsed();
    await res.body?.cancel();
    return { state: classify(res.status, ms, res.headers), code: res.status, ms };
  } catch (error) {
    return { state: "down", code: null, ms: elapsed(), reason: error.name === "TimeoutError" ? "timed out" : "no answer" };
  }
}

/** Some services cost money to wake, so their state is read from another status page instead. */
async function fromFeed({ url, id }) {
  try {
    const res = await fetch(url, { headers: { "user-agent": AGENT }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const found = (await res.json()).services.find((s) => s.id === id);
    const state = { operational: "up", degraded: "slow", partial: "down", major: "down" }[found?.status];
    return { state: state ?? "none", code: null, ms: null, ...(found?.checkedAt && { at: found.checkedAt }) };
  } catch {
    return { state: "none", code: null, ms: null };
  }
}

/** Down only after three failed requests; slow only when two in a row are slow. */
export async function checkService(service, { retryWait = RETRY_WAIT_MS } = {}) {
  if (service.feed) return fromFeed(service.feed);
  // `check` is an address the app keeps open to monitors when the pages sit behind a bot challenge.
  const url = service.check ?? service.url;
  let result = await request(url);
  if (result.state === "slow") {
    const again = await request(url);
    if (again.state !== "down") result = again;
  }
  for (let i = 0; i < 2 && result.state === "down"; i++) {
    await wait(retryWait);
    result = await request(url);
  }
  return result;
}

export async function checkAll(services, options) {
  const results = await Promise.all(services.map((s) => checkService(s, options)));
  return Object.fromEntries(services.map((s, i) => [s.id, results[i]]));
}
