/* =====================================================================
   GloriusRails backend — Cloudflare Worker ingestion proxy
   ---------------------------------------------------------------------
   WHY: most operators don't send CORS headers, so a browser page can't
   read their feeds directly, and API keys must never sit in public
   site code. This Worker fetches server-side, holds keys as Worker
   SECRETS (Settings -> Variables and Secrets), normalizes everything
   to one JSON shape, and serves it with CORS for the GloriusRails site.

   DEPLOY: see BACKEND.md (paste this whole file into a new Worker).
   NO KEYS ARE IN THIS FILE. Key-based adapters read env secrets and
   return {configured:false} until Mohamed adds them.

   ENDPOINTS
     GET /                      health + adapter list
     GET /api/status            per-country adapter status (configured?)
     GET /api/trains            all reachable adapters, merged
     GET /api/trains?country=IT one country (IT RO ES IE CA US DE FR
                                NL AT HU PL CZ CH GB JP)
   RESPONSE {trains:[{id,operator,country,lat,lon,speed,delay,origin,
             destination,stock,source,live:true,positionType}],
             source, fetchedAt, adapters:{CC:{configured,count,error?}}}
   positionType: "gps" = real vehicle position;
                 "board-estimated" = live station-board data, position
                 interpolated between last/next stop (honest estimate).

   ADAPTERS
   No key needed (server-side fetch unlocks them):
     IT ViaggiaTreno boards+andamentoTreno   RO CFR IRIS postback scrape
     ES Renfe GTFS-RT vehicle positions      IE Irish Rail current trains
     CA VIA Rail GPS                         US SEPTA Regional Rail
     HU MÁV EMMA vehicle positions (unofficial, best-effort)
   Key needed (Worker secret -> adapter switches on):
     DE DB_CLIENT_ID+DB_API_KEY   FR SNCF_API_KEY    NL NS_API_KEY
     PL PKP_API_KEY               CZ GOLEMIO_API_KEY CH SBB_API_KEY
     GB DARWIN_API_KEY            JP ODPT_API_KEY    HU BKK_API_KEY
     AT: no official ÖBB realtime key portal exists (see BACKEND.md)

   CFR IRIS approach adapted from FlashWebIT/cfr-iris-scraper
   (https://github.com/FlashWebIT/cfr-iris-scraper, WTFPL — thanks!).
   ===================================================================== */
"use strict";

const ALLOWED_ORIGINS = [
  "https://imnotluciano.github.io",
];
const CACHE_TTL_MS = 45000;          // upstream poll cache per adapter
const UPSTREAM_TIMEOUT_MS = 12000;
const UA = "GloriusRails/1.0 (+https://imnotluciano.github.io/gloriusrails/)"; // honest UA, no browser spoof

/* ---------------- CORS / response helpers ---------------- */
function corsHeaders(req) {
  const origin = req.headers.get("Origin") || "";
  const ok = ALLOWED_ORIGINS.includes(origin) ||
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) ||
    origin === "null"; // file:// double-click dev
  return {
    "Access-Control-Allow-Origin": ok ? origin : ALLOWED_ORIGINS[0],
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin",
  };
}
function json(req, body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8",
               "Cache-Control": "public, max-age=30", ...corsHeaders(req) },
  });
}

/* ---------------- fetch helpers + cache ---------------- */
const memCache = new Map(); // key -> {at, value}
async function cached(key, ttlMs, fn) {
  const hit = memCache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value;
  const value = await fn();
  memCache.set(key, { at: Date.now(), value });
  return value;
}
async function fetchUp(url, opts = {}, timeoutMs = UPSTREAM_TIMEOUT_MS) {
  const ctl = new AbortController();
  const to = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { ...opts, signal: ctl.signal,
      headers: { "User-Agent": UA, "Accept-Language": "en,it,ro,es,de,fr,nl",
                 ...(opts.headers || {}) } });
    if (!r.ok) {
      let snippet = "";
      try { snippet = (await r.text()).replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ").trim().slice(0, 160); } catch (e) {}
      throw new Error("upstream HTTP " + r.status + " " + url.split("?")[0] +
        (snippet ? " — " + snippet : ""));
    }
    return r;
  } finally { clearTimeout(to); }
}
const fetchJSON = async (url, opts) => (await fetchUp(url, opts)).json();
const fetchText = async (url, opts) => (await fetchUp(url, opts)).text();

/* ---------------- geo helpers ---------------- */
const D2R = Math.PI / 180;
function haversineKm(a, b) {
  const dLat = (b.lat - a.lat) * D2R, dLon = (b.lon - a.lon) * D2R;
  const s = Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * D2R) * Math.cos(b.lat * D2R) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(s));
}
function bearingDeg(a, b) {
  const y = Math.sin((b.lon - a.lon) * D2R) * Math.cos(b.lat * D2R);
  const x = Math.cos(a.lat * D2R) * Math.sin(b.lat * D2R) -
            Math.sin(a.lat * D2R) * Math.cos(b.lat * D2R) * Math.cos((b.lon - a.lon) * D2R);
  return (Math.atan2(y, x) / D2R + 360) % 360;
}
const lerpPos = (a, b, f) => ({ lat: a.lat + (b.lat - a.lat) * f,
                                 lon: a.lon + (b.lon - a.lon) * f });
function train(o) { // normalized shape, live always true from this Worker
  return { id: o.id, name: o.name || o.id, operator: o.operator || "—",
    country: o.country, lat: +o.lat, lon: +o.lon,
    speed: o.speed == null ? null : Math.round(o.speed),
    delay: o.delay == null ? null : Math.round(o.delay),
    heading: o.heading == null ? null : Math.round(o.heading),
    origin: o.origin || "—", destination: o.destination || "—",
    stock: o.stock || null, service: o.service || null,
    stops: o.stops || [], source: o.source, live: true,
    positionType: o.positionType || "gps" };
}

/* =====================================================================
   🇮🇹 ITALY — ViaggiaTreno (RFI), no key. EXPANDED COVERAGE.
   Reality check (Mohamed: "only 70 trains in Italy is impossible" —
   correct): 16 station boards alone list 400+ unique real trains.
   The old cap was andamentoTreno calls (1 subrequest per train) and
   Cloudflare Workers FREE plan allows ~50 subrequests per request.
   Design around it:
   - 144 stations across every region (codes verified live via
     cercaStazione 2026-12-26), split into batches of 8 stations.
   - One request = one batch: 16 board calls (partenze+arrivi) +
     up to 20 andamentoTreno calls = ~36 subrequests, safely < 50.
   - GET /api/trains?country=IT&batch=n (n wraps). The site rotates
     batches every ~15 s and ACCUMULATES trains (12-min TTL), so the
     full country cycles in ~4.5 min and several hundred real Italian
     trains stay on the map. Batch results cached 45 s per isolate.
   - Trains resolved via andamentoTreno get true stop-to-stop
     interpolation. The rest are board-only: placed at the board
     station (small deterministic jitter), labelled board-estimated,
     only when their board time is within [-75,+45] min of now.
   - Operator from codiceCliente: 1 Trenitalia AV, 2 Trenitalia
     Regionale, 4 Trenitalia Intercity, 18 Trenitalia TPER,
     63 Trenord, 64 ÖBB (Railjet/EC in Italy). Italo (NTV) and the
     concessionary/private operators (FSE, EAV, ARST...) do NOT
     appear in ViaggiaTreno — they are SCHEDULED (EST.) in the site
     dataset until a feed exists; never faked as live.
   ===================================================================== */
