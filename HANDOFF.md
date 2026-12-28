# GloriusRails — HANDOFF for Claude (2026-12-26 fix round)

Mohamed will send this ZIP to Claude for further fixes. **Do not publish to
GitHub in this round** — the ZIP is the deliverable. Live site (previous
build): https://imnotluciano.github.io/gloriusrails/

## What was fixed in this round

### 1. Live feeds (was: ~1 live train visible)
Root causes / robustness fixes in `index.html`:
- Feeds were fetched **sequentially**; one slow feed (SNCF GTFS-RT
  protobuf) delayed everything after it. Now **parallel**
  (`Promise.allSettled`), with **one retry** per feed and **last-good
  retention**: a failed poll no longer blanks a country, and the feed
  status panel shows the real error + stale count + timestamp instead
  of silently showing ~nothing.
- Added validation/dedupe (bad coords, 0,0, duplicate ids) with the
  dropped count shown in the status panel.
- **Three new direct browser feeds** (CORS `*` verified 2026-12-26, no
  key, no Worker needed): 🇺🇸 MTA LIRR + Metro-North GTFS-RT vehicle
  positions (generic GTFS-RT vehicle decoder added), 🇧🇪 iRail SNCB
  liveboards (8 stations, board-estimated, labelled), 🇨🇭
  transport.opendata.ch SBB stationboards (8 stations, board-estimated,
  labelled).
- Amtrak now carries real per-station arr/dep times + delay; SNCF
  carries stopTimes with delays (used by the timetable panel).

Verified live counts (real feed payloads, 2026-12-26 ~19:33 CET,
headless Chromium with network interception):
Amtrak 173 · MTA 96 · Finland VR 126 · Norway Entur 84 · SNCF 630 ·
Belgium iRail 34 · Switzerland 40 → **1,183 LIVE trains**, 4,340
scheduled, 5,523 total. Counts vary by time of day.

Still Worker-only (no CORS headers — checked 2026-12-26): SEPTA,
MBTA, Renfe, VIA Rail, Irish Rail (also http/mixed-content), plus
Italy ViaggiaTreno etc. See `BACKEND.md` / `cloudflare-worker.js`.
Mohamed has **not yet deployed the Worker**, so Italy live still
depends on that step.

### 2. 3D model POV
- The Europe GLB pack is **+X forward, +Y width, +Z up**
  (`metadata.json`), not glTF Y-up. Models were placed with no axis
  correction → lying on their side / wrong POV. Added
  `MODEL_AXIS_FIX` quaternion (X→−Z, Y→−X, Z→Y) multiplied into the
  heading orientation in Cesium.
- Models show only at close 3D zoom (<30 km camera height), never on
  the globe view.
- **2D mode is now top-down**: oriented top-view coach sprites
  (canvas-generated per livery, nose along track bearing,
  `icon-rotate` + map alignment) at zoom ≥9, replacing side-on dots.

### 3. Stations + timetable
- **🚉 Stations button** (top bar desktop / thumb dock mobile) toggles
  station icons worldwide: **4,241 stations** = every corridor stop
  (384 corridors, all continents) + 3,408 official SNCF GTFS stations,
  deduplicated. 2D: clustered, labels from zoom 11, click shows name.
  3D: billboard icons, distance-gated (<2,500 km) so the globe stays
  clean.
- **Train inspector → “🚉 Stations & arrival/departure times”**
  button: full stop list with Arr / Dep / Delay, past stops dimmed,
  next stop highlighted. Live trains use feed stop times (SNCF,
  Amtrak; board feeds show their board departure). Scheduled trains
  show a pattern timetable derived from corridor length/speed/phase,
  explicitly labelled SCHEDULED (EST.), not an operator timetable.
  Live trains without published stop times show origin/destination +
  distance/speed ETA, labelled as an estimate.

