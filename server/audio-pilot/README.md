# Offline Play Next pilot

The original snapshot is a fallback for the incremental index. With `PLAY_NEXT_AUDIO_INDEX` unset or an invalid snapshot, it uses standard ranking. The fallback loads once per process and has its own cache revision. Ranking can make one extra catalog query for up to 60 missing neighbors on a cache miss. The existing hybrid engine must be active. Shared recommendations, including rooms and mixes, can change for covered seeds.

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

## Incremental production indexing

The worker runs outside the API. It reads the catalog in pages of 100, checks for newer IDs before each historical page, polls every five minutes when idle and revisits missing tracks daily. Only tracks with usable audio and a known language can be matched. The decoder accepts 12–1200 seconds, enforces the catalog duration check and retains the 10 MiB download limit. The worker stores vectors and progress in a private SQLite file, never audio or stream URLs. Existing IDs are immutable in this cache. Rebuild in a new state directory for model changes or corrected recordings.

Use the same model files and Python dependencies as above. Install the virtual environment under /opt/syncvibe-audio/venv, place the models under /var/lib/syncvibe-audio and supply the database URL through the root-only systemd credential in the unit template. Run as a dedicated syncvibe-audio account. Substitute the Shipyard project root for `@PROJECT_DIR@` and make the output folder writable by that account and readable by the server group. Start and enable the rendered unit after deploying the compiled catalog script. Restart the worker after deploying changes to worker code.

The API reads `$PLAY_NEXT_AUDIO_INDEX.d/<songId>.json` before the original snapshot. Each file contains a single seed and up to 60 neighbors. File replacement is atomic and only changed seeds get new cache keys. A failed publish resumes from the SQLite dirty flags. Stopping the service leaves rankings in place. To roll back to the original snapshot, stop the worker and move the output folder aside. Check progress with `journalctl -u syncvibe-audio`.

Deploy the API and catalog exporter before restarting the worker. The worker loads normalized titles in pages, then refreshes 100 existing vectors per cycle. SQLite records the refresh cursor and pending publications. Existing vectors need no new downloads. The worker keeps at most one neighbor per normalized title. Instrumental shards alone allow scores down to 0.76 for fallback. Older shards still work without traits.

The optional nine-element traits array uses the pinned YAMNet classifier head and the [class map](https://github.com/tensorflow/models/blob/master/research/audioset/yamnet/yamnet_class_map.csv). Values are standardized relative projections of the stored embedding, clipped to three standard deviations. They describe similarity and do not represent calibrated probabilities.

The worker requests up to 2,000 priority tracks on startup and daily thereafter. The exporter ranks by aggregate repeat plays after skips, capped at 20 per listener per song, plus ten points per like. It returns only catalog metadata. New songs go first, followed by up to 25 missing priority tracks and then the regular historical page. Priority work never advances the catalog cursors. If the worker cannot read the aggregate it continues the regular scan and retries the priority export in 15 minutes.
