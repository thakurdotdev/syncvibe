import { useQueries } from '@tanstack/react-query';
import axios from 'axios';
import { endpoint } from './musicUpload';
import { audioMatches, catalogMatch, matchingAlbum, recordingTitle } from './importMatches';

export function useImportMatches(track) {
  const title = recordingTitle(track.name);
  const [album, lyrics, pendu, audius, catalog] = useQueries({
    queries: [
      ['albums', track.album],
      ['lyrics', track.id],
      ['pendujatt', title],
      ['audius', track.id],
      ['catalog', title, track.id],
    ].map(([kind, q, trackId]) => ({
      queryKey: ['music-upload', kind, q, ...(trackId ? [trackId] : [])],
      queryFn: async ({ signal }) =>
        (
          await axios.get(endpoint + '/' + kind, {
            params: { q, trackId },
            signal,
            timeout: kind === 'lyrics' ? 28000 : 15000,
            withCredentials: true,
          })
        ).data.data,
      enabled: !!q,
      retry: false,
      staleTime: kind === 'catalog' ? 0 : 60000,
      refetchOnWindowFocus: false,
    })),
  });
  return {
    album: matchingAlbum(track, album.data ?? []) ?? track.release ?? null,
    lyrics: lyrics.data,
    lookingForLyrics: lyrics.isLoading,
    matches: audioMatches(track, pendu.data ?? [], audius.data ?? []),
    lookingForAudio: pendu.isLoading || audius.isLoading,
    checkingCatalog: catalog.isFetching,
    duplicate: catalogMatch(track, catalog.data?.songs ?? []),
    failed: [album, lyrics, pendu, audius, catalog].flatMap((result, index) =>
      result.isError ? [['Albums', 'Lyrics', 'PenduJatt', 'Audius', 'Catalog'][index]] : []
    ),
  };
}