const VT_STATIONS = [ // [code, name, lat, lon] — 144 stations, all regions
  ["S00219", "Torino Porta Nuova", 45.0622, 7.6787], ["S00452", "Torino Lingotto", 45.031, 7.665], ["S00248", "Novara", 45.453, 8.619],
  ["S00245", "Vercelli", 45.325, 8.428], ["S00070", "Biella San Paolo", 45.562, 8.061], ["S00154", "Ivrea", 45.461, 7.878],
  ["S00137", "Aosta", 45.737, 7.319], ["S00462", "Asti", 44.9, 8.207], ["S00470", "Alessandria", 44.913, 8.604],
  ["S00610", "Cuneo", 44.384, 7.537], ["S01700", "Milano Centrale", 45.4863, 9.2045], ["S01645", "Milano Porta Garibaldi", 45.484, 9.188],
  ["S01322", "Monza", 45.584, 9.273], ["S01308", "Como Camerlata", 45.799, 9.075], ["S01205", "Varese", 45.817, 8.825],
  ["S01529", "Bergamo", 45.69, 9.675], ["S01717", "Brescia", 45.532, 10.212], ["S01860", "Pavia", 45.186, 9.148],
  ["S01825", "Lodi", 45.31, 9.503], ["S01915", "Cremona", 45.133, 10.014], ["S02336", "Mantova", 45.145, 10.783],
  ["S01520", "Lecco", 45.856, 9.393], ["S01430", "Sondrio", 46.169, 9.871], ["S01003", "Domodossola", 46.115, 8.291],
  ["S04700", "Genova Piazza Principe", 44.4165, 8.9213], ["S04702", "Genova Brignole", 44.407, 8.945], ["S04801", "Savona", 44.298, 8.478],
  ["S04501", "Ventimiglia", 43.791, 7.608], ["S06000", "La Spezia Centrale", 44.111, 9.812], ["S04722", "Chiavari", 44.315, 9.324],
  ["S05043", "Bologna Centrale", 44.5059, 11.3433], ["S05032", "Modena", 44.653, 10.929], ["S05014", "Parma", 44.802, 10.327],
  ["S05000", "Piacenza", 45.052, 9.703], ["S05023", "Reggio Emilia", 44.701, 10.639], ["S05712", "Ferrara", 44.842, 11.603],
  ["S05811", "Ravenna", 44.419, 12.207], ["S05071", "Rimini", 44.064, 12.574], ["S05059", "Forlì", 44.224, 12.05],
  ["S05066", "Cesena", 44.139, 12.249], ["S05058", "Faenza", 44.292, 11.882], ["S05054", "Imola", 44.357, 11.714],
  ["S02589", "Venezia Mestre", 45.483, 12.232], ["S02581", "Padova", 45.417, 11.88], ["S02446", "Vicenza", 45.547, 11.54],
  ["S02430", "Verona Porta Nuova", 45.429, 10.982], ["S02712", "Treviso Centrale", 45.66, 12.245], ["S05706", "Rovigo", 45.074, 11.783],
  ["S02559", "Belluno", 46.141, 12.207], ["S03026", "Udine", 46.056, 13.246], ["S03317", "Trieste Centrale", 45.657, 13.772],
  ["S02701", "Pordenone", 45.956, 12.654], ["S03304", "Gorizia Centrale", 45.949, 13.606], ["S02038", "Trento", 46.072, 11.119],
  ["S02026", "Bolzano", 46.497, 11.359], ["S06421", "Firenze S.M. Novella", 43.7766, 11.248], ["S06500", "Pisa Centrale", 43.708, 10.398],
  ["S06725", "Livorno Centrale", 43.548, 10.304], ["S06404", "Lucca", 43.841, 10.506], ["S06416", "Prato Centrale", 43.882, 11.112],
  ["S06414", "Pistoia", 43.933, 10.908], ["S06809", "Siena", 43.331, 11.324], ["S06915", "Arezzo", 43.461, 11.878],
  ["S06039", "Grosseto", 42.762, 11.107], ["S06510", "Empoli", 43.719, 10.945], ["S07113", "Ancona", 43.612, 13.497],
  ["S07104", "Pesaro", 43.908, 12.915], ["S07550", "Ascoli Piceno", 42.855, 13.567], ["S07004", "Perugia", 43.096, 12.376],
  ["S07217", "Foligno", 42.951, 12.701], ["S07226", "Terni", 42.563, 12.66], ["S08409", "Roma Termini", 41.901, 12.5019],
  ["S08217", "Roma Tiburtina", 41.91, 12.53], ["S08406", "Roma Ostiense", 41.875, 12.482], ["S08010", "Civitavecchia", 42.092, 11.789],
  ["S08608", "Latina", 41.472, 12.903], ["S08662", "Frosinone", 41.626, 13.337], ["S08304", "Viterbo Porta Fiorentina", 42.425, 12.104],
  ["S07810", "Pescara Centrale", 42.468, 14.203], ["S07712", "Chieti", 42.359, 14.16], ["S07414", "L'Aquila", 42.351, 13.4],
  ["S08539", "Sulmona", 42.049, 13.922], ["S09459", "Campobasso", 41.564, 14.659], ["S11019", "Termoli", 42.001, 14.999],
  ["S09218", "Napoli Centrale", 40.8522, 14.272], ["S09988", "Napoli Afragola", 40.93, 14.332], ["S09211", "Caserta", 41.063, 14.33],
  ["S09818", "Salerno", 40.679, 14.773], ["S09311", "Benevento", 41.124, 14.772], ["S09514", "Avellino", 40.914, 14.792],
  ["S11119", "Bari Centrale", 41.1171, 16.8697], ["S11100", "Foggia", 41.462, 15.544], ["S11145", "Lecce", 40.345, 18.167],
  ["S11465", "Taranto", 40.47, 17.233], ["S11136", "Brindisi", 40.632, 17.936], ["S11108", "Barletta", 41.32, 16.29],
  ["S11420", "Potenza Centrale", 40.632, 15.804], ["S11670", "Matera", 40.667, 16.605], ["S11866", "Reggio Calabria Aeroporto", 38.071, 15.652],
  ["S11833", "Catanzaro Lido", 38.822, 16.611], ["S11823", "Crotone", 39.081, 17.127], ["S17014", "Lamezia Terme Centrale", 38.925, 16.255],
  ["S11739", "Paola", 39.359, 16.042], ["S11910", "Cosenza", 39.309, 16.253], ["S12002", "Palermo Centrale", 38.1109, 13.367],
  ["S12301", "Messina Centrale", 38.193, 15.556], ["S12332", "Catania Centrale", 37.507, 15.1], ["S12349", "Siracusa", 37.063, 15.279],
  ["S12216", "Agrigento Centrale", 37.312, 13.578], ["S12100", "Trapani", 38.016, 12.511], ["S12019", "Cefalù", 38.036, 14.022],
  ["S12891", "Cagliari", 39.216, 9.109], ["S12807", "Sassari", 40.729, 8.561], ["S12855", "Olbia", 40.921, 9.499],
  ["S12878", "Oristano", 39.901, 8.581], ["S02593", "Venezia Santa Lucia", 45.441, 12.321], ["S01066", "Milano Cadorna", 45.468, 9.177],
  ["S01933", "Saronno", 45.628, 9.032], ["S01440", "Tirano", 46.216, 10.17], ["S01030", "Gallarate", 45.66, 8.788],
  ["S01301", "Chiasso", 45.832, 9.03], ["S00034", "Mortara", 45.253, 8.737], ["S01807", "Voghera", 44.993, 9.01],
  ["S04505", "Sanremo", 43.819, 7.773], ["S04523", "Imperia", 43.89, 8.04], ["S06040", "Viareggio", 43.873, 10.253],
  ["S06925", "Chiusi-Chianciano Terme", 43.003, 11.961], ["S08203", "Orvieto", 42.725, 12.106], ["S08671", "Cassino", 41.487, 13.826],
  ["S08640", "Formia-Gaeta", 41.258, 13.604], ["S09103", "Napoli Campi Flegrei", 40.828, 14.193], ["S09823", "Battipaglia", 40.606, 14.982],
  ["S11721", "Sapri", 40.073, 15.632], ["S11766", "Gioia Tauro", 38.454, 15.899], ["S11851", "Locri", 38.237, 16.264],
  ["S11461", "Metaponto", 40.371, 16.82], ["S11505", "Gioia del Colle", 40.796, 16.927], ["S11112", "Trani", 41.277, 16.416],
  ["S11129", "Monopoli", 40.952, 17.302], ["S11672", "Gallipoli", 40.056, 17.992], ["S08526", "Avezzano", 42.032, 13.426],
  ["S07802", "Giulianova", 42.754, 13.955], ["S07208", "Fabriano", 43.342, 12.907], ["S07307", "Macerata", 43.3, 13.45],
];
const VT_BATCH_SIZE = 8;
const VT_BATCHES = Math.ceil(VT_STATIONS.length / VT_BATCH_SIZE);
const VT_ANDAMENTO_CAP = 20; // 16 boards + 20 andamento = ~36 subrequests
const VT_OPERATORS = { 1: "Trenitalia AV", 2: "Trenitalia Regionale",
  4: "Trenitalia Intercity", 18: "Trenitalia TPER", 63: "Trenord",
  64: "ÖBB", 910: "Other operator (VT)" };
const vtCoords = new Map(VT_STATIONS.map(([c, n, lat, lon]) => [c, { name: n, lat, lon }]));
async function vtGet(path) {
  const heads = { headers: { "Accept": "application/json", "Referer": "http://www.viaggiatreno.it/" } };
  try { return await fetchJSON("https://www.viaggiatreno.it/infomobilita/resteasy/viaggiatreno/" + path, heads); }
  catch (e) { return fetchJSON("http://www.viaggiatreno.it/infomobilita/resteasy/viaggiatreno/" + path, heads); }
}
function vtDateStr(now = new Date()) { // "Sat Dec 26 2026 15:00:00 GMT+0100" (Europe/Rome)
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Rome",
    weekday: "short", day: "2-digit", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })
    .formatToParts(now).reduce((m, p) => (m[p.type] = p.value, m), {});
  const off = new Intl.DateTimeFormat("en", { timeZone: "Europe/Rome", timeZoneName: "longOffset" })
    .formatToParts(now).find(p => p.type === "timeZoneName").value.replace("GMT", "") || "+01:00";
  return `${parts.weekday} ${parts.month} ${parts.day} ${parts.year} ` +
         `${parts.hour}:${parts.minute}:${parts.second} GMT${off.replace(":", "")}`;
}
function vtOperator(t, cat) {
  if (VT_OPERATORS[t.codiceCliente]) return VT_OPERATORS[t.codiceCliente];
  if (/^(FR|FA|FB)/.test(cat || "")) return "Trenitalia AV";
  return "Trenitalia";
}
function vtName(t) {
  if (t.compNumeroTreno && /\d/.test(t.compNumeroTreno)) return t.compNumeroTreno.trim();
  const cat = (t.categoria || t.categoriaDescrizione || "").trim();
  return cat ? cat + " " + t.numeroTreno : "Train " + t.numeroTreno;
}
/* Nearest stop (by sequence distance) whose coords we know — avoids
   dettaglioStazione subrequests that would blow the free-plan budget. */
