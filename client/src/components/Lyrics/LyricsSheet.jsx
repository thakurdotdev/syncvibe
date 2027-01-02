import { useUiStore } from '@/stores/uiStore';
import { memo } from 'react';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '@/components/ui/revola';
import LyricsView from './LyricsView';

function ScriptToggle() {
  const original = useUiStore((s) => s.originalLyrics);
  const setOriginal = useUiStore((s) => s.setOriginalLyrics);
  return (
    <button
      type='button'
      className='btn-surface shrink-0 rounded-full px-3 py-2 text-sm font-semibold'
      onClick={() => setOriginal(!original)}
    >
      {original ? 'Show Hinglish' : 'Show original'}
    </button>
  );
}

/**
 * The whole song's lyrics, for reading along: a sheet on phones, a dialog on wider screens.
 * Opened from the lines under the cover. getPosition: () => seconds, as you hear the song.
 */
const LyricsSheet = ({
  hasHinglish,
  open,
  onOpenChange,
  songId,
  nextSongId,
  songName,
  getPosition,
  onSeek,
}) => (
  <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
    <ResponsiveDialogContent className='p-0 sm:max-w-[520px]'>
      <ResponsiveDialogHeader className='px-6 pt-5 pb-1 text-left sm:px-7 sm:pt-6'>
        <div className='flex items-center gap-3 sm:pr-7'>
          <div className='min-w-0 flex-1 text-left'>
            <ResponsiveDialogTitle>Lyrics</ResponsiveDialogTitle>
            <ResponsiveDialogDescription className='truncate'>
              {songName}
            </ResponsiveDialogDescription>
          </div>
          {hasHinglish && <ScriptToggle />}
        </div>
      </ResponsiveDialogHeader>
      <div className='h-[min(68vh,560px)] px-5 sm:px-6'>
        <LyricsView
          songId={songId}
          nextSongId={nextSongId}
          getPosition={getPosition}
          onSeek={onSeek}
          active={open}
          size='medium'
        />
      </div>
    </ResponsiveDialogContent>
  </ResponsiveDialog>
);

export default memo(LyricsSheet);
