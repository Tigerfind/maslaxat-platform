"""Собирает мастер-файлы логотипа eMaslaXat (SVG, чёрным) и данные для компонента Logo.

Запуск: python build.py <Inter-SemiBold.ttf> <папка для SVG> [файл logoPaths.js]   (нужен fonttools)
Слово переводится в контуры, поэтому шрифт в готовых файлах не нужен.
"""
import json
import sys
from pathlib import Path

from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

SIZE, BASE = 132, 172  # кегль и базовая линия слова на холсте высотой 256
K, GAP, PAD = 0.9, 40, 24  # масштаб знака в связке, зазор до слова, поле
G, B, LIGHT, B_DARK = "#1F1E1C", "#8A623C", "#F7F5F1", "#C39262"

# «Узел»: две реплики, сплетённые в одно. Каждая — квадрат с тремя скруглёнными углами и одним острым, как сообщение
# в переписке: графитовая (клиент) остриём вниз-влево, бронзовая (юрист) повёрнута на 135°, остриём вверх.
# В четырёх пересечениях сверху графит, в четырёх бронза: ни одна сторона не лежит целиком поверх другой.
SHAPE = "M72 184V88a16 16 0 0 1 16-16h80a16 16 0 0 1 16 16v80a16 16 0 0 1-16 16z"
TURN = "rotate(135 128 128)"
CUT_G = "M122.8 54L86.8 90M166 86.8L202 122.8M169.2 166L133.2 202M54 133.2L90 169.2"  # где графит уходит под бронзу
CUT_B = "M129 72H173M184 129V173M127 184H83M72 127V83"  # где бронза уходит под графит
BOX = (45, 38, 166, 173)  # где лежит краска знака: x, y, ширина, высота
_n = [0]


def mark(client=G, lawyer=B, width=16, gap=5):
    """Знак. gap=0 — малый рисунок без зазоров. shortcut: штрихи и маски не переведены в контуры, перевести перед печатью."""
    st = f'fill="none" stroke-width="{width}" stroke-miterlimit="4"'
    if not gap:
        return f'<g {st}><path d="{SHAPE}" stroke="{client}"/><path d="{SHAPE}" transform="{TURN}" stroke="{lawyer}"/></g>'
    _n[0] += 1
    i, full = _n[0], '<rect width="256" height="256" fill="#fff"/>'
    cut = f'fill="none" stroke="#000" stroke-width="{width + 2 * gap}"'
    m = 'maskUnits="userSpaceOnUse" x="0" y="0" width="256" height="256"'
    return (f'<mask id="g{i}" {m}>{full}<path d="{CUT_G}" {cut}/></mask><mask id="b{i}" {m}>{full}<path d="{CUT_B}" {cut}/></mask>'
            f'<g {st}><path d="{SHAPE}" stroke="{client}" mask="url(#g{i})"/>'
            f'<g mask="url(#b{i})"><path d="{SHAPE}" transform="{TURN}" stroke="{lawyer}"/></g></g>')


def tile(bg):
    return f'<rect x="8" y="8" width="240" height="240" rx="44" fill="{bg}"/>'


def outline(font, text, x, scale):
    """Контуры строки от точки x; возвращает (path d, левый край краски, правый край краски)."""
    glyphs, cmap = font.getGlyphSet(), font.getBestCmap()
    out, lo, hi = [], None, None
    for ch in text:
        name = cmap[ord(ch)]
        t = (scale, 0, 0, -scale, x, BASE)
        pen = SVGPathPen(glyphs)
        glyphs[name].draw(TransformPen(pen, t))
        out.append(pen.getCommands())
        bp = BoundsPen(glyphs)
        glyphs[name].draw(TransformPen(bp, t))
        if bp.bounds:
            lo = bp.bounds[0] if lo is None else lo
            hi = bp.bounds[2]
        x += glyphs[name].width * scale
    return "".join(out), lo, hi


def word_parts(font):
    """Слово с левым краем краски в нуле: (контур, ширина)."""
    scale = SIZE / font["head"].unitsPerEm
    _, lo, _ = outline(font, "eMaslaXat", 0, scale)
    d, _, hi = outline(font, "eMaslaXat", -lo, scale)
    return d, hi


