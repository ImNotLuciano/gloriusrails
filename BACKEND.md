# GloriusRails backend — unlock live trains 🚆🔓

Bro, this is the fix for "why can't we use DB / MÁV / Trenitalia data":
one small **Cloudflare Worker** (same trick as your TopoSolver Gemini
Worker) that fetches operator feeds server-side — where browser CORS
doesn't exist — and holds API keys as **secrets**, never in site code.

**You deploy it. I can't log into your Cloudflare.** It's ~5 minutes,
no keys needed for the first win (Italy, Spain, Ireland, Canada,
SEPTA-USA switch on immediately; Romania CFR is best-effort).

---

## Step 1 — Create the Worker (2 min)

1. Go to **https://dash.cloudflare.com** and log in.
2. Left menu: **Workers & Pages** → **Create** → **Create Worker**.
3. Name it **`gloriusrails`** → **Deploy** (the hello-world is fine).
4. Click **Edit code**.
5. Delete everything in the editor, open **`cloudflare-worker.js`**
   from this ZIP, copy **all of it**, paste it in.
6. Click **Deploy** (top right).
7. Copy your Worker URL — it looks like
   `https://gloriusrails.<your-name>.workers.dev`

## Step 2 — Check it works (30 seconds)

Open in your browser:

```
https://gloriusrails.<your-name>.workers.dev/api/status
https://gloriusrails.<your-name>.workers.dev/api/trains?country=IT
```

⚠️ One risk to check first: ViaggiaTreno only works over plain `http://` — if Italy errors but Spain works, send me the error text.

You should see JSON. Italy should list real Trenitalia trains
(`"positionType":"board-estimated"` — live board data, position
estimated between stops; Trenitalia publishes no GPS).
`country=ES` = Renfe real GPS. If a country shows an `error`, that's
the upstream blocking/timing out — send me the text, don't guess.

## Step 3 — Connect the site (1 min, pick ONE way)

- **Easiest:** open GloriusRails, **Filters** → paste the Worker URL
  into **Backend Worker URL** → **Connect backend**. Saved in your
  browser.
- **Or** add `?worker=https://gloriusrails.<your-name>.workers.dev`
  to the site URL once (also saved).
- **Or** (permanent, for GitHub later) paste the URL into
  `const WORKER_URL = "";` near the top of `index.html`.

The Filters panel then shows per country: 🟢 live via Worker /
🔑 key needed / 🟠 upstream error. Where the Worker returns ≥25 live
trains for a country, the fake scheduled ones for that country hide
automatically. Worker off/unreachable = site works exactly as before.

---

## What switches on with NO keys

