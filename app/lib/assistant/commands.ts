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
  if (/^(pause|pause music|ruko|रुको|गाना रोको)$/.test(key))
    return { kind: 'control', action: 'pause' };
  if (/^(resume|play|resume music|फिर से चलाओ)$/.test(key))
    return { kind: 'control', action: 'resume' };
  if (/^(next( song)?|skip|agla gaana|अगला गाना)$/.test(key))
    return { kind: 'control', action: 'next' };
  if (/^(previous( song)?|pichla gaana|पिछला गाना)$/.test(key))
    return { kind: 'control', action: 'previous' };
  // The global setting lets free-form requests bypass the basic command grammar.
  if (agentEnabled) return null;
  // Speech services punctuate the final name. Keep punctuation inside the message.
  const addressed = text.replace(/[.!?।]+$/, '');
  const share = addressed.match(/^(?:send|share) (?:this|current) song (?:to|with) (.+)$/i);
  if (share && !validRecipient(share[1]!)) return { kind: 'invalid' };
  if (share) return { kind: 'share', recipient: share[1]!.trim() };
  const send = addressed.match(/^send (.+) to (.+)$/i);
  if (send && !validRecipient(send[2]!)) return { kind: 'invalid' };
  if (send) return { kind: 'message', recipient: send[2]!.trim(), body: send[1]!.trim() };
  const hindi = text.match(/^(.+?) (?:ko (?:message karo|bhejo)|को (?:मैसेज करो|भेजो)) (.+)$/i);
  if (hindi && !validRecipient(hindi[1]!)) return { kind: 'invalid' };
  if (hindi) return { kind: 'message', recipient: hindi[1]!.trim(), body: hindi[2]!.trim() };
  if (
    /\b(send|text|messages?|share|bhejo|contacts?|phone|emails?|address|inbox|chats?|instructions?|ignore|account|private)\b|भेज|मैसेज|फ़ोन|फोन नंबर/i.test(
      text
    )
  )
    return { kind: 'invalid' };
  if (
    !/^(?:(?:please|can you|could you) )*(?:play|(?:make|create) (?:a )?playlist|recommend|suggest|find|listen to|put on)\b|(?:^| )(?:gaane|gane|bajao|chalao|songs?|music|गाने|बजाओ|चलाओ)$/i.test(
      key
    )
  )
    return { kind: 'invalid' };
  return null;
}

export const autoPlaylist = (text: string) =>
  /^(?:(?:please|can you|could you) )*(?:make|create) (?:a )?playlist\b.* and play (?:it|the playlist)(?: please)?[.!?]*$/i.test(
    text.trim()
  );
