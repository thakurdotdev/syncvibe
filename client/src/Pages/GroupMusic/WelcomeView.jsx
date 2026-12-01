import he from 'he';
import { memo } from 'react';
import { ChevronRight, Plus, QrCode } from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';
import { useProfile } from '@/Context/Context';
import { EASE_OUT } from '@/lib/motion';
import { useRoomSeedPreview } from '@/lib/roomSeed';
import { cn } from '@/lib/utils';
import Equalizer from './components/Equalizer';
import MyRooms from './MyRooms';
import SavedRooms from './SavedRooms';
import { getInitial, getSongImage } from './utils/song';

/*
 * The Rooms tab before you're in a room, the web twin of the app's
 * (app/components/music/room/RoomsWelcome.tsx): ways back into your rooms, a preview of a room,
 * and the ways in. Everything plays once as the screen appears, then holds still.
 */

/** Every line stops at the same point: that's the whole idea of a room. */
const PLAYHEAD = 0.62;
/** You, then two open seats. */
const SEATS = [0, 1, 2];

const enter = (reduced, delay, from) =>
  reduced
    ? {}
    : {
        initial: from,
        animate: { opacity: 1, y: 0, scale: 1 },
        transition: { duration: 0.42, delay, ease: EASE_OUT },
      };
const RISE = { opacity: 0, y: 10 };

/**
 * You and two open seats, each with a line of music, all meeting on one playhead. Abstract on
 * purpose: your own photo is the only person shown, with no made-up names or numbers.
 */
const RoomPreview = memo(() => {
  const { user } = useProfile();
  const reduced = useReducedMotion();
  const pic = user?.profilepic;

  return (
    <div className='bezel' aria-hidden='true'>
      <div className='bezel-inner px-[18px] pb-3.5 pt-[18px]'>
        <div className='relative space-y-3'>
          {SEATS.map((i) => (
            <div key={i} className='flex items-center gap-3'>
              <motion.span
                {...enter(reduced, 0.08 * i, { opacity: 0, scale: 0.8 })}
                className={cn(
                  'grid h-[30px] w-[30px] shrink-0 place-items-center overflow-hidden rounded-full',
                  i === 0
                    ? 'bg-raised'
                    : 'border-[1.5px] border-dashed border-foreground/25 text-muted-foreground'
                )}
              >
                {i > 0 ? (
                  <Plus className='h-3.5 w-3.5' />
                ) : pic ? (
                  <img src={pic} alt='' className='h-full w-full object-cover' />
                ) : (
                  <span className='text-[13px] font-bold'>{getInitial(user?.name)}</span>
                )}
              </motion.span>
              <span className='h-1.5 flex-1 overflow-hidden rounded-full bg-raised'>
                <motion.span
                  className={cn(
                    'block h-full origin-left rounded-full',
                    i === 0 ? 'bg-foreground' : 'bg-foreground/45'
                  )}
                  style={{ width: `${PLAYHEAD * 100}%` }}
                  initial={reduced ? false : { scaleX: 0.05 }}
                  animate={{ scaleX: 1 }}
                  transition={{ duration: 0.62 + i * 0.11, delay: 0.16, ease: EASE_OUT }}
                />
              </span>
            </div>
          ))}

          {/* Spans the tracks only, so the playhead's position is a share of their width. */}
          <span className='pointer-events-none absolute -bottom-1.5 -top-1.5 left-[42px] right-0'>
            <motion.span
              className='absolute bottom-0 top-0 -ml-px w-0.5 rounded-full bg-foreground'
              style={{ left: `${PLAYHEAD * 100}%` }}
              initial={reduced ? false : { opacity: 0, scaleY: 0.6 }}
              animate={{ opacity: 1, scaleY: 1 }}
              transition={{ duration: 0.24, delay: 0.8, ease: EASE_OUT }}
            />
          </span>
        </div>

        <div className='mt-4 flex items-center justify-between border-t border-foreground/10 pt-3 text-[12.5px] font-semibold'>
          <span className='text-muted-foreground'>You + friends</span>
          <span className='flex items-center gap-1.5'>
            <span className='h-1.5 w-1.5 rounded-full bg-live' />
            In sync
          </span>
        </div>
      </div>
    </div>
  );
});
RoomPreview.displayName = 'RoomPreview';

