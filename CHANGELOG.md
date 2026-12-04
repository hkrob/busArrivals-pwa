# Bus Arrivals for the web: changelog

Newest first. The newest "## version" section is shown in full under "What's new" on the About tab;
older ones show only their "> " summary line. Write it for people, not for developers.

## 1.2.2
> Clearer privacy page for visit counts
- The privacy page lists exactly what the visit counter sends, and the site now tells browsers to send requests only to the bus feeds, the stop list, the map and the visit counter.
- Only the live site counts visits. (The Android app doesn't count visits; this is web only.)

## 1.2.1
> Anonymous visit counts
- The app now counts how often it's opened, with Cloudflare Web Analytics: no cookies, nothing stored on your device, and no details about you. The privacy page explains what is sent.

## 1.2.0
> KMB and Citybus stops at the same spot are now one stop
- About 1,200 stops where KMB and Citybus buses stop at the same place, such as Aberdeen Street on Caine Road, now show as one stop with both companies' buses, instead of two stops a few metres apart. Its dot on the map is half red, half yellow.
- Stops on opposite sides of the road stay separate, because their buses go different ways.
- On routes both companies run, the stop's buses from both companies are one row. Favourites you saved before keep working.
- Searching either company's name for a shared stop finds it.
- A route's note no longer says "KMB Cycle" when Citybus has its own buses with times.

## 1.1.0
> Routes run by both KMB and Citybus show both companies' buses
- On routes the two companies run together, such as 619, 116 and 101, the times now include both companies' buses, soonest first. Each time is marked with a red (KMB) or yellow (Citybus) dot, and the bus page tags each of the next arrivals KMB or CTB.
- The route line on the bus page still follows the company you opened; a note says the other company's buses are in the times above.

## 1.0.2
> "Reload to update" works
- Tapping "Reload to update" on the About tab sometimes did nothing. It now shows "Updating…" and switches to the new version within a few seconds.

## 1.0.1
> Meet the Android app
- About now introduces Bus Arrivals for Android, with arrival alerts and a home-screen widget, and a button to download it.

## 1.0.0
> Bus Arrivals in your browser
- Hong Kong's bus stops on the Lands Department's map, with live arrival times for KMB, Long Win and Citybus, straight from the government's open data.
- Search routes and stops, see where your bus is along its route, and keep favourite stops and buses.
- Install it to your home screen. It opens offline with your last stops and times, and shows a red ✕ when times can't be refreshed.
