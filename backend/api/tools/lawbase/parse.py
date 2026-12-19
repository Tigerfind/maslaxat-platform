"""lex.uz document HTML → ParsedDoc (metadata + ordered units).

Pure function of the HTML (no network, no DB) so it can be re-run over the raw
mirror at any time. Only the inner ``div[id]`` of each ``lx_elem`` is read as
text: the UI spans next to it («Предложения по документу», «Прослушать аудио»)
and the hidden editorial blocks never leak into article text. Editorial notes
and ОКОЗ codes are kept as metadata of the unit they follow.
"""
from __future__ import annotations

import html as _html
import re
from dataclasses import dataclass, field

import lxml.html

# An annex («ПРИЛОЖЕНИЕ № 1 к …», «1-ИЛОВА») starts with a banner, then its own title
# (ACT_FORM / ACT_TITLE_APPL); its body is points even in an act made of articles.
ANNEX_KINDS = ('APPL_BANNER_LANDSCAPE_TITLE', 'APPL_BANNER_PORTRAIT_TITLE')
CONTENT_KINDS = ('ACT_FORM', 'ACT_TITLE', 'TEXT_HEADER_DEFAULT', 'CLAUSE_DEFAULT', 'ACT_TEXT',
                 'BY_DEFAULT', 'TABLE_STD', 'ACT_TITLE_APPL') + ANNEX_KINDS
_ANNEX_NO = re.compile(r'№\s*(\d+)|(\d+)\s*-\s*(?:ИЛОВА|ilova)', re.I)
NOTE_KINDS = ('COMMENT', 'CHANGES_ORIGINS', 'INDEXES_ON_REF')

_SUP = '⁣'  # invisible separator used as a superscript marker while parsing
_SUPERSCRIPT = str.maketrans('0123456789', '⁰¹²³⁴⁵⁶⁷⁸⁹')

# «Статья 385¹. Срок…», «385¹-модда. …», «201-modda. …», «Article 5. …»
_NUM = rf'(\d{{1,4}})(?:{_SUP}(\d{{1,3}}){_SUP})?(?:-(\d{{1,3}}))?'
ARTICLE_RES = (
    re.compile(rf'^\s*Статья\s+{_NUM}\s*\.?\s*(.*)$', re.S),
    re.compile(rf'^\s*{_NUM}\s*-\s*(?:модда|modda)\w*\s*\.?\s*(.*)$', re.S | re.I),
    re.compile(rf'^\s*Article\s+{_NUM}\s*\.?\s*(.*)$', re.S | re.I),
)
# An excluded article's heading is ONLY the marker («Статья 386. Исключена»); a title
# that merely contains the word («Исключение из жилищного фонда») is a real article.
_EXCLUDED = re.compile(r'^\W*(?:исключен\w*|утратил\w*\s+силу|chiqarib\s+tashlan\w*'
                       r'|чиқариб\s+ташлан\w*|o[ʻ‘’\']?z\s+kuchini\s+yo[ʻ‘’\']?qotgan\w*'
                       r'|ўз\s+кучини\s+йўқотган\w*|excluded|repealed|deleted)\W*$', re.I)
_POINT = re.compile(r'^\s*(\d{1,3}(?:\.\d{1,3}){0,3})\s*[.)]\s+\S')
_HEADER_LEVELS = (
    ('part', re.compile(r'^\s*(?:ЧАСТЬ|ҚИСМ|QISM|PART)\b', re.I)),
    ('section', re.compile(r'^\s*(?:РАЗДЕЛ|БЎЛИМ|BO[ʻ‘’\']?LIM|SECTION)\b', re.I)),
    ('subsection', re.compile(r'^\s*(?:ПОДРАЗДЕЛ|КИЧИК\s+БЎЛИМ|KICHIK\s+BO)', re.I)),
    ('chapter', re.compile(r'^\s*(?:ГЛАВА|БОБ|BOB|CHAPTER)\b|^\s*\d+\s*-\s*(?:боб|bob)\b', re.I)),
    ('paragraph', re.compile(r'^\s*§')),
)
_OKOZ = re.compile(r'\b\d{2}\.\d{2}\.\d{2}\.\d{2}\b')
_ONDATE = re.compile(r'ONDATE=(\d{2}\.\d{2}\.\d{4})')
_DOC_LINK = re.compile(r'/(?:ru|uz|oz|en)/docs/(-?\d+)')
_LANG_TITLES = {'На русском': 'ru', 'Ўзбекча': 'uz', "O'zbekcha": 'uzl', 'Oʻzbekcha': 'uzl',
                'English': 'en', 'На английском': 'en'}
