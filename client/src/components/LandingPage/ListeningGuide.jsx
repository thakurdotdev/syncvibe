import { useLayoutEffect } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import CtaButtons from './CtaButtons';
import { RoomScreens } from './Devices';

export default function ListeningGuide({ guide }) {
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [guide.path]);
  const android = guide.path === '/android-music-app';
  return (
    <article className='mx-auto max-w-7xl px-4 pt-28 pb-20 sm:px-6 sm:pt-36'>
      <div className='grid items-center gap-10 pb-24 sm:pb-32 lg:grid-cols-2 lg:gap-14'>
        <div>
          <p className='mb-5 text-sm font-medium text-muted-foreground'>
            Listening guides / {guide.label}
          </p>
          <h1 className='font-display text-[clamp(2.5rem,6vw,5.3rem)] leading-[.98] font-bold tracking-[-.04em] text-balance'>
            {guide.title}
          </h1>
          <p className='mt-6 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg'>
            {guide.description}
          </p>
          <CtaButtons className='mt-8' />
        </div>
        <RoomScreens />
      </div>
      <div className='hairline-glow' />
      <section className='grid gap-8 py-14 sm:py-20 lg:grid-cols-[2fr_3fr] lg:gap-16'>
        <h2 className='section-title text-balance'>{guide.heading}</h2>
        <ol className='divide-y divide-border'>
          {guide.steps.map(([title, body], i) => (
            <li key={title} className='flex gap-5 py-6 first:pt-0 last:pb-0'>
              <span
                aria-hidden='true'
                className='mt-1 text-sm font-medium tabular-nums text-muted-foreground'
              >
                0{i + 1}
              </span>
              <div>
                <h3 className='font-display text-xl font-semibold sm:text-2xl'>{title}</h3>
                <p className='mt-2 leading-relaxed text-muted-foreground'>{body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>
      <div className='bezel'>
        <div className='bezel-inner p-6 sm:p-10'>
          <h2 className='font-display text-2xl font-semibold sm:text-3xl'>{guide.question}</h2>
          <p className='mt-3 max-w-2xl leading-relaxed text-muted-foreground'>{guide.answer}</p>
          <Link
            className='mt-5 inline-flex items-center gap-1 text-sm font-semibold hover:underline'
            to={android ? '/releases' : '/plans'}
          >
            {android ? 'View release history' : 'Compare plans'}
            <ArrowUpRight size={16} />
          </Link>
        </div>
      </div>
    </article>
  );
}
