# Privacy

Bus Arrivals (web) has no accounts and no ads. There is no server of our own behind it.

## What the app sends, and to whom

- **Arrival times and stop lists** come straight from the bus companies' public open-data feeds on DATA.GOV.HK
  (`data.etabus.gov.hk` for KMB/LWB, `rt.data.gov.hk` for Citybus). Your browser asks them for the stops and routes you
  look at. They see an ordinary web request from your IP address, as with any website.
- **Map tiles** come from the Lands Department (`mapapi.geodata.gov.hk`), for the part of Hong Kong on screen.
- **The bus stop list** is a ready-made file downloaded from `hkbus.robcloud.org`, so the app doesn't have to fetch
  thousands of stops one by one.
- **The app itself** is served by Cloudflare Pages at `bus.robcloud.org`.

## Visit counts

Each time the app opens while online, Cloudflare's visit-counting script (**Cloudflare Web Analytics**,
`cloudflareinsights.com`) reports the visit. It sends the page address (always just `bus.robcloud.org/`: the app never
puts stops, searches or favourites in it), the site you came from, if any, your browser and device type, screen size,
and how long the page took to load. Cloudflare also sees your IP address, as with any request. It uses no cookies,
stores nothing on your device, doesn't follow you across sites, and reports visits only in totals (by country, browser
and device type), never by person. A content blocker that blocks `cloudflareinsights.com` stops it without affecting
the app.

Your favourites, searches and location are never sent. That script is Cloudflare's and runs in the page, so this
relies on Cloudflare; as a safeguard, the site tells your browser to send requests only to the bus companies' feeds,
the stop list, the map and Cloudflare's visit counter. The Android app doesn't count visits.

## Your location

If you allow it, your location is used **only in your browser** to find nearby stops and centre the map. It is never
sent anywhere. Map tile requests reveal the area being viewed, as with any online map.

## What stays on your device

Your settings, favourites, the stop and route lists and the last arrival times are kept in your browser's storage so
the app opens fast and works offline. Clearing the site's data in your browser removes them all.

## Feedback

"Send feedback" opens your own email app with a message to busarrivals@robcloud.org. It includes the app version,
device and browser so problems can be reproduced; you can read and edit everything before sending.