### Scheduled trains audit
4,340 scheduled trains across 384 corridors; positions are a pure
function of the real clock (1× default). Leg start/travel time are now
stored per train (`legStartS`, `travelS`) so the timetable matches the
dot on the map. France scheduled trains hide when SNCF live ≥25
(replaced by real data); same for Worker countries ≥25 (except Italy).

## Known limits / next for Claude
- Headless verification used mocked tiles (VM browser can't reach
  CDNs) + real downloaded feed payloads; check on a real device,
  especially model orientation at close zoom and iOS Safari.
- Board feeds (BE/CH) place trains at the board station — labelled,
  no GPS exists publicly.
- Station dataset = corridor stops + SNCF GTFS; not every minor
  station on Earth (that needs a baked OSM station extract).
- Netherlands live still needs NS key / NDOV server; Italy live needs
  Mohamed's Cloudflare Worker deploy (`BACKEND.md`).
- 13 corridors have partial real-track geometry (ferry strait etc.).

## Files
`index.html` (app), `geometry.js` (baked OSM rail geometry),
`sncf-stops.js`, `models-data.js` (base64 GLBs for Pages),
`models/*.glb` + `metadata.json` (Europe pack v1),
`cloudflare-worker.js` + `BACKEND.md`, `README.md`, `LICENSE`.

## Claude round (returned 2026-12-26, verified by Muse before publishing)
- New `trains3d.js`: 36 procedural fleets (typical formation per route,
  vagonweb reference) generating real-metre GLBs in-browser (blob URLs,
  no file fetch) + `fleetFor()` stock resolution by operator/service.
  `models/fleet/*.glb` in Claude's ZIP were unreferenced duplicates of
  the procedural models and were dropped (2.4 MB, would 404-risk on
  Pages for no benefit); Europe pack GLBs remain via `models-data.js`.
- Entur Norway: 3 operators fetched in parallel (allSettled).
- Muse micro-fix: non-fleet trains (freight wagons, Amtrak, etc.)
  keep Europe-pack GLB models instead of falling back to boxes.
- Verified headless desktop+mobile with real feed payloads:
  ~1,084-1,095 LIVE, stock audit PASS, 4,241 stations, timetable OK,
  3D model upright/aligned at close zoom, 2D top-down coaches.

## 2026-12-26 late round: complete tracks / 3D buildings / exact geometry
- OpenRailwayMap-vector (hiddewie, GPL-3.0): hosted MLT vector tiles at
  openrailwaymap.app (standard_railway_line_low z<=7,
  railway_line_high,railway_text_km z>=7; fields feature/state/service/
  usage). USAGE.md allows third-party public apps with attribution, BUT
  tile Referer is allowlisted: verified 403 for
  imnotluciano.github.io/gloriusrails referer. Site therefore renders
  complete heavy rail from OpenFreeMap vector (class=rail,
  subclass=rail) by default and layers ORM tiles on top automatically
  if/when the referer is allowlisted (open an issue in
  hiddewie/OpenRailwayMap-vector to request it). Self-host path:
  repo compose.yaml (PostGIS+osm2pgsql+Martin+PMTiles).
  feature="rail"/state="present" filter excludes tram/subway/light_rail.
- Cesium close view (<60 km): complete OSM railway=rail ways fetched
  per view bbox from Overpass (throttled/cached).
- 3D Buildings toggle: MapLibre pitched 60, OSM building fill-extrusion
  (render_height), forest canopy extrusion, terrarium DEM terrain.
  Google Photorealistic: key input in Filters (localStorage only),
  Cesium3DTileset from tile.googleapis.com; needs his key+billing.
- Corridor geometry re-baked BRouter rail, ~1.5 m simplification, 1e6.
- Models: trackHeight() scene sampling cache; live GPS snapped to
  nearest corridor track within 300 m.

