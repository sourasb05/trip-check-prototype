# Iceland Trip Check prototype

## The problem

Iceland's weather and hazards change quickly, and travellers often plan a day of stops (say, a glacier lagoon and a waterfall on the southeast coast) days ahead. The Icelandic Met Office (IMO) publishes official warnings, volcano status and forecasts. But they are scattered across separate services, they are drawn as map areas rather than your stops, and some of the data is old without looking it. A visitor has to work out by hand whether a warning covers a specific place at a specific time.

Two further problems make this worse:

- **Stale data looks current.** The weather-station list includes hundreds of closed stations, and some active ones return nothing. The Öræfajökull volcano status was last published on 1 Jan 2025. Without dates and ages, an old reading can pass for a current one.
- **Safety-sounding answers are easy to over-trust.** A "no warning found" result can be mistaken for "safe".

## What this prototype does

Trip Check takes a dated itinerary and checks each stop against official IMO data:

1. It matches each stop's location and visit time to warning areas and validity periods, and shows the original notice as evidence.
2. It suggests provisional later times that avoid the recorded warnings, within your own limits (maximum delay, gap between stops, finish time, fixed bookings), and says what it could not resolve.
3. On request it fetches live warnings, volcano status and forecasts from the nearest *active* station. It shows when each source's data is from, with year and age. It skips stations that are closed or not returning data, and flags old notices.
4. It lists what was not checked (road closures, routes, daylight, opening hours, volcanic hazard areas). It does not give a safety score.

It is a hackathon prototype, not travel guidance. Official sources remain authoritative.

Open `dist/index.html` in a browser (no installation), or run it in Docker (see below). Hosted privately with Sites.

## Screenshots

