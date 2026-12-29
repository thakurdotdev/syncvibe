import { useEffect, useRef, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { ArrowLeft, Check, Music2, Search, Upload } from 'lucide-react';
import { useProfile } from '@/Context/Context';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { songKeys } from '@/api/music/songs';
import { paths } from '@/lib/paths';

import { Progress } from '@/components/ui/progress';
import { endpoint, sendMusicFile, uploadMessage } from './musicUpload';

const maxSize = 32 * 1024 * 1024;
const time = (seconds) => Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');

function Lookup({ kind, initial = '', onSelect, selected }) {
  const [q, setQ] = useState(initial);
  const albums = kind === 'albums';
  const { data, isFetching, isError, refetch } = useQuery({
    queryKey: ['music-upload', kind, q],
    queryFn: async ({ signal }) =>
      (
        await axios.get(endpoint + '/' + kind, {
          params: { q },
          signal,
          timeout: 15000,
          withCredentials: true,
        })
      ).data.data,
    enabled: !!q,
    retry: false,
    staleTime: 300000,
  });
  return (
    <div className='space-y-3'>
      <form
        className='flex gap-2'
        onSubmit={(e) => {
          e.preventDefault();
          const value = e.currentTarget.elements.term.value.trim();
          if (value === q && q) void refetch();
          else setQ(value);
        }}
      >
        <Input
          className='min-w-0'
          name='term'
          defaultValue={initial}
          aria-label={albums ? 'Album name' : 'Song or artist'}
          placeholder={albums ? 'Album name' : 'Song, artist or soundtrack'}
          required
          maxLength={120}
        />
        <Button type='submit' variant='outline' disabled={isFetching}>
          <Search />
          Search
        </Button>
      </form>
      <div aria-live='polite' className='text-sm text-muted-foreground'>
        {isFetching
          ? 'Searching…'
          : isError
            ? 'Search unavailable. Try again.'
            : data?.length === 0
              ? 'No matches. Try a different spelling.'
              : null}
      </div>
      <div className='max-h-64 overflow-y-auto divide-y'>
        {data?.map((item) => (
          <button
            type='button'
            key={item.id}
            aria-pressed={selected?.id === item.id}
            onClick={() => onSelect(selected?.id === item.id ? null : item)}
            className='flex w-full items-center gap-3 py-3 px-2 text-left hover:bg-muted aria-pressed:bg-muted rounded-lg'
          >
            {albums ? (
              <img className='size-11 rounded-md' src={item.image?.[1]?.link} alt='' />
            ) : (
              <Music2 className='size-4 shrink-0 text-muted-foreground' />
            )}
            <span className='min-w-0 flex-1 text-sm'>
              <strong className='block'>{item.name}</strong>
              <span className='text-muted-foreground'>
                {[albums ? item.language : item.artist, !albums && item.album, item.year]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </span>
            {item.duration > 0 && (
              <span className='text-xs tabular-nums'>{time(item.duration)}</span>
            )}
            {selected?.id === item.id && <Check className='size-4' />}
          </button>
        ))}
      </div>
    </div>
  );
}

async function download(url) {
  if (new URL(url).protocol !== 'https:') throw new Error('Use an HTTPS link');
  const response = await fetch(url, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok || !response.body) throw new Error('Could not download this file');
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > maxSize) {
      await reader.cancel();
      throw new Error('Choose a file up to 32 MB');
    }
    chunks.push(value);
  }
  return new File(chunks, 'recording.mp3', { type: 'audio/mpeg' });
}

