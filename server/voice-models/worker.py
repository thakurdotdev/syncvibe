"""Local-only ONNX catalog index and reranker. No request text is persisted."""
import os
os.environ['OPENBLAS_NUM_THREADS'] = '1'
os.environ['TOKENIZERS_PARALLELISM'] = 'false'
import hashlib
import json
from pathlib import Path
import sqlite3
import sys
import urllib.request
# Keep model weights outside the API process tree on memory-limited hosts.
# A persistent marker prevents falling back to an in-process load during boot.
if __name__ == '__main__' and len(sys.argv) == 2 and (Path(sys.argv[1]) / 'socket-mode').is_file():
    import socket
    with socket.socket(socket.AF_UNIX) as connection:
        connection.connect(str(Path(sys.argv[1]) / 'worker.sock'))
        with connection.makefile('rb') as replies:
            for line in sys.stdin.buffer:
                connection.sendall(line)
                reply = replies.readline()
                if not reply:
                    sys.exit(1)
                sys.stdout.buffer.write(reply)
                sys.stdout.buffer.flush()
    sys.exit()

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

models = {
    'encoder': ('paraphrase-multilingual-MiniLM-L12-v2',
                '66fc00f5f29afcaff34092e1bdd20008ca3918265a82fb9695a551e510cc4ebc',
                'b60b6b43406a48bf3638526314f3d232d97058bc93472ff2de930d43686fa441'),
    'ranker': ('ms-marco-MiniLM-L-6-v2',
               'e9d8ebf845c413e981c175bfe49a3bfa9b3dcce2a3ba54875ee5df5a58639fbe',
               'd241a60d5e8f04cc1b2b3e9ef7a4921b27bf526d9f6050ab90f9267a1f9e5c66'),
}

def verify(root, download=False):
    for folder, (repo, weights, tokenizer) in models.items():
        for name, digest in [('onnx/model_quantized.onnx', weights), ('tokenizer.json', tokenizer)]:
            target = root / folder / Path(name).name
            if download and not target.exists():
                target.parent.mkdir(parents=True, exist_ok=True)
                urllib.request.urlretrieve(f'https://huggingface.co/Xenova/{repo}/resolve/main/{name}', target)
            with target.open('rb') as stream:
                if hashlib.file_digest(stream, 'sha256').hexdigest() != digest:
                    raise ValueError(f'Invalid model file {target.name}')

class Model:
    def __init__(self, root):
        self.tokenizer = Tokenizer.from_file(str(root / 'tokenizer.json'))
        self.tokenizer.enable_truncation(max_length=96)
        self.tokenizer.enable_padding(pad_id=self.tokenizer.token_to_id('[PAD]') or self.tokenizer.token_to_id('<pad>') or 0)
        options = ort.SessionOptions()
        options.intra_op_num_threads = 1
        options.inter_op_num_threads = 1
        self.session = ort.InferenceSession(str(root / 'model_quantized.onnx'), options, providers=['CPUExecutionProvider'])

    def __call__(self, texts):
        batch = self.tokenizer.encode_batch(texts)
        mask = np.array([x.attention_mask for x in batch], dtype=np.int64)
        output = self.session.run(None, {
            'input_ids': np.array([x.ids for x in batch], dtype=np.int64),
            'token_type_ids': np.array([x.type_ids for x in batch], dtype=np.int64),
            'attention_mask': mask
        })[0]
        if not np.isfinite(output).all():
            raise ValueError('Nonfinite output')
        if output.ndim == 2:
            return output[:, 0]
        pooled = (output * mask[:, :, None]).sum(axis=1)
        return (pooled / np.maximum(np.linalg.norm(pooled, axis=1, keepdims=True), 1e-9)).astype('float32')

class Index:
    def __init__(self, root):
        verify(root)
        self.encode = Model(root / 'encoder')
        self.rank = Model(root / 'ranker')
        self.db = sqlite3.connect(root / 'minilm-v1.sqlite')
        self.db.execute('CREATE TABLE IF NOT EXISTS songs (id TEXT PRIMARY KEY, label TEXT, embedding BLOB)')

    def index(self, items):
        changed = [(key, text) for key, text in items if self.db.execute(
            'SELECT label FROM songs WHERE id=?', (key,)).fetchone() != (text,)]
        if changed:
            vectors = self.encode([text for _, text in changed])
            with self.db:
                self.db.executemany('INSERT OR REPLACE INTO songs VALUES (?,?,?)',
                                    [(key, text, v.tobytes()) for (key, text), v in zip(changed, vectors)])
        return len(changed)

    def search(self, queries):
        vectors = self.encode(queries)
        best = []
        rows = self.db.execute('SELECT id,label,embedding FROM songs')
        while batch := rows.fetchmany(2048):
            matrix = np.frombuffer(b''.join(row[2] for row in batch), dtype='float32').reshape(len(batch), -1)
            scores = (matrix @ vectors.T).max(axis=1)
            best.extend((float(scores[i]), batch[i][0], batch[i][1]) for i in scores.argsort()[-12:])
            best = sorted(best, reverse=True)[:12]
        if not best:
            return []
        scores = np.maximum.reduce([self.rank([(query, label) for _, _, label in best]) for query in queries])
        return [best[i][1] for i in scores.argsort()[::-1]]

if __name__ == '__main__':
    root = Path(sys.argv[1])
    if '--download' in sys.argv:
        verify(root, True)
        sys.exit()
    index = Index(root)
    for line in sys.stdin:
        try:
            data = json.loads(line)
            result = index.index(data['items']) if 'items' in data else index.search(data['queries'])
        except Exception:
            result = None
        print(json.dumps(result), flush=True)
