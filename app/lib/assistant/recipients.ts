import type { LocalCommand } from './commands';
import type { PersonResult } from '@/queries/useSearch';
import type { Conversation, ChatMessage } from '@/stores/chatStore';

export type FollowLists = {
  following: { followingDetail: PersonResult | null }[];
  followers: { followerDetail: PersonResult | null }[];
};

export function rankRecipients(people: PersonResult[], chats: Conversation[], lists?: FollowLists) {
  const recent = new Map(
    chats
      .filter((c) => !c.blocked && c.lastMessageAt)
      .map((c) => [String(c.peer.userid), Date.parse(c.lastMessageAt!)])
  );
  const following = new Set(lists?.following.map((row) => String(row.followingDetail?.userid)));
  const mutual = new Set(
    lists?.followers
      .map((row) => String(row.followerDetail?.userid))
      .filter((id) => following.has(id))
  );
  return [...people].sort((a, b) => {
    const left = String(a.userid),
      right = String(b.userid);
    return (
      (recent.get(right) ?? 0) - (recent.get(left) ?? 0) ||
      Number(mutual.has(right)) - Number(mutual.has(left))
    );
  });
}

function recipientLabel(person: PersonResult) {
  return person.username ? person.name + ' (@' + person.username + ')' : person.name;
}

const ordinals = [
  /^(?:1|१|1st|one|first|ek|pehla|पहला|पहली|एक)$/,
  /^(?:2|२|2nd|two|second|do|dusra|doosra|दूसरा|दूसरी|दो)$/,
  /^(?:3|३|3rd|three|third|teen|teesra|tisra|तीसरा|तीसरी|तीन)$/,
];
const key = (value: string) =>
  value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]/gu, '');

const words = (name: string) => name.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');

// A single exact match can go straight to readback, never straight to delivery.
export function exactDraftRecipient(
  command: LocalCommand | null,
  draft: { people: PersonResult[]; body: string; song?: unknown }
) {
  if (command?.kind !== 'message' || draft.song || command.body !== draft.body) return;
  const target = words(command.recipient);
  if (!/^[\p{L}\p{M}'’-]+(?: [\p{L}\p{M}'’-]+)+$/u.test(target)) return;
  const matches = draft.people.filter((p) => key(p.name) === key(target));
  if (matches.length === 1 && words(matches[0]!.name) === target) return matches[0];
}

export function spokenChoiceIndex(reply: string, extended = false) {
  const value = words(reply)
    .replace(/[.!?।]+$/, '')
    .trim();
  const number = value
    .replace(/^(?:the |number |option )/, '')
    .replace(/ (?:one|wala|wali|वाला|वाली)$/, '');
  const index = ordinals.findIndex((pattern) => pattern.test(number));
  if (index >= 0 || !extended) return index;
  if (/^(?:four|fourth|4th|चार)$/.test(number)) return 3;
  if (/^(?:five|fifth|5th|पाँच)$/.test(number)) return 4;
  return /^[1-9]\d*$/.test(number) ? Number(number) - 1 : -1;
}

function choice(reply: string, page: PersonResult[], people: PersonResult[]) {
  const value = reply
    .toLowerCase()
    .trim()
    .replace(/[.!?।]+$/, '')
    .trim();
  if (/^(?:cancel|no|stop|रद्द करो|नहीं|कैंसल)$/.test(value)) return 'cancel';
  if (/^(?:more|next|show more|और|आगे|अगले)$/.test(value)) return 'more';
  const index = spokenChoiceIndex(value);
  if (index >= 0) return page[index] && { person: page[index], fullName: false };
  const handle = /^(?:@|at )/.test(value);
  const target = key(value.replace(/^at /, ''));
  if (!target || /^(yes|send|हाँ|हां|भेजो)$/.test(value)) return;
  const matches = people.filter(
    (p) => key(p.username ?? '') === target || (!handle && key(p.name) === target)
  );
  if (matches.length !== 1) return;
  const person = matches[0]!;
  const fullName =
    !handle &&
    page.includes(person) &&
    /\p{L}\p{M}* \p{L}/u.test(words(value)) &&
    words(value) === words(person.name);
  return { person, fullName };
}

type Ask = (question: string, step: 'choose' | 'confirm') => Promise<string | null>;

// Numbers always refer to the last spoken page. A name must be unique across all pages.
async function chooseRecipient(people: PersonResult[], hindi: boolean, ask: Ask, message: boolean) {
  if (people.length <= 1) return people[0] && { person: people[0], fullName: false };
  const size = 3;
  pages: for (let start = 0; start < people.length; start += size) {
    const page = people.slice(start, start + size);
    const names = page
      .map((person, i) => {
        const duplicate = people.some(
          (other) => other !== person && key(other.name) === key(person.name)
        );
        return i + 1 + '. ' + (duplicate ? recipientLabel(person) : person.name);
      })
      .join('. ');
    const more = start + size < people.length;
    const instruction = message
      ? hindi
        ? 'भेजने के लिए पूरा नाम बोलें या नंबर चुनें।'
        : 'Say the full name to send, or choose a number.'
      : hindi
        ? 'नाम या नंबर बोलें।'
        : 'Say a name or number.';
    const question = hindi
      ? 'किसे भेजें? ' + names + '। ' + instruction + (more ? ' और नामों के लिए और बोलें।' : '')
      : 'Who do you mean? ' +
        names +
        '. ' +
        instruction +
        (more ? ' Say more for other matches.' : '');
    for (let attempt = 0; attempt < 2; attempt++) {
      const reply = await ask(question, 'choose');
      if (!reply) return;
      const result = choice(reply, page, people);
      if (result === 'more' && more) continue pages;
      if (result && result !== 'more') return result;
    }
    // Only an explicit request for more moves to a different page.
    return;
  }
}