_DATE = re.compile(r'(\d{2})\.(\d{2})\.(\d{4})')


@dataclass
class Element:
    eid: int
    kind: str
    text: str           # display text (superscripts as ¹²³)
    marked: str = ''    # text with superscript markers, for number parsing


@dataclass
class Note:
    kind: str           # COMMENT | CHANGES_ORIGINS | INDEXES_ON_REF
    text: str
    links: list = field(default_factory=list)   # lex.uz doc ids referenced
    after_eid: int | None = None


@dataclass
class Unit:
    kind: str           # article | point | preamble | doc
    number: str         # «130», «385-1», «2.1»; '' for preamble/doc
    head_eid: int | None = None  # lex.uz element id of the heading (permalink anchor)
    title: str = ''
    status: str = 'active'   # active | excluded
    path: list = field(default_factory=list)    # enclosing headers, outermost first
    paragraphs: list = field(default_factory=list)  # [(eid, text)]
    okoz: list = field(default_factory=list)
    notes: list = field(default_factory=list)   # [Note]

    @property
    def text(self) -> str:
        return '\n'.join(t for _, t in self.paragraphs if t)

    @property
    def eids(self) -> list:
        return [e for e, _ in self.paragraphs]


@dataclass
class ParsedDoc:
    title: str = ''
    adopted: str = ''        # dd.mm.yyyy from <title>
    effective: str = ''      # «Дата вступления в силу»
    header: str = ''         # raw docHeader text (status warnings live here)
    editions: list = field(default_factory=list)   # ['12.09.2026', …] newest first
    lang_links: dict = field(default_factory=dict)  # {'ru': 6257291, 'uz': …, 'uzl': …}
    elements: list = field(default_factory=list)
    notes: list = field(default_factory=list)
    units: list = field(default_factory=list)
    toc_articles: list = field(default_factory=list)  # article numbers from the side menu


def article_number(marked: str):
    """(number, rest) for an article heading, else None. «385⁽¹⁾» → «385-1»."""
    for rx in ARTICLE_RES:
        m = rx.match(marked)
        if m:
            base, sup, dash, rest = m.groups()
            extra = sup or dash
            return (f'{base}-{extra}' if extra else base), rest.strip()
    return None


def _classes(el) -> list:
    return (el.get('class') or '').split()


def _marked_text(node) -> str:
    """Text of ``node`` with <sup>n</sup> wrapped in markers (node is a copy)."""
    for sup in node.iter('sup'):
        # lex.uz often puts the heading's dot inside: «285<sup>1.</sup>»
        m = re.match(r'\s*(\d+)(.*)$', sup.text_content() or '', re.S)
        for child in list(sup):
            sup.remove(child)
        sup.text = f'{_SUP}{m.group(1)}{_SUP}{m.group(2)}' if m else (sup.text or '')
    for br in node.iter('br'):
        br.tail = '\n' + (br.tail or '')
    # tables: one line per row, cells joined by « | » (rates tables are whole points)
    for cell in node.iter('td', 'th'):
        cell.tail = '\ue000' + (cell.tail or '')
    for row in node.iter('tr'):
        row.tail = '\n' + (row.tail or '')
    text = re.sub(r'[ \t\xa0]+', ' ', node.text_content())
    if '\ue000' in text:
        text = '\n'.join(' | '.join(c.strip() for c in line.split('\ue000') if c.strip())
                         for line in text.split('\n'))
        text = re.sub(r'\n{2,}', '\n', text)
    return text.strip()


