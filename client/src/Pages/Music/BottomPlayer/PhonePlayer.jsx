import he from 'he';
import { ChevronDown, ChevronUp, Music2, Speaker, WifiOff } from 'lucide-react';
import { useRef } from 'react';
import { Link } from 'react-router-dom';
import { SheetTitle } from '@/components/ui/sheet';
import LikeButton from '@/components/Music/LikeButton';
import LyricsUnder, { useShownLyrics } from '@/components/Lyrics/LyricsUnder';
import { ownPosition, seekOwn } from '@/components/Lyrics/positions';
import { usePlayerStore } from '@/stores/playerStore';
import { usePlayerSessionStore, usePlayingOn, useLinkNotice } from '@/stores/playerSessionStore';
import { paths } from '@/lib/paths';
import { MusicControls, ProgressBarMusic } from '../Common';
import { DevicePicker, PlayingOnNotice } from './DevicePicker';
import './phonePlayer.css';

export function PhoneDevice() {
  const live = usePlayerSessionStore((s) => s.live);
  const { remote } = usePlayingOn();
  const notice = useLinkNotice();
  const label = (
    <>
      {notice?.kind === 'offline' ? (
        <WifiOff aria-label='Offline' size={15} />
      ) : (
        <Speaker size={15} />
      )}
      <span className='truncate'>{remote?.name || 'This phone'}</span>
    </>
  );
  const style =
    'pointer-events-auto flex h-11 min-w-0 max-w-[55%] items-center gap-1.5 text-sm font-semibold text-foreground/70';
  return live ? (
    <DevicePicker side='bottom' align='center'>
      <button
        type='button'
        className={style}
        aria-label={`Playing on ${remote?.name || 'this phone'}. Choose a device`}
      >
        {label}
        <ChevronDown size={16} />
      </button>
    </DevicePicker>
  ) : (
    <span className={style}>{label}</span>
  );
}

function ArtworkLyrics({ song, next }) {
  const lyrics = useShownLyrics(song.id);
  return (
    <div className='phone-lyrics' data-visible={!!lyrics}>
      <LyricsUnder
        size='artwork'
        songId={song.id}
        nextSongId={next?.id}
        songName={he.decode(song.name || '')}
        getPosition={ownPosition}
        onSeek={seekOwn}
        active
      />
    </div>
  );
}

export default function PhonePlayer({ song, onQueue, onClose, count }) {
  const { remote } = usePlayingOn();
  const needsTap = usePlayerSessionStore((s) => s.needsTap);
  const notice = useLinkNotice();
  const list = usePlayerStore((s) => s.playlist);
  const index = list.findIndex((item) => item.id === song.id);
  const next = index >= 0 ? list[index + 1] : null;
  const image = song.image?.[2]?.link || song.image?.[1]?.link || song.image?.[0]?.link;
  const thumb = next?.image?.[1]?.link || next?.image?.[0]?.link;
  const artists = song.artist_map?.primary_artists?.length
    ? song.artist_map.primary_artists
    : song.artist_map?.artists;
  const start = useRef(null);
  const endSwipe = (event) => {
    const from = start.current;
    start.current = null;
    if (!from) return;
    const dx = event.changedTouches[0].clientX - from.clientX;
    const dy = event.changedTouches[0].clientY - from.clientY;
    if (Math.abs(dy) > 55 && Math.abs(dy) > Math.abs(dx) * 1.4) {
      // On short screens, let a swipe scroll until it starts at the corresponding edge.
      if (dy > 0 && from.atTop) onClose();
      if (dy < 0 && from.atBottom) onQueue();
    } else if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4 && list.length > 1) {
      const player = usePlayerStore.getState();
      if (dx < 0) player.handleNextSong(false);
      else player.handlePrevSong();
    }
  };
  return (
    <div className='phone-player relative isolate h-full overflow-hidden bg-background text-foreground'>
      {image && (
        <img
          src={image}
          alt=''
          className='pointer-events-none absolute inset-0 -z-10 size-full scale-150 object-cover opacity-15 blur-3xl'
        />
      )}
      <div
        className='phone-player-body'
        onTouchStart={(event) => {
          const { scrollTop, scrollHeight, clientHeight } = event.currentTarget;
          start.current =
            event.touches.length === 1 &&
            event.currentTarget.contains(event.target) &&
            !event.target.closest('[data-seek]')
              ? {
                  clientX: event.touches[0].clientX,
                  clientY: event.touches[0].clientY,
                  atTop: scrollTop <= 1,
                  atBottom: scrollTop + clientHeight >= scrollHeight - 1,
                }
              : null;
        }}
        onTouchEnd={endSwipe}
        onTouchCancel={() => {
          start.current = null;
        }}
      >
        <div className='phone-art-space'>
          <div className='phone-art relative isolate overflow-hidden rounded-[18px] bg-muted'>
            {image ? (
              <img
                key={song.id}
                src={image}
                alt=''
                draggable={false}
                className='size-full object-cover'
              />
            ) : (
              <Music2 className='absolute inset-0 m-auto size-16 text-muted-foreground' />
            )}
            <ArtworkLyrics song={song} next={next} />
          </div>
        </div>
        <div className='phone-panel'>
          <div className='flex items-center gap-2'>
            <div className='min-w-0 flex-1' key={song.id}>
              <SheetTitle className='truncate text-[27px] leading-8 font-bold tracking-[-0.6px]'>
                {he.decode(song.name || '')}
              </SheetTitle>
              <div className='mt-0.5 truncate text-[15px] leading-5 font-medium text-foreground/70'>
                {artists?.length
                  ? artists.map((artist, i) => (
                      <span key={artist.id || i}>
                        {i > 0 && ', '}
                        {artist.id ? (
                          <Link to={paths.artist(artist.id)} onClick={onClose}>
                            {he.decode(artist.name || '')}
                          </Link>
                        ) : (
                          he.decode(artist.name || '')
                        )}
                      </span>
                    ))
                  : he.decode(song.primary_artists || 'Unknown artist')}
              </div>
            </div>
            <LikeButton song={song} className='size-11 text-foreground [&_svg]:size-5' />
          </div>
          <div data-seek>
            <ProgressBarMusic isTimeVisible remaining />
          </div>
          <MusicControls size='phone' />
          {(remote || needsTap || notice?.lostRemote || notice?.kind === 'weak') && (
            <PlayingOnNotice />
          )}
          <button
            type='button'
            aria-label='Open queue'
            onClick={onQueue}
            className='flex h-[60px] w-full items-center gap-2.5 rounded-[18px] bg-foreground/[0.055] pr-3.5 pl-2 text-left active:bg-foreground/10'
          >
            {thumb ? (
              <img src={thumb} alt='' className='size-[42px] rounded-[9px] object-cover' />
            ) : (
              <span className='grid size-[42px] place-items-center text-foreground/70 max-[359px]:w-7'>
                <Music2 size={17} fill='currentColor' />
              </span>
            )}
            <span className='min-w-0 flex-1'>
              <span className='block text-[11px] font-semibold text-foreground/70'>
                {next ? 'Up next' : 'Queue'}
              </span>
              <span className='block truncate text-[15px] leading-5 font-semibold max-[359px]:text-[13px]'>
                {next ? he.decode(next.name || '') : 'Nothing after this song'}
              </span>
            </span>
            {count > 0 && (
              <span className='text-[13px] font-semibold text-foreground/70 tabular-nums'>
                {count}
              </span>
            )}
            <ChevronUp size={20} />
          </button>
        </div>
      </div>
    </div>
  );
}
