# OpenRailwayMap-vector referer allowlist request (Mohamed to post)

Post at: https://github.com/hiddewie/OpenRailwayMap-vector/issues/new

**Title:** Allow referer imnotluciano.github.io for GloriusRails (public train tracker)

**Body:**
Hello! GloriusRails is a free, public, no-registration global train tracker:
https://imnotluciano.github.io/gloriusrails/

We would like to use the OpenRailwayMap vector tiles (standard_railway_line_low /
railway_line_high) as our only track layer, filtered to feature="rail",
state="present", with clear attribution to OpenRailwayMap and OpenStreetMap
contributors on the map.

Currently tile requests from our origin return 403 "Referer is not allowed".
Could you please allowlist the referer `imnotluciano.github.io`?
Traffic is small-scale (hobby project), tiles are only loaded when a user is
actively viewing the map, and we follow the usage policy in USAGE.md.

Thank you!
