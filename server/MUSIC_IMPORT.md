# Music imports

The web Library shows Add music to accounts with `music.manage`. Audius links stream directly. Publishing an MP3 writes it to the configured public R2 bucket and adds it to the shared catalog.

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
