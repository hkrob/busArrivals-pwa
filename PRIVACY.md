# Privacy

Bus Arrivals (web) has no accounts, no ads, no analytics and no tracking. There is no server of our own behind it.

## What the app sends, and to whom

- **Arrival times and stop lists** come straight from the bus companies' public open-data feeds on DATA.GOV.HK
  (`data.etabus.gov.hk` for KMB/LWB, `rt.data.gov.hk` for Citybus). Your browser asks them for the stops and routes you
  look at. They see an ordinary web request from your IP address, as with any website.
- **Map tiles** come from the Lands Department (`mapapi.geodata.gov.hk`), for the part of Hong Kong on screen.
- **The bus stop list** is a ready-made file downloaded from `hkbus.robcloud.org`, so the app doesn't have to fetch
  thousands of stops one by one.
- **The app itself** is served by Cloudflare Pages at `bus.robcloud.org`.

## Your location

If you allow it, your location is used **only in your browser** to find nearby stops and centre the map. It is never
sent anywhere. Map tile requests reveal the area being viewed, as with any online map.

## What stays on your device

Your settings, favourites, the stop and route lists and the last arrival times are kept in your browser's storage so
the app opens fast and works offline. Clearing the site's data in your browser removes them all.

## Feedback

"Send feedback" opens your own email app with a message to busarrivals@robcloud.org. It includes the app version,
device and browser so problems can be reproduced; you can read and edit everything before sending.
