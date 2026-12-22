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


def best(pairs, seed=None, titles=None):
    titles = titles or {}
    seen = {titles.get(seed) or seed}
    result = []
    for pair in sorted(pairs, key=lambda p: (-p[1], p[0])):
        title = titles.get(pair[0]) or pair[0]
        if title in seen:
            continue
        seen.add(title)
        result.append(pair)
        if len(result) == 60:
            break
    return result


def extend(db, language, additions, titles=None, rebuild=False):
    """Compare only fresh vectors to their language, updating both ends of each edge."""
    if not additions:
        return
    floor = .76 if language == 'instrumental' else .8
    ids = list(additions)
    matrix = np.stack(list(additions.values())).astype('<f4')
    if not rebuild:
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
            hits = np.flatnonzero(row >= floor)
            if not len(hits):
                continue
            previous = [] if rebuild else json.loads(stored)
            candidates = []
            for j in hits:
                score = round(float(row[j]), 6)
                candidates.append([ids[j], score])
                incoming[ids[j]].append([key, score])
            if rebuild:
                continue
            pairs = best(previous + candidates, key, titles)
            if pairs != previous:
                updates.append((json.dumps(pairs), key))
        for i, (key, _, _) in enumerate(block):
            if key in incoming:
                incoming[key] = best(incoming[key] + [
                    [ids[j], round(float(scores[i, j]), 6)]
                    for j in np.flatnonzero(scores[i] >= floor) if ids[j] != key], key, titles)
        for key in ids:
            incoming[key] = best(incoming[key], key, titles)
        db.executemany("UPDATE tracks SET pairs=?,dirty=1 WHERE id=?", updates)
    db.executemany("UPDATE tracks SET pairs=?,dirty=1 WHERE id=?",
                   [(json.dumps(pairs), key) for key, pairs in incoming.items() if pairs or rebuild])


class Traits:
    # YAMNet class map: angry, sad, dance, acoustic guitar, exciting, hip hop,
    # rapping, orchestra and soundtrack. The stored embedding is normalized,
    # so these are relative projections, never probabilities or hard labels.
    classes = [275, 272, 269, 138, 274, 212, 31, 179, 265]

    def __init__(self, root):
        model = build.Interpreter(model_path=build.weights(root / "official.tflite",
            "141fba1cdaae842c816f28edc4937e8b4f0af4c8df21862ccc6b52dc567993c3"), num_threads=1)
        head = next(t for t in model.get_tensor_details() if list(t["shape"]) == [521, 1024])
        self.matrix = model.get_tensor(head['index'])[self.classes]
        # Fixed scale measured on 2,048 catalog embeddings. Keep shard generations comparable.
        self.mean = np.array([-2.603, -1.052, -.866, -1.306, -.761, -1.012, -1.228, -1.159, -.724])
        self.std = np.array([.377, .365, .218, .242, .170, .252, .253, .219, .143])

    def __call__(self, blob):
        yam = np.frombuffer(blob, '<f4')[-1024:]
        return np.clip((self.matrix @ yam - self.mean) / self.std, -3, 3).round(3).tolist()


def publish(db, folder, traits=None):
    # A crash after the SQLite commit leaves dirty rows for the next run.
    folder.mkdir(exist_ok=True)
    while rows := db.execute("SELECT id,pairs,vector,language FROM tracks WHERE dirty=1 LIMIT 500").fetchall():
        for key, pairs, vector, language in rows:
            temp = folder / (key + '.partial')
            data = {"version": 1, "songs": {key: json.loads(pairs)}}
            if language == 'instrumental':
                data['instrumental'] = True
            if traits:
                data['traits'] = traits(vector)
            temp.write_text(json.dumps(data, separators=(',', ':')))
            temp.chmod(0o640)
            temp.replace(folder / (key + '.json'))
        with db:
            db.executemany("UPDATE tracks SET dirty=0 WHERE id=?", [(key,) for key, _, _, _ in rows])


def page(direction, cursor):
    env = os.environ.copy()
    if 'CREDENTIALS_DIRECTORY' in env:
        env['DATABASE_URL'] = (Path(env['CREDENTIALS_DIRECTORY']) / 'database-url').read_text().strip()
    result = subprocess.run(['node', 'dist/scripts/audio-catalog.js', direction, str(cursor)],
                            capture_output=True, timeout=45, check=True, env=env,
                            cwd=env.get("CATALOG_SERVER"))
    return json.loads(result.stdout)


