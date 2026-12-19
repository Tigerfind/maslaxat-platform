"""lex.uz → backend/api/data/laws.jsonl.gz (одна строка = одна статья закона).

НЕ запускать без письменного разрешения владельца lex.uz: docs/LEGAL_KNOWLEDGE.md.

Запуск (нужен lxml; больше часа из-за паузы 20 с между запросами):
    LEXBASE_ROOT=~/lexbase python3 build.py            # скачать недостающее и собрать
    LEXBASE_ROOT=~/lexbase python3 build.py --refresh  # перекачать всё (обновление законов)
Сервер сам загрузит новый файл в Postgres при следующем старте (services/lawBase.js).

fetch.py, parse.py и список актов взяты из Farmonix (services/lexbase).
"""
import csv
import datetime as dt
import gzip
import json
import sys
from pathlib import Path

import fetch
import parse

HERE = Path(__file__).parent
OUT = HERE.parents[1] / 'data' / 'laws.jsonl.gz'


def in_force(editions):
    """Последняя редакция, которая уже действует: lex.uz показывает и будущие."""
    today = dt.date.today()
    past = [e for e in editions if dt.datetime.strptime(e, '%d.%m.%Y').date() <= today]
    return past[0] if past else ''


def main():
    refresh = '--refresh' in sys.argv
    rows, failed = [], []
    for act in csv.DictReader(open(HERE / 'acts.csv', encoding='utf-8')):
        doc_id = int(act['ru'] or 0)
        if not doc_id:
            failed.append((act['act_key'], 'нет русского текста'))
            continue
        if refresh or not fetch.raw_path(doc_id).exists():
            got = fetch.fetch(doc_id)
            if got.status != 200:
                failed.append((act['act_key'], f'HTTP {got.status}'))
                if not fetch.raw_path(doc_id).exists():
                    continue
        doc = parse.parse(fetch.read_raw(doc_id))
        is_code = act['act_key'].startswith('code.')
        for u in doc.units:
            if u.kind in ('preamble', 'doc') or not u.number or not (u.text or u.title):
                continue
            rows.append({
                'act': act['act_key'], 'code': act['short'] if is_code else '',
                'law': act['title_ru'] if is_code else (doc.title or act['title_ru']),
                'kind': u.kind, 'num': u.number, 'title': u.title, 'text': u.text,
                'path': ' / '.join(u.path), 'active': u.status == 'active',
                'url': f'https://lex.uz/ru/docs/{doc_id}' + (f'#{u.head_eid}' if u.head_eid else ''),
                'edition': in_force(doc.editions),
            })
    OUT.parent.mkdir(parents=True, exist_ok=True)
    # mtime=0: одинаковые законы дают одинаковый файл, и сервер не перезагружает базу зря
    with open(OUT, 'wb') as raw, gzip.GzipFile(fileobj=raw, mode='wb', mtime=0) as gz:
        for r in rows:
            gz.write((json.dumps(r, ensure_ascii=False) + '\n').encode())
    print(f'{len(rows)} статей, {len({r["act"] for r in rows})} актов, {OUT.stat().st_size / 1e6:.1f} МБ')
    for f in failed:
        print('пропущен:', *f)


main()
