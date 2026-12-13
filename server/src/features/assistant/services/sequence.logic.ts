import { parseMusic, validateSelection } from './music.logic';
import { privateRequest } from './privacy.logic';
import { artistName } from './resolve.logic';
import { numberOf } from './quantity.logic';

// Only the music description comes here. Names, timers and write decisions stay on the phone.
export function sequenceSelection(description: unknown) {
  if (
    typeof description !== 'string' ||
    !description.trim() ||
    description.length > 300 ||
    privateRequest(description)
  )
    return null;
  let text = description.trim().replace(/\s+/g, ' ');
  const exclude = text.match(
    /(?:,? (?:and )?(?:avoid|avoiding|skip|skipping|exclude|excluding|without) (?:recently played (?:songs|tracks)|(?:songs|tracks) (?:i )?(?:played|heard) in the last ([\w -]+) days))$/i
  );
  const days = exclude ? (exclude[1] ? numberOf(exclude[1]) : 3) : undefined;
  if (exclude && !days) return null;
  if (exclude) text = text.slice(0, exclude.index);
  if (
    /\b(?:play|save|invite|send|share|room|timer|stop|delete|remove|not|never|instead|unless|if|then|without|avoid|except|skip|cancel|or|only if)\b/i.test(
      text
    )
  )
    return null;
  text = text.replace(/^playlist (?:of|with) (?:my )?(?:favorites|favourites)$/i, 'liked songs');
  const likedOnly = /\b(?:my )?liked\b/i.test(text);
  text = text
    .replace(/\b(?:my )?liked\s+/i, '')
    .replace(/^playlist (?:with|of) (?=.*\b(?:songs|tracks|music)\b)/i, '')
    .replace(/^(\d+)[ -]song /i, '$1 ')
    .replace(/\bplaylist\b/i, 'songs')
    .replace(/\b(songs|tracks) (?:with|of|featuring) /i, '$1 by ')
    .trim();
  const parsed = parseMusic('Play ' + text);
  if (!parsed || parsed.title || parsed.playlist) return null;
  const artists = parsed.artists.map((name) =>
    /^shreya$/i.test(name) ? 'Shreya Ghoshal' : artistName(name)
  );
  if (
    artists.length > parsed.limit ||
    new Set(artists.map((name) => name.toLowerCase())).size !== artists.length
  )
    return null;
  return validateSelection({
    ...parsed,
    artists,
    likedOnly,
    personal: parsed.personal && !likedOnly && !days,
    excludeRecentDays: days ?? parsed.excludeRecentDays,
  });
}
