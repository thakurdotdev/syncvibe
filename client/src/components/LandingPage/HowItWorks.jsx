import { memo } from 'react';
import { HOW_IT_WORKS_STEPS } from '@/seo/siteMeta';

const HowItWorks = memo(() => (
  <section id='how-it-works' className='scroll-mt-24 py-16 sm:py-24'>
    <div className='mx-auto max-w-7xl px-4 sm:px-6'>
      <h2 className='section-title'>
        <span className='block'>Three steps to</span>
        <span className='block'>the same song.</span>
      </h2>
      <ol className='mt-10 grid gap-px overflow-hidden rounded-3xl border border-foreground/8 bg-foreground/8 sm:mt-14 md:grid-cols-3'>
        {HOW_IT_WORKS_STEPS.map(({ title, description }, n) => (
          <li key={title} className='flex flex-col bg-background p-6 sm:p-8'>
            <span
              className='font-display text-5xl font-bold tracking-tight text-foreground/15 tabular-nums sm:text-6xl'
              aria-hidden='true'
            >
              {String(n + 1).padStart(2, '0')}
            </span>
            <h3 className='mt-8 text-xl font-semibold sm:mt-12 sm:text-2xl'>{title}</h3>
            <p className='mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground sm:text-base'>
              {description}
            </p>
          </li>
        ))}
      </ol>
    </div>
  </section>
));

HowItWorks.displayName = 'HowItWorks';
export default HowItWorks;
