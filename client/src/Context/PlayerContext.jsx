import { useContext, useEffect, useRef } from 'react';
import { Context } from './Context';
import { usePlayerStore } from '@/stores/playerStore';
import { recordPageClosing, recordPlayEnd, setPlayEventsEnabled } from '@/stores/playEvents';
import { useUserPlaylistsQuery } from '@/hooks/queries/usePlaylistQueries';
import { toast } from 'sonner';
import { ownsAudio, reportPosition } from '@/lib/player';
import { LONG_WAIT_MS, noteSongChange, noteWait, stepDown, streamUrlOf } from '@/lib/streamQuality';

/**
 * Plays `song` from the same spot in the stream for the current quality, after the quality
 * stepped down. Only if that is a different stream from the one loaded.
 */
const switchStream = (audio, song) => {
  const url = streamUrlOf(song);
  if (!url || url === audio.src) return false;
  const position = audio.currentTime || 0;
  const playing = !audio.paused;
  audio.src = url;
  const resume = () => {
    audio.removeEventListener('loadedmetadata', resume);
    if (position > 0) audio.currentTime = position;
    if (playing) audio.play().catch(() => {});
  };
  audio.addEventListener('loadedmetadata', resume);
  audio.load();
  return true;
};

export function PlayerProvider({ children }) {
  const { user, loading } = useContext(Context);
  const audioRef = useRef(null);
  const nextAudioRef = useRef(null);
  const prevSongIdRef = useRef(null);
  const lastUpdateTime = useRef(0);
  const retryCountRef = useRef(0);
  const retryTimerRef = useRef(null);
  const MAX_RETRIES = 3;

  const setAudioRefs = usePlayerStore((s) => s.setAudioRefs);
  const loadAndPlayCurrentSong = usePlayerStore((s) => s.loadAndPlayCurrentSong);
  const handleNextSong = usePlayerStore((s) => s.handleNextSong);
  const updateTime = usePlayerStore((s) => s.updateTime);
  const setDuration = usePlayerStore((s) => s.setDuration);
  const setPlaying = usePlayerStore((s) => s.setPlaying);
  const setLoading = usePlayerStore((s) => s.setLoading);
  const setUserPlaylist = usePlayerStore((s) => s.setUserPlaylist);
  const decrementSongsRemaining = usePlayerStore((s) => s.decrementSongsRemaining);

  const currentSong = usePlayerStore((s) => s.currentSong);
  const volume = usePlayerStore((s) => s.volume);

  const { data: userPlaylists } = useUserPlaylistsQuery({
    enabled: !!user && !loading,
  });

  useEffect(() => {
    if (userPlaylists) {
      setUserPlaylist(userPlaylists);
    }
  }, [userPlaylists, setUserPlaylist]);

  useEffect(() => {
    if (!loading) setPlayEventsEnabled(!!user);
  }, [user, loading]);

  useEffect(() => {
    window.addEventListener('pagehide', recordPageClosing);
    return () => window.removeEventListener('pagehide', recordPageClosing);
  }, []);

  useEffect(() => {
    if (audioRef.current && nextAudioRef.current) {
      setAudioRefs(audioRef.current, nextAudioRef.current);
    }
  }, [setAudioRefs]);

  useEffect(() => {
    retryCountRef.current = 0;
    if (currentSong?.id) noteSongChange();
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, [currentSong?.id]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const handleTimeUpdate = () => {
      if (!ownsAudio()) return;
      const now = Date.now();
      if (now - lastUpdateTime.current > 500) {
        updateTime(audio.currentTime);
        lastUpdateTime.current = now;
      }
    };

    const handleLoadedMetadata = () => {
      setDuration(audio.duration);
      audio.volume = volume;
    };

    const handleEnded = () => {
      if (!ownsAudio()) return;
      handleNextSong(true);
    };

    const handleError = () => {
      if (!audio.src || audio.src === window.location.href || !ownsAudio()) return;

      if (retryCountRef.current < MAX_RETRIES) {
        retryCountRef.current += 1;
        const delay = Math.pow(2, retryCountRef.current) * 500;
        console.warn(
          `Audio error, retrying (${retryCountRef.current}/${MAX_RETRIES}) in ${delay}ms`
        );
        setLoading(true);

        const savedTime = audio.currentTime || 0;
        // A stream that failed on a weak connection is retried smaller, if there's a smaller one.
        const song = usePlayerStore.getState().currentSong;
        const savedSrc = (stepDown() && song && streamUrlOf(song)) || audio.src;

        retryTimerRef.current = setTimeout(() => {
          retryTimerRef.current = null;
          audio.src = savedSrc;
          audio.load();

          const onCanPlayRetry = () => {
            audio.removeEventListener('canplay', onCanPlayRetry);
            if (savedTime > 0) {
              audio.currentTime = savedTime;
            }
            audio.play().catch(() => {
              setPlaying(false);
              setLoading(false);
            });
          };
          audio.addEventListener('canplay', onCanPlayRetry);
        }, delay);
      } else {
        console.error(`Audio failed after ${MAX_RETRIES} retries`);
        recordPlayEnd('error');
        setPlaying(false);
        setLoading(false);
        const name = usePlayerStore.getState().currentSong?.name;
        toast.error(name ? `Couldn't load “${name}”` : "Couldn't load this song", {
          id: 'audio-failed',
          description: 'Check your connection and try again.',
          action: {
            label: 'Retry',
            onClick: () => {
              retryCountRef.current = 0;
              audio.load();
              audio.play().catch(() => {});
            },
          },
        });
      }
    };

    // While another of your devices plays, this one's audio is silent and the store shows that
    // device's progress, so the audio element's own events must not overwrite it.
    const handlePause = () => {
      if (!ownsAudio()) return;
      if (!audio.ended) {
        setPlaying(false);
        // Also catches a pause from the keyboard or the system's media controls.
        reportPosition();
      }
    };

    // How long the audio waits for data decides the stream quality (lib/streamQuality). A wait
    // that goes on too long switches the song playing to a smaller stream, from the same spot.
    let waitingSince = 0;
    let waitTimer = null;
    const endWait = () => {
      clearTimeout(waitTimer);
      if (waitingSince) noteWait(Date.now() - waitingSince);
      waitingSince = 0;
    };

    const handlePlaying = () => {
      if (!ownsAudio()) return;
      endWait();
      retryCountRef.current = 0;
      setPlaying(true);
      setLoading(false);
      reportPosition();
    };

    const handleWaiting = () => {
      if (!ownsAudio()) return;
      setLoading(true);
      if (audio.paused || waitingSince) return;
      waitingSince = Date.now();
      clearTimeout(waitTimer);
      waitTimer = setTimeout(() => {
        if (!waitingSince || audio.paused || !ownsAudio()) return;
        waitingSince = 0;
        const song = usePlayerStore.getState().currentSong;
        if (song && stepDown()) switchStream(audio, song);
      }, LONG_WAIT_MS);
    };

    const handleCanPlay = () => {
      if (ownsAudio()) setLoading(false);
    };

    const handleEmptied = () => {
      clearTimeout(waitTimer);
      waitingSince = 0;
    };

    audio.addEventListener('timeupdate', handleTimeUpdate);
    audio.addEventListener('loadedmetadata', handleLoadedMetadata);
    audio.addEventListener('ended', handleEnded);
    audio.addEventListener('error', handleError);
    audio.addEventListener('pause', handlePause);
    audio.addEventListener('playing', handlePlaying);
    audio.addEventListener('waiting', handleWaiting);
    audio.addEventListener('canplay', handleCanPlay);
    audio.addEventListener('emptied', handleEmptied);

    return () => {
      clearTimeout(waitTimer);
      audio.removeEventListener('emptied', handleEmptied);
      audio.removeEventListener('timeupdate', handleTimeUpdate);
      audio.removeEventListener('loadedmetadata', handleLoadedMetadata);
      audio.removeEventListener('ended', handleEnded);
      audio.removeEventListener('error', handleError);
      audio.removeEventListener('pause', handlePause);
      audio.removeEventListener('playing', handlePlaying);
      audio.removeEventListener('waiting', handleWaiting);
      audio.removeEventListener('canplay', handleCanPlay);
    };
  }, [handleNextSong, volume, updateTime, setDuration, setPlaying, setLoading]);

  useEffect(() => {
    const loadSong = async () => {
      prevSongIdRef.current = await loadAndPlayCurrentSong(prevSongIdRef.current);
    };
    loadSong();
  }, [currentSong, loadAndPlayCurrentSong]);

  useEffect(() => {
    if (currentSong) {
      decrementSongsRemaining();
    }
  }, [currentSong?.id, decrementSongsRemaining]);

  useEffect(() => {
    const saveTimeOnUnload = () => {
      const time = audioRef.current?.currentTime;
      if (time > 0) {
        localStorage.setItem('player-time', String(time));
      }
    };
    window.addEventListener('beforeunload', saveTimeOnUnload);
    return () => window.removeEventListener('beforeunload', saveTimeOnUnload);
  }, []);

  return (
    <>
      {children}
      <audio ref={audioRef} preload='auto' />
      <audio ref={nextAudioRef} preload='auto' style={{ display: 'none' }} />
    </>
  );
}
