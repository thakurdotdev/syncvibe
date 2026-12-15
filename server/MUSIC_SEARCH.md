# Searching by lyrics and theme

Migrations 030 and 031 add PostgreSQL search indexes and the song_themes table. The API indexes existing lyrics in the background after startup and checks for changes each minute. A change to the fetched timestamp or a report that marks the lyrics unavailable prevents an old theme match from being served. The next batch refreshes the seed's Play Next cache. Personal recommendations update on their normal schedule.

Try “songs about missing someone on a rainy night”, “Hindi songs about moving on by Arijit” or “sad songs but no breakup”. The first theme is required. Other themes improve ranking. Exclusions apply to detected themes, so a missed theme can still get through. A song needs a playable catalog entry and indexed lyrics to appear in theme results. Ordinary title, artist and album search also covers tracks without lyrics.

## Optional local embeddings

Without any model configuration the index uses English, Hindi and Romanized Hindi phrase rules. Ask can also map shared requests to the same theme vocabulary through its existing AI tools.

For neural matching, run a multilingual embedding service on the API host and configure both server variables.

- `MUSIC_EMBEDDING_PORT` is the local service port.
- `MUSIC_EMBEDDING_MODEL` is the model identifier accepted by that service. Use a new identifier when changing models so stored embeddings are refreshed.

The API posts `{model,input: string[]}` to `http://127.0.0.1:<port>/v1/embeddings` with redirects disabled. It expects `{data: [{index, embedding: number[]}]}` with one finite, nonzero vector per input and at most 4096 dimensions. Use a local service that keeps inputs on the host and accepts batches of 13 short labels and 8 lyric excerpts. The service also receives unrecognized descriptions from explicit “songs about …” searches. No listener profile or Ask transcript is included.

The model compares descriptions and lyric excerpts with 13 theme labels. Play Next also compares song vectors directly. Model errors leave phrase indexing available. Tune thresholds against real catalog results before relying on a new model's similarity scores.

## Optional Gemini catalog indexing

Migration 032 adds a persistent budget and theme label cache. The worker is off by default. Keep it off until Google's [age and data terms](https://ai.google.dev/gemini-api/terms) and permission to submit lyrics have been checked for this deployment. Background processing has no assumed exemption.

With no local model configured, the API needs both a server-only `GEMINI_API_KEY` and a positive integer `MUSIC_GEMINI_DAILY_LIMIT` to start the worker. Set the limit to zero and restart to stop new requests. Current cached results remain usable. Each request sends one theme description or up to 1,200 characters from LRCLIB or Saavn lyrics to `gemini-embedding-2`. Searches, Ask transcripts and listener information never go to this worker.

The first 13 requests cache theme descriptions across restarts. After that each song takes one request. For example, a cap of 20 allows up to seven songs on the first day. Attempts count even on failure. The worker runs once every 61 seconds and resets its budget at midnight Pacific. HTTP 4xx responses including quota errors pause it until the next Pacific day. Other failures pause it for 15 minutes. This cap applies only to this database's worker. Check [project limits](https://ai.google.dev/gemini-api/docs/rate-limits) and leave room for other uses.

Phrase matching continues independently. The worker adds themes to search and Ask and stores normalized 768-dimensional vectors for Play Next. Validate similarity thresholds with catalog examples before rollout.
