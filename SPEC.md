# Iceland Trip Check: Data Freshness and Provenance Spec

Owner: Agent 1 (specification). Readers: Agent 2 (developer), Agent 3 (tester).
Spec date: 2026-11-26. Facts below were probed live on that date (scratch files in the session scratchpad). MUST/MUST NOT items are testable; Agent 3 verifies each Rn by its acceptance criterion (AC).

---

## 1. Goals and non-goals

Goals
- G1. The live panel never presents old, invalid or placeholder-dated data as current. Every source shows an "as of" date-time with year and an age.
- G2. Station choice rejects closed, wrong-type and too-distant stations and falls through candidates until one passes every freshness test.
- G3. When data is stale or missing the panel says so, names the source and the reason, and never substitutes saved or unrelated data.
- G4. All of it is checkable offline with the existing `vm` + DOM-stub style (`check-live.cjs`).

Non-goals
- No new data sources, no observations (obs) API, no background polling, no auto-refresh, no new dependencies or build step.
- No change to saved-demo data (`snapshot.json`, `data.js`), the engine's matching/scheduling rules, or the 13-14 Nov 2026 demo window.
- No claim of official forecast accuracy; limits are prototype heuristics.

## 2. Current behaviour (summary of code as read)

- `dist/live.js` `runLive()` fetches CAP `active/detailed/all`, volcano `ORA`, and `loadForecasts(plan)` in parallel with `Promise.allSettled`; each fails independently; a `JSON.stringify({plan,date})` key detects edits during loading; `liveBusy` blocks double runs.
- `loadForecasts`: catalogue filter is `ending==null` plus finite lat/lon; `MAX_KM=50`, `CANDIDATES=3`, distance-ordered; one XML request for all ids; first station with `valid="1"` wins. Issue-time age and forecast-period checks happen later in `forecastMarkup`, so a stale or out-of-period first valid station is NOT replaced by the next candidate. No station-type filter.
- `forecastMarkup`: rejects issue time older than 24 h or more than 1 h in the future; requires the arrival inside the first-to-last sample span; nearest sample within 90 min.
- CAP: no filtering on `expires` (relies on the endpoint's "active" semantics), no age label. Volcano: prints `published_at` via `dt()` with no age or staleness. Saved volcano card (`app.js`) prints "Ground notice: <date>" and "Saved on <date>".
- `dt()` already prints day, month, 4-digit year, time and "UTC". Time-zone: Iceland is UTC all year; XML times (`YYYY-MM-DD HH:MM:SS`) are treated as UTC.

## 3. Verified facts about the real APIs (2026-11-26)

- Catalogue `GET /weather/stations`: 781 rows; fields `station,name,abbr,type,lat,lon,ele,wigos,owner,start,ending`. `ending` is an integer year or `null`. 346 rows have `ending == null` (435 closed). Active by type: `sj` 300, `ur` 38, `sk` 8, `vf` 0 (all 105 `vf` are closed). Names repeat across stations (Kvísker is 740 `ur` closed 2014 and 5316 `sj` active; Skaftafell is 748 `ur` closed 2023 and 6499 `sj` active), so ids, not names, identify stations.
- Forecast XML for the 346 active ids (batched by 40): 276 returned a `<station>` element; 70 (all 38 `ur`, 32 `sj`) were absent from the response. Of the 276 returned: 245 `valid="1"` (238 `sj`, 7 `sk`), 31 `valid="0"` with `<err>Data not accessible at the moment</err>`. So only about 71% of active stations give a forecast, and no `ur` station does. Unknown id returns an empty `<forecasts></forecasts>` (no error).
- Valid forecasts: `<atime>` (issue time) was 18:00:00 when fetched at about 22:36 UTC, so age was about 4.6 h. First sample `ftime` was 00:00 next day (about 6 h after issue), so a forecast has no sample for the hours right after its issue time. About 105 samples: hourly for about 66 samples, then 3-hourly, then 6-hourly, ending about 9.5 days out. Hence "nearest sample" can be 3 h away late in the period.
- Volcano `ORA`: `vals.current.published_at = 2025-01-01T00:00:00Z` (695 days old; exactly midnight, so likely a date-only or placeholder stamp). `vona.current.published_at = 2018-05-04T11:24:22Z` (8.5 years old). Both are real but old; a UI that prints only a date such as "1 Jan 2025" without age reads like a recent notice.
- CAP `active/detailed/all`: JSON array (13 items today) with `sent,onset,expires,msgtype` (`Alert` or `Update`), `references` (object with `identifier,sender,sent` of the replaced alert), `identifier,sender,polygon[]`. Times carry `-00:00` offsets. The endpoint returns HTTP 200 with `[]` when nothing is active. `Date` response header is not CORS-exposed, so the app has no server clock and must rely on `Date.now()`.

## 4. Constants (single block at top of `live.js`, all exported to tests via the vm context)

| Constant | Value | Rationale |
|---|---|---|
| `MAX_KM` | 50 | Unchanged. Local terrain effects dominate beyond this. |
| `CANDIDATES` | 3 per stop | Unchanged. Bounds the URL to at most 9 ids for 3 stops (about 100 chars). |
| `ELIGIBLE_TYPES` | `['sk','sj']` | Measured: only these types returned valid forecasts; `ur` 0/38 returned, `vf` 0 active. Unknown types excluded. |
| `FORECAST_MAX_AGE_MS` | 12 h | Observed issue age 4.6 h; samples run 9 days, so older runs are stale rather than merely incomplete. 24 h (old value) would show weather from a superseded model run. |
| `FORECAST_AGING_MS` | 6 h | Above this show an "aging" label but still use. Matches the roughly 6 h gap between 18:00 issue and 00:00 first sample. |
| `FUTURE_SKEW_MS` | 15 min | Issue time later than now + 15 min means bad data or wrong device clock (old value 1 h was too lax). |
| `SAMPLE_TOL_MS` | 90 min | Unchanged; below half of 3-hourly spacing, so 6-hourly stretches mostly fail honestly. |
| `PAST_GRACE_MS` | 90 min | Arrival earlier than now minus this is "visit time already passed"; no forecast shown. |
| `VOLCANO_STALE_MS` | 30 days | Ground status is issued on change, so a long gap can be legitimate, but beyond 30 days the notice must be labelled "may not reflect today". |
| `VONA_STALE_MS` | 30 days | Same rule for the aviation colour code. |
| `CAP_OLD_SENT_MS` | 48 h | Active CAP alerts normally last under 48 h; an alert sent longer ago gets a label. |
| `PLACEHOLDER_RULE` | time part exactly `00:00:00(.000)Z` | Flags date-only or default stamps (the ORA 2025-01-01 case). |

All ages are computed from an injectable clock: `const nowMs=()=>Date.now();` in `live.js`, and every pure helper takes `now` as an argument.

## 5. Requirements

### Station selection

- R1. Eligibility. A catalogue row is eligible iff `Number.isFinite(lat)&&Number.isFinite(lon)`, `station != null`, `ending == null` (strict `== null`; any number, string or `0` means closed), `type` in `ELIGIBLE_TYPES`, and `start` is null or a number not greater than the current UTC year. Exported pure function `isEligibleStation(row,nowMs)`.
  AC: table-driven test with rows covering `ending:null/2014/0/'2020'/undefined`, types `sk/sj/ur/vf/xx/undefined`, `lat:'64'`, `station:null`, future `start`; only the expected rows pass.
- R2. Ranking and cap. Per stop, eligible stations within `MAX_KM` (inclusive) sorted by distance ascending, ties by `sk` before `sj` then lower id, first `CANDIDATES` kept. Duplicate ids across stops are requested once. `nearestStations` returns distance on each item.
  AC: fixtures with equal distances, a station at exactly 50.0 km (kept) and 50.01 km (dropped), 5 candidates (3 kept), two stops sharing an id (id appears once in `ids=`).
- R3. Single request. One forecast request for the union of ids; if the union is empty, throw "No eligible active station within 50 km" (existing message updated); no forecast request is made.
  AC: stub `fetch` counts calls; empty union gives exactly 1 call (catalogue) and the unavailable message.
- R4. Fallback order. For each stop, candidates are tried nearest first and the first that passes ALL of: element present, `valid="1"`, issue-time rule (R5), at least one record with a parseable time, arrival inside the record span (R6), nearest sample within `SAMPLE_TOL_MS` (R6), is used. A candidate that fails any check is recorded in `skipped` as `Name (id, N km): <reason>` and the next candidate is tried. Pure function `pickForecast(candidates,returnedById,targetMs,nowMs)` returns `{chosen, skipped}`.
  AC: nearest valid-but-45-h-old station, second valid with no sample near arrival, third good: third is chosen and `skipped.length===2` with the two distinct reasons. All three bad: `chosen===null` and the card lists three reasons.
- R5. Issue-time age. `issued = xmlTime(atime)`. Reject if not finite, `now - issued > FORECAST_MAX_AGE_MS`, or `issued > now + FUTURE_SKEW_MS`. Boundaries: age exactly 12 h is accepted; 12 h + 1 ms rejected; issue exactly now + 15 min accepted. Accepted forecasts older than `FORECAST_AGING_MS` carry `aging:true`.
  AC: boundary tests at 12 h, 12 h + 1 ms, 6 h, 6 h + 1 ms, future +15 min and +15 min + 1 ms, empty `atime`, `atime='garbage'`.
- R6. Sample to arrival. `target` is `Date.parse(date+'T'+time+':00Z')`. Samples with unparseable times are dropped and sorted. Require `first <= target <= last` (inclusive) and nearest sample within `SAMPLE_TOL_MS` inclusive; on equal distance prefer the earlier sample. The card shows the signed offset ("sample 30 min before arrival").
  AC: target equals first, equals last, 1 ms before first, offset exactly 90 min (ok) and 90 min + 1 ms (fail), equidistant tie.
- R7. Past visits. If `target < now - PAST_GRACE_MS` no station is requested for that stop's card result; the card reads "Visit time has already passed; no forecast applies." (Other sources still run.)
  AC: arrival 2 h in the past with a fake clock shows that sentence and no forecast.

### Staleness and provenance display

- R8. As-of block. The result header lists, per source, `Data as of` with day, month, 4-digit year, time and "UTC", plus an age: CAP uses the newest `sent` in the response; volcano uses `vals.current.published_at` and `vona.current.published_at` separately; forecasts use `atime` per stop. A separate line gives "Requested at <fetch time>". Age format: `N min`, `N h`, or `N days` (floor; under 1 min shows "just now"); future times show "in N min".
  AC: with a fake clock, `ageLabel` returns the exact expected strings for 30 s, 59 min, 61 min, 23 h, 48 h, 695 days, and -10 min.
- R9. Volcano labelling. Show: "Ground status published 1 Jan 2025, 00:00 UTC (695 days ago)". If age > `VOLCANO_STALE_MS`, append a visible `.stale` badge "Old notice: may not reflect today" and the sentence "No newer notice was returned; this is the last published status, not a confirmation of current activity." If the time part matches `PLACEHOLDER_RULE`, also append "Time of day looks like a default (00:00); treat the date as approximate." Same for the aviation code with its own date (2018 case). Missing `vals.current` still shows "Not supplied".
  AC: feed the real ORA record with clock 2026-11-26: output contains `1 Jan 2025`, `695 days ago`, `Old notice`, the default-time sentence, and `4 May 2018` with its own stale badge. A record published 1 h earlier shows no badge.
- R10. CAP labelling. Each CAP match shows "Issued <date, year> (<age>)" and "Valid <onset> → <expires>". Status label from `alertStatus(a,now)`: `expired` (expires <= now), `upcoming` ("starts in N h" when onset > now), `active`; plus `.stale` badge "Issued over 48 h ago" when `sent` older than `CAP_OLD_SENT_MS`. Expired alerts are excluded from matching and counted in the line "N expired alert(s) in the response were ignored" (endpoint is expected to return active only, but the client must not assume it). `msgtype==='Cancel'` alerts are excluded likewise; alerts whose `identifier` is listed as another alert's `references.identifier` are excluded as superseded and counted.
  AC: fixture of 5 alerts (active, expired 1 ms ago, expires exactly now (expired), upcoming, cancelled) yields correct statuses, only active and upcoming are matched, and the ignored count is 2 or 3 as appropriate.
- R11. No-match wording with freshness. "No overlap found" text must be followed by "Based on <n> alert(s) returned, newest sent <date, year> (<age>)." When the array is empty: "No active warnings were returned at <time>. This is not proof that none apply."
  AC: empty-array and non-empty-no-match fixtures produce the exact sentences.
- R12. Forecast card provenance. Each used forecast shows station name, id, type label, distance, "Model issue time <date, year> UTC (<age>)", "Forecast time <date, year> UTC (<signed offset> from arrival)", and the `aging` badge when applicable. Skipped closer stations are listed with reasons (R4). The XML link remains.
  AC: DOM-stub test checks each field and the badge only when `aging`.
- R13. Stale or missing messages (exact reason strings, each shown in the stop card, never silently omitted): "Forecast unavailable: no eligible active station within 50 km." / "Forecast unavailable: nearest stations returned no usable forecast (<reasons>)." / "Forecast issued <date, year> is <age> old (limit 12 h); not used." / "Visit is outside the returned forecast period (<first> to <last> UTC)." / "No forecast sample within 90 minutes of arrival." The source failing as a whole keeps today's "<Source> unavailable: <message>" and "no saved data substituted" lines.
  AC: one test per string using stubbed responses; assert `!html.includes('Rain')`-style absence of forecast values when unavailable.
- R14. Stale never looks fresh. A used forecast older than 6 h, a CAP over 48 h and a volcano or VONA notice older than 30 days must each render the `.stale` (or `.aging`) class; fresh data must not. Classes live in `style.css`; no inline `style=` attributes (see section 8).
  AC: regex test that markup contains `class="stale"` exactly in the stale fixtures and never in the fresh ones; test that `index.html`, `live.js`, `app.js` contain no `style=`.
- R15. Saved demo card. `app.js` volcano card additionally shows the age relative to `D.volcanoSource.retrieved_at_utc` (not `Date.now()`), e.g. "Published 1 Jan 2025, 00:00 UTC (316 days before this snapshot was saved)", plus the same stale badge rule using the snapshot date. Saved data bytes are unchanged, so output is deterministic.
  AC: `check.cjs` rendering assertion on `#volcano`; existing assertions still pass; `snapshot.json` and `data.js` SHA-256 equal pre-change hashes recorded in the test plan.
- R16. Clock sanity. If any parsed `sent`/`atime` is more than `FUTURE_SKEW_MS` in the future, show a panel-level notice "Your device clock looks wrong or the source time is in the future; ages may be unreliable." and mark those items unverified, not fresh.
  AC: fake clock 1 day behind produces the notice; none otherwise.

### Concurrency and robustness

- R17. Run identity. Each run increments `runId`; results render only if `runId` and `JSON.stringify({plan,date})` still match. A superseded run's results are discarded and the controls reset exactly once. Ages are computed at render time using the run's single captured `now`, so all ages in one panel use the same instant.
  AC: two overlapping `runLive()` calls with delayed stubs render only the latest; edit during load shows the existing "itinerary changed" text.
- R18. Parsing hardening. `xmlTime` and the CAP time parser accept `YYYY-MM-DD HH:MM:SS`, ISO with `Z`, ISO with `±hh:mm`; anything else is NaN. Never append `Z` to a string that already has an offset. `volcano.value.vals.current` and all nested fields are accessed with optional chaining; non-numeric levels print "Not supplied".
  AC: parser table test including `'2026-11-26T20:10:53-00:00'`, `'2026-11-26 18:00:00'`, `'2026-11-26 18:00:00Z'`, `''`, `null`, `'x'`.

## 6. Edge-case catalogue

- E1. Catalogue is `[]`, `{}`, `null`, HTML error page, or has rows missing `lat`: panel shows "Forecasts unavailable" (non-array) or the R3 message; warnings and volcano still render.
- E2. Catalogue HTTP 204 or empty body (the glacier API does this; fetch `.json()` throws): treated as source failure with "Source returned no content".
- E3. Forecast XML empty `<forecasts></forecasts>` (what an unknown id returns): every candidate skipped with "no forecast returned"; error card per R13.
- E4. Forecast XML malformed: whole forecast source unavailable; parsererror message surfaced; CAP and volcano unaffected.
- E5. Station present with `valid="1"` but zero `<forecast>` elements, or all `ftime` unparseable: skipped with "no usable samples".
- E6. Station present twice in XML (duplicate ids): first element is used; test must not throw.
- E7. All three candidates closed or invalid, e.g. the Kvísker 5316 `valid="0"` case: falls to 35315 (README example) and lists 5316 as skipped; if none, R13 sentence.
- E8. Only `ur` stations nearby (all closed or absent from the response): no eligible station, R13 first sentence. A closed `ur` station sharing a name with an active `sj` station is never selected.
- E9. `ending` present as `0`, `''` or a string: closed (strict `== null` only).
- E10. Time boundaries: age exactly 12 h, 6 h, 30 days; arrival exactly at first/last sample, exactly 90 min off; CAP `expires === now` (expired), `onset === now` (active); visit end equals `onset` (existing half-open overlap unchanged).
- E11. Date and zone: `date` input is a local calendar date interpreted as UTC (Iceland). A traveller's browser in another zone sees only UTC strings with "UTC" suffix; no `toLocaleString` without `timeZone:'UTC'`. Midnight rollover (arrival 23:45, forecast samples at 00:00 next day) must pick the sample by absolute ms, never by date string. Dates in 2027+ are outside the forecast period (R13), not an error.
- E12. Placeholder stamps: any `published_at` or `sent` at exactly `T00:00:00Z` gets the approximate-date note only for volcano records (R9); CAP times are exact.
- E13. XSS and escaping: station `name`, `err`, `ftime`, `W`, CAP `headline_en`, `description_en`, `sender`, `identifier`, volcano `description_en` and `code` may contain `<script>`, quotes and `&`; every interpolation goes through `esc()`. Link `href` values are built with `encodeURIComponent` (existing `source(a)`) and the forecast URL only from the constant base plus encoded numeric ids. Ids from the catalogue must satisfy `/^\d+$/` before use in the URL, otherwise the station is ineligible.
- E14. Concurrent edits: stop, date, finish, delay or buffer edited mid-request (existing message), "Reset" clicked mid-request, double click on Fetch (ignored while busy), two runs when `liveBusy` was left true after a thrown error: a `finally` block always clears it.
- E15. Fetch failures: 20 s timeout (existing), HTTP 5xx, offline: per-source "unavailable" with the message; no retries; no stale-while-error.
- E16. Huge CAP response or alert with `polygon` as a non-array, polygon strings with NaN: alert skipped, counted in the existing "incomplete coverage" line.
- E17. Volcano record `code !== 'ORA'`, `vals` null, `published_at` missing or invalid: "Not supplied"/"date unavailable" and the stale badge is NOT shown (unknown is not "stale"; it says "Publication date unavailable").
- E18. Clock far wrong (device in 2019 or 2030): R16 notice; forecasts get R5 rejection with age text that shows the sign.

## 7. Constraints

- C1. No new dependencies, no build step, no network host beyond `api.vedur.is` and `xmlweather.vedur.is`; `nginx.conf` CSP unchanged and still valid (`script-src 'self'`, `style-src 'self'`, `connect-src` as is).
- C2. No inline scripts or `style=` attributes, no `onclick=`; new look only via classes `.stale`, `.aging`, `.asof` in `dist/style.css` (colour plus text, not colour alone, for accessibility).
- C3. `dist/snapshot.json` and `dist/data.js` stay byte-identical (record SHA-256 before/after); saved demo output (11:00, 12:45, 14:30; 2 stops need attention) unchanged; saved volcano card change is additive and uses the snapshot date only (R15).
- C4. `engine.js` public API and behaviour unchanged. New pure helpers live in `live.js` at top level (so the existing vm tests reach them) and may be mirrored in a `module.exports` guard only if it does not break the browser.
- C5. Live data never overwrites or mixes with saved data; failed sources stay "unavailable".
- C6. README "Live-data panel" section and "Checks" updated to the new limits (12 h, eligible types, volcano/CAP labels); README sentence "It rejects forecasts older than 24 hours" must be replaced.
- C7. `docker build` runs both check scripts and must still pass.

## 8. Test plan

Run `node check.cjs && node check-live.cjs` offline. Extend `check-live.cjs` with a deterministic clock: pass `Date` override into the vm context (`Date: class extends Date{constructor(...a){a.length?super(...a):super(FIXED)} static now(){return FIXED}}`, `FIXED=Date.parse('2026-11-26T23:36:00Z')`) and call helpers with explicit `now` where possible.

1. Unit (pure helpers): R1 table, R2 ranking and boundary, R5/R6 boundary tables, R8 `ageLabel`, R10 `alertStatus`, R18 parser table.
2. Station fallback (`loadForecasts` with stubbed `fetch` and `DOMParser`, extending the existing test): closed + wrong-type + distant stations never in the `ids=` list; stale nearest then good second (R4); all failing (R13); duplicate ids (E6); non-numeric station id (E13).
3. Rendering: volcano with real ORA fixture (R9, copy the two `published_at` values from section 3 into the fixture, no network), CAP fixture set (R10, R11), forecast card fields and badges (R12, R14), saved-demo volcano card (R15).
4. Concurrency: two overlapping runs with promise gates (R17), edit during load, `liveBusy` reset after a thrown error (E14).
5. Escaping: payloads `<img src=x onerror=1>`, `"><script>`, `&amp;` in each field of E13; assert no raw `<img`/`<script` in output.
6. Regression and constraints: existing assertions in both scripts untouched and passing; `grep -E 'style=|onclick=' dist/*.html dist/*.js` returns nothing; hashes of `snapshot.json` and `data.js` compared to recorded values; `nginx.conf` diff empty.
7. Optional manual (not part of CI): load `dist/index.html` in a browser on a day with live data; confirm the ORA card shows the "695 days" style label and stations used are `sk`/`sj`.

Definition of done: R1-R18 each have at least one passing assertion; E1-E18 each map to a test or a stated reason they are manual; README updated (C6).

## 9. Open questions for the owner

- Q1. Is 12 h the right issue-age limit? IMO issue cadence is unverified here (one observed issue, 18:00). If the cadence is 6-hourly, 12 h means "two missed cycles".
- Q2. Should `ur` stations stay excluded if IMO later brings them back? Constant `ELIGIBLE_TYPES` makes this a one-line change; a monthly re-probe of the catalogue is suggested.
