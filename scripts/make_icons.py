"""Renders public/icons/icon.svg (the Android adaptive icon: black background, blue bus) to the PNGs the manifest lists.

The SVG is full-bleed with the bus inside the central safe zone, so it serves as the maskable icon as is. The "any"
icons get rounded corners like the Android launcher. Run: python3 scripts/make_icons.py
"""
import pathlib
from playwright.sync_api import sync_playwright

root = pathlib.Path(__file__).resolve().parent.parent / "public" / "icons"
svg = (root / "icon.svg").read_text()

def render(page, size, radius_pct, out):
    page.set_viewport_size({"width": size, "height": size})
    page.set_content(f"""<html><body style="margin:0;background:transparent">
      <div style="width:{size}px;height:{size}px;border-radius:{radius_pct}%;overflow:hidden">{svg.replace('<svg ', f'<svg width="{size}" height="{size}" ')}</div>
    </body></html>""")
    page.screenshot(path=str(root / out), omit_background=True, clip={"x": 0, "y": 0, "width": size, "height": size})

with sync_playwright() as p:
    b = p.chromium.launch()
    page = b.new_page()
    render(page, 192, 22, "icon-192.png")
    render(page, 512, 22, "icon-512.png")
    render(page, 512, 0, "maskable-512.png")
    render(page, 180, 0, "apple-touch-icon.png")
    b.close()
print("ok", sorted(x.name for x in root.iterdir()))