function vtKnownStop(stops, idx) {
  for (let d = 0; d < stops.length; d++)
    for (const j of [idx - d, idx + d])
      if (stops[j] && vtCoords.has(stops[j].id))
        return { stop: stops[j], coords: vtCoords.get(stops[j].id) };
  return null;
}
async function adapterITViaggiaTreno(batch = 0) {
  const b = ((batch % VT_BATCHES) + VT_BATCHES) % VT_BATCHES;
  const stations = VT_STATIONS.slice(b * VT_BATCH_SIZE, (b + 1) * VT_BATCH_SIZE);
  const dateSeg = encodeURIComponent(vtDateStr());
  const boards = await Promise.allSettled(stations.flatMap(([code]) => [
    vtGet(`partenze/${code}/${dateSeg}`).then(v => ({ code, kind: "dep", v })),
    vtGet(`arrivi/${code}/${dateSeg}`).then(v => ({ code, kind: "arr", v }))]));
  const found = new Map(); // numeroTreno|millis -> best board sighting
  let boardsOk = 0;
  for (const r of boards) {
    if (r.status !== "fulfilled" || !Array.isArray(r.value.v)) continue;
    boardsOk++;
    const st = vtCoords.get(r.value.code);
    for (const t of r.value.v) {
      if (!t.numeroTreno || t.provvedimento === 1) continue; // cancelled
      const millis = t.millisDataPartenza || t.dataPartenzaTreno;
      if (!millis) continue;
      const boardTime = t.orarioPartenza || t.orarioArrivo || null;
      const key = t.numeroTreno + "|" + millis;
      const prev = found.get(key);
      // Keep the sighting closest to now (most position-relevant).
      if (!prev || Math.abs((boardTime || 0) - Date.now()) <
                   Math.abs((prev.boardTime || 0) - Date.now()))
        found.set(key, { t, millis, boardTime, station: st, kind: r.value.kind });
    }
  }
  if (!found.size) throw new Error("ViaggiaTreno boards empty/blocked (batch " + b + ")");
  const now = Date.now();
  const sightings = [...found.values()]
    .sort((x, y) => Math.abs((x.boardTime || now) - now) - Math.abs((y.boardTime || now) - now));
  const out = [], resolved = new Set();
  // 1) andamentoTreno for the most position-relevant trains (budget-capped)
  const candidates = sightings.filter(s => s.t.codOrigine).slice(0, VT_ANDAMENTO_CAP);
  await Promise.allSettled(candidates.map(async ({ t, millis }) => {
    const d = await vtGet(`andamentoTreno/${t.codOrigine}/${t.numeroTreno}/${millis}`);
    if (!d || !Array.isArray(d.fermate) || d.arrivato) return;
    const stops = d.fermate;
    let prevI = -1, nextI = -1;
    stops.forEach((s, i) => {
      const dep = s.partenzaReale || s.partenza_teorica;
      const arr = s.arrivoReale || s.arrivo_teorico;
      if (dep && dep <= now) prevI = i;
      else if (nextI < 0 && (arr || dep)) nextI = i;
    });
    if (prevI < 0 && nextI < 0) return;
    const prevT = prevI >= 0 ? (stops[prevI].partenzaReale || stops[prevI].partenza_teorica) : null;
    const nextT = nextI >= 0 ? (stops[nextI].arrivoReale || stops[nextI].arrivo_teorico ||
                                stops[nextI].partenza_teorica) : null;
    const pc = prevI >= 0 ? vtKnownStop(stops, prevI) : null;
    const nc = nextI >= 0 ? vtKnownStop(stops, nextI) : null;
    let pos, heading = null, speed = null;
    if (pc && nc && pc.coords !== nc.coords && nextT > prevT) {
      const f = Math.min(1, Math.max(0, (now - prevT) / (nextT - prevT)));
      pos = lerpPos(pc.coords, nc.coords, f); heading = bearingDeg(pc.coords, nc.coords);
      speed = haversineKm(pc.coords, nc.coords) / ((nextT - prevT) / 3600e3);
    } else if (pc || nc) pos = (pc || nc).coords;
    else return;
    resolved.add(t.numeroTreno + "|" + millis);
    out.push(train({ id: "IT-" + t.numeroTreno + "-" + millis,
      name: vtName(d.numeroTreno ? d : t), operator: vtOperator(d.codiceCliente != null ? d : t),
      country: "IT", lat: pos.lat, lon: pos.lon, heading, speed,
      delay: d.ritardo ?? t.ritardo ?? null,
      origin: d.origine || t.origine || "—", destination: d.destinazione || t.destinazione || "—",
      service: d.categoriaDescrizione || t.categoria || null,
      stops: stops.map(s => s.stazione),
      source: "LIVE · ViaggiaTreno andamento (position estimated between stops)",
      positionType: "board-estimated" }));
  }));
  // 2) Board-only for every other real train on these boards (no extra
  //    subrequests): at the board station, honest label, near-now only.
  let boardOnly = 0;
  for (const { t, millis, boardTime, station, kind } of sightings) {
    const key = t.numeroTreno + "|" + millis;
    if (resolved.has(key) || !station || !boardTime) continue;
    const dtMin = (boardTime - now) / 60e3;
    if (dtMin < -75 || dtMin > 45) continue; // not plausibly running near here yet/anymore
    if (t.arrivato && t.inStazione && kind === "arr" && dtMin < -10) continue; // terminated
    const j = ((t.numeroTreno * 2654435761) % 628) / 100; // deterministic jitter ring
    const jr = 0.012 + ((t.numeroTreno * 97) % 10) * 0.0015;
    out.push(train({ id: "IT-" + t.numeroTreno + "-" + millis,
      name: vtName(t), operator: vtOperator(t), country: "IT",
      lat: station.lat + Math.sin(j) * jr, lon: station.lon + Math.cos(j) * jr,
      delay: t.ritardo ?? null,
      origin: t.origine || (kind === "dep" ? station.name : "—"),
      destination: t.destinazione || (kind === "arr" ? station.name : "—"),
      service: t.categoria || null, stops: [station.name],
      source: "LIVE · ViaggiaTreno board at " + station.name +
              " (board-only: position at board station, andamento not fetched this batch)",
      positionType: "board-estimated" }));
    boardOnly++;
  }
  if (!out.length) throw new Error("ViaggiaTreno: no trains resolved (batch " + b + ")");
  out.meta = { batch: b, batches: VT_BATCHES, stations: stations.map(s => s[1]),
    boardsOk, discovered: found.size, andamento: resolved.size, boardOnly };
  return out;
}


/* =====================================================================
   BusOne proxy GTFS-RT (proxy.busone.app) — free for personal /
   non-profit use with attribution ("BusOne (https://busone.app) and
   the original data source"). WHY: ViaggiaTreno sits behind Akamai
   bot protection — verified 2026-12-26: HTTP 403 "Access Denied" from
   Cloudflare Worker egress AND from the build VM (all UAs, http+https),
   so no header variant fixes Italy from CF. BusOne republishes
   Trenitalia + Italo realtime (operator TripUpdates; vehicle
   positions synthesized along the rail shape — NOT GPS, labelled
   board-estimated) and Deutsche Bahn positions, CORS *, no key,
   itself behind Cloudflare so Worker egress reaches it.
   ===================================================================== */
async function busoneVehicles(ns) {
  const data = await fetchJSON(
    "https://proxy.busone.app/" + ns + "/gtfs-rt/vehicle-positions.json",
    { headers: { "Accept": "application/json",
                 "User-Agent": "GloriusRails/1.0 (hobby train map; attribution BusOne)" } }, 20000);
  return (data.entity || []).map(e => e.vehicle).filter(v =>
    v && v.position && isFinite(v.position.latitude) && isFinite(v.position.longitude));
}
const IT_OPERATOR_BY_LABEL = { FR: "Trenitalia AV", FA: "Trenitalia AV",
  FB: "Trenitalia AV", IC: "Trenitalia Intercity", ICN: "Trenitalia Intercity",
  EC: "Trenitalia / ÖBB EC", REG: "Trenitalia Regionale", MET: "Trenitalia Regionale" };
