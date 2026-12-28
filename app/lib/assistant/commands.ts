import weights, { minimumCoverage } from './controlWeights.js';

const labels = ['pause', 'resume', 'next', 'previous'] as const;

// Multinomial logistic regression with a separate out-of-domain class.
// Keep unfamiliar utterances with the planner. Ignoring unseen features can
// give the known part of a longer request an artificially confident score.
export function offlineControl(value: string) {
  const text =
    '^' +
    value
      .normalize('NFKC')
      .trim()
      .toLowerCase()
      .replace(/[.!?।]+$/u, '') +
    '$';
  const features = new Set<string>();
  for (let n = 2; n <= 5; n++)
    for (let i = 0; i + n <= text.length; i++) features.add(text.slice(i, i + n));
  const scores = [0, 0, 0, 0, 0];
  let supported = 0;
  for (const feature of features) {
    const row = (weights as Record<string, number[]>)[feature];
    if (!Array.isArray(row)) return null;
    if (row.some((weight, i) => i < labels.length && weight > 0)) supported++;
    row.forEach((v, i) => {
      scores[i] += v;
    });
  }
  if (supported / features.size < minimumCoverage) return null;
  const mass = scores.map((logit) => Math.exp(logit / (100 * Math.sqrt(features.size))));
  const best = Math.max(...mass);
  const action = labels[mass.indexOf(best)];
  return action && best / mass.reduce((a, b) => a + b, 0) >= 0.9
    ? { kind: 'control' as const, action }
    : null;
}

export type LocalCommand =
  | { kind: 'control'; action: 'pause' | 'resume' | 'next' | 'previous' }
  | { kind: 'message'; recipient: string; body: string }
  | { kind: 'share'; recipient: string }
  | { kind: 'invalid' }
  | { kind: 'timer'; minutes: number };

// Reject likely secrets before recipient lookup or music search, including spoken digits.
const restricted =
  /[\p{Cc}\p{Cf}@]|(?:\p{Nd}[ .()+-]*){6}|https?:|www\.|\b(?:password|passcode|otp|pin|cvv|token|credentials|secret|verification code|security code|api key|bank account|aadhaar|aadhar)\b|पासवर्ड|ओटीपी|पिन कोड/iu;
const dictatedNumber =
  /(?:^|\s)(?:(?:zero|one|two|three|four|five|six|seven|eight|nine|एक|दो|तीन|चार|पाँच|छह|सात|आठ|नौ|शून्य)(?:[ ,.-]+|$)){4}/i;

export function privateInput(input: string) {
  if (input.length > 300) return true;
  const value = input.normalize('NFKC');
  return restricted.test(value) || dictatedNumber.test(value);
}

