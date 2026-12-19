# status-apps

**[status.shez.app](https://status.shez.app)** answers one question: was everything I run online today?

[![Status check](https://github.com/mohamedshez/status-apps/actions/workflows/status.yml/badge.svg)](https://github.com/mohamedshez/status-apps/actions/workflows/status.yml)
![Node 22+](https://img.shields.io/badge/node-22%2B-216043)
![Dependencies: 0](https://img.shields.io/badge/dependencies-0-2054cc)
![Hosting: GitHub Pages](https://img.shields.io/badge/hosting-GitHub%20Pages-14336c)
![Secrets: none](https://img.shields.io/badge/secrets-none-516580)

[![The status page: a headline, four key figures and a table of services with 30 days of history](docs/status-page.jpg)](https://status.shez.app)

## One run, start to finish

```text
 once a day           services.json          .state + data/           dist/
┌──────────────┐    ┌────────────────┐    ┌──────────────────┐    ┌──────────────┐
│ GitHub       │ ─▶ │ ask each site  │ ─▶ │ add to 90 days   │ ─▶ │ one HTML page│
│ Actions      │    │ for its page   │    │ of history       │    │ GitHub Pages │
└──────────────┘    └────────────────┘    └──────────────────┘    └──────────────┘
```

There is no server, database, account or key behind it. The history is a small JSON file, kept in the Actions cache and copied into Git once a day.

Each site is checked once a day, at about 15:07 UTC, to keep hosting costs down. Pushing a change rebuilds the page from saved results and only checks services that have none from today. To check everything again, start the workflow by hand under **Actions → Status → Run workflow**.

## Reading the table

| Word | What happened |
| --- | --- |
| **Up** | The site answered. A redirect to a sign-in page counts. |
| **Slow** | It answered, but took more than 4 seconds twice in a row. |
| **Down** | Three tries over about 20 seconds gave a server error, a missing or paused deployment, or no answer. |
| **Not checkable** | Bot protection answered instead of the app, so its real state is unknown. It does not count towards uptime. |
| **No data** | Nothing has been recorded. |

Uptime is the share of checks that got an answer, so with one check a day, short outages can be missed and outage lengths are rounded to about a day. GitHub can start scheduled runs late when it is busy. If the results are more than 36 hours old, the page says so.

Click a column heading to sort the list, click again to reverse it, and a third time to go back to the groups.

The same results are published as [status.json](https://status.shez.app/status.json).

## Add or remove a service

Edit [`services.json`](services.json) and push to `main`:

```json
{ "id": "roomloom", "name": "Roomloom", "about": "3D room planner", "url": "https://roomloom.shez.app/" }
```

- `source` adds a link to a public repository.
- `feed` reads the state from another status page instead of requesting the site. The KASH CMS uses it because each visit would wake a paid container.
- `check` requests this address instead of `url`, which stays the link on the page. KASH Health uses its public health address because its pages answer automated visitors with a bot challenge.

This repository is public, so list only addresses that are already public.

## Run it locally

```bash
npm test
npm run check
```

`npm run check` makes real requests and writes the page to `dist/`. There is nothing to install.

## Files

| Path | Job |
| --- | --- |
| [`src/check.mjs`](src/check.mjs) | Requests each service and decides its state |
| [`src/state.mjs`](src/state.mjs) | History, outages and uptime |
| [`src/render.mjs`](src/render.mjs) | The page |
| [`public/`](public) | Styles, scripts and fonts, matching [shez.app](https://www.shez.app) |
| [`.github/workflows/status.yml`](.github/workflows/status.yml) | Schedule and publishing |

Space Grotesk and IBM Plex Mono are used under the SIL Open Font License; both licences are in [`public/fonts`](public/fonts).