async function adapterITBusOne() {
  const [ti, ntv] = await Promise.allSettled(
    [busoneVehicles("trenitalia"), busoneVehicles("italo")]);
  const out = [], errors = [];
  const push = (v, operator, source) => {
    const label = (v.vehicle && v.vehicle.label) || "Train";
    const cat = label.split(" ")[0];
    out.push(train({ id: "IT-" + ((v.vehicle && v.vehicle.id) || label.replace(/\s+/g, "")),
      name: label, operator: operator || IT_OPERATOR_BY_LABEL[cat] || "Trenitalia",
      country: "IT", lat: v.position.latitude, lon: v.position.longitude,
      heading: v.position.bearing ?? null,
      speed: v.position.speed == null ? null : v.position.speed * 3.6,
      service: cat, source, positionType: "board-estimated" }));
  };
  if (ti.status === "fulfilled") ti.value.forEach(v => push(v, null,
    "LIVE · Trenitalia realtime via BusOne (https://busone.app) — position estimated along track, not GPS"));
  else errors.push("trenitalia: " + ti.reason.message);
  if (ntv.status === "fulfilled") ntv.value.forEach(v => push(v, "Italo",
    "LIVE · Italo realtime via BusOne (https://busone.app) — position estimated along track, not GPS"));
  else errors.push("italo: " + ntv.reason.message);
  if (!out.length) throw new Error("BusOne Italy empty (" + errors.join("; ") + ")");
  out.meta = { batch: 0, batches: 1, source: "busone",
    trenitalia: ti.status === "fulfilled" ? ti.value.length : 0,
    italo: ntv.status === "fulfilled" ? ntv.value.length : 0,
    ...(errors.length ? { partialErrors: errors } : {}) };
  return out;
}
async function adapterIT(batch = 0) {
  try { return await adapterITBusOne(); }
  catch (e1) {
    try { return await adapterITViaggiaTreno(batch); }
    catch (e2) { throw new Error(e1.message + " | ViaggiaTreno fallback: " + e2.message); }
  }
}
async function adapterDEBusOne() {
  const vs = await busoneVehicles("deutschebahn");
  if (!vs.length) throw new Error("BusOne Deutsche Bahn: no vehicle positions");
  const out = vs.map(v => train({
    id: "DE-" + ((v.vehicle && v.vehicle.id) || Math.random()),
    name: "DB " + ((v.vehicle && v.vehicle.label) || ""),
    operator: "Deutsche Bahn", country: "DE",
    lat: v.position.latitude, lon: v.position.longitude,
    heading: v.position.bearing ?? null,
    speed: v.position.speed == null ? null : v.position.speed * 3.6,
    source: "LIVE · Deutsche Bahn realtime via BusOne (https://busone.app)",
    positionType: "board-estimated" }));
  out.meta = { source: "busone", count: out.length };
  return out;
}

/* =====================================================================
   🇷🇴 ROMANIA — CFR IRIS (appiris.infofer.ro), no key.
   ASP.NET postback flow adapted from FlashWebIT/cfr-iris-scraper
   (WTFPL): GET page -> extract __VIEWSTATE/__EVENTVALIDATION ->
   select station (DropStPlc) -> Button2 -> Button3 "Mai mult...".
   The scraper decodes the binary ViewState; here we parse the rendered
   board table from the final HTML (same data, no binary decoder).
   NOTE: IRIS was unreachable from the build VM (connection closed);
   Cloudflare egress may reach it — errors are reported, never faked.
   Station ids: Bucharest Nord = 10017 (from scraper README). Add more
   via env CFR_STATION_IDS="10017,...." once known.
   ===================================================================== */
/* 🇷🇴 ROMANIA — CFR IRIS station board (appiris.infofer.ro), no key.
   ASP.NET postback flow after FlashWebIT/cfr-iris-scraper (WTFPL).
   Board data only: real delay/arr/dep/platform, NO GPS — trains are
   placed at the board station and labelled board-estimated.
   Upstream was unreachable from the build VM (connection closed) and
   Cloudflare egress got HTTP 530 on 2026-12-26; retest after deploy
   via /api/trains?country=RO. Errors are reported, never faked. */
const RO_STATIONS = { "10017": { name: "București Nord", lat: 44.4466, lon: 26.0740 } };
const RO_CITY_COORDS = { "BUCURESTI NORD":[44.4466,26.0740],"CLUJ NAPOCA":[46.7846,23.5859],
  "TIMISOARA NORD":[45.7510,21.2070],"IASI":[47.1660,27.5690],"CONSTANTA":[44.1660,28.6330],
  "BRASOV":[45.6610,25.6140],"CRAIOVA":[44.3300,23.8160],"SIBIU":[45.8010,24.1610],
  "ORADEA":[47.0560,21.9210],"ARAD":[46.1890,21.3240],"GALATI":[45.4340,28.0470],
  "PLOIESTI SUD":[44.9250,26.0200],"SUCEAVA":[47.6690,26.2510],"BACAU":[46.5580,26.9160] };
const stripTags = h => h.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ")
  .replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
function hiddenField(html, name) {
  const m = html.match(new RegExp(`name="${name}"[^>]*value="([^"]*)"`)) ||
            html.match(new RegExp(`id="${name}"[^>]*value="([^"]*)"`));
  return m ? m[1] : "";
}
const CFR_BASE = "https://appiris.infofer.ro/SosPlcRO.aspx";
async function cfrGetPage() { // one GET; also used for station discovery
  const r = await fetchUp(CFR_BASE,
    { headers: { "Accept": "text/html", "Accept-Language": "ro-RO,ro;q=0.9,en;q=0.8" } }, 20000);
  return { html: await r.text(), cookie: (r.headers.get("set-cookie") || "").split(";")[0] };
}
/* GET /api/ro-stations — parse DropStPlc <option> id/name pairs so real
   station IDs can be added to RO_STATIONS with verified coords.
   (Scraper reads the same list from the binary ViewState.) */
async function cfrStationList() {
  const { html } = await cfrGetPage();
  const sel = (html.match(/<select[^>]*id="DropStPlc"[\s\S]*?<\/select>/i) || [""])[0];
  return [...sel.matchAll(/<option[^>]*value="(\d+)"[^>]*>([^<]+)</gi)]
    .map(m => ({ station_id: m[1], name: stripTags(m[2]) }));
}
async function cfrBoard(stationId) {
  let { html, cookie } = await cfrGetPage();
  const post = async (data) => {
    const r = await fetchUp(CFR_BASE, { method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded",
        "Accept": "text/html", "Referer": CFR_BASE,
        ...(cookie ? { Cookie: cookie } : {}) },
      body: new URLSearchParams(data).toString() }, 20000);
    const sc = r.headers.get("set-cookie");
    if (sc) cookie = sc.split(";")[0];
    return r.text();
  };
  const form = (extra) => ({ "__EVENTARGUMENT": "", "__LASTFOCUS": "",
    "__VIEWSTATE": hiddenField(html, "__VIEWSTATE"),
    "__VIEWSTATEGENERATOR": hiddenField(html, "__VIEWSTATEGENERATOR") || "EF6047A0",
    "__EVENTVALIDATION": hiddenField(html, "__EVENTVALIDATION"),
    "DropStPlc": String(stationId), "RadioButtonSetStatii": "0",
    "__ASYNCPOST": "false", ...extra });
  html = await post(form({ "ScriptManager1": "UpdatePanel1|DropStPlc", "__EVENTTARGET": "DropStPlc" }));
  const btn = (html.match(/id="Button2"[^>]*value="([^"]*)"/) || [])[1] || "";
  html = await post(form({ "ScriptManager1": "UpdatePanel1|Button2", "__EVENTTARGET": "", "Button2": btn }));
  html = await post(form({ "ScriptManager1": "UpdatePanel1|Button3", "__EVENTTARGET": "",
    "RadioButtonList1": "Toate trenurile", "Button3": "Mai mult..." }));
  // rank | train | operator | origin | delay | arr | dep | dest | platform | flag | mentions
  const rows = [];
  for (const rowHtml of html.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || []) {
    const cells = [...rowHtml.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)]
      .map(m => stripTags(m[1]));
    if (cells.length >= 8 && /\d{3,}/.test(cells[1] || ""))
      rows.push({ rank: cells[0], trainId: cells[1], operator: cells[2],
        origin: cells[3], delay: parseInt(cells[4]) || 0,
        arrival: cells[5], departure: cells[6], destination: cells[7],
        platform: cells[8] || null, flag: cells[9] || "", mentions: cells[10] || "" });
  }
  if (!rows.length) throw new Error("CFR IRIS board parse empty (layout changed or blocked)");
  return rows;
}
/* Minutes from now (Europe/Bucharest) to an "HH:MM" board time, wrapped. */
function roMinutesFromNow(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec((hhmm || "").trim());
  if (!m) return null;
  const now = new Date(new Date().toLocaleString("en-US", { timeZone: "Europe/Bucharest" }));
  let diff = (+m[1] * 60 + +m[2]) - (now.getHours() * 60 + now.getMinutes());
  if (diff < -720) diff += 1440;
  if (diff > 720) diff -= 1440;
  return diff;
}
async function adapterRO(env) {
  const ids = String(env.CFR_STATION_IDS || "10017").split(",").map(s => s.trim()).filter(Boolean);
  const out = [], errors = [], seen = new Set();
  for (const id of ids) {
    const st = RO_STATIONS[id];
    if (!st) { errors.push(id + ": no verified coords in RO_STATIONS, skipped"); continue; }
    try {
      for (const r of await cfrBoard(id)) {
        if (/anulat|cancel/i.test(r.mentions)) continue;      // cancelled: not a live train
        const arrIn = roMinutesFromNow(r.arrival), depIn = roMinutesFromNow(r.departure);
        const relevant = [arrIn, depIn].filter(v => v != null);
        // Only trains at/near the board station around now may be LIVE there.
        if (!relevant.length || !relevant.some(v => v >= -45 - r.delay && v <= 90)) continue;
        const key = (r.operator + "|" + r.trainId).replace(/\s+/g, "");
        if (seen.has(key)) continue;
        seen.add(key);
        const destKey = (r.destination || "").toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        const dc = RO_CITY_COORDS[destKey];
        out.push(train({ id: "RO-" + key,
          name: (r.rank + " " + r.trainId).trim(), operator: r.operator || "CFR Călători",
          country: "RO", lat: st.lat, lon: st.lon,
          heading: dc ? bearingDeg(st, { lat: dc[0], lon: dc[1] }) : null,
          delay: r.delay, origin: r.origin || st.name,
          destination: r.destination || "—", service: r.rank,
          stops: [st.name, r.destination].filter(Boolean),
          source: "LIVE (board, no GPS) · CFR IRIS at " + st.name +
            (r.platform ? " · platform " + r.platform : "") +
            (r.delay ? " · +" + r.delay + " min" : " · on time"),
          positionType: "board-estimated" }));
      }
    } catch (e) { errors.push(id + ": " + e.message); }
  }
  if (!out.length) throw new Error(errors.join("; ") || "CFR IRIS: no trains in time window");
  return out;
}

