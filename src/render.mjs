import { dayState, lastDays, uptime } from "./state.mjs";

const BARS = 30;
const OUTAGES_SHOWN = 10;
const LABEL = { up: "Up", slow: "Slow", down: "Down", guarded: "Not checkable", none: "No data" };
const DAY_LABEL = { up: "up", slow: "slow", down: "had an outage", none: "no data" };

export const escape = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const percent = (share) => (share === null ? "–" : share === 1 ? "100%" : `${(Math.floor(share * 10000) / 100).toFixed(2)}%`);
const when = (iso) => {
  const text = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London", timeZoneName: "short" }).format(new Date(iso));
  return `<time datetime="${iso}">${text}</time>`;
};
/** 711 becomes "0.7s". */
export const seconds = (ms) => `${Math.max(0.1, ms / 1000).toFixed(1)}s`;
const host = (url) => new URL(url).host;
const stateOf = (state, id) => state.services[id]?.last?.state ?? "none";

export function duration(ms) {
  const minutes = Math.max(1, Math.round(ms / 60000));
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
  return `${Math.floor(minutes / 1440)} d ${Math.floor((minutes % 1440) / 60)} h`;
}

/** Machine-readable summary, published as status.json. */
export function summary(groups, state) {
  return {
    updatedAt: state.updatedAt,
    services: groups.flatMap((g) => g.services.map((s) => {
      const last = state.services[s.id]?.last;
      return { id: s.id, name: s.name, group: g.group, url: s.url, state: last?.state ?? "none", responseMs: last?.ms ?? null, checkedAt: last?.at ?? null };
    })),
  };
}

function bars(service, entry, days) {
  const rects = days.map((day, i) => {
    const kind = dayState(entry?.days[day]);
    return `<rect x="${i * 6}" width="4" height="22" class="${kind}"><title>${day}: ${DAY_LABEL[kind]}</title></rect>`;
  });
  const seen = days.filter((d) => entry?.days[d]);
  const bad = seen.filter((d) => dayState(entry.days[d]) === "down").length;
  const label = seen.length ? `${service.name}: ${bad} of the last ${seen.length} recorded days had an outage` : `${service.name}: no history yet`;
  return `<svg class="bars" viewBox="0 0 ${BARS * 6 - 2} 22" preserveAspectRatio="none" role="img" aria-label="${escape(label)}">${rects.join("")}</svg>`;
}

function row(service, state, days) {
  const entry = state.services[service.id];
  const kind = stateOf(state, service.id);
  const ms = kind === "down" ? null : entry?.last?.ms;
  const source = service.source ? ` <a class="source" href="${escape(service.source)}" aria-label="${escape(service.name)} source code">source</a>` : "";
  return `<tr role="row" class="is-${kind}" data-state="${kind}">
<th role="rowheader" scope="row"><span class="name">${escape(service.name)}</span><span class="about">${escape(service.about)}</span></th>
<td role="cell" class="address"><a href="${escape(service.url)}">${escape(host(service.url))}</a>${source}</td>
<td role="cell" class="state"><span class="pill ${kind}">${LABEL[kind]}</span></td>
<td role="cell" class="number response"${ms == null ? "" : ` data-ms="${ms}"`}>${ms == null ? "–" : seconds(ms)}</td>
<td role="cell" class="history">${bars(service, entry, days)}</td>
<td role="cell" class="number uptime">${percent(uptime(entry?.days, days))}</td>
</tr>`;
}

function outages(groups, state, now) {
  const names = Object.fromEntries(groups.flatMap((g) => g.services.map((s) => [s.id, s.name])));
  const list = state.outages.filter((o) => names[o.id]).sort((a, b) => b.start.localeCompare(a.start)).slice(0, OUTAGES_SHOWN);
  if (!list.length) return `<p class="empty">No outages recorded.</p>`;
  return `<ul class="outages">${list.map((o) => {
    const length = duration((o.end ? new Date(o.end) : now) - new Date(o.start));
    const cause = o.code ? `HTTP ${o.code}` : o.reason ?? "no answer";
    return `<li><strong>${escape(names[o.id])}</strong><span>${when(o.start)}</span><span>${o.end ? `down for about ${length}` : `down now, about ${length} so far`}</span><span>${escape(cause)}</span></li>`;
  }).join("")}</ul>`;
}

