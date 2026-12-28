# GloriusRails — reliability audit and code fixes

This audit is based on the uploaded project archive. It does not claim that every world train, schedule, or live feed has been independently verified.

## Fixes applied in this build

1. **Removed automatic train selection on startup.** The previous desktop boot code selected the first generated Italian Frecciarossa pattern. A generated train number could therefore appear selected even when it did not correspond to a real operating service.
2. **Separated modelled activity from verified service data.** Corridor-generated markers are now labelled `MODELLED · NOT LIVE`, not `SCHEDULED (EST.)`.
3. **Removed invented station timetable rows for modelled trains.** The inspector now explains that no operator-published timetable is available instead of deriving precise arrival/departure times from corridor length and average speed.
4. **Distinguished stale feed positions from current live data.** A direct feed failure marks retained positions `STALE FEED`; successful refresh clears the stale flag. Worker-accumulated positions are marked stale after eight minutes and expire after twelve minutes. Stale records are excluded from the current-live count, live-only filter, and live-vs-modelled deduplication.
5. **Updated counts and labels.** Current LIVE, stale last-known positions, and modelled patterns are counted separately.

## What is not solved by code-only edits

- There is no single global railway real-time API. Coverage must be built operator by operator and country by country.
- Several existing Worker adapters require credentials or operator approval. Others are unofficial, regional, station-board-only, or may stop working without notice.
- The existing direct feeds are a limited selection (Amtrak, MTA LIRR/Metro-North, Finland Digitraffic, Norway Entur, SNCF, Belgium iRail, Switzerland station boards). The Worker list is also limited and some adapters need secrets.
- A station-board estimate is not GPS. A modelled corridor marker is not a train. Neither should be presented as confirmed live location.
- The baked corridor database is not a global official timetable. A real timetable requires dated operator schedule data, service calendars, exceptions, time-zone handling, and stop-level times from the operator.
- The deployed Worker endpoint could not be verified from this environment, so current upstream counts and service health remain unconfirmed.

## Required next phase for genuine worldwide coverage

For each operator/country, add a documented adapter with: official source URL and licence; authentication requirements; feed type (GTFS-RT vehicle positions, SIRI, API, station board, etc.); service calendar/time zone; last successful poll; source timestamp; coordinate quality; freshness threshold; and error state. Only source records with a valid current timestamp should count as LIVE. Do not generate substitute train IDs or publish modelled movement as a timetable.

## Verification performed on this archive

- JavaScript syntax checked with `node --check` for both inline application scripts.
- Static code inspection confirmed the former automatic Frecciarossa selection was removed.
- Static code inspection confirmed modelled corridor trains no longer receive invented station arrival/departure rows.
- Live upstream endpoints were not reachable through the available inspection environment; no claim is made that the Worker or every adapter is currently healthy.