def _display(marked: str) -> str:
    return re.sub(f'{_SUP}([^{_SUP}]*){_SUP}', lambda m: m.group(1).translate(_SUPERSCRIPT), marked)


def _inner(el):
    for child in el:
        if child.tag == 'div' and child.get('id') and re.fullmatch(r'-?\d+', child.get('id')):
            return child
    return None


def _header_level(text: str) -> str:
    for level, rx in _HEADER_LEVELS:
        if rx.match(text):
            return level
    return 'other'


def parse(html_text: str) -> ParsedDoc:
    doc = ParsedDoc()
    root = lxml.html.fromstring(html_text)

    t = root.find('.//title')
    if t is not None:
        raw = re.sub(r'\s+', ' ', (t.text_content() or '').replace('\xa0', ' ')).strip()
        m = re.match(r'^(\d{2}\.\d{2}\.\d{4})\.?\s*(.*)$', raw)
        doc.adopted, doc.title = (m.group(1), m.group(2)) if m else ('', raw)

    head = root.find_class('docHeader')
    if head:
        doc.header = re.sub(r'\s+', ' ', head[0].text_content()).strip()[:2000]
        m = re.search(r'Дата вступления в силу\s*(\d{2}\.\d{2}\.\d{4})', doc.header)
        doc.effective = m.group(1) if m else ''

    seen = set()
    for d in root.find_class('lx_date_link'):
        m = _ONDATE.search(d.get('onclick') or '')
        if m and m.group(1) not in seen:
            seen.add(m.group(1))
            doc.editions.append(m.group(1))

    for d in root.find_class('docContentHeader__item-link'):
        lang = _LANG_TITLES.get((d.get('title') or '').strip())
        if not lang or lang in doc.lang_links:
            continue
        m = _DOC_LINK.search(d.get('onclick') or '')
        doc.lang_links[lang] = int(m.group(1)) if m else None  # None = this document

    for a in root.find_class('search-text'):
        # the side menu writes «Статья 385¹» as plain «Статья 385 1 .»
        marked = re.sub(r'^(\s*Статья\s+\d+)\s+(\d{1,3})\s*\.', rf'\1{_SUP}\2{_SUP}.',
                        _marked_text(_copy(a)))
        marked = re.sub(r'^(\s*\d+)\s+(\d{1,3})(\s*-\s*(?:модда|modda))', rf'\1{_SUP}\2{_SUP}\3',
                        marked, flags=re.I)
        num = article_number(marked)
        if num:
            doc.toc_articles.append(num[0])

    last_eid = None
    for el in root.iter('div'):
        cls = _classes(el)
        if not cls:
            continue
        kind = cls[0]
        if kind in CONTENT_KINDS and 'lx_elem' in cls:
            inner = _inner(el)
            if inner is None:
                continue
            marked = _marked_text(_copy(inner))
            eid = int(inner.get('id'))
            doc.elements.append(Element(eid, kind, _display(marked), marked))
            last_eid = eid
        elif kind in NOTE_KINDS and 'lx_no_select' in cls:
            body = [c for c in el if c.tag == 'div' and 'COMMENTLEXUZ' not in _classes(c)]
            text = ' '.join(re.sub(r'\s+', ' ', c.text_content()).strip() for c in body).strip()
            links = sorted({int(x) for x in _DOC_LINK.findall(_html.unescape(lxml.html.tostring(
                el, encoding='unicode')))})
            doc.notes.append(Note(kind, text, links, last_eid))

    doc.units = build_units(doc)
    return doc


def _copy(node):
    return lxml.html.fromstring(lxml.html.tostring(node, encoding='unicode'))


def annex_number(heading: str) -> str:
    """«ПРИЛОЖЕНИЕ № 2 к …» → «2», «3-ИЛОВА» → «3», a single «ПРИЛОЖЕНИЕ» → ''."""
    m = _ANNEX_NO.search(heading or '')
    return (m.group(1) or m.group(2)) if m else ''


def _is_article(e) -> bool:
    return e.kind in ('CLAUSE_DEFAULT', 'TEXT_HEADER_DEFAULT') and bool(article_number(e.marked))