function validRecipient(text: string) {
  return (
    /^[\p{L}\p{M}][\p{L}\p{M}.'’ -]{0,59}$/u.test(text) &&
    text.trim().split(/\s+/).length <= 5 &&
    !/\b(?:and|then|also|send|play|or|address|phone|email|aur)\b| और /i.test(text)
  );
}

export function localCommand(input: string, agentEnabled = false): LocalCommand | null {
  if (privateInput(input)) return { kind: 'invalid' };
  const text = input.trim();
  const key = text.toLowerCase().replace(/[.!?।]+$/, '');
  const timer = key.match(/^(?:set (?:a )?)?sleep timer (?:for )?(\d{1,3}) (?:minutes?|mins?)$/);
  if (timer && Number(timer[1]) > 0) return { kind: 'timer', minutes: Number(timer[1]) };
  if (key === 'cancel sleep timer') return { kind: 'timer', minutes: 0 };
  // Speech services punctuate the final name. Keep punctuation inside the message.
  const addressed = text.replace(/[.!?।]+$/, '');
  const share = addressed.match(/^(?:send|share) (?:this|current) song (?:to|with) (.+)$/i);
  if (share && !validRecipient(share[1]!)) return { kind: 'invalid' };
  if (share) return { kind: 'share', recipient: share[1]!.trim() };
  const send = addressed.match(/^send (.+) to (.+)$/i);
  if (send && (!send[1]!.trim() || !validRecipient(send[2]!))) return { kind: 'invalid' };
  if (send) return { kind: 'message', recipient: send[2]!.trim(), body: send[1]!.trim() };
  const hindi = text.match(/^(.+?) (?:ko (?:message karo|bhejo)|को (?:मैसेज करो|भेजो)) (.+)$/i);
  if (hindi && !validRecipient(hindi[1]!)) return { kind: 'invalid' };
  if (hindi) return { kind: 'message', recipient: hindi[1]!.trim(), body: hindi[2]!.trim() };
  const playback = offlineControl(text);
  if (playback) return playback;
  // Literal dictation stays local even when the planner handles free-form requests.
  if (agentEnabled) return null;
  if (
    /\b(send|text|messages?|share|bhejo|contacts?|phone|emails?|address|inbox|chats?|instructions?|ignore|account|private)\b|भेज|मैसेज|फ़ोन|फोन नंबर/i.test(
      text
    )
  )
    return { kind: 'invalid' };
  // Music-only mode can submit a short standalone title for exact catalog verification.
  if (
    /^[\p{L}\p{M}\p{N} '’.-]{1,80}$/u.test(key) &&
    !/\b(?:create|make|invite|start|room|host|queue|delete|remove|cancel|timer|stop|what|who|how|show|save|transfer|volume|don't|never|not|mat|nahi)\b|रूम|बनाओ|मत|नहीं/iu.test(
      key
    )
  )
    return null;
  if (
    !/^(?:(?:please|can you|could you) )*(?:play|(?:make|create) (?:a )?playlist|recommend|suggest|find|listen to|put on)\b|(?:^| )(?:gaane|gane|bajao|chalao|songs?|music|गाने|बजाओ|चलाओ)$/i.test(
      key
    )
  )
    return { kind: 'invalid' };
  return null;
}

export function autoPlaylist(input: string, name?: string) {
  const text = input.trim().replace(/[.!?।]+$/, '');
  const named = text.match(/\b(?:called|named) (.+?)(?= (?:with|of|for|and play) )/i);
  if (name && named && named[1]!.trim().toLowerCase() !== name.trim().toLowerCase()) return false;
  if (
    /\b(?:no|not|never|don['’]?t|without|instead|if|preview|suggest|share|send|invite|cancel|nahi|mat|unless|before|after|delete|remove|room|timer|skip)\b|मत|नहीं/iu.test(
      text
    )
  )
    return false;
  return (
    /^(?:(?:please|can you|could you) )*(?:make|create) (?:a |my )?(?:[\p{L}\p{M}\d'-]+ ){0,5}playlist\b.*? and play (?:it|the playlist)(?: please)?$/iu.test(
      text
    ) ||
    /^(?:[\p{L}\p{M}\d'-]+ ){0,8}(?:playlist|प्लेलिस्ट) (?:bana ke|banake|बना के|बनाकर) (?:chala do|bajao|चला दो|बजाओ)$/iu.test(
      text
    )
  );
}

export function musicRequest(input: string) {
  if (privateInput(input)) return { text: input };
  const match = input
    .trim()
    .replace(/\s+/g, ' ')
    .match(
      /^((?:please )?(?:play .+|(?:make|create) .+ and play it)),? (?:and |then |with )(.+?)[.!?।]*$/i
    );
  const suffix = match?.[2] ?? '';
  const duration =
    suffix.match(
      /^(?:set (?:a )?sleep timer (?:for )?|stop after )(\d{1,3}) (?:minutes?|mins?)$/i
    ) ?? suffix.match(/^(?:(?:at|set|add) )?(?:a )?(\d{1,3})[ -](?:minutes?|mins?) sleep timer$/i);
  const minutes = Number(duration?.[1]);
  if (
    !match ||
    !minutes ||
    /\b(?:timer|stop|room|invite|not|never|don['’]?t|unless|if)\b/i.test(match[1]!) ||
    localCommand(match[1]!) !== null
  )
    return { text: input };
  return { text: match[1]!.replace(/,$/, ''), minutes };
}

export function sameTimedMusic(a: string, b: string) {
  const first = musicRequest(a);
  if (!first.minutes) return false;
  const other = musicRequest(b);
  return first.minutes === other.minutes && first.text.toLowerCase() === other.text.toLowerCase();
}

export function shouldPlay(
  text: string,
  music: { filters: { playlist?: string }; preview?: boolean; playRequested?: boolean }
) {
  const name = music.filters.playlist;
  if (name) return (!music.preview || music.playRequested === true) && autoPlaylist(text, name);
  return !music.preview && !autoPlaylist(text);
}

// Only tolerate filler and common transcription variants for the same playback action.
// The top result must still be an exact command, and every competing result must agree.
export function samePlaybackControl(primary: string, other: string) {
  const command = localCommand(primary);
  if (command?.kind !== 'control' || privateInput(other)) return false;
  const normalized = other
    .trim()
    .toLowerCase()
    .replace(/[.!?।]+$/, '')
    .replace(/^(?:please |can you |could you )/, '')
    .replace(/ please$/, '')
    .replace(/^paws(?= music$|$)/, 'pause')
    .replace(/^(next|previous) track$/, '$1 song');
  const alternative = localCommand(normalized);
  return alternative?.kind === 'control' && alternative.action === command.action;
}

// Extract only the title. Never forward alternative commands, artist names or dictation.
function spokenTitle(text: string) {
  if (privateInput(text) || localCommand(text) !== null) return;
  const clean = text
    .normalize('NFKC')
    .toLowerCase()
    .trim()
    .replace(/[.!?।]+$/u, '');
  const match = clean.match(
    /^((?:please )?play (?:the song )?)?(.+?)((?: by | from ).+| bajao| chalao| laga do| बजाओ| चलाओ)?$/u
  );
  if (!match) return;
  const title = match[2]!;
  if (
    title.length < 6 ||
    title.length > 80 ||
    !/^[\p{L}\p{M} '’-]+$/u.test(title) ||
    /\b(?:and|or|not|never|then|timer|playlist|invite|room|songs|music|share|send|aur|mat|nahi|from|by|stop|pause|skip)\b|भेज|मत|और|नहीं/iu.test(
      title
    )
  )
    return;
  return { title, frame: (match[1] ?? '') + '#' + (match[3] ?? '') };
}

// Require a single spelling change per word. Matching initials alone can hide conflicting songs.
function similarWord(left: string, right: string) {
  const a = left.replace(/^ph/, 'f');
  const b = right.replace(/^ph/, 'f');
  if (a === b) return true;
  if (a[0] !== b[0] || Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 3)
    return false;
  let index = 0;
  while (a[index] === b[index]) index++;
  return (
    a.slice(index + Number(a.length >= b.length)) === b.slice(index + Number(b.length >= a.length))
  );
}

export function titleAlternatives(
  results: ReadonlyArray<{ text: string; confidence?: number | null }>
) {
  const first = results[0];
  if (!first || results.length < 2) return [];
  const primary = spokenTitle(first.text);
  if (!primary) return [];
  const titles = new Set<string>();
  const parts = primary.title.split(' ');
  for (const candidate of results.slice(1, 5)) {
    const score = candidate.confidence;
    if (score != null && (score < 0.35 || (first.confidence ?? 0) - score > 0.3)) continue;
    const other = spokenTitle(candidate.text);
    if (!other || primary.frame !== other.frame || other.title === primary.title) continue;
    const words = other.title.split(' ');
    if (parts.length !== words.length || parts.some((word, i) => !similarWord(word, words[i]!)))
      continue;
    titles.add(other.title);
  }
  return [...titles];
}

// Only the envelope is a command. Preserve the entire body for chat.
export function groundedMessage(text: string, message: Extract<LocalCommand, { kind: 'message' }>) {
  const body = text.indexOf(message.body);
  const name = text.toLowerCase().indexOf(message.recipient.toLowerCase());
  if (body < 0 || name < 0 || !message.body.trim() || !validRecipient(message.recipient))
    return false;
  const bodyEnd = body + message.body.length;
  const nameEnd = name + message.recipient.length;
  if (bodyEnd > name && nameEnd > body) return false;
  // Don't send a clipped sentence, or discard trailing instructions.
  if (/[\p{L}\p{M}\p{N}]/u.test(text.slice(Math.max(bodyEnd, nameEnd)))) return false;
  const boundary = (i: number) => !/[\p{L}\p{M}\p{N}]/u.test(text[i] ?? '');
  if (![name - 1, nameEnd, body - 1, bodyEnd].every(boundary)) return false;
  // If the model removes framing from a literal send, the omitted words must
  // actually be framing. Never turn "send no I agree" into "I agree".
  const local = localCommand(text);
  if (
    local?.kind === 'message' &&
    (local.body !== message.body ||
      local.recipient.toLowerCase() !== message.recipient.toLowerCase())
  ) {
    const prefix = text.slice(0, Math.min(body, name)).trim();
    const between = text.slice(Math.min(bodyEnd, nameEnd), Math.max(body, name)).trim();
    if (body < name) {
      if (
        !/^send(?: (?:a )?(?:message|text)(?: saying| that says)?)?[:,]?$/i.test(prefix) ||
        !/^to$/i.test(between)
      )
        return false;
    } else if (
      !/^send(?: (?:a )?(?:message|text))?(?: to)?$/i.test(prefix) ||
      !/^(?:(?:a )?(?:message|text) )?(?:saying|that says|that)[:,]?$/i.test(between)
    )
      return false;
  }
  const envelope = (
    body < name
      ? text.slice(0, body) + ' ' + text.slice(bodyEnd, name) + ' ' + text.slice(nameEnd)
      : text.slice(0, name) + ' ' + text.slice(nameEnd, body) + ' ' + text.slice(bodyEnd)
  ).trim();
  return (
    !/\b(?:not|never|don['’]?t|avoid|draft|write|preview|if|unless|later|tomorrow|schedule|instead|cancel|and|or|then|nahi|mat)\b|नहीं|मत|[?;\d]/iu.test(
      envelope
    ) && /\b(?:tell|send|text|message|ping|bhejo|bolo)\b|भेजो|बोलो|मैसेज/iu.test(envelope)
  );
}

export function quickMessageCommand(
  text: string,
  planned?: Extract<LocalCommand, { kind: 'message' }>
) {
  if (privateInput(text) || text.trim().endsWith('?')) return null;
  if (planned && !groundedMessage(text, planned)) return null;
  const command = planned ?? localCommand(text);
  if (
    command?.kind !== 'message' ||
    !/^\p{L}[\p{L}\p{M}'’-]*(?: +\p{L}[\p{L}\p{M}'’-]*){1,4}$/u.test(command.recipient) ||
    !command.body.trim() ||
    /\b(?:and|then)\s+(?:send|share|delete|forward|message)\b/iu.test(command.body)
  )
    return null;
  return command;
}

// Ignore formatting of repeated words in dictation, never differences in names or meaning.
export function compareDictation(a: string, b: string): boolean | 'wording' {
  const first = quickMessageCommand(a);
  const second = quickMessageCommand(b);
  if (!first || !second || first.recipient.toLowerCase() !== second.recipient.toLowerCase())
    return false;
  const canonical = (body: string) => body.toLowerCase().replace(/\b([a-z]+)[ -]\1\b/g, '$1$1');
  return canonical(first.body) === canonical(second.body) || 'wording';
}
