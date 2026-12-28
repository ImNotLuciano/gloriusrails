# GloriusRails 🚆

A global web app for tracking **heavy / intercity passenger and freight trains
worldwide** — with **strict rail-only filtering**: buses, metros/subways,
trams/streetcars, light rail and ferries are rejected at ingestion and never
rendered.

> **Live at https://imnotluciano.github.io/gloriusrails/**
> Thousands of trains, real LIVE feeds where the browser can reach them,
> schedule-estimated everywhere else — honestly labelled. Real satellite
> globe + real rail geometry (internet required, no API keys).

## Important: what the train counts mean

The total map count is **not a count of verified operating trains**. Most
non-live entries are modelled corridor-activity markers generated from
typical headways and speeds. They help visualise railway corridors, but
they are not operator-published services, departures, or confirmed trains
running now. The app labels them **MODELLED · NOT LIVE** and does not
invent station timetables for them.

Only feeds with a current successful update count as LIVE. If a feed fails,
its retained last-known positions are marked **STALE FEED** and excluded
from the current-live count. Feed coverage depends on operator APIs,
regional scope, access keys, CORS/server availability, and service-day
data. There is no single worldwide public real-time railway feed.

## Historical implementation counts (not a current guarantee)

The following counts were recorded during an earlier test. They are not
a current live count or a worldwide coverage certification:

| Source | Historical count | Data type |
|---|---:|---|
| 🇺🇸 Amtrak via **Amtraker v3** | ~120 | GPS feed |
| 🇫🇮 Finland VR via **Digitraffic** | ~135 | GPS feed |
| 🇳🇴 Norway Vy / SJ Norge / Flytoget via **Entur** | ~85 | Vehicle-position feed |
| Corridor-generated patterns | ~3,589 | Modelled only; not verified services |

### How the estimated trains work

Each corridor is a real route (real stations/cities, operator, service,
typical headway and speed). The app generates trains in **both directions**,
staggered by headway with fast + stopping patterns, and interpolates them
along the corridor's **real track geometry** (see below). They move in
**real time (1×)** — position is a pure function of the real clock, so a
Turin–Milan Frecciarossa takes its real ~40–50 minutes end to end, slowing
near stops; a clearly-labelled preview speed control (10×/60×) exists in
Filters and is **off by default**. LIVE GPS trains interpolate between
real polls at real speed. Estimated trains are **always** tagged
`MODELLED · NOT LIVE` with a confidence %; only real-feed trains get `LIVE`.

### Why not literally *every* train on Earth, live?

Because most operators don't publish a free, browser-accessible (CORS)
position feed. Their data sits behind API keys, commercial agreements, or
server-side-only systems. A static ZIP also has no backend to hold secrets
or scrape on your behalf. The roadmap below is exactly how each gap closes:
a small ingestion backend (workers + PostGIS/Redis + WebSocket tiles) with
one adapter per operator. The seam already exists in code:
`normalize → ingestFeed()` (strict rail-only) → render.

## Real LIVE feeds integrated (free, no key, CORS-verified)

| Feed | Endpoint | Notes |
|---|---|---|
| Amtraker v3 (Amtrak + Brightline, USA) | `https://api-v3.amtraker.com/v3/trains` | `Access-Control-Allow-Origin: *`, GPS lat/lon, speed, heading, stations. Dead-reckoned between 60 s polls. |
| Digitraffic (Finland) | `https://rata.digitraffic.fi/api/v1/train-locations/latest/` | Official Finnish Transport Infrastructure Agency open data, GPS + speed, `Digitraffic-User` header sent. |
| Entur (Norway) | `https://api.entur.io/realtime/v2/vehicles/graphql` | Codespaces `VYG` (Vy), `SJN` (SJ Norge), `FLT` (Flytoget); filtered to `mode: RAIL` only; delay + bearing included. |

Feed health + counts are shown live in the Filters panel. If a feed is down,
its trains simply don't appear — the estimated world keeps running.

## Investigated but NOT browser-integrable (adapter roadmap)

Verified from the build VM on 2026-12-26. "Blocked" = cannot be called from
a visitor's browser in a static site; each needs the backend tier and/or a
key/agreement listed.

