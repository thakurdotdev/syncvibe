import { parseMusic, type Selection } from './music.logic';

type Suggest = (text: string, previous?: Selection) => Promise<Selection | null>;

export async function resolveMusic<T>(
  text: string,
  select: (filters: Selection) => Promise<T[]>,
  suggest?: Suggest
) {
  const filters = parseMusic(text) ?? (await suggest?.(text));
  if (!filters) return null;
  const songs = await select(filters);
  if (songs.length || !suggest || filters.personal) return { filters, songs };
  // A retry may correct a name, but can't discard constraints or introduce a write.
  const retry = await suggest(text, filters);
  if (
    !retry ||
    retry.artists.length !== filters.artists.length ||
    Boolean(retry.title) !== Boolean(filters.title)
  )
    return { filters, songs };
  const corrected = { ...filters, artists: retry.artists, title: retry.title };
  if (corrected.title === filters.title && corrected.artists.join() === filters.artists.join())
    return { filters, songs };
  return { filters: corrected, songs: await select(corrected) };
}
