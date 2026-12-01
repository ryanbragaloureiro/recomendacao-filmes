"""Cartazes auxiliares do TMDB: os dados das fichas continuam vindo do MySQL."""
from __future__ import annotations
import json
import os
import threading
import time
import urllib.request
from pathlib import Path
from functools import lru_cache
from queue import Queue, Full

ROOT = Path(__file__).resolve().parent
CACHE = Path(os.getenv('MEDIA_CACHE_DIR', str(ROOT / 'static' / 'posters')))
_locks: dict[str, threading.Lock] = {}
_guard = threading.Lock()
_failed: dict[str, float] = {}
_cache_queue: Queue = Queue(maxsize=96)
_pending: set[str] = set()
_workers_started = False


@lru_cache(maxsize=1)
def manifest() -> dict:
    path = ROOT / 'static' / 'data' / 'midia.json'
    return json.loads(path.read_text(encoding='utf-8')) if path.exists() else {}


def enriquecer(movie: dict) -> dict:
    mid = str(movie['id_filme'])
    media = manifest().get(mid, {})
    movie['poster_url'] = f'/media/poster/{mid}' if media.get('poster') else '/poster-placeholder.svg'
    movie['backdrop_url'] = f'/media/backdrop/{mid}' if media.get('backdrop') else movie['poster_url']
    return movie


def imagem_disponivel(movie_id: int, tipo: str) -> tuple[Path | None, str | None]:
    """Retorna cache ou URL pública sem bloquear os endpoints SQL por downloads."""
    path = manifest().get(str(movie_id), {}).get(tipo)
    if not path or not path.startswith('/') or '..' in path:
        return None, None
    target = CACHE / f'{tipo}-{movie_id}.jpg'
    if target.exists():
        return target, None
    _agendar_cache(movie_id, tipo)
    size = 'w342' if tipo == 'poster' else 'w1280'
    return None, 'https://image.tmdb.org/t/p/' + size + path


def _cache_worker():
    while True:
        movie_id, tipo = _cache_queue.get()
        try:
            caminho_imagem(movie_id, tipo)
        finally:
            with _guard:
                _pending.discard(f'{tipo}-{movie_id}')
            _cache_queue.task_done()


def _agendar_cache(movie_id: int, tipo: str):
    global _workers_started
    key = f'{tipo}-{movie_id}'
    with _guard:
        if not _workers_started:
            for i in range(6):
                threading.Thread(target=_cache_worker, name=f'cartazes-{i}', daemon=True).start()
            _workers_started = True
        if key in _pending or _failed.get(key, 0) > time.monotonic():
            return
        _pending.add(key)
        try:
            _cache_queue.put_nowait((movie_id, tipo))
        except Full:
            _pending.discard(key)


def caminho_imagem(movie_id: int, tipo: str = 'poster') -> Path | None:
    path = manifest().get(str(movie_id), {}).get(tipo)
    if not path or not path.startswith('/') or '..' in path:
        return None
    target = CACHE / f'{tipo}-{movie_id}.jpg'
    if target.exists():
        return target
    key = f'{tipo}-{movie_id}'
    if _failed.get(key, 0) > time.monotonic():
        return None
    with _guard:
        lock = _locks.setdefault(key, threading.Lock())
    with lock:
        if target.exists():
            return target
        try:
            size = 'w342' if tipo == 'poster' else 'w1280'
            url = 'https://image.tmdb.org/t/p/' + size + path
            req = urllib.request.Request(url, headers={'User-Agent': 'Entreplanos/1.0 (academic project)'})
            with urllib.request.urlopen(req, timeout=8) as response:
                if not response.headers.get('Content-Type', '').startswith('image/'):
                    raise ValueError('Resposta sem imagem')
                content = response.read(8_000_001)
                if len(content) > 8_000_000:
                    raise ValueError('Imagem muito grande')
            CACHE.mkdir(parents=True, exist_ok=True)
            temp = target.with_suffix('.tmp')
            temp.write_bytes(content)
            temp.replace(target)
            return target
        except (OSError, ValueError):
            _failed[key] = time.monotonic() + 60
            return None
