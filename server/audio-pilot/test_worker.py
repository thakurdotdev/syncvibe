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

    def test_refresh_resumes_and_replaces_copies_without_reencoding(self):
        db = worker.database(':memory:')
        vector = np.array([1., 0.])
        worker.extend(db, 'english', {str(i): vector for i in range(70)})
        titles = {str(i): str(i) for i in range(70)}
        titles.update({'1': '0', '3': '2'})
        self.assertTrue(worker.refresh(db, titles, 1))
        self.assertTrue(worker.refresh(db, titles, 69))
        self.assertFalse(worker.refresh(db, titles))
        for key, pairs in db.execute('SELECT id,pairs FROM tracks'):
            names = [titles[i] for i, _ in json.loads(pairs)]
            self.assertNotIn(titles[key], names)
            self.assertEqual(len(set(names)), 60)
        with TemporaryDirectory() as tmp:
            worker.publish(db, Path(tmp), lambda _: [0] * 9)
            data = json.loads((Path(tmp) / '0.json').read_text())
            self.assertEqual(data['traits'], [0] * 9)
            self.assertEqual(len(data['songs']['0']), 60)

    def test_instrumental_floor_does_not_spill_into_other_languages(self):
        db = worker.database(':memory:')
        for lang in ['instrumental', 'english']:
            worker.extend(db, lang, {lang: np.array([1., 0.]), lang+'2': np.array([.78, .62578])})
            pairs = db.execute('SELECT pairs FROM tracks WHERE id=?', (lang,)).fetchone()[0]
            self.assertEqual(bool(json.loads(pairs)), lang == 'instrumental')

    def test_priority_lane_keeps_new_arrivals_first_and_does_not_advance_history(self):
        db = worker.database(':memory:')
        db.executemany('INSERT INTO state VALUES(?,?)', [('high', 100), ('older', 50)])
        def row(n):
            return dict(id=str(n), cursor=n, language='hindi', url='url', duration=100)
        order = []
        def encode(item):
            order.append(item['id'])
            return np.array([1., 0.])
        pending = {}
        with mock.patch.object(worker, 'page', side_effect=[
            [row(101)], [row(49)], [row(4), row(101), row(49)], [], []
        ]) as page:
            worker.batch(db, encode, 100, {}, pending)
            self.assertEqual(order, ['101', '4', '49'])
            self.assertEqual(dict(db.execute('SELECT * FROM state')), {'high':101,'older':49})
            worker.batch(db, encode, 200, {}, pending)
            self.assertEqual(page.call_count, 5)

    def test_priority_outage_does_not_stop_the_backfill(self):
        db = worker.database(':memory:')
        pending = {}
        with mock.patch.object(worker,'page',side_effect=OSError()) as page:
            self.assertEqual(worker.priority_batch(db,pending,0),[])
            self.assertEqual(worker.priority_batch(db,pending,30),[])
            self.assertEqual(page.call_count,1)

    def test_broken_priority_urls_cannot_stall_cursor(self):
        db = worker.database(':memory:')
        backlog = [dict(id=str(n), cursor=n, language='hindi', url='unavailable', duration=100)
                   for n in range(30)]
        pending = {}
        with mock.patch.object(worker, 'page', side_effect=[[], backlog]):
            worker.batch(db, mock.Mock(side_effect=ValueError()), 100, {}, pending)
            self.assertEqual(len(pending['rows']), 5)

    def test_priority_success_does_not_mask_failed_history_page(self):
        db = worker.database(':memory:')
        def row(n):
            return dict(id=str(n), cursor=n, language='hindi', url='url', duration=100)
        def encode(item):
            if item['id'] == '15':
                return np.array([1., 0.])
            raise ValueError()
        with mock.patch.object(worker, 'page', side_effect=[[row(n) for n in range(10)], [row(15)]]):
            with self.assertRaises(RuntimeError):
                worker.batch(db, encode, 100, {}, {})
        self.assertEqual(dict(db.execute('SELECT * FROM state')), {})
