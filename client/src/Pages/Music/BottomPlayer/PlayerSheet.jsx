/** biome-ignore-all lint/a11y/useButtonType: <explanation> */

import {
  ChevronDownIcon,
  Clock,
  Disc3,
  ListMusic,
  MoreHorizontal,
  Radio,
  ThumbsDown,
  User,
  UserX,
  X,
} from 'lucide-react';
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { mainArtistOf, useDislikeArtist, useDislikeSong } from '@/hooks/useDislikeSong';
import { useStartRoom } from '@/hooks/useStartRoom';
import { useUiStore } from '@/stores/uiStore';
import { VolumeControl } from '../Common';
import PhonePlayer, { PhoneDevice } from './PhonePlayer';
import { usePlayerStore } from '@/stores/playerStore';
import SendSongMenuItem from '@/components/Chat/SendSongMenuItem';
import SleepTimerDialog, { useSleepTimerLeft } from '../SleepTimer';
import DesktopQueuePanel from './DesktopQueuePanel';
import NowPlayingTab from './NowPlayingTab';
import QueueActions from './QueueActions';
import QueueTab from './QueueTab';
import RoomCover from './RoomCover';

const PlayerSheet = memo(({ isOpen, onClose, currentSong, onOpenModal, isMobile }) => {
  const showLyrics = useUiStore((s) => s.showLyrics);
  const setShowLyrics = useUiStore((s) => s.setShowLyrics);
  const [mobileQueueOpen, setMobileQueueOpen] = useState(false);
  const [queueReady, setQueueReady] = useState(false);
  const [sleepTimerOpen, setSleepTimerOpen] = useState(false);
  const sleepLeft = useSleepTimerLeft();
  const onOpenSleepTimer = useCallback(() => setSleepTimerOpen(true), []);
  const queueCount = usePlayerStore((s) =>
    isMobile ? s.playlist.filter((item) => item.id !== currentSong?.id).length : s.playlist.length
  );
  const queueClose = useRef(null);
  const opener = useRef(null);
  const openQueue = () => {
    opener.current = document.activeElement;
    setMobileQueueOpen(true);
  };
  useLayoutEffect(() => {
    if (mobileQueueOpen) queueClose.current?.focus({ preventScroll: true });
    else {
      if (isOpen) opener.current?.focus({ preventScroll: true });
      opener.current = null;
    }
  }, [mobileQueueOpen, isOpen]);
  useEffect(() => {
    if (!mobileQueueOpen) return;
    const desktop = window.matchMedia('(min-width: 1024px)');
    const close = () => setMobileQueueOpen(false);
    desktop.addEventListener('change', close);
    return () => desktop.removeEventListener('change', close);
  }, [mobileQueueOpen]);
  const navigate = useNavigate();
  const dislike = useDislikeSong();
  const dislikeArtist = useDislikeArtist();
  const mainArtist = mainArtistOf(currentSong);
  const startRoom = useStartRoom();

  if (!isOpen && (queueReady || mobileQueueOpen)) {
    setMobileQueueOpen(false);
    setQueueReady(false);
  }

  useEffect(() => {
    if (isOpen) {
      const timer = setTimeout(() => setQueueReady(true), 300);
      return () => clearTimeout(timer);
    }
  }, [isOpen]);

  const handleGoToAlbum = useCallback(
    (e) => {
      e.stopPropagation();
      if (currentSong?.album_id) {
        navigate(`/album/${currentSong.album_id}`, { state: currentSong.album_id });
        onClose();
      }
    },
    [currentSong, navigate, onClose]
  );

  const handleGoToArtist = useCallback(
    (e) => {
      e.stopPropagation();
      if (currentSong?.artist_map?.primary_artists?.[0]?.id) {
        navigate(`/artist/${currentSong.artist_map.primary_artists[0].id}`, {
          state: currentSong.artist_map.primary_artists[0].id,
        });
        onClose();
      }
    },
    [currentSong, navigate, onClose]
  );

  return (
    <Sheet open={isOpen} onOpenChange={onClose}>
      <SheetContent
        onEscapeKeyDown={(event) => {
          if (mobileQueueOpen) {
            event.preventDefault();
            setMobileQueueOpen(false);
          }
        }}
        onOpenAutoFocus={
          isMobile
            ? (event) => {
                event.preventDefault();
                event.currentTarget.focus({ preventScroll: true });
              }
            : undefined
        }
        side='bottom'
        className='h-full w-full p-0 overflow-hidden border-0 bg-background text-foreground'
      >
        <div className='h-full w-full relative'>
          <div inert={mobileQueueOpen} className='h-full'>
            {isMobile ? (
              <PhonePlayer
                count={queueCount}
                song={currentSong}
                onQueue={openQueue}
                onClose={onClose}
              />
            ) : (
              <NowPlayingTab currentSong={currentSong} />
            )}
            <RoomCover onClose={onClose} />

            {/* Top Bar Navigation */}
            <div className='absolute top-4 left-4 right-4 flex items-center justify-between z-30 pointer-events-none max-md:inset-x-2.5 max-md:top-[env(safe-area-inset-top)] max-md:h-[50px]'>
              <Button
                variant='ghost'
                size='icon'
                onClick={onClose}
                className='h-9 w-9 bg-muted/70 hover:bg-muted text-foreground rounded-full transition-colors duration-200 cursor-pointer pointer-events-auto backdrop-blur-md border border-border/40 max-md:size-11 max-md:border-0 max-md:bg-transparent max-md:backdrop-blur-none max-md:[&_svg]:size-7'
                aria-label='Minimize player'
              >
                <ChevronDownIcon className='h-5 w-5' />
              </Button>

              {isMobile && <PhoneDevice />}
              {/* Mobile-only header actions */}
              <div className='flex items-center gap-2 lg:hidden pointer-events-auto'>
                <Button
                  variant='ghost'
                  size='icon'
                  onClick={openQueue}
                  className='h-9 w-9 bg-muted/70 hover:bg-muted text-foreground rounded-full transition-colors duration-200 relative cursor-pointer backdrop-blur-md border border-border/40 max-md:hidden'
                  aria-label='Open queue'
                >
                  <ListMusic className='h-4.5 w-4.5' />
                  <span className='absolute -top-1 -right-1 min-w-[16px] h-[16px] rounded-full bg-primary text-[9.5px] text-primary-foreground font-semibold flex items-center justify-center px-1'>
                    {queueCount}
                  </span>
                </Button>

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant='ghost'
                      size='icon'
                      className='relative h-9 w-9 bg-muted/70 hover:bg-muted text-foreground rounded-full transition-colors duration-200 cursor-pointer backdrop-blur-md border border-border/40 max-md:size-11 max-md:border-0 max-md:bg-transparent max-md:backdrop-blur-none max-md:[&_svg]:size-6'
                      aria-label='More options'
                    >
                      <MoreHorizontal className='h-4.5 w-4.5' />
                      {sleepLeft && (
                        <span className='absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-primary' />
                      )}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align='end'
                    className='max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto overscroll-contain w-56 bg-popover text-popover-foreground border-border shadow-xl rounded-lg p-1.5 z-50'
                  >
                    {isMobile && (
                      <>
                        <DropdownMenuCheckboxItem
                          checked={showLyrics}
                          onCheckedChange={setShowLyrics}
                        >
                          Show lyrics on artwork
                        </DropdownMenuCheckboxItem>
                        <div className='flex justify-center border-b pb-1'>
                          <VolumeControl showVolume alwaysShowSlider />
                        </div>
                      </>
                    )}
                    <DropdownMenuItem
                      onClick={onOpenModal}
                      className='cursor-pointer text-popover-foreground hover:bg-accent hover:text-accent-foreground rounded-md transition-colors'
                    >
                      <ListMusic className='mr-2 h-4 w-4 text-muted-foreground' />
                      Add to Playlist
                    </DropdownMenuItem>
                    <SendSongMenuItem className='cursor-pointer text-sm text-popover-foreground hover:bg-accent hover:text-accent-foreground rounded-md transition-colors' />
                    {startRoom && (
                      <DropdownMenuItem
                        onClick={startRoom}
                        className='cursor-pointer text-sm text-popover-foreground hover:bg-accent hover:text-accent-foreground rounded-md transition-colors'
                      >
                        <Radio className='w-3.5 h-3.5 mr-2 text-muted-foreground' />
                        Start a room with this
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem
                      onClick={onOpenSleepTimer}
                      className='cursor-pointer text-sm text-popover-foreground hover:bg-accent hover:text-accent-foreground rounded-md transition-colors'
                    >
                      <Clock className='w-3.5 h-3.5 mr-2 text-muted-foreground' />
                      Sleep timer
                      {sleepLeft && (
                        <span className='ml-auto text-xs tabular-nums text-muted-foreground'>
                          {sleepLeft}
                        </span>
                      )}
                    </DropdownMenuItem>

                    {currentSong?.album_id && (
                      <DropdownMenuItem
                        onClick={handleGoToAlbum}
                        className='cursor-pointer text-sm text-popover-foreground hover:bg-accent hover:text-accent-foreground rounded-md transition-colors'
                      >
                        <Disc3 className='w-3.5 h-3.5 mr-2 text-muted-foreground' />
                        Go to Album
                      </DropdownMenuItem>
                    )}
                    {currentSong?.artist_map?.primary_artists?.[0] && (
                      <DropdownMenuItem
                        onClick={handleGoToArtist}
                        className='cursor-pointer text-sm text-popover-foreground hover:bg-accent hover:text-accent-foreground rounded-md transition-colors'
                      >
                        <User className='w-3.5 h-3.5 mr-2 text-muted-foreground' />
                        Go to Artist
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem
                      onClick={() => dislike(currentSong)}
                      className='cursor-pointer text-sm text-popover-foreground hover:bg-accent hover:text-accent-foreground rounded-md transition-colors'
                    >
                      <ThumbsDown className='w-3.5 h-3.5 mr-2 text-muted-foreground' />
                      Don&apos;t recommend
                    </DropdownMenuItem>
                    {mainArtist && (
                      <DropdownMenuItem
                        onClick={() => dislikeArtist(mainArtist)}
                        className='cursor-pointer text-sm text-popover-foreground hover:bg-accent hover:text-accent-foreground rounded-md transition-colors'
                      >
                        <UserX className='w-3.5 h-3.5 mr-2 text-muted-foreground' />
                        <span className='truncate'>Don&apos;t recommend {mainArtist.name}</span>
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>

            {/* Desktop: Always-Visible Right Queue Panel */}
            <div className='hidden lg:block'>
              <DesktopQueuePanel
                ready={queueReady}
                currentSong={currentSong}
                onOpenModal={onOpenModal}
                onOpenSleepTimer={onOpenSleepTimer}
                sleepLeft={sleepLeft}
                handleGoToAlbum={handleGoToAlbum}
                handleGoToArtist={handleGoToArtist}
              />
            </div>
          </div>
          {/* Mobile: Full-Screen Slide-Over Queue Drawer */}
          <div
            inert={!mobileQueueOpen}
            className={`lg:hidden absolute inset-0 z-40 transition-all duration-300 ease-out ${
              mobileQueueOpen ? 'pointer-events-auto' : 'pointer-events-none'
            }`}
          >
            <button
              type='button'
              tabIndex={-1}
              aria-label='Dismiss queue'
              className={`absolute inset-0 bg-background/60 backdrop-blur-xs transition-opacity duration-300 ${
                mobileQueueOpen ? 'opacity-100' : 'opacity-0'
              }`}
              onClick={() => setMobileQueueOpen(false)}
            />
            <div
              className={`absolute top-0 right-0 bottom-0 w-full md:w-[420px] max-md:pt-[env(safe-area-inset-top)] max-md:pb-[env(safe-area-inset-bottom)] bg-background/95 text-foreground backdrop-blur-2xl transition-transform duration-300 ease-out flex flex-col border-l border-border/40 shadow-2xl ${
                mobileQueueOpen
                  ? 'translate-x-0'
                  : 'translate-x-full max-md:translate-x-0 max-md:translate-y-full'
              }`}
            >
              <div className='h-14 px-4 flex items-center justify-between shrink-0 border-b border-border/40 bg-muted/10'>
                <div className='flex items-center gap-2'>
                  <ListMusic className='w-4 h-4 text-muted-foreground' />
                  <span className='text-sm font-semibold tracking-wide'>Queue</span>
                  <span className='h-5 px-2 rounded-full text-xs bg-muted text-muted-foreground font-medium flex items-center justify-center'>
                    {queueCount}
                  </span>
                </div>
                <div className='flex items-center gap-1'>
                  <QueueActions />
                  <Button
                    variant='ghost'
                    size='icon'
                    onClick={() => setMobileQueueOpen(false)}
                    className='h-8 w-8 text-muted-foreground hover:text-foreground hover:bg-muted rounded-md transition-colors cursor-pointer'
                    ref={queueClose}
                    aria-label='Close queue'
                  >
                    <X className='h-4 w-4' />
                  </Button>
                </div>
              </div>
              <div className='flex-1 overflow-y-auto px-0 py-1'>
                <QueueTab />
              </div>
            </div>
          </div>
        </div>
      </SheetContent>
      <SleepTimerDialog open={sleepTimerOpen} onOpenChange={setSleepTimerOpen} />
    </Sheet>
  );
});

PlayerSheet.displayName = 'PlayerSheet';
export default PlayerSheet;