def priority_batch(db, pending, now):
    # URLs remain in memory only. An unavailable ranking must not block normal indexing.
    if now >= pending.get('next', 0):
        try:
            rows = page('priority', 0)
            pending['rows'] = [row for row in rows if not db.execute(
                'SELECT 1 FROM tracks WHERE id=?', (row['id'],)).fetchone()]
            pending['next'] = now + 86400
            print(f"Priority queue ready: {len(pending['rows'])} missing tracks", flush=True)
        except (subprocess.SubprocessError, ValueError, OSError):
            print("Priority export unavailable", flush=True)
            pending['next'] = now + 900
    return pending.get('rows', [])[:25]


def batch(db, encode, now, titles=None, pending=None):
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
    priority = priority_batch(db, pending, now) if pending is not None and len(fresh) < 100 else []
    groups = {}
    failed = skipped = scan_failures = scan_successes = scan_skips = 0
    scan_ids = {row["id"] for row in fresh + history}
    seen = set()
    for row in fresh + priority + history:
        key, lang = row['id'], row.get('language')
        if titles is not None and row.get('title'):
            titles[key] = row['title']
        if key in seen or db.execute('SELECT 1 FROM tracks WHERE id=?', (key,)).fetchone():
            continue
        seen.add(key)
        if (not re.fullmatch(r'[A-Za-z0-9_-]{1,64}', key) or not lang or lang == 'unknown'
                or not row.get('url') or not row.get('duration')):
            skipped += 1
            scan_skips += int(key in scan_ids)
            continue
        try:
            vector = encode(row)
        except Exception:
            failed += 1
            scan_failures += int(key in scan_ids)
            continue
        scan_successes += int(key in scan_ids)
        groups.setdefault(lang, {})[key] = vector
    if scan_failures >= 10 and not scan_successes and not scan_skips:
        raise RuntimeError('No successful encodings; retaining cursor')
    with db:
        for lang, items in groups.items():
            extend(db, lang, items, titles)
        db.executemany('INSERT OR REPLACE INTO state VALUES(?,?)', state.items())
    if priority:
        del pending['rows'][:len(priority)]
    total = db.execute('SELECT COUNT(*) FROM tracks').fetchone()[0]
    print(f"new={len(fresh)} history={len(history)} priority={len(priority)} skipped={skipped} failed={failed} encoded={total}",
          flush=True)
    return bool(history or fresh or priority)


def refresh(db, titles, limit=100):
    # Finish one bounded block per cycle; never download the old recordings again.
    state = dict(db.execute("SELECT key,value FROM state"))
    if 'distinct_end' not in state:
        end = db.execute("SELECT COALESCE(MAX(rowid),0) FROM tracks").fetchone()[0]
        with db:
            db.execute("INSERT INTO state VALUES('distinct_end',?)", (end,))
    else:
        end = state['distinct_end']
    cursor = state.get('distinct_cursor', 0)
    if cursor >= end:
        return False
    rows = db.execute("SELECT rowid,id,language,vector FROM tracks WHERE rowid>? AND rowid<=? ORDER BY rowid LIMIT ?",
                      (cursor, end, limit)).fetchall()
    groups = {}
    for _, key, lang, vector in rows:
        groups.setdefault(lang, {})[key] = np.frombuffer(vector, dtype='<f4')
    with db:
        for lang, items in groups.items():
            extend(db, lang, items, titles, rebuild=True)
        db.execute("INSERT OR REPLACE INTO state VALUES('distinct_cursor',?)", (rows[-1][0] if rows else end,))
    return True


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

        traits = Traits(root)
        publish(db, folder, traits)
        titles = {}
        cursor = 0
        while rows := page('titles', cursor):
            titles.update((row['id'], row['title']) for row in rows)
            cursor = rows[-1]['cursor']
        pending = {}
        while True:
            refreshing = refresh(db, titles)
            if refreshing:
                publish(db, folder, traits)
            busy = batch(db, encode, int(time.time()), titles, pending) or refreshing
            publish(db, folder, traits)
            time.sleep(1 if busy else 300)


if __name__ == '__main__':
    os.umask(0o027)
    run(*map(Path, sys.argv[1:]))
