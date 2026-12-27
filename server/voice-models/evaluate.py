"""Exercise both ONNX models against a disposable, synthetic catalog."""
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from time import perf_counter

from worker import Index, models

catalog = [
    ('a', 'Channa Mereya · Arijit Singh · Ae Dil Hai Mushkil · Hindi'),
    ('b', 'Yellow · Coldplay · Parachutes · English'),
    ('c', 'Here Comes the Sun · The Beatles · Abbey Road · English'),
    ('d', 'Tum Hi Ho · Arijit Singh · Aashiqui 2 · Hindi'),
]
cases = [
    (['Yellow'], 'b'),
    (['Here comes sun'], 'c'),
    (['चन्ना मेरेया', 'Channa Mereya'], 'a'),
    (['तुम ही हो', 'Tum Hi Ho'], 'd'),
]

with TemporaryDirectory() as temp:
    root = Path(temp)
    for folder in models:
        (root / folder).symlink_to(Path(sys.argv[1]).resolve() / folder)
    index = Index(root)
    assert index.search(['Yellow']) == []
    assert index.index(catalog) == len(catalog)
    assert index.index(catalog) == 0
    durations = []
    for queries, expected in cases:
        start = perf_counter()
        ids = index.search(queries)
        durations.append(round(1000 * (perf_counter() - start)))
        assert ids[0] == expected, (expected, ids)
        assert len(set(ids)) == len(catalog)
    assert index.index([('b', 'Yellow · Coldplay')]) == 1
    print('Passed', len(cases), 'queries. Warm query times in ms', durations)
