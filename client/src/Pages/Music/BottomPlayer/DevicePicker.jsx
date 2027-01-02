import {
  Hourglass,
  Laptop,
  MonitorSmartphone,
  Loader2,
  Smartphone,
  Volume2,
  WifiOff,
} from 'lucide-react';
import { memo, useState } from 'react';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { usePlayerStore } from '@/stores/playerStore';
import { VolumeControl } from '../Common';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { resumeAfterTap, transferTo } from '@/lib/player';
import { cn } from '@/lib/utils';
import Equalizer from '@/Pages/GroupMusic/components/Equalizer';
import { useLinkNotice, usePlayerSessionStore, usePlayingOn } from '@/stores/playerSessionStore';

/*
 * Which of your devices plays. Every device you're signed in on with the player open is listed;
 * choosing one moves playback there from the same spot.
 */

export const DeviceIcon = ({ device, className }) => {
  const Icon = device.mobile ? Smartphone : Laptop;
  return <Icon className={className} />;
};

// Keep the initial focus off the mute button so its tooltip doesn't cover the device name.
function focusPanel(event) {
  event.preventDefault();
  event.currentTarget.focus({ preventScroll: true });
}

function ArtworkTint() {
  const image = usePlayerStore((s) => s.currentSong?.image?.[0]?.link);
  return image ? (
    <img
      src={image}
      alt=''
      className='pointer-events-none absolute inset-0 -z-10 size-full scale-150 object-cover opacity-25 blur-xl'
    />
  ) : null;
}

const bars = (
  <Equalizer
    bars={3}
    className='h-3.5 gap-0.5'
    barClassName='w-0.5 bg-current motion-reduce:animate-none'
  />
);