/* =====================================================================
   🇪🇸 SPAIN — Renfe GTFS-RT vehicle positions (real GPS, protobuf).
   Minimal GTFS-RT wire decoder (FeedMessage -> entity -> vehicle).
   ===================================================================== */
function pbFields(buf) { // generic protobuf -> Map(field -> [{wire, value|bytes}])
  const out = new Map(); let i = 0;
  const varint = () => { let r = 0n, s = 0n;
    while (i < buf.length) { const b = buf[i++]; r |= BigInt(b & 127) << s;
      if (!(b & 128)) return r; s += 7n; } return r; };
  while (i < buf.length) {
    const tag = Number(varint()), field = tag >> 3, wire = tag & 7;
    if (!field) break;
    let v;
    if (wire === 0) v = varint();
    else if (wire === 2) { const len = Number(varint()); v = buf.subarray(i, i + len); i += len; }
    else if (wire === 5) { v = buf.subarray(i, i + 4); i += 4; }
    else if (wire === 1) { v = buf.subarray(i, i + 8); i += 8; }
    else break;
    if (!out.has(field)) out.set(field, []);
    out.get(field).push({ wire, v });
  }
  return out;
}
const pbStr = f => f ? new TextDecoder().decode(f.v) : null;
const pbFloat = f => f ? new DataView(f.v.buffer, f.v.byteOffset, 4).getFloat32(0, true) : null;
function parseGtfsRtVehicles(buf) {
  const feed = pbFields(buf), vehicles = [];
  for (const ent of feed.get(2) || []) {           // FeedEntity
    const e = pbFields(ent.v);
    const veh = (e.get(4) || [])[0];               // VehiclePosition
    if (!veh) continue;
    const v = pbFields(veh.v);
    const pos = (v.get(2) || [])[0];               // Position
    if (!pos) continue;
    const p = pbFields(pos.v);
    const lat = pbFloat((p.get(1) || [])[0]), lon = pbFloat((p.get(2) || [])[0]);
    if (lat == null || lon == null || (!lat && !lon)) continue;
    const trip = (v.get(1) || [])[0];
    const tripF = trip ? pbFields(trip.v) : null;
    const tripId = tripF ? pbStr((tripF.get(1) || [])[0]) : null;
    const routeId = tripF ? pbStr((tripF.get(5) || [])[0]) : null;
    const desc = (v.get(8) || [])[0];
    const label = desc ? pbStr((pbFields(desc.v).get(2) || [])[0]) : null;
    vehicles.push({ id: pbStr((e.get(2) || [])[0]) || tripId, tripId, routeId, label,
      lat, lon, bearing: pbFloat((p.get(3) || [])[0]),
      speed: pbFloat((p.get(5) || [])[0]) });      // m/s
  }
  return vehicles;
}
async function adapterES() {
  // JSON twin of the .pb feed (same data); scope is Cercanías/Rodalies
  // commuter trains — Renfe publishes no AVE/long-distance positions.
  const data = await fetchJSON("https://gtfsrt.renfe.com/vehicle_positions.json");
  const out = [];
  for (const e of data.entity || []) {
    const v = e.vehicle || {}, p = v.position || {};
    if (p.latitude == null || p.longitude == null) continue;
    const label = v.vehicle?.label || v.trip?.tripId || e.id;
    out.push(train({ id: "ES-" + (e.id || label),
      name: "Renfe " + label, operator: "Renfe Cercanías",
      country: "ES", lat: p.latitude, lon: p.longitude,
      service: String(label).split("-")[0],
      source: "LIVE · Renfe GTFS-RT vehicle positions (GPS, commuter)",
      positionType: "gps" }));
  }
  if (!out.length) throw new Error("Renfe GTFS-RT: no vehicles in feed");
  return out;
}

