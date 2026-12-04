# Regenerates the chart images in report/figures/: each one is only the chart (no page chrome,
# titles or controls), trimmed of white margin with ImageMagick.
# Run `npm run build && npm run preview -- --port 4173` in web/ first, then from the repo root:
#   python3 report/screenshots.py report/figures
# Needs Playwright (pip install playwright && playwright install chromium) and ImageMagick (magick).
import json
import subprocess
import sys

from playwright.sync_api import sync_playwright

OUT = sys.argv[1]
URL = 'http://localhost:4173/#'
HIDE = '.vega-embed details, .vega-actions { display: none !important; }'
# Compare groups for the example use case: the Caro-Kann at Elo 1000-1399 against 1800-2199.
STORY_GROUPS = {
    'a': {'elo': [1000, 1200], 'opening': 'Caro-Kann Defense'},
    'b': {'elo': [1800, 2000], 'opening': 'Caro-Kann Defense'},
}


def panel(pg, text):
    """The innermost white card that contains `text`."""
    return pg.locator('.mantine-Paper-root').filter(has_text=text).last


def below(pg, card, anchor_text):
    """Clip of `card` from just under the element showing `anchor_text` (the controls) to its bottom,
    inset so the card's rounded corners stay out."""
    card.scroll_into_view_if_needed()
    sy = pg.evaluate('window.scrollY')  # bounding boxes are viewport-relative, the clip is page-relative
    c = card.bounding_box()
    c['y'] += sy
    a = card.get_by_text(anchor_text, exact=True).first.bounding_box()
    top = a['y'] + sy + a['height'] + 24
    return {'x': c['x'] + 16, 'y': top, 'width': c['width'] - 32, 'height': c['y'] + c['height'] - top - 16}


def shot(pg, name, el=None, clip=None, chop=(0, 0)):
    """chop: (top, bottom) device pixels to cut off after trimming, e.g. a note line or a hover readout."""
    path = f'{OUT}/{name}.png'
    if el is not None:
        el.screenshot(path=path)
    else:
        pg.screenshot(path=path, clip=clip, full_page=True)
    top, bottom = chop
    subprocess.run(['magick', path, '-fuzz', '2%', '-trim', '+repage',
                    '-gravity', 'north', '-chop', f'0x{top}', '-gravity', 'south', '-chop', f'0x{bottom}',
                    '-gravity', 'northwest', '-fuzz', '2%', '-trim', '+repage',
                    '-bordercolor', 'white', '-border', '6', path], check=True)
    print(name)


def go(pg, tab):
    pg.goto(URL + tab)
    pg.add_style_tag(content=HIDE)
    pg.wait_for_timeout(3000)


with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': 1400, 'height': 900}, device_scale_factor=2)

    # On these tabs .vega-embed number 0 is the rating histogram in the summary panel.
    go(pg, 'results')
    charts = pg.locator('.vega-embed')
    shot(pg, 'fig-results', charts.nth(1))
    shot(pg, 'fig-draws', charts.nth(2))

    go(pg, 'openings')
    charts = pg.locator('.vega-embed')
    shot(pg, 'fig-openings', charts.nth(1))
    shot(pg, 'fig-popularity', charts.nth(3))

    go(pg, 'board')
    card = pg.locator('.mantine-Paper-root').filter(has_text='Hover a square').first
    c = card.bounding_box()
    shot(pg, 'fig-board', clip={'x': c['x'] + 16, 'y': c['y'] + 16, 'width': c['width'] - 32, 'height': c['height'] - 32})

    go(pg, 'endings')
    shot(pg, 'fig-endings', pg.locator('.vega-embed').nth(1))

    go(pg, 'compare')
    shot(pg, 'fig-compare-survival', clip=below(pg, panel(pg, 'Which pieces survive?'), 'Side by side'))
    shot(pg, 'fig-compare-board', clip=below(pg, panel(pg, 'Where do they play?'), 'black'))
    shot(pg, 'fig-compare-openings', panel(pg, 'Which openings do they choose?').locator('.vega-embed').first)

    # Example use case (Caro-Kann story): a fresh page, with the compare groups preset in localStorage.
    pg = b.new_page(viewport={'width': 1400, 'height': 900}, device_scale_factor=2)
    pg.add_init_script("localStorage.setItem('chessviz-compare-groups', JSON.stringify(%s))" % json.dumps(STORY_GROUPS))

    go(pg, 'openings')
    hist = pg.locator('.vega-embed').first  # brush the second Elo range (1000-1399) of the histogram
    hist.scroll_into_view_if_needed()
    h = hist.bounding_box()
    y = h['y'] + h['height'] / 2
    pg.mouse.move(h['x'] + h['width'] * 0.27, y)
    pg.mouse.down()
    pg.mouse.move(h['x'] + h['width'] * 0.37, y, steps=10)
    pg.mouse.up()
    pg.get_by_text('Black', exact=True).first.click()
    pg.get_by_text('After e4 other replies', exact=True).first.click()
    pg.wait_for_timeout(1500)
    shot(pg, 'fig-story-openings', pg.locator('.vega-embed').nth(1))

    go(pg, 'compare')
    shot(pg, 'fig-story-habits', panel(pg, 'Small habits read straight').locator('.vega-embed').first)
    # Cut the note above the boards (per-opening data is moves only) and the hover readout below.
    shot(pg, 'fig-story-board', clip=below(pg, panel(pg, 'Where do they play?'), 'black'), chop=(60, 80))
    shot(pg, 'fig-story-survival', clip=below(pg, panel(pg, 'Which pieces survive?'), 'Side by side'))

    b.close()
