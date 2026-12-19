#!/usr/bin/env python3
"""Методики практик → data/methods.jsonl.gz.

Источник — библиотека Farmonix (services/legal_brain): Golden Brain, 33 практики, общий
процессуальный слой и разбор договоров. Нарезку делает её же chunk.py.

    git -C <farmonx> archive origin/main services/legal_brain | tar -x -C /tmp/lb
    python3 tools/lawbase/methods.py /tmp/lb
"""
import gzip
import importlib
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, sys.argv[1])
brain = importlib.import_module('services.legal_brain')
chunk = importlib.import_module('services.legal_brain.chunk')
OUT = Path(__file__).resolve().parents[2] / 'data' / 'methods.jsonl.gz'


def clean(text):
    """Места под позицию юрфирмы: оставляем рыночный ориентир, ключи настроек убираем."""
    text = re.sub(r'\{\{позиция_фирмы:?\s*([^{}]*)\}\}', lambda m: m[1] if ' ' in m[1].strip() or '%' in m[1] else '', text)
    return re.sub(r'\A---\n.*?\n---\n', '', text, flags=re.S).strip()


rows = [{'practice': c.practice, 'file': c.file, 'section': c.section, 'text': clean(c.text)} for c in chunk.chunks()]
cores = [brain.LIBRARY / 'golden-brain'] + sorted(p for p in (brain.LIBRARY / 'practices').iterdir() if p.is_dir())
for folder in cores:
    rows.append({'practice': folder.name, 'file': 'SKILL.md', 'section': chunk.practice_title(folder.name),
                 'text': clean((folder / 'SKILL.md').read_text(encoding='utf-8'))})

with gzip.GzipFile(OUT, 'wb', mtime=0) as f:   # mtime=0: одинаковые данные → одинаковый файл
    f.write('\n'.join(json.dumps(r, ensure_ascii=False) for r in rows).encode())
print(len(rows), 'кусков,', len(cores) - 1, 'практик,', OUT.stat().st_size // 1024, 'КБ')