Captured from the Docker container (http://127.0.0.1:8090) in headless Chrome on 26 Nov 2026.

**Saved-data demo.** Two stops overlap the saved wind warning; the third does not.

![Saved-data demo: itinerary, warning area map and findings](docs/01-saved-demo.png)

**Revised schedule.** Provisional later times, with the reason for each change.

![Revised schedule proposal](docs/02-revised-schedule.png)

**Live data.** Every source shows when its data is from, with year and age. The Öræfajökull notice is flagged as old (published 1 Jan 2025). Closer stations that returned no forecast (Kvísker) are shown as skipped, and the next active station is used.

![Live data panel with data-as-of times, old-notice badges and station fallback](docs/03-live-data.png)

The live panel shows whatever IMO returns at the time, so it will differ when you run it. Regenerate the images after UI changes.

## Try it

1. Start with the prepared 14 November 2026 southeast-coast itinerary.
2. Read the two matching warning findings and expand the source evidence.
3. Choose **Explore a revised schedule**. Expected suggested times: 11:00, 12:45, 14:30.
4. Review the limitations, apply the provisional times or download the proposal with evidence.
5. Reset and mark the first stop as a fixed booking to see an unresolved warning.
6. Choose a date outside 13–14 November 2026 to see assessment unavailable.

## Implemented

Editable destinations, times, durations and fixed bookings; up to six stops; boundary-inclusive point-in-polygon checks of CAP latitude/longitude polygons; half-open visit/warning interval overlap; source-linked findings; scheduling preferences; proposed later times; review/apply; JSON plan export; geographic diagram; regional volcano context.

The earliest later slot is tested in 15-minute increments, preserving order, visit durations, maximum delay and an assumed inter-stop gap. Failed placements stay unchanged and are explicitly unresolved. This is not route optimisation. The default 45-minute gap is a user assumption, not a measured driving time.

## Provenance and limits

Actual saved IMO CAP and volcano responses, downloaded on 12 November 2026, are included in `dist/snapshot.json`. Destination points are approximate curated demo coordinates with destination-reference links in the dataset. The diagram is not a navigation map. All times are UTC (also Iceland local time).

The demo is bounded to 13–14 November 2026. Outside that window it refuses assessment. Within it, no match means only no match in the saved warning set; it is not proof of complete coverage or future conditions. Warning fields are retained unchanged, including any source inconsistencies. The saved AllClear response type conflicts with warning prose in some records; the app exposes that field and only claims geographic/time overlap, not an access restriction.

No forecasts, route checks, road closures, daylight, opening-hours checks or volcanic hazard-area checks are integrated. A later slot is provisional even when it avoids a recorded warning. Indoor candidates are subjected to the same geographic warning check. No live update, reservation change or automatic booking occurs. Reload resets the trip.

## Checks

Run `node check.cjs && node check-live.cjs` from this folder (the Docker build also runs both). Checks cover freshness boundaries (injectable clock), station fallback, provenance labels, escaping, overlapping runs, real data overlap, geographic boundaries, interval boundaries, partial overlap, outside areas, unavailable dates, delay limits, fixed bookings and page rendering through DOM stubs. Browser visual QA is a separate check.

## Files

- `dist/index.html`: interface structure.
- `dist/style.css`: responsive styles.
- `dist/engine.js`: matching and scheduling rules.
- `dist/app.js`: interface actions and evidence display.
- `dist/live.js`: live-data panel.
- `dist/data.js` / `dist/snapshot.json`: equivalent saved dataset copies.
- `Dockerfile`, `docker-compose.yml`, `nginx.conf`: container build and server config.
- `docs/`: README screenshots.

## Live-data panel

The separate live panel requests CAP warnings, the ORA volcano record and station forecasts via the public XML service, straight from the browser (IMO allows cross-origin requests). It makes no automatic background requests and needs no API key. Forecasts, warnings and volcano records are never mixed with the saved demo; failed sources stay unavailable.

Starting a new live check (or editing/resetting the plan) discards any check still in flight; only the latest run renders. The fetch button is disabled while a check runs.

Freshness rules (prototype heuristics, not official accuracy limits; constants sit at the top of `dist/live.js`):

- A forecast is rejected if it was issued more than 12 hours ago or more than 15 minutes in the future. Forecasts older than 6 hours are labelled "Aging". The arrival must lie inside the returned forecast period and within 90 minutes of a sample. Visits already more than 90 minutes in the past get no forecast.
- Station choice: only active stations (`ending` null) of type `sk` or `sj` with finite coordinates are eligible (`ur` stations return no forecasts and are excluded; change `ELIGIBLE_TYPES` to alter this). The three nearest within 50 km are tried per stop in distance order; each must pass every check above, otherwise the next is tried. Skipped stations and reasons are shown on the card.
- Every source shows "Data as of" with date, year, UTC time and age; the request time is shown separately. Ages use the device clock, and a notice appears if source times are in the future.
- Volcano ground status and aviation colour code older than 30 days are badged "Old notice: may not reflect today"; a midnight (00:00) stamp is flagged as an approximate date. The saved-demo volcano card shows its age relative to the snapshot date.
- CAP alerts that are expired, cancelled or superseded are ignored (and counted); alerts sent over 48 hours ago are badged; an empty or non-matching response states how many alerts were returned and how new they are, and that this is not proof that none apply.

Verified end to end in headless Chrome against the Docker container on 26 Nov 2026: warnings, volcano status and forecasts for all three demo stops loaded with no console errors under the container's Content Security Policy.

## Run with Docker

```sh
docker compose up -d --build        # http://127.0.0.1:8090
TRIP_CHECK_PORT=9000 docker compose up -d   # other host port
docker compose down
```

The build runs `check.cjs` and `check-live.cjs` first and fails if any check fails. It then serves only `dist/` from unprivileged nginx (port 8080 inside the container) on a read-only filesystem. The server sends a strict CSP whose `connect-src` allows only `api.vedur.is` and `xmlweather.vedur.is`. `/healthz` backs the container healthcheck. The port is bound to localhost only.
