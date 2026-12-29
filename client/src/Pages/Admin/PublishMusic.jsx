import { useImportMatches } from './useImportMatches';
import { recordingTitle } from './importMatches';
import { ConvertLyrics } from '@/components/Lyrics/LyricsEditor';
import { useEffect, useRef, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import {
  ArrowLeft,
  Plus,
  Check,
  Music2,
  Search,
  Upload,
  Disc3,
  FileAudio,
  Link2,
  Youtube,
  Radio,
  ChevronDown,
  TextQuote,
  CloudUpload,
  LoaderCircle,
  X,
  FileUp,
  CircleAlert,
} from 'lucide-react';
import { useProfile } from '@/Context/Context';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { songKeys } from '@/api/music/songs';
import { paths } from '@/lib/paths';

import { Progress } from '@/components/ui/progress';
import { endpoint, sendMusicFile, uploadMessage } from './musicUpload';

const sources = [
  ['File', FileAudio],
  ['Search', Search],
  ['Link', Link2],
  ['YouTube', Youtube],
  ['Audius', Radio],
];
const maxSize = 32 * 1024 * 1024;
const time = (seconds) => Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');

function Lookup({ kind, initial = '', onSelect, selected, onSearch }) {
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
          onSearch?.(value);
          if (value === q && q) void refetch();
          else setQ(value);
        }}
      >
        <Input
          className='min-w-0 flex-1'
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
      <div aria-live='polite' className='text-sm text-muted-foreground empty:hidden'>
        {isFetching
          ? 'Searching…'
          : isError
            ? 'Search unavailable. Try again.'
            : data?.length === 0
              ? 'No matches. Try a different spelling.'
              : null}
      </div>
      <div className={albums ? 'max-h-64 overflow-y-auto divide-y' : 'divide-y'}>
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
            <span className='min-w-0 flex-1 text-sm [overflow-wrap:anywhere]'>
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

