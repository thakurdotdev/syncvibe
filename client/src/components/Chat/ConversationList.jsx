import axios from 'axios';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Bell,
  BellOff,
  LucideX,
  MailOpen,
  MessageSquarePlus,
  MoreHorizontal,
  Pin,
  PinOff,
  Search,
  Star,
  Trash,
  UserX,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { getProfileCloudinaryUrl } from '@/Utils/Cloudinary';
import {
  clearConversation,
  openConversationWith,
  setArchived,
  setMarkedUnread,
  setMuted,
  setPinned,
} from '@/lib/chat';
import { cn } from '@/lib/utils';
import { useChatDraftStore } from '@/stores/chatDraftStore';
import { isListed, messageStatus, previewOf, unreadOf, useChatStore } from '@/stores/chatStore';
import { Avatar, AvatarFallback, AvatarImage } from '../ui/avatar';
import { Badge } from '../ui/badge';
import PresenceDot from '../ui/presence-dot';
import { Card } from '../ui/card';
import { Input } from '../ui/input';
import { ScrollArea, ScrollBar } from '../ui/scroll-area';
import { Skeleton } from '../ui/skeleton';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog';
import { Button } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { formatListTime } from './ChatDateUtils';
import { MessageReceipt } from './MessageReceipt';
import StarredDialog from './StarredDialog';

const SEARCH_DELAY_MS = 400;

const ListSkeleton = () => (
  <div className='space-y-1 p-1'>
    {[...Array(7)].map((_, i) => (
      <div key={i} className='flex items-center gap-3 rounded-md px-3 py-2.5'>
        <Skeleton className='h-11 w-11 shrink-0 rounded-full' />
        <div className='min-w-0 flex-1 space-y-2'>
          <div className='flex items-center justify-between'>
            <Skeleton className='h-3.5 w-28 rounded-xs' />
            <Skeleton className='h-3 w-8 rounded-xs' />
          </div>
          <Skeleton className='h-3 w-40 rounded-xs' />
        </div>
      </div>
    ))}
  </div>
);

const Row = ({
  person,
  selected,
  online,
  onSelect,
  title,
  subtitle,
  receipt,
  time,
  unread,
  muted,
  pinned,
  markedUnread,
  menu,
  highlighted,
  pressHandlers,
}) => (
  <div className='group/row relative'>
    <button
      type='button'
      onClick={onSelect}
      {...pressHandlers}
      className={cn(
        'group flex w-full cursor-pointer select-none items-center rounded-md px-3 py-2.5 text-left outline-none [-webkit-touch-callout:none] focus-visible:ring-1 focus-visible:ring-ring',
        selected
          ? 'bg-accent/80 text-accent-foreground dark:bg-accent/60'
          : highlighted
            ? 'bg-muted/70 text-foreground dark:bg-muted/50'
            : 'text-foreground hover:bg-muted/70 dark:hover:bg-muted/50'
      )}
    >
      <span className='relative shrink-0'>
        <Avatar className='h-11 w-11 ring-1 ring-border/40 group-hover:ring-border/80'>
          <AvatarImage
            src={getProfileCloudinaryUrl(person?.profilepic)}
            alt=''
            className='h-11 w-11 rounded-full object-cover'
          />
          <AvatarFallback className='h-11 w-11 rounded-full bg-muted text-xs font-semibold'>
            {person?.name?.[0] || 'U'}
          </AvatarFallback>
        </Avatar>
        <PresenceDot online={online} />
      </span>

      <div className='ml-3 flex min-w-0 flex-1 flex-col'>
        <div className='flex items-center justify-between gap-1.5'>
          <span className='flex min-w-0 items-center gap-1.5'>
            <span
              className={cn(
                'truncate text-sm',
                unread || selected ? 'font-semibold' : 'font-medium'
              )}
            >
              {title}
            </span>
            {muted && (
              <BellOff className='h-3.5 w-3.5 shrink-0 text-muted-foreground' aria-label='Muted' />
            )}
          </span>
          <span
            className={cn(
              'shrink-0 text-[11px]',
              unread > 0 && !muted ? 'font-medium text-primary' : 'text-muted-foreground',
              // With a mouse, the menu button takes this place on hover.
              menu && '[@media(hover:hover)]:group-hover/row:invisible'
            )}
          >
            {time}
          </span>
        </div>
        <div className='flex items-center justify-between gap-1.5'>
          <div className='flex min-w-0 flex-1 items-center gap-1 text-xs text-muted-foreground'>
            {receipt && <MessageReceipt status={receipt} />}
            <span className='min-w-0 truncate'>{subtitle}</span>
          </div>
          {pinned && (
            <Pin
              className='h-3.5 w-3.5 shrink-0 rotate-45 text-muted-foreground'
              aria-label='Pinned'
            />
          )}
          {unread > 0 && (
            <Badge
              variant={muted ? 'secondary' : 'default'}
              className='h-4 min-w-4 shrink-0 rounded-full px-1.5 text-[10px] font-bold'
            >
              {unread > 99 ? '99+' : unread}
            </Badge>
          )}
          {!unread && markedUnread && (
            <span
              className={cn(
                'h-2.5 w-2.5 shrink-0 rounded-full',
                muted ? 'bg-muted-foreground' : 'bg-primary'
              )}
              aria-label='Marked unread'
            />
          )}
        </div>
      </div>
    </button>
    {menu}
  </div>
);

