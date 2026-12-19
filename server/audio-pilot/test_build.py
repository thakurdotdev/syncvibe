import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, mock

import numpy as np

import build


class PilotTests(TestCase):
    def test_no_untrusted_downloads(self):
        for url in ["http://aac.saavncdn.com/x", "https://aac.saavncdn.com@localhost/x",
                    "https://aac.saavncdn.com.evil.example/x", "file:///tmp/audio"]:
            with self.assertRaises(ValueError):
                build.fetch(url)
        with self.assertRaises(ValueError):
            build.NoRedirect().redirect_request(None)

    def test_same_language_and_no_self_or_weak_matches(self):
        rows = [{"id": str(i), "language": language}
                for i, language in enumerate(["hindi", "hindi", "punjabi", "hindi", "unknown", "unknown"])]
        vectors = [[1, 0], [.96, .28], [1, 0], [0, 1], [1, 0], [1, 0]]
        self.assertEqual(build.neighbors(rows, vectors)["songs"],
                         {"0": [["1", .96]], "1": [["0", .96]]})

    def test_invalid_vectors(self):
        for vector in ([0, 0], [np.nan, 0], [np.inf, 1]):
            with self.assertRaises(ValueError):
                build.unit(np.array(vector))

    def test_preserves_previous_snapshot_after_failure(self):
        with TemporaryDirectory() as folder, mock.patch.object(build, "Encoder") as encoder:
            root = Path(folder)
            source, output = root / "songs.json", root / "index.json"
            source.write_text(json.dumps([{"id": str(i), "language": "hindi"} for i in range(3)]))
            output.write_text("old")
            encoder.return_value.song.side_effect = ValueError()
            with self.assertRaises(ValueError):
                build.build(source, root, output)
            self.assertEqual(output.read_text(), "old")