function AudiusResults({ track, selected, onSelect }) {
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['music-upload', 'audius', track.id],
    queryFn: async ({ signal }) =>
      (
        await axios.get(endpoint + '/audius', {
          params: { q: track.id },
          signal,
          withCredentials: true,
        })
      ).data.data,
    staleTime: 60000,
    retry: false,
  });
  return (
    <div className='space-y-3'>
      <h3 className='font-medium text-sm'>Audius streams</h3>
      <div aria-live='polite' className='text-sm text-muted-foreground'>
        {isPending ? (
          'Looking for full recordings…'
        ) : isError ? (
          <>
            Audius is unavailable.{' '}
            <button type='button' className='underline' onClick={() => refetch()}>
              Try again
            </button>
          </>
        ) : !data?.length ? (
          'No matching stream found. Try YouTube or add an MP3.'
        ) : (
          'Choose a stream and listen before publishing. Playback stays on Audius.'
        )}
      </div>
      {data?.map((item) => (
        <button
          key={item.id}
          type='button'
          aria-pressed={selected?.id === item.id}
          className='flex w-full gap-3 items-center text-left rounded-lg border p-3 hover:bg-muted aria-pressed:bg-muted aria-pressed:border-foreground'
          onClick={() => onSelect(selected?.id === item.id ? null : item)}
        >
          <span className='min-w-0 flex-1 text-sm [overflow-wrap:anywhere]'>
            <strong className='block'>{item.title}</strong>
            <span className='block text-muted-foreground'>
              {item.uploader} · {item.verified ? 'Verified uploader' : 'Unverified uploader'}
            </span>
            <span className='text-xs text-muted-foreground'>
              {item.artistMatch
                ? 'Artist name matches'
                : item.albumMatch
                  ? 'Album matches · Check artist'
                  : 'Check artist and album'}{' '}
              · {time(item.duration)}
            </span>
          </span>
          {selected?.id === item.id && <Check className='size-4 shrink-0' />}
        </button>
      ))}
    </div>
  );
}

function YoutubeImport({ track, choose, busy, setBusy }) {
  const [results, setResults] = useState(null);
  const [url, setUrl] = useState('');
  const [allowed, setAllowed] = useState(false);
  const [message, setMessage] = useState('');
  function select(value) {
    choose(null);
    setAllowed(false);
    setMessage('');
    setUrl(value);
  }
  async function request(search) {
    setBusy(search ? 'Searching YouTube…' : 'Preparing MP3…');
    setMessage('');
    if (search) setResults(null);
    else choose(null);
    try {
      const response = await axios.post(
        endpoint + '/youtube',
        search ? { trackId: track.id } : { trackId: track.id, url, permitted: allowed },
        { withCredentials: true, responseType: search ? 'json' : 'blob', timeout: 95000 }
      );
      if (search) setResults(response.data.data);
      else {
        if (response.data.type !== 'audio/mpeg') throw new Error();
        choose(new File([response.data], track.name + ' (YouTube).mp3', { type: 'audio/mpeg' }));
        setAllowed(false);
        setMessage('MP3 ready. Preview it below before publishing.');
      }
    } catch (error) {
      let body = error.response?.data;
      if (body instanceof Blob)
        body = await body
          .text()
          .then(JSON.parse)
          .catch(() => null);
      setMessage(body?.message || 'YouTube is unavailable. Try a direct MP3 or a local file.');
    } finally {
      setBusy('');
    }
  }
  return (
    <details className='border-b pb-4'>
      <summary className='cursor-pointer text-sm font-medium'>Import from YouTube</summary>
      <div className='mt-3 space-y-3'>
        <p className='text-sm text-muted-foreground'>
          Search by title and artist or paste a video link. Only import recordings you’re allowed to
          download and share.
        </p>
        <Button variant='outline' type='button' onClick={() => request(true)}>
          <Search />
          Search YouTube
        </Button>
        {results?.length === 0 && (
          <p className='text-sm text-muted-foreground'>No videos matched the title and length.</p>
        )}
        {results?.map((video) => {
          const link = 'https://www.youtube.com/watch?v=' + video.id;
          return (
            <div className='flex gap-2 items-center' key={video.id}>
              <button
                type='button'
                className='min-w-0 flex-1 text-left rounded-md border p-2 text-sm hover:bg-muted aria-pressed:bg-muted aria-pressed:border-foreground [overflow-wrap:anywhere]'
                aria-pressed={url === link}
                onClick={() => select(link)}
              >
                <span className='block font-medium'>{video.title}</span>
                <span className='text-muted-foreground'>
                  {video.channel} · {time(video.duration)}
                </span>
              </button>
              <a
                className='text-sm underline'
                href={link}
                target='_blank'
                rel='noreferrer'
                aria-label={'Watch ' + video.title}
              >
                Watch
              </a>
            </div>
          );
        })}
        <Input
          aria-label='YouTube video link'
          type='url'
          value={url}
          onChange={(e) => select(e.target.value)}
          placeholder='https://www.youtube.com/watch?v=…'
        />
        {url && (
          <>
            <label className='flex items-start gap-2 text-sm'>
              <input
                type='checkbox'
                className='mt-1'
                checked={allowed}
                onChange={(e) => setAllowed(e.target.checked)}
              />
              I have permission to download and convert this video.
            </label>
            <Button
              type='button'
              variant='outline'
              disabled={!allowed}
              onClick={() => request(false)}
            >
              Prepare MP3
            </Button>
          </>
        )}
        <p aria-live='polite' className='text-sm'>
          {busy || message}
        </p>
      </div>
    </details>
  );
}