/**
 * A conversation's menu: pin, read or unread, mute, archive, delete for yourself. With a mouse it
 * opens from the "…" that shows on hover, or a right-click; on a touch screen, by holding the row
 * (the button stays hidden there, only marking where the menu opens).
 */
const RowMenu = ({ conversation, open, onOpenChange, onMarkedUnread, onDeleted }) => {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const report = (fallback) => (error) => toast.error(error?.message || fallback);
  const pinned = Boolean(conversation.pinnedAt);
  const archived = Boolean(conversation.archived);
  const muted = Boolean(conversation.muted);
  const unread = unreadOf(conversation) > 0;
  const { id } = conversation;
  const firstName = conversation.peer.name?.split(' ')[0] || 'They';

  return (
    <>
      <DropdownMenu open={open} onOpenChange={onOpenChange}>
        <DropdownMenuTrigger asChild>
          <Button
            variant='ghost'
            size='icon'
            className='absolute right-2 top-2 h-7 w-7 rounded-full bg-card/90 text-muted-foreground opacity-0 transition-opacity focus-visible:opacity-100 [@media(hover:hover)]:group-hover/row:opacity-100 [@media(hover:hover)]:data-[state=open]:opacity-100 [@media(hover:none)]:pointer-events-none'
            aria-label={`Options for ${conversation.peer.name}`}
          >
            <MoreHorizontal className='h-4 w-4' />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align='end' className='w-48'>
          <DropdownMenuItem
            className='cursor-pointer'
            onSelect={() => setPinned(id, !pinned).catch(report("Couldn't change that"))}
          >
            {pinned ? <PinOff className='mr-2 h-4 w-4' /> : <Pin className='mr-2 h-4 w-4' />}
            {pinned ? 'Unpin' : 'Pin to top'}
          </DropdownMenuItem>
          <DropdownMenuItem
            className='cursor-pointer'
            onSelect={() => {
              setMarkedUnread(id, !unread).catch(report("Couldn't change that"));
              if (!unread) onMarkedUnread(id);
            }}
          >
            <MailOpen className='mr-2 h-4 w-4' />
            {unread ? 'Mark as read' : 'Mark as unread'}
          </DropdownMenuItem>
          <DropdownMenuItem
            className='cursor-pointer'
            onSelect={() => setMuted(id, !muted).catch(report("Couldn't change that"))}
          >
            {muted ? <Bell className='mr-2 h-4 w-4' /> : <BellOff className='mr-2 h-4 w-4' />}
            {muted ? 'Unmute' : 'Mute'}
          </DropdownMenuItem>
          <DropdownMenuItem
            className='cursor-pointer'
            onSelect={() =>
              setArchived(id, !archived)
                .then(() =>
                  toast(archived ? 'Moved back to your chats' : 'Archived', {
                    action: {
                      label: 'Undo',
                      onClick: () => setArchived(id, archived).catch(report("Couldn't undo")),
                    },
                  })
                )
                .catch(report("Couldn't change that"))
            }
          >
            {archived ? (
              <ArchiveRestore className='mr-2 h-4 w-4' />
            ) : (
              <Archive className='mr-2 h-4 w-4' />
            )}
            {archived ? 'Unarchive' : 'Archive'}
          </DropdownMenuItem>
          <DropdownMenuItem
            className='cursor-pointer text-destructive focus:bg-destructive/10 focus:text-destructive'
            onSelect={() => setConfirmDelete(true)}
          >
            <Trash className='mr-2 h-4 w-4' />
            Delete chat
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this chat?</AlertDialogTitle>
            <AlertDialogDescription>
              Its messages leave all your devices. {firstName} keeps their copy and won&apos;t be
              told. A new message brings the chat back.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className='bg-destructive text-white hover:bg-destructive/90'
              onClick={() =>
                clearConversation(id)
                  .then(() => {
                    onDeleted(id);
                    toast('Chat deleted');
                  })
                  .catch(report("Couldn't delete the chat"))
              }
            >
              Delete for me
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

const LONG_PRESS_MS = 450;

/**
 * A conversation in the list with its menu. Holding it on a touch screen opens the menu, as in
 * the app; so does a right-click. The tap that ends a hold doesn't also open the chat.
 */
const ConversationEntry = ({ conversation, rowProps, onMarkedUnread, onDeleted }) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const timer = useRef(null);
  const held = useRef(false);
  const cancel = () => {
    clearTimeout(timer.current);
    timer.current = null;
  };
  const openMenu = () => {
    cancel();
    held.current = true;
    setMenuOpen(true);
  };

  return (
    <Row
      {...rowProps}
      highlighted={menuOpen}
      onSelect={() => {
        if (held.current) {
          held.current = false;
          return;
        }
        rowProps.onSelect();
      }}
      pressHandlers={{
        onContextMenu: (e) => {
          e.preventDefault();
          openMenu();
        },
        onPointerDown: (e) => {
          held.current = false;
          if (e.pointerType === 'touch') timer.current = setTimeout(openMenu, LONG_PRESS_MS);
        },
        // Scrolling the list cancels the pointer, so a swipe never opens the menu.
        onPointerUp: cancel,
        onPointerCancel: cancel,
        onPointerLeave: cancel,
      }}
      menu={
        <RowMenu
          conversation={conversation}
          open={menuOpen}
          onOpenChange={setMenuOpen}
          onMarkedUnread={onMarkedUnread}
          onDeleted={onDeleted}
        />
      }
    />
  );
};

const Empty = ({ icon: Icon, title, hint }) => (
  <div className='flex h-[60vh] flex-col items-center justify-center gap-3 p-8 text-center text-muted-foreground'>
    <div className='rounded-full bg-muted/60 p-3.5'>
      <Icon className='h-7 w-7 text-muted-foreground/80' />
    </div>
    <div className='space-y-1'>
      <p className='text-sm font-semibold text-foreground'>{title}</p>
      <p className='max-w-[200px] text-xs text-muted-foreground'>{hint}</p>
    </div>
  </div>
);

const ConversationList = () => {
  const meId = useChatStore((s) => s.meId);
  const conversations = useChatStore((s) => s.conversations);
  const loaded = useChatStore((s) => s.conversationsLoaded);
  const activeId = useChatStore((s) => s.activeId);
  const presence = useChatStore((s) => s.presence);
  const typing = useChatStore((s) => s.typing);
  const setActive = useChatStore((s) => s.setActive);

  const [query, setQuery] = useState('');
  const [people, setPeople] = useState([]);
  const [searching, setSearching] = useState(false);
  const [starredOpen, setStarredOpen] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const drafts = useChatDraftStore((s) => s.drafts);
  const term = query.trim();

  const changeQuery = (value) => {
    setQuery(value);
    setSearching(Boolean(value.trim()));
  };

  useEffect(() => {
    if (!term) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      axios
        .get(`${import.meta.env.VITE_API_URL}/api/user/search`, {
          params: { name: term },
          withCredentials: true,
          signal: controller.signal,
        })
        .then(({ data }) => {
          setPeople(data.users || []);
          setSearching(false);
        })
        .catch((error) => {
          if (axios.isCancel(error)) return;
          setPeople([]);
          setSearching(false);
        });
    }, SEARCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [term]);

  const startWith = async (person) => {
    try {
      const conversation = await openConversationWith(person.userid);
      setActive(conversation.id);
      changeQuery('');
    } catch (error) {
      toast.error(error?.response?.data?.message || "Couldn't open that conversation");
    }
  };

  const renderBody = () => {
    if (term) {
      if (searching) return <ListSkeleton />;
      if (!people.length) {
        return <Empty icon={UserX} title='No one found' hint='Try a different name' />;
      }
      return (
        <div className='space-y-0.5 p-1'>
          {people.map((person) => (
            <Row
              key={person.userid}
              person={person}
              title={person.name}
              subtitle={`@${person.username || 'user'}`}
              onSelect={() => startWith(person)}
            />
          ))}
        </div>
      );
    }

    if (!loaded) return <ListSkeleton />;
    const listed = conversations.filter(isListed);
    const archived = listed.filter((c) => c.archived);
    const shown = listed.filter((c) => Boolean(c.archived) === showArchived);
    const archivedUnread = archived.filter((c) => c.unreadCount > 0).length;

    if (showArchived) {
      return (
        <div className='space-y-0.5 p-1'>
          <button
            type='button'
            onClick={() => setShowArchived(false)}
            className='flex w-full cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-left text-sm font-semibold hover:bg-muted/70'
          >
            <ArrowLeft className='h-4 w-4' />
            Archived
          </button>
          {shown.length ? (
            <>
              <p className='px-3 pb-1 text-xs text-muted-foreground'>
                Chats stay here when new messages arrive. Use the chat menu to unarchive them.
              </p>
              {shown.map(renderConversation)}
            </>
          ) : (
            <Empty icon={Archive} title='No archived chats' hint='Archive a chat from its menu.' />
          )}
        </div>
      );
    }

    if (!listed.length) {
      return (
        <Empty
          icon={MessageSquarePlus}
          title='No conversations yet'
          hint='Search above to find someone and say hello.'
        />
      );
    }
    return (
      <div className='space-y-0.5 p-1'>
        {archived.length > 0 && (
          <button
            type='button'
            aria-label={
              archivedUnread
                ? `Archived, ${archivedUnread} unread ${archivedUnread === 1 ? 'chat' : 'chats'}`
                : 'Archived'
            }
            onClick={() => setShowArchived(true)}
            className='flex w-full cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-left hover:bg-muted/70'
          >
            <span className='flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-muted'>
              <Archive className='h-4.5 w-4.5' />
            </span>
            <span className='flex-1 text-sm font-semibold'>Archived</span>
            {archivedUnread > 0 && (
              <span className='text-xs font-semibold tabular-nums text-primary'>
                {archivedUnread}
              </span>
            )}
          </button>
        )}
        {shown.map(renderConversation)}
      </div>
    );
  };

  const renderConversation = (c) => (
    <ConversationEntry
      key={c.id}
      conversation={c}
      // An open chat marked unread would be read again at once, and a deleted one has nothing
      // to show: either closes instead.
      onMarkedUnread={(id) => id === activeId && setActive(null)}
      onDeleted={(id) => id === activeId && setActive(null)}
      rowProps={{
        person: c.peer,
        selected: c.id === activeId,
        muted: c.muted,
        pinned: Boolean(c.pinnedAt),
        markedUnread: c.id !== activeId && c.markedUnread,
        online: !c.blocked && Boolean(presence[c.peer.userid]?.online),
        title: c.peer.name,
        subtitle: typing[c.id] ? (
          <span className='font-medium text-foreground'>typing…</span>
        ) : drafts[c.id] && c.id !== activeId ? (
          <>
            <span className='font-medium text-foreground'>Draft: </span>
            {drafts[c.id].replace(/\s+/g, ' ')}
          </>
        ) : (
          previewOf(c.lastMessage, meId) || 'No messages yet'
        ),
        receipt:
          !typing[c.id] &&
          (!drafts[c.id] || c.id === activeId) &&
          c.lastMessage &&
          c.lastMessage.senderId === meId &&
          c.lastMessage.type !== 'call'
            ? messageStatus(c.lastMessage, c)
            : null,
        time: c.lastMessageAt ? formatListTime(c.lastMessageAt) : null,
        unread: c.id === activeId ? 0 : c.unreadCount,
        onSelect: () => setActive(c.id),
      }}
    />
  );

  return (
    <Card className='flex h-full flex-col gap-2.5 rounded-none border-r border-border bg-card p-2 shadow-none'>
      <div className='flex items-center gap-1 px-1 pt-1'>
        <div className='relative flex flex-1 items-center'>
          <Search className='pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-muted-foreground' />
          <Input
            placeholder='Search people...'
            aria-label='Search people'
            value={query}
            onChange={(e) => changeQuery(e.target.value)}
            className='w-full rounded-md bg-muted/40 py-1.5 pl-8 pr-8 text-xs transition-colors hover:bg-muted/60 focus-visible:bg-background'
          />
          {query && (
            <button
              type='button'
              onClick={() => changeQuery('')}
              aria-label='Clear search'
              className='absolute right-2.5 rounded p-1 text-muted-foreground transition-colors hover:text-foreground'
            >
              <LucideX className='h-3.5 w-3.5' />
            </button>
          )}
        </div>
        <Button
          variant='ghost'
          size='icon'
          className='h-8 w-8 shrink-0 rounded-md text-muted-foreground'
          onClick={() => setStarredOpen(true)}
          aria-label='Starred messages'
          title='Starred messages'
        >
          <Star className='h-4 w-4' />
        </Button>
      </div>
      <StarredDialog open={starredOpen} onOpenChange={setStarredOpen} />

      <ScrollArea className='w-full flex-1'>
        {renderBody()}
        <ScrollBar className='ml-1' />
      </ScrollArea>
    </Card>
  );
};

export default ConversationList;