## 2026-12-26 ORM-only tracks
- Removed OpenFreeMap rail layer, corridor highlight lines (2D+3D), Overpass 3D tracks. ONLY OpenRailwayMap tracks now: classic ORM raster standard tiles (a/b/c.tiles.openrailwaymap.org), verified 200 for our origin, CC-BY-SA attribution on map. Raster tradeoff: ORM style also draws tram/metro pink. ORM-vector MLT tiles 403 until referer allowlisted — see ORM_ALLOWLIST_ISSUE.md (Mohamed posts); then switch to filtered vector feature=rail to drop tram/metro. Worker unchanged.

## 2026-12-26 lock-on-track + no tram/metro
- ALL trains locked to railway=rail: scheduled on baked corridor
  geometry; live/board trains snap to corridor network (<=3 km, heading
  scored) and, if >120 m from it, real OSM rail ways decoded client-side
  from OpenFreeMap vector tiles (transportation class=rail/subclass=rail)
  fetched around the train. Consists walk the snapped path (curves),
  heading from snapped segment. Measured: IT live 364/365 snapped onto
  rail (raw-to-rail median 3 m after tile fetch; 1 bad position >3 km),
  Amtrak 196/196 (median 3 m, max raw offset 1112 m snapped).
- Track layer: ORM raster REMOVED (draws tram/metro pink, unfilterable).
  2D: ORM-styled (black casing/yellow) filtered vector rail only.
  3D: drawn OSM railway=rail polylines from vector tiles around camera
  (corridor network at globe zoom). Tram/metro/light-rail never drawn.
  ORM-vector tiles still 403 until referer allowlisted
  (ORM_ALLOWLIST_ISSUE.md); switch is then a small change. Worker unchanged.

## 2026-12-26 dedupe / wagon level / 3D World visibility
- Live replaces scheduled: recomputeDedupe() hides scheduled twins by
  same country+train number, operator+class live coverage (>=20 live or
  >=12 & >=25% of scheduled), country class coverage, and 2.5 km
  proximity one-to-one. Worker FR/FB/FA names now classed highspeed.
  Verified real feeds: ~1,228-1,344 scheduled hidden; Trenitalia/Italo
  scheduled gone behind live, Trenord/Mercitalia/private scheduled stay;
  Renfe Cercanias live does not hide AVE scheduled.
- Wagons floating root cause: per-car scene-height sampling poisoned
  cache with 0 for most cars while a few got real elevation. Now level 0
  exactly for every car bottom on ellipsoid globe; with Google tiles,
  whole-consist batch sampling + median/slope smoothing + pitch.
  Measured Frecciarossa/freight car bottoms all 0 (legacy -0.03 origin).
- 3D World was invisible: button unpositioned on phones, mode switch
  reset zoom to globe, apply ran before MapLibre load. Now prominent
  "🌍 Enable 3D World" (desktop topbar + mobile thumb dock), style.load
  ready + retry, satellite forced, fly to selected train/Torino zoom15
  pitch60, buildings minzoom12/forest11. Verified Torino/Paris/NYC +
  mobile 390x844 (108 buildings rendered, 0 page errors). Free OSM
  buildings/forest/terrain; Google photorealistic still needs his key.


## Reliability follow-up — 2026-12-28

- Removed the boot-time desktop auto-selection of the first generated Italian Frecciarossa pattern (the source of the spurious FR train being preselected).
- Reclassified corridor-generated train markers as `MODELLED · NOT LIVE`.
- Removed model-derived station-by-station arrival/departure times for generated trains; inspector now clearly says no verified operator timetable is available.
- Retained last-good feed records are visibly `STALE FEED` after a direct-feed failure; Worker records are stale after 8 minutes and expire after 12 minutes.
- Current LIVE counts and LIVE-only filtering exclude stale records; stale positions are not used to suppress modelled markers in deduplication.
- See `RELIABILITY_AUDIT.md` for scope and known limitations. This is not a worldwide feed certification: official live coverage and published timetables still need per-operator integrations and verification.