function headline(groups, state) {
  const services = groups.flatMap((g) => g.services);
  const of = (kind) => services.filter((s) => stateOf(state, s.id) === kind);
  const [down, slow, unknown] = [of("down"), of("slow"), [...of("guarded"), ...of("none")]];
  const names = (list) => list.map((s) => escape(s.name)).join(", ");
  const notes = [
    down.length && `Down: ${names(down)}.`,
    slow.length && `Slow: ${names(slow)}.`,
    unknown.length && `Could not be checked: ${names(unknown)}.`,
  ].filter(Boolean);
  const title = down.length ? `${down.length} ${down.length === 1 ? "service is" : "services are"} <span class="bad">down.</span>`
    : slow.length ? `Everything is up, <span class="warn">${slow.length} slow.</span>`
    : unknown.length ? `No outages <span>found.</span>`
    : `Everything <span>is up.</span>`;
  return { title, notes, up: services.length - down.length - unknown.length, total: services.length };
}

export function render(groups, state, now) {
  const days = lastDays(BARS, now);
  const { title, notes, up, total } = headline(groups, state);
  const times = Object.values(state.services).map((s) => s.last).filter((l) => l && l.state !== "down" && l.state !== "guarded" && l.ms != null).map((l) => l.ms).sort((a, b) => a - b);
  const median = times.length ? seconds(times[Math.floor(times.length / 2)]) : "–";
  const all = {};
  for (const { days: own } of Object.values(state.services)) for (const [key, d] of Object.entries(own)) {
    const sum = (all[key] ??= { up: 0, slow: 0, down: 0 });
    for (const kind of ["up", "slow", "down"]) sum[kind] += d[kind];
  }
  const body = groups.map((g, i) => `<tbody role="rowgroup"><tr role="row" class="group"><th role="columnheader" scope="colgroup" colspan="6" id="group-${i}">${escape(g.group)}<span>${g.services.length}</span></th></tr>
${g.services.map((s) => row(s, state, days)).join("\n")}</tbody>`).join("\n");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'">
<title>Status | shez.app</title>
<meta name="description" content="Daily status of the apps behind shez.app.">
<link rel="icon" href="icon.svg" type="image/svg+xml">
<link rel="preload" href="fonts/space-grotesk-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin>
<script src="theme.js"></script>
<link rel="stylesheet" href="style.css">
<script src="page.js" defer></script>
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
<header class="site-header"><div class="container header-inner">
<a class="brand" href="https://www.shez.app/"><span class="brand-mark" aria-hidden="true">s<span>_</span></span><span>shez.app<small>STATUS</small></span></a>
<button class="icon-button" id="theme" type="button" aria-label="Toggle colour theme"><svg class="sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg><svg class="moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z"/></svg></button>
</div></header>
<div class="location"><div class="container"><span><a href="https://www.shez.app/">shez.app</a> / status</span><span class="edition">SERVICE OVERVIEW</span></div></div>
<main id="main" data-updated="${state.updatedAt}">
<section class="hero"><div class="container hero-inner">
<div><p class="eyebrow">Daily status</p><h1>${title}</h1>${notes.map((n) => `<p class="note">${n}</p>`).join("")}<p class="stale" id="stale" hidden>These results are old: the scheduled check has not run recently.</p></div>
<dl class="plate">
<div><dt>Up</dt><dd>${up} of ${total}</dd></div>
<div><dt>Uptime, ${BARS} days</dt><dd>${percent(uptime(all, days))}</dd></div>
<div><dt>Typical response</dt><dd>${median}</dd></div>
<div><dt>Last checked</dt><dd id="checked">${when(state.updatedAt)}</dd></div>
</dl>
</div></section>
<section class="container section" aria-labelledby="services">
<div class="section-head"><h2 id="services">Services</h2><ul class="legend" aria-label="Colour key"><li><i class="up"></i>Up</li><li><i class="slow"></i>Slow</li><li><i class="down"></i>Outage</li><li><i class="none"></i>No data</li></ul></div>
<table role="table" aria-labelledby="services">
<thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col" data-sort="name">Project</th><th role="columnheader" scope="col" data-sort="address">Address</th><th role="columnheader" scope="col" data-sort="state">Status</th><th role="columnheader" scope="col" class="number" data-sort="response">Response</th><th role="columnheader" scope="col">Last ${BARS} days</th><th role="columnheader" scope="col" class="number" data-sort="uptime">Uptime</th></tr></thead>
${body}
</table>
</section>
<section class="container section" aria-labelledby="outages"><div class="section-head"><h2 id="outages">Recent outages</h2></div>${outages(groups, state, now)}</section>
</main>
<footer class="site-footer"><div class="container"><p>Checked once a day. “Not checkable” means the site’s bot protection answers instead of the app.</p><nav aria-label="Footer"><a href="status.json">JSON</a><a href="https://github.com/mohamedshez/status-apps">Source</a><a href="https://status.kash.lv/">KASH status</a></nav></div></footer>
</body>
</html>
`;
}
