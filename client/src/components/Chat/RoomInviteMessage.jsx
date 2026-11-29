import { Headphones } from 'lucide-react';
import { memo } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useProfile } from '@/Context/Context';
import { useSocket } from '@/Context/ChatContext';
import { paths } from '@/lib/paths';
import { cn } from '@/lib/utils';
import { useGroupSessionStore } from '@/stores/groupMusic/sessionStore';

/**
 * An invite to listen together, in the chat between the two people. The person invited joins
 * from it; the one who invited opens the room. Once the room has ended it says so. The app has
 * the same card in app/components/chat/RoomInviteCard.tsx.
 */
const RoomInviteMessage = ({ room, isOwn, rounded }) => {
  const navigate = useNavigate();
  const { socket } = useSocket() ?? {};
  const { user } = useProfile() ?? {};
  const inIt = useGroupSessionStore((s) => s.currentGroup?.id === room.id);
  const action = !room.live ? null : inIt ? 'Open room' : isOwn ? null : 'Join room';
  const status = room.live ? `${room.members} listening now` : 'This room has ended';

  const press = () => {
    if (inIt) {
      navigate(paths.rooms);
      return;
    }
    if (!socket?.connected || !user) {
      toast.error("You're offline. Try again in a moment.");
      return;
    }
    useGroupSessionStore.getState().joinGroup(socket, user, room.id);
    navigate(paths.rooms);
  };

  return (
    <div
      className={cn(
        'flex w-64 max-w-full flex-col gap-2.5 p-2.5',
        isOwn ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground dark:bg-muted/70',
        rounded
      )}
    >
      <div className='flex items-center gap-2.5'>
        <span
          className={cn(
            'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl',
            isOwn ? 'bg-primary-foreground/15' : 'bg-background'
          )}
        >
          <Headphones className='h-5 w-5' />
        </span>
        <span className='min-w-0 flex-1'>
          <span className='block text-[11px] font-semibold opacity-75'>Listen together</span>
          <span className='block truncate text-sm font-semibold'>{room.name}</span>
          <span className='flex items-center gap-1.5 text-xs opacity-75'>
            {room.live && <span className='h-1.5 w-1.5 rounded-full bg-current' />}
            {status}
          </span>
        </span>
      </div>
      {action && (
        <button
          type='button'
          onClick={press}
          className={cn(
            'h-9 cursor-pointer rounded-full text-sm font-semibold transition-opacity hover:opacity-90',
            isOwn ? 'bg-primary-foreground text-primary' : 'bg-foreground text-background'
          )}
        >
          {action}
        </button>
      )}
    </div>
  );
};

export default memo(RoomInviteMessage);
