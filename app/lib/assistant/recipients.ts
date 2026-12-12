import type { PersonResult } from '@/queries/useSearch';
import type { Conversation } from '@/stores/chatStore';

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

function choice(reply: string, page: PersonResult[], people: PersonResult[]) {
  const value = reply
    .toLowerCase()
    .trim()
    .replace(/[.!?।]+$/, '')
    .trim();
  if (/^(?:cancel|no|stop|रद्द करो|नहीं|कैंसल)$/.test(value)) return 'cancel';
  if (/^(?:more|next|show more|और|आगे|अगले)$/.test(value)) return 'more';
  const number = value
    .replace(/^(?:the |number |option )/, '')
    .replace(/ (?:one|wala|wali|वाला|वाली)$/, '');
  const index = ordinals.findIndex((pattern) => pattern.test(number));
  if (index >= 0) return page[index] && { person: page[index], fullName: false };
  const handle = /^(?:@|at )/.test(value);
  const target = key(value.replace(/^at /, ''));
  if (!target || /^(yes|send|हाँ|हां|भेजो)$/.test(value)) return;
  const matches = people.filter(
    (p) => key(p.username ?? '') === target || (!handle && key(p.name) === target)
  );
  if (matches.length !== 1) return;
  const person = matches[0]!;
  const words = (name: string) => name.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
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

export async function reviewDraft(
  draft: { people: PersonResult[]; body: string; song?: { name: string } },
  hindi: boolean,
  ask: Ask
): Promise<Review> {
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
    return { action: 'review' };
  // Keep numbers and potentially private details out of voice-authorized sends.
  if (
    !draft.song &&
    /\p{Nd}|\b(?:address|phone|email|medical|hospital|diagnosis|bank|private|salary|account|code)\b|पता|अस्पताल|खाता|फोन/iu.test(
      draft.body
    )
  )
    return { action: 'review' };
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
  const question = hindi
    ? recipient + (draft.song ? ' को यह गाना भेजें?' : ' को यह मैसेज भेजें?')
    : (draft.song ? 'Share this song with ' : 'Send this message to ') + recipient + '?';
  const reply = confirmation(await ask(question, 'confirm'));
  if (reply === 'send') return { action: 'send', person };
  return { action: reply === 'cancel' ? 'cancel' : 'review' };
}
