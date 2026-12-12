export type LocalCommand =
  | { kind: 'control'; action: 'pause' | 'resume' | 'next' | 'previous' }
  | { kind: 'message'; recipient: string; body: string }
  | { kind: 'share'; recipient: string }
  | { kind: 'invalid' };

export function localCommand(input: string): LocalCommand | null {
  const text = input.trim();
  const key = text.toLowerCase().replace(/[.!?]+$/, '');
  if (/^(pause|pause music|ruko)$/.test(key)) return { kind: 'control', action: 'pause' };
  if (/^(resume|play|resume music)$/.test(key)) return { kind: 'control', action: 'resume' };
  if (/^(next( song)?|skip|agla gaana)$/.test(key)) return { kind: 'control', action: 'next' };
  if (/^(previous( song)?|pichla gaana)$/.test(key)) return { kind: 'control', action: 'previous' };
  const share = text.match(/^(?:send|share) (?:this|current) song (?:to|with) (.+)$/i);
  if (share) return { kind: 'share', recipient: share[1]!.trim() };
  const send = text.match(/^send (.+) to (.+)$/i);
  if (send) return { kind: 'message', recipient: send[2]!.trim(), body: send[1]!.trim() };
  const hindi = text.match(/^(.+?) ko (?:message karo|bhejo) (.+)$/i);
  if (hindi) return { kind: 'message', recipient: hindi[1]!.trim(), body: hindi[2]!.trim() };
  if (/\b(send|text|message|share|bhejo)\b|भेज|मैसेज/i.test(text)) return { kind: 'invalid' };
  return null;
}