function Recording({ track, onReset }) {
  const [album, setAlbum] = useState(null);
  const [stream, setStream] = useState(null);
  const [played, setPlayed] = useState(false);
  const [file, setFile] = useState(null);
  const audioRef = useRef(null);
  const pending = useRef(null);
  const staged = useRef(null);
  const [percent, setPercent] = useState(null);
  const [canCancel, setCanCancel] = useState(false);
  useEffect(() => () => pending.current?.abort(), []);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [lyrics, setLyrics] = useState('');
  const [lyricsError, setLyricsError] = useState('');
  async function loadLyrics(event) {
    const selected = event.target.files?.[0];
    if (!selected) return;
    event.target.value = '';
    setBusy('Reading lyrics…');
    try {
      if (!/\.(txt|lrc)$/i.test(selected.name) || selected.size > 65536) throw new Error();
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await selected.arrayBuffer());
      if (!text.trim() || text.includes('\0')) throw new Error();
      setLyrics(text);
      setLyricsError('');
    } catch {
      setLyricsError('Choose a nonempty UTF-8 .txt or .lrc file up to 64 KB, or paste lyrics.');
    } finally {
      setBusy('');
    }
  }
  const [authorized, setAuthorized] = useState(false);
  const [published, setPublished] = useState(null);
  const cache = useQueryClient();
  useEffect(() => {
    if (!file || !audioRef.current) return;
    const url = URL.createObjectURL(file);
    audioRef.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function choose(audio, candidate = null) {
    staged.current = null;
    setStream(candidate);
    setPlayed(false);
    setAuthorized(false);
    setError('');
    setFile(null);
    if (!audio) return;
    if (!audio.size || audio.size > maxSize) {
      setError('Choose a nonempty MP3 up to 32 MB');
      return;
    }
    setFile(audio);
  }

  async function load(e) {
    e.preventDefault();
    setBusy('Downloading…');
    choose(null);
    try {
      choose(await download(e.currentTarget.elements.url.value));
    } catch {
      setError(
        'Use a direct HTTPS MP3 link up to 32 MB that allows browser downloads, or select a file.'
      );
    } finally {
      setBusy('');
    }
  }

  async function publish() {
    if (pending.current) return;
    if (new Blob([lyrics.trim()]).size > 65536) {
      setError('Reduce lyrics to 64 KB or less.');
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    const config = { withCredentials: true, signal: controller.signal };
    let stage = 'prepare';
    setError('');
    try {
      if (file && !staged.current) {
        setBusy('Preparing upload…');
        setCanCancel(true);
        const { data } = await axios.post(
          endpoint + '/presign',
          { trackId: track.id, size: file.size, authorized },
          { ...config, timeout: 15000 }
        );
        const ticket = data.data;
        stage = 'upload';
        setPercent(0);
        setBusy('Uploading…');
        await sendMusicFile(ticket, file, controller, setPercent);
        staged.current = ticket.uploadId;
      }
      stage = 'publish';
      setCanCancel(false);
      setPercent(null);
      setBusy(stream ? 'Publishing stream…' : 'Checking audio and publishing…');
      const result = await axios.post(
        endpoint,
        {
          trackId: track.id,
          albumId: album?.id ?? '',
          authorized,
          ...(lyrics.trim() ? { lyrics: lyrics.trim() } : {}),
          ...(stream ? { audiusId: stream.id } : { uploadId: staged.current }),
        },
        { ...config, timeout: 35000 }
      );
      setPublished(result.data.data);
      void cache.invalidateQueries({ queryKey: songKeys.all });
    } catch (err) {
      if (err.response?.status === 400) staged.current = null;
      if (axios.isCancel(err)) setError('Upload canceled. Your file is still selected.');
      else if (controller.signal.aborted) setError(err.message);
      else setError(uploadMessage(err, stage));
    } finally {
      pending.current = null;
      setCanCancel(false);
      setPercent(null);
      setBusy('');
    }
  }

  if (published)
    return (
      <Card className='p-5 space-y-4'>
        <h2 className='font-semibold'>{published.name} is in the shared catalog</h2>
        <div className='flex flex-wrap gap-2'>
          <Button onClick={onReset}>Add another</Button>
          {published.album_id && (
            <Button asChild variant='outline'>
              <Link to={'/album/' + published.album_id}>View album</Link>
            </Button>
          )}
        </div>
      </Card>
    );

  return (
    <div className='space-y-3'>
      <fieldset disabled={!!busy} className='min-w-0 space-y-5'>
        <Card className='p-4 flex gap-3 items-center'>
          {album && <img className='size-12 rounded-md' alt='' src={album.image?.[1]?.link} />}
          <div className='min-w-0 flex-1'>
            <h2 className='font-semibold'>{track.name}</h2>
            <p className='text-sm text-muted-foreground'>
              {track.artist} · {time(track.duration)}
            </p>
            <p className='text-sm text-muted-foreground'>
              {album?.name || track.album} · {track.year}
            </p>
          </div>
          <Button variant='ghost' size='sm' onClick={onReset}>
            Change
          </Button>
        </Card>
        <Card className='p-4 sm:p-6 space-y-3'>
          <h2 className='font-semibold'>
            Link an album{' '}
            <span className='text-sm font-normal text-muted-foreground'>Optional</span>
          </h2>
          <p className='text-sm text-muted-foreground'>
            Select the matching release to use its cover and add the song to its track list.
          </p>
          <Lookup kind='albums' initial={track.album} selected={album} onSelect={setAlbum} />
        </Card>
        <Card className='space-y-4 p-4 sm:p-6'>
          <h2 className='font-semibold'>Full recording</h2>
          <AudiusResults
            track={track}
            selected={stream}
            onSelect={(candidate) => choose(null, candidate)}
          />
          {stream ? (
            <div className='space-y-3'>
              {stream.url && (
                <a href={stream.url} target='_blank' rel='noreferrer' className='text-sm underline'>
                  View on Audius
                </a>
              )}
              {/* oxlint-disable-next-line jsx-a11y/media-has-caption -- Provider supplies only audio for this recording. */}
              <audio
                key={stream.id}
                aria-label='Audius preview'
                controls
                preload='none'
                className='w-full'
                src={stream.stream}
                onPlaying={() => {
                  setPlayed(true);
                  setError('');
                }}
                onError={() => {
                  setPlayed(false);
                  setAuthorized(false);
                  setError('Stream unavailable. Choose another recording or use an MP3.');
                }}
              />
              <Button type='button' variant='outline' size='sm' onClick={() => choose(null)}>
                Use an MP3 instead
              </Button>
            </div>
          ) : (
            <div className='space-y-3 border-t pt-4'>
              <YoutubeImport track={track} choose={choose} busy={busy} setBusy={setBusy} />
              <p className='text-sm text-muted-foreground'>
                Use a direct MP3 link or choose a file up to 32 MB. Streaming pages and previews
                won’t work.
              </p>
              <form className='flex gap-2' onSubmit={load}>
                <Input
                  className='min-w-0'
                  type='url'
                  name='url'
                  placeholder='https://…'
                  aria-label='Direct MP3 link'
                  required
                />
                <Button type='submit' variant='outline'>
                  Load
                </Button>
              </form>
              <Input
                type='file'
                aria-label='MP3 file'
                accept='.mp3,audio/mpeg'
                onChange={(e) => {
                  choose(e.target.files[0]);
                  e.target.value = '';
                }}
              />
              {file && (
                <div className='space-y-2'>
                  <p className='text-sm truncate'>{file.name}</p>
                  {/* oxlint-disable-next-line jsx-a11y/media-has-caption -- Local recording preview has no caption source. */}
                  <audio
                    controls
                    className='w-full'
                    ref={audioRef}
                    aria-label={track.name + ' audio preview'}
                    onError={() => setError('This file could not be played. Check the MP3 source.')}
                  />
                </div>
              )}
            </div>
          )}
          <details className='space-y-3'>
            <summary className='cursor-pointer text-sm font-medium'>Add lyrics (optional)</summary>
            <p className='text-sm text-muted-foreground'>
              Paste lyrics or load a UTF-8 .txt or .lrc file up to 64 KB. For synced lyrics, time at
              least four lines like [00:12.50] First line.
            </p>
            <Input
              type='file'
              aria-label='Load lyrics file'
              accept='.txt,.lrc'
              onChange={loadLyrics}
            />
            <Textarea
              rows={6}
              aria-label='Lyrics'
              placeholder='One line at a time…'
              value={lyrics}
              onChange={(e) => {
                setLyrics(e.target.value);
                setLyricsError('');
              }}
            />
            {lyricsError && (
              <p role='alert' className='text-sm text-destructive'>
                {lyricsError}
              </p>
            )}
            {(lyrics || lyricsError) && (
              <Button
                type='button'
                variant='outline'
                size='sm'
                onClick={() => {
                  setLyrics('');
                  setLyricsError('');
                }}
              >
                Clear lyrics
              </Button>
            )}
          </details>
          <label className='flex items-start gap-2 text-sm'>
            <input
              type='checkbox'
              className='mt-1'
              checked={authorized}
              onChange={(e) => setAuthorized(e.target.checked)}
            />
            <span>
              {stream
                ? 'I checked the recording and have permission to stream it in SyncVibe.'
                : 'I have permission to store this MP3 in public R2 storage and share it with everyone on SyncVibe.'}
              {lyrics.trim() && ' I also have permission to share these lyrics.'}
            </span>
          </label>
          {percent !== null && (
            <Progress className='h-2' aria-label='MP3 upload progress' value={percent} />
          )}
          {error && (
            <p role='alert' className='text-destructive text-sm'>
              {error}
            </p>
          )}
          <Button
            className='w-full'
            disabled={!!lyricsError || (!file && !(stream && played)) || !authorized || !!busy}
            onClick={publish}
          >
            <Upload />
            <span aria-live='polite'>
              {percent !== null
                ? 'Uploading ' + percent + '%'
                : busy ||
                  (error && (file || stream)
                    ? 'Retry publishing'
                    : stream
                      ? 'Publish stream'
                      : 'Publish to catalog')}
            </span>
          </Button>
        </Card>
      </fieldset>
      {canCancel && (
        <Button
          className='w-full'
          variant='outline'
          type='button'
          onClick={() => pending.current?.abort()}
        >
          Cancel upload
        </Button>
      )}
    </div>
  );
}

export default function PublishMusic() {
  const { user } = useProfile();
  const [track, setTrack] = useState(null);
  if (!user?.adminPermissions?.includes('music.manage'))
    return <Navigate to={paths.library} replace />;
  return (
    <div className='mx-auto max-w-2xl px-4 pt-6 pb-32 space-y-5'>
      <Link
        className='inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground'
        to={paths.library}
      >
        <ArrowLeft size={16} />
        Library
      </Link>
      <h1 className='text-3xl font-bold tracking-tight'>Add music</h1>
      {track ? (
        <Recording track={track} onReset={() => setTrack(null)} />
      ) : (
        <Card className='space-y-4 p-4 sm:p-6'>
          <h2 className='font-semibold'>Find a recording</h2>
          <p className='text-sm text-muted-foreground'>
            Search the iTunes catalog for song details. Choose a recording to find Audius streams or
            add your own MP3.
          </p>
          <Lookup kind='tracks' onSelect={setTrack} />
        </Card>
      )}
    </div>
  );
}
