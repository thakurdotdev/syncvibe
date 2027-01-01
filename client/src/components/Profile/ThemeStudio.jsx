import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AudioLines, BadgeCheck, Check, ChevronLeft, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { useProfile } from '@/Context/Context';
import { uploadToCloudinary } from '@/Utils/cloudinaryUpload';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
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
      <Heading title='Customize profile' />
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
function Heading({ title, children }) {
  return (
    <div className='mb-5 flex items-center justify-between gap-2'>
      <h1 className='text-xl font-bold tracking-tight'>{title}</h1>
      {children}
    </div>
  );
}
function Library({ user }) {
  const client = useQueryClient();
  const [draft, set] = useState(null),
    [filter, filterBy] = useState('All'),
    [uploading, busy] = useState(false);
  const query = useQuery({
    queryKey: ['themeLibrary', user.userid],
    queryFn: async () => (await api.get('/admin/profile-themes')).data,
  });
  const save = useMutation({
    mutationFn: (t) => api.put('/admin/profile-themes', t),
    onSuccess: async () => {
      await Promise.all(
        ['themeLibrary', 'extras'].map((k) => client.invalidateQueries({ queryKey: [k] }))
      );
      set(null);
      filterBy('All');
      toast.success('Theme library updated');
    },
    onError: async (e) => {
      if (e.response?.status === 412) {
        await query.refetch();
        set(null);
        toast.error('This theme changed elsewhere. Review the latest version before editing.');
        return;
      }
      toast.error(
        e.response?.status === 409 ? 'Keep one free cover published.' : 'Could not save this theme.'
      );
    },
  });
  if (!query.data) return <p>{query.isError ? 'Could not load themes.' : 'Loading themes…'}</p>;
  const list = query.data;
  const submit = (t, status, statusOnly = false) => (
    <Button
      size='sm'
      disabled={save.isPending || uploading || !t.name.trim()}
      variant={status === 'published' ? 'default' : 'outline'}
      onClick={() =>
        save.mutate(statusOnly ? { id: t.id, revision: t.revision, status } : { ...t, status })
      }
    >
      {status === 'published'
        ? t.status === 'published'
          ? 'Save changes'
          : 'Publish'
        : status === 'draft'
          ? 'Save draft'
          : 'Archive'}
    </Button>
  );
  const upload = async (file) => {
    if (!file) return;
    busy(true);
    try {
      const { image } = await uploadToCloudinary(file, 'profile');
      set((prev) => ({ ...prev, image }));
    } catch {
      toast.error('Upload failed. Try a smaller JPEG or PNG.');
    } finally {
      busy(false);
    }
  };
  if (draft)
    return (
      <>
        <Heading title={draft.id ? 'Edit theme' : 'New theme'}>
          <Button
            variant='outline'
            disabled={uploading || save.isPending}
            onClick={() => set(null)}
          >
            Cancel
          </Button>
        </Heading>
        <div className='grid items-start gap-6 md:grid-cols-2'>
          <Preview user={user} cover={draft} style={{ pro: true }} />
          <fieldset
            disabled={save.isPending || uploading}
            className='surface-card min-w-0 space-y-5 rounded-2xl p-5'
          >
            <label htmlFor='theme-name' className='block text-sm font-semibold'>
              Theme name
              <Input
                id='theme-name'
                className='mt-2'
                value={draft.name}
                maxLength={36}
                onChange={(e) => set({ ...draft, name: e.target.value })}
              />
            </label>
            <label htmlFor='theme-art' className='block text-sm font-semibold'>
              <Upload className='mr-2 inline' size={16} />
              Cover artwork
              <Input
                type='file'
                id='theme-art'
                className='my-2'
                accept='image/jpeg,image/png,image/webp'
                disabled={uploading}
                onChange={(e) => upload(e.target.files[0])}
              />
              <small>{uploading ? 'Uploading…' : 'Center crop · 940 × 400 recommended'}</small>
            </label>
            <div className='grid grid-cols-4 gap-2'>
              {Array.from(new Map(list.map((t) => [t.image, t])).values()).map((t) => (
                <button
                  key={t.id}
                  disabled={uploading}
                  aria-label={'Use artwork from ' + t.name}
                  aria-pressed={draft.image === t.image}
                  className='overflow-hidden rounded-md aria-pressed:ring-2 aria-pressed:ring-foreground aria-pressed:ring-offset-2 aria-pressed:ring-offset-card'
                  onClick={() => set({ ...draft, image: t.image, accent: t.accent })}
                >
                  <img alt='' className='aspect-[2.35] w-full object-cover' src={t.image} />
                </button>
              ))}
            </div>
            <Choices
              label='Available to'
              values={['Free', 'Pro']}
              value={draft.premium ? 'Pro' : 'Free'}
              onChange={(v) => set({ ...draft, premium: v === 'Pro' })}
            />
            <label className='flex justify-between text-sm font-semibold'>
              Accent color
              <input
                type='color'
                value={draft.accent}
                onChange={(e) => set({ ...draft, accent: e.target.value })}
              />
            </label>
            <div className='flex flex-wrap justify-end gap-2'>
              {draft.status !== 'published' && submit(draft, 'draft')}
              {submit(draft, 'published')}
            </div>
          </fieldset>
        </div>
      </>
    );
  return (
    <>
      <Heading title='Profile themes'>
        <Button
          disabled={save.isPending}
          size='sm'
          onClick={() =>
            set({ name: '', premium: true, image: list[0].image, accent: list[0].accent })
          }
        >
          + New theme
        </Button>
      </Heading>
      <p className='mb-4 text-sm text-muted-foreground'>
        {list.filter((t) => t.status === 'published').length} published ·{' '}
        {list.filter((t) => t.status === 'draft').length} in draft ·{' '}
        {list.filter((t) => t.status === 'archived').length} archived
      </p>
      <Choices
        label='Visibility'
        values={['All', 'Published', 'Draft', 'Archived']}
        value={filter}
        onChange={filterBy}
      />
      <div className='mt-5 grid gap-3 min-[360px]:grid-cols-2 lg:grid-cols-3'>
        {list
          .filter((t) => filter === 'All' || t.status === filter.toLowerCase())
          .map((t) => (
            <article key={t.id} className='surface-card overflow-hidden rounded-2xl'>
              <img src={t.image} alt='' className='aspect-[2.35] w-full object-cover' />
              <div className='space-y-2 p-2.5 sm:p-4'>
                <h2 className='truncate font-semibold'>{t.name}</h2>
                <p className='text-xs text-muted-foreground'>
                  {t.premium ? 'Pro' : 'Free'} · {t.status} · {t.uses}{' '}
                  {t.uses === 1 ? 'selection' : 'selections'}
                </p>
                <div className='flex gap-1 [&>button]:flex-1 [&>button]:px-1.5'>
                  <Button
                    size='sm'
                    variant='outline'
                    disabled={save.isPending}
                    onClick={() => set(t)}
                  >
                    Edit
                  </Button>
                  {submit(t, t.status === 'published' ? 'archived' : 'published', true)}
                </div>
              </div>
            </article>
          ))}
      </div>
    </>
  );
}
export default function ThemeStudio({ admin = false }) {
  const { user } = useProfile();
  const extras = useExtras(user);
  if (!user) return null;
  if (admin && !user.adminPermissions?.includes('themes.manage'))
    return <Navigate to='/profile' replace />;
  return (
    <div className='mx-auto w-full max-w-5xl px-3 pt-5 pb-36 sm:px-6'>
      <Link className='mb-4 inline-flex items-center text-sm text-muted-foreground' to='/profile'>
        <ChevronLeft size={16} />
        My profile
      </Link>
      {admin ? (
        <Library user={user} />
      ) : extras.data?.cover ? (
        <Design key={user.userid} user={user} data={extras.data} refreshing={extras.isFetching} />
      ) : (
        <p>{extras.isError ? 'Could not load your profile.' : 'Loading covers…'}</p>
      )}
    </div>
  );
}
