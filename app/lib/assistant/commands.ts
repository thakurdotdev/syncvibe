export type LocalCommand =
  | { kind: 'control'; action: 'pause' | 'resume' | 'next' | 'previous' }
  | { kind: 'message'; recipient: string; body: string }
  | { kind: 'share'; recipient: string }
  | { kind: 'invalid' }
  | { kind: 'timer'; minutes: number };

export function localCommand(input: string): LocalCommand | null {
  const text = input.trim();
  const key = text.toLowerCase().replace(/[.!?।]+$/, '');
  const timer = key.match(/^(?:set (?:a )?)?sleep timer (?:for )?(\d{1,3}) (?:minutes?|mins?)$/);
  if (timer && Number(timer[1]) > 0) return { kind: 'timer', minutes: Number(timer[1]) };
  if (key === 'cancel sleep timer') return { kind: 'timer', minutes: 0 };
  if (/^(pause|pause music|ruko|रुको|गाना रोको)$/.test(key))
    return { kind: 'control', action: 'pause' };
  if (/^(resume|play|resume music|फिर से चलाओ)$/.test(key))
    return { kind: 'control', action: 'resume' };
  if (/^(next( song)?|skip|agla gaana|अगला गाना)$/.test(key))
    return { kind: 'control', action: 'next' };
  if (/^(previous( song)?|pichla gaana|पिछला गाना)$/.test(key))
    return { kind: 'control', action: 'previous' };
  const share = text.match(/^(?:send|share) (?:this|current) song (?:to|with) (.+)$/i);
  if (share) return { kind: 'share', recipient: share[1]!.trim() };
  const send = text.match(/^send (.+) to (.+)$/i);
  if (send) return { kind: 'message', recipient: send[2]!.trim(), body: send[1]!.trim() };
  const hindi = text.match(/^(.+?) (?:ko (?:message karo|bhejo)|को (?:मैसेज करो|भेजो)) (.+)$/i);
  if (hindi) return { kind: 'message', recipient: hindi[1]!.trim(), body: hindi[2]!.trim() };
  if (/\b(send|text|message|share|bhejo)\b|भेज|मैसेज/i.test(text)) return { kind: 'invalid' };
  // Unknown dictation stays on the phone. Only recognizable music requests can reach Groq.
  if (
    !/^(?:(?:please|can you|could you) )*(?:play|make|create|recommend|suggest|find|listen|put on)\b|\b(?:gaane|gane|bajao|chalao|songs?|music|playlist)\b|गान[ेा]|बजाओ|चलाओ|प्लेलिस्ट/i.test(
      text
    )
  )
    return { kind: 'invalid' };
  return null;
}

export function confirmation(reply: string | null) {
  const value = reply
    ?.trim()
    .toLowerCase()
    .replace(/[.!?।]+$/, '');
  if (value && /^(send|send it|bhejo|भेजो|भेज दो)$/.test(value)) return 'send';
  if (value && /^(cancel|no|रद्द करो|नहीं)$/.test(value)) return 'cancel';
  return 'unknown';
}

export const autoPlaylist = (text: string) =>
  /^(?:(?:please|can you|could you) )*(?:make|create) (?:a )?playlist\b.* and play (?:it|the playlist)(?: please)?[.!?]*$/i.test(
    text.trim()
  );