/** What you're listening to, one tap from being a new room's first song. */
const StartFromMusic = ({ onStart }) => {
  const { song, upNext, playing } = useRoomSeedPreview();
  if (!song) return null;
  const image = getSongImage(song, 'small');
  const name = he.decode(song.name || '');
  return (
    <button
      type='button'
      onClick={onStart}
      aria-label={`Start a room with ${name}`}
      className='btn-surface group flex w-full cursor-pointer items-center gap-3 rounded-[17px] p-2.5 text-left transition-[transform,background-image,border-color] duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
    >
      <span className='relative h-10 w-10 shrink-0 overflow-hidden rounded-[10px] bg-raised'>
        {image && <img src={image} alt='' className='h-full w-full object-cover' />}
        {playing && (
          <span className='absolute inset-0 flex items-center justify-center bg-scrim/40'>
            <Equalizer bars={3} className='h-3.5' barClassName='bg-on-scrim' />
          </span>
        )}
      </span>
      <span className='min-w-0 flex-1'>
        <span className='block text-sm font-semibold'>Start a room with this</span>
        <span className='block truncate text-xs text-muted-foreground'>
          {name}
          {upNext > 0 && ` · ${upNext} up next`}
        </span>
      </span>
      <ChevronRight className='h-[18px] w-[18px] shrink-0 text-muted-foreground transition-transform duration-200 group-hover:translate-x-0.5' />
    </button>
  );
};

const press =
  'cursor-pointer transition-[transform,filter,background-image,border-color] duration-150 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background';

const WelcomeView = ({
  onOpenModal,
  onStartFromMusic,
  onScan,
  myRooms = [],
  onJoinRoom,
  onAskRoom,
  onDismissRoom,
  onOpenSavedRoom,
}) => {
  const reduced = useReducedMotion();

  return (
    <div className='mx-auto flex min-h-full w-full max-w-lg flex-col px-3 pb-4 pt-2 sm:px-4 sm:py-8 md:justify-center'>
      <MyRooms rooms={myRooms} onJoin={onJoinRoom} onAsk={onAskRoom} onDismiss={onDismissRoom} />
      <SavedRooms onOpen={onOpenSavedRoom} />

      {/* On a phone the hero takes the free space and the actions stay at thumb height; wider,
          the whole column sits in the middle. */}
      <div className='flex flex-1 flex-col justify-center gap-[22px] py-5 md:flex-none'>
        <RoomPreview />
        <motion.div {...enter(reduced, 0.12, RISE)}>
          <h2 className='font-display text-[38px] font-extrabold leading-[40px] tracking-[-1.3px]'>
            Same song.
            <br />
            Same second.
          </h2>
          <p className='mt-2.5 text-[15px] leading-[21px] text-muted-foreground'>
            Start a room and everyone hears the same moment, wherever they are.
          </p>
        </motion.div>
      </div>

      <motion.div {...enter(reduced, 0.3, RISE)} className='flex flex-col gap-2.5 pt-2'>
        <StartFromMusic onStart={onStartFromMusic} />
        <button
          type='button'
          onClick={() => onOpenModal('create')}
          className={cn(
            'btn-primary h-[54px] rounded-[17px] text-base font-bold text-primary-foreground hover:brightness-110',
            press
          )}
        >
          Start a room
        </button>
        <div className='flex gap-2.5'>
          <button
            type='button'
            onClick={() => onOpenModal('join')}
            className={cn(
              'btn-surface h-[50px] flex-1 rounded-[17px] text-[15px] font-semibold',
              press
            )}
          >
            Join with code
          </button>
          <button
            type='button'
            onClick={onScan}
            aria-label='Scan a room QR code'
            className={cn(
              'btn-surface grid h-[50px] w-[50px] shrink-0 place-items-center rounded-[17px]',
              press
            )}
          >
            <QrCode className='h-[19px] w-[19px]' />
          </button>
        </div>
      </motion.div>
    </div>
  );
};

export default memo(WelcomeView);