def build_units(doc: ParsedDoc) -> list:
    """Group elements into units: articles if the act has «Статья N», else points.
    Annexes are cut off the last article: their units are points whose path starts
    with the annex heading and whose title is the annex title."""
    main = [e for e in doc.elements[:next((i for i, e in enumerate(doc.elements)
                                           if e.kind in ANNEX_KINDS), len(doc.elements))]]
    # treaties (ICSID, BITs) put a bare «Статья 1» in a section header, codes in a clause
    has_articles = any(_is_article(e) for e in main)
    units, path = [], {}
    order = ['annex'] + [lv for lv, _ in _HEADER_LEVELS] + ['other']
    current = Unit('preamble', '')
    by_eid = {}
    annex = None      # {'banner': str, 'title': [str]} inside an annex

    def flush(u):
        if u.paragraphs or u.kind == 'article':
            units.append(u)

    def here():
        return [path[lv] for lv in order if lv in path]

    def annex_title():
        return ' '.join(' '.join(annex['title']).split())

    for e in doc.elements:
        if e.kind in ANNEX_KINDS:
            flush(current)
            annex = {'banner': ' '.join(e.text.split()), 'title': []}
            path = {'annex': annex['banner']}
            current = Unit('point', '', e.eid, '', 'active', here())
        elif annex is not None and e.kind in ('ACT_FORM', 'ACT_TITLE', 'ACT_TITLE_APPL') \
                and not current.paragraphs and not current.number:
            annex['title'].append(e.text)
            path['annex'] = f"{annex['banner']}. {annex_title()}"
            current.title, current.path = annex_title(), here()
        elif e.kind in ('ACT_FORM', 'ACT_TITLE', 'ACT_TITLE_APPL'):
            current.paragraphs.append((e.eid, e.text))
        elif e.kind == 'TEXT_HEADER_DEFAULT' and not (annex is None and has_articles and _is_article(e)):
            heading = ' '.join(e.text.split())
            level = _header_level(heading)
            for lv in order[order.index(level):]:
                path.pop(lv, None)
            path[level] = heading
        elif e.kind == 'CLAUSE_DEFAULT' and annex is not None and article_number(e.marked):
            flush(current)                          # an article of an annexed text (treaty, charter)
            number, rest = article_number(e.marked)
            current = Unit('point', number, e.eid, _display(rest) or annex_title(), 'active', here())
        elif has_articles and _is_article(e):
            flush(current)
            number, rest = article_number(e.marked)
            current = Unit('article', number, e.eid, _display(rest),
                           'excluded' if _EXCLUDED.match(_display(rest)) else 'active', here())
        elif e.kind in ('ACT_TEXT', 'CLAUSE_DEFAULT', 'BY_DEFAULT', 'TABLE_STD'):
            if not e.text:
                by_eid[e.eid] = current
                continue
            points = annex is not None or not has_articles
            # inside an annex a table row or a <br> line may open a point («2. С подаваемых в
            # экономические суды…» is a row of the госпошлина rates table)
            for line in (e.text.split('\n') if annex is not None else [e.text]):
                m = _POINT.match(line) if points else None
                if m and (current.kind != 'point' or not current.number.startswith(m.group(1) + '.')):
                    flush(current)
                    current = Unit('point', m.group(1), e.eid, annex_title() if annex else '',
                                   'active', here())
                if current.paragraphs and current.paragraphs[-1][0] == e.eid:
                    current.paragraphs[-1] = (e.eid, f'{current.paragraphs[-1][1]}\n{line}')
                else:
                    current.paragraphs.append((e.eid, line))
        by_eid[e.eid] = current
    flush(current)

    for n in doc.notes:
        u = by_eid.get(n.after_eid)
        if u is None:
            continue
        if n.kind == 'INDEXES_ON_REF':
            u.okoz.extend(c for c in _OKOZ.findall(n.text) if c not in u.okoz)
        else:
            u.notes.append(n)
    if not units:
        units.append(Unit('doc', ''))
    return units
