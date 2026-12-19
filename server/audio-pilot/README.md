# Offline Play Next pilot

The API needs only a small JSON file. With `PLAY_NEXT_AUDIO_INDEX` unset or an invalid snapshot, it uses standard ranking. A configured snapshot loads once per process and has its own cache revision. Ranking can make one extra catalog query for up to 30 missing neighbors on a cache miss. The existing hybrid engine must be active. Shared recommendations, including rooms and mixes, can change for covered seeds.

## Build an evaluation snapshot

Use a development catalog or approved export. Keep the working directory private and outside the checkout. Only process audio for which you have permission. Confirm the model distribution terms and catalog rights before deployment.

Run from `server/` with Python 3.12 and a configured development database.

```bash
set -eo pipefail
work=$(mktemp -d)
python3 -m venv "$work/venv"
"$work/venv/bin/pip" install --only-binary=:all: -r audio-pilot/requirements.txt
curl -fLsS https://huggingface.co/Xenova/larger_clap_music_and_speech/resolve/main/onnx/audio_model_quantized.onnx -o "$work/audio.onnx"
curl -fLsS https://www.kaggle.com/api/v1/models/google/yamnet/tfLite/tflite/1/download | tar -xzO > "$work/official.tflite"
node --import tsx src/scripts/export-audio-pilot.ts "$work/catalog.json"
(ulimit -v 2300000; nice -n 19 "$work/venv/bin/python" audio-pilot/build.py "$work/catalog.json" "$work" "$work/index.json")
"$work/venv/bin/python" -m unittest discover -s audio-pilot
```

The export selects up to 1,000 tracks by catalog play count. Build soon after exporting because links may expire. The single worker verifies both model hashes and reads one bounded 96 kbps file at a time into memory. It samples three 10-second windows, averages each model's embeddings, normalizes each mean, then normalizes their concatenation. The output contains only IDs and cosine similarities. Less than 80% coverage or no matches leaves a previous snapshot untouched.

Set `PLAY_NEXT_AUDIO_INDEX` to the absolute path of the completed index for a local API process. Compare identical queues with and without the setting. Restart after changing the path or contents. Unset the variable and restart to roll back.

The initial cutoffs are experimental. Same-language scores of 0.80 or higher can reinforce existing relationships. Discovery without a metadata link requires at least 0.92 and matching variant status. Similarity of at least 0.97 plus a close duration and matching normalized spelling flags an alternate recording. Check alternate versions, mood mismatches, singer and album repetition, cold request latency and skip rates before wider rollout.

For seeds with at least six indexed neighbors, an existing metadata match can earn up to nine extra points for standing out above the median neighbor similarity. This requires at least 0.85 similarity and matching variant status. Conflicting editorial energy labels disable all audio boosts. Non-devotional seeds exclude devotional mood, title and album matches even without a snapshot.
