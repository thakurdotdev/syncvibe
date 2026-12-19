import { Plus } from 'lucide-react';
import { memo } from 'react';
import { FAQS } from '@/seo/siteMeta';

const FAQ = memo(() => (
  <section id='faq' className='scroll-mt-24 py-14 sm:py-20'>
    <div className='mx-auto grid max-w-7xl gap-8 px-4 sm:px-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]'>
      <h2 className='section-title'>Questions, answered.</h2>
      <div className='border-t border-border'>
        {FAQS.map(({ question, answer }) => (
          <details key={question} className='group border-b border-border'>
            <summary className='flex cursor-pointer list-none items-center justify-between gap-4 py-4 text-base font-semibold sm:text-lg [&::-webkit-details-marker]:hidden'>
              {question}
              <Plus
                size={18}
                aria-hidden='true'
                className='shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-45'
              />
            </summary>
            <p className='max-w-[65ch] pb-5 text-sm leading-relaxed text-muted-foreground sm:text-base'>
              {answer}
            </p>
          </details>
        ))}
      </div>
    </div>
  </section>
));

FAQ.displayName = 'FAQ';
export default FAQ;
