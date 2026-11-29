"""Drives the built app in headless Chromium at phone size and saves screenshots.

Needs `npm run build && npx vite preview --port 4173` running. Uses the live government feeds.
Run: python3 scripts/browser_check.py OUT_DIR [light|dark] [en|zh]
"""
import json
import os
import sys
import time
from playwright.sync_api import sync_playwright

out = sys.argv[1]
scheme = sys.argv[2] if len(sys.argv) > 2 else "light"
lang = sys.argv[3] if len(sys.argv) > 3 else "en"
URL = os.environ.get("BASE", "http://localhost:4173/")
TST = {"latitude": 22.2955, "longitude": 114.1694}  # Tsim Sha Tsui, by the Peking Road stops
tag = f"{scheme}-{lang}"
problems = []
report = {}


def shot(page, name):
    page.wait_for_timeout(400)
    page.screenshot(path=f"{out}/{tag}-{name}.png")


def hold(page, locator):
    """Touch and hold: pointerdown, wait past the 500 ms hold, pointerup."""
    box = locator.bounding_box()
    page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    page.mouse.down()
    page.wait_for_timeout(700)
    page.mouse.up()


with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(
        viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True,
        locale="zh-HK" if lang == "zh" else "en-GB", timezone_id="Asia/Hong_Kong", color_scheme=scheme,
        geolocation=TST, permissions=["geolocation"],
    )
    page = ctx.new_page()
    page.on("console", lambda m: problems.append(f"console {m.type}: {m.text}") if m.type in ("error", "warning") else None)
    page.on("pageerror", lambda e: problems.append(f"pageerror: {e}"))
    page.on("requestfailed", lambda r: problems.append(f"requestfailed: {r.url[:100]} {r.failure}"))
    page.goto(URL)

    # Home: the stop list arrives (the snapshot from R2, cross-origin), then the live check.
    t0 = time.time()
    page.wait_for_selector(".home-list .nearby", timeout=60000)
    report["stops_loaded_s"] = round(time.time() - t0, 1)
    page.wait_for_function("document.querySelector('.status-detail') && !/Checking|正在檢查/.test(document.querySelector('.status-detail').textContent)", timeout=30000)
    page.wait_for_timeout(1500)  # tiles
    report["home_status"] = page.locator(".home-header .top-bar").inner_text()
    report["stop_count"] = page.evaluate("window.__model.stops.stops.length")
    report["snapshot_used"] = page.evaluate("window.__model.stops.indexState.kind")
    shot(page, "1-home")

    # Touch and hold the nearest stop: favourite + snackbar with Undo.
    first = page.locator(".home-list .nearby").first
    hold(page, first)
    page.wait_for_selector(".snackbar")
    report["snackbar"] = page.locator(".snackbar").inner_text()
    shot(page, "2-home-favourited")

    # Tap it: Stop tab with live arrivals.
    page.locator(".home-list .nearby").first.click()
    page.wait_for_selector(".row.arrival", timeout=30000)
    page.wait_for_timeout(1200)
    report["stop_status"] = page.locator(".view:not([hidden]) .top-bar").inner_text()
    report["arrival_rows"] = page.locator(".row.arrival").count()
    shot(page, "3-stop")

    # Tap the first bus: the bus page with the route timeline.
    page.locator(".row.arrival").first.click()
    page.wait_for_selector(".line-row", timeout=30000)
    page.wait_for_timeout(1000)
    report["bus_summary"] = page.locator(".route-summary").inner_text()
    shot(page, "4-bus")
    mine = page.locator(".line-row.mine")
    if mine.count():
        mine.scroll_into_view_if_needed()
        shot(page, "5-bus-mystop")
    # Back (the History API): bus page closes, Stop tab shows again.
    page.go_back()
    page.wait_for_selector(".row.arrival")
    report["back_from_bus"] = page.evaluate("[window.__model.tab, window.__model.bus === null]")

    # Routes: search a route and a stop name with an abbreviation.
    page.locator(".nav-item").nth(2).click()
    page.wait_for_selector(".row.route", timeout=30000)
    page.fill(".search-input", "1A")
    page.wait_for_timeout(500)
    report["routes_1A"] = page.locator(".row.route").count()
    shot(page, "6-routes-1A")
    page.fill(".search-input", "peking rd")
    page.wait_for_timeout(500)
    report["stops_peking_rd"] = page.locator(".row.nearby").count()
    shot(page, "7-routes-stops")
    page.fill(".search-input", "1A")
    page.wait_for_timeout(300)
    page.locator(".row.route").first.click()
    page.wait_for_selector(".line-row.plain", timeout=30000)
    shot(page, "8-route-stops")
    page.go_back()

    # Favourites, then About.
    page.locator(".nav-item").nth(3).click()
    page.wait_for_timeout(3000)
    shot(page, "9-favourites")
    page.locator(".nav-item").nth(4).click()
    page.wait_for_timeout(500)
    shot(page, "10-about")
    page.locator(".view:not([hidden])").evaluate("e => e.scrollTop = 700")
    shot(page, "11-about-settings")

    # Back steps towards Home, as on Android.
    page.go_back()
    page.wait_for_timeout(300)
    report["back_to"] = page.evaluate("window.__model.tab")

    # Offline: the Stop tab says so with a red X and keeps the last times; a reload still opens from the service worker.
    page.locator(".nav-item").nth(1).click()
    page.wait_for_selector(".row.arrival")
    report["sw_controlling"] = page.evaluate("!!navigator.serviceWorker.controller")
    ctx.set_offline(True)
    page.locator(".view:not([hidden]) .top-bar .icon-btn").click()
    page.wait_for_selector(".view:not([hidden]) .top-bar .mark", timeout=20000)
    report["offline_stop_status"] = page.locator(".view:not([hidden]) .top-bar").inner_text()
    report["offline_rows_kept"] = page.locator(".row.arrival").count()
    shot(page, "12-offline-stop")
    page.reload()
    page.wait_for_selector(".view:not([hidden]) .top-bar", timeout=20000)
    report["offline_reload_shell"] = page.locator(".tab-title").first.inner_text()
    # The app opens on Home, as on Android; the Stop tab still has the last stop and its saved times.
    page.locator(".nav-item").nth(1).click()
    page.wait_for_function("window.__model.tab === 'Stop' && document.querySelector('.view:not([hidden]) .row.arrival') && document.querySelector('.view:not([hidden]) .top-bar .mark')", timeout=40000)
    report["offline_reload_status"] = page.locator(".view:not([hidden]) .top-bar").inner_text()
    report["offline_reload_rows"] = page.locator(".row.arrival").count()
    shot(page, "13-offline-reload-stop")
    page.locator(".nav-item").nth(0).click()
    page.wait_for_function("document.querySelector('.home-header .mark')", timeout=40000)
    report["offline_home_status"] = page.locator(".home-header .top-bar").inner_text()
    shot(page, "14-offline-home")
    b.close()

report["problems"] = [x for x in problems if "favicon" not in x]
print(json.dumps(report, ensure_ascii=False, indent=1))
