const root = document.documentElement;
document.getElementById("theme").addEventListener("click", () => {
  const dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  root.dataset.theme = dark ? "light" : "dark";
  try { localStorage.setItem("shez-theme", root.dataset.theme); } catch { /* Storage may be disabled. */ }
});

/** Sorting: the first click shows the most useful end first, the second reverses it, the third restores the groups. */
const SEVERITY = ["down", "slow", "guarded", "none", "up"];
const text = (row, selector) => row.querySelector(selector).textContent;
const number = (row, selector) => { const n = parseFloat(text(row, selector)); return Number.isNaN(n) ? null : n; };
const COLUMNS = {
  name: { first: 1, value: (row) => text(row, ".name") },
  address: { first: 1, value: (row) => text(row, ".address a") },
  state: { first: 1, value: (row) => SEVERITY.indexOf(row.dataset.state) },
  response: { first: -1, value: (row) => { const { ms } = row.querySelector(".response").dataset; return ms ? Number(ms) : null; } },
  uptime: { first: 1, value: (row) => number(row, ".uptime") },
};
let sort = null;

function setUpTable() {
  const table = document.querySelector("table");
  const groups = [...table.tBodies].map((body) => ({ body, rows: [...body.rows] }));
  const sorted = document.createElement("tbody");
  sorted.setAttribute("role", "rowgroup");

  function apply() {
    for (const th of table.querySelectorAll("th[data-sort]")) {
      if (sort?.key === th.dataset.sort) th.setAttribute("aria-sort", sort.direction === 1 ? "ascending" : "descending");
      else th.removeAttribute("aria-sort");
    }
    if (!sort) {
      sorted.remove();
      for (const { body, rows } of groups) { body.append(...rows); table.append(body); }
      return;
    }
    const { value } = COLUMNS[sort.key];
    const rows = groups.flatMap((g) => g.rows.slice(1)).map((row) => ({ row, v: value(row) }));
    rows.sort((a, b) => {
      // Rows without a value stay at the end in both directions.
      if (a.v === null || b.v === null) return (a.v === null) - (b.v === null);
      return sort.direction * (typeof a.v === "string" ? a.v.localeCompare(b.v) : a.v - b.v);
    });
    sorted.append(...rows.map((r) => r.row));
    for (const { body } of groups) body.remove();
    table.append(sorted);
  }

  for (const th of table.querySelectorAll("th[data-sort]")) {
    const key = th.dataset.sort;
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = th.textContent;
    button.addEventListener("click", () => {
      const { first } = COLUMNS[key];
      if (sort?.key !== key) sort = { key, direction: first };
      else sort = sort.direction === first ? { key, direction: -first } : null;
      apply();
    });
    th.replaceChildren(button);
  }
  apply();
}

const STALE_MINUTES = 36 * 60;
function showAge() {
  const updated = document.getElementById("main").dataset.updated;
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(updated)) / 60000));
  const time = document.querySelector("#checked time");
  time.title ||= time.textContent;
  time.textContent = minutes < 1 ? "just now" : minutes < 60 ? `${minutes} min ago` : minutes < 2880 ? `${Math.floor(minutes / 60)} h ago` : `${Math.floor(minutes / 1440)} days ago`;
  document.getElementById("stale").hidden = minutes < STALE_MINUTES;
}

/** Brings in the newest results without a reload, so the page can stay open all day. */
async function refresh() {
  if (document.hidden) return;
  try {
    const res = await fetch(location.pathname, { cache: "no-cache" });
    if (!res.ok) return;
    const next = new DOMParser().parseFromString(await res.text(), "text/html").getElementById("main");
    const main = document.getElementById("main");
    if (next && next.dataset.updated > main.dataset.updated) {
      const focused = document.activeElement?.closest("th[data-sort]")?.dataset.sort;
      main.replaceWith(document.adoptNode(next));
      setUpTable();
      if (focused) document.querySelector(`th[data-sort="${focused}"] button`).focus();
    }
  } catch { /* Offline: keep what is shown. */ }
  showAge();
}
setUpTable();
showAge();
setInterval(showAge, 30000);
setInterval(refresh, 3600000);
document.addEventListener("visibilitychange", refresh);
