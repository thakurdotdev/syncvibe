# Music imports

The web Library shows Add music to accounts with `music.manage`. Audius links stream directly. Publishing an MP3 writes it to the configured public R2 bucket and adds it to the shared catalog.

## Optional lyrics

When publishing a new recording, open Lyrics to check LRCLIB, paste text or load a UTF-8 .txt or .lrc file up to 64 KiB. Use at least four timed lines for synced playback. Leave the field empty for automatic lookup. Only include lyrics you have permission to share.

The final publish request accepts an optional `lyrics` string for both MP3s and Audius streams. The API saves the recording and its lyrics in one database transaction. Admin lyrics appear as SyncVibe and are exempt from automatic refresh.

Music admins can also open a song’s full lyrics on the web and choose Edit lyrics. Convert to Hinglish sends non-Latin lines to the existing Groq assistant provider only on request. It preserves line timestamps, skips metadata and repeats each distinct line consistently. Review the draft before saving. Saving replaces the shared lyrics and updates lyric search. The original can be restored before saving.

Conversion uses `GROQ_API_KEY`. Each admin can request 12 conversions per hour per server process. A request accepts up to 200 distinct lines of 500 characters each, subject to the 64 KiB total limit. Word-level timestamps are unsupported.

## YouTube fallback

Install a current [yt-dlp release](https://github.com/yt-dlp/yt-dlp#installation) with its JavaScript components, Node.js and FFmpeg with libmp3lame on the API host. Make sure the API process can find all three on its PATH. The server passes a minimal environment to the tools and ignores user configuration, plugins and cookies. No new API key or database migration is needed.

Verify the tools under the API service account.

```sh
yt-dlp --version
node --version
ffmpeg -hide_banner -encoders | grep libmp3lame
```

Choose a recording and optionally link its album. Open Import from YouTube and search or paste a single video link. Check the channel and recording before confirming download permission. Prepare MP3 converts a single available audio stream and returns it to the admin for preview. Nothing is written to R2 until Publish to catalog. Only use recordings authorized for download, conversion and public sharing.

The API accepts one YouTube request at a time, allows 90 seconds for preparation, limits source audio to 40 MiB and MP3 output to 32 MiB, and checks the length against the selected recording within ten seconds. If a video is restricted, unavailable or a different length, choose another authorized source or use a local MP3.

## Direct MP3 uploads

The browser requests a 15-minute PUT URL from `/api/music/uploads/presign`. It sends the MP3 directly to the private R2 bucket already used for attachments, under the separate `music-staging/` prefix. The signed headers bind the file size and `audio/mpeg` type. Only the upload ID and catalog choices go back to the publication endpoint. The API reads and validates the staged MP3, writes those checked bytes to public music storage, and removes the temporary object.

Configure `R2_CHAT_BUCKET_NAME` as a private bucket distinct from `R2_BUCKET_NAME`. Its CORS policy must allow PUT with the Content-Type header from the web app origin. Use a one-day expiration rule scoped to `music-staging/` for abandoned uploads. Do not apply that rule to chat files or published music. Existing multipart clients continue to work during rollout.