| Country / operator | Source | Status | What it needs |
|---|---|---|---|
| 🇷🇴 Romania CFR | [FlashWebIT/cfr-iris-scraper](https://github.com/FlashWebIT/cfr-iris-scraper) (WTFPL) scraping CFR IRIS `appiris.infofer.ro` (ASP.NET `__VIEWSTATE` postbacks, station boards + train pages, ~7 min delay) | Server-side Flask scraper by design; no CORS; IRIS unreachable from build VM | Run/adapt the scraper in the backend (WTFPL — attribution to FlashWebIT), poll station boards for major stations, interpolate between stops. CFR station webcams: https://cfr.ro/camere-web-2/ (possible future station-cam layer; embed rights to confirm) |
| 🇮🇹 Italy Trenitalia | ViaggiaTreno `viaggiatreno.it/infomobilita/resteasy/viaggiatreno/…` | Works over HTTP server-side (real train data), but **no CORS headers** and HTTPS is Akamai-blocked; mixed-content from an HTTPS page | Backend proxy adapter (poll `andamentoTreno`/`partenze` for major stations) |
| 🇮🇹 Italo (NTV) + private/concessionary (FSE, EAV, GTT, SAD, ARST, FCU…) + private freight | — | No public live API; absent from ViaggiaTreno | Commercial agreement per operator; until then MODELLED · NOT LIVE corridors in the dataset. Trenord + Trenitalia TPER + ÖBB-in-Italy DO come live via ViaggiaTreno `codiceCliente` (63/18/64) |
| 🇩🇪 DB | `v6.db.transport.rest` (community HAFAS) / DB API Marketplace | transport.rest unreachable from build VM; official API needs key | DB API key + backend, or self-host transport.rest |
| 🇫🇷 SNCF | `api.sncf.com` / Navitia | Key required | SNCF/Navitia API key (backend-held) |
| 🇳🇱 NS | NS API portal | Key required | NS API key |
| 🇨🇭 SBB | `transport.opendata.ch` stationboards (CORS ✓) | Boards only, **no vehicle positions** | Delay enrichment via backend; positions need SBB agreement |
| 🇧🇪 SNCB/NMBS | iRail `api.irail.be` (CORS ✓) | Liveboards/vehicle stops, no GPS positions | Backend interpolation from liveboards |
| 🇦🇹 ÖBB, 🇵🇱 PKP, 🇭🇺 MÁV, 🇨🇿 ČD, 🇸🇰 ZSSK, 🇭🇷 HŽ | Scotty / Portal Pasażera / Vonatinfo / Golemio… | No free CORS position feed (Golemio needs key; Vonatinfo unreachable) | Per-operator key/agreement + backend |
| 🇪🇸 Renfe | `gtfsrt.renfe.com/vehicle_positions.pb` | Real GTFS-RT vehicle positions, but **no CORS header** | Backend GTFS-RT poller (easy win) |
| 🇬🇧 National Rail | Darwin / OpenTrainTimes | Registration/key; no GPS (signalling berths) | Darwin licence + backend |
| 🇮🇪 Iarnród Éireann | `api.irishrail.ie` current trains XML | Real positions, **no CORS** | Backend poller (easy win) |
| 🇨🇦 VIA Rail | `tsimobile.viarail.ca/data/allData.json` | Real GPS, **no CORS** | Backend poller (easy win) |
| 🇺🇸 SEPTA Regional Rail | `www3.septa.org/api/TrainView` | Real positions, **no CORS** | Backend poller (easy win) |
| 🇺🇸 MTA LIRR / Metro-North | MTA GTFS-RT (CORS ✓) | Trip updates only, no vehicle positions | Combine with GTFS static in backend |
| 🇺🇸 MBTA Commuter Rail | `api-v3.mbta.com` | Unreachable from build VM | Verify + key for rate limits |
| 🇯🇵 JR / 🇰🇷 Korail / 🇹🇼 THSR | ODPT / data.go.kr / TDX | Key required | API keys (backend-held) |
| 🇨🇳 China Railway, 🇮🇳 Indian Railways | 12306 / NTES | No open position API | Agreement / schedule-only |
| Aggregators | Transitland, MobilityData, OpenTrainTimes | Key/registration; mostly GTFS static + some RT | Keys + backend ingestion |

## Map & rendering

- **3D globe** — CesiumJS + **Esri World Imagery** satellite (Black Classic =
  **Esri World Dark Gray**, free/no-key; CARTO was removed after it started
  serving "API KEY REQUIRED" watermark tiles). No Cesium ion token →
  ellipsoid globe, no 3D terrain/buildings yet.
- **2D map** — MapLibre GL JS, same bases, **clustered** train points
  (clusters expand on click), consist lines for selected/nearby trains.
- **Real rail lines, heavy rail only** — corridor geometry is **baked at
  build time by routing on the OpenStreetMap `railway=rail` network**
  (`geometry.js`, encoded polylines), so lines and trains follow the
  actual alignment worldwide, not city-to-city shortcuts. In 2D an
  OpenFreeMap vector layer filtered to `subclass=rail` shows the real
  heavy-rail network — **no tram/subway/light-rail** (the old
  OpenRailwayMap raster, which includes tram/metro, was removed).
  Corridors highlighted by class on top of the real track
  (high-speed red / mainline yellow / freight purple).
- **Train size** — markers are small dots at globe zoom; articulated
  consists (real ~26 m car spacing, capped) appear only at
  regional/close zoom, in both 2D and 3D.
- **Performance** — thousands of trains are Cesium **point primitives**
  (one collection, updated 5×/s), corridors batched into 3 primitives,
  articulated consist boxes only for the selected + nearby trains when
  zoomed in (arc-length per car, bends on curves). 2D updates are
  throttled and clustered.
- **HUD** — live train counter (total / LIVE / SCHEDULED / showing),
  search (train/operator/city/station/stock), region jump bar,
  filters (passenger/freight, LIVE-only, country, region, operator,
  track class, rail lines), feed-status panel, train inspector
  (operator, stock, consist, origin/destination, speed, delay, position,
  source, stops, **Lock camera to train**), click-to-select everywhere.
- **Strict rail-only** — `ingestFeed()`/`isRailOnly()` reject
  bus/coach/metro/subway/tram/streetcar/light_rail/ferry/monorail/
  cable-car and non-rail GTFS route types; Entur vehicles are
  mode-filtered to `RAIL`. Self-test on load (console + Filters panel).
- **Rolling-stock registry** — stock resolved by **service**, not just
  operator: high-speed stock only on high-speed services, regional
  DMU/EMU on regional lines (DMU when non-electrified), freight locos +
  wagons on freight. A startup `stockAudit()` validates every train and
  logs PASS/violations. Operators audited to current (2026) operators,
  e.g. Turin–Ceres is Trenitalia SFM (not GTT), Roma–Lido/Viterbo is
  Cotral, FCU is Busitalia.

## Tile sources (all free, no key)

| Layer | Source | Notes |
|---|---|---|
| Satellite | Esri World Imagery (`server.arcgisonline.com`) | Attribution shown on-map |
| Black Classic | Esri World Dark Gray Base + Reference (`server.arcgisonline.com`) | Free, no key/watermark (verified) |
| Rail lines (2D) | OpenFreeMap vector tiles, `subclass=rail` only | © OSM contributors, ODbL |
| Corridor geometry | Baked OSM `railway=rail` routing (`geometry.js`) | © OSM contributors, ODbL |
| Glyphs (2D labels) | OpenFreeMap fonts (`tiles.openfreemap.org/fonts`) | Noto Sans |
| 3D engine | CesiumJS 1.124 via jsDelivr CDN | Apache-2.0 |
| 2D engine | MapLibre GL JS 4.7 via unpkg CDN | BSD-3 |

Respect each provider's tile-usage policy for production traffic.

## Backend tier (live-data unlock) — NEW

`cloudflare-worker.js` + **`BACKEND.md`**: deploy the Worker on
Cloudflare (paste, ~5 min, no keys for the first win) and paste its
URL into Filters → Backend Worker URL. It unlocks server-side:
🇮🇹 ViaggiaTreno (**684 unique real trains** accumulated over one full
station rotation in live testing 2026-12-26 — see below), 🇪🇸 Renfe GTFS-RT GPS (~360),
🇮🇪 Irish Rail, 🇨🇦 VIA GPS, 🇺🇸 SEPTA, 🇷🇴 CFR IRIS (best-effort),
🇭🇺 MÁV EMMA (unofficial); plus key-based DB/SNCF/NS/PKP/Golemio/
SBB/Darwin/ODPT adapters that switch on when their Worker secrets
exist. Keys never live in site code. See BACKEND.md for exact steps
and the registration checklist.

### Italy expanded: why 70 was wrong, and the batch design

Mohamed was right: Italy runs thousands of trains a day. The old Worker
capped Italy at ~70 because it fetched `andamentoTreno` (1 subrequest
per train) for a 16-station board list — and Cloudflare Workers' **free
plan allows ~50 subrequests per request**. The boards themselves list
far more: 16 stations alone showed 422 unique real trains.

New design (Worker + site together):
- **144 ViaggiaTreno stations**, every region (codes verified live via
  `cercaStazione`), split into **18 batches of 8 stations**.
- One Worker request = one batch: 16 board calls + ≤20 `andamentoTreno`
  calls ≈ **36 subrequests**, safely under the free-plan limit.
  `GET /api/trains?country=IT&batch=n`.
- The site polls a new batch every ~15 s and **accumulates** trains
  with a 12-minute TTL, so the whole country cycles in ~4.5 min and
  the live Italian fleet stays on the map. Counter shows
  `🇮🇹 IT live N` honestly.
- `andamentoTreno` trains get stop-to-stop interpolation; the rest are
  **board-only** (at the board station, labelled, near-now board times
  only) — no extra subrequests, never faked as GPS.
- Operator from `codiceCliente`: 1 Trenitalia AV, 2 Trenitalia
  Regionale, 4 Trenitalia Intercity, 18 Trenitalia TPER, 63 Trenord,
  64 ÖBB. Live test 2026-12-26: **684 unique real trains** accumulated
  (333 Regionale, 161 Trenord, 91 AV, 51 Intercity, 41 TPER, 4 ÖBB).
- Italy scheduled trains are **not** hidden when live arrives (unlike
  other countries): Italo/private operators only exist as scheduled,
  so both layers coexist.

## What trains.fyi uses (analyzed 2026-12-26) and what we took from it

[trains.fyi](https://trains.fyi) (Ryder Calm Down; 50+ countries, 200+
networks, incl. metro/tram we deliberately exclude) is built on
**agency GTFS + GTFS-Realtime feeds** and open data (OpenFreeMap/
OpenMapTiles/OSM, OpenRailwayMap), with positions classed
**Live** (real GPS) / **Inferred** (realtime ops data, ML-estimated
position) / **Scheduled** — the same honesty model as our
LIVE vs MODELLED · NOT LIVE, with board-estimated in between. Their
`/api/` is disallowed in robots.txt, so we do **not** use their API;
we integrated the same *agency* feeds directly, with attribution:

| Gained (free, no key, Worker-proxied) | Feed | Result in testing |
|---|---|---|
| 🇺🇸 MBTA Commuter Rail (Boston) | `cdn.mbta.com/realtime/VehiclePositions.pb` GTFS-RT, `CR-*` routes only (bus/subway/light-rail filtered out) | 19 GPS |
| 🇺🇸 MTA Long Island Rail Road + Metro-North | `api-endpoint.mta.info` GTFS-RT vehicle positions | 57 + 28 GPS |
| 🇧🇪 SNCB/NMBS Belgium | iRail liveboards (8 stations) | 113 board-estimated |
| 🇨🇭 SBB + Swiss operators | transport.opendata.ch stationboards (8 stations, rail categories only) — no key needed after all | 154 board-estimated |

Still key/agreement-gated (trains.fyi has them via the same gates):
GO Transit/Metrolinx (401 without key), NJ Transit, Metra/Metrolink/
Caltrain/Sound Transit/TriMet (key or no public VP feed), OVapi NL
vehicle positions (free, but route IDs are opaque — needs a static
GTFS join to separate NS trains from bus/tram, TODO), Trafiklab SE,
Rejseplanen DK, TfNSW/PTV AU, Auckland/Metlink NZ, TDX Taiwan,
ODPT Japan (key, scaffolded), DB/SNCF/NS/Darwin (keys, scaffolded).
Freight: trains.fyi is only adding it in 2026 — operators don't
publish live freight positions; ours stays MODELLED · NOT LIVE.

## Roadmap to literally every train

| Area | Now (static ZIP) | Production target |
|---|---|---|
| Live data | 3 CORS feeds + 3,589 schedule-estimated | Backend ingestion workers: CFR IRIS scraper (adapted, WTFPL/FlashWebIT), ViaggiaTreno, Renfe/Irish Rail/VIA/SEPTA pollers, GTFS-RT, national APIs with keys, freight telematics |
| Realtime | 60 s feed polls + dead-reckoning | WebSocket/SSE spatial-tile streaming, bbox culling, clustering |
| Storage | In-memory | PostgreSQL + PostGIS, Redis hot cache/pub-sub, glTF/KTX2 object storage |
| 3D | Cesium + Esri satellite, ellipsoid | Google Photorealistic 3D Tiles / Cesium ion terrain + buildings, camera presets |
| 2D | MapLibre raster + ORM overlay | MapLibre vector style, OSM `railway=rail` vector network |
| Rolling stock | Procedural consists from registry | glTF/GLB LOD 0/1/2 (KTX2/Draco), spline kinematics |
| Stack | Single-file HTML/CSS/JS | TypeScript + React monorepo: `apps/web`, `services/ingest`, `services/stream`, `packages/schemas`, `packages/rolling-stock-registry` |

### Licensing / attribution checklist

- Tiles/data: Esri, OpenStreetMap/OpenFreeMap (ODbL) — attributed in-app.
- Live feeds: Amtraker (community Amtrak data), Digitraffic (Finnish
  Transport Infrastructure Agency, CC BY 4.0), Entur (Norwegian public
  transport data, NLOD) — attributed in-app and here.
- CFR IRIS scraper reference: FlashWebIT/cfr-iris-scraper, WTFPL.
- Operator names/liveries: nominative use for identification; get
  permission before using logos commercially.
- This project's code: see `LICENSE` (All Rights Reserved © 2026 Luciano).

## Run it

```bash
python3 -m http.server 8000   # then http://localhost:8000
# (double-clicking index.html also works in most browsers; internet required)
```

GitHub Pages: this folder is published as-is (`.nojekyll` included) at
https://imnotluciano.github.io/gloriusrails/

Repo files (all must be published together):

- `index.html` — the app (UI, globe/2D, feeds, modelled corridors).
- `geometry.js` — baked real-track corridor geometry (lazy-loaded after
  boot; modelled trains upgrade onto the real alignment in place).
- `sncf-stops.js` — official SNCF station coordinates (lazy-loaded;
  SNCF interpolation waits for it).
- `trains3d.js` — fleet registry + procedural 3D train models
  (lazy-loaded after first paint).
- `models-data.js` — Europe-pack GLBs, base64 (lazy, close zoom only).
- `sw.js` — service worker: stale-while-revalidate for the files above,
  cache-first for versioned Cesium/MapLibre CDN assets; tiles and live
  feeds are never cached. Bump its `CACHE_VERSION` only when the caching
  strategy changes — normal deploys revalidate in the background.
- `cloudflare-worker.js` — optional live-data backend (see `BACKEND.md`);
  deployed separately on Cloudflare, not served by Pages.

## License

All Rights Reserved © 2026 Luciano — see `LICENSE`.

## Live-source analysis: Trayn / Treinposities / Travic (2026-12-26)

- **🇫🇷 France is now LIVE in the browser** — Trayn's secret is official
  open data, not a private API: SNCF GTFS-RT trip updates via
  transport.data.gouv.fr (no key, CORS, Licence Ouverte). Integrated
  directly (never Trayn's own API; their map is robots-disallowed):
  TGV inOui/OUIGO/Intercités/TER/Lyria/ICE only, tram-train and
  Transilien/RER excluded, position estimated from realtime stop times
  (SNCF publishes no GPS) and labelled as such. 535 trains verified.
- **🇳🇱 Netherlands** — Treinposities' source is NS InfoPlus via NDOV
  Loket ZeroMQ (CC0) / NS API key. ZeroMQ needs an always-on server;
  OVapi GTFS-RT route IDs can't be rail-filtered without the static
  join. Documented in BACKEND.md; NS key remains the Worker path.
- **Travic (geOps)** — static-GTFS city-transit visualization, no API,
  little heavy rail; documented only.

## 3D models (Europe pack v1)

70 named European rolling-stock GLBs (`models/`, metadata in
`metadata.json`): high-speed trainsets (ETR 1000/500/600/675, AGV, TGV
Duplex/Premium, ICE 1–4, Eurostar e320, AVE S-102/S-103…), locomotives
(Vectron, Taurus, TRAXX, Prima, E.464, EU07…), regional units (FLIRT,
KISS, Desiro, Mireo, Talent, Coradia, Regiolis…), coaches and freight
wagons. They are **stylized procedural prototypes** (named-class
blockouts, not exact replicas — see metadata accuracy notes), already
real-meter sized (~11–17 m per car/loco). In the 3D globe they render
at **scale 1 (real size)** as articulated consists for the selected +
nearby trains **only at close zoom** (camera < 30 km); farther out,
small markers/box consists keep the world readable and fast. Stock →
model matching goes through the rolling-stock registry; trains without
a European model keep the box consist.

## Mobile

Phones get a dedicated layout (desktop unchanged): compact top bar with
full-width search, a thumb-reachable bottom dock (3D/2D, Satellite/Black,
Filters), horizontally scrolling region chips, and bottom-sheet
inspector/filters with 44px+ tap targets, safe-area insets and `100dvh`
sizing for iOS Safari / Android Chrome. Tap a train with a generous
48px hit target in both 3D and 2D; pinch to zoom, one finger to pan/rotate.
Performance caps on phones: pixel-ratio cap, fewer nearby consists/3D
models, slower marker refresh.