def svg(w, h, body, fill=G):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w:.0f} {h}" fill="{fill}">'
            f"<title>eMaslaXat</title>{body}</svg>\n")


def main(font_path, out_dir, js_path=None):
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    d, ww = word_parts(TTFont(font_path))
    assert ww > 500, "слово не собралось"
    word = f'<path d="{d}"/>'
    wx = BOX[2] * K + GAP  # где начинается слово, если знак стоит в нуле
    place = f"translate({PAD - BOX[0] * K:.1f} {124 - (BOX[1] + BOX[3] / 2) * K:.1f}) scale({K})"
    files = {
        "mark": svg(256, 256, mark()),
        "mark-dark": svg(256, 256, mark(LIGHT, B_DARK)),
        "mark-small": svg(256, 256, mark(width=22, gap=0)),  # для 16–32 px штрих толще, без зазоров
        "app-icon": svg(256, 256, tile(LIGHT) + mark()),
        "app-icon-small": svg(256, 256, tile(LIGHT) + mark(width=22, gap=0)),
        "app-icon-dark": svg(256, 256, tile(G) + mark(LIGHT, B_DARK)),
        "wordmark": svg(ww + 2 * PAD, 256, f'<g transform="translate({PAD} 0)">{word}</g>'),
        "lockup-stacked": svg(ww + 2 * PAD, 440, f'<g transform="translate({PAD + ww / 2 - 128:.1f} -20)">{mark()}</g>'
                              f'<g transform="translate({PAD} 220)">{word}</g>'),
    }
    for name, (c, l, ink) in {"lockup": (G, B, G), "lockup-dark": (LIGHT, B_DARK, LIGHT)}.items():
        files[name] = svg(wx + ww + 2 * PAD, 256, f'<g transform="{place}">{mark(c, l)}</g>'
                          f'<g transform="translate({PAD + wx:.1f} 0)">{word}</g>', ink)
    # Одноцветные версии собираются здесь: export_variants.py закрашивает маски, и знак пропадает.
    exp = out.parent / "export"
    exp.mkdir(exist_ok=True)
    for tone, ink in {"black": "#000000", "white": "#FFFFFF"}.items():
        one = {
            "mark": svg(256, 256, mark(ink, ink)),
            "wordmark": svg(ww + 2 * PAD, 256, f'<g transform="translate({PAD} 0)">{word}</g>', ink),
            "lockup": svg(wx + ww + 2 * PAD, 256, f'<g transform="{place}">{mark(ink, ink)}</g>'
                          f'<g transform="translate({PAD + wx:.1f} 0)">{word}</g>', ink),
            "lockup-stacked": svg(ww + 2 * PAD, 440, f'<g transform="translate({PAD + ww / 2 - 128:.1f} -20)">{mark(ink, ink)}</g>'
                                  f'<g transform="translate({PAD} 220)">{word}</g>', ink),
        }
        for name, text in one.items():
            (exp / f"emaslaxat-{name}-{tone}.svg").write_text(text, encoding="utf-8")
    for name, src in {"brand": "lockup", "brand-dark": "lockup-dark"}.items():
        (exp / f"emaslaxat-lockup-{name}.svg").write_text(files[src], encoding="utf-8")
    for name, text in files.items():
        (out / f"{name}.svg").write_text(text, encoding="utf-8")
    if js_path:
        data = {"shape": SHAPE, "turn": TURN, "cutG": CUT_G, "cutB": CUT_B, "box": BOX, "word": d,
                "wordX": round(wx, 1), "width": round(wx + ww, 1), "scale": K}
        Path(js_path).write_text("// Собрано docs/brand/logo-kit/build.py, руками не править.\n"
                                 f"const logoPaths = {json.dumps(data)};\nexport default logoPaths;\n", encoding="utf-8")
    print("ok", len(files), "files, word width", round(ww))


if __name__ == "__main__":
    main(*sys.argv[1:4])
