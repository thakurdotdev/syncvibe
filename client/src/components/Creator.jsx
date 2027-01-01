import { paths } from '@/lib/paths';
import './Profile/styles.css';
import { useProfile } from '@/Context/Context';
import axios from 'axios';
import { useEffect, useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router-dom';
import { GitHubLogoIcon, InstagramLogoIcon, LinkedInLogoIcon } from '@radix-ui/react-icons';
import {
  ArrowUpRight,
  X,
  ChartNoAxesColumn,
  ChevronRight,
  Heart,
  Clock,
  Settings,
  CircleHelp,
} from 'lucide-react';
import { toast } from 'sonner';
import { AUTHOR } from '@/seo/siteMeta';
import { useUiStore } from '@/stores/uiStore';
import { selectBusy, useCallStore } from '@/stores/callStore';
import { Button } from './ui/button';

export const api = axios.create({
  baseURL: `${import.meta.env.VITE_API_URL}/api`,
  withCredentials: true,
});
const record = (event) =>
  api
    .post('/creator/event', { event }, { timeout: 15000 })
    .then((r) => r.data.first)
    .catch(() => null);
const avatar =
  'https://res.cloudinary.com/dr7lkelwl/image/upload/c_thumb,h_200,w_200/r_max/f_auto/v1745152151/lmdhpag0p6ubockyjs1q.jpg';

function Links({ track = false }) {
  return (
    <div className='flex items-center gap-1 max-[359px]:gap-0'>
      <Button asChild size='sm' className='mr-auto rounded-full'>
        <a
          href={AUTHOR.url}
          target='_blank'
          rel='noopener noreferrer'
          onClick={() => track && record('portfolio')}
        >
          Portfolio <ArrowUpRight />
        </a>
      </Button>
      {[
        [
          AUTHOR.xUrl,
          'X',
          <svg key='x' viewBox='0 0 24 24' fill='currentColor'>
            <path d='M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z' />
          </svg>,
        ],
        ['https://instagram.com/pannkaj.thakur', 'Instagram', <InstagramLogoIcon key='ig' />],
        ['https://linkedin.com/in/thakurdotdev', 'LinkedIn', <LinkedInLogoIcon key='li' />],
        [AUTHOR.githubUrl, 'GitHub', <GitHubLogoIcon key='gh' />],
      ].map(([url, label, icon]) => (
        <Button className='max-[359px]:w-9' key={label} asChild variant='ghost' size='icon'>
          <a aria-label={label} title={label} href={url} target='_blank' rel='noopener noreferrer'>
            {icon}
          </a>
        </Button>
      ))}
    </div>
  );
}

const canDisplayIntro = () =>
  !document.hidden &&
  document.hasFocus() &&
  !document.activeElement?.matches('input,textarea,[contenteditable]') &&
  !document.querySelector('[role=dialog],[role=alertdialog],[role=menu]');

export function CreatorIntro({ userid }) {
  const { pathname } = useLocation();
  const busy = useCallStore(selectBusy);
  const player = useUiStore((s) => s.playerSheetOpen);
  const [shown, show] = useState(false);
  const eligible = pathname === '/home' && !busy && !player;
  useEffect(() => {
    if (!userid) return;
    if (shown) return;
    const key = 'creator-intro:' + userid;
    let elapsed = 0;
    try {
      elapsed = Number(localStorage.getItem(key)) || 0;
    } catch {}
    if (elapsed < 0) return;
    let last = Date.now(),
      pending = false,
      disposed = false;
    const save = () => {
      try {
        localStorage.setItem(key, String(elapsed));
      } catch {}
    };
    const tick = async () => {
      const now = Date.now();
      if (!document.hidden && document.hasFocus()) elapsed += Math.min(now - last, 2000);
      last = now;
      if (elapsed < 300000 || pending || !eligible || !canDisplayIntro()) return;
      pending = true;
      const requested = Date.now();
      const first = await record('reserve');
      if (disposed) return;
      if (first === false) {
        elapsed = -1;
        save();
        clearInterval(timer);
        return;
      }
      if (first === null || !canDisplayIntro() || Date.now() - requested > 20000) {
        elapsed = 240000;
        pending = false;
        return;
      }
      show(true);
    };
    const timer = setInterval(tick, 1000);
    window.addEventListener('pagehide', save);
    return () => {
      disposed = true;
      clearInterval(timer);
      window.removeEventListener('pagehide', save);
      save();
    };
  }, [userid, eligible, shown]);
  if (shown && !eligible) show(false);
  useEffect(() => {
    if (!shown || !eligible) return;
    // Wait for the entry animation before counting the impression.
    const confirm = setTimeout(() => {
      if (canDisplayIntro()) void record('impression');
      else show(false);
    }, 250);
    const timer = setTimeout(() => show(false), 15000);
    return () => {
      clearTimeout(confirm);
      clearTimeout(timer);
    };
  }, [shown, eligible]);
  if (!shown || !eligible) return null;
  return (
    <aside
      aria-label='Meet the developer'
      className='fixed z-30 right-3 bottom-[calc(6rem+env(safe-area-inset-bottom))] w-[min(22rem,calc(100vw-1.5rem))] rounded-3xl border bg-card p-4 text-card-foreground shadow-xl motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 md:right-6 md:bottom-28'
    >
      <div className='flex items-center gap-3'>
        <img src={avatar} alt='' className='size-11 rounded-full' />
        <div>
          <p className='font-semibold'>Hi, I’m Pankaj Thakur</p>
          <p className='text-xs text-muted-foreground'>Founder of SyncVibe</p>
        </div>
        <Button
          size='icon'
          variant='ghost'
          aria-label='Dismiss introduction'
          className='ml-auto'
          onClick={() => {
            show(false);
            record('dismissal');
          }}
        >
          <X />
        </Button>
      </div>
      <p className='my-3 text-sm text-muted-foreground'>
        I built SyncVibe so friends can listen together from anywhere. Follow along to see what I’m
        building next.
      </p>
      <Links track />
    </aside>
  );
}

export function About() {
  const { user } = useProfile();
  return (
    <main className='mx-auto max-w-2xl px-5 pt-32 pb-20'>
      <div className='flex items-center gap-4'>
        <img src={avatar} alt='Pankaj Thakur' className='size-16 rounded-full' />
        <div>
          <p className='font-semibold'>Pankaj Thakur</p>
          <p className='text-sm text-muted-foreground'>Founder of SyncVibe</p>
        </div>
      </div>
      <h1 className='section-title my-8'>About SyncVibe</h1>
      <div className='space-y-5 text-lg leading-relaxed'>
        <p>
          Hi, I’m Pankaj. I built SyncVibe around a simple idea. Sharing a song should feel like
          sitting next to someone and listening together.
        </p>
        <p>
          A link lets a friend hear a song later. In a SyncVibe room, you hear the same chorus at
          the same time. You can take turns adding songs, chat and react as you listen.
        </p>
        <p>
          I build the web and Android apps. You can find my other projects and follow my work here.
        </p>
      </div>
      <div className='my-7 max-w-xs'>
        <Links track={!!user?.userid} />
      </div>
      <div className='hairline-glow my-8' />
      <h2 className='text-xl font-semibold'>Support SyncVibe</h2>
      <p className='my-3 text-muted-foreground'>
        Enjoy listening together? A Pro subscription helps me keep building SyncVibe.
      </p>
      <Button asChild variant='outline'>
        <Link to='/plans' onClick={() => user?.userid && record('support')}>
          Explore Pro <ArrowUpRight />
        </Link>
      </Button>
    </main>
  );
}

export function useExtras(user) {
  return useQuery({
    queryKey: ['extras', user?.userid],
    queryFn: async () => (await api.get('/profile/extras')).data,
    enabled: !!user?.userid,
  });
}
export function CreatorSettings({ user }) {
  const extras = useExtras(user);
  const [message, setMessage] = useState('');
  const support = useMutation({
    mutationFn: () =>
      api.post('/app/feedback', { kind: 'bug', appVersion: '1.0.0', priority: true, message }),
    onSuccess: () => {
      setMessage('');
      toast.success('Sent to priority support');
    },
    onError: () => toast.error('Could not send. Try again later.'),
  });
  const data = extras.data;
  return (
    <div className='min-w-0 space-y-3'>
      <section className='surface-card overflow-hidden rounded-2xl'>
        <Link to={paths.recap} className='block px-4 hover:bg-muted/50' title='Your week in music'>
          <div className='flex min-h-12 items-center gap-2'>
            <ChartNoAxesColumn size={20} />
            <strong>Listening</strong>
            <span className='ml-auto text-xs text-muted-foreground'>
              {data ? 'Last 30 days' : 'Your week'}
            </span>
            <ChevronRight size={16} className='text-muted-foreground' />
          </div>
          {data && (
            <div className='grid grid-cols-3 divide-x pb-4 text-center'>
              {['Minutes', 'Plays', 'Songs'].map((label, i) => (
                <div key={label}>
                  <div className='text-lg font-bold tabular-nums sm:text-xl'>
                    {[data.minutes, data.plays, data.tracks][i].toLocaleString()}
                  </div>
                  <small className='text-muted-foreground'>{label}</small>
                </div>
              ))}
            </div>
          )}
        </Link>
        <div className='grid grid-cols-2 border-t text-sm font-semibold'>
          <Link
            to={paths.liked}
            className='flex min-h-12 items-center justify-center gap-2 hover:bg-muted/50'
          >
            <Heart size={17} fill='currentColor' />
            Liked songs
          </Link>
          <Link
            to={paths.history}
            className='flex min-h-12 items-center justify-center gap-2 border-l hover:bg-muted/50'
          >
            <Clock size={17} />
            History
          </Link>
        </div>
      </section>
      <section className='surface-card divide-y overflow-hidden rounded-2xl text-sm font-medium'>
        <Link
          to={paths.profileSettings}
          className='flex min-h-12 items-center gap-3 px-4 hover:bg-muted/50'
        >
          <Settings size={19} />
          Settings
          <ChevronRight className='ml-auto text-muted-foreground' size={16} />
        </Link>
        {data?.pro && (
          <details className='group'>
            <summary className='flex min-h-12 cursor-pointer list-none items-center gap-3 px-4 hover:bg-muted/50'>
              <CircleHelp size={19} />
              Priority support
              <ChevronRight
                size={16}
                className='ml-auto text-muted-foreground group-open:rotate-90'
              />
            </summary>
            <div className='px-4 pb-4'>
              <p className='my-2 text-sm text-muted-foreground'>
                Sending shares your account email with support so we can reply.
              </p>
              <textarea
                aria-label='Support request'
                className='surface-input mb-2 w-full rounded-xl p-3'
                placeholder='How can we help?'
                maxLength={2000}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
              <Button
                disabled={!message.trim() || support.isPending}
                onClick={() => support.mutate()}
              >
                Send request
              </Button>
            </div>
          </details>
        )}
        {data && !data.pro && (
          <Link
            to={paths.plans}
            onClick={() => record('support')}
            className='flex min-h-12 items-center gap-3 px-4 hover:bg-muted/50'
          >
            <Heart size={19} />
            Support SyncVibe
            <ChevronRight className='ml-auto text-muted-foreground' size={16} />
          </Link>
        )}
      </section>
    </div>
  );
}
