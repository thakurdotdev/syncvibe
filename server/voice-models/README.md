# Voice catalog and evaluation

Run these commands from the server directory with Python 3.12. The optional worker needs a writable directory outside the checkout for the two quantized models (about 153 MiB) and a SQLite index. The first command that accesses Hugging Face is the explicit download. Normal inference uses local files verified by SHA-256.

```sh
python3.12 -m venv "$HOME/.venvs/syncvibe-voice"
export ASSISTANT_PYTHON="$HOME/.venvs/syncvibe-voice/bin/python"
export ASSISTANT_MODEL_DIR="$HOME/.local/share/syncvibe-voice"
"$ASSISTANT_PYTHON" -m pip install -r voice-models/requirements.txt
"$ASSISTANT_PYTHON" voice-models/worker.py "$ASSISTANT_MODEL_DIR" --download
"$ASSISTANT_PYTHON" voice-models/evaluate.py "$ASSISTANT_MODEL_DIR"
```

Pass both exported variables to the API process to enable indexing. Keep the worker script in the server working directory under `voice-models/`. With no directory configured, the API skips the worker. A worker failure leaves existing search available until the next API start.

The index stores public catalog IDs, display metadata and multilingual MiniLM embeddings. It scans in batches and updates changed labels. Search compares the title and available recognition alternatives against the index. The MS MARCO cross-encoder reranks up to twelve results. It was trained for English, so test each target language separately. The API rechecks candidate IDs against current catalog and listener restrictions. Suggestions are for review only. The worker does not receive audio, account data or private library history.

The fixture checks indexing, updates, retrieval and reranking. For live planner evaluation with a configured Groq key, run `node --import tsx src/features/assistant/services/semantic.eval.ts`. It sends synthetic prompts to the provider and reports expected versus actual actions and latency.

## Android measurements

Use a development build or set `EXPO_PUBLIC_ASSISTANT_TIMINGS=1` at build time. On a connected test device, run voice requests and then collect aggregate timings from the repository root.

```sh
adb logcat -d -v raw ReactNativeJS:I '*:S' | python3 app/scripts/voice/benchmark.py
```

Each stage is measured from the tap. The last two rows isolate recognition finalization and action handling. Missing stages are excluded from each percentile. Compare the sample counts with the number of attempts. Completion includes requests that reached a review screen.

For each language, repeat the same synthetic prompts in quiet and background music, online and offline. Record correct actions, incorrect actions and abstentions separately. Verify negations, interruptions, ambiguous contacts and cancellation without sending real messages. Keep recognition results separate from the planner evaluation, which starts from text.

The four local playback actions use a bundled classifier trained on synthetic examples. To regenerate it from the repository root, run `OPENBLAS_NUM_THREADS=1 "$ASSISTANT_PYTHON" app/scripts/voice/train.py` followed by `npx oxfmt app/lib/assistant/controlWeights.js`. Android recognition still needs a compatible service and installed languages for offline use. The assistant must have an existing access grant.

## Process isolation on Shipyard

The API has a 512 MiB process tree limit. Install `syncvibe-voice.socket` and `syncvibe-voice@.service.in` as system units, replacing `@PROJECT_DIR@` with the persistent Shipyard project directory and dropping the template's `.in` suffix. Enable the socket at boot and create an empty `socket-mode` file in the model directory before launching the API. Systemd then starts one worker per connection with a separate 1 GiB limit. Only the small standard input relay runs under the API. If the socket is unavailable the relay exits, leaving ordinary catalog search available.
