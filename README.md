# Who watched what

A self-hosted dashboard for [Jellyfin](https://jellyfin.org) that shows **who in your household watched what**: what each person has finished or is halfway through, what they watched recently and for how long, and which titles nobody watches anymore and could be removed.

It is **read-only**. It never changes, marks or deletes anything in Jellyfin.

![Overview](docs/screenshots/overview.png)

<table>
<tr>
<td><img src="docs/screenshots/library.png" alt="Library"></td>
<td><img src="docs/screenshots/person.png" alt="Person page"></td>
</tr>
<tr>
<td><img src="docs/screenshots/drawer.png" alt="Title details"></td>
<td><img src="docs/screenshots/cleanup.png" alt="Cleanup suggestions"></td>
</tr>
</table>

*Screenshots use the built-in demo mode: every person and title is invented.*

## Features

- **Overview.** Watch time over the last 30 days, who has been watching this week, recently watched titles, watch time per day stacked by person, and the most-watched titles.
- **Library.** Every movie and show as a poster grid or a table, with each person's state: finished, in progress (with a progress ring), or not started. Filter by person, watch state, genre and type, and sort by title, date added, last watched, number of viewers, size, rating or year. Filters are kept in the URL, so you can bookmark a view.
- **Person pages.** Each person's watch time, what they're in the middle of and what's up next (live from Jellyfin), favourite genres, the hours they usually watch, the devices they use, and everything they've finished.
- **Activity.** Every play session, grouped by day, with duration, device, app, and whether the server had to transcode.
- **Cleanup.** Suggestions for freeing up disk space: titles everyone who started has finished, titles nobody has ever started, and titles people abandoned. Choose how long since the last play (30 to 180 days). Shows sizes on disk if you set up `WW_PATH_MAP`.
- **Title details.** Description, each person's progress, the play history for that title, and an "Open in Jellyfin" button.
- Dark and light themes, a phone layout with a bottom tab bar, and keyboard shortcuts: `/` to search, `R` to refresh, `Esc` to close.
- A small JSON endpoint for dashboard widgets such as [Homepage](https://gethomepage.dev).

## Requirements

- Jellyfin **10.9 or newer** (tested on 12.4). Older versions mostly work: some calls fall back to the old API.
- A Jellyfin **API key**: *Dashboard → API Keys → +*.
- Optional, but recommended: the **[Playback Reporting](https://github.com/jellyfin/jellyfin-plugin-playbackreporting)** plugin (*Dashboard → Plugins → Catalog*). It provides play history, watch time and devices. Without it, finished / in-progress states still work, and the pages that need history explain what's missing.

## Quick start (Docker)

```bash
git clone https://github.com/maxke24/whowatchedwhat.git
cd whowatchedwhat
cp .env.example .env        # set JELLYFIN_URL and JELLYFIN_API_KEY
docker compose up -d --build
```

Open <http://localhost:8090>.

To look around without a Jellyfin server, use demo mode:

```bash
docker build -t whowatchedwhat . && docker run --rm -p 8090:8090 -e WW_DEMO=1 whowatchedwhat
```

## Without Docker

Requires Python 3.10+.

```bash
python -m venv .venv && . .venv/bin/activate
pip install -e ".[server]"
cp .env.example .env        # fill it in
gunicorn --workers 1 --threads 8 --bind 0.0.0.0:8090 whowatched.wsgi:app
# or, for a quick try: python -m whowatched
```

Use **one** worker: the report cache lives in memory. Threads handle concurrent requests.

## Configuration

Everything is set with environment variables. A `.env` file in the working directory is read too, but real environment variables take priority. See [`.env.example`](.env.example).

| Variable | Default | Description |
|---|---|---|
| `JELLYFIN_URL` | *required* | Jellyfin address as reachable from this app, e.g. `http://jellyfin:8096`. |
| `JELLYFIN_API_KEY` | *required* | API key from *Dashboard → API Keys*. |
| `JELLYFIN_PUBLIC_URL` | `JELLYFIN_URL` | Address your browser uses for Jellyfin, for the "Open in Jellyfin" buttons. |
| `WW_PATH_MAP` | *(off)* | Turns on sizes on disk. Comma-separated `jellyfin_path=local_path` pairs, e.g. `/media=/mnt/media`. |
| `WW_HIDE_USERS` | | Comma-separated Jellyfin user names to leave out everywhere. |
| `WW_USERNAME` / `WW_PASSWORD` | | Turns on HTTP basic auth. |
| `WW_CACHE_SECONDS` | `300` | How long Jellyfin data is cached. The refresh button skips the cache. |
| `WW_IMAGE_CACHE_DIR` | `~/.cache/whowatched/img` | Poster cache (`/cache/img` in Docker). |
| `WW_HOST` / `WW_PORT` | `0.0.0.0` / `8090` | Listen address and port. |
| `WW_DEMO` | | `1` = use invented data, no Jellyfin needed. |

### Sizes on disk

Jellyfin reports where each title lives *on the Jellyfin server*, e.g. `/media/Movies/Dune (2021)/…`. To show sizes, this app needs read access to the same files, and `WW_PATH_MAP` tells it how Jellyfin's paths translate to its own. With Docker, mount your media read-only:

```yaml
    volumes:
      - /srv/media:/media:ro
    environment:
      WW_PATH_MAP: /media=/media
```

### Privacy

This app shows everyone's viewing habits. Keep it on your home network, or put it behind authentication: set `WW_USERNAME`/`WW_PASSWORD`, or use your reverse proxy's own auth. The Jellyfin API key stays on the server: posters are fetched through the app, never directly by the browser.

### Reverse proxy / sub-path

All URLs are relative, so it works at a sub-path such as `https://example.com/whowatched/`, as long as the proxy strips the prefix and the URL ends with a slash.

## API

All endpoints are read-only and return JSON.

| Endpoint | Description |
|---|---|
| `GET /api/report` | Everything the UI uses: users, titles with each person's watch state, play history. Add `?refresh=1` to skip the cache. |
| `GET /api/summary` | Small, stable numbers for widgets: `titles`, `untouched`, `finished_by_someone`, `finished_by_all`, `played_7d`, `watch_hours_7d`, `users`. |
| `GET /api/person/<user_id>` | Live "resume" and "next up" lists for one user. |
| `GET /healthz` | `{"ok": true, "jellyfin": "<version>"}`. Not behind basic auth. |

### Homepage widget example

```yaml
- Who watched what:
    href: http://whowatched.lan:8090
    icon: jellyfin.png
    widget:
      type: customapi
      url: http://whowatched:8090/api/summary
      mappings:
        - field: played_7d
          label: Played this week
        - field: watch_hours_7d
          label: Hours this week
        - field: untouched
          label: Never started
```

## Development

```bash
pip install -e ".[dev]"
pytest
WW_DEMO=1 python -m whowatched     # http://localhost:8090 with invented data
```

Project layout:

```
whowatched/
  config.py     environment variables → Config
  jellyfin.py   minimal read-only Jellyfin API client
  report.py     builds the report: watch state, sizes, Playback Reporting history
  web.py        Flask app: page, JSON API, image proxy, basic auth
  demo.py       fake Jellyfin for WW_DEMO=1 and the tests
  static/       app.js + app.css (plain JS, no build step)
  templates/    index.html
tests/          pytest, runs against the demo client
```

The frontend is plain JavaScript and CSS with no build step and no runtime dependencies. Person colours come from a categorical palette checked for colour-blind separation. Each person keeps the same colour on every page.

## License

[MIT](LICENSE)