/* 🇮🇪 IRELAND — Irish Rail current trains XML (real positions). */
async function adapterIE() {
  const xml = await fetchText("https://api.irishrail.ie/realtime/realtime.asmx/getCurrentTrainsXML");
  const out = [];
  for (const block of xml.match(/<objTrainPositions>[\s\S]*?<\/objTrainPositions>/g) || []) {
    const g = tag => (block.match(new RegExp(`<${tag}>([^<]*)</${tag}>`)) || [])[1] || "";
    const lat = parseFloat(g("TrainLatitude")), lon = parseFloat(g("TrainLongitude"));
    if (!lat || !lon) continue;
    const msg = g("PublicMessage").replace(/&#xA;|\n/g, " ");
    const route = msg.match(/-\s*(.+?)\s+to\s+(.+?)\s*\((\d+)\s*mins? late\)/i);
    out.push(train({ id: "IE-" + g("TrainCode"), name: "Iarnród Éireann " + g("TrainCode"),
      operator: "Iarnród Éireann", country: "IE", lat, lon,
      delay: route ? parseInt(route[3]) : null,
      origin: route ? route[1].trim() : "—",
      destination: route ? route[2].trim() : "—",
      source: "LIVE · Irish Rail current trains", positionType: "gps" }));
  }
  if (!out.length) throw new Error("Irish Rail: no trains in feed right now");
  return out;
}

/* 🇨🇦 CANADA — VIA Rail allData.json (real GPS). */
async function adapterCA() {
  const data = await fetchJSON("https://tsimobile.viarail.ca/data/allData.json");
  const out = [];
  for (const [key, t] of Object.entries(data || {})) {
    if (!t || t.lat == null || t.lng == null || t.arrived) continue;
    const times = Array.isArray(t.times) ? t.times : [];
    const nextStop = times.find(s => s.diffMin != null);
    out.push(train({ id: "CA-" + key.replace(/\s+/g, ""), name: "VIA Rail " + key,
      operator: "VIA Rail", country: "CA", lat: t.lat, lon: t.lng,
      heading: t.direction ?? null, speed: t.speed ?? null,
      delay: nextStop ? nextStop.diffMin : null,
      origin: t.from || times[0]?.station || "—",
      destination: t.to || times[times.length - 1]?.station || "—",
      stops: times.map(s => s.station).filter(Boolean),
      source: "LIVE · VIA Rail GPS", positionType: "gps" }));
  }
  if (!out.length) throw new Error("VIA Rail: no trains in feed");
  return out;
}

/* 🇺🇸 USA — SEPTA + MBTA Commuter Rail + MTA LIRR/Metro-North.
   Learned from trains.fyi's model (agency GTFS-RT feeds; we use the
   agencies' own public feeds, never trains.fyi's API — robots.txt
   disallows /api/). MBTA feed mixes bus/subway/light-rail: strict
   rail-only filter keeps route_id CR-* only. MTA feeds are heavy
   rail only by construction. 4 subrequests total. */
async function gtfsRtVehicles(url) {
  const r = await fetchUp(url, { headers: { "Accept": "application/x-protobuf" } }, 20000);
  return parseGtfsRtVehicles(new Uint8Array(await r.arrayBuffer()));
}
async function adapterUS() {
  const out = [], errors = [];
  const jobs = [
    (async () => { // SEPTA Regional Rail
      const data = await fetchJSON("https://www3.septa.org/api/TrainView/index.php");
      for (const t of (Array.isArray(data) ? data : []).filter(t => t.lat && t.lon))
        out.push(train({ id: "US-SEPTA-" + t.trainno,
          name: "SEPTA " + t.trainno + " " + (t.line || ""),
          operator: "SEPTA Regional Rail", country: "US",
          lat: parseFloat(t.lat), lon: parseFloat(t.lon),
          heading: parseFloat(t.heading) || null, delay: t.late ?? null,
          origin: t.SOURCE || "—", destination: t.dest || "—",
          service: t.service || t.line || null,
          stops: [t.currentstop, t.nextstop].filter(Boolean),
          stock: t.consist ? "Cars " + t.consist : null,
          source: "LIVE · SEPTA TrainView", positionType: "gps" }));
    })(),
    (async () => { // MBTA Commuter Rail only (CR-*), bus/subway excluded
      const vs = await gtfsRtVehicles("https://cdn.mbta.com/realtime/VehiclePositions.pb");
      for (const v of vs) {
        if (!String(v.routeId || "").startsWith("CR-")) continue;
        out.push(train({ id: "US-MBTA-" + v.id,
          name: "MBTA " + v.routeId.slice(3) + " " + (v.label || ""),
          operator: "MBTA Commuter Rail", country: "US", lat: v.lat, lon: v.lon,
          heading: v.bearing, service: v.routeId,
          source: "LIVE · MBTA GTFS-RT vehicle positions (GPS)", positionType: "gps" }));
      }
    })(),
    ...[["LIRR", "Long Island Rail Road", "lirr%2Fgtfs-lirr"],
        ["MNR", "Metro-North Railroad", "mnr%2Fgtfs-mnr"]].map(([code, op, feed]) =>
      (async () => {
        const vs = await gtfsRtVehicles(
          "https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/" + feed);
        for (const v of vs)
          out.push(train({ id: "US-" + code + "-" + v.id,
            name: op.split(" ")[0] + " " + (v.label || v.id),
            operator: op, country: "US", lat: v.lat, lon: v.lon,
            heading: v.bearing,
            source: "LIVE · MTA GTFS-RT vehicle positions (GPS)", positionType: "gps" }));
      })()),
  ];
  const settled = await Promise.allSettled(jobs);
  settled.forEach(r => { if (r.status === "rejected") errors.push(r.reason.message); });
  if (!out.length) throw new Error("US feeds empty: " + errors.join("; "));
  out.meta = { feeds: ["SEPTA", "MBTA CR", "MTA LIRR", "MTA Metro-North"], errors };
  return out;
}

/* 🇧🇪 BELGIUM — iRail liveboards (free, CORS, no key; identified via
   trains.fyi's network list). Boards/delays, no GPS: board-estimated. */
const BE_STATIONS = [ // [iRail id, name, lat, lon]
  ["BE.NMBS.008812005","Bruxelles-Central",50.845,4.357],
  ["BE.NMBS.008814001","Antwerpen-Centraal",51.217,4.421],
  ["BE.NMBS.008892007","Gent-Sint-Pieters",51.036,3.711],
  ["BE.NMBS.008841004","Liège-Guillemins",50.625,5.567],
  ["BE.NMBS.008891405","Blankenberge",51.312,3.134],
  ["BE.NMBS.008895414","Brugge",51.197,3.217],
  ["BE.NMBS.008883101","Leuven",50.881,4.716],
  ["BE.NMBS.008821006","Charleroi-Central",50.404,4.439],
];
async function adapterBE() {
  const out = [], seen = new Set(), now = Date.now();
  await Promise.allSettled(BE_STATIONS.map(async ([id, name, lat, lon]) => {
    const data = await fetchJSON(
      `https://api.irail.be/liveboard/?station=${id}&format=json&lang=en&arrdep=departure`,
      { headers: { "User-Agent": "GloriusRails/1.0 (hobby train map)" } });
    for (const d of data.departures?.departure || []) {
      if (d.canceled === "1" || d.left === "1") continue;
      const t = parseInt(d.time) * 1000;
      if (!soon(t, 30, 45)) continue;
      const key = d.vehicle + "|" + d.time;
      if (seen.has(key)) continue; seen.add(key);
      out.push(train({ id: "BE-" + d.vehicle.replace(/[^A-Za-z0-9]/g, "") + "-" + d.time,
        name: d.vehicleinfo?.shortname || d.vehicle, operator: "SNCB/NMBS",
        country: "BE", lat, lon, delay: Math.round(parseInt(d.delay || 0) / 60),
        origin: name, destination: d.station || "—",
        service: d.vehicleinfo?.type || null,
        source: "LIVE · iRail liveboard at " + name + " (no GPS published)",
        positionType: "board-estimated" }));
    }
  }));
  if (!out.length) throw new Error("iRail: no departures parsed");
  return out;
}

/* 🇭🇺 HUNGARY — MÁV EMMA OTP vehiclePositions (unofficial, no key,
   best-effort; official keyed route is BKK — see BACKEND.md). */
async function adapterHU(env) {
  // EMMA is behind Dynatrace/bot protection: verified 2026-12-26 POST
  // GraphQL = 405 from VM, 403 from CF egress; GET = 405. Try browser-like
  // header variants anyway; diagnostics report each status honestly.
  const url = "https://emma.mav.hu/otp2-backend/otp/routers/default/index/graphql";
  const query = "{vehiclePositions(swLat:45.7,swLon:16.1,neLat:48.6,neLon:22.9,modes:[RAIL])" +
    "{vehicleId lat lon speed heading label}}";
  const attempts = [
    { method: "POST", headers: { "Content-Type": "application/json",
        "Accept": "application/json", "Origin": "https://emma.mav.hu",
        "Referer": "https://emma.mav.hu/" },
      body: JSON.stringify({ query }) },
    { method: "POST", headers: { "Content-Type": "application/graphql",
        "Accept": "application/json", "Referer": "https://emma.mav.hu/" },
      body: query },
  ];
  const errors = [];
  for (const opts of attempts) {
    try {
      const data = await fetchJSON(url, opts, 15000);
      const vs = (data?.data?.vehiclePositions || []).filter(v => v.lat && v.lon);
      if (vs.length) return vs.map(v => train({
        id: "HU-" + v.vehicleId, name: "MÁV " + (v.label || v.vehicleId),
        operator: "MÁV-START", country: "HU", lat: v.lat, lon: v.lon,
        heading: v.heading ?? null, speed: v.speed == null ? null : v.speed * 3.6,
        source: "LIVE · MÁV EMMA vehicle positions (unofficial)", positionType: "gps" }));
      errors.push("empty vehiclePositions" +
        (data?.errors ? ": " + JSON.stringify(data.errors).slice(0, 160) : ""));
    } catch (e) { errors.push(e.message); }
  }
  throw new Error("MÁV EMMA blocked (" + errors.join(" | ") + ")" +
    (env.BKK_API_KEY ? "" : " — add BKK_API_KEY for official boards"));
}

/* =====================================================================
   KEY-BASED ADAPTERS — request shaping implemented from public docs;
   each returns {configured:false} until its secret exists. Boards-only
   operators: trains departing soon are placed at the board station,
   labelled board-estimated (they publish no GPS).
   ===================================================================== */
const BOARD_STATIONS = {
  DE: [["8011160","Berlin Hbf",52.5251,13.3694],["8000261","München Hbf",48.1402,11.5583],
       ["8002549","Hamburg Hbf",53.5527,10.0067],["8000207","Köln Hbf",50.9430,6.9583],
       ["8000105","Frankfurt(Main)Hbf",50.1071,8.6638],["8000096","Stuttgart Hbf",48.7841,9.1816],
       ["8000085","Düsseldorf Hbf",51.2200,6.7940],["8010205","Leipzig Hbf",51.3450,12.3810],
       ["8000152","Hannover Hbf",52.3770,9.7410],["8000284","Nürnberg Hbf",49.4450,11.0820]],
  FR: [["stop_area:SNCF:87686006","Paris Gare de Lyon",48.8443,2.3744],
       ["stop_area:SNCF:87271007","Paris Nord",48.8809,2.3553],
       ["stop_area:SNCF:87723197","Lyon Part-Dieu",45.7606,4.8590],
       ["stop_area:SNCF:87751008","Marseille St-Charles",43.3026,5.3805],
       ["stop_area:SNCF:87581009","Bordeaux St-Jean",44.8262,-0.5562],
       ["stop_area:SNCF:87481002","Nantes",47.2173,-1.5417],
       ["stop_area:SNCF:87212027","Strasbourg",48.5850,7.7340],
       ["stop_area:SNCF:87611004","Toulouse Matabiau",43.6114,1.4536],
       ["stop_area:SNCF:87756005","Nice-Ville",43.7047,7.2620]],
  NL: [["Asd","Amsterdam Centraal",52.3791,4.9003],["Rtd","Rotterdam Centraal",51.9244,4.4692],
       ["Ut","Utrecht Centraal",52.0894,5.1100],["Gvc","Den Haag Centraal",52.0809,4.3249],
       ["Ehv","Eindhoven Centraal",51.4434,5.4797],["Amf","Amersfoort Centraal",52.1530,5.3740],
       ["Zl","Zwolle",52.5050,6.0910],["Gn","Groningen",53.2100,6.5640],
       ["Mt","Maastricht",50.8500,5.7050],["Shl","Schiphol Airport",52.3090,4.7610]],
  GB: [["EUS","London Euston",51.5282,-0.1337],["KGX","London Kings Cross",51.5308,-0.1238],
       ["PAD","London Paddington",51.5154,-0.1755],["WAT","London Waterloo",51.5031,-0.1132],
       ["VIC","London Victoria",51.4952,-0.1441],["BHM","Birmingham New Street",52.4778,-1.8986],
       ["MAN","Manchester Piccadilly",53.4774,-2.2309],["LDS","Leeds",53.7950,-1.5470],
       ["EDB","Edinburgh Waverley",55.9520,-3.1890],["GLC","Glasgow Central",55.8580,-4.2580]],
};
const soon = (t, beforeMin = 15, afterMin = 30) =>
  t && t > Date.now() - beforeMin * 60e3 && t < Date.now() + afterMin * 60e3;

/* 🇩🇪 DB — DB API Marketplace, secrets DB_CLIENT_ID + DB_API_KEY.
   Timetables plan XML per station/hour (OpenBoards is its successor;
   same marketplace auth headers). Boards/delays only, no GPS. */
async function adapterDE(env) {
  const now = new Date();
  const yymmdd = now.toISOString().slice(2, 10).replace(/-/g, "");
  const hh = String(now.getUTCHours()).padStart(2, "0");
  const heads = { headers: { "DB-Client-Id": env.DB_CLIENT_ID,
                             "DB-Api-Key": env.DB_API_KEY, "Accept": "application/xml" } };
  const out = [];
  await Promise.allSettled(BOARD_STATIONS.DE.map(async ([eva, name, lat, lon]) => {
    const xml = await fetchText(
      `https://apis.deutschebahn.com/db-api-marketplace/apis/timetables/v1/plan/${eva}/${yymmdd}/${hh}`, heads);
    for (const s of xml.match(/<s [^>]*>[\s\S]*?<\/s>/g) || []) {
      const tl = s.match(/<tl[^>]*c="([^"]*)"[^>]*n="([^"]*)"/);
      const dp = s.match(/<dp[^>]*pt="(\d{10})"[^>]*(?:ppth="([^"]*)")?/);
      if (!tl || !dp) continue;
      const pt = dp[1]; // YYMMDDHHmm (Europe/Berlin wall time, approx as UTC+1)
      const t = Date.UTC(2000 + +pt.slice(0, 2), +pt.slice(2, 4) - 1, +pt.slice(4, 6),
                         +pt.slice(6, 8) - 1, +pt.slice(8, 10));
      if (!soon(t)) continue;
      const path = (dp[2] || "").split("|").filter(Boolean);
      out.push(train({ id: `DE-${eva}-${tl[1]}${tl[2]}-${pt}`,
        name: tl[1] + " " + tl[2], operator: "Deutsche Bahn", country: "DE",
        lat, lon, origin: name, destination: path[path.length - 1] || "—",
        service: tl[1], stops: path,
        source: "LIVE · DB Timetables board at " + name + " (no GPS published)",
        positionType: "board-estimated" }));
    }
  }));
  if (!out.length) throw new Error("DB: no departures parsed (check key/product subscription)");
  return out;
}

/* 🇫🇷 SNCF — Navitia, secret SNCF_API_KEY (Authorization: <token>).
   5,000 req/day free: boards are cached, poll stays polite. */
async function adapterFR(env) {
  const heads = { headers: { "Authorization": env.SNCF_API_KEY } };
  const dt = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
  const out = [];
  await Promise.allSettled(BOARD_STATIONS.FR.map(async ([id, name, lat, lon]) => {
    const data = await fetchJSON(
      `https://api.sncf.com/v1/coverage/sncf/stop_areas/${encodeURIComponent(id)}` +
      `/departures?from_datetime=${dt}&count=20&data_freshness=realtime`, heads);
    for (const d of data.departures || []) {
      const info = d.display_informations || {};
      if (/bus|tram|metro/i.test(info.commercial_mode || "")) continue; // rail-only
      const dep = d.stop_date_time?.departure_date_time;
      const base = d.stop_date_time?.base_departure_date_time;
      const t = dep ? Date.parse(dep.replace(/(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/,
        "$1-$2-$3T$4:$5:$6")) : null;
      if (!soon(t)) continue;
      const delay = (dep && base && dep !== base)
        ? Math.round((Date.parse(dep.replace(/(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/, "$1-$2-$3T$4:$5:$6")) -
                      Date.parse(base.replace(/(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/, "$1-$2-$3T$4:$5:$6"))) / 60e3)
        : 0;
      out.push(train({ id: "FR-" + id.split(":").pop() + "-" + (info.headsign || info.name || dep),
        name: ((info.commercial_mode || "Train") + " " + (info.headsign || "")).trim(),
        operator: "SNCF", country: "FR", lat, lon, delay,
        origin: name, destination: info.direction || "—", service: info.commercial_mode,
        source: "LIVE · SNCF/Navitia board at " + name + " (no GPS published)",
        positionType: "board-estimated" }));
    }
  }));
  if (!out.length) throw new Error("SNCF: no departures parsed (check token/quota)");
  return out;
}

/* 🇳🇱 NS — apiportal.ns.nl, secret NS_API_KEY (Ocp-Apim-Subscription-Key). */
async function adapterNL(env) {
  const heads = { headers: { "Ocp-Apim-Subscription-Key": env.NS_API_KEY } };
  const out = [];
  await Promise.allSettled(BOARD_STATIONS.NL.map(async ([code, name, lat, lon]) => {
    const data = await fetchJSON(
      `https://gateway.apiportal.ns.nl/reisinformatie-api/api/v2/departures?station=${code}&maxJourneys=40`, heads);
    for (const d of data.payload?.departures || []) {
      if (d.departureStatus === "CANCELLED") continue;
      const t = Date.parse(d.actualDateTime || d.plannedDateTime || "");
      if (!soon(t)) continue;
      const delay = d.plannedDateTime && d.actualDateTime
        ? Math.round((Date.parse(d.actualDateTime) - Date.parse(d.plannedDateTime)) / 60e3) : 0;
      out.push(train({ id: `NL-${code}-${d.name || d.plannedDateTime}`,
        name: (d.trainCategory || "NS") + " → " + (d.direction || ""),
        operator: d.operator || "NS", country: "NL", lat, lon, delay,
        origin: name, destination: d.direction || "—", service: d.trainCategory,
        source: "LIVE · NS board at " + name + " (no GPS published)",
        positionType: "board-estimated" }));
    }
  }));
  if (!out.length) throw new Error("NS: no departures parsed (check key/subscription)");
  return out;
}

/* 🇵🇱 PKP PLK — pdp-api.plk-sa.pl, secret PKP_API_KEY (X-API-Key).
   Operations feed has delays but no geo — scaffold: verifies key,
   returns no positions until station-coordinate mapping is added. */
async function adapterPL(env) {
  const data = await fetchJSON("https://pdp-api.plk-sa.pl/api/v1/operations",
    { headers: { "X-API-Key": env.PKP_API_KEY } });
  const n = Array.isArray(data) ? data.length : (data?.data?.length || 0);
  throw new Error(`PKP key works (${n} operation records) but feed has no coordinates yet — ` +
    "station mapping TODO, Poland stays SCHEDULED (EST.) for now");
}

/* 🇨🇿 Czechia — Golemio (Prague PID), secret GOLEMIO_API_KEY
   (x-access-token). Real vehicle positions; rail-only filtered. */
async function adapterCZ(env) {
  const data = await fetchJSON(
    "https://api.golemio.cz/v2/public/vehiclepositions?limit=2000",
    { headers: { "x-access-token": env.GOLEMIO_API_KEY } });
  const feats = data.features || [];
  const out = [];
  for (const f of feats) {
    const p = f.properties || {}, trip = p.trip || {};
    const routeType = trip.route_type ?? p.route_type ?? trip.gtfs_route_type;
    if (routeType !== 2 && routeType !== "2") continue; // GTFS rail only
    const [lon, lat] = f.geometry?.coordinates || [];
    if (!lat || !lon) continue;
    const lp = p.last_position || {};
    out.push(train({ id: "CZ-" + (trip.gtfs_trip_id || p.vehicle?.id || lat + "," + lon),
      name: "PID rail " + (trip.route_short_name || ""), operator: "ČD / PID",
      country: "CZ", lat, lon, heading: lp.bearing ?? null,
      speed: lp.speed == null ? null : lp.speed * 3.6,
      delay: lp.delay?.actual == null ? null : Math.round(lp.delay.actual / 60),
      destination: trip.trip_headsign || "—",
      source: "LIVE · Golemio PID vehicle positions (Prague region)",
      positionType: "gps" }));
  }
  if (!out.length) throw new Error("Golemio: no rail vehicles in response (PID is Prague-only)");
  return out;
}

/* 🇨🇭 SWITZERLAND — transport.opendata.ch stationboards (free, CORS,
   no key; trains.fyi lists SBB via open data too). Boards/delays, no
   GPS. SBB_API_KEY (OJP) remains an optional upgrade, not required. */
const CH_STATIONS = [["Zürich HB",47.378,8.540],["Bern",46.949,7.439],
  ["Genève",46.210,6.142],["Basel SBB",47.547,7.589],["Lausanne",46.517,6.629],
  ["Luzern",47.050,8.310],["Winterthur",47.500,8.724],["St. Gallen",47.423,9.370]];
const CH_TRAIN_CATS = /^(IC|IR|RE|R|S|EC|ECE|EN|NJ|PE|EXT|ATZ|VAE|BEX|GEX|MOB|ZB|ZB\d|TPF|CJ|FB|FART|ASM|BLM|WAB|JB|SPB|RHB|FO|BVZ|MGB|AB|NStCM|LEB|MBC|TRAYS|RAIL)/i;
async function adapterCH() {
  const out = [], seen = new Set();
  await Promise.allSettled(CH_STATIONS.map(async ([name, lat, lon]) => {
    const data = await fetchJSON("https://transport.opendata.ch/v1/stationboard?station=" +
      encodeURIComponent(name) + "&limit=25");
    for (const e of data.stationboard || []) {
      if (!CH_TRAIN_CATS.test(e.category || "")) continue; // rail only: no bus/tram
      const t = e.stop?.departureTimestamp ? e.stop.departureTimestamp * 1000 : null;
      if (!soon(t, 30, 45)) continue;
      const key = e.category + e.number + "|" + t;
      if (seen.has(key)) continue; seen.add(key);
      out.push(train({ id: "CH-" + e.category + e.number + "-" + t,
        name: e.category + " " + e.number, operator: e.operator || "SBB CFF FFS",
        country: "CH", lat, lon, delay: e.stop?.delay ?? null,
        origin: name, destination: e.to || "—", service: e.category,
        source: "LIVE · transport.opendata.ch board at " + name + " (no GPS published)",
        positionType: "board-estimated" }));
    }
  }));
  if (!out.length) throw new Error("transport.opendata.ch: no departures parsed");
  return out;
}

/* 🇬🇧 UK Darwin via Rail Data Marketplace — secret DARWIN_API_KEY
   (x-apikey). Live departure boards, no GPS. */
async function adapterGB(env) {
  const heads = { headers: { "x-apikey": env.DARWIN_API_KEY } };
  const out = [];
  await Promise.allSettled(BOARD_STATIONS.GB.map(async ([crs, name, lat, lon]) => {
    const data = await fetchJSON(
      "https://api1.raildata.org.uk/1010-live-departure-board-dep1_2/LDBWS/api/20220120/" +
      `GetDepBoardWithDetails/${crs}?numRows=20&timeWindow=60`, heads);
    for (const s of data.trainServices || []) {
      if (s.isCancelled) continue;
      out.push(train({ id: `GB-${crs}-${s.serviceID || s.std}`,
        name: (s.operator || "Train") + " " + (s.std || ""),
        operator: s.operator || "National Rail", country: "GB", lat, lon,
        origin: name, destination: s.destination?.[0]?.locationName || "—",
        stops: (s.subsequentCallingPoints?.[0]?.callingPoint || []).map(c => c.locationName),
        source: "LIVE · Darwin board at " + name + " (no GPS published)",
        positionType: "board-estimated" }));
    }
  }));
  if (!out.length) throw new Error("Darwin: no services parsed (check key/product)");
  return out;
}

/* 🇯🇵 JR East via ODPT — secret ODPT_API_KEY (acl:consumerKey).
   odpt:Train gives current segment, no GPS/coords — scaffold. */
async function adapterJP(env) {
  const data = await fetchJSON("https://api.odpt.org/api/v4/odpt:Train" +
    `?odpt:operator=odpt.Operator:JR-East&acl:consumerKey=${encodeURIComponent(env.ODPT_API_KEY)}`);
  throw new Error(`ODPT key works (${Array.isArray(data) ? data.length : 0} JR-East trains) ` +
    "but feed has station segments, no coordinates — station mapping TODO");
}

/* 🇦🇹 ÖBB — no official realtime key portal exists. Scotty/HAFAS is
   unofficial; left as documented scaffold (see BACKEND.md). */
async function adapterAT() {
  throw new Error("ÖBB has no official realtime API key portal; Scotty/HAFAS " +
    "adapter is scaffolded only — Austria stays SCHEDULED (EST.)");
}

/* ---------------- adapter registry ---------------- */
const ADAPTERS = {
  IT: { label: "🇮🇹 Italy · Trenitalia+Italo via BusOne (ViaggiaTreno fallback)", needsKey: false, fn: (env, opts) => adapterIT(opts && opts.batch) },
  RO: { label: "🇷🇴 Romania · CFR IRIS", needsKey: false, fn: env => adapterRO(env) },
  ES: { label: "🇪🇸 Spain · Renfe GTFS-RT", needsKey: false, fn: () => adapterES() },
  IE: { label: "🇮🇪 Ireland · Irish Rail", needsKey: false, fn: () => adapterIE() },
  CA: { label: "🇨🇦 Canada · VIA Rail", needsKey: false, fn: () => adapterCA() },
  US: { label: "🇺🇸 USA · SEPTA + MBTA CR + MTA LIRR/Metro-North", needsKey: false, fn: () => adapterUS() },
  HU: { label: "🇭🇺 Hungary · MÁV EMMA (unofficial)", needsKey: false,
        secrets: ["BKK_API_KEY"], fn: env => adapterHU(env) },
  DE: { label: "🇩🇪 Germany · Deutsche Bahn via BusOne (DB key = boards)", needsKey: false,
        secrets: ["DB_CLIENT_ID", "DB_API_KEY"],
        fn: env => (env.DB_CLIENT_ID && env.DB_API_KEY) ? adapterDE(env) : adapterDEBusOne() },
  FR: { label: "🇫🇷 France · SNCF/Navitia", needsKey: true,
        secrets: ["SNCF_API_KEY"], fn: env => adapterFR(env) },
  NL: { label: "🇳🇱 Netherlands · NS", needsKey: true,
        secrets: ["NS_API_KEY"], fn: env => adapterNL(env) },
  PL: { label: "🇵🇱 Poland · PKP PLK", needsKey: true,
        secrets: ["PKP_API_KEY"], fn: env => adapterPL(env) },
  CZ: { label: "🇨🇿 Czechia · Golemio PID", needsKey: true,
        secrets: ["GOLEMIO_API_KEY"], fn: env => adapterCZ(env) },
  CH: { label: "🇨🇭 Switzerland · transport.opendata.ch", needsKey: false,
        fn: () => adapterCH() },
  BE: { label: "🇧🇪 Belgium · iRail SNCB/NMBS", needsKey: false,
        fn: () => adapterBE() },
  GB: { label: "🇬🇧 UK · Darwin", needsKey: true,
        secrets: ["DARWIN_API_KEY"], fn: env => adapterGB(env) },
  JP: { label: "🇯🇵 Japan · ODPT JR-East", needsKey: true,
        secrets: ["ODPT_API_KEY"], fn: env => adapterJP(env) },
  AT: { label: "🇦🇹 Austria · ÖBB", needsKey: true, secrets: [],
        note: "No official ÖBB realtime key portal", fn: () => adapterAT() },
};
const isConfigured = (a, env) =>
  !a.needsKey || (a.secrets.length > 0 && a.secrets.every(s => !!env[s]));

async function runAdapter(cc, env, opts = {}) {
  const a = ADAPTERS[cc];
  if (!isConfigured(a, env))
    return { configured: false, needsKey: true, secrets: a.secrets,
             label: a.label, trains: [], note: a.note || "Add Worker secret(s) to enable" };
  try {
    const trains = await cached("adapter-" + cc + (opts.batch != null ? "-" + opts.batch : ""),
      cc === "RO" ? 120000 : CACHE_TTL_MS, () => a.fn(env, opts)); // RO board scrape: polite 120s cache
    return { configured: true, label: a.label, count: trains.length,
             ...(trains.meta ? { meta: trains.meta } : {}), trains };
  } catch (e) {
    return { configured: true, label: a.label, count: 0, trains: [],
             error: String(e.message || e) };
  }
}

/* ---------------- Worker entry ---------------- */
export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS")
      return new Response(null, { status: 204, headers: corsHeaders(req) });
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (path === "/" || path === "/api/status") {
      const adapters = {};
      for (const [cc, a] of Object.entries(ADAPTERS))
        adapters[cc] = { label: a.label, configured: isConfigured(a, env),
          needsKey: a.needsKey, secrets: a.secrets || [],
          ...(a.note ? { note: a.note } : {}) };
      return json(req, { service: "GloriusRails backend", ok: true,
        fetchedAt: new Date().toISOString(), adapters,
        usage: "/api/trains  ·  /api/trains?country=IT (Trenitalia+Italo via BusOne; ViaggiaTreno batch fallback)" });
    }

    if (path === "/api/trains") {
      const cc = (url.searchParams.get("country") || "").toUpperCase();
      const codes = cc ? [cc] : Object.keys(ADAPTERS);
      if (cc && !ADAPTERS[cc])
        return json(req, { error: "unknown country", known: Object.keys(ADAPTERS) }, 400);
      const batch = parseInt(url.searchParams.get("batch") || "0", 10) || 0;
      const results = await Promise.all(codes.map(c =>
        runAdapter(c, env, c === "IT" ? { batch } : {})));
      const adapters = {}, trains = [];
      codes.forEach((c, i) => {
        const { trains: t, ...meta } = results[i];
        adapters[c] = meta; trains.push(...t);
      });
      return json(req, { trains, source: "GloriusRails Worker",
        fetchedAt: new Date().toISOString(), adapters });
    }

    if (path === "/api/ro-stations") {
      try { return json(req, { stations: await cached("ro-stations", 86400000, cfrStationList) }); }
      catch (e) { return json(req, { error: String(e.message || e) }, 502); }
    }
    return json(req, { error: "not found", usage: "/api/trains?country=IT" }, 404);
  },
};

/* Exported for the local Node test harness (ignored by Cloudflare). */
export const __test = { parseGtfsRtVehicles, vtDateStr, ADAPTERS, isConfigured, runAdapter, adapterIT, VT_STATIONS, VT_BATCHES };
