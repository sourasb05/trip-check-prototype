# Iceland Trip Check prototype

Open `dist/index.html` in a browser. No installation is required. Hosted privately with Sites.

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

Run `node check.cjs` from this folder. Checks cover real data overlap, geographic boundaries, interval boundaries, partial overlap, outside areas, unavailable dates, delay limits, fixed bookings and page rendering through DOM stubs. Browser visual QA is a separate check.

## Files

- `dist/index.html`: interface structure.
- `dist/style.css`: responsive styles.
- `dist/engine.js`: matching and scheduling rules.
- `dist/app.js`: interface actions and evidence display.
- `dist/data.js` / `dist/snapshot.json`: equivalent saved dataset copies.
