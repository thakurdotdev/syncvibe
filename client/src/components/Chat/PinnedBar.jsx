import { Pin } from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/lib/utils';
import { previewOf } from '@/stores/chatStore';

/**
 * The pinned messages, one at a time, under the chat's header. Clicking goes to the one shown and
 * moves on to the next, so a few clicks walk through all of them.
 */
const PinnedBar = ({ pins, meId, onJump }) => {
  const [index, setIndex] = useState(0);
  if (!pins.length) return null;
  const at = index % pins.length;
  const shown = pins[at];

  return (
    <button
      type='button'
      onClick={() => {
        if (shown.id != null) onJump(shown.id);
        setIndex((at + 1) % pins.length);
      }}
      className='flex w-full cursor-pointer items-center gap-2.5 border-b bg-card px-4 py-2 text-left transition-colors hover:bg-muted/50'
      aria-label={`Pinned message${pins.length > 1 ? ` ${at + 1} of ${pins.length}` : ''}: ${previewOf(shown, meId)}`}
    >
      {pins.length > 1 && (
        <span className='flex flex-col gap-0.5 self-stretch py-0.5' aria-hidden='true'>
          {pins.map((pin, i) => (
            <span
              key={pin.clientId}
              className={cn('w-0.5 flex-1 rounded-full', i === at ? 'bg-foreground' : 'bg-border')}
            />
          ))}
        </span>
      )}
      <Pin className='h-4 w-4 shrink-0 text-muted-foreground' />
      <span className='min-w-0 flex-1'>
        <span className='block text-[11px] font-semibold text-muted-foreground'>
          {pins.length > 1 ? `Pinned · ${at + 1} of ${pins.length}` : 'Pinned'}
        </span>
        <span className='block truncate text-sm text-foreground'>
          {previewOf(shown, meId) || 'Message'}
        </span>
      </span>
    </button>
  );
};

export default PinnedBar;
