import { soundEffectsManager } from '@/lib/soundEffectsManager';
import { memo, useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { Play, Pause } from 'lucide-react';
import { cn } from '@/lib/utils';

// Generate a realistic, unique waveform pattern based on sound ID/name
const generateWaveform = (str = '') => {
  const bars = [];
  let seed = 0;
  for (let i = 0; i < str.length; i++) {
    seed = (seed * 31 + str.charCodeAt(i)) & 0xffffffff;
  }
  for (let i = 0; i < 26; i++) {
    seed = (seed * 1664525 + 1013904223) & 0xffffffff;
    const norm = Math.abs(seed % 100) / 100;
    // Height between 4px and 16px with organic voice note variation
    const h = Math.round(4 + norm * 12);
    bars.push(h);
  }
  return bars;
};

const formatAudioTime = (seconds) => {
  if (!seconds || isNaN(seconds) || seconds <= 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
};

const SoundMessage = ({ msg, isOwn, title }) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const audioRef = useRef(null);

  const soundUrl = msg.soundUrl || msg.message;
  const soundName = msg.soundName || msg.message || 'Voice Note';
  const soundId = msg.soundId || soundName;

  const waveformBars = useMemo(() => generateWaveform(soundId), [soundId]);

  const start = useCallback(
    (offset) => {
      const audio = soundEffectsManager.playPreview(soundUrl, () => {
        if (audioRef.current !== audio) return;
        audioRef.current = null;
        setIsPlaying(false);
        if (audio.ended) setCurrentTime(0);
      });
      audioRef.current = audio;
      setIsPlaying(true);
      audio.onloadedmetadata = () => {
        if (audioRef.current === audio) {
          setDuration(audio.duration);
          audio.currentTime = offset;
        }
      };
      audio.ontimeupdate = () => {
        if (audioRef.current === audio) setCurrentTime(audio.currentTime);
      };
    },
    [soundUrl]
  );
  function handleTogglePlay(e) {
    e.stopPropagation();
    if (audioRef.current) {
      setCurrentTime(audioRef.current.currentTime);
      soundEffectsManager.stopPreview();
    } else start(currentTime);
  }
  function handleSeek(e, index) {
    e.stopPropagation();
    const target = (duration * Number(index)) / 100;
    if (audioRef.current) audioRef.current.currentTime = target;
    else setCurrentTime(target);
  }
  useEffect(
    () => () => {
      if (audioRef.current) soundEffectsManager.stopPreview();
    },
    []
  );
  const progressPercent = duration > 0 ? (currentTime / duration) * 100 : 0;
  const displayTime =
    currentTime > 0 ? formatAudioTime(currentTime) : duration ? formatAudioTime(duration) : '—';

  return (
    <div className='flex items-center gap-3 py-1 px-0.5 w-[230px] max-w-full select-none'>
      {/* WhatsApp-style Circular Play/Pause Button */}
      <button
        type='button'
        onClick={handleTogglePlay}
        aria-label={(isPlaying ? 'Pause ' : 'Play ') + soundName}
        title={isPlaying ? 'Pause' : 'Play sound'}
        className={cn(
          'h-11 w-11 rounded-full flex items-center justify-center shrink-0 transition-transform active:scale-95 cursor-pointer border-0 shadow-sm',
          isOwn
            ? 'bg-primary text-primary-foreground hover:opacity-90'
            : 'bg-foreground/15 hover:bg-foreground/25 text-foreground'
        )}
      >
        {isPlaying ? (
          <Pause className='h-4 w-4 fill-current' />
        ) : (
          <Play className='h-4 w-4 fill-current ml-0.5' />
        )}
      </button>

      {/* Waveform & Info Section */}
      <div className='flex-1 min-w-0 flex flex-col justify-center gap-1'>
        {/* Sound Title */}
        <p className='text-[12.5px] font-semibold text-inherit truncate leading-none'>
          {title ?? soundName}
        </p>

        {/* WhatsApp Audio Waveform Track */}
        <div className='flex items-center justify-between gap-2'>
          <div className='relative flex min-w-0 items-center gap-0.5 h-10 flex-1'>
            <input
              type='range'
              aria-label={'Seek ' + soundName}
              min={0}
              max={100}
              disabled={!duration}
              value={Math.round(progressPercent)}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => handleSeek(e, e.target.value)}
              className='absolute inset-0 z-10 w-full opacity-0 cursor-pointer peer'
            />
            <div
              aria-hidden='true'
              className='flex w-full items-center gap-0.5 rounded peer-focus-visible:ring-2'
            >
              {waveformBars.map((height, i) => (
                <span
                  key={i}
                  className={cn(
                    'flex-1 rounded-full bg-current',
                    (i * 100) / waveformBars.length >= progressPercent && 'opacity-25'
                  )}
                  style={{ height }}
                />
              ))}
            </div>
          </div>

          {/* Time Duration */}
          <span className='text-[10px] font-medium opacity-75 tabular-nums shrink-0'>
            {displayTime}
          </span>
        </div>
      </div>
    </div>
  );
};

export default memo(SoundMessage);
