import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { FileText, Link2, Mic, Music, Play, Shuffle, User } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { formatBytes, isVoiceMessage } from '@/lib/attachments';
import { downloadAttachment, loadShared, loadSharedSongs } from '@/lib/chat';
import { songArtists, songCoverOf, songName } from '@/lib/chatSongs';
import { getProfileCloudinaryUrl, getOptimizedImageUrl } from '@/Utils/Cloudinary';
import { useChatStore } from '@/stores/chatStore';
import { usePlayerStore } from '@/stores/playerStore';
import { Avatar, AvatarFallback, AvatarImage } from '../ui/avatar';
import { Button } from '../ui/button';
import { ScrollArea } from '../ui/scroll-area';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '../ui/sheet';
import { Skeleton } from '../ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs';
import MediaViewer from './MediaViewer';

const TABS = [
  { value: 'media', label: 'Media', empty: 'Photos and videos you send each other show here.' },
  { value: 'songs', label: 'Songs', empty: 'Songs you share with each other show here.' },
  { value: 'links', label: 'Links', empty: 'Links you send each other show here.' },
  { value: 'files', label: 'Files', empty: 'Files and voice messages show here.' },
];

const formatDay = (iso) =>
  new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

const firstLink = (message) =>
  message.link?.url ?? /https?:\/\/\S+/i.exec(message.body ?? '')?.[0] ?? null;

const hostOf = (url) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

