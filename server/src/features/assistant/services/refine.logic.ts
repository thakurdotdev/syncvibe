import { validateSelection } from './music.logic';
import { privateRequest } from './privacy.logic';
import { artistName } from './resolve.logic';

// Rebuild the selection from validated fields. A refinement never inherits a playlist write.
export function refineSelection(previous: unknown, change: unknown, sourcePlaylistId?: unknown) {
  const scoped = sourcePlaylistId !== undefined;
  if (
    scoped &&
    (typeof sourcePlaylistId !== 'number' ||
      !Number.isSafeInteger(sourcePlaylistId) ||
      sourcePlaylistId < 1 ||
      sourcePlaylistId > 2147483647)
  )
    return null;
  // A saved playlist supplies the initial constraint even before the first filter.
  const base =
    validateSelection(previous) ??
    (scoped && previous && typeof previous === 'object'
      ? validateSelection({ ...previous, personal: true })
      : null);
  if (!base || base.title || !change || typeof change !== 'object') return null;
  const { field, value } = change as Record<string, unknown>;
  const next = { ...base, playlist: undefined, personal: false };
  if (field === 'likedOnly' && value === true)
    return validateSelection({ ...next, likedOnly: true });
  if (typeof value !== 'string' || !value.trim() || value.length > 80 || privateRequest(value))
    return null;
  if (field === 'mood' || field === 'language')
    return validateSelection({ ...next, [field]: value });
  if (field !== 'artist' || !/^[\p{L}\p{M} .'’-]+$/u.test(value)) return null;
  const artist = artistName(value.trim());
  if (base.artists.some((name) => name.toLowerCase() === artist.toLowerCase())) return null;
  const artists = [...base.artists, artist];
  if (artists.length > base.limit) return null;
  return validateSelection({ ...next, artists });
}
