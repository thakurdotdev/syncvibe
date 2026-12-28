import { useState, useEffect, useEffectEvent, useRef } from 'react';
import { MIN_SEARCH_LENGTH, searchConversation } from '@/lib/chat';

import { ChevronUp, ChevronDown, X, Search } from 'lucide-react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Card } from '../ui/card';
export default function ChatSearchHeader({ conversationId, onClose, onMatch }) {
  const input = useRef(null);
  useEffect(() => {
    const frame = requestAnimationFrame(() => input.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);
  const [value, change] = useState('');
  const [page, setPage] = useState(0);
  const [retry, refresh] = useState(0);
  const [results, setResults] = useState(null);
  const query = value.trim().replace(/\s+/g, ' ');
  const active = query.length >= MIN_SEARCH_LENGTH;
  const count = results ? results.length : 0;
  const selected = results ? results[page] : undefined;
  const pick = useEffectEvent(onMatch);
  useEffect(() => {
    if (!active || !conversationId) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      searchConversation(conversationId, query, controller.signal)
        .then((rows) => {
          if (!controller.signal.aborted) setResults(rows);
        })
        .catch(() => {
          if (!controller.signal.aborted) setResults(false);
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, active, conversationId, retry]);
  useEffect(() => {
    pick(query, selected?.id ?? null);
  }, [query, selected]);
  function update(text) {
    if (text.trim().replace(/\s+/g, ' ') !== query) {
      setPage(0);
      setResults(null);
    }
    change(text);
  }
  const next = (delta) => {
    // A single match still needs a fresh jump after manual scrolling.
    if (count === 1 && selected) return onMatch(query, selected.id);
    if (count) setPage((p) => (p + delta + count) % count);
  };
  const status = !active
    ? ''
    : results === false
      ? 'Retry'
      : !results
        ? 'Searching…'
        : count
          ? page + 1 + ' / ' + count + (count === 50 ? '+' : '')
          : 'No matches';
  function again() {
    setResults(null);
    refresh((n) => n + 1);
  }

  const close = useEffectEvent(onClose);
  useEffect(() => {
    function key(e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
    }
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);
  return (
    <Card className='flex w-full shrink-0 flex-row items-center gap-1 rounded-none border-b p-2 shadow-xs sm:p-3 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-right-3 duration-200'>
      <Search className='ml-2 hidden size-4 text-muted-foreground sm:block' />
      <Input
        ref={input}
        className='min-w-0 flex-1 text-base'
        aria-label='Search this chat'
        placeholder='Search chat'
        value={value}
        onChange={(e) => update(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') next(e.shiftKey ? -1 : 1);
        }}
      />
      <output className='ml-1 text-xs tabular-nums text-muted-foreground'>
        {results === false ? (
          <Button variant='ghost' onClick={again}>
            Retry
          </Button>
        ) : (
          status
        )}
      </output>
      {[ChevronUp, ChevronDown, X].map((Icon, i) => (
        <Button
          key={i}
          variant='ghost'
          className='size-11 shrink-0'
          disabled={i !== 2 && !count}
          aria-label={['Older match', 'Newer match', 'Close search'][i]}
          onClick={() => (i === 2 ? onClose() : next(i ? -1 : 1))}
        >
          <Icon />
        </Button>
      ))}
    </Card>
  );
}
