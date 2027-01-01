import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AudioLines, BadgeCheck, Check, ChevronLeft } from 'lucide-react';
import { toast } from 'sonner';
import { useProfile } from '@/Context/Context';
import { Button } from '@/components/ui/button';
import { api, useExtras } from '../Creator';

export const frameStyle = (style) =>
  style?.frame && style.cover
    ? {
        outline: (style.frame === 'Double' ? '5px double ' : '2px solid ') + style.cover.accent,
        outlineOffset: 2,
      }
    : undefined;
export function ProBadge({ accent }) {
  return (
    <span className='inline-flex items-center gap-1 rounded-md bg-primary px-1.5 py-0.5 align-middle text-[10px] font-bold tracking-wider text-primary-foreground'>
      <AudioLines size={13} color={accent} /> PRO
    </span>
  );
}
function Preview({ user, cover, style }) {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  return (
    <div className='min-w-0 space-y-3 md:sticky md:top-4'>
      <section
        className={
          'profile-preview overflow-hidden rounded-2xl border bg-card text-card-foreground ' +
          (dark ? 'dark' : 'profile-preview-light')
        }
      >
        <img className='aspect-[2.35] w-full object-cover' src={cover.image} alt='' />
        <div className='relative px-5 pb-5'>
          <img
            src={user.profilepic || '/apple-touch-icon.png'}
            data-avatar-motion={style.motion}
            style={frameStyle({ ...style, cover })}
            className='-mt-10 mb-3 size-20 rounded-full border-4 border-card object-cover'
            alt=''
          />
          <h2 className='flex items-center gap-1 text-xl font-bold tracking-tight'>
            <span className='truncate'>{user.name}</span>
            {user.verified && <BadgeCheck size={18} />}
          </h2>
          <div className='mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground'>
            @{user.username}
            {user.isFounder && ' · Founder'}
            {style.pro && <ProBadge accent={cover.accent} />}
          </div>
          {style.title && <p className='mt-2 text-sm'>{style.title}</p>}
        </div>
      </section>
      <Button size='sm' variant='outline' onClick={() => setDark(!dark)}>
        {dark ? 'Light' : 'Dark'} preview
      </Button>
    </div>
  );
}
function Choices({ label, values, value, onChange }) {
  return (
    <fieldset className='flex flex-wrap gap-2'>
      <legend className='mb-2 text-sm font-semibold'>{label}</legend>
      {values.map((v) => (
        <Button
          key={v}
          size='sm'
          variant={v === value ? 'default' : 'outline'}
          aria-pressed={v === value}
          onClick={() => onChange(v)}
        >
          {v || 'None'}
        </Button>
      ))}
    </fieldset>
  );
}
function Design({ user, data, refreshing }) {
  const [changes, set] = useState({});
  const patch = data.pro ? changes : changes.theme ? { theme: changes.theme } : {};
  const style = {
    theme: data.cover.id,
    title: data.title,
    motion: data.motion,
    frame: data.frame,
    ...patch,
  };
  const navigate = useNavigate(),
    client = useQueryClient();
  const save = useMutation({
    mutationFn: (fields) => api.patch('/profile/design', fields),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['extras', user.userid] });
    },
    onError: async (error) => {
      await client.invalidateQueries({ queryKey: ['extras', user.userid] });
      if (error.response?.status === 403) {
        set((prev) => (prev.theme ? { theme: prev.theme } : {}));
        toast.error('Pro is no longer active. Choose a free cover and save again.');
        return;
      }
      toast.error('Could not save. Check the selected cover and try again.');
    },
  });
  const cover = data.themes.find((t) => t.id === style.theme);
  const locked = cover?.premium && !data.pro;
  return (
    <>
      <h1 className='mb-5 text-xl font-bold tracking-tight'>Customize profile</h1>
      <div className='grid items-start gap-5 md:grid-cols-2'>
        <Preview user={user} cover={cover || data.cover} style={{ ...style, pro: data.pro }} />
        <fieldset
          disabled={save.isPending}
          className='surface-card min-w-0 space-y-5 rounded-2xl p-4'
        >
          <h2 className='font-semibold'>Cover artwork</h2>
          <div className='grid grid-cols-2 gap-3'>
            {data.themes.map((t) => (
              <button
                key={t.id}
                aria-pressed={t === cover}
                onClick={() => set({ ...changes, theme: t.id })}
                className='min-w-0 cursor-pointer text-left text-sm'
              >
                <img
                  src={t.image}
                  alt=''
                  className={
                    'mb-2 aspect-[2.35] w-full rounded-lg object-cover ' +
                    (t === cover ? 'ring-2 ring-foreground ring-offset-2 ring-offset-card' : '')
                  }
                />
                <span className='flex items-center gap-1'>
                  <span className='truncate'>{t.name}</span>
                  {t.premium && <small className='text-muted-foreground'>Pro</small>}
                  {t === cover && <Check size={14} />}
                </span>
              </button>
            ))}
          </div>
          {data.pro ? (
            Object.entries({
              title: 'Profile title',
              frame: 'Avatar frame',
              motion: 'Photo animation',
            }).map(([key, label]) => (
              <Choices
                key={key}
                label={label}
                values={['', ...data.options[key]]}
                value={style[key]}
                onChange={(v) => set({ ...changes, [key]: v })}
              />
            ))
          ) : (
            <Link className='block text-sm underline' to='/plans'>
              {locked
                ? 'Upgrade to save this Pro cover'
                : 'Explore Pro titles, frames and animation'}
            </Link>
          )}
          <div className='flex justify-end gap-2'>
            <Button asChild variant='outline'>
              <Link to='/profile'>Cancel</Link>
            </Button>
            <Button
              disabled={
                !cover || locked || refreshing || save.isPending || !Object.keys(patch).length
              }
              onClick={() =>
                save.mutate(patch, { onSuccess: () => navigate('/profile', { replace: true }) })
              }
            >
              Save
            </Button>
          </div>
        </fieldset>
      </div>
    </>
  );
}
export default function ThemeStudio() {
  const { user } = useProfile();
  const extras = useExtras(user);
  if (!user) return null;
  return (
    <div className='mx-auto w-full max-w-5xl px-3 pt-5 pb-36 sm:px-6'>
      <Link className='mb-4 inline-flex items-center text-sm text-muted-foreground' to='/profile'>
        <ChevronLeft size={16} />
        My profile
      </Link>
      {extras.data?.cover ? (
        <Design key={user.userid} user={user} data={extras.data} refreshing={extras.isFetching} />
      ) : (
        <p>{extras.isError ? 'Could not load your profile.' : 'Loading covers…'}</p>
      )}
    </div>
  );
}