/** Who the chat is with and what's been shared in it, beside the conversation. */
const ChatInfoSheet = ({ open, onOpenChange, conversation, meId, onViewProfile }) => {
  const [tab, setTab] = useState('media');
  const [viewing, setViewing] = useState(null);
  const playSong = usePlayerStore((s) => s.playSong);
  const setPlaylist = usePlayerStore((s) => s.setPlaylist);
  const { peer } = conversation;
  const firstName = peer.name?.split(' ')[0] || 'Them';

  const shared = useInfiniteQuery({
    queryKey: ['chat', 'shared', conversation.id, tab],
    queryFn: ({ pageParam }) => loadShared(conversation.id, tab, pageParam),
    initialPageParam: null,
    getNextPageParam: (last) => (last.hasMore ? (last.messages.at(-1)?.id ?? null) : null),
    enabled: open && tab !== 'songs',
  });
  // Songs are "Our songs": each one once, playable as a list.
  const ourSongs = useQuery({
    queryKey: ['chat', 'our-songs', conversation.id],
    queryFn: () => loadSharedSongs(conversation.id),
    enabled: open && tab === 'songs',
  });
  const songs = useMemo(() => ourSongs.data?.map((entry) => entry.song) ?? [], [ourSongs.data]);
  const playFrom = (list, index) => {
    if (!list[index]) return;
    setPlaylist(list);
    playSong(list[index]);
  };
  const shuffle = () => {
    const list = [...songs];
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    playFrom(list, 0);
  };
  const listQuery = tab === 'songs' ? ourSongs : shared;
  const messages = useMemo(
    () => shared.data?.pages.flatMap((page) => page.messages) ?? [],
    [shared.data]
  );
  const media = useMemo(
    () =>
      tab === 'media'
        ? messages.map((m) => ({
            key: m.id,
            message: m,
            kind: m.attachment?.kind ?? 'image',
            url: m.attachment?.url,
            downloadUrl: m.attachment?.downloadUrl ?? m.attachment?.url,
            name: m.attachment?.name,
          }))
        : [],
    [messages, tab]
  );

  /** Closes the panel and goes to the message in the chat. */
  const showInChat = (message) => {
    onOpenChange(false);
    useChatStore.getState().requestJump(conversation.id, message.id);
  };
  const who = (message) => (message.senderId === meId ? 'You' : firstName);

  const renderItems = () => {
    if (listQuery.isPending) {
      return (
        <div className='grid grid-cols-3 gap-1'>
          {[...Array(6)].map((_, i) => (
            <Skeleton key={i} className='aspect-square rounded-md' />
          ))}
        </div>
      );
    }
    if (tab === 'songs') {
      if (!songs.length) {
        return (
          <p className='py-8 text-center text-sm text-muted-foreground'>
            {ourSongs.isError ? "Couldn't load this. Try again." : TABS[1].empty}
          </p>
        );
      }
      return (
        <div className='space-y-2'>
          <div className='flex items-center gap-2'>
            <div className='min-w-0 flex-1'>
              <p className='text-sm font-semibold'>Our songs</p>
              <p className='text-xs text-muted-foreground'>
                {songs.length === 1 ? '1 song' : `${songs.length} songs`} you&apos;ve shared
              </p>
            </div>
            <Button variant='secondary' size='sm' onClick={shuffle}>
              <Shuffle className='mr-1.5 h-4 w-4' />
              Shuffle
            </Button>
            <Button size='sm' onClick={() => playFrom(songs, 0)}>
              <Play className='mr-1.5 h-4 w-4' />
              Play
            </Button>
          </div>
          <div className='space-y-0.5'>
            {ourSongs.data.map((entry, index) => (
              <button
                key={entry.song.id}
                type='button'
                onClick={() => playFrom(songs, index)}
                aria-label={`Play ${songName(entry.song)}`}
                className='flex w-full cursor-pointer items-center gap-3 rounded-md p-2 text-left hover:bg-muted/70'
              >
                <img
                  src={songCoverOf(entry.song)}
                  alt=''
                  className='h-10 w-10 shrink-0 rounded-md bg-muted object-cover'
                />
                <span className='min-w-0 flex-1'>
                  <span className='block truncate text-sm font-medium'>{songName(entry.song)}</span>
                  <span className='block truncate text-xs text-muted-foreground'>
                    {[
                      songArtists(entry.song),
                      entry.sharedBy === meId ? 'You' : firstName,
                      formatDay(entry.sharedAt),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </div>
      );
    }
    if (!messages.length) {
      return (
        <p className='py-8 text-center text-sm text-muted-foreground'>
          {shared.isError
            ? "Couldn't load this. Try again."
            : TABS.find((t) => t.value === tab).empty}
        </p>
      );
    }
    if (tab === 'media') {
      return (
        <div className='grid grid-cols-3 gap-1'>
          {media.map((item, index) => (
            <button
              key={item.key}
              type='button'
              onClick={() => setViewing(index)}
              className='relative aspect-square cursor-pointer overflow-hidden rounded-md bg-muted'
              aria-label={`${item.kind === 'video' ? 'Video' : 'Photo'} from ${formatDay(item.message.createdAt)}`}
            >
              {item.kind === 'video' ? (
                <span className='absolute inset-0 flex items-center justify-center bg-scrim/80 text-on-scrim'>
                  <Play className='h-5 w-5' />
                </span>
              ) : (
                <img
                  src={
                    item.message.attachment?.id
                      ? item.url
                      : getOptimizedImageUrl(item.url, { thumbnail: true })
                  }
                  alt=''
                  loading='lazy'
                  className='h-full w-full object-cover'
                />
              )}
            </button>
          ))}
        </div>
      );
    }
    return (
      <div className='space-y-0.5'>
        {messages.map((m) => {
          if (tab === 'links') {
            const url = firstLink(m);
            return (
              <a
                key={m.id}
                href={url}
                target='_blank'
                rel='noopener noreferrer'
                className='flex items-center gap-3 rounded-md p-2 hover:bg-muted/70'
              >
                <span className='flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-muted'>
                  <Link2 className='h-4 w-4' />
                </span>
                <span className='min-w-0 flex-1'>
                  <span className='block truncate text-sm font-medium'>
                    {m.link?.title || hostOf(url)}
                  </span>
                  <span className='block truncate text-xs text-muted-foreground'>
                    {[m.link?.siteName || hostOf(url), who(m), formatDay(m.createdAt)].join(' · ')}
                  </span>
                </span>
              </a>
            );
          }
          const voice = isVoiceMessage(m.attachment);
          const Icon = voice ? Mic : m.attachment?.kind === 'audio' ? Music : FileText;
          return (
            <button
              key={m.id}
              type='button'
              onClick={() => showInChat(m)}
              className='flex w-full cursor-pointer items-center gap-3 rounded-md p-2 text-left hover:bg-muted/70'
            >
              <span className='flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-muted'>
                <Icon className='h-4 w-4' />
              </span>
              <span className='min-w-0 flex-1'>
                <span className='block truncate text-sm font-medium'>
                  {voice ? 'Voice message' : m.attachment?.name || 'File'}
                </span>
                <span className='block truncate text-xs text-muted-foreground'>
                  {[formatBytes(m.attachment?.size), who(m), formatDay(m.createdAt)].join(' · ')}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent side='right' className='flex w-full flex-col gap-0 p-0 sm:max-w-md'>
          <SheetHeader className='items-center gap-1 border-b p-6 text-center'>
            <Avatar className='h-20 w-20'>
              <AvatarImage alt='' src={getProfileCloudinaryUrl(peer.profilepic)} />
              <AvatarFallback className='text-2xl'>{peer.name?.[0] || 'U'}</AvatarFallback>
            </Avatar>
            <SheetTitle className='mt-2 text-xl'>{peer.name}</SheetTitle>
            <SheetDescription>@{peer.username}</SheetDescription>
            <Button variant='outline' size='sm' className='mt-2' onClick={onViewProfile}>
              <User className='mr-1.5 h-4 w-4' />
              View profile
            </Button>
          </SheetHeader>

          <div className='px-4 pt-4'>
            <Tabs value={tab} onValueChange={setTab}>
              <TabsList className='grid w-full grid-cols-4'>
                {TABS.map((t) => (
                  <TabsTrigger key={t.value} value={t.value}>
                    {t.label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          </div>

          <ScrollArea className='min-h-0 flex-1'>
            <div className='p-4'>
              {renderItems()}
              {tab !== 'songs' && shared.hasNextPage && (
                <Button
                  variant='ghost'
                  size='sm'
                  className='mt-3 w-full'
                  disabled={shared.isFetchingNextPage}
                  onClick={() => shared.fetchNextPage()}
                >
                  {shared.isFetchingNextPage ? 'Loading…' : 'Show more'}
                </Button>
              )}
            </div>
          </ScrollArea>
        </SheetContent>
      </Sheet>

      {viewing != null && media.length > 0 && (
        <MediaViewer
          items={media}
          initialIndex={Math.min(viewing, media.length - 1)}
          onClose={() => setViewing(null)}
          onDownload={(item) =>
            downloadAttachment(item.message).catch(() => toast.error("Couldn't download the file"))
          }
        />
      )}
    </>
  );
};

export default ChatInfoSheet;
