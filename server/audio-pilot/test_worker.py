import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, mock

import worker
from worker import np


class IndexTests(TestCase):
    def test_incremental_matches_full_search_including_reverse_edges(self):
        db = worker.database(':memory:')
        rng = np.random.default_rng(4)
        matrix = rng.uniform(.3, 1, (560, 16)).astype('f')
        matrix /= np.linalg.norm(matrix, axis=1)[:, None]
        ids = [f's{i}' for i in range(len(matrix))]
        for start in range(0, len(ids), 80):
            worker.extend(db, 'hindi', dict(zip(ids[start:start+80], matrix[start:start+80])))
        worker.extend(db, 'english', {'other': matrix[0]})
        for i in [0, 35, 520, 559]:
            scores = matrix @ matrix[i]
            expected = worker.best([[ids[j], round(float(scores[j]), 6)]
                                    for j in range(len(ids)) if j != i and scores[j] >= .8])
            actual = json.loads(db.execute('SELECT pairs FROM tracks WHERE id=?', (ids[i],)).fetchone()[0])
            self.assertEqual([k for k, _ in actual], [k for k, _ in expected])
        self.assertEqual(db.execute("SELECT pairs FROM tracks WHERE id='other'").fetchone()[0], '[]')

    def test_restart_new_arrivals_and_daily_retry(self):
        def row(n):
            return dict(id=str(n), cursor=n, language='hindi', url='url', duration=100)
        calls = []
        def encode(item):
            calls.append(item['id'])
            if calls == ['2']:
                raise ValueError()
            return np.array([1., 0.])
        with TemporaryDirectory() as tmp, mock.patch.object(worker, 'page') as page:
            folder = Path(tmp)
            db = worker.database(folder / 'state')
            page.side_effect = [[row(2),row(1)], [row(3)], [], [], [], [row(3),row(2),row(1)]]
            worker.batch(db, encode, 0)
            worker.batch(db, encode, 1)
            db.close()
            db = worker.database(folder / 'state')
            worker.publish(db, folder)
            self.assertEqual(json.loads((folder/'1.json').read_text())['songs']['1'], [['3',1.]])
            self.assertFalse(worker.batch(db, encode, 5))
            worker.batch(db, encode, 86402)
            self.assertEqual(calls, ['2','1','3','2'])
            self.assertEqual(page.call_args_list[1], mock.call('new',2))
            self.assertEqual(page.call_args_list[2], mock.call('older',1))
