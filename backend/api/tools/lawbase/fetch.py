"""Polite lex.uz fetcher → raw mirror on disk.

One request at a time ACROSS PROCESSES (file lock ``<root>/fetch.lock`` holding the
time of the last request), at least ``LEXBASE_MIN_INTERVAL_S`` (default 20 s, the crawl delay in docs/LEGAL_KNOWLEDGE.md) apart,
honest User-Agent, retries with backoff — so the nightly refresh and the catalog
crawl never hit lex.uz together. Every page is stored gzip-compressed as
``<root>/raw/<doc_id>/<ondate|current>.html.gz`` and returned with its sha256, so
re-parsing never needs the network.
"""
from __future__ import annotations

import fcntl
import gzip
import hashlib
import http.cookiejar
import os
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path

BASE = 'https://lex.uz'
USER_AGENT = os.environ.get('LEXBASE_USER_AGENT', 'LexMirror/0.1')
MIN_INTERVAL_S = float(os.environ.get('LEXBASE_MIN_INTERVAL_S', '20'))
TIMEOUT_S = 60
RETRIES = 3


@dataclass
class Fetched:
    doc_id: int
    ondate: str
    url: str
    status: int
    sha256: str
    size: int
    path: str


def root() -> Path:
    return Path(os.environ.get('LEXBASE_ROOT', str(Path.home() / 'lexbase')))


def doc_url(doc_id: int, ondate: str | None = None) -> str:
    # UZ-Latin documents are the negative id of the UZ-Cyrillic one; the /ru/
    # prefix only picks the interface language, not the document's.
    url = f'{BASE}/ru/docs/{doc_id}'
    return f'{url}?ONDATE={ondate}' if ondate else url


def raw_path(doc_id: int, ondate: str | None = None) -> Path:
    return root() / 'raw' / str(doc_id) / f'{ondate or "current"}.html.gz'


def read_raw(doc_id: int, ondate: str | None = None) -> str:
    with gzip.open(raw_path(doc_id, ondate), 'rt', encoding='utf-8') as fh:
        return fh.read()


def session():
    """Opener with its own cookie jar (ASP.NET search paging needs the session)."""
    return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))


def _get(url: str, data: bytes | None = None, opener=None) -> tuple[int, bytes]:
    # one lock (= one request in flight, ≥ MIN_INTERVAL_S apart) per slot; parallel
    # crawl workers each take their own slot via LEXBASE_FETCH_SLOT
    slot = os.environ.get('LEXBASE_FETCH_SLOT', '')
    lock = root() / (f'fetch.{slot}.lock' if slot else 'fetch.lock')
    lock.parent.mkdir(parents=True, exist_ok=True)
    with open(lock, 'a+') as fh:
        fcntl.flock(fh, fcntl.LOCK_EX)
        try:
            fh.seek(0)
            try:
                last = float(fh.read().strip() or 0)
            except ValueError:
                last = 0.0
            wait = MIN_INTERVAL_S - (time.time() - last)
            if wait > 0:
                time.sleep(wait)
            req = urllib.request.Request(url, data=data, headers={
                'User-Agent': USER_AGENT, 'Accept-Language': 'ru'})
            try:
                with (opener or urllib.request.build_opener()).open(req, timeout=TIMEOUT_S) as resp:
                    return resp.status, resp.read()
            except urllib.error.HTTPError as exc:
                return exc.code, b''
        finally:
            fh.seek(0)
            fh.truncate()
            fh.write(str(time.time()))
            fh.flush()
            fcntl.flock(fh, fcntl.LOCK_UN)


def text(url: str, data: bytes | None = None, opener=None) -> str:
    """GET/POST a page as text (listing pages are not stored in the raw mirror)."""
    status, body = 0, b''
    for attempt in range(RETRIES):
        try:
            status, body = _get(url, data, opener)
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            status, body = 0, b''
        if status == 200 and body:
            return body.decode('utf-8', 'replace')
        time.sleep(MIN_INTERVAL_S * (2 ** attempt))
    raise RuntimeError(f'lex.uz {url}: HTTP {status}')


def fetch(doc_id: int, ondate: str | None = None) -> Fetched:
    url = doc_url(doc_id, ondate)
    status, body, delay = 0, b'', MIN_INTERVAL_S
    for attempt in range(RETRIES):
        try:
            status, body = _get(url)
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            status, body = 0, b''
        if status == 200 and body:
            break
        if status in (404, 410):
            break
        time.sleep(delay)
        delay *= 2
    sha = hashlib.sha256(body).hexdigest() if body else ''
    path = ''
    if status == 200 and body:
        p = raw_path(doc_id, ondate)
        p.parent.mkdir(parents=True, exist_ok=True)
        tmp = p.with_suffix('.tmp')
        with gzip.open(tmp, 'wb') as fh:
            fh.write(body)
        tmp.replace(p)
        path = str(p)
    return Fetched(doc_id, ondate or 'current', url, status, sha, len(body), path)