| Country | Feed | Position |
|---|---|---|
| 🇮🇹 Italy | ViaggiaTreno, **144 stations in 18 rotating batches** (site polls a batch/15 s, accumulates 12 min) — **684 unique real trains** in live test; Trenitalia AV/Regionale/Intercity + Trenord + Trenitalia TPER + ÖBB | board-estimated (andamento interpolation + board-only) |
| 🇪🇸 Spain | Renfe GTFS-RT (~360 trains, Cercanías commuter only — no AVE in feed) | **real GPS** |
| 🇮🇪 Ireland | Irish Rail current trains | real positions |
| 🇨🇦 Canada | VIA Rail | **real GPS** |
| 🇺🇸 USA | SEPTA + MBTA Commuter Rail + MTA LIRR/Metro-North GTFS-RT (Amtrak already live in-site) | **real GPS** |
| 🇧🇪 Belgium | iRail SNCB/NMBS liveboards (8 stations) | board-estimated |
| 🇨🇭 Switzerland | transport.opendata.ch boards (8 stations) — no key needed | board-estimated |
| 🇷🇴 Romania | CFR IRIS board scrape (București Nord; approach adapted from [FlashWebIT/cfr-iris-scraper](https://github.com/FlashWebIT/cfr-iris-scraper), WTFPL) | board station — ⚠️ IRIS was unreachable from the build VM; Cloudflare may reach it, check `/api/trains?country=RO` after deploy |
| 🇭🇺 Hungary | MÁV EMMA vehicle positions (unofficial) | GPS if it answers — ⚠️ returned HTTP 405 in testing 2026-12-26 |

## Step 4 — Register API keys (later, in this order)

Each key goes in Cloudflare: your Worker → **Settings** →
**Variables and Secrets** → **Add** → type **Secret** → name exactly
as below → paste value → **Deploy**. **Never** put a key in
`index.html`, the ZIP, GitHub, or chat.

| Priority | Operator | Register at | Free? | What you get | Secret name(s) | Difficulty |
|---|---|---|---|---|---|---|
| 1 | 🇳🇱 NS | https://apiportal.ns.nl/ → subscribe **Ns-App**, copy Primary key from Profile | Yes, 300 req/5 min | Boards/delays (no GPS) | `NS_API_KEY` | Easy, minutes |
| 2 | 🇩🇪 DB | https://developers.deutschebahn.com → create app, subscribe **OpenBoards**/Timetables | Yes | Boards/delays XML (no GPS) | `DB_CLIENT_ID` + `DB_API_KEY` | Easy–medium |
| 3 | 🇨🇿 Golemio (Prague PID) | https://api.golemio.cz/api-keys | Yes | **Real vehicle positions** (Prague region rail only, not national ČD) | `GOLEMIO_API_KEY` | Easy |
| 4 | 🇫🇷 SNCF | https://numerique.sncf.com/startup/api/token-developpeur/ (portal was reported down late 2026; fallback: contact.api@sncf.fr) | Yes, 5,000 req/day | Boards/journeys realtime (no GPS) | `SNCF_API_KEY` | Easy when site is up |
| 5 | 🇵🇱 PKP PLK | https://pdp-api.plk-sa.pl (docs: https://pdp-api.plk-sa.pl/api-documentation) | Yes, Basic 1,000/day | Schedules + delays, **no coordinates** (adapter verifies key; mapping TODO) | `PKP_API_KEY` | Medium — form + 3–5 working days activation, start early |
| 6 | 🇬🇧 Darwin (UK) | https://raildata.org.uk/registerPartner → subscribe **Live Departure Board** | Yes | Boards/delays (no GPS) | `DARWIN_API_KEY` | Medium — approval same day–3 days |
| 7 | 🇨🇭 SBB / OJP (optional upgrade; boards already live key-free) | https://api-manager.opentransportdata.swiss → subscribe OJP 2.0 | Yes | Boards/journeys XML | `SBB_API_KEY` | Easy–medium |
| 8 | 🇭🇺 BKK (covers MÁV boards) | https://opendata.bkk.hu | Yes | Boards; MÁV mostly timetable | `BKK_API_KEY` | Easy |
| 9 | 🇯🇵 ODPT (JR East) | https://developer.odpt.org/en/signup | Yes | Train segments/delays, no GPS (scaffolded) | `ODPT_API_KEY` | Medium–hard, manual approval |

**No key exists to register for:** 🇦🇹 ÖBB (no official realtime
portal — only unofficial Scotty/HAFAS), 🇨🇿 national ČD long-distance,
🇭🇺 MÁV official positions. Those stay SCHEDULED (EST.) or unofficial
best-effort, honestly labelled. Same for Italo, China Railway,
Indian Railways (no open position API).

## Honest limits

- **Boards ≠ GPS.** DB/SNCF/NS/Darwin/ViaggiaTreno/CFR publish station
  boards and delays, not coordinates. The Worker estimates position
  between stops and labels it `board-estimated`. Only Renfe, VIA,
  SEPTA, Irish Rail (and in-site Amtrak/Finland/Norway) are real GPS.
- **Quotas:** SNCF 5k/day and PKP 1k/day are the tight ones — the
  Worker caches each adapter 45 s, so normal use is fine.
- **Scrapers can break:** CFR IRIS and ViaggiaTreno are undocumented
  interfaces. If one changes layout, that country shows 🟠 error and
  the rest keeps working.
- **Terms:** keys are personal to you; respect each portal's terms
  (attribution, non-commercial limits) before any public launch.
- Free Cloudflare Workers plan (100k requests/day, **~50 subrequests
  per request**) is the design constraint behind Italy's batches:
  one batch = 16 board calls + ≤20 andamento calls ≈ 36 subrequests.
  The site polls Italy every 15 s (batch rotation) and other countries
  staggered, one country per request, so no single request blows the
  budget. **After updating `cloudflare-worker.js`, re-paste it into
  your Worker and Deploy** — the old code caps Italy at ~70.

## Files

- `cloudflare-worker.js` — the whole backend, one file, paste-deploy.
- `index.html` — site; `WORKER_URL` constant near the top.
- `README.md` — project overview + full feed investigation table.

## Analyzed 2026-12-26: Trayn (FR) / Treinposities (NL) / Travic

- **Trayn (trayn.fr)** — independent French live map. Its own about page
  says it aggregates **official open data**: SNCF GTFS + **GTFS-RT trip
  updates / SIRI ET** from **transport.data.gouv.fr**, OSM track geometry;
  positions are *estimated* along the line from realtime times (SNCF
  publishes no public GPS; only Renfe trains on their map are real GPS).
  Their map path is robots-disallowed, so we do **not** use Trayn's API —
  we integrated the same official source directly in the browser:
  `proxy.transport.data.gouv.fr/resource/sncf-gtfs-rt-trip-updates`
  (CORS `*`, no key, Licence Ouverte), filtered to TGV inOui / OUIGO /
  Intercités / TER / Lyria / ICE (tram-train + Transilien/RER excluded),
  interpolated between realtime stop times using station coordinates
  baked from the official SNCF GTFS (`sncf-stops.js`). Verified live
  2026-12-26: **535 SNCF trains en route** (365 TER, 110 TGV inOui,
  24 Intercités, 18 OUIGO, 9 Lyria, 9 ICE) — including TGV 9247
  Paris–Milano. France scheduled trains hide when this feed is up.
  SNCF API key (step 4 above) is now optional enrichment, not required.
- **Treinposities.nl** — Dutch train positions come from **NS InfoPlus**
  (DVS/RIT/train-position stream) distributed via the **NDOV Loket**
  best-effort ZeroMQ pubsub (`tcp://pubsub.besteffort.ndovloket.nl:7664`,
  CC0, one-connection fair use) and/or the **NS API** (key, see step 4).
  ZeroMQ needs a persistent server process — it cannot run in a browser
  or a Cloudflare Worker request. The OVapi GTFS-RT vehicle-positions
  HTTP feed exists but its route IDs are opaque numbers; separating NS
  trains from bus/tram/metro needs the 230 MB static GTFS join, so it is
  **not** integrated client-side (strict rail-only would be unverifiable).
  Path to NL live: NS API key in the Worker (boards/delays) or a small
  always-on NDOV subscriber service later.
- **Travic (travic.app, geOps)** — transit visualization over **static
  GTFS** (+ realtime where agencies publish it) for 260+ mostly urban
  networks (bus/tram/metro heavy). No public API to integrate and little
  heavy-rail coverage beyond what agency GTFS-RT already gives us;
  documented only. The useful pattern is the same one we use:
  agency GTFS/GTFS-RT directly, honest position classes.


## Update 2026-12-26 (Worker deployed)
Worker live at https://gloriusrails.vogliosoldi10078.workers.dev and baked
into the site as default WORKER_URL. Verified: ES ~350 Renfe GPS, CA VIA,
IE empty on holiday. Italy: ViaggiaTreno is Akamai-blocked from Cloudflare
egress (403 Access Denied, all header variants) — adapter now uses BusOne
proxy GTFS-RT (proxy.busone.app/trenitalia + /italo, free personal/non-profit
with attribution; positions estimated along track, not GPS) with
ViaggiaTreno as fallback. Germany likewise via BusOne when no DB key.
RO CFR IRIS: origin unreachable (CF 530 / VM connection closed) — https+http
variants tried, diagnostics in adapter error. HU MÁV EMMA: bot-protected
(403 CF / 405 VM) — header variants tried; BKK_API_KEY remains official route.
Re-paste cloudflare-worker.js after this update for IT/DE to go live.