async function download(url, track) {
  if (new URL(url).hostname === 'pendujatt.com.se') {
    const { data } = await axios.post(
      endpoint + '/pendujatt',
      { url, trackId: track.id },
      { responseType: 'blob', timeout: 30000, withCredentials: true }
    );
    if (data.type !== 'audio/mpeg') throw new Error();
    return new File([data], track.name + '.mp3', { type: 'audio/mpeg' });
  }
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

function PenduSearch({ track, load, busy }) {
  const [term, setTerm] = useState(() => recordingTitle(track.name));
  const [query, setQuery] = useState(term);
  const { data, isFetching, isError, refetch } = useQuery({
    queryKey: ['music-upload', 'pendujatt', query],
    queryFn: async ({ signal }) =>
      (
        await axios.get(endpoint + '/pendujatt', {
          params: { q: query },
          signal,
          timeout: 12000,
          withCredentials: true,
        })
      ).data.data,
    staleTime: 300000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  return (
    <div className='space-y-3'>
      <h3 className='text-sm font-medium'>Search PenduJatt</h3>
      <form
        className='flex gap-2'
        onSubmit={(e) => {
          e.preventDefault();
          if (query === term.trim()) void refetch();
          else setQuery(term.trim());
        }}
      >
        <Input
          aria-label='PenduJatt search'
          className='min-w-0 flex-1'
          maxLength={120}
          value={term}
          onChange={(e) => setTerm(e.target.value)}
        />
        <Button type='submit' variant='outline' disabled={!term.trim() || isFetching}>
          Search
        </Button>
      </form>
      <p aria-live='polite' className='text-xs text-muted-foreground'>
        {busy ||
          (isFetching
            ? 'Searching for recordings…'
            : isError
              ? 'Search unavailable. Try again or use Link.'
              : !data?.length
                ? 'No song pages found. Try a shorter title or use Link.'
                : 'Only load recordings you have permission to download.')}
      </p>
      {!isFetching && (
        <div className='max-h-60 overflow-y-auto divide-y'>
          {data?.map((item) => (
            <button
              key={item.url}
              type='button'
              className='w-full flex items-center gap-3 py-3 px-1 text-left text-sm hover:bg-muted rounded-lg'
              onClick={() => load(item.url)}
            >
              <span className='flex-1 min-w-0 [overflow-wrap:anywhere]'>
                <strong className='block'>{item.title}</strong>
                <span className='text-muted-foreground'>{item.artist}</span>
              </span>
              <span className='text-xs font-medium btn-surface rounded-lg px-3 py-2'>Load</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function AudiusResults({ track, selected, onSelect }) {
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['music-upload', 'audius', track.id],
    queryFn: async ({ signal }) =>
      (
        await axios.get(endpoint + '/audius', {
          params: { q: track.id },
          timeout: 15000,
          signal,
          withCredentials: true,
        })
      ).data.data,
    staleTime: 60000,
    retry: false,
  });
  return (
    <div className='space-y-3'>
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
    <div className='space-y-3'>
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
  );
}

function OptionRow({ icon: Icon, title, value, open, onToggle, children }) {
  return (
    <div>
      <button
        type='button'
        className='flex w-full items-center gap-3 py-4 text-sm text-left hover:text-muted-foreground'
        aria-expanded={open}
        onClick={onToggle}
      >
        <Icon className='size-4 shrink-0 text-muted-foreground' />
        <span className='font-medium'>{title}</span>
        <span className='min-w-0 flex-1 truncate text-right text-xs text-muted-foreground'>
          {value || 'Optional'}
        </span>
        <ChevronDown
          className={'size-4 shrink-0 transition-transform ' + (open ? 'rotate-180' : '')}
        />
      </button>
      {open && <div className='space-y-3 pb-4'>{children}</div>}
    </div>
  );
}

function LyricsMatch({ trackId, onUse }) {
  const [original, setOriginal] = useState(false);
  const { data, isFetching, isError, refetch } = useQuery({
    queryKey: ['music-upload', 'lyrics', trackId],
    queryFn: async ({ signal }) =>
      (
        await axios.get(endpoint + '/lyrics', {
          params: { q: trackId },
          signal,
          timeout: 45000,
          withCredentials: true,
        })
      ).data.data,
    retry: false,
    staleTime: 300000,
    refetchOnWindowFocus: false,
  });
  const preview = (!original && data?.hinglish) || data?.text;
  return (
    <div aria-live='polite' className='rounded-xl bg-muted/50 p-3 text-sm'>
      {isFetching ? (
        <p className='flex items-center gap-2'>
          <LoaderCircle className='size-4 motion-safe:animate-spin' />
          Finding lyrics on LRCLIB…
        </p>
      ) : isError ? (
        <p>
          Lyrics lookup unavailable.{' '}
          <button type='button' className='underline' onClick={() => refetch()}>
            Try again
          </button>
        </p>
      ) : !data?.text ? (
        'No match on LRCLIB. You can still add your own lyrics.'
      ) : (
        <>
          <div className='flex items-center justify-between gap-2'>
            <p className='font-medium'>
              {data.kind === 'synced' ? 'Synced' : 'Plain'} lyrics{' '}
              <span className='block text-xs text-muted-foreground'>LRCLIB</span>
            </p>
            <Button type='button' size='sm' onClick={() => onUse(preview)}>
              Use lyrics
            </Button>
          </div>
          {data.hinglish && (
            <button
              type='button'
              className='mt-2 text-xs underline'
              onClick={() => setOriginal(!original)}
            >
              {original ? 'Show Hinglish' : 'Hinglish · Show original'}
            </button>
          )}
          <p className='mt-3 max-h-32 overflow-y-auto whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]'>
            {preview}
          </p>
        </>
      )}
    </div>
  );
}

function Recording({ track, onReset }) {
  const smart = useImportMatches(track);
  const [manual, setManual] = useState(false);
  const [source, setSource] = useState('File');
  const [option, setOption] = useState(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [albumChoice, setAlbum] = useState();
  const album = albumChoice === undefined ? smart.album : albumChoice;
  const [chosenStream, setStream] = useState();
  const recommended = smart.matches[0];
  const stream =
    chosenStream === undefined &&
    !manual &&
    !smart.lookingForAudio &&
    recommended?.score >= 95 &&
    recommended.score !== smart.matches[1]?.score
      ? recommended.item
      : chosenStream;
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
  const [draft, setLyrics] = useState();
  const lyrics = draft ?? smart.lyrics?.text ?? '';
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
      setAuthorized(false);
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
    setPreviewFailed(false);
    setStream(candidate);
    setPlayed(false);
    setAuthorized(false);
    setError('');
    setFile(null);
    if (!audio) return;
    if (!/\.mp3$/i.test(audio.name) && audio.type !== 'audio/mpeg') {
      setError('Choose an MP3 file. Other formats aren’t supported.');
      return;
    }
    if (!audio.size || audio.size > maxSize) {
      setError('Choose a nonempty MP3 up to 32 MB');
      return;
    }
    setFile(audio);
  }

  async function load(url) {
    setBusy('Downloading…');
    choose(null);
    try {
      choose(await download(url, track));
    } catch (error) {
      const body = error.response?.data;
      const reason =
        body instanceof Blob
          ? await body
              .text()
              .then(JSON.parse)
              .catch(() => null)
          : null;
      setError(
        reason?.message || 'Could not load the recording. Check the link or choose an MP3 file.'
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
      setBusy(stream ? 'Publishing stream…' : 'Publishing…');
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
        <div className='flex gap-2'>
          <Button className='px-3' onClick={onReset}>
            Add another
          </Button>
          {published.album_id && (
            <Button asChild variant='outline' className='px-3'>
              <Link to={'/album/' + published.album_id}>View album</Link>
            </Button>
          )}
        </div>
      </Card>
    );

  const ready = !!(file || stream);
  if (smart.duplicate?.id === 'upload-' + track.id)
    return (
      <Card className='p-5 space-y-3'>
        <h2 className='font-semibold'>{track.name} is already in the shared catalog</h2>
        <div className='flex gap-2'>
          <Button size='sm' onClick={onReset}>
            Change song
          </Button>
          {smart.duplicate.album_id && (
            <Button asChild size='sm' variant='outline'>
              <Link to={'/album/' + smart.duplicate.album_id}>View album</Link>
            </Button>
          )}
        </div>
      </Card>
    );
  const showManual = manual || (!recommended && !smart.lookingForAudio) || !!error;
  const lyricCount = lyrics.trim() ? lyrics.trim().split('\n').length : 0;
  let lyricLabel = lyricCount ? lyricCount + ' ' + (lyricCount === 1 ? 'line' : 'lines') : null;
  if (draft === undefined) {
    if (smart.lookingForLyrics) lyricLabel = 'Searching…';
    else if (lyrics)
      lyricLabel = (smart.lyrics.kind === 'synced' ? 'Synced' : 'Plain') + ' · LRCLIB';
  }
  const cover = album?.image?.[1]?.link;
  return (
    <div className='bezel'>
      <div className='bezel-inner'>
        <fieldset disabled={!!busy} className='min-w-0'>
          <div className='flex items-center gap-3 bg-muted/40 p-4 sm:p-6 border-b'>
            {cover ? (
              <img className='size-14 sm:size-16 rounded-xl object-cover' src={cover} alt='' />
            ) : (
              <div className='grid size-14 sm:size-16 shrink-0 place-items-center rounded-xl bg-muted'>
                <Disc3 className='size-8 text-muted-foreground' />
              </div>
            )}
            <div className='min-w-0 flex-1'>
              <h2 className='font-semibold leading-tight [overflow-wrap:anywhere]'>{track.name}</h2>
              <p className='text-sm truncate'>{track.artist}</p>
              <p className='text-xs text-muted-foreground flex gap-1 mt-1'>
                <span className='truncate'>{album?.name || track.album}</span>
                <span className='shrink-0'>· {time(track.duration)}</span>
              </p>
            </div>
            <Button variant='outline' size='sm' className='px-2' onClick={onReset}>
              Change
            </Button>
          </div>
          <div className='px-4 sm:px-6'>
            {smart.duplicate && (
              <p role='alert' className='mt-4 rounded-lg bg-muted p-3 text-sm'>
                JioSaavn lists a matching recording. Check whether it plays before adding another
                copy.
                <strong className='block'>
                  {smart.duplicate.name} · {time(Number(smart.duplicate.duration))}
                </strong>
              </p>
            )}
            {smart.failed.length > 0 && (
              <p className='mt-3 text-xs text-muted-foreground'>
                Unavailable: {smart.failed.join(', ')}. You can still add details manually.
              </p>
            )}
            <section className='space-y-4 py-5'>
              <h2 className='font-semibold'>{ready ? 'Preview recording' : 'Choose audio'}</h2>
              {!ready ? (
                <>
                  {!manual && !error && (
                    <div className='space-y-3'>
                      {smart.lookingForAudio && (
                        <p
                          aria-live='polite'
                          className='flex items-center gap-2 text-sm text-muted-foreground'
                        >
                          <LoaderCircle className='size-4 motion-safe:animate-spin' />
                          Checking PenduJatt and Audius…
                        </p>
                      )}
                      {smart.matches.slice(0, 3).map(({ source: provider, item, score }) => (
                        <button
                          type='button'
                          key={item.id || item.url}
                          className='flex w-full items-center gap-3 rounded-xl border p-3 text-left hover:bg-muted'
                          onClick={() =>
                            provider === 'Audius' ? choose(null, item) : load(item.url)
                          }
                        >
                          <span className='min-w-0 flex-1 text-sm [overflow-wrap:anywhere]'>
                            <span className='block text-xs text-muted-foreground'>
                              {provider} · Review match · {score}/100
                            </span>
                            <strong className='block mt-1'>{item.title}</strong>
                            <span className='text-muted-foreground'>
                              {item.artist || item.uploader}
                              {item.duration ? ' · ' + time(item.duration) : ''}
                            </span>
                          </span>
                          <span className='btn-surface px-3 py-2 rounded-lg text-xs font-medium'>
                            {busy || 'Preview'}
                          </span>
                        </button>
                      ))}
                      {smart.matches.some((match) => match.source === 'PenduJatt') && (
                        <p className='text-xs text-muted-foreground'>
                          Preview downloads the MP3 and checks its length. Only load audio you have
                          permission to download.
                        </p>
                      )}
                      {!recommended && !smart.lookingForAudio && (
                        <p className='text-sm text-muted-foreground'>
                          No close audio match. Choose a source below.
                        </p>
                      )}
                    </div>
                  )}
                  {!showManual && (
                    <Button variant='outline' size='sm' onClick={() => setManual(true)}>
                      Choose another source
                    </Button>
                  )}
                  {showManual && (
                    <>
                      {(manual || error) && recommended && (
                        <button
                          className='text-sm underline'
                          type='button'
                          onClick={() => {
                            setManual(false);
                            setError('');
                          }}
                        >
                          Back to matches
                        </button>
                      )}
                      <fieldset
                        aria-label='Audio source'
                        className='min-w-0 grid grid-cols-5 rounded-xl p-1 bg-muted gap-0.5'
                      >
                        {sources.map(([name, Icon]) => (
                          <button
                            key={name}
                            type='button'
                            aria-pressed={source === name}
                            className='min-w-0 flex flex-col sm:flex-row items-center justify-center rounded-lg gap-1 sm:gap-2 py-2 text-[11px] min-[375px]:text-xs sm:text-sm font-medium text-muted-foreground hover:text-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm'
                            onClick={() => {
                              setSource(name);
                              setError('');
                            }}
                          >
                            <Icon className='size-4' />
                            {name}
                          </button>
                        ))}
                      </fieldset>
                      {source === 'File' && (
                        <label className='relative flex flex-col items-center gap-1 rounded-xl border border-dashed border-foreground/25 py-6 sm:py-8 hover:bg-muted/50 focus-within:ring-2 focus-within:ring-ring'>
                          <CloudUpload className='mb-2 size-7 text-muted-foreground' />
                          <span className='text-sm font-semibold'>Choose an MP3</span>
                          <span className='text-xs text-muted-foreground'>
                            <span className='hidden sm:inline'>or drop it here · </span>Up to 32 MB
                          </span>
                          <input
                            type='file'
                            className='absolute inset-0 size-full opacity-0 cursor-pointer'
                            aria-label='MP3 file'
                            accept='.mp3,audio/mpeg'
                            onChange={(e) => choose(e.target.files[0])}
                          />
                        </label>
                      )}
                      {source === 'Search' && <PenduSearch track={track} load={load} busy={busy} />}
                      {source === 'Link' && (
                        <form
                          className='space-y-2'
                          onSubmit={(e) => {
                            e.preventDefault();
                            void load(e.currentTarget.elements.url.value);
                          }}
                        >
                          <p className='text-sm text-muted-foreground'>
                            Paste a PenduJatt song page or a direct MP3 link up to 32 MB. Only load
                            audio you have permission to download.
                          </p>
                          <div className='flex gap-2'>
                            <Input
                              className='min-w-0 flex-1'
                              type='url'
                              name='url'
                              aria-label='Direct MP3 link or PenduJatt song page'
                              placeholder='https://…'
                              required
                            />
                            <Button type='submit'>{busy ? 'Loading…' : 'Load'}</Button>
                          </div>
                        </form>
                      )}
                      {source === 'YouTube' && (
                        <YoutubeImport
                          track={track}
                          choose={choose}
                          busy={busy}
                          setBusy={setBusy}
                        />
                      )}
                      {source === 'Audius' && (
                        <AudiusResults
                          track={track}
                          selected={stream}
                          onSelect={(candidate) => choose(null, candidate)}
                        />
                      )}
                    </>
                  )}
                </>
              ) : (
                <div className='space-y-3'>
                  <div className='flex items-center gap-2 rounded-xl bg-muted/50 pl-3 pr-1 py-1'>
                    <FileAudio className='size-4 shrink-0' />
                    <span className='flex-1 min-w-0 truncate text-sm'>
                      {file?.name || stream?.title}
                    </span>
                    {file && (
                      <span className='shrink-0 text-xs text-muted-foreground'>
                        {(file.size / 1048576).toFixed(2)} MB
                      </span>
                    )}
                    <Button
                      variant='ghost'
                      size='icon'
                      aria-label='Remove audio'
                      onClick={() => choose(null)}
                    >
                      <X />
                    </Button>
                  </div>
                  {stream ? (
                    <>
                      {stream.url && (
                        <a
                          href={stream.url}
                          target='_blank'
                          rel='noreferrer'
                          className='text-sm underline'
                        >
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

                      {!played && (
                        <p className='text-sm text-muted-foreground'>
                          Play the stream to check it before publishing.
                        </p>
                      )}
                    </>
                  ) : (
                    <>
                      {/* oxlint-disable-next-line jsx-a11y/media-has-caption -- Local audio preview. */}
                      <audio
                        controls
                        className='w-full h-11'
                        ref={audioRef}
                        aria-label={track.name + ' audio preview'}
                        onError={() => {
                          setPreviewFailed(true);
                          setError(
                            'This file could not be played. Remove it and choose another MP3.'
                          );
                        }}
                      />
                    </>
                  )}
                </div>
              )}
              {error && !ready && (
                <p role='alert' className='text-sm text-destructive'>
                  {error}
                </p>
              )}
            </section>
            <div className='border-y divide-y'>
              <OptionRow
                icon={Disc3}
                title='Link album'
                value={
                  album
                    ? album.name + (album.id === track.release?.id ? ' · iTunes' : ' · JioSaavn')
                    : null
                }
                open={option === 'album'}
                onToggle={() => setOption(option === 'album' ? null : 'album')}
              >
                <p className='text-sm text-muted-foreground'>
                  Choose a release to use its cover and link this song.
                </p>
                {album && (
                  <Button variant='outline' size='sm' onClick={() => setAlbum(null)}>
                    Unlink album
                  </Button>
                )}
                {track.release && album?.id !== track.release.id && (
                  <button
                    type='button'
                    className='flex items-center w-full gap-3 p-3 text-left rounded-xl border hover:bg-muted'
                    onClick={() => {
                      setAlbum(track.release);
                      setOption(null);
                    }}
                  >
                    <img
                      className='size-12 shrink-0 rounded-md'
                      src={track.release.image[1].link}
                      alt=''
                    />
                    <span className='min-w-0 flex-1 text-sm [overflow-wrap:anywhere]'>
                      <span className='block text-xs text-muted-foreground'>
                        From this recording
                      </span>
                      <strong className='block'>{track.release.name}</strong>
                      <span className='text-xs text-muted-foreground'>
                        iTunes{track.release.year ? ' · ' + track.release.year : ''} · Uploaded
                        tracks only
                      </span>
                    </span>
                    <Plus className='size-4 shrink-0' />
                  </button>
                )}
                <p className='text-sm font-medium'>Search JioSaavn albums</p>
                <Lookup
                  kind='albums'
                  initial={track.album}
                  selected={album}
                  onSelect={(item) => {
                    setAlbum(item);
                    setOption(null);
                  }}
                />
              </OptionRow>
              <OptionRow
                icon={TextQuote}
                title='Lyrics'
                value={lyricsError ? 'Check file' : lyricLabel}
                open={option === 'lyrics'}
                onToggle={() => setOption(option === 'lyrics' ? null : 'lyrics')}
              >
                {lyrics && smart.lyrics?.hinglish && lyrics === smart.lyrics.text && (
                  <Button
                    type='button'
                    size='sm'
                    variant='outline'
                    onClick={() => {
                      setAuthorized(false);
                      setLyrics(smart.lyrics.hinglish);
                    }}
                  >
                    Use Hinglish spelling
                  </Button>
                )}
                {!lyrics.trim() && (
                  <LyricsMatch
                    trackId={track.id}
                    onUse={(text) => {
                      setLyrics(text);
                      setLyricsError('');
                      setAuthorized(false);
                    }}
                  />
                )}
                <p className='text-sm text-muted-foreground'>
                  Paste text or load a UTF-8 file up to 64 KB. For synced lyrics, time at least four
                  lines like [00:12.50] First line.
                </p>
                <label className='relative inline-flex gap-2 items-center rounded-lg btn-surface px-3 h-10 text-sm font-medium focus-within:ring-2 focus-within:ring-ring'>
                  <FileUp className='size-4' />
                  Load .txt or .lrc
                  <input
                    className='absolute inset-0 size-full opacity-0 cursor-pointer'
                    type='file'
                    aria-label='Load lyrics file'
                    accept='.txt,.lrc'
                    onChange={loadLyrics}
                  />
                </label>
                <Textarea
                  rows={6}
                  aria-label='Lyrics'
                  placeholder='One line at a time…'
                  value={lyrics}
                  onChange={(e) => {
                    setAuthorized(false);
                    setLyrics(e.target.value);
                    setLyricsError('');
                  }}
                />
                <ConvertLyrics
                  text={lyrics}
                  setBusy={setBusy}
                  onChange={(value) => {
                    setLyrics(value);
                    setLyricsError('');
                    setAuthorized(false);
                  }}
                />
                {busy === 'Converting lyrics…' && <output className='block text-sm'>{busy}</output>}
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
              </OptionRow>
            </div>
            {ready && (
              <div className='space-y-4 pt-5'>
                <label className='flex gap-3 items-start text-sm cursor-pointer'>
                  <input
                    type='checkbox'
                    className='mt-0.5 size-4 shrink-0 accent-foreground'
                    checked={authorized}
                    onChange={(e) => {
                      if (e.target.checked) {
                        // Freeze the reviewed draft while any slow provider finishes.
                        setStream(stream ?? null);
                        setAlbum(album);
                        setLyrics(lyrics);
                      }
                      setAuthorized(e.target.checked);
                    }}
                  />
                  <span>
                    {stream
                      ? 'I checked this stream and have permission to play it on SyncVibe.'
                      : 'I have permission to store this MP3 publicly on R2 and share it with everyone on SyncVibe.'}
                    {lyrics.trim() && ' I can also share these lyrics.'}
                  </span>
                </label>
                {error && (
                  <p
                    role='alert'
                    className='flex gap-2 rounded-lg p-3 bg-destructive/10 text-destructive text-sm'
                  >
                    <CircleAlert className='size-4 shrink-0 mt-0.5' />
                    {error}
                  </p>
                )}
                {percent !== null && (
                  <Progress className='h-2' aria-label='MP3 upload progress' value={percent} />
                )}
                <Button
                  className='w-full h-11 px-2'
                  disabled={
                    smart.checkingCatalog ||
                    !!lyricsError ||
                    previewFailed ||
                    (!!stream && !played) ||
                    !authorized ||
                    !!busy
                  }
                  onClick={publish}
                >
                  {busy || smart.checkingCatalog ? (
                    <LoaderCircle className='motion-safe:animate-spin' />
                  ) : (
                    <Upload />
                  )}
                  <span aria-live='polite'>
                    {percent !== null
                      ? 'Uploading ' + percent + '%'
                      : busy ||
                        (smart.checkingCatalog && 'Checking catalog…') ||
                        (error
                          ? 'Retry publishing'
                          : stream
                            ? 'Publish stream'
                            : 'Publish to catalog')}
                  </span>
                </Button>
              </div>
            )}
          </div>
        </fieldset>
        <div className='px-4 sm:px-6 pb-5'>
          {canCancel && (
            <Button
              className='w-full mt-2'
              variant='outline'
              onClick={() => pending.current?.abort()}
            >
              Cancel upload
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

export default function PublishMusic() {
  const { user } = useProfile();
  const heading = useRef(null);
  const [query, setQuery] = useState('');
  const [track, setTrack] = useState(null);
  if (!user?.adminPermissions?.includes('music.manage'))
    return <Navigate to={paths.library} replace />;
  return (
    <div className='mx-auto max-w-2xl px-3 sm:px-6 pt-5 pb-36 space-y-4'>
      <Link
        className='inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground'
        to={paths.library}
      >
        <ArrowLeft size={16} />
        Library
      </Link>
      <h1 ref={heading} tabIndex={-1} className='scroll-mt-5 text-3xl font-bold tracking-tight'>
        Add music
      </h1>
      {track ? (
        <Recording track={track} onReset={() => setTrack(null)} />
      ) : (
        <Card className='space-y-4 p-4 sm:p-6'>
          <h2 className='font-semibold'>Find your song</h2>
          <p className='text-sm text-muted-foreground'>
            Choose a recording to find audio, match the album and look up lyrics.
          </p>
          <Lookup
            kind='tracks'
            initial={query}
            onSearch={setQuery}
            onSelect={(item) => {
              setTrack(item);
              heading.current?.focus({ preventScroll: true });
              heading.current?.scrollIntoView({ block: 'nearest' });
            }}
          />
        </Card>
      )}
    </div>
  );
}