export function confirmation(reply: string | null) {
  const value = reply
    ?.trim()
    .toLowerCase()
    .replace(/[.!?।]+$/, '');
  if (value && /^(yes|हाँ|हां|haan|send|send it|bhejo|भेजो|भेज दो)$/.test(value)) return 'send';
  if (value && /^(cancel|no|कैंसल|रद्द करो|नहीं)$/.test(value)) return 'cancel';
  return 'unknown';
}

type Review = { action: 'cancel' | 'review' } | { action: 'send'; person: PersonResult };

export function voiceSafeDraft(draft: {
  people: PersonResult[];
  body: string;
  song?: { name: string };
}) {
  // Account labels are user-controlled. Don't read out disguised commands or contact details.
  if (
    draft.people.some((p) => {
      const label = p.name + ' ' + (p.username ?? '');
      return (
        label.length > 90 ||
        /[\p{Cc}\p{Cf}@]|(?:\p{Nd}[ .-]*){6}|https?:|\b(?:send|confirm|cancel|ignore|password|otp)\b|भेजो/iu.test(
          label
        )
      );
    })
  )
    return false;
  // Keep numbers and potentially private details out of voice-authorized sends.
  if (
    !draft.song &&
    /\p{Nd}|\b(?:address|phone|email|medical|hospital|diagnosis|bank|private|salary|account|code)\b|पता|अस्पताल|खाता|फोन/iu.test(
      draft.body
    )
  )
    return false;
  return true;
}

export async function reviewDraft(
  draft: { people: PersonResult[]; body: string; song?: { name: string } },
  hindi: boolean,
  ask: Ask,
  readBody = false
): Promise<Review> {
  if (readBody && (draft.people.length !== 1 || draft.song)) return { action: 'review' };
  if (!voiceSafeDraft(draft)) return { action: 'review' };
  const selection = await chooseRecipient(draft.people, hindi, ask, !draft.song);
  if (selection === 'cancel') return { action: 'cancel' };
  if (!selection) return { action: 'review' };
  const { person, fullName } = selection;
  const recipient = recipientLabel(person);
  // A spoken number can't distinguish identical readbacks such as @p_k and @pk.
  if (
    draft.people.some((other) => other !== person && key(recipientLabel(other)) === key(recipient))
  ) {
    return { action: 'review' };
  }
  if (fullName && !draft.song) return { action: 'send', person };
  const question = readBody
    ? hindi
      ? recipient + ' को “' + draft.body + '” भेजें?'
      : 'Send “' + draft.body + '” to ' + recipient + '?'
    : hindi
      ? recipient + (draft.song ? ' को यह गाना भेजें?' : ' को यह मैसेज भेजें?')
      : (draft.song ? 'Share this song with ' : 'Send this message to ') + recipient + '?';
  const reply = confirmation(await ask(question, 'confirm'));
  if (reply === 'send') return { action: 'send', person };
  return { action: reply === 'cancel' ? 'cancel' : 'review' };
}

// Use message timestamps, never pin order or a search result's position. An unavailable
// newest match must not silently redirect the message to an older namesake.
export function latestRecipient(name: string, chats: Conversation[], now = Date.now()) {
  const target = words(name);
  const matches = chats
    .filter((c) => words(c.peer.name) === target && c.lastMessageAt)
    .map((chat) => ({ chat, time: Date.parse(chat.lastMessageAt!) }));
  if (matches.some((m) => !Number.isFinite(m.time))) return null;
  matches.sort((a, b) => b.time - a.time);
  const latest = matches[0];
  if (
    !latest ||
    latest.time === matches[1]?.time ||
    latest.time > now + 60000 ||
    now - latest.time > 30 * 86400000
  )
    return null;
  const { chat } = latest;
  if (chat.blocked || chat.archived || !chat.lastMessage?.id) return null;
  return chat;
}

export function hasRecentReply(
  chat: Conversation,
  messages: ChatMessage[],
  me: number,
  now = Date.now()
) {
  return messages.some(
    (m) =>
      m.conversationId === chat.id &&
      m.id != null &&
      m.id > (chat.clearedMessageId ?? 0) &&
      m.senderId === me &&
      m.type === 'text' &&
      Date.parse(m.createdAt) >= now - 30 * 86400000
  );
}

// A reply to a choice is scoped to the displayed list, never a fresh command.
export function playlistReply(
  reply: string,
  items: readonly { name: string }[],
  mode: 'choice' | 'name' = 'choice'
) {
  const value = words(reply)
    .replace(/[.!?।]+$/, '')
    .trim();
  const index = mode === 'choice' ? spokenChoiceIndex(value, true) : -1;
  if (!value || /^(cancel|stop|never mind|no|नहीं|रद्द करो)$/iu.test(value)) return -1;
  const matches = items.flatMap((item, i) => (words(item.name) === value ? [i] : []));
  // A name like “One” may point to a different row than its spoken number.
  if (index >= 0) {
    if (matches.some((match) => match !== index)) return -1;
    return index < items.length ? index : -1;
  }
  return matches.length === 1 ? matches[0]! : -1;
}