export const DevicePicker = memo(
  ({ className, children, side = 'top', align = 'end', phone = false }) => {
    const [open, setOpen] = useState(false);
    const [moving, setMoving] = useState(null);
    const live = usePlayerSessionStore((s) => s.live);
    const devices = usePlayerSessionStore((s) => s.devices);
    const active = usePlayerSessionStore((s) => s.playback?.active);
    const playing = usePlayerSessionStore((s) => s.playback?.timeline?.playing);
    const { remote, offline, deviceId } = usePlayingOn();
    const notice = useLinkNotice();
    const localPlaying = usePlayerStore((s) => s.isPlaying);
    if (!live && !phone) return null;
    const activeId = live && active ? active.deviceId : deviceId;
    const current = devices.find((d) => d.deviceId === activeId) ?? (live && active) ?? null;
    const others = devices
      .filter((d) => d.deviceId !== activeId)
      .sort((a, b) =>
        a.deviceId === deviceId ? -1 : b.deviceId === deviceId ? 1 : a.name.localeCompare(b.name)
      );
    const localName = phone ? 'This phone' : 'This browser';
    const name = remote?.name || localName;
    const running = !offline && (active && live ? playing : localPlaying);
    const pick = async (id) => {
      if (moving) return;
      setMoving(id);
      setOpen(false);
      try {
        await transferTo(id);
      } finally {
        setMoving(null);
      }
    };
    const warning = offline || notice?.kind === 'offline';
    const trigger = children ?? (
      <button
        type='button'
        aria-label={name + '. Choose a device'}
        className={cn(
          'pointer-events-auto inline-flex min-h-11 min-w-11 max-w-[55%] cursor-pointer items-center justify-center',
          className
        )}
      >
        <span
          className={cn(
            'relative isolate inline-flex h-8 min-w-0 items-center justify-center gap-2 overflow-hidden rounded-full px-3 text-sm font-semibold transition-[width,background-color] duration-300 motion-reduce:transition-none',
            remote && !moving
              ? 'w-36 bg-foreground/10'
              : others.length || moving
                ? 'w-13 bg-foreground/8'
                : 'w-11 text-muted-foreground'
          )}
        >
          {remote && <ArtworkTint />}
          {moving ? (
            <Loader2 size={16} className='animate-spin' />
          ) : (
            <>
              {remote && running && bars}
              {warning ? (
                <WifiOff size={17} />
              ) : remote ? (
                <DeviceIcon device={remote} className='size-4 shrink-0' />
              ) : others.length ? (
                <MonitorSmartphone size={18} />
              ) : phone ? (
                <Smartphone size={17} />
              ) : (
                <Laptop size={17} />
              )}
              {remote && <span className='truncate'>{name}</span>}
            </>
          )}
        </span>
      </button>
    );
    const body = (
      <div className='space-y-2'>
        <div className='relative isolate overflow-hidden rounded-[20px] bg-foreground/5 px-4 py-3'>
          <ArtworkTint />
          <div className='flex min-h-10 items-center gap-3'>
            {warning ? (
              <WifiOff size={20} />
            ) : (
              <DeviceIcon device={current || { mobile: phone }} className='size-5' />
            )}
            <div className='min-w-0 flex-1'>
              <div className='truncate text-sm font-semibold'>{name}</div>
              <div className='text-xs text-foreground/70'>
                {offline ? 'Disconnected' : running ? 'Playing now' : 'Paused'}
              </div>
            </div>
            {running && bars}
          </div>
          {!offline && <VolumeControl showVolume wide />}
        </div>
        {others.map((d) => (
          <button
            key={d.deviceId}
            type='button'
            disabled={!!moving}
            onClick={() => void pick(d.deviceId)}
            className='flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-2xl bg-foreground/5 px-4 text-left text-sm font-semibold transition-colors hover:bg-foreground/10'
          >
            <DeviceIcon device={d} className='size-5 text-muted-foreground' />
            <span className='truncate'>{d.deviceId === deviceId ? localName : d.name}</span>
          </button>
        ))}
        {!others.length && (
          <p className='px-2 pt-2 text-center text-sm text-muted-foreground'>
            {live ? 'Open SyncVibe on another device to connect.' : 'Offline'}
          </p>
        )}
      </div>
    );
    if (phone)
      return (
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger asChild>{trigger}</SheetTrigger>
          <SheetContent
            onOpenAutoFocus={focusPanel}
            side='bottom'
            aria-describedby={undefined}
            className='max-h-[85dvh] overflow-y-auto rounded-t-[26px] border-0 bg-card px-4 pt-2 pb-[max(20px,env(safe-area-inset-bottom))] text-card-foreground'
          >
            <button
              type='button'
              onClick={() => setOpen(false)}
              aria-label='Close devices'
              className='mx-auto grid h-6 w-14 place-items-center'
            >
              <span className='h-1 w-9 rounded-full bg-foreground/35' />
            </button>
            <SheetTitle className='mb-3 px-1 text-xl font-bold'>Play on</SheetTitle>
            {body}
          </SheetContent>
        </Sheet>
      );
    return (
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>{trigger}</PopoverTrigger>
        <PopoverContent
          onOpenAutoFocus={focusPanel}
          align={align}
          side={side}
          className='max-h-[var(--radix-popover-content-available-height)] w-80 overflow-y-auto rounded-3xl p-3'
        >
          <h3 className='mb-3 px-1 text-base font-bold'>Play on</h3>
          {body}
        </PopoverContent>
      </Popover>
    );
  }
);
DevicePicker.displayName = 'DevicePicker';

/**
 * The connection to your other devices, when it isn't working well. Music keeps playing here
 * either way; this says what that means for your other devices.
 */
const LinkNotice = ({ notice, className }) => {
  const offline = notice.kind === 'offline';
  const Icon = offline ? WifiOff : Hourglass;
  const detail = offline
    ? notice.lostRemote
      ? `Can't reach ${notice.lostRemote.name}. Play starts here.`
      : 'Playing on this browser until you’re back'
    : 'Changes play here at once and sync when they can';
  return (
    <output
      className={cn(
        'flex w-full min-w-0 items-center gap-2.5 rounded-full border border-border bg-muted/60 py-1.5 pl-3 pr-3.5',
        className
      )}
    >
      <Icon className='h-4 w-4 shrink-0 text-muted-foreground' />
      <span className='min-w-0 flex-1 truncate text-xs font-medium text-foreground'>
        {offline ? 'You’re offline' : 'Weak connection'}
        <span className='text-muted-foreground'> · {detail}</span>
      </span>
    </output>
  );
};

export const PlayingOnNotice = memo(({ className }) => {
  const needsTap = usePlayerSessionStore((s) => s.needsTap);
  const linkNotice = useLinkNotice();

  if (needsTap) {
    return (
      <div className={cn('flex justify-center', className)}>
        <Button size='sm' onClick={resumeAfterTap} className='gap-2 rounded-full'>
          <Volume2 className='h-4 w-4' />
          Tap to play here
        </Button>
      </div>
    );
  }
  return linkNotice ? <LinkNotice notice={linkNotice} className={className} /> : null;
});
PlayingOnNotice.displayName = 'PlayingOnNotice';
