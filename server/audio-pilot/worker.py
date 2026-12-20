"""Single writer. SQLite is a disposable local embedding cache, not the app database."""
import fcntl
import json
import os
from pathlib import Path
import re
import sqlite3
import subprocess
import sys
import time

import build
from build import np

MAX_ID = 2147483648


def database(path):
    db = sqlite3.connect(path)
    db.executescript("""
        CREATE TABLE IF NOT EXISTS tracks (
          id TEXT PRIMARY KEY, language TEXT NOT NULL, vector BLOB NOT NULL,
          pairs TEXT NOT NULL DEFAULT '[]', dirty INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS by_language ON tracks(language);
        CREATE INDEX IF NOT EXISTS unpublished ON tracks(dirty) WHERE dirty=1;
        CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value INTEGER NOT NULL);
    """)
    return db


def best(pairs):
    return sorted(pairs, key=lambda p: (-p[1], p[0]))[:30]


def extend(db, language, additions):
    """Compare only fresh vectors to their language, updating both ends of each edge."""
    if not additions:
        return
    ids = list(additions)
    matrix = np.stack(list(additions.values())).astype('<f4')
    db.executemany("INSERT INTO tracks(id,language,vector) VALUES(?,?,?)",
                   [(key, language, v.tobytes()) for key, v in zip(ids, matrix)])
    incoming = {key: [] for key in ids}
    cursor = db.execute("SELECT id,vector,pairs FROM tracks WHERE language=?", (language,))
    while block := cursor.fetchmany(512):
        vectors = np.stack([np.frombuffer(row[1], dtype='<f4') for row in block])
        scores = np.clip(vectors @ matrix.T, -1, 1)
        updates = []
        for (key, _, stored), row in zip(block, scores):
            if key in incoming:
                continue
            hits = np.flatnonzero(row >= .8)
            if not len(hits):
                continue
            previous = json.loads(stored)
            candidates = []
            for j in hits:
                score = round(float(row[j]), 6)
                candidates.append([ids[j], score])
                incoming[ids[j]].append([key, score])
            pairs = best(previous + candidates)
            if pairs != previous:
                updates.append((json.dumps(pairs), key))
        for i, (key, _, _) in enumerate(block):
            if key in incoming:
                incoming[key] = best(incoming[key] + [
                    [ids[j], round(float(scores[i, j]), 6)]
                    for j in np.flatnonzero(scores[i] >= .8) if ids[j] != key])
        for key in ids:
            incoming[key] = best(incoming[key])
        db.executemany("UPDATE tracks SET pairs=?,dirty=1 WHERE id=?", updates)
    db.executemany("UPDATE tracks SET pairs=?,dirty=1 WHERE id=?",
                   [(json.dumps(pairs), key) for key, pairs in incoming.items() if pairs])


def publish(db, folder):
    # A crash after the SQLite commit leaves dirty rows for the next run.
    folder.mkdir(exist_ok=True)
    while rows := db.execute("SELECT id,pairs FROM tracks WHERE dirty=1 LIMIT 500").fetchall():
        for key, pairs in rows:
            temp = folder / (key + '.partial')
            temp.write_text('{"version":1,"songs":{"' + key + '":' + pairs + '}}')
            temp.chmod(0o640)
            temp.replace(folder / (key + '.json'))
        with db:
            db.executemany("UPDATE tracks SET dirty=0 WHERE id=?", [(key,) for key, _ in rows])


def page(direction, cursor):
    env = os.environ.copy()
    if 'CREDENTIALS_DIRECTORY' in env:
        env['DATABASE_URL'] = (Path(env['CREDENTIALS_DIRECTORY']) / 'database-url').read_text().strip()
    result = subprocess.run(['node', 'dist/scripts/audio-catalog.js', direction, str(cursor)],
                            capture_output=True, timeout=45, check=True, env=env,
                            cwd=env.get("CATALOG_SERVER"))
    return json.loads(result.stdout)


def batch(db, encode, now):
    state = dict(db.execute("SELECT key,value FROM state"))
    high = state.get('high')
    older = state.get('older', MAX_ID)
    fresh = page('new', high) if high is not None else []
    if fresh:
        state['high'] = fresh[-1]['cursor']
    if not older and now >= state.get('next_scan', 0):
        older = MAX_ID
    history = page('older', older) if older and len(fresh) < 100 else []
    if history:
        state.setdefault('high', history[0]['cursor'])
        state['older'] = history[-1]['cursor']
    elif older and len(fresh) < 100:
        state.update(older=0, next_scan=now + 86400)
    groups = {}
    failed = skipped = 0
    seen = set()
    for row in fresh + history:
        key, lang = row['id'], row.get('language')
        if key in seen or db.execute('SELECT 1 FROM tracks WHERE id=?', (key,)).fetchone():
            continue
        seen.add(key)
        if (not re.fullmatch(r'[A-Za-z0-9_-]{1,64}', key) or not lang or lang == 'unknown'
                or not row.get('url') or not row.get('duration')):
            skipped += 1
            continue
        try:
            vector = encode(row)
        except Exception:
            failed += 1
            continue
        groups.setdefault(lang, {})[key] = vector
    if failed >= 10 and not groups and not skipped:
        raise RuntimeError('No successful encodings; retaining cursor')
    with db:
        for lang, items in groups.items():
            extend(db, lang, items)
        db.executemany('INSERT OR REPLACE INTO state VALUES(?,?)', state.items())
    total = db.execute('SELECT COUNT(*) FROM tracks').fetchone()[0]
    print(f"new={len(fresh)} history={len(history)} skipped={skipped} failed={failed} encoded={total}",
          flush=True)
    return bool(history or fresh)


def run(root, folder):
    with (root / 'worker.lock').open('w') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        db = database(root / 'vectors.sqlite')
        encoder = None

        def encode(row):
            nonlocal encoder
            if encoder is None:
                encoder = build.Encoder(root)
            return encoder.song(row)

        publish(db, folder)
        while True:
            busy = batch(db, encode, int(time.time()))
            publish(db, folder)
            time.sleep(1 if busy else 300)


if __name__ == '__main__':
    os.umask(0o027)
    run(*map(Path, sys.argv[1:]))
