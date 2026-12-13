import type { PersonResult } from '@/queries/useSearch';

export type GuestChoice = { query: string; people: PersonResult[] };
export type HostPlan = { kind: 'host_room'; name: string; guests: GuestChoice[] };

export function hostCommand(input: string) {
  const text = input
    .trim()
    .replace(/[.!?।]+$/, '')
    .replace(/\s+/g, ' ')
    .replace(/^(?:please|can you|could you) /i, '');
  if (!/^(?:start|create|make|open) .*\broom\b.*\binvite\b/i.test(text)) return null;
  const match = text.match(
    /^(?:start|create|make|open) (?:a )?(?:room (?:called|named) (.+?)|(.+?) room),? (?:and |then )?invite (.+?),? (?:and |then )?play (?:some )?(?:music|songs|a mix) (?:that )?(?:we (?:all |both )?(?:enjoy|like|love)|everyone (?:enjoys|likes|loves)|for (?:us|everyone))$/i
  );
  if (
    !match ||
    /\b(?:not|never|don['’]?t|instead|unless|except|if|then send|share|message|remove|delete|cohost|cancel|skip)\b/i.test(
      text
    )
  )
    return 'invalid';
  const name = (match[1] ?? match[2]!).trim();
  const names = match[3]!.split(/, *(?:and )?| (?:and|&) /i).map((n) => n.trim());
  if (
    !name ||
    name.length > 80 ||
    /\b(?:invite|play)\b/i.test(name) ||
    names.length > 7 ||
    new Set(names.map((n) => n.toLowerCase())).size !== names.length ||
    names.some(
      (n) =>
        !n ||
        n.length > 60 ||
        !/^\p{L}[\p{L}\p{M}\d .'’-]*$/u.test(n) ||
        /\b(?:or|and|invite|send|play|then|also|everyone|all|room)\b/i.test(n)
    )
  )
    return 'invalid';
  return { name, names };
}

export function guestSelection(guests: GuestChoice[], choices: number[]) {
  const people = guests.map((g, i) => g.people[choices[i] ?? -1]);
  const ids = people.map((p) => Number(p?.userid));
  if (
    !ids.length ||
    ids.some((id) => !Number.isSafeInteger(id) || id <= 0) ||
    new Set(ids).size !== ids.length
  )
    return null;
  return ids;
}
