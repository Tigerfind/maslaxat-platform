import sys
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
font, out = sys.argv[1], sys.argv[2]
f = TTFont(font); gs = f.getGlyphSet(); cmap = f.getBestCmap(); upm = f['head'].unitsPerEm
def word(text, size, x0, base):
    s = size/upm; x = 0; d = ''
    for ch in text:
        g = cmap[ord(ch)]; p = SVGPathPen(gs)
        gs[g].draw(TransformPen(p, (s, 0, 0, -s, x0 + x*s, base))); d += p.getCommands(); x += gs[g].width
    return d, x*s
R = '<rect x="72" y="72" width="112" height="112" rx="12"'
def mark(g, b, sw=16, gap=5, uid='a'):
    if not gap:
        return f'<g fill="none" stroke-width="{sw}" stroke-linejoin="round">{R} stroke="{g}"/>{R} transform="rotate(45 128 128)" stroke="{b}"/></g>'
    w = sw + 2*gap
    return f'''<defs><mask id="g{uid}" maskUnits="userSpaceOnUse" x="0" y="0" width="256" height="256"><rect width="256" height="256" fill="#fff"/><path d="M122.8 54L86.8 90M166 86.8L202 122.8M169.2 166L133.2 202M54 133.2L90 169.2" fill="none" stroke="#000" stroke-width="{w}"/></mask>
<mask id="b{uid}" maskUnits="userSpaceOnUse" x="0" y="0" width="256" height="256"><rect width="256" height="256" fill="#fff"/><path d="M129 72H173M184 129V173M127 184H83M72 127V83" fill="none" stroke="#000" stroke-width="{w}"/></mask></defs>
<g fill="none" stroke-width="{sw}" stroke-linejoin="round">{R} stroke="{g}" mask="url(#g{uid})"/><g mask="url(#b{uid})">{R} transform="rotate(45 128 128)" stroke="{b}"/></g></g>'''
G, B, L, BD = '#1F1E1C', '#8A623C', '#F7F5F1', '#C39262'
wd, ww = word('eMaslaXat', 150, 0, 182)
def lockup(g, b, uid):
    return f'<g transform="translate(-36 0)">{mark(g, b, uid=uid)}</g><path transform="translate(204 0)" d="{wd}" fill="{g}"/>', 204 + ww + 12
lk, lw = lockup(G, B, 'l')
open(out+'/uzel-mark.svg','w').write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">{mark(G,B)}</svg>')
open(out+'/uzel-lockup.svg','w').write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {lw:.0f} 256">{lk}</svg>')
lkd, _ = lockup(L, BD, 'd')
def tile(x, y, bg, g, b, uid, st=''):
    return f'<g transform="translate({x} {y})"><rect x="8" y="8" width="240" height="240" rx="44" fill="{bg}" {st}/><g transform="translate(-19 -19) scale(1.15)">{mark(g,b,uid=uid)}</g></g>'
def small(x, y, px, uid):
    sw, gap = (16, 5) if px >= 48 else (22, 0)
    return f'<g transform="translate({x} {y}) scale({px/176})"><g transform="translate(-40 -40)">{mark(G,B,sw,gap,uid)}</g></g>'
board = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900"><rect width="1600" height="900" fill="#fff"/>
<rect x="40" y="40" width="740" height="330" rx="16" fill="{L}"/><g transform="translate(100 105) scale(.62)">{lk}</g>
<rect x="820" y="40" width="740" height="330" rx="16" fill="{G}"/><g transform="translate(880 105) scale(.62)">{lkd}</g>
{tile(40, 420, L, G, B, 't1', 'stroke="#E6E1D9"')}{tile(320, 420, G, L, BD, 't2')}{tile(600, 420, B, '#FFFFFF', G, 't3')}
{small(900, 440, 96, 's1')}{small(1040, 472, 64, 's2')}{small(1150, 488, 48, 's3')}{small(1240, 504, 32, 's4')}{small(1310, 520, 16, 's5')}
<g transform="translate(900 640) scale(.16)">{lockup(G,B,'h')[0]}</g>
<g transform="translate(40 720) scale(.5)"><g transform="translate(-36 0)">{mark(G,G,uid='m')}</g><path transform="translate(204 0)" d="{wd}" fill="{G}"/></g>
</svg>'''
open(out+'/board.svg','w').write(board)
