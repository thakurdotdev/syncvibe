import { memo, useEffect, useRef, useState } from 'react';
import { RotateCw } from 'lucide-react';

function ChatGif({ url, mp4, preview, className, hidden = false }) {
  const frame = useRef(null);
  const [visible, show] = useState(() => typeof IntersectionObserver === 'undefined');
  const [attempt, retry] = useState(0);
  const [fallback, setFallback] = useState(false);
  const [status, setStatus] = useState('loading');
  useEffect(() => {
    const node = frame.current;
    if (!window.IntersectionObserver) return;
    const observer = new IntersectionObserver(([entry]) => show(entry.isIntersecting), {
      rootMargin: '80px',
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const animate = visible && !hidden;
  const video = animate && !fallback && (mp4 || (/\.mp4$/i.test(url) && url));
  const fail = () => {
    if (video && video !== url) setFallback(true);
    else setStatus('failed');
  };
  const ready = () => setStatus('ready');
  return (
    <div ref={frame} className='relative h-full w-full overflow-hidden bg-muted/40'>
      {preview && (
        <img loading='lazy' decoding='async' alt='' src={preview} className={className} />
      )}
      {animate &&
        (video ? (
          <video
            key={attempt}
            className={className}
            poster={preview}
            src={video}
            muted
            loop
            autoPlay
            playsInline
            onLoadedData={ready}
            onError={fail}
          />
        ) : (
          <img
            key={attempt}
            className={className}
            src={url}
            loading='lazy'
            decoding='async'
            referrerPolicy='no-referrer'
            alt='GIF'
            onLoad={ready}
            onError={fail}
          />
        ))}
      {animate && status === 'loading' && (
        <output
          aria-label='Loading GIF'
          className='absolute inset-0 bg-muted/20 motion-safe:animate-pulse'
        />
      )}
      {animate && status === 'failed' && (
        <button
          type='button'
          onClick={() => {
            retry((n) => n + 1);
            setStatus('loading');
          }}
          className='absolute inset-0 z-10 flex items-center justify-center gap-2 bg-background/80 text-foreground'
        >
          <RotateCw size={16} />
          Retry
        </button>
      )}
    </div>
  );
}
export default memo(ChatGif);
