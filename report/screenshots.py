# Regenerates the app screenshots in report/figures/.
# Run `npm run build && npm run preview -- --port 4173` in web/ first, then: python3 report/screenshots.py report/figures
# Needs Playwright (pip install playwright && playwright install chromium).
import sys
from playwright.sync_api import sync_playwright
out = sys.argv[1]
targets = [  # (file, tab, text inside the panel)
    ('fig-results', 'results', 'Draws become more common'),
    ('fig-openings', 'openings', 'Opening popularity by rating'),
    ('fig-board', 'board', 'Hover a square'),
    ('fig-endings', 'endings', 'By game length'),
    ('fig-compare-survival', 'compare', 'Which pieces survive?'),
    ('fig-compare-board', 'compare', 'Where do they play?'),
    ('fig-compare-openings', 'compare', 'Which openings do they choose?'),
]
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': 1400, 'height': 900}, device_scale_factor=2)
    pg.goto('http://localhost:4173/#results'); pg.wait_for_timeout(3000)
    pg.screenshot(path=f'{out}/fig-overview.png')
    for name, tab, text in targets:
        pg.goto(f'http://localhost:4173/#{tab}'); pg.wait_for_timeout(3000)
        panels = pg.locator('.mantine-Paper-root').filter(has_text=text)
        el = panels.first if name == 'fig-board' else panels.last  # the board panel nests a smaller card
        el.screenshot(path=f'{out}/{name}.png')
        print(name, el.bounding_box())
    b.close()
