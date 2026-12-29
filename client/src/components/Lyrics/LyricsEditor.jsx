import { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { lyricsKey } from '@/api/music/lyrics';

const endpoint = import.meta.env.VITE_API_URL + '/api/music/uploads/lyrics';

export function ConvertLyrics({ text, onChange, setBusy }) {
  const [failure, setFailure] = useState('');
  const [undo, setUndo] = useState(null);
  const request = useRef(null);
  useEffect(() => () => request.current?.abort(), []);
  async function convert() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy('Converting lyrics…');
    setFailure('');
    try {
      const { data } = await axios.post(
        endpoint + '/convert',
        { lyrics: text },
        { signal: controller.signal, withCredentials: true, timeout: 30000 }
      );
      if (typeof data?.data !== 'string' || !data.data.trim()) throw new Error();
      setUndo({ previous: text, converted: data.data });
      onChange(data.data);
    } catch (error) {
      if (!axios.isCancel(error))
        setFailure(
          error.response?.data?.message || 'Conversion unavailable. Your lyrics are unchanged.'
        );
    } finally {
      request.current = null;
      setBusy('');
    }
  }
  if (undo && text === undo.converted)
    return (
      <div className='space-y-2'>
        <p className='text-sm text-muted-foreground'>
          Review the spelling before saving. Line timings are unchanged.
        </p>
        <Button
          variant='outline'
          size='sm'
          type='button'
          onClick={() => {
            onChange(undo.previous);
            setUndo(null);
          }}
        >
          Restore original
        </Button>
      </div>
    );
  if (!/(?=\p{Letter})\P{Script=Latin}/u.test(text)) return null;
  return (
    <div className='space-y-2'>
      <Button type='button' size='sm' variant='outline' onClick={convert}>
        Convert to Hinglish
      </Button>
      <p className='text-xs text-muted-foreground'>
        Sends lyric lines to Groq for Roman spelling. Keeps the language and timings.
      </p>
      {failure && (
        <p role='alert' className='text-sm text-destructive'>
          {failure}
        </p>
      )}
    </div>
  );
}

function editableText(lyrics) {
  if (lyrics.kind === 'plain') return lyrics.text;
  return lyrics.lines
    .map(
      ({ t, text }) =>
        '[' +
        String(Math.floor(t / 60000)).padStart(2, '0') +
        ':' +
        ((t % 60000) / 1000).toFixed(3).padStart(6, '0') +
        '] ' +
        text
    )
    .join('\n');
}

export function LyricsEditor({ songId, lyrics, onClose }) {
  const [original] = useState(() => editableText(lyrics));
  const [draft, setDraft] = useState(original);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [authorized, setAuthorized] = useState(false);
  const cache = useQueryClient();
  function change(value) {
    setDraft(value);
    setError('');
    setAuthorized(false);
  }
  async function save() {
    setBusy('Saving…');
    setError('');
    try {
      const { data } = await axios.put(
        endpoint,
        { songId, original, lyrics: draft, authorized },
        { withCredentials: true, timeout: 15000 }
      );
      if (!data?.data?.kind) throw new Error();
      cache.setQueryData(lyricsKey(songId), data.data);
      toast.success('Lyrics updated');
      onClose();
    } catch (err) {
      setError(
        err.response?.data?.message || 'Could not confirm the save. Reload and check the lyrics.'
      );
    } finally {
      setBusy('');
    }
  }
  return (
    <fieldset disabled={!!busy} className='min-w-0 space-y-3'>
      <h3 className='font-semibold'>Edit lyrics</h3>
      <Textarea
        aria-label='Catalog lyrics'
        rows={9}
        value={draft}
        onChange={(e) => change(e.target.value)}
      />
      <ConvertLyrics text={draft} onChange={change} setBusy={setBusy} />
      <label className='flex items-start gap-2 text-sm'>
        <input
          className='mt-1 shrink-0'
          type='checkbox'
          checked={authorized}
          onChange={(e) => setAuthorized(e.target.checked)}
        />
        I have permission to replace the lyrics for everyone on SyncVibe.
      </label>
      {error && (
        <p role='alert' className='text-sm text-destructive'>
          {error}
        </p>
      )}
      {busy && <output className='block text-sm'>{busy}</output>}
      <div className='flex gap-2'>
        <Button
          size='sm'
          onClick={save}
          disabled={!authorized || !draft.trim() || draft === original}
        >
          Save lyrics
        </Button>
        <Button size='sm' variant='outline' onClick={onClose}>
          Cancel
        </Button>
      </div>
    </fieldset>
  );
}
