/** History: one small JSON document with daily counts, the latest result and recorded outages. */
export const KEEP_DAYS = 90;
export const emptyState = () => ({ updatedAt: null, services: {}, outages: [] });
export const dayKey = (date) => date.toISOString().slice(0, 10);

export function lastDays(count, now) {
  return Array.from({ length: count }, (_, i) => dayKey(new Date(now.getTime() - (count - 1 - i) * 86400000)));
}

/** The most recently updated of several copies. */
export function newest(...copies) {
  return copies.filter(Boolean).sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""))[0] ?? emptyState();
}

/** Adds one run of results. Returns a new state; the one passed in is left alone. */
export function record(previous, results, now) {
  const state = structuredClone(previous);
  const today = dayKey(now);
  const at = now.toISOString();
  const keep = new Set(lastDays(KEEP_DAYS, now));
  state.updatedAt = at;
  for (const [id, result] of Object.entries(results)) {
    const entry = (state.services[id] ??= { days: {} });
    entry.last = { at, ...result };
    if (["up", "slow", "down"].includes(result.state)) {
      const day = (entry.days[today] ??= { up: 0, slow: 0, down: 0 });
      day[result.state]++;
      const open = state.outages.find((o) => o.id === id && !o.end);
      if (result.state === "down" && !open) state.outages.push({ id, start: at, code: result.code, ...(result.reason && { reason: result.reason }) });
      if (result.state !== "down" && open) open.end = at;
    }
    for (const day of Object.keys(entry.days)) if (!keep.has(day)) delete entry.days[day];
  }
  // A service taken off the list leaves no outage open for ever.
  for (const id of Object.keys(state.services)) if (!(id in results)) delete state.services[id];
  state.outages = state.outages.filter((o) => o.id in results && (!o.end || keep.has(o.end.slice(0, 10))));
  return state;
}

/** Share of checks that answered, or null when there are none. */
export function uptime(days = {}, keys) {
  let good = 0, all = 0;
  for (const key of keys) {
    const day = days[key];
    if (!day) continue;
    good += day.up + day.slow;
    all += day.up + day.slow + day.down;
  }
  return all ? good / all : null;
}

export function dayState(day) {
  if (!day) return "none";
  if (day.down) return "down";
  return day.slow > day.up ? "slow" : "up";
}
